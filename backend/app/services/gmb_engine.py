"""The Google profile automation: the steps that run by themselves for a linked profile, in order, each at its own pace.

  sync         every day     read the profile, reviews, figures, searches and posts from Google
  drafts       every day     write the posts, review replies, profile fixes and keyword ideas that are missing
  photos       every week    tell the owner which types of photo Google does not have, with a link that takes them with a phone (services/photo_requests.py)
  ask          every day     find who has written a review, and tell the owner which customers to ask today (services/review_requests.py)
  audit        every week    score the profile and list what is weak
  maps         every week    read the Google Maps place and the businesses ahead for a few searches (one paid Places request each)
  areas        every week    look at Google Maps from the centre of each target area (paid Places requests, services/gmb_strategy.py)
  competitors  every month   compare the listing with the competitors found (paid Places requests)
  citations    every month   open the saved listings and compare name, phone and address
  website      every month   read the page the profile links to: does it name the service and the places
  report       every month   tell the owner that last month's report is ready

It runs from the daily `autopilot` job, only while automation is on. A step that fails is recorded, the owner is told, the others still run, and it is tried again the next day.
Nothing here publishes: posts and replies go out through the approval gate (services/autopilot.py, services/auto_publish.py). Each result is one ActivityLog row (action "gmb_step").
A run is one row too (action "gmb_run"), changed while it goes on: which step it is at, what is done, a sign of life every few seconds. So the page can follow any run, also the
nightly one and one started by another server on the same database (`current`), and a run whose server went away is shown as interrupted, not as running for ever."""
import logging
import threading
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Callable

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..db import SessionLocal, release_connection
from ..errors import DataUnavailable
from ..models import ActivityLog, AgentTask, Business, Keyword, Notification
from . import autopilot, failures, gmb_strategy as strategy
from .activity import log
from .gmb_strategy import NotReady

logger = logging.getLogger("seo.gmb_engine")
ACTION = "gmb_step"
MAPS_SEARCHES = 5  # paid requests a week for one profile
EVERY = {1: "Every day", 7: "Every week", 30: "Every month"}
_busy: set[int] = set()
_guard = threading.Lock()
RUN = "gmb_run"
ME = uuid.uuid4().hex[:12]  # this server process
BEAT, DEAD = 15, timedelta(seconds=75)  # a run without a sign of life for that long has stopped with its server
_row = threading.Lock()
_stage: dict[int, dict[str, Any]] = {}  # what the running step is doing this moment (kept in this process only)


class Busy(RuntimeError):
    pass


def say(bid: int, text: str, n: int | None = None, of: int | None = None) -> None:
    _stage[bid] = {"text": text, "n": n, "of": of}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _many(n: int, one: str, more: str | None = None) -> str:
    return f"{n} {one if n == 1 else more or one + 's'}"


def synced_at(b: Business) -> datetime | None:
    return autopilot.parse_when(((b.gbp_status or {}).get("live") or {}).get("synced_at")) if ((b.gbp_status or {}).get("live") or {}).get("synced_at") else None


# ------------------------------------------------------------------------------------------------------------------- the steps
def _sync(db: Session, b: Business) -> dict[str, Any]:
    from . import gbp
    last = synced_at(b)
    days = min(90, max(7, (_now() - last).days + 7)) if last else 90  # after a gap the missed days are read too
    try:
        out = gbp.sync_business(db, b, days=days)
    except Exception as exc:
        db.rollback()
        failures.sync_failed(db, b, "automatic", exc)
        raise
    log(db, "automatic", "gbp_synced", b.id, **out)
    return {"note": "Profile, reviews, figures and searches read from Google."}


def _audit(db: Session, b: Business) -> dict[str, Any]:
    from . import audits
    a = audits.run(db, b, "gbp")
    if a.status != "done":
        raise RuntimeError(a.error or "The profile could not be checked.")
    n = len(a.issues or [])
    return {"note": f"Profile score {a.score} of 100, {_many(n, 'thing')} to improve." if n else f"Profile score {a.score} of 100.", "score": a.score}


