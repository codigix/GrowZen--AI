"""The backlink workspace: our own links as our crawler found them, each one with what matters (follow or nofollow, anchor, kind of site, DA / PA / spam score, whether it is
useful), the referring domains behind them, the sites that link to competitors but not to us, and an audit of what needs attention.

Everything is read from what the crawler already stored in this platform (see crawler_sync.py): nothing is fetched here and nothing is invented.
- follow / nofollow / sponsored / ugc: the link's rel attributes as the crawler read them.
- anchor type: branded, exact-match / commercial, generic, a bare address...
- kind of site (category): fixed rules on the address and the page (see services/backlink_checker.categorize).
- DA / PA / spam score: Moz, only when MOZ_ACCESS_ID and MOZ_SECRET_KEY are set, cached per domain; otherwise shown as "not measured".
- useful or not: our own judgement (relevance to the business and spam risk, AI when configured, plain rules otherwise), combined with the link's follow type and Moz's figures
  when there are any. It says why. It is not a Google, Moz or Ahrefs metric.
"""
from __future__ import annotations

import re
import threading
from collections import Counter, namedtuple
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, not_, or_, select
from sqlalchemy.orm import Session, aliased

from ..db import utcnow
from ..models import Business
from . import analytics, methods, quality
from .lifecycle import LIVE_STATES
from .models import Backlink, BacklinkObservation, BiBotConfig, BiDomain, BiDomainMetric, BiPage, BiTrackedTarget
from .urls import NOISE_PATH_PARTS, is_noise_page, is_referral_only, normalize_url

METRIC_TTL = timedelta(days=14)
MAX_LINKS = 5000
SITEWIDE_PAGES = 5  # kept for the figure shown beside the tiles
BOILERPLATE_PLACEMENTS = {"footer", "sidebar", "header", "nav", "navigation", "menu"}  # where a link sits on every page of its site
STATUS_LABEL = {"NEW": "New", "LIVE": "Live", "RESTORED": "Restored", "CHANGED": "Live (changed)", "BROKEN_TARGET": "Live (target page broken)", "REDIRECTED_SOURCE": "Live (source redirects)",
                "LOST_PENDING": "Maybe lost", "LOST_CONFIRMED": "Lost", "SOURCE_UNAVAILABLE": "Source unreachable", "UNKNOWN": "Unknown"}
HOW = {  # what to do, by the kind of site a competitor's link comes from
    "directory": "Create or claim a listing there with the same name, address and phone as your Google profile.",
    "blog": "Pitch a useful guest article or ask to be mentioned in a related post.",
    "news": "Send a short press note with something genuinely new (an event, a figure, an offer).",
    "forum": "Join the conversation and answer questions honestly; add a link only where it really helps.",
    "education": "Offer a talk, a sponsorship or a resource the institution can use.",
    "government": "Check whether a registration or a listing is open to your kind of business.",
    "reference": "Only if your business meets their notability rules: do not request it.",
    "social": "Create or complete the profile and link back to your website.",
    "comment": "Not worth chasing: comment links carry little value.",
    "website": "Write a short, personal message that says what you offer and why it helps their readers.",
}


def _aware(dt: datetime | None) -> datetime | None:
    return dt if dt is None or dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def own_domain(db: Session, business_id: int) -> str | None:
    return db.scalar(select(BiTrackedTarget.domain).where(BiTrackedTarget.business_id == business_id, BiTrackedTarget.is_competitor.is_(False)).order_by(BiTrackedTarget.id))


def brand_terms(b: Business, domain: str | None) -> set[str]:
    terms = {w for w in re.findall(r"[a-z0-9]{3,}", (b.name or "").lower())}
    if domain:
        terms.add(domain.split(".")[0])
    return terms


def follow_of(rel: list[str] | None) -> str:
    r = {x.lower() for x in (rel or [])}
    return "nofollow" if "nofollow" in r else "sponsored" if "sponsored" in r else "ugc" if "ugc" in r else "dofollow"


# ------------------------------------------------------------------------------------------------------------------------ Moz figures (cached)
def crawler_signals(db: Session, domains: list[str]) -> dict[str, dict[str, Any]]:
    """What our own crawler knows about each linking site, with no third-party score: how many live links and pages it gives the sites we track,
    how many different sites we track it links to, how many sites link to it, and since when we have known it. Real counts, nothing invented."""
    if not domains:
        return {}
    SD, TD = aliased(BiDomain), aliased(BiDomain)
    out: dict[str, dict[str, Any]] = {}
    given = db.execute(select(SD.registrable_domain, func.count(Backlink.id), func.count(func.distinct(Backlink.source_page_id)), func.count(func.distinct(TD.registrable_domain)), func.min(SD.first_discovered_at))
                       .select_from(Backlink).join(SD, SD.id == Backlink.source_domain_id).join(TD, TD.id == Backlink.target_domain_id)
                       .where(SD.registrable_domain.in_(domains), Backlink.current_status.in_(LIVE_STATES)).group_by(SD.registrable_domain)).all()
    for d, links, pages, sites, since in given:
        out[d] = {"links": links, "pages": pages, "sites_linked": sites, "since": _aware(since).isoformat() if since else None, "linked_by": 0, "sitewide": links >= 50 and pages >= 20}
    seen = db.execute(select(TD.registrable_domain, func.count(func.distinct(SD.registrable_domain)))
                      .select_from(Backlink).join(SD, SD.id == Backlink.source_domain_id).join(TD, TD.id == Backlink.target_domain_id)
                      .where(TD.registrable_domain.in_(domains), Backlink.current_status.in_(LIVE_STATES)).group_by(TD.registrable_domain)).all()
    for d, n in seen:
        out.setdefault(d, {"links": 0, "pages": 0, "sites_linked": 0, "since": None, "sitewide": False})["linked_by"] = n
    return out


def metrics_for(db: Session, domains: list[str]) -> dict[str, dict[str, Any]]:
    if not domains:
        return {}
    sig = crawler_signals(db, domains)
    out = {d: {"da": None, "pa": None, "spam": None, "ref_domains": None, "fetched_at": None, "crawler": c} for d, c in sig.items()}
    for m in db.scalars(select(BiDomainMetric).where(BiDomainMetric.domain.in_(domains))):
        out.setdefault(m.domain, {"crawler": None}).update({"source": m.source, "da": m.da, "pa": m.pa, "spam": m.spam_score, "ref_domains": m.linking_domains, "fetched_at": _aware(m.fetched_at).isoformat() if m.fetched_at else None})
    return out


APIFY_PER_PRESS = 20  # Apify bills per run: a press looks up at most this many sites, each once


