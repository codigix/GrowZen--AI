"""The backlink workspace API: /businesses/{id}/backlink-hub/... (read from what the crawler stored; Moz figures only on request)."""
import threading
import time

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import current_user
from ..db import get_db
from ..deps import get_business
from ..models import Business
from . import hub, pitch, playbook

_OVERVIEW_MEMO: dict = {}
OVERVIEW_TTL = 60.0
OVERVIEW_STALE = 3600.0
_REFRESHING: set = set()

router = APIRouter(prefix="/businesses/{business_id}/backlink-hub", tags=["backlinks"], dependencies=[Depends(current_user)])


@router.get("/overview")
def overview(b: Business = Depends(get_business), db: Session = Depends(get_db), months: int = Query(0, ge=0, le=1830)) -> dict:
    """The backlink overview of the project's website: authority, referring domains and backlinks over time, new and lost, anchors, follow types, TLDs, hosting and top pages."""
    from . import overview as backlink_overview
    key = (b.id, months)
    hit = _OVERVIEW_MEMO.get(key)
    age = time.monotonic() - hit[0] if hit else None
    if hit and age < OVERVIEW_TTL:  # opened again within a minute: no rebuild (it reads every link and asks Moz, Search Console and DNS)
        return hit[1]
    if hit and age < OVERVIEW_STALE:  # older but recent: show it now and rebuild in the background, so the next visit is fresh and this one is instant
        _refresh_in_background(key)
        return hit[1]
    return _build_overview(db, b, months, key)


def _build_overview(db: Session, b: Business, months: int, key: tuple) -> dict:
    from . import overview as backlink_overview
    out = backlink_overview.overview(db, b, months)
    if len(_OVERVIEW_MEMO) > 64:
        _OVERVIEW_MEMO.clear()
    _OVERVIEW_MEMO[key] = (time.monotonic(), out)
    return out


def _refresh_in_background(key: tuple) -> None:
    if key in _REFRESHING:
        return
    _REFRESHING.add(key)

    def work() -> None:
        from ..db import SessionLocal
        s = SessionLocal()
        try:
            b = s.get(Business, key[0])
            if b:
                _build_overview(s, b, key[1], key)
        except Exception:  # noqa: BLE001 -- the next visit simply rebuilds it
            pass
        finally:
            s.close()
            _REFRESHING.discard(key)

    threading.Thread(target=work, daemon=True).start()