def searches(db: Session, b: Business, count: int = MAPS_SEARCHES) -> list[str]:
    """The searches to read next: the followed ones, then those Google reported, then ideas from the services. The one read longest ago (or never) comes first."""
    from ..routers.gbp_local_seo import keyword_plan
    from .post_plan import own
    order = {"tracked": 0, "google": 1, "looked_up": 2, "idea": 3}
    rows = [r for r in own(b, keyword_plan(b, db)["rows"]) if r["service_words"]]
    return [r["keyword"] for r in sorted(rows, key=lambda r: (order.get(r["group"], 9), (r["maps"] or {}).get("at") or ""))][:count]


def follow(db: Session, b: Business, words: list[str]) -> int:
    """Follow these searches until the project follows MAPS_SEARCHES of them. It only starts a record here, nothing changes on Google. One a person stopped following or turned down is left alone."""
    known = {" ".join(k.keyword.lower().split()): k.tracked for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id))}
    said_no = {str((t.detail or {}).get("keyword") or "").lower() for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "keyword_add", AgentTask.status == "rejected"))}
    room = MAPS_SEARCHES - sum(1 for v in known.values() if v)
    new = [w for w in words if w not in known and w not in said_no][:max(0, room)]
    for w in new:
        db.add(Keyword(business_id=b.id, keyword=w, tracked=True))
        for t in db.scalars(select(AgentTask).where(AgentTask.business_id == b.id, AgentTask.kind == "keyword_add", AgentTask.status == "pending")):
            if (t.detail or {}).get("keyword") == w:  # the same suggestion must not go on waiting
                t.status, t.decided_by, t.decided_at, t.applied_at = "applied", "automatic", _now(), _now()
    if new:
        log(db, "automatic", "keywords_followed", b.id, keywords=new)
    db.commit()
    return len(new)


def _maps(db: Session, b: Business) -> dict[str, Any]:
    from ..auth import User
    from ..routers import gbp_competitors as gc
    words = searches(db, b)
    if not words:
        raise NotReady("Add the category and services first, so there is something to search for.")
    who, places = User(id=str(b.owner_id or ""), name="automatic"), {}
    for i, kw in enumerate(words, 1):
        say(b.id, f"Searching Google Maps for “{kw}”", i, len(words))
        try:
            gc.search(gc.SearchIn(keyword=kw), b, db, who)
        except HTTPException as exc:
            db.rollback()
            if places:
                break  # the ones read so far count; the others come first next time
            raise (NotReady if exc.status_code in (422, 503) else RuntimeError)(str(exc.detail)) from exc
        s = next((x for x in gc._store(b)["searches"] if x["keyword"] == gc._words(kw)), {})
        places[kw] = s.get("you")
    top, started = sum(1 for p in places.values() if p and p <= 3), follow(db, b, list(places))
    return {"note": (f"Started following {_many(started, 'search', 'searches')}. " if started else "") + f"{_many(len(places), 'search', 'searches')} read: in the first 3 for {top}, not found for {sum(1 for p in places.values() if not p)}.", "places": places}


def _areas(db: Session, b: Business) -> dict[str, Any]:
    now = current(db, b)
    return strategy.measure(db, b, lambda text, n=None, of=None: say(b.id, text, n, of), by_hand=bool(now and not now["automatic"]))


def _website(db: Session, b: Business) -> dict[str, Any]:
    return strategy.read_website(db, b, lambda text, n=None, of=None: say(b.id, text, n, of))


def _competitors(db: Session, b: Business) -> dict[str, Any]:
    from ..routers import gbp_competitors as gc
    try:
        out = gc.analysis(b, db)
    except HTTPException as exc:
        db.rollback()
        raise (NotReady if exc.status_code == 409 else RuntimeError)(str(exc.detail)) from exc
    if not out["read"]:
        raise RuntimeError("Google Maps did not return any of the competitors' listings.")
    return {"note": f"Compared with {_many(out['read'], 'competitor')}."}