def _refresh_apify(db: Session, wanted: list[str], have: dict[str, BiDomainMetric], limit: int, now, force: bool = False) -> dict[str, Any]:
    """DA, home-page PA and spam from Apify for the sites that have none (or stale ones). A site Apify has no figures for is left alone, so it is asked again next time."""
    from ..services import apify_metrics as am
    batch = wanted[:limit]
    if not batch:
        return {"configured": True, "refreshed": 0, "message": "Every site already has its figures."}
    n, failed = 0, []
    for r in am.check(batch, force=force):  # check() saves every real answer itself (and answers from the saved figures when they are under 24 h old)
        if r.get("scores"):
            n += 1
        else:
            failed.append(r)
    left = len(wanted) - len(batch)
    msg = f"Updated {n} site{'s' if n != 1 else ''} (from Apify)." if n else "Apify had no figures for these sites."
    if failed:
        msg += f" Could not read {len(failed)}: {failed[0].get('error')}."
    return {"configured": True, "refreshed": n, "message": msg + (f" {left} more are waiting: press again." if left else "")}


def refresh_metrics(db: Session, domains: list[str], limit: int = 50, force: bool = False) -> dict[str, Any]:
    """DA, PA and spam for the linking sites. Moz first (its figures are the ones people know); DataForSEO while Moz has no quota; Moz again as soon as it has quota, and
    sites that DataForSEO filled in meanwhile are then refreshed from Moz. Nothing is asked of a service that is not set up."""
    from ..services import backlink_checker as bc
    from ..services import apify_metrics as am
    if not bc.moz_configured() and not bc.dfs_configured() and not am.configured():
        return {"configured": False, "refreshed": 0, "message": "DA, PA and spam score need a data service: add APIFY_KEY_1 (Apify), or MOZ_ACCESS_ID and MOZ_SECRET_KEY, or DATAFORSEO_AUTH, to the backend settings."}
    now = utcnow()
    names = list(dict.fromkeys(domains))
    have = {m.domain: m for m in db.scalars(select(BiDomainMetric).where(BiDomainMetric.domain.in_(names or [""])))}

    def stale(d: str) -> bool:
        age = METRIC_TTL if d not in have or have[d].source != "apify" else am.ttl()  # Apify figures are valid for 24 h (APIFY_CACHE_HOURS), the others for 14 days
        return force or d not in have or not have[d].fetched_at or now - _aware(have[d].fetched_at) > age

    wanted = [d for d in names if stale(d)]
    if am.configured():
        return _refresh_apify(db, wanted, have, min(limit, APIFY_PER_PRESS), now, force)
    moz_note, used = "", {"moz": 0, "dfs": 0}
    done: set[str] = set()
    if bc.moz_available():
        upgrade = [d for d in names if d not in wanted and d in have and have[d].source != "moz"]  # filled by DataForSEO while Moz had no quota
        batch = (wanted + upgrade)[:limit]
        try:
            got = bc.moz_metrics([f"https://{d}/" for d in batch])
        except bc.CheckError as exc:
            moz_note = f"{exc} "
        else:
            for d in batch:
                m = got.get(f"https://{d}/") or got.get(d) or got.get(f"{d}/") or next((v for k, v in got.items() if k.lower().removeprefix("https://").removeprefix("www.").rstrip("/") == d), None)
                if not m or (m.get("da") is None and m.get("spam") is None):
                    continue
                row = have.get(d) or BiDomainMetric(domain=d)
                row.da, row.pa, row.spam_score, row.linking_domains, row.fetched_at, row.source = m.get("da"), m.get("pa"), m.get("spam"), m.get("ref_domains"), now, "moz"
                db.add(row)
                have[d] = row
                done.add(d)
                used["moz"] += 1
    elif bc.moz_configured():
        moz_note = f"{bc.MOZ_QUOTA_MSG} "
    left = [d for d in wanted if d not in done]
    if left and bc.dfs_configured():
        todo = left[:limit]
        try:
            dfs = bc.dfs_scores(todo, [f"https://{d}/" for d in todo])
        except bc.CheckError as exc:
            db.commit()
            return {"configured": True, "refreshed": used["moz"], "message": f"{moz_note}{exc}".strip()}
        for d in todo:
            site, home = dfs.get(d) or {}, dfs.get(f"https://{d}/") or {}
            row = have.get(d) or BiDomainMetric(domain=d)
            # a site with no data is recorded as asked (empty figures) so it is not billed again before the figures expire
            row.da, row.pa, row.spam_score, row.linking_domains, row.fetched_at, row.source = site.get("rank"), home.get("rank"), site.get("spam"), None, now, "dataforseo"
            db.add(row)
            if site.get("rank") is not None or site.get("spam") is not None:
                used["dfs"] += 1
        left = left[limit:]
    db.commit()
    n = used["moz"] + used["dfs"]
    parts = [f"{used['moz']} from Moz" if used["moz"] else "", f"{used['dfs']} from DataForSEO" if used["dfs"] else ""]
    msg = (f"Updated {n} site{'s' if n != 1 else ''} ({', '.join(x for x in parts if x)})." if n else "No service had figures for these sites (too new or too small).")
    return {"configured": True, "refreshed": n, "message": (moz_note + msg + (f" {len(left)} more are waiting: press again." if left else "")).strip()}


# ------------------------------------------------------------------------------------------------------------------------ is it useful?
def judge(follow: str, score: dict | None, metric: dict | None, category: str) -> dict[str, Any]:
    """useful | neutral | risky | unscored, with the reason in one sentence. Our judgement, not a third party's metric."""
    spam = (metric or {}).get("spam")
    da = (metric or {}).get("da")
    if score is None and not any((metric or {}).get(k) is not None for k in ("da", "spam")):
        return {"label": "unscored", "why": "Not judged yet: the domain has no relevance or spam score. Press “Score the links”."}
    risky = bool(score and score["verdict"] == "risky") or (spam is not None and spam >= 50)
    if risky:
        why = score["reason"] if score and score["verdict"] == "risky" else f"Moz spam score {spam}%."
        return {"label": "risky", "why": why}
    if category == "comment":
        return {"label": "neutral", "why": "A comment link: it carries little value."}
    cr = (metric or {}).get("crawler") or {}
    if cr.get("sitewide"):
        return {"label": "neutral", "why": f"{cr['links']} links from {cr['pages']} pages of one site: a repeated or sitewide link counts as about one link."}
    good = bool(score and score["verdict"] == "good") or (da is not None and da >= 30 and (spam is None or spam < 30))
    if follow == "dofollow" and good:
        return {"label": "useful", "why": (score["reason"] if score else f"A dofollow link from a site with DA {da}.")}
    if follow != "dofollow":
        return {"label": "neutral", "why": f"A {follow} link: it sends visitors and shows you are known, but passes little ranking value."}
    return {"label": "neutral", "why": (score["reason"] if score else "A dofollow link, but nothing says the site is a strong or relevant one.")}


