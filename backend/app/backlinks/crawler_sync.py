"""Backlinks from our own deployed crawler (CRAWLER_URL / CRAWLER_API_KEY) into this platform's backlink tables.

For every domain a business tracks (its own site and its saved competitors) the crawler's links are read, page by page, and saved with the same
provenance (`codigix_crawler`) the local bot used, so the Overview, Backlink explorer, Competitor gap, scoring, disavow list and Growth Plan tasks
all read the crawler's data without any change. The crawler is the authority on whether a link is verified or lost: its status is copied, the
pages are not fetched again here. When the crawler is not set up, bot.run_cycle keeps using the local bot."""
import logging
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db import release_connection, utcnow
from ..models import Business
from ..services import crawler_client as cc
from . import bot, sync, tasks
from .models import Backlink, BacklinkEvent, BiBotConfig, BiTrackedTarget
from .repository import LinkRecord, upsert_imported_link
from .urls import is_noise_page, normalize_url, text_hash

log = logging.getLogger("seo.backlinks.crawler_sync")

SOURCE = "codigix_crawler"
PAGE = 500  # links asked from the crawler per call
MAX_PER_DOMAIN = 5000  # most links read for one domain in one sync (the crawler keeps the rest)
RECHECK = timedelta(days=7)  # the local verifier is not asked to fetch pages the crawler already verified

# the crawler's link_status -> this platform's lifecycle state
_STATE = {"verified": "LIVE", "live": "LIVE", "reappeared": "RESTORED", "restored": "RESTORED",
          "suspected_removed": "LOST_PENDING", "lost": "LOST_CONFIRMED", "removed": "LOST_CONFIRMED"}


def _when(value) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=timezone.utc) if " " in str(value) or "T" in str(value) else None
    except ValueError:
        return None


def link_dates(item: dict) -> tuple[datetime | None, datetime | None, datetime | None]:
    """(first date, last date, last verified) of a crawler link. First = published_at as given, else detected_at; last = last_verified_at as given,
    else last_seen. The older field names (first_seen, last_verified) are used only when the newer ones are missing."""
    first = _when(item.get("published_at")) or _when(item.get("detected_at")) or _when(item.get("first_seen"))
    checked = _when(item.get("last_verified_at")) or _when(item.get("last_verified"))
    last = checked or _when(item.get("last_seen"))
    return first, last, checked


def _rels(rel) -> list[str]:
    if not rel:
        return []
    parts = rel if isinstance(rel, list) else str(rel).replace(",", " ").split()
    return sorted({p.strip().lower() for p in parts if p.strip()})


def _state_of(item: dict) -> str:
    active = item.get("is_active", True)
    st = _STATE.get(str(item.get("link_status") or "").lower())
    if not active:
        return st if st in ("LOST_PENDING", "LOST_CONFIRMED") else "LOST_PENDING"
    return st if st in ("LIVE", "RESTORED") else "NEW"


_PLACEMENT = {"CONTENT": "main", "FOOTER": "footer", "SIDEBAR": "sidebar", "HEADER": "header", "NAV": "nav", "MENU": "menu", "UNKNOWN": "unknown"}