def _citations(db: Session, b: Business) -> dict[str, Any]:
    from ..auth import User
    from ..routers import citations_manage as cm
    if not any(e.get("url") for e in (b.citation_listings or {}).values()):
        raise NotReady("No listing links are saved yet. Add them on the Citations page and they are checked every month.")
    out = cm.scan_all(b, db, User(id=str(b.owner_id or ""), name="automatic"))
    rows = [r for r in cm.overview(b, db)["directories"] if r["url"] and not r["managed"]]
    read = [r for r in rows if r["confidence"] == "verified" and not r["account_page"]]
    private, wrong = sum(1 for r in rows if r["account_page"]), sum(1 for r in read if r["status"] == "inconsistent")
    if not read:
        raise NotReady("None of the saved links could be compared." + (f" {_many(private, 'link opens', 'links open')} your own account page: add the public listing links instead." if private else ""))
    left = len(rows) - len(read) - private
    return {"note": f"{len(read)} of {_many(len(rows), 'saved listing')} compared, {wrong} with different details."
            + (f" {_many(private, 'link opens', 'links open')} your own account page, not the public listing." if private else "") + (f" {left} could not be read." if left else ""), "checked": out["checked"]}


def _drafts(db: Session, b: Business) -> dict[str, Any]:
    out = autopilot.run_job(db, b, lambda text, n=None, of=None: say(b.id, text, n, of))
    if out.get("skipped"):
        raise NotReady("Automation is off.")
    label = {"posts": ("post", "posts"), "replies": ("reply", "replies"), "profile": ("profile fix", "profile fixes"), "keywords": ("keyword idea", "keyword ideas")}
    parts = {k: {"made": int(v.get("made") or 0), "note": v.get("note")} for k, v in out.items() if isinstance(v, dict)}
    made = [_many(parts[k]["made"], *label[k]) for k in label if (parts.get(k) or {}).get("made")]
    return {"note": f"Written: {', '.join(made)}." if made else "Nothing new was needed.", "parts": parts}


def _ask(db: Session, b: Business) -> dict[str, Any]:
    from . import review_requests
    return review_requests.daily(db, b)


def _photos(db: Session, b: Business) -> dict[str, Any]:
    from . import photo_requests
    return photo_requests.remind(db, b)


def _last_month(today: date) -> str:
    return (today.replace(day=1) - timedelta(days=1)).strftime("%Y-%m")


def _report(db: Session, b: Business) -> dict[str, Any]:
    from . import gbp_report, localtime
    month = _last_month(localtime.today(b))
    if not gbp_report.build(db, b, month)["has_data"]:
        raise NotReady(f"Google has no figures for {gbp_report.month_name(month)}.")
    db.add(Notification(business_id=b.id, owner_id=b.owner_id, kind="autopilot", title=f"The {gbp_report.month_name(month)} report is ready: {b.name}"[:255], body="Read it, download it or send it to the client.", link="/gmb-profile/reports"))
    return {"note": f"The {gbp_report.month_name(month)} report is ready.", "month": month}


# key, name, what it does, days between runs, the work. In the order they run: the drafts use what the steps before them read.
STEPS: list[tuple[str, str, str, int, Callable[[Session, Business], dict[str, Any]]]] = [
    ("sync", "Read Google", "Profile, reviews, calls, views, searches and posts", 1, _sync),
    ("audit", "Check the profile", "Scores the profile against Google's guidelines and lists what is weak", 7, _audit),
    ("maps", "Maps positions", f"Your place on Google Maps for {MAPS_SEARCHES} searches, and who is ahead", 7, _maps),
    ("areas", "Look at your areas", "Your place as people in each target area see it, and who is ahead there", 7, _areas),
    ("competitors", "Compare competitors", "Categories, services, reviews and photos of the businesses ahead of you", 30, _competitors),
    ("citations", "Check citations", "Opens each saved listing and compares name, phone and address", 30, _citations),
    ("website", "Read the website", "Does the page your profile links to name your service and your areas", 30, _website),
    ("drafts", "Write what is missing", "Posts with picture, keywords and hashtags, review replies, profile fixes, keyword ideas", 1, _drafts),
    ("photos", "Ask for photos", "Finds the types of photo Google does not have and asks you for them", 7, _photos),
    ("ask", "Ask for reviews", "Finds who has written a review and shows which customers to ask today", 1, _ask),
    ("report", "Monthly report", "Last month's figures, ready from the 3rd", 30, _report)]
KEYS = [s[0] for s in STEPS]
_BY = {s[0]: s for s in STEPS}