# ------------------------------------------------------------------------------------------------------------------------ our links
# Lightweight stand-ins for Backlink and BiPage: every attribute downstream code reads off a `_rows()` row (_link_out, links(),
# domains(), domain_series(), and the other callers in overview.py/fix_agent.py), nothing more. A plain namedtuple hydrates far
# cheaper than a full ORM instance (no identity map, no instrumented attributes, no relationship machinery) for the thousands
# of rows a business with a large backlink profile can have.
_RowBacklink = namedtuple("_RowBacklink", "id rel_attributes anchor_text target_url placement current_status verification_status first_seen_at last_seen_at last_verified_at")
_RowPage = namedtuple("_RowPage", "id normalized_url title")


_NOISE_SQL = not_(or_(*(BiPage.normalized_url.like(f"%{p}%") for p in NOISE_PATH_PARTS)))


def _rows(db: Session, domain: str, states: set[str] | frozenset[str] | None = None, limit: int = MAX_LINKS):
    SD, TD = aliased(BiDomain), aliased(BiDomain)
    q = (select(Backlink.id, Backlink.rel_attributes, Backlink.anchor_text, Backlink.target_url, Backlink.placement, Backlink.current_status, Backlink.verification_status,
                Backlink.first_seen_at, Backlink.last_seen_at, Backlink.last_verified_at, BiPage.id.label("page_id"), BiPage.normalized_url, BiPage.title, SD.registrable_domain)
         .select_from(Backlink).join(BiPage, BiPage.id == Backlink.source_page_id).join(SD, SD.id == Backlink.source_domain_id)
         .join(TD, TD.id == Backlink.target_domain_id).where(TD.registrable_domain == domain, _NOISE_SQL))
    if states:
        q = q.where(Backlink.current_status.in_(states))
    rows = db.execute(q.order_by(Backlink.last_seen_at.desc().nullslast(), Backlink.id.desc()).limit(limit)).all()
    out = []
    for r in rows:
        if is_noise_page(r.normalized_url):  # likes / follow / tag pages saved by an earlier sync are not backlinks either
            continue
        bl = _RowBacklink(r.id, r.rel_attributes, r.anchor_text, r.target_url, r.placement, r.current_status, r.verification_status, r.first_seen_at, r.last_seen_at, r.last_verified_at)
        out.append((bl, _RowPage(r.page_id, r.normalized_url, r.title), r.registrable_domain))
    return out


def _authority_of(metric: dict | None) -> int | None:
    """Our Authority Score of the linking site, from the figures we hold (Domain Authority and spam score): None without them."""
    if not metric or metric.get("da") is None:
        return None
    from ..services import keyword_difficulty as kd  # noqa: PLC0415
    return kd.authority_score(metric.get("da"), metric.get("linking_domains"), metric.get("spam"), None)


def _link_out(bl: Backlink, page: BiPage, dom: str, score: dict | None, metric: dict | None, brand: set[str]) -> dict[str, Any]:
    from ..services import backlink_checker as bc
    follow = follow_of(bl.rel_attributes)
    cat = bc.categorize(page.normalized_url, bl.placement, page.title)
    j = judge(follow, score, metric, cat["key"])
    return {"id": bl.id, "source_url": page.normalized_url, "source_domain": dom, "source_title": page.title, "target_url": bl.target_url, "anchor": " ".join((bl.anchor_text or "").split()) or None,
            "anchor_type": analytics.classify_anchor(bl.anchor_text, brand), "link_type": "Image" if not (bl.anchor_text or "").strip() else "Text", "follow": follow, "rel": list(bl.rel_attributes or []), "placement": bl.placement,
            "status": bl.current_status, "status_label": STATUS_LABEL.get(bl.current_status, bl.current_status.title()), "is_live": bl.current_status in LIVE_STATES,
            "verified": bl.verification_status == "CRAWLER_VERIFIED", "first_seen": _aware(bl.first_seen_at).isoformat() if bl.first_seen_at else None, "is_new": bool(bl.first_seen_at and _aware(bl.first_seen_at) >= utcnow() - timedelta(days=NEW_DAYS)),
            "last_seen": _aware(bl.last_seen_at).isoformat() if bl.last_seen_at else None, "last_verified": _aware(bl.last_verified_at).isoformat() if bl.last_verified_at else None,
            "category": {"key": cat["key"], "label": cat["label"]}, "referral_only": is_referral_only(page.normalized_url, cat["key"]), "quality": ({"relevance": score["relevance"], "risk": score["risk"], "verdict": score["verdict"], "reason": score["reason"], "method": score["method"]} if score else None),
            "metrics": metric, "useful": j["label"], "useful_why": j["why"],
            "authority": _authority_of(metric)}


