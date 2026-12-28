"""Did a text change help? Each page-text run records the pages it changed; 14 days later the page's Search Console numbers
(average position, click rate) are compared with the 14 days before. Verdict: helped, hurt, no change, or too early / no data.
Steps that keep getting a "hurt" verdict lose their right to run on their own (policy_gate)."""
from datetime import date, datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select

from . import content_audit

WINDOW = 14
LOG = "copy_log"


def record(b: Any, files: list[str], label: str, pr: str | None = None) -> None:
    """Remember a page-text run: when, which pages (by address; section files with no address are not measurable).
    A run held for review (pr = the pull request) counts only once someone merges it: sync_prs moves `at` to the merge time."""
    pages = sorted({r for r in (content_audit.route_of(f) for f in files) if r})
    log = list((b.seo_autopilot or {}).get(LOG) or [])
    e: dict[str, Any] = {"at": datetime.now(timezone.utc).isoformat(), "pages": pages, "label": label[:160]}
    if pr:
        e.update(pr=pr, state="open")
        same = next((x for x in log if x.get("pr") == pr and x.get("state") == "open"), None)
        if same:  # the same pull request is still waiting: add to it, do not count it twice
            same["pages"] = sorted(set(same.get("pages") or []) | set(pages))
            b.seo_autopilot = {**(b.seo_autopilot or {}), LOG: log}
            return
    log.append(e)
    b.seo_autopilot = {**(b.seo_autopilot or {}), LOG: log[-40:]}


def sync_prs(db: Any, b: Any, dep: Any = None) -> None:
    """Ask GitHub what happened to each run that waited for review: merged (it counts from the merge day), or closed unmerged (a person said no)."""
    log = list((b.seo_autopilot or {}).get(LOG) or [])
    todo = [e for e in log if e.get("pr") and e.get("state") == "open"]
    if not todo:
        return
    try:
        if dep is None:
            from . import fix_agent
            dep = fix_agent._site(db, b)
        for e in todo:
            info = dep.pr_info(e["pr"])
            if info["state"] == "merged":
                e.update(state="merged", at=info["merged_at"])
            elif info["state"] == "closed":
                e["state"] = "rejected"
    except Exception:  # noqa: BLE001  (GitHub not reachable: try again next run)
        return
    b.seo_autopilot = {**(b.seo_autopilot or {}), LOG: log}
    db.add(b)
    db.commit()


def _stats(rows: list[Any]) -> tuple[int, float | None, float | None]:
    imp = sum(r.impressions or 0 for r in rows)
    if not imp:
        return 0, None, None
    clicks = sum(r.clicks or 0 for r in rows)
    pos = sum((r.position or 0) * (r.impressions or 0) for r in rows) / imp
    return imp, pos, clicks / imp


def verdict(before: tuple, after: tuple) -> str:
    """helped / hurt / no change / no data, from (impressions, position, ctr) before and after."""
    (bi, bp, bc), (ai, ap, ac) = before, after
    if bi < 20 or ai < 20 or bp is None or ap is None:
        return "no data"
    better = (bp - ap >= 1.0) or (ac - bc >= 0.01)
    worse = (ap - bp >= 1.5) or (bc - ac >= 0.01 and ai >= bi * 0.7)
    if better and not worse:
        return "helped"
    if worse and not better:
        return "hurt"
    return "no change"


def measure(db: Any, b: Any, today: date | None = None) -> list[dict[str, Any]]:
    """One row per logged page-text run that is old enough: the verdict of each page it changed, plus a run verdict."""
    from ..models import PageRankLog
    today = today or date.today()
    out = []
    for e in (b.seo_autopilot or {}).get(LOG) or []:
        if e.get("state") in ("open", "rejected"):
            out.append({"at": e["at"], "label": e.get("label"), "pages": [], "status": "waiting for your review" if e["state"] == "open" else "rejected", "pr": e.get("pr")})
            continue
        try:
            day = datetime.fromisoformat(e["at"]).date()
        except (KeyError, ValueError):
            continue
        row: dict[str, Any] = {"at": e["at"], "label": e.get("label"), "pages": []}
        if today < day + timedelta(days=WINDOW):
            row["status"] = f"too early: measured from {day + timedelta(days=WINDOW)}"
            out.append(row)
            continue
        rows = db.scalars(select(PageRankLog).where(PageRankLog.business_id == b.id, PageRankLog.day >= day - timedelta(days=WINDOW), PageRankLog.day < day + timedelta(days=WINDOW))).all()
        for page in e.get("pages") or []:
            mine = [r for r in rows if ("/" + r.url.split("://", 1)[-1].split("/", 1)[-1]).rstrip("/") == page.rstrip("/")]
            v = verdict(_stats([r for r in mine if r.day < day]), _stats([r for r in mine if r.day >= day]))
            row["pages"].append({"page": page, "verdict": v})
        vs = [p["verdict"] for p in row["pages"]]
        row["status"] = "hurt" if vs.count("hurt") > vs.count("helped") else "helped" if "helped" in vs else "no data" if not vs or all(v == "no data" for v in vs) else "no change"
        out.append(row)
    return out


def hurt_count(db: Any, b: Any) -> int:
    return sum(1 for r in measure(db, b) if r["status"] == "hurt")


def earned_auto(db: Any, b: Any) -> tuple[bool, str]:
    """Step 7: the page-text step may publish on its own after 5 of its changes went live (merged by a person, or live already)
    and none of the ones measured so far hurt a page. The last 5 changes decide."""
    ms = [r for r in measure(db, b) if r["status"] not in ("waiting for your review", "rejected")]
    if len(ms) < 5:
        return False, f"{len(ms)} of 5 approved changes so far"
    last5 = ms[-5:]
    if any(r["status"] == "hurt" for r in last5):
        return False, "one of the last 5 changes hurt a page"
    measured = sum(1 for r in last5 if r["status"] in ("helped", "no change"))
    if measured < 3:
        return False, f"only {measured} of the last 5 are old enough to be measured (3 needed)"
    return True, "5 approved changes, none hurt"