# ------------------------------------------------------------------------------------------------------------------- when
def history(db: Session, b: Business, days: int = 100) -> dict[str, list[ActivityLog]]:
    """Every recorded run of each step, newest first."""
    out: dict[str, list[ActivityLog]] = {k: [] for k in KEYS}
    since = _now() - timedelta(days=days)
    for r in db.scalars(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action == ACTION, ActivityLog.created_at >= since).order_by(ActivityLog.id.desc()).limit(600)):
        out.get((r.detail or {}).get("step"), []).append(r)
    return out


def last_ok(key: str, b: Business, runs: list[ActivityLog]) -> datetime | None:
    done = next((autopilot._aware(r.created_at) for r in runs if r.detail.get("status") == "ok"), None)
    if key == "sync":  # a sync started by hand, or by the review job, counts too
        done = max((x for x in (done, synced_at(b)) if x), default=None)
    return done


def due_at(key: str, b: Business, runs: list[ActivityLog]) -> datetime:
    """From when the step may run again (now or earlier = due)."""
    from . import localtime
    if key == "report":
        today = localtime.today(b)
        start = datetime(today.year, today.month, 3, tzinfo=timezone.utc)
        if not any(r.detail.get("status") == "ok" and r.detail.get("month") == _last_month(today) for r in runs):
            return start
        return (start + timedelta(days=31)).replace(day=3)
    done = last_ok(key, b, runs)
    days = _BY[key][3]
    if key == "areas" and done:
        changed = autopilot.parse_when(strategy.config(b)["changed"])
        if changed and changed > done:
            return _now()  # other areas or searches were chosen since
        days = 1 if next(r for r in runs if r.detail.get("status") == "ok").detail.get("left") else days  # Google stopped answering half way
    return done + timedelta(days=days) - timedelta(hours=8 if days == 1 else 12) if done else _now()  # a little early, so a run that starts minutes sooner than yesterday's is not skipped