def save_link(db: Session, item: dict, now: datetime, instance: int = 0) -> tuple[Backlink, bool]:
    """Save one link of the crawler's answer. Returns (backlink, created). `instance` tells apart several links from one page to the same page of the site (different anchors)."""
    rels = _rels(item.get("rel"))
    state = _state_of(item)
    place = _PLACEMENT.get(str(item.get("placement") or "").upper())  # where on the page the crawler found the link (footer and sidebar links are the domain-wide ones)
    first, last, checked = link_dates(item)
    rec = LinkRecord(source_url=item["source_url"], target_url=item["destination_url"], anchor_text=item.get("anchor_text"), rel_attributes=rels,
                     link_type="nofollow" if "nofollow" in rels else "dofollow", first_seen=first,
                     last_seen=last, is_lost=state.startswith("LOST"), instance=instance, placement=place)
    bl, created = upsert_imported_link(db, rec, SOURCE, "internal", now)
    if first:
        bl.first_seen_at = first  # the crawler's date as it is given
    if last:
        bl.last_seen_at = last
    if place and bl.placement != place:
        bl.placement = place
    if item.get("anchor_text") is not None:
        bl.anchor_text = item["anchor_text"]  # the crawler read the page: its anchor is the one that is there now
        bl.anchor_hash = text_hash(item["anchor_text"])
    if str(item.get("verification_status") or item.get("link_status") or "").lower() == "verified" or state.startswith("LOST"):
        bl.verification_status = "CRAWLER_VERIFIED"
        bl.last_verified_at = checked or last or now
    if bl.current_status != state:
        prior = bl.current_status
        bl.current_status = state
        if not created and state in ("LOST_PENDING", "LOST_CONFIRMED", "RESTORED"):
            db.add(BacklinkEvent(backlink_id=bl.id, event_type=state, previous_value=prior, new_value=state, event_at=now))
    bl.absent_count = 0 if not state.startswith("LOST") else max(bl.absent_count or 0, 1)
    bl.next_verify_at = now + RECHECK
    return bl, created


def register_domains(domains: list[str]) -> dict:
    """Tell the crawler about these domains (it then starts finding backlinks for them). Never raises: onboarding must not fail because the crawler
    is busy or down; the next sync registers them again, and registering a known domain changes nothing."""
    out = {"registered": [], "already_known": [], "failed": {}, "pipeline": {}}
    for d in domains:
        try:
            r = cc.onboard_business(d)
            (out["registered"] if r.get("created") else out["already_known"]).append(d)
            try:  # once it is onboarded, the crawl for its backlinks is started (or resumed)
                p = cc.start_pipeline(d)
                out["pipeline"][d] = {"status": p.get("status"), "job_id": p.get("job_id")}
            except cc.CrawlerError as exc:
                out["pipeline"][d] = {"status": "failed", "error": str(exc)}
        except (cc.CrawlerError, ValueError) as exc:
            out["failed"][d] = str(exc)
            if isinstance(exc, cc.CrawlerError):
                break  # the crawler is down or refused the key: do not try every domain
    return out


def register_competitors(business_domain: str | None, competitors: list[str]) -> dict:
    """Tell the crawler which domains are competitors of this business (POST /businesses/{domain}/competitors). Never raises; repeating is harmless."""
    out = {"business": business_domain, "competitors": [], "failed": None}
    if not competitors:
        return out
    if not business_domain:
        out["failed"] = "the business has no website, so the crawler cannot tie the competitors to it"
        return out
    try:
        cc.add_competitors(business_domain, competitors)
        out["competitors"] = list(competitors)
    except (cc.CrawlerError, ValueError) as exc:
        out["failed"] = str(exc)
    return out


def sync_domain(db: Session, domain: str, now: datetime | None = None) -> dict:
    """Read the crawler's links to `domain` and save them. Returns {read, created, seeded}. A domain the crawler has never seen is handed to it as a seed,
    so it starts looking for links to it (links appear on a later sync, once it has explored)."""
    now = now or utcnow()
    read = created = 0
    seeded = False
    pg = 1
    items: list[dict] = []
    while (pg - 1) * PAGE < MAX_PER_DOMAIN:
        page = cc.backlinks(domain, include_removed=True, page=pg, page_size=PAGE)
        if pg == 1 and page.get("status") == "not_found_in_current_index":
            try:
                cc.seed_urls(domain, [f"https://{domain}/"])
                seeded = True
            except cc.CrawlerError:
                log.warning("Could not hand %s to the crawler as a seed", domain)
        got = page.get("backlinks") or []
        items.extend(x for x in got if x.get("source_url") and x.get("destination_url") and not is_noise_page(x["source_url"]))  # likes / follow / tag pages are not backlinks
        if pg >= page.get("total_pages", 1) or not got:
            break
        pg += 1
    release_connection(db)  # everything is read from the crawler: saving takes the connection only for each batch
    seen: dict[tuple[str, str], int] = {}  # every link the crawler reads is kept: several links from one page to the same page are numbered 0, 1, 2...
    for n, item in enumerate(items, 1):
        key = (normalize_url(item["source_url"]), normalize_url(item["destination_url"]))
        nth = seen.get(key, 0)
        seen[key] = nth + 1
        try:
            with db.begin_nested():
                _, new = save_link(db, item, now, nth)
        except Exception:  # one bad row never stops the domain
            log.exception("Could not save a crawler link to %s", domain)
            continue
        read += 1
        created += 1 if new else 0
        if n % PAGE == 0:
            db.commit()
    db.commit()
    return {"read": read, "created": created, "seeded": seeded}