def _dedupe(out: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """One row per linking page and target: a page that links to the same target several times (header, sidebar, tags) is one backlink. Keeps the strongest record."""
    best: dict[tuple[str, str], tuple[tuple, dict[str, Any]]] = {}
    for x in out:
        k = (normalize_url(x["source_url"]), normalize_url(x["target_url"]))
        rank = (x["is_live"], x["verified"], x["follow"] == "dofollow", x["last_seen"] or "")
        if k not in best or rank > best[k][0]:
            best[k] = (rank, x)
    return [v[1] for v in best.values()]


def _scores_info(live: list[dict[str, Any]]) -> dict[str, Any]:
    """Whether DA, PA and spam can be fetched for this list (a data service is set up) and for how many of the sites they are still missing."""
    from ..services import backlink_checker as bc
    from ..services import apify_metrics as am
    configured = bc.moz_configured() or bc.dfs_configured() or am.configured()
    sites = {x["source_domain"] for x in live}
    asked = {x["source_domain"] for x in live if (x["metrics"] or {}).get("fetched_at")}
    got = {x["source_domain"] for x in live if (x["metrics"] or {}).get("da") is not None or (x["metrics"] or {}).get("spam") is not None}
    both = bc.moz_configured() and bc.dfs_configured()
    source = ("Apify" if am.configured() else "Moz, or DataForSEO while Moz has no quota" if both else "Moz" if bc.moz_configured() else "DataForSEO") if configured else None
    return {"configured": configured, "source": source, "moz_paused": bc.moz_paused(), "sites": len(sites), "missing": len(sites - asked) if configured else 0,
            "no_data": len(asked - got) if configured else 0}


def _is_best(x: dict[str, Any]) -> bool:
    """A live link that passes value (follow) from a site that is useful or has real authority."""
    return x["is_live"] and x["follow"] == "dofollow" and (x["useful"] == "useful" or ((x["metrics"] or {}).get("da") or 0) >= 30)


def _in_period(first_seen: str | None) -> bool:
    """The period chosen in the page header (Report filter): only what was first found within it. With no period chosen everything passes."""
    from ..services import report_filter as rf  # noqa: PLC0415
    f = rf.current()
    if not f.has_period:
        return True
    return bool(first_seen) and f.start.isoformat() <= first_seen[:10] <= f.end.isoformat()


NEW_DAYS = 7  # a link or site first found in the last week is marked New


def _is_new(x: dict[str, Any], days: int = 30) -> bool:
    return bool(x["is_live"] and x["first_seen"] and x["first_seen"] >= (utcnow() - timedelta(days=days)).isoformat())


def _is_lost_vital(x: dict[str, Any]) -> bool:
    """A link that was lost from a site worth having: restore these first."""
    return (not x["is_live"]) and (x["useful"] == "useful" or ((x["metrics"] or {}).get("da") or 0) >= 30)


ASCENDING = {"domain", "source", "anchor", "target", "type", "follow", "status"}  # the sorts that read A to Z first; the others start with the biggest or newest
PRESETS = {"best": _is_best, "new": _is_new, "lost_vital": _is_lost_vital}


def _attach_lost_reason(db: Session, rows: list[dict[str, Any]]) -> None:
    """Why a link that is gone is gone, from what our last check of its page saw: the page itself is gone, or the page answers and the link is no longer on it."""
    lost = [x for x in rows if not x["is_live"]]
    if not lost:
        return
    latest: dict[int, BacklinkObservation] = {}
    for o in db.scalars(select(BacklinkObservation).where(BacklinkObservation.backlink_id.in_([x["id"] for x in lost])).order_by(BacklinkObservation.observed_at)):
        latest[o.backlink_id] = o
    for x in lost:
        o = latest.get(x["id"])
        st = o.source_http_status if o else None
        if st in (404, 410):
            x["lost_reason"] = "Page removed"
        elif st is not None and st >= 500:
            x["lost_reason"] = "Page unavailable"
        elif x["status"] == "LOST_PENDING":
            x["lost_reason"] = "Not found on the last check"
        else:
            x["lost_reason"] = "Link removed"
    for x in lost:
        if x.get("expired"):
            x["lost_reason"] = "Expired: post it again"


def _mark_expired(db: Session, lost: list[dict[str, Any]]) -> None:
    """A link that is gone from a site that deletes posts after about a month has expired: it ran out, and the fix is to post it again (set from the Backlink Checker)."""
    from ..models import BacklinkCheck  # noqa: PLC0415
    from ..routers.backlink_check import _life  # noqa: PLC0415
    urls = {x["source_url"] for x in lost}
    if not urls:
        return
    got = {c.source_url: c for c in db.scalars(select(BacklinkCheck).where(BacklinkCheck.source_url.in_(urls)))}
    for x in lost:
        c = got.get(x["source_url"])
        if c is not None and _life({**(c.data or {}), "state": c.state}, True)["expired"]:
            x["expired"] = True


def links(db: Session, b: Business, *, status: str = "live", follow: str = "", category: str = "", useful: str = "", q: str = "", sort: str = "recent", limit: int = 50, offset: int = 0, preset: str = "", group: bool = False,
          kind: str = "", scope: str = "", page_first: bool = False, anchor: str | None = None, anchor_type: str = "", min_authority: int | None = None, max_authority: int | None = None, since_days: int = 0, _skip_lost_details: bool = False) -> dict[str, Any]:
    """`kind`: Text or Image. `min_authority` / `max_authority`: the Authority Score range. `since_days`: only links first found in that many days. `status` may also be `broken` (the page it points to is broken).
    `group`: `limit` and `offset` count SITES, not links, and every page of a site that is returned comes with it, so a site is never cut in half by the page size."""
    domain = own_domain(db, b.id)
    if not domain:
        return {"state": "no_target", "domain": None}
    scores = quality.scores_for(db, b.id)
    rows = _rows(db, domain)
    metrics = metrics_for(db, sorted({d for _, _, d in rows}))
    brand = brand_terms(b, domain)
    all_out = [_link_out(bl, page, dom, scores.get(dom), metrics.get(dom), brand) for bl, page, dom in rows]
    out = all_out  # the crawler already stores each link once: the list and every count show the links exactly as it holds them, with no second pass of de-duplication
    dup_hidden = 0
    referral: list[dict[str, Any]] = []  # directory and listing links are counted as backlinks too
    # Link scope: a domain-wide link is one the crawler found in a part of the page that repeats on every page of that site (footer, sidebar, header, menu).
    # Many links from one site are NOT domain-wide by themselves: a blog platform (Medium, Telegra.ph, a Blogspot blog) holds one link per post, each its own page-level link.
    for x in out:
        x["scope"] = "domain" if (x.get("placement") or "").lower() in BOILERPLATE_PLACEMENTS else "page"
    if not _skip_lost_details:
        _mark_expired(db, [x for x in out if not x["is_live"]])  # links that ran out on sites that delete posts: Expired, not Lost
    facets = {"status": Counter("live" if x["is_live"] else "expired" if x.get("expired") else "lost" for x in out), "follow": Counter(x["follow"] for x in out if x["is_live"]), "category": Counter(x["category"]["key"] for x in out if x["is_live"]),
              "useful": Counter(x["useful"] for x in out if x["is_live"])}
    live = [x for x in out if x["is_live"]]
    since_cut = (utcnow() - timedelta(days=since_days)).isoformat() if since_days else ""

    def keep(x: dict[str, Any]) -> bool:
        if preset in PRESETS and not PRESETS[preset](x):
            return False
        if status == "live" and not x["is_live"] or status == "lost" and (x["is_live"] or x.get("expired")) or status == "expired" and not x.get("expired") or status == "broken" and x["status"] != "BROKEN_TARGET":
            return False
        if kind and x["link_type"].lower() != kind.lower():
            return False
        if scope and x["scope"] != scope:
            return False
        if anchor_type and x["anchor_type"] != anchor_type:
            return False
        if anchor is not None and " ".join((x["anchor"] or "").lower().split()) != " ".join(anchor.lower().split()):  # the exact anchor text (case and spacing do not matter)
            return False
        if (min_authority is not None or max_authority is not None) and (x["authority"] is None or (min_authority is not None and x["authority"] < min_authority) or (max_authority is not None and x["authority"] > max_authority)):
            return False
        if since_days and not (x["first_seen"] and x["first_seen"] >= since_cut):
            return False
        if not since_days and not _in_period(x["first_seen"]):
            return False
        if follow and x["follow"] != follow or category and x["category"]["key"] != category or useful and x["useful"] != useful:
            return False
        needle = q.strip().lower()
        return not needle or needle in f"{x['source_url']} {x['anchor'] or ''} {x['target_url']} {x['source_title'] or ''}".lower()

    shown = [x for x in out if keep(x)]
    key_of = {"recent": lambda x: x["last_seen"] or "", "domain": lambda x: x["source_domain"], "da": lambda x: (x["metrics"] or {}).get("da") or -1, "source": lambda x: x["source_url"],
           "authority": lambda x: -1 if x["authority"] is None else x["authority"], "first": lambda x: x["first_seen"] or "", "last": lambda x: x["last_seen"] or "", "anchor": lambda x: (x["anchor"] or "").lower(),
           "target": lambda x: x["target_url"], "type": lambda x: x["link_type"], "follow": lambda x: x["follow"], "status": lambda x: x["status_label"]}
    flip = sort.startswith("-")  # "-name" is the same order the other way round
    sort = sort.lstrip("-")
    key = key_of.get(sort, key_of["recent"])
    shown.sort(key=key, reverse=(sort not in ASCENDING) != flip)
    if page_first:  # page-level links first (a domain-wide site is already one row under Referring Domains); the chosen order holds inside each kind
        shown.sort(key=lambda x: x["scope"] != "page")
    sites_total = len({x["source_domain"] for x in shown})
    if group:
        order: dict[str, list[dict[str, Any]]] = {}
        for x in shown:
            order.setdefault(x["source_domain"], []).append(x)
        page = [x for pages in list(order.values())[offset:offset + limit] for x in pages]
    else:
        page = shown[offset:offset + limit]
    if not _skip_lost_details:
        _attach_lost_reason(db, page)
    return {"state": "ok", "domain": domain, "referral_only": referral, "referral_domains": len({x["source_domain"] for x in referral}), "links": page, "total": len(shown), "sites_total": sites_total, "live_total": len(live), "duplicates_hidden": dup_hidden, "offset": offset, "limit": limit,
            "facets": {k: dict(v) for k, v in facets.items()}, "metrics_ready": bool(metrics), "scores": _scores_info(live),
            "tiles": {"all": len(out), "best": sum(1 for x in out if _is_best(x)), "new": sum(1 for x in out if _is_new(x)), "lost_vital": sum(1 for x in out if _is_lost_vital(x)), "lost": sum(1 for x in out if not x["is_live"] and not x.get("expired")), "expired": sum(1 for x in out if x.get("expired")), "broken": sum(1 for x in out if x["status"] == "BROKEN_TARGET"), "domain_wide": sum(1 for x in live if x["scope"] == "domain"), "page_level": sum(1 for x in live if x["scope"] == "page"), "sitewide_pages": SITEWIDE_PAGES}}


# ------------------------------------------------------------------------------------------------------------------------ referring domains
def domains(db: Session, b: Business, *, sort: str = "links", q: str = "", verdict: str = "", limit: int = 100, offset: int = 0) -> dict[str, Any]:
    domain = own_domain(db, b.id)
    if not domain:
        return {"state": "no_target", "domain": None}
    scores = quality.scores_for(db, b.id)
    rows = _rows(db, domain)
    metrics = metrics_for(db, sorted({d for _, _, d in rows}))
    brand = brand_terms(b, domain)
    from ..services import backlink_checker as bc
    groups: dict[str, dict[str, Any]] = {}
    for bl, page, dom in rows:
        g = groups.setdefault(dom, {"domain": dom, "links": 0, "live": 0, "lost": 0, "dofollow": 0, "nofollow": 0, "anchors": Counter(), "categories": Counter(), "pages": set(), "first_seen": None, "last_seen": None,
                                    "sample": page.normalized_url, "title": page.title})
        g["links"] += 1
        g["new"] = g.get("new", 0) + (1 if bl.first_seen_at and _aware(bl.first_seen_at) >= utcnow() - timedelta(days=NEW_DAYS) else 0)
        live = bl.current_status in LIVE_STATES
        g["live" if live else "lost"] += 1
        g.setdefault("statuses", Counter())[bl.current_status or "UNKNOWN"] += 1
        if live:
            g["dofollow" if follow_of(bl.rel_attributes) == "dofollow" else "nofollow"] += 1
            g["anchors"][" ".join((bl.anchor_text or "").split()) or "(no anchor)"] += 1
            _ck = bc.categorize(page.normalized_url, bl.placement, page.title)["key"]
            g["categories"][_ck] += 1
            g["referral"] = g.get("referral", 0) + (1 if is_referral_only(page.normalized_url, _ck) else 0)
            g["pages"].add(page.id)
        fs, ls = _aware(bl.first_seen_at), _aware(bl.last_seen_at)
        g["first_seen"] = min([x for x in (g["first_seen"], fs) if x], default=None)
        g["last_seen"] = max([x for x in (g["last_seen"], ls) if x], default=None)
    out = []
    for dom, g in groups.items():
        if not g["live"] and not g["lost"]:
            continue
        cat = g["categories"].most_common(1)[0][0] if g["categories"] else "website"
        follow = "dofollow" if g["dofollow"] >= g["nofollow"] and g["dofollow"] else "nofollow" if g["nofollow"] else "dofollow"
        sc, mt = scores.get(dom), metrics.get(dom)
        j = judge(follow, sc, mt, cat)
        out.append({"domain": dom, "referral_only": g["links"] > 0 and g.get("referral", 0) == g["links"], "links": g["links"], "live": g["live"], "lost": g["lost"], "statuses": dict(g.get("statuses", {})), "dofollow": g["dofollow"], "nofollow": g["nofollow"], "pages": len(g["pages"]), "category": {"key": cat, "label": bc.categorize(f"https://{dom}/", None, None)["label"] if cat == "website" else bc.categorize(g["sample"], None, g["title"])["label"]},
                    "anchors": [a for a, _ in g["anchors"].most_common(3)], "first_seen": g["first_seen"].isoformat() if g["first_seen"] else None, "last_seen": g["last_seen"].isoformat() if g["last_seen"] else None,
                    "is_new": bool(g["first_seen"] and g["first_seen"] >= utcnow() - timedelta(days=NEW_DAYS)), "new_links": g.get("new", 0),
                    "quality": ({"relevance": sc["relevance"], "risk": sc["risk"], "verdict": sc["verdict"], "reason": sc["reason"], "method": sc["method"]} if sc else None), "metrics": mt, "useful": j["label"], "useful_why": j["why"], "sample_url": g["sample"]})
    needle = q.strip().lower()
    out = [x for x in out if (not needle or needle in x["domain"]) and (not verdict or x["useful"] == verdict) and _in_period(x["first_seen"])]
    key = {"links": lambda x: -x["live"], "da": lambda x: -((x["metrics"] or {}).get("da") or -1), "domain": lambda x: x["domain"], "risk": lambda x: -((x["quality"] or {}).get("risk") or 0), "recent": lambda x: x["last_seen"] or ""}.get(sort, lambda x: -x["live"])
    out.sort(key=key, reverse=sort == "recent")
    crawler_rd: dict[str, dict] = {}
    try:
        from ..config import get_settings  # noqa: PLC0415
        from ..services import crawler_client as _cc  # noqa: PLC0415
        if get_settings().crawler_enabled:
            crawler_rd = _cc.all_referring_domains(domain)
    except Exception:  # the crawler being down never breaks the list: the local figures are still shown
        crawler_rd = {}
    for x in out:  # what the crawler itself counts for this site: its backlinks, how many pass value, when it saw them, and its own scores
        c = crawler_rd.get(x["domain"])
        x["crawler_rd"] = ({"backlinks": c.get("backlinks_count"), "dofollow": c.get("dofollow_count"), "first_seen": c.get("first_seen"), "last_seen": c.get("last_seen"),
                            "domain_rating": c.get("domain_rating"), "openpage_score": c.get("openpage_score")} if c else None)
    page = out[offset:offset + limit]
    from . import overview as _ov  # noqa: PLC0415
    ips = _ov._ips([x["domain"] for x in page[:150]])  # where each site is hosted, read from DNS (kept for hours); only for the first 150 so a long list stays fast
    for x in page:
        x["ip"] = ips.get(x["domain"])
        x["country"] = _ov.COUNTRY_TLDS.get(x["domain"].rsplit(".", 1)[-1])  # only a country ending names a country
    return {"state": "ok", "domain": domain, "domains": page, "total": len(out), "offset": offset, "limit": limit,
            "scores": _scores_info([{"source_domain": x["domain"], "metrics": x["metrics"]} for x in out])}


def domain_series(db: Session, b: Business, days: int = 182) -> dict[str, Any]:
    """Week by week (weeks start on Monday): the referring domains first found (New) and the ones lost (Lost: every link from the site is gone, counted in the week we last saw it).
    `days` = 0 starts at the first week with anything."""
    domain = own_domain(db, b.id)
    if not domain:
        return {"state": "no_target", "weeks": []}
    first: dict[str, datetime] = {}
    last: dict[str, datetime] = {}
    alive: set[str] = set()
    for bl, _page, dom in _rows(db, domain):
        fs, ls = _aware(bl.first_seen_at), _aware(bl.last_seen_at)
        if fs and (dom not in first or fs < first[dom]):
            first[dom] = fs
        if ls and (dom not in last or ls > last[dom]):
            last[dom] = ls
        if bl.current_status in LIVE_STATES:
            alive.add(dom)
    lost = {d: last[d] for d in last if d not in alive}

    def monday(dt: datetime) -> str:
        return (dt - timedelta(days=dt.weekday())).date().isoformat()
    now = utcnow()
    start = monday(now - timedelta(days=days)) if days else min([monday(x) for x in [*first.values(), *lost.values()]] or [monday(now)])
    new_by, lost_by = Counter(monday(x) for x in first.values()), Counter(monday(x) for x in lost.values())
    weeks: list[dict[str, Any]] = []
    cur = datetime.fromisoformat(start).date()
    end = datetime.fromisoformat(monday(now)).date()
    while cur <= end and len(weeks) < 600:
        k = cur.isoformat()
        weeks.append({"week": k, "new": new_by.get(k, 0), "lost": lost_by.get(k, 0)})
        cur += timedelta(days=7)
    return {"state": "ok", "domain": domain, "weeks": weeks, "total_new": sum(w["new"] for w in weeks), "total_lost": sum(w["lost"] for w in weeks)}


# ------------------------------------------------------------------------------------------------------------------------ where competitors have links and we do not
def hygiene_competitors(db: Session, b: Business) -> list[str]:
    from ..competitors import hygiene
    me = own_domain(db, b.id)
    return [d for d in hygiene.saved_competitor_domains(db, b) if d != me]


def opportunities(db: Session, b: Business, *, q: str = "", category: str = "", status: str = "", limit: int = 60) -> dict[str, Any]:
    from ..competitors import hygiene
    from ..services import backlink_checker as bc
    me = own_domain(db, b.id)
    comps = [d for d in hygiene.saved_competitor_domains(db, b) if d != me]
    if not me:
        return {"state": "no_target", "domain": None, "competitors": comps}
    if not comps:
        return {"state": "no_competitors", "domain": me, "competitors": []}
    gap = analytics.gap(db, me, comps)
    if not gap:
        return {"state": "ok", "domain": me, "competitors": comps, "opportunities": [], "total": 0, "note": "No site links to your competitors and not to you yet: the crawler is still learning their links."}
    gap = gap[:300]
    names = [g["domain"] for g in gap]
    context = quality.business_context(b)
    facts = quality.domain_facts(db, b.id, comps, names)
    scores = quality.scores_for(db, b.id)
    metrics = metrics_for(db, names)
    SD, TD = aliased(BiDomain), aliased(BiDomain)
    sample: dict[str, dict[str, Any]] = {}
    for bl, page, sdom, tdom in db.execute(select(Backlink, BiPage, SD.registrable_domain, TD.registrable_domain).join(BiPage, BiPage.id == Backlink.source_page_id).join(SD, SD.id == Backlink.source_domain_id)
                                           .join(TD, TD.id == Backlink.target_domain_id).where(SD.registrable_domain.in_(names), TD.registrable_domain.in_(comps), Backlink.current_status.in_(LIVE_STATES))
                                           .order_by(Backlink.id)):
        s = sample.setdefault(sdom, {"url": page.normalized_url, "title": page.title, "anchor": bl.anchor_text, "target": bl.target_url, "rel": bl.rel_attributes, "placement": bl.placement, "dofollow": 0, "total": 0})
        s["total"] += 1
        s["dofollow"] += 1 if follow_of(bl.rel_attributes) == "dofollow" else 0
    out = []
    for g in gap:
        dom = g["domain"]
        s = sample.get(dom)
        if not s:
            continue
        sc = scores.get(dom) or quality.rule_score(dom, facts.get(dom, {"links": 0, "pages": 0, "anchors": [], "placements": {}, "nofollow": 0, "titles": [], "snippets": []}), context)
        method = (scores.get(dom) or {}).get("method", "rules")
        cat = bc.categorize(s["url"], s["placement"], s["title"])
        follow = "dofollow" if s["dofollow"] * 2 >= s["total"] else "nofollow"
        mt = metrics.get(dom)
        j = judge(follow, {**sc, "method": method}, mt, cat["key"])
        if j["label"] == "risky":
            continue  # never suggest chasing a spammy site just because a competitor has it
        da = (mt or {}).get("da") or 0
        priority = sc["relevance"] * 0.5 + g["competitor_count"] * 15 + (15 if follow == "dofollow" else 0) + da * 0.3 - sc["risk"] * 0.5
        out.append({"domain": dom, "competitors": g["competitors"], "competitor_count": g["competitor_count"], "links": g["backlinks"], "category": {"key": cat["key"], "label": cat["label"]}, "follow": follow,
                    "sample": {"url": s["url"], "title": s["title"], "anchor": " ".join((s["anchor"] or "").split()) or None, "competitor_page": s["target"]},
                    "quality": {"relevance": sc["relevance"], "risk": sc["risk"], "verdict": sc["verdict"], "reason": sc["reason"], "method": method}, "metrics": mt, "useful": j["label"], "useful_why": j["why"],
                    "how": HOW.get(cat["key"], HOW["website"]), "priority_score": round(priority, 1), "action": methods.method_of(dom, cat["key"])})
    needle = q.strip().lower()
    out = [x for x in out if (not needle or needle in x["domain"]) and (not category or x["category"]["key"] == category)]
    from .models import BiOpportunity
    states = {r.domain: r for r in db.scalars(select(BiOpportunity).where(BiOpportunity.business_id == b.id))}
    for x in out:
        st = states.get(x["domain"])
        x["status"] = st.status if st else "new"
        x["note"] = st.note if st else None
        x["has_advice"] = bool(st and st.advice)
    if status:
        out = [x for x in out if x["status"] == status]
    else:
        out = [x for x in out if x["status"] != "skipped"]
    out.sort(key=lambda x: -x["priority_score"])
    for i, x in enumerate(out):
        x["priority"] = "high" if i < 8 and x["priority_score"] >= 45 else "medium" if x["priority_score"] >= 30 else "low"
    return {"state": "ok", "domain": me, "competitors": comps, "opportunities": out[:limit], "total": len(out)}


# ------------------------------------------------------------------------------------------------------------------------ what needs attention
def audit(db: Session, b: Business) -> dict[str, Any]:
    domain = own_domain(db, b.id)
    if not domain:
        return {"state": "no_target", "domain": None}
    data = links(db, b, status="all", limit=MAX_LINKS)
    allrows = data["links"]
    live = [x for x in allrows if x["is_live"]]
    lost = [x for x in allrows if not x["is_live"]]
    items: list[dict[str, Any]] = []
    risky = [x for x in live if x["useful"] == "risky"]
    if risky:
        doms = sorted({x["source_domain"] for x in risky})
        items.append({"key": "risky", "severity": "serious", "title": f"{len(risky)} link{'s' if len(risky) != 1 else ''} from {len(doms)} risky site{'s' if len(doms) != 1 else ''}", "why": "These links look spammy, paid or automated, and can drag your site down.",
                      "fix": "Ask the site to remove the link; if it will not, add the domain to the disavow file.", "examples": [{"url": x["source_url"], "note": x["useful_why"]} for x in risky[:5]], "count": len(risky),
                      "action": {"label": "Download disavow file", "href": f"/api/v1/businesses/{b.id}/backlink-intel/disavow?domain={domain}"}})
    if lost:
        items.append({"key": "lost", "severity": "warning", "title": f"{len(lost)} link{'s' if len(lost) != 1 else ''} lost", "why": "A link that was there is gone: the page was removed, edited or the link deleted.",
                      "fix": "Check the page. If it was removed by mistake, ask the owner to restore it.", "examples": [{"url": x["source_url"], "note": f"{x['status_label']} · last seen {(x['last_seen'] or '')[:10]}"} for x in lost[:5]], "count": len(lost)})
    nofollow = [x for x in live if x["follow"] != "dofollow"]
    if live and len(nofollow) / len(live) > 0.6:
        items.append({"key": "nofollow", "severity": "info", "title": f"{round(len(nofollow) / len(live) * 100)}% of your links are nofollow, sponsored or ugc", "why": "These links bring visitors but pass little ranking value, so your link profile is weaker than the count suggests.",
                      "fix": "Aim for editorial dofollow links: guest articles, partners, local associations and relevant directories.", "examples": [{"url": x["source_url"], "note": x["follow"]} for x in nofollow[:4]], "count": len(nofollow)})
    money = [x for x in live if x["anchor_type"] == "money"]
    if live and len(money) / len(live) > 0.3:
        items.append({"key": "anchors", "severity": "warning", "title": f"{round(len(money) / len(live) * 100)}% of anchors are keyword or commercial phrases", "why": "A profile where most anchors are exact keywords looks manipulated to Google.",
                      "fix": "Earn links with your brand name and plain words as the anchor. Never ask a site to use a keyword anchor.", "examples": [{"url": x["source_url"], "note": f"anchor “{x['anchor']}”"} for x in money[:4]], "count": len(money)})
    unscored = [x for x in live if x["useful"] == "unscored"]
    if unscored:
        items.append({"key": "unscored", "severity": "info", "title": f"{len(unscored)} link{'s' if len(unscored) != 1 else ''} not judged yet", "why": "Their sites have no relevance or spam score yet, so they could be good or bad.",
                      "fix": "Press “Score the links” on the Referring domains page.", "examples": [{"url": x["source_url"], "note": "no score"} for x in unscored[:4]], "count": len(unscored)})
    sitewide = Counter(x["source_domain"] for x in live)
    heavy = [d for d, n in sitewide.items() if n >= 20]
    if heavy:
        items.append({"key": "sitewide", "severity": "info", "title": f"{len(heavy)} site{'s' if len(heavy) != 1 else ''} link to you 20 times or more", "why": "Many links from one site (often a footer) count as roughly one link.",
                      "fix": "Do not count these as separate wins; ask for a single, editorial link instead.", "examples": [{"url": d, "note": f"{sitewide[d]} links"} for d in heavy[:4]], "count": len(heavy)})
    found = {i["key"] for i in items}
    n_live = len(live)
    passed = []
    if n_live:
        for key, title, detail in (
            ("risky", "No risky links", "No live link looks spammy, paid or automated."),
            ("lost", "No lost links", "Every link we found is still there."),
            ("nofollow", "Healthy follow mix", f"{round(sum(1 for x in live if x['follow'] == 'dofollow') / n_live * 100)}% of your links are dofollow."),
            ("anchors", "Natural anchor words", "Most anchors are your brand or plain words, not exact keywords."),
            ("unscored", "Every link is judged", "All linking sites have a relevance or spam reading."),
            ("sitewide", "No repeated sitewide links", "No single site gives you 20 links or more."),
        ):
            if key not in found:
                passed.append({"key": key, "title": title, "detail": detail})
    weight = {"serious": 25, "warning": 10, "info": 3}
    score = max(0, 100 - sum(weight.get(i["severity"], 0) for i in items)) if n_live or lost else None
    counts = {k: sum(1 for i in items if i["severity"] == k) for k in ("serious", "warning", "info")}
    ref_sites = len({x["source_domain"] for x in live})
    return {"state": "ok", "domain": domain, "items": items, "passed": passed, "score": score, "counts": counts, "live": n_live, "lost": len(lost), "sites": ref_sites,
            "healthy": not any(i["severity"] in ("serious", "warning") for i in items)}


# ------------------------------------------------------------------------------------------------------------------------ the summary and where the data is used
_counted: dict[int, tuple[float, dict[str, int]]] = {}
_counted_locks: dict[int, threading.Lock] = {}
_counted_locks_guard = threading.Lock()  # held only to create/fetch a business's own lock, never during the computation itself


def _lock_for(business_id: int) -> threading.Lock:
    with _counted_locks_guard:
        lock = _counted_locks.get(business_id)
        if lock is None:
            lock = _counted_locks[business_id] = threading.Lock()
        return lock


def counts(db: Session, b: Business) -> dict[str, int]:
    """THE backlink figures of the project's own site, the same everywhere (overview, audit, sidebar, dashboard, assistant): live backlinks (a link counted once, noise pages and
    link-directory entries left out), the sites with at least one live link (directory and submission sites count here: they are real referring sites) and the lost links.
    Kept for a minute because several panels ask for it at once. A business's own lock means concurrent callers that all miss the cache compute it once and share the result,
    instead of each redoing the same backlink read (a cache stampede)."""
    import time as _t  # noqa: PLC0415
    hit = _counted.get(b.id)
    if hit and _t.time() - hit[0] < 60:
        return hit[1]
    with _lock_for(b.id):
        hit = _counted.get(b.id)  # another caller may have just finished computing it while this one waited for the lock
        if hit and _t.time() - hit[0] < 60:
            return hit[1]
        domain = own_domain(db, b.id)
        if not domain:
            return {"backlinks": 0, "referring_domains": 0, "lost": 0, "crawler_verified": 0}
        rows = _rows(db, domain)
        live = [(bl, pg, dom) for bl, pg, dom in rows if bl.current_status in LIVE_STATES]
        doms = {dom for _, _, dom in live}
        out = {"backlinks": len(live), "referring_domains": len(doms), "lost": len(rows) - len(live), "crawler_verified": sum(1 for bl, _, _ in live if bl.verification_status == "CRAWLER_VERIFIED")}
        _counted[b.id] = (_t.time(), out)
        return out


def summary(db: Session, b: Business) -> dict[str, Any]:
    from ..config import get_settings
    from ..models import AgentTask, GrowthAction
    from ..services import backlink_checker as bc
    domain = own_domain(db, b.id)
    s = get_settings()
    cfg = db.scalar(select(BiBotConfig).where(BiBotConfig.business_id == b.id))
    crawler = {"configured": s.crawler_enabled, "last_sync_at": _aware(cfg.last_run_at).isoformat() if cfg and cfg.last_run_at else None, "last_error": ((cfg.last_stats or {}).get("error") if cfg else None),
               "domains": (cfg.last_stats or {}).get("domains") if cfg else None, "links_read": (cfg.last_stats or {}).get("links_read") if cfg else None, "running": bool(cfg and cfg.running)}
    from ..services import apify_metrics as _am
    moz = {"configured": bc.moz_configured() or bc.dfs_configured() or _am.configured()}  # a data service that can give DA, PA and spam (Moz or DataForSEO)
    if not domain:
        return {"state": "no_target", "domain": None, "crawler": crawler, "moz": moz}
    data = links(db, b, status="all", limit=MAX_LINKS)
    rows = data["links"]
    live = [x for x in rows if x["is_live"]]
    since = utcnow() - timedelta(days=30)
    new30 = sum(1 for x in live if x["first_seen"] and datetime.fromisoformat(x["first_seen"]) >= since)
    lost30 = sum(1 for x in rows if not x["is_live"] and x["last_seen"] and datetime.fromisoformat(x["last_seen"]) >= since)
    das = [(x["metrics"] or {}).get("da") for x in live if (x["metrics"] or {}).get("da") is not None]
    doms = {x["source_domain"] for x in live} | {x["source_domain"] for x in data.get("referral_only", []) if x["is_live"]}  # the same sites as everywhere: see counts()
    follow = Counter(x["follow"] for x in live)
    useful = Counter(x["useful"] for x in live)
    anchors = Counter(x["anchor_type"] for x in live)
    cats = Counter(x["category"]["key"] for x in live)
    bl_tasks = db.scalars(select(GrowthAction).where(GrowthAction.business_id == b.id, GrowthAction.period == "fix", GrowthAction.key.like("fix.bl.%"), GrowthAction.status.in_(("todo", "done", "unverified", "failed", "blocked")))).all()
    outreach = db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.agent == "outreach", AgentTask.status.in_(("pending", "approved")))).all() if hasattr(AgentTask, "status") else []
    used = [
        {"where": "Growth Plan", "what": f"{len(bl_tasks)} open backlink task{'s' if len(bl_tasks) != 1 else ''}: ask sites that link to competitors, grow referring domains, fix risky links.", "to": "/growth#issues"},
        {"where": "Journey, Build and check backlinks", "what": "“Build and check backlinks” turns green when working backlinks are confirmed by the crawler.", "to": "/dashboard"},
        {"where": "Weekly and monthly reports", "what": "Referring domains and links gained or lost are part of the report that is emailed.", "to": "/growth#reports"},
        {"where": "Outreach and approvals", "what": f"{len(outreach)} removal or outreach draft{'s' if len(outreach) != 1 else ''} waiting for your approval. Nothing is sent without it.", "to": "/google-posts"},
        {"where": "Backlink Checker", "what": "Check any list of links: is it working, follow or nofollow, the anchor, DA / PA / spam score.", "to": "/backlink-checker"},
    ]
    return {"state": "ok", "domain": domain, "crawler": crawler, "moz": moz, "totals": {"live": len(live), "lost": len(rows) - len(live), "new_30d": new30, "lost_30d": lost30, "referring_domains": len(doms),
            "dofollow": follow.get("dofollow", 0), "nofollow": len(live) - follow.get("dofollow", 0), "dofollow_share": round(follow.get("dofollow", 0) / len(live) * 100) if live else None,
            "avg_da": round(sum(das) / len(das), 1) if das else None, "verified": sum(1 for x in live if x["verified"])},
            "useful": dict(useful), "follow": dict(follow), "anchors": dict(anchors), "categories": dict(cats), "used_in": used}