def align(due: datetime, job: datetime | None) -> datetime:
    """The first daily run at or after the step is due."""
    now = _now()
    if job is None:
        return max(due, now)
    at = max(job, now)
    return at if due <= at else at + timedelta(days=-(-(due - at).total_seconds() // 86400))


# ------------------------------------------------------------------------------------------------------------------- running
def _one(db: Session, b: Business, key: str, actor: str) -> dict[str, Any]:
    name = _BY[key][1]
    began, bid = _now(), b.id
    try:
        out = {"status": "ok", **_BY[key][4](db, b)}
    except (NotReady, DataUnavailable) as exc:
        db.rollback()
        out = {"status": "waiting", "note": (getattr(exc, "message", None) or str(exc))[:300]}
    except Exception as exc:  # noqa: BLE001 - one step must not stop the others
        db.rollback()
        logger.warning("GMB step %s failed for project %s", key, bid, exc_info=True)
        out = {"status": "failed", "note": str(exc)[:300] or type(exc).__name__, "code": failures.code(exc)}
        if key != "sync":  # a failed sync has told the owner already
            failures.tell(db, b, f"{name} did not finish: {b.name}", f"{out['note']} It is tried again tomorrow.", "/gmb-automation", out["code"], email=False)
    log(db, actor, ACTION, bid, step=key, seconds=round((_now() - began).total_seconds()), **out)
    db.commit()
    return {"step": key, **out}


def _save(run_id: int, **changes: Any) -> dict[str, Any]:
    """Change the run's row, in a session of its own (a step that fails rolls its session back). Never raises: the steps matter more than the display."""
    try:
        with _row, SessionLocal() as s:
            r = s.scalar(select(ActivityLog).where(ActivityLog.id == run_id).with_for_update())  # a stop pressed on another server must not be overwritten
            if r is None:
                return {}
            r.detail = {**(r.detail or {}), **changes, "beat": _now().isoformat()}
            s.commit()
            return r.detail
    except Exception:  # noqa: BLE001
        logger.warning("The state of GMB run %s was not saved", run_id, exc_info=True)
        return {}


def _alive(run_id: int, over: threading.Event) -> None:
    while not over.wait(BEAT):
        _save(run_id)


def current(db: Session, b: Business) -> dict[str, Any] | None:
    """The newest run of this profile. state: running, done, stopped (a person pressed stop) or interrupted (its server went away)."""
    r = db.scalar(select(ActivityLog).where(ActivityLog.business_id == b.id, ActivityLog.action == RUN).order_by(ActivityLog.id.desc()).limit(1))
    if r is None:
        return None
    d = r.detail or {}
    state = d.get("state") or "done"
    beat = autopilot.parse_when(d.get("beat")) or autopilot._aware(r.created_at)
    if state == "running" and ((d.get("proc") == ME and b.id not in _busy) or _now() - beat > DEAD):
        state = "interrupted"
    live = state == "running"
    return {"id": r.id, "state": state, "by": r.actor, "automatic": r.actor == "automatic", "plan": d.get("plan") or [], "now": d.get("now"), "at": d.get("at"), "results": d.get("results") or {}, "started": autopilot._iso(r.created_at),
            "ended": d.get("ended") or (None if live else beat.isoformat()), "stopping": live and bool(d.get("stop")), "stage": _stage.get(b.id) if live and d.get("proc") == ME else None}


def _begin(db: Session, b: Business, keys: list[str], actor: str) -> int:
    with _guard:
        if b.id in _busy:
            raise Busy("The steps are already running for this profile.")
        _busy.add(b.id)
    try:
        if (now := current(db, b)) and now["state"] == "running" and now["id"]:  # started by another server
            raise Busy("The steps are already running for this profile.")
        release_connection(db)
        with SessionLocal() as s:
            r = ActivityLog(actor=actor, action=RUN, business_id=b.id, detail={"plan": keys, "now": None, "results": {}, "state": "running", "proc": ME, "beat": _now().isoformat()})
            s.add(r)
            s.commit()
            return r.id
    except BaseException:
        with _guard:
            _busy.discard(b.id)
        raise


def _work(db: Session, b: Business, run_id: int, keys: list[str], actor: str) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    bid, over = b.id, threading.Event()
    threading.Thread(target=_alive, args=(run_id, over), daemon=True).start()
    try:
        for k in keys:
            _stage.pop(bid, None)
            if _save(run_id, now=k, at=_now().isoformat()).get("stop"):
                break
            out.append(_one(db, b, k, actor))
            _save(run_id, now=None, results={r["step"]: {"status": r["status"], "note": r.get("note")} for r in out})
        return out
    finally:
        over.set()
        _save(run_id, now=None, state="done" if len(out) == len(keys) else "stopped", ended=_now().isoformat())
        _stage.pop(bid, None)
        with _guard:
            _busy.discard(bid)


def due(db: Session, b: Business) -> list[str]:
    runs = history(db, b)
    return [k for k in KEYS if due_at(k, b, runs[k]) <= _now()]


def run(db: Session, b: Business, only: str | None = None, actor: str = "automatic") -> list[dict[str, Any]]:
    """The steps that are due, in order; with `only`, that one step whether it is due or not. Raises Busy when this profile's steps are already running."""
    if not autopilot.linked(b) or (only is None and not autopilot.settings(b)["enabled"]):
        return []
    keys = [only] if only else due(db, b)
    return _work(db, b, _begin(db, b, keys, actor), keys, actor) if keys else []


def start(db: Session, b: Business, only: str | None = None, actor: str = "owner") -> int:
    """The same in the background, so it goes on when the page is closed: one step, or a full round. A round reads Google, checks the profile, writes what is missing and looks whom to ask for a review every
    time; the steps that cost money or are only useful once a week or month run when they are due."""
    keys = [only] if only else [k for k in KEYS if k in ("sync", "audit", "drafts", "ask") or k in due(db, b)]
    run_id, bid = _begin(db, b, keys, actor), b.id

    def work() -> None:
        with SessionLocal() as s:
            try:
                _work(s, s.get(Business, bid), run_id, keys, actor)
            except Exception:  # noqa: BLE001 - each step reports its own failure; this is the round itself
                logger.exception("GMB run %s ended badly", run_id)
    threading.Thread(target=work, daemon=True).start()
    return run_id


def stop(db: Session, b: Business) -> bool:
    """Ask the run to end after the step it is at."""
    now = current(db, b)
    return bool(now and now["state"] == "running" and _save(now["id"], stop=True))


def is_running(b: Business) -> bool:
    return b.id in _busy
