"""Growth over time across every client, for the dashboard charts. Everything is read from what the platform
stored (audits, rank scans, Google insights, leads, reviews, agent tasks, projects); nothing is estimated.
Weekly points, oldest first, ending with the current week. A week with no data is null, not zero, so a chart
shows a gap instead of a fake drop."""
from collections import defaultdict
from datetime import date, datetime, timedelta
from statistics import mean
from typing import Any

from sqlalchemy import Date, cast, func, select
from sqlalchemy.orm import Session

from ..models import AgentTask, Audit, Business, InsightDay, Lead, RankScan, Review


def _week(d: date | datetime | None, start: date) -> int | None:
    """Index of the week `d` falls in (0 = oldest), or None when it is outside the window."""
    if d is None:
        return None
    d = d.date() if isinstance(d, datetime) else d
    i = (d - start).days // 7
    return i if i >= 0 else None


def _month_start(d: date) -> date:
    return d.replace(day=1)


def _add_months(d: date, n: int) -> date:
    m = d.year * 12 + d.month - 1 + n
    return date(m // 12, m % 12 + 1, 1)


def slots(granularity: str, today: date, weeks: int = 12, date_from: date | None = None, date_to: date | None = None):
    """The time slots of a chart, oldest first: (granularity used, [start of each slot], index-of(date) function, first day). A custom range picks the finest size that stays readable."""
    if granularity == "custom" and date_from:
        end = min(date_to or today, today)
        span = (end - date_from).days
        granularity = "day" if span <= 62 else "week" if span <= 182 else "month" if span <= 1100 else "year"
    else:
        end = today
    if granularity == "day":
        first = date_from if date_from and (end - date_from).days < 400 else end - timedelta(days=29)
        starts = [first + timedelta(days=i) for i in range((end - first).days + 1)]
    elif granularity == "month":
        first = _month_start(date_from) if date_from else _add_months(_month_start(end), -11)
        starts = []
        while first <= end:
            starts.append(first)
            first = _add_months(first, 1)
    elif granularity == "year":
        first = date(date_from.year if date_from else end.year - 4, 1, 1)
        starts = [date(y, 1, 1) for y in range(first.year, end.year + 1)]
    else:
        granularity = "week"
        mon = (date_from - timedelta(days=date_from.weekday())) if date_from else end - timedelta(days=end.weekday()) - timedelta(weeks=weeks - 1)
        starts = [mon + timedelta(weeks=i) for i in range(((end - mon).days // 7) + 1)]

    def idx(d: date | datetime | None) -> int | None:
        if d is None:
            return None
        d = d.date() if isinstance(d, datetime) else d
        if d < starts[0] or d > end:
            return None
        lo, hi = 0, len(starts) - 1
        while lo < hi:  # the last slot that starts on or before d
            mid = (lo + hi + 1) // 2
            lo, hi = (mid, hi) if starts[mid] <= d else (lo, mid - 1)
        return lo
    return granularity, starts, idx, starts[0]


def summary(db: Session, weeks: int = 12, ids: list[int] | None = None, granularity: str = "week", date_from: date | None = None, date_to: date | None = None) -> dict[str, Any]:
    weeks = max(4, min(weeks, 26))

    def mine(col) -> list:
        return [col.in_(ids)] if ids is not None else []
    today = date.today()
    granularity, labels, idx, start = slots(granularity, today, weeks, date_from, date_to)
    weeks = len(labels)  # from here on "weeks" is the number of slots, whatever their size
    since = datetime.combine(start, datetime.min.time())

    def bucket() -> list[list]:
        return [[] for _ in range(weeks)]

    def avg(rows: list[list], nd: int = 0) -> list[float | None]:
        return [round(mean(r), nd) if r else None for r in rows]

    def inside(i: int | None) -> bool:
        return i is not None and i < weeks

    # Health: average finished-audit score per week.
    health, sample, health_kept = bucket(), 0, bucket()
    for score, finished, source in db.execute(select(Audit.score, Audit.finished_at, Audit.data_source).where(
            Audit.status == "done", Audit.score.is_not(None), Audit.business_id.is_not(None), Audit.finished_at >= since, Audit.data_source != "sample", *mine(Audit.business_id))):
        i = idx(finished)
        if inside(i):
            health[i].append(score)
            sample += source == "sample"

    # Audits are not stored, so the weekly health comes from what each project kept after its audits: the daily audit trend, and the score of its last audit.
    kept: dict[tuple[int, int], tuple[str, float]] = {}  # (project, week) -> (day, score) of that week's last audit
    for bid, last, ap in db.execute(select(Business.id, Business.last_audit_score, Business.seo_autopilot).where(*mine(Business.id))):
        ap = ap or {}
        pts = [(t.get("day"), t.get("score")) for t in (ap.get("audit_trend") or [])] + list((ap.get("score_history") or {}).items())
        so = ap.get("site_overview") or {}
        pts.append(((so.get("at") or "")[:10] or None, so.get("score")))
        for day, score in pts:
            try:
                i = idx(date.fromisoformat(str(day)[:10]))
            except ValueError:
                continue
            if not inside(i) or score is None:
                continue
            if (bid, i) not in kept or kept[(bid, i)][0] < str(day)[:10]:  # the last audit of the week counts
                kept[(bid, i)] = (str(day)[:10], float(score))
        cur = idx(today)
        if last is not None and cur is not None and (bid, cur) not in kept:  # the newest audit's score counts for the current slot
            kept[(bid, cur)] = (today.isoformat(), float(last))
    for (bid, i), (_, score) in kept.items():
        if not health[i]:  # a week the stored audits already cover is left as it is
            health_kept[i].append(score)
    for i in range(weeks):
        if not health[i] and health_kept[i]:
            health[i] = health_kept[i]

    # Rankings: average local rank (lower is better) and grid points in the top 3, from the rank scans.
    rank, top3, found, scans = bucket(), [0] * weeks, [0] * weeks, 0
    for avg_rank, t3, f, created in db.execute(select(RankScan.avg_rank, RankScan.top3, RankScan.found, RankScan.created_at).where(RankScan.created_at >= since, *mine(RankScan.business_id))):
        i = idx(created)
        if inside(i):
            scans += 1
            if avg_rank is not None:
                rank[i].append(avg_rank)
            top3[i] += t3 or 0
            found[i] += f or 0

    # Customers: Google calls / directions / website clicks, and leads by type.
    actions = {k: [0] * weeks for k in ("calls", "directions", "website_clicks")}
    has_actions = [False] * weeks
    for day, c, d, w in db.execute(select(InsightDay.day, InsightDay.calls, InsightDay.directions, InsightDay.website_clicks).where(InsightDay.day >= start, *mine(InsightDay.business_id))):
        i = idx(day)
        if inside(i):
            actions["calls"][i] += c or 0
            actions["directions"][i] += d or 0
            actions["website_clicks"][i] += w or 0
            has_actions[i] = True
    leads = [0] * weeks
    lead_types: dict[str, int] = defaultdict(int)
    for kind, day, status in db.execute(select(Lead.lead_type, Lead.lead_date, Lead.status).where(Lead.lead_date >= start, *mine(Lead.business_id))):
        i = idx(day)
        if inside(i):
            leads[i] += 1
            lead_types[kind or "other"] += 1

    # Reputation: new reviews per week and their average rating.
    review_n, review_rating = [0] * weeks, bucket()
    for rating, day in db.execute(select(Review.rating, Review.review_date).where(Review.review_date >= start, *mine(Review.business_id))):
        i = idx(day)
        if inside(i):
            review_n[i] += 1
            review_rating[i].append(rating)

    # AI work: changes the agents proposed, and those applied — aggregated in SQL to avoid iterating every row.
    proposed, applied = [0] * weeks, [0] * weeks
    for day, cnt in db.execute(select(cast(AgentTask.created_at, Date), func.count()).where(AgentTask.created_at >= since, *mine(AgentTask.business_id)).group_by(cast(AgentTask.created_at, Date))):
        i = idx(day)
        if inside(i):
            proposed[i] += cnt
    for day, cnt in db.execute(select(cast(AgentTask.applied_at, Date), func.count()).where(AgentTask.created_at >= since, AgentTask.status == "applied", AgentTask.applied_at.is_not(None), *mine(AgentTask.business_id)).group_by(cast(AgentTask.applied_at, Date))):
        i = idx(day)
        if inside(i):
            applied[i] += cnt

    # Portfolio growth: projects added each week and the running total.
    created_at = sorted(c.date() for (c,) in db.execute(select(Business.created_at).where(*mine(Business.id))) if c)
    before = sum(1 for d in created_at if d < start)
    added = [0] * weeks
    for d in created_at:
        i = idx(d)
        if inside(i):
            added[i] += 1
    total, running = before, []
    for n in added:
        total += n
        running.append(total)

    series = [{
        "week": labels[i].isoformat(), "health": avg(health)[i], "avg_rank": avg(rank, 1)[i], "top3": top3[i], "found": found[i],
        "calls": actions["calls"][i] if has_actions[i] else None, "directions": actions["directions"][i] if has_actions[i] else None,
        "website_clicks": actions["website_clicks"][i] if has_actions[i] else None, "leads": leads[i],
        "reviews": review_n[i], "rating": avg(review_rating, 2)[i], "proposed": proposed[i], "applied": applied[i],
        "projects": running[i], "added": added[i],
    } for i in range(weeks)]

    def change(key: str) -> float | None:
        """Last two weeks that have a value for `key`: how much it moved."""
        have = [p[key] for p in series if p[key] is not None]
        return round(have[-1] - have[-2], 1) if len(have) >= 2 else None

    return {
        "weeks": weeks, "granularity": granularity, "from": labels[0].isoformat(), "to": min(date_to or today, today).isoformat(), "series": series,
        "lead_types": dict(lead_types),
        "notes": {"sample_audits": sample, "rank_scans": scans},
        "change": {k: change(k) for k in ("health", "avg_rank", "leads", "calls", "rating", "projects")},
    }