@router.get("/authority-history")
def authority_history(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The Authority Score readings kept so far, one a day."""
    from . import overview as backlink_overview
    return backlink_overview.authority_history(db, b)


@router.get("/domain-pages")
def domain_pages(site: str = Query(..., max_length=200), b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The pages of one linking site that link to the project, with each page's language, mobile setup and link counts read now."""
    from . import overview as backlink_overview
    return backlink_overview.domain_pages(db, b, site)


@router.get("/traffic")
def traffic(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Monthly visits (Similarweb) and Google clicks in total and by country (Search Console) of the project's website."""
    from . import overview as backlink_overview
    return backlink_overview.traffic(db, b)


@router.get("/traffic/ga4")
def traffic_ga4(b: Business = Depends(get_business), db: Session = Depends(get_db), user=Depends(current_user)) -> dict:
    """The visits that really came from other websites (Google Analytics 4, channel Referral) in the last 28 days and the 28 before, with the sites they came from.
    {state: "not_connected", message} when the project's Analytics is not connected yet: the page then keeps the Similarweb estimate."""
    from datetime import date, timedelta  # noqa: PLC0415

    from .. import access  # noqa: PLC0415
    from ..services import ga4, provider_cache  # noqa: PLC0415
    try:
        props = access.ga4_properties(db, user, b)
    except HTTPException as exc:
        return {"state": "not_connected", "message": str(exc.detail if isinstance(exc.detail, str) else (exc.detail or {}).get("message") or "Connect Google Analytics for this project.")}
    except Exception as exc:  # noqa: BLE001
        return {"state": "not_connected", "message": f"Google Analytics could not be read ({str(exc)[:100]})."}
    if not props:
        return {"state": "not_connected", "message": "No Google Analytics property measures this website yet."}
    prop = props[0]["property"]
    end = date.today() - timedelta(days=1)
    key = f"{prop}:{end}"
    kept = provider_cache.get("bl_ga4_referrals2", key, 0.05)
    if kept is not None:
        return kept
    # The same rows as Analytics' Source / medium report with medium "referral": a visit that came by a link on another website. That includes links on LinkedIn, Tumblr or Facebook
    # (Analytics files those under the Social channel, so the Referral channel alone would miss them). Search engines that Analytics also marks as referral (search.google.com,
    # duckduckgo.com...) and the site's own address are not backlinks and are left out.
    import re  # noqa: PLC0415
    own = hub.own_domain(db, b.id) or ""
    not_links = r"(^|\.)(google|bing|duckduckgo|yahoo|baidu|yandex|ecosia|brave|ask|startpage|qwant|naver|seznam)\." + (r"|(^|\.)" + re.escape(own) + "$" if own else "")
    referral = {"andGroup": {"expressions": [
        {"filter": {"fieldName": "sessionMedium", "stringFilter": {"matchType": "EXACT", "value": "referral"}}},
        {"notExpression": {"filter": {"fieldName": "sessionSource", "stringFilter": {"matchType": "PARTIAL_REGEXP", "value": not_links, "caseSensitive": False}}}}]}}

    def q(start, stop, dims=None, filt=None, limit=10):
        body = ga4._body(start, stop, ["sessions", "totalUsers"], dims, limit, "sessions")
        if filt:
            body["dimensionFilter"] = filt
        return ga4.Ga4(b.connection).run(prop, body)
    try:
        now_s, now_e = end - timedelta(days=27), end
        prev_s, prev_e = end - timedelta(days=55), end - timedelta(days=28)
        cur, prev = q(now_s, now_e, None, referral, 1), q(prev_s, prev_e, None, referral, 1)
        allv = q(now_s, now_e, None, None, 1)
        src = q(now_s, now_e, ["sessionSource"], referral, 10)
    except ga4.Ga4Error as exc:
        return {"state": "error", "message": str(exc)}
    n, p = (cur[0] if cur else {}), (prev[0] if prev else {})
    sessions, before = int(n.get("sessions", 0)), int(p.get("sessions", 0))
    total = int((allv[0] if allv else {}).get("sessions", 0))
    out = {"state": "ok", "property": props[0].get("name"), "days": 28, "sessions": sessions, "users": int(n.get("totalUsers", 0)), "previous": before,
           "change": round(100 * (sessions - before) / before, 1) if before else None, "total_sessions": total, "share": round(100 * sessions / total, 1) if total else None,
           "sources": [{"source": r.get("sessionSource"), "sessions": int(r.get("sessions", 0))} for r in src]}
    provider_cache.put("bl_ga4_referrals2", key, out)
    return out


class CompareIn(BaseModel):
    domains: list[str] = Field(min_length=1, max_length=4)


@router.post("/compare")
def compare(body: CompareIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The project's website beside up to four competitors: authority, referring domains, backlinks, hosting, link kinds, categories, authority ranges and link opportunities."""
    from ..services import url_overview as uo
    from . import overview as backlink_overview
    try:
        return backlink_overview.compare(db, b, body.domains)
    except uo.UrlError as exc:
        raise HTTPException(400, str(exc)) from exc


@router.get("/pages")
def pages(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The pages of the project's website with their backlinks, referring domains, links in and out, and whether they load (read now)."""
    from . import overview as backlink_overview
    return backlink_overview.pages_report(db, b)


_OUTBOUND_MEMO: dict = {}
_OUTBOUND_TTL = 7200.0  # 2 hours
_OUTBOUND_LOCK: dict = {}  # per-business lock to prevent duplicate crawls


@router.get("/outbound")
def outbound(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The websites this project's own site links to, cached for 2 hours."""
    from . import overview as backlink_overview
    key = b.id
    hit = _OUTBOUND_MEMO.get(key)
    if hit and time.monotonic() - hit[0] < _OUTBOUND_TTL:
        return hit[1]
    lock = _OUTBOUND_LOCK.setdefault(key, threading.Lock())
    if not lock.acquire(blocking=False):
        if hit:
            return hit[1]
        lock.acquire()
    try:
        hit = _OUTBOUND_MEMO.get(key)
        if hit and time.monotonic() - hit[0] < _OUTBOUND_TTL:
            return hit[1]
        result = backlink_overview.outbound(db, b)
        if result.get("state") == "ok":
            _OUTBOUND_MEMO[key] = (time.monotonic(), result)
        return result
    finally:
        lock.release()


@router.get("/summary")
def summary(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    return hub.summary(db, b)


@router.get("/links")
def links(b: Business = Depends(get_business), db: Session = Depends(get_db), status: str = Query("live", pattern="^(live|lost|broken|all)$"), follow: str = Query("", pattern="^(|dofollow|nofollow|sponsored|ugc)$"),
          category: str = Query("", max_length=30), useful: str = Query("", pattern="^(|useful|neutral|risky|unscored)$"), q: str = Query("", max_length=200),
          sort: str = Query("recent", pattern="^-?(recent|domain|da|source|authority|first|last|anchor|target|type|follow|status)$"), limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
          preset: str = Query("", pattern="^(|best|new|lost_vital)$"), group: bool = Query(False), kind: str = Query("", pattern="^(|text|image|Text|Image)$"), scope: str = Query("", pattern="^(|domain|page)$"), page_first: bool = Query(False), anchor: str | None = Query(None, max_length=300), anchor_type: str = Query("", pattern="^(|money|compound|branded|organic|other|naked|empty|generic)$"),
          min_authority: int | None = Query(None, ge=0, le=100), max_authority: int | None = Query(None, ge=0, le=100), since_days: int = Query(0, ge=0, le=3650)) -> dict:
    return hub.links(db, b, status=status, follow=follow, category=category, useful=useful, q=q, sort=sort, limit=limit, offset=offset, preset=preset, group=group,
                     kind=kind, scope=scope, page_first=page_first, anchor=anchor, anchor_type=anchor_type, min_authority=min_authority, max_authority=max_authority, since_days=since_days)


class FactItem(BaseModel):
    id: int
    source_url: str = Field(max_length=2000)
    target_url: str = Field(max_length=2000)


class FactsIn(BaseModel):
    items: list[FactItem] = Field(max_length=30)


@router.post("/link-facts")
def link_facts(body: FactsIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The facts of the pages that carry some links (language, mobile setup, link counts, where the link sits), read from the pages and kept for a few days."""
    from . import pagefacts
    return pagefacts.link_facts(db, b, [x.model_dump() for x in body.items])


@router.get("/domains-series")
def domains_series(b: Business = Depends(get_business), db: Session = Depends(get_db), days: int = Query(182, ge=0, le=3650)) -> dict:
    """The new and lost referring domains, week by week, for the chart at the top of the Referring domains page."""
    return hub.domain_series(db, b, days)


@router.get("/domains")
def domains(b: Business = Depends(get_business), db: Session = Depends(get_db), sort: str = Query("links", pattern="^(links|da|domain|risk|recent)$"), q: str = Query("", max_length=200),
            verdict: str = Query("", pattern="^(|useful|neutral|risky|unscored)$"), limit: int = Query(100, ge=1, le=3000), offset: int = Query(0, ge=0)) -> dict:
    return hub.domains(db, b, sort=sort, q=q, verdict=verdict, limit=limit, offset=offset)


@router.get("/opportunities")
def opportunities(b: Business = Depends(get_business), db: Session = Depends(get_db), q: str = Query("", max_length=200), category: str = Query("", max_length=30), status: str = Query("", pattern="^(|new|planned|contacted|live|skipped)$"),
                  limit: int = Query(60, ge=1, le=200)) -> dict:
    return hub.opportunities(db, b, q=q, category=category, status=status, limit=limit)


@router.get("/audit")
def audit(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    from . import overview as backlink_overview
    return {**hub.audit(db, b), "report": backlink_overview.toxicity_report(db, b)}


@router.get("/audit/report")
def audit_report(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The Backlink Audit's working data: referring domains with their toxic markers and decision, target pages, and the links found and lost."""
    from . import audit as backlink_audit
    return backlink_audit.report(db, b)


class DisavowText(BaseModel):
    text: str = Field(max_length=2_000_000)


class NoteIn(BaseModel):
    domain: str = Field(min_length=3, max_length=255)
    note: str = Field(max_length=500)


@router.put("/audit/note")
def audit_note(body: NoteIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Keep a comment about a referring domain."""
    from . import audit as backlink_audit
    return backlink_audit.set_note(db, b, body.domain, body.note)


class ImportRow(BaseModel):
    source_url: str = Field(max_length=2000)
    target_url: str = Field(max_length=2000)
    anchor: str | None = Field(default=None, max_length=500)
    rel: str | None = Field(default=None, max_length=100)
    first_seen: str | None = Field(default=None, max_length=40)


class ImportIn(BaseModel):
    rows: list[ImportRow] = Field(max_length=5000)


@router.post("/audit/import")
def audit_import(body: ImportIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Add backlinks found by another tool (read from a CSV on the page) to the audit."""
    from . import audit as backlink_audit
    return backlink_audit.start_import(db, b, [x.model_dump() for x in body.rows])


@router.get("/audit/import/status")
def audit_import_status(b: Business = Depends(get_business)) -> dict:
    """How far a long import has got."""
    from . import audit as backlink_audit
    return backlink_audit.import_view(backlink_audit._IMPORTS.get(b.id))


class ThemesIn(BaseModel):
    themes: list[str] = Field(max_length=25)


@router.get("/audit/themes")
def audit_themes(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The 25 themes a site can belong to, the ones picked for this project, and a suggestion made from the business."""
    from . import audit as backlink_audit
    return backlink_audit.get_themes(db, b)


@router.put("/audit/themes")
def audit_themes_save(body: ThemesIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    from . import audit as backlink_audit
    try:
        return backlink_audit.set_themes(db, b, body.themes)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/audit/disavow/draft")
def audit_disavow_draft(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """A draft disavow file (Google's format) for the toxic sites still waiting for a decision. A person checks it and uploads it in Search Console."""
    from . import audit as backlink_audit
    return backlink_audit.disavow_draft(db, b)


@router.get("/audit/disavow/spam")
def audit_disavow_spam(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The disavow file for real spam only (a toxic site that also shows a spam marker of its own). Own and client sites are never listed. A person uploads it in Search Console."""
    from . import curate
    return curate.run(db, b) or {"whitelisted": 0, "spam": 0, "file": ""}


@router.get("/audit/health")
def audit_health(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The Overall Toxicity verdict and what still needs a decision, kept for a few hours: cheap enough for the sidebar to ask on every page."""
    from . import audit as backlink_audit
    return backlink_audit.health(db, b)


@router.get("/audit/gsc")
def audit_gsc(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The Search Console connection of this project: account, matching property, and what to do if it is missing."""
    from . import audit as backlink_audit
    return backlink_audit.search_console_status(db, b)


@router.get("/audit/mailbox")
def audit_mailbox(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Whether removal requests can be emailed from here, and where replies go."""
    from . import audit as backlink_audit
    return backlink_audit.mailbox(db, b)


class MailboxIn(BaseModel):
    reply_to: str = Field(min_length=5, max_length=255)
    test: bool = True


@router.post("/audit/mailbox")
def audit_mailbox_connect(body: MailboxIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Save the reply address and send a test message to it."""
    from . import audit as backlink_audit
    try:
        return backlink_audit.connect_mailbox(db, b, body.reply_to, body.test)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.post("/audit/disavow/import")
def audit_disavow_import(body: DisavowText, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Add the `domain:` lines of an existing Google disavow file to the disavow list."""
    from . import audit as backlink_audit
    return backlink_audit.import_disavow(db, b, body.text)


@router.post("/audit/disavow/confirm")
def audit_disavow_confirm(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The disavow file was uploaded to Google: every site marked for disavow becomes disavowed."""
    from . import audit as backlink_audit
    return {"confirmed": backlink_audit.confirm_disavow(db, b)}


@router.post("/metrics/refresh")
def refresh_metrics(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Ask Moz for DA, PA and spam score of this project's linking domains (and the best prospects) that have none yet."""
    me = hub.own_domain(db, b.id)
    names: list[str] = []
    if me:
        # every referring domain (not just the sites behind the 200 newest links: a few sitewide sites can fill those 200 and hide the rest)
        names = [x["domain"] for x in hub.domains(db, b, sort="links", limit=2000).get("domains", [])]
        names += [x["domain"] for x in hub.opportunities(db, b, limit=30).get("opportunities", [])]
    return hub.refresh_metrics(db, list(dict.fromkeys(names)))


class StatusIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    status: str = Field(pattern="^(planned|contacted|live|skipped)$")
    note: str | None = Field(default=None, max_length=500)
    source: str = Field(default="competitor", pattern="^(competitor|ai|manual)$")
    name: str | None = Field(default=None, max_length=160)


@router.get("/plan")
def plan(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The link-building plan: every place being worked on and how far along it is."""
    return playbook.plan(db, b)


@router.post("/plan")
def set_status(body: StatusIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    try:
        playbook.set_status(db, b, body.domain, body.status, body.note, body.source, body.name)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return playbook.plan(db, b)


class ContactsIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    refresh: bool = False  # search the site again even if its addresses are already kept
    cached_only: bool = False  # only return what is kept, never search


class SendIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    to: str = Field(min_length=5, max_length=255)
    subject: str = Field(min_length=3, max_length=200)
    body: str = Field(min_length=30, max_length=5000)
    name: str | None = Field(default=None, max_length=160)
    source: str = Field(default="competitor", pattern="^(competitor|ai|manual)$")


class RepliedIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    replied: bool = True


class DraftIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    url: str = Field(min_length=4, max_length=500)
    title: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=600)


class CheckIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    url: str = Field(min_length=8, max_length=600)


class GenIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    kind: str = Field(default="submit_link", pattern="^(submit_link|guest_post|listing|mention)$")
    url: str = Field(default="", max_length=500)
    title: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=600)
    about: str = Field(default="", max_length=400)  # what the platform says about itself (its page title or snippet)


class ManyIn(BaseModel):
    items: list[SendIn] = Field(min_length=1, max_length=10)


@router.post("/outreach/generate")
def outreach_generate(body: GenIn, b: Business = Depends(get_business)) -> dict:
    """Write the email for one platform from its purpose (post my link, guest post, listing, unlinked mention): AI when configured, a plain template otherwise."""
    return pitch.generate(b, body.domain, body.kind, body.url, body.title, body.description, body.about)


@router.post("/outreach/send-many")
def outreach_send_many(body: ManyIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Send the reviewed emails one after another; each result says whether it went out. A failure never stops the rest."""
    results = pitch.send_many(db, b, [x.model_dump() for x in body.items])
    return {"results": results, **playbook.plan(db, b)}


@router.post("/outreach/draft-submit")
def outreach_draft_submit(body: DraftIn, b: Business = Depends(get_business)) -> dict:
    """An email asking a platform to post our link for us: the link, a title and a short description they can copy."""
    return pitch.draft_submit(b, body.domain, body.url, body.title, body.description)


@router.post("/outreach/check-link")
def outreach_check_link(body: CheckIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Open the page where they posted it and see whether our link is really there, and whether it is followed."""
    try:
        res = pitch.check_published(db, b, body.domain, body.url)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return {"result": res, **playbook.plan(db, b)}


@router.post("/outreach/discover")
def outreach_discover(b: Business = Depends(get_business), db: Session = Depends(get_db), force: bool = Query(False)) -> dict:
    """Run the searches, collect the platforms they turn up and read each one's public contact addresses."""
    return pitch.discover(db, b, force)


@router.get("/outreach/search-ideas")
def outreach_search_ideas(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Google searches that find sites that take guest posts, list businesses or mention you without a link."""
    return pitch.search_ideas(db, b)


@router.post("/outreach/contacts")
def outreach_contacts(body: ContactsIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The public email addresses a website publishes (its contact and about pages). Found once, kept for the project, and shown again without searching."""
    from sqlalchemy import select  # noqa: PLC0415
    from ..models import KeywordReport  # noqa: PLC0415
    domain = body.domain.lower().strip().removeprefix("www.")
    kept = db.scalar(select(KeywordReport).where(KeywordReport.business_id == b.id, KeywordReport.kind == "contacts", KeywordReport.keyword == domain, KeywordReport.country == "", KeywordReport.places == ""))
    if kept and not body.refresh and (kept.payload or {}).get("contacts"):
        return {**kept.payload, "kept": True, "found_at": kept.fetched_at.isoformat() if kept.fetched_at else None}
    if body.cached_only:
        return {"domain": domain, "contacts": [], "kept": False, "pages_read": 0, "note": ""}
    try:
        got = pitch.find_contacts(body.domain)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    if got.get("contacts"):  # only a real find is kept: an empty answer is searched again next time
        from ..db import utcnow  # noqa: PLC0415
        if kept:
            kept.payload, kept.fetched_at = got, utcnow()
        else:
            db.add(KeywordReport(business_id=b.id, kind="contacts", keyword=domain, country="", places="", payload=got, fetched_at=utcnow()))
        db.commit()
    return {**got, "kept": False}


@router.post("/outreach/send")
def outreach_send(body: SendIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Send the reviewed pitch email and record it against the place in the plan."""
    try:
        pitch.send(db, b, body.domain, body.to, body.subject, body.body, body.name, body.source)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return playbook.plan(db, b)


@router.post("/outreach/replied")
def outreach_replied(body: RepliedIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    try:
        pitch.mark_replied(db, b, body.domain, body.replied)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    return playbook.plan(db, b)


class AdviceIn(BaseModel):
    domain: str = Field(min_length=4, max_length=255)
    refresh: bool = False


@router.post("/advice")
def advice(body: AdviceIn, b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """What a link from this site would give the business and how to get it (AI when set up, plain rules otherwise)."""
    return playbook.advice(db, b, body.domain, body.refresh)


@router.get("/action-page")
def action_page(domain: str = Query(min_length=3, max_length=200), kind: str = Query("submit", pattern="^(submit|contact|post|email)$"), b: Business = Depends(get_business)) -> dict:
    """The page of a site where its link is earned: its submit / add-listing page, or its contact / write-for-us page, found on its home page."""
    from . import methods
    return methods.find_page(domain, kind)


@router.get("/publish-platforms")
def publish_platforms(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """The blogging, article, portfolio, community and newsletter platforms where the business can publish and earn a link, SEO priorities first."""
    from ..services import blog_platforms
    return blog_platforms.seo_list(db, b)


@router.post("/platforms/suggest")
def suggest_platforms(b: Business = Depends(get_business), db: Session = Depends(get_db)) -> dict:
    """Websites where this kind of business could earn a link, suggested by AI (not tied to competitors)."""
    return playbook.suggest_platforms(db, b)