def run_cycle(db: Session, business_id: int, **_ignored) -> dict:
    """The crawler counterpart of bot.run_cycle: one sync for one business. Returns the same kind of stats."""
    cfg = bot.get_config(db, business_id)
    if bot.is_running(cfg):
        return {"skipped": "already running"}
    prior_run = cfg.last_run_at
    started = utcnow()
    # The place is taken with one conditional UPDATE, so two callers (the scheduler and a person pressing the button, or two server processes) can never both start a sync of this business:
    # only the one that finds the flag down (or a run that crashed long ago: `running` still up but not `is_running`) takes it.
    claim = [BiBotConfig.business_id == business_id] + ([] if cfg.running else [BiBotConfig.running.is_not(True)])
    if db.execute(update(BiBotConfig).where(*claim).values(running=True, run_started_at=started)).rowcount != 1:
        db.rollback()
        return {"skipped": "already running"}
    db.commit()
    stats = {"source": "crawler", "pages": 0, "errors": 0, "blocked": 0, "queued": 0, "new_backlinks": 0, "new_backlinks_all": 0, "seeded": 0, "rendered": 0,
             "links_read": 0, "domains": 0, "error": None}
    try:
        biz = db.get(Business, business_id)
        if biz is not None:
            sync.sync_targets(db, biz)  # the site and saved competitors are always among the targets
        rows = db.execute(select(BiTrackedTarget.domain, BiTrackedTarget.is_competitor).where(BiTrackedTarget.business_id == business_id, BiTrackedTarget.monitoring_enabled.is_(True)).order_by(BiTrackedTarget.id)).all()
        tracked = [(d, bool(c)) for d, c in rows]
        mine = [d for d, _ in tracked]
        own_domains = [d for d, comp in tracked if not comp]
        release_connection(db)  # the targets are read: no connection is held while the crawler server answers (up to 90 s a request)
        stats["registered"] = register_domains(own_domains)  # the business's own site: the crawler starts crawling for backlinks to it
        stats["competitors_registered"] = register_competitors(own_domains[0] if own_domains else None, [d for d, comp in tracked if comp])  # and who its competitors are
        for domain in mine:
            try:
                r = sync_domain(db, domain, started)
            except cc.CrawlerError as exc:  # the crawler refused this domain (for instance one it has not been told about yet): say so, keep what is saved, and go on with the others
                stats["errors"] += 1
                stats["error"] = stats["error"] or f"{domain}: {str(exc)[:200]}"
                log.warning("Crawler sync of %s failed: %s", domain, exc)
                continue
            stats["domains"] += 1
            stats["seeded"] += 1 if r.get("seeded") else 0
            stats["links_read"] += r["read"]
            stats["new_backlinks_all"] += r["created"]
            stats["new_backlinks"] += r["created"]  # links to any domain this business tracks, as the local bot counted them
        if biz is not None and stats["domains"]:
            try:
                stats["handoff"] = tasks.after_run(db, biz, stats, since=prior_run)
            except Exception:  # scoring or task creation must never fail the sync
                db.rollback()
                log.exception("After-sync hand-off failed")
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        stats["errors"] += 1
        stats["error"] = f"{type(exc).__name__}: {exc}"
        log.exception("Crawler sync failed for business %s", business_id)
    finally:
        cfg = bot.get_config(db, business_id)
        cfg.running, cfg.last_run_at, cfg.last_stats = False, utcnow(), {**stats, "finished_at": utcnow().isoformat()}
        db.commit()
    return stats
