"""The monthly Google profile report: one set of figures and one text for the page, the PDF, the CSV, the email and the client's link, so they can never disagree.

A month that is still running is compared with the same days of the month before, not with the whole of it. Google gives calls, clicks and views two or three days late.
"""
import csv
import io
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any
from xml.sax.saxutils import escape

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import ActivityLog, AreaRank, Business, InsightDay, Post, Review, SearchSnapshot
from . import ai, audits, review_requests
from .profile_score import score_profile
from .reports import _month_range, _sums

METRICS = (("views", "Profile views"), ("calls", "Calls"), ("directions", "Direction requests"), ("website_clicks", "Website clicks"))
MAX_SEARCHES = 12
# What the log calls it -> what the report says was done (one, several). Reading data and looking things up are not work on the profile.
_DONE = (({"business_updated", "gbp_categories_updated", "gbp_attributes_updated", "gbp_address_updated", "gbp_service_area_updated"}, "profile update", "profile updates"),
         ({"gbp_media_added"}, "photo added", "photos added"))


def month_name(month: str) -> str:
    return datetime.strptime(month, "%Y-%m").strftime("%B %Y")


def _day(d: date) -> str:
    return f"{d.day} {d:%B}"


def _in(raw: Any, start: date, end: date) -> bool:
    return start.isoformat() <= str(raw or "")[:10] <= end.isoformat()


def posts_between(db: Session, b: Business, start: date, end: date) -> int:
    """Posts that went out in these days: Google's own list has the ones made elsewhere too, ours has any that Google has removed since."""
    on_google = sum(1 for p in ((b.gbp_status or {}).get("live") or {}).get("posts") or [] if _in(p.get("created"), start, end))
    ours = db.scalar(select(func.count(Post.id)).where(Post.business_id == b.id, Post.status == "published", Post.published_at >= datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc),
                                                      Post.published_at <= datetime.combine(end, datetime.max.time(), tzinfo=timezone.utc))) or 0
    return max(on_google, ours)


def latest_month(db: Session, b: Business) -> str:
    """The newest month there are figures for: on the first days of a month Google has given nothing for it yet."""
    day = db.scalar(select(func.max(InsightDay.day)).where(InsightDay.business_id == b.id))
    return min(day or date.today(), date.today()).strftime("%Y-%m")


def searches(b: Business, db: Session) -> list[dict[str, Any]]:
    """The searches Google reported for this profile that are about what it offers, and tracked ones with a position."""
    from ..routers.gbp_local_seo import keyword_plan
    rows = [r for r in keyword_plan(b, db)["rows"] if r["group"] == "google" or r.get("impressions") is not None or r.get("below") or (r["group"] == "tracked" and r["maps"])]
    rows.sort(key=lambda r: (-(r.get("impressions") or 0), (r["maps"] or {}).get("position") or 99, r["keyword"]))
    return [{"keyword": r["keyword"], "impressions": r.get("impressions"), "below": r.get("below"), "maps": r["maps"] and {"position": r["maps"]["position"], "at": r["maps"]["at"]}, "used": r["used"]} for r in rows[:MAX_SEARCHES]]


def areas(db: Session, b: Business) -> dict[str, Any]:
    """The place on Google Maps in each target area, as it was last checked; an area not checked yet is left out."""
    from . import gmb_strategy
    if not db.scalar(select(AreaRank.id).where(AreaRank.business_id == b.id).limit(1)):
        return {"rows": [], "at": None}
    d = gmb_strategy.board(db, b)
    return {"rows": [{"name": a["name"], "km": a["km"], "won": a["state"] == "won", "first3": a["top"], "of": a["of"], "best": min((c["rank"] for c in a["cells"] if c["rank"]), default=None)} for a in d["areas"] if a["state"] != "new"],
            "at": d["at"]}


def _shown(s: dict[str, Any]) -> str:
    return str(s["impressions"]) if s["impressions"] is not None else f"under {s['below']}" if s["below"] else ""


def _place(s: dict[str, Any]) -> str:
    return "not checked" if not s["maps"] else f"number {s['maps']['position']}" if s["maps"]["position"] else "not in the first 20"


def _many(n: int, one: str, more: str | None = None) -> str:
    return f"{n} {one if n == 1 else more or one + 's'}"


def words(r: dict[str, Any]) -> str:
    """The month in plain sentences, made from the figures alone."""
    m, out = r["metrics"], []
    span = f"From {r['dates']['from']} to {r['dates']['to']}" if r["running"] else f"In {r['title']}"
    if not r["has_data"]:
        out.append(f"Google has no figures for {r['title']} yet.")
    else:
        out.append(f"{span}, your Google profile was seen {_many(m['views']['now'], 'time')}. {_many(m['calls']['now'], 'person', 'people')} called, {m['directions']['now']} asked for directions and {m['website_clicks']['now']} opened the website.")
        if r["compared"]:
            now, before = (sum(m[k][x] for k in ("calls", "directions", "website_clicks")) for x in ("now", "before"))
            against = f"the same days of {r['before_title']}" if r["running"] else r["before_title"]
            out.append(f"Together that is {_many(now, 'action')}, " + (f"the same as in {against}." if now == before else f"{abs(now - before)} {'more' if now > before else 'fewer'} than in {against}."))
    rv = r["reviews"]
    if rv["new"]:
        out.append(f"{_many(rv['new'], 'new review')} came in" + (f", and the rating is {rv['rating']} from {_many(rv['total'], 'review')}." if rv["rating"] else "."))
    if r["posts"]:
        out.append(f"{_many(r['posts'], 'post')} went out.")
    top = next((s for s in r["searches"] if s["maps"] and s["maps"]["position"] and s["maps"]["position"] <= 10), None)
    if top:
        out.append(f"For “{top['keyword']}” you are now {_place(top)} on Google Maps.")
    if won := [a["name"] for a in r["areas"]["rows"] if a["won"]]:
        out.append(f"On Google Maps, people in {won[0] if len(won) == 1 else ', '.join(won[:-1]) + ' and ' + won[-1]} see you in the first 3.")
    if r["next"]:
        out.append(f"Next: {r['next'][0]['title'][0].lower()}{r['next'][0]['title'][1:]}.")
    return " ".join(out)


def _kind(month: str) -> str:
    return f"gbp_report:{month}"


def saved(db: Session, b: Business, month: str) -> SearchSnapshot | None:
    return db.scalar(select(SearchSnapshot).where(SearchSnapshot.business_id == b.id, SearchSnapshot.kind == _kind(month)))


def _figures(r: dict[str, Any]) -> list[int]:
    return [*(r["metrics"][k]["now"] for k, _ in METRICS), r["reviews"]["new"], r["posts"]]


def save_words(db: Session, b: Business, month: str, text: str | None, by_ai: bool, r: dict[str, Any]) -> None:
    """Keep the person's (or the AI's) text for this month; None goes back to the one made from the figures. The caller commits."""
    row = saved(db, b, month)
    if text is None:
        if row:
            db.delete(row)
        return
    row = row or SearchSnapshot(business_id=b.id, kind=_kind(month))
    row.payload, row.fetched_at = {"text": text, "ai": by_ai, "figures": _figures(r)}, datetime.now(timezone.utc)
    db.add(row)


def build(db: Session, b: Business, month: str) -> dict[str, Any]:
    start, end, pstart, pend = _month_range(month)
    last = db.scalar(select(func.max(InsightDay.day)).where(InsightDay.business_id == b.id, InsightDay.day.between(start, end)))
    first = db.scalar(select(func.min(InsightDay.day)).where(InsightDay.business_id == b.id))
    running = end >= date.today() or (last is not None and last < end and (date.today() - end).days <= 3)
    upto = last if running and last else end
    before_to = min(pend, pstart + timedelta(days=(upto - start).days)) if running else pend
    now, before = _sums(db, b, start, upto), _sums(db, b, pstart, before_to)
    compared = first is not None and first <= pstart  # with only part of that month on record, a comparison would be wrong

    listed = [Review.business_id == b.id, Review.gone_at.is_(None)]
    new = list(db.scalars(select(Review).where(*listed, Review.review_date.between(start, end)).order_by(Review.review_date.desc(), Review.id.desc())))
    total, average = db.execute(select(func.count(Review.id), func.avg(Review.rating)).where(*listed, Review.review_date <= end)).one()
    replied = db.scalar(select(func.count(Review.id)).where(*listed, Review.replied_at >= datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc), Review.replied_at <= datetime.combine(end, datetime.max.time(), tzinfo=timezone.utc))) or 0
    waiting = db.scalar(select(func.count(Review.id)).where(*listed, Review.reply_status != "posted")) or 0

    posts = posts_between(db, b, start, end)
    acts = list(db.scalars(select(ActivityLog.action).where(ActivityLog.business_id == b.id, ActivityLog.created_at >= datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc),
                                                            ActivityLog.created_at <= datetime.combine(end, datetime.max.time(), tzinfo=timezone.utc))))
    done = [_many(posts, "post published", "posts published")] * bool(posts) + [_many(replied, "review reply", "review replies")] * bool(replied)
    done += [_many(n, one, more) for names, one, more in _DONE if (n := sum(1 for a in acts if a in names))]
    if asked := review_requests.asked_between(db, b, datetime.combine(start, datetime.min.time(), tzinfo=timezone.utc), datetime.combine(end, datetime.max.time(), tzinfo=timezone.utc)):
        done.append(f"{_many(asked, 'customer')} asked for a review")

    from ..routers.gbp_local_seo import checklist
    from ..routers.gbp_sync import _months
    stats = audits.profile_stats(db, b)
    score = score_profile(b, stats)
    at = ((b.gbp_status or {}).get("live") or {}).get("synced_at")
    r: dict[str, Any] = {
        "business": b.name, "month": month, "title": month_name(month), "before_title": month_name(pstart.strftime("%Y-%m")), "running": running, "has_data": last is not None, "compared": compared,
        "dates": {"from": _day(start), "to": _day(upto), "before_from": _day(pstart), "before_to": _day(before_to)},
        "metrics": {k: {"now": now[k], "before": before[k] if compared else None} for k, _ in METRICS},
        "reviews": {"new": len(new), "total": total or 0, "rating": round(float(average), 1) if average else None, "replied": replied, "waiting": waiting,
                    "latest": [{"author": x.author, "rating": x.rating, "body": x.body, "date": x.review_date.isoformat() if x.review_date else None} for x in new[:3]]},
        "posts": posts, "areas": areas(db, b), "searches": searches(b, db), "search_months": _months(datetime.fromisoformat(at)) if at else None, "done": done,
        "score": score.score, "next": [{"title": c["title"], "fix": c["fix"], "to": c["to"]} for c in checklist(b, stats, score.items)[:4]]}
    r["figures_text"] = words(r)
    own = saved(db, b, month)
    p = (own.payload or {}) if own else {}
    r["words"] = p.get("text") or r["figures_text"]
    r["words_by"] = ("ai" if p.get("ai") else "person") if p.get("text") else "figures"
    r["words_old"] = bool(p.get("text")) and p.get("figures") != _figures(r)  # figures came in after this text was written
    return r


def ai_words(r: dict[str, Any]) -> str:
    """The month written by the AI. A text with a number that is not in the report is not used."""
    facts = {"month": r["title"], "days_covered": r["dates"] if r["running"] else None, "figures": {label: r["metrics"][k] for k, label in METRICS}, "compared_with": r["before_title"] if r["compared"] else None,
             "reviews": {k: r["reviews"][k] for k in ("new", "total", "rating", "replied")}, "posts_published": r["posts"], "searches": [{"search": s["keyword"], "times_shown": _shown(s), "google_maps": _place(s)} for s in r["searches"][:5]],
             "areas_on_google_maps": [{"area": a["name"], "in_the_first_3_for": f"{a['first3']} of {a['of']} searches"} for a in r["areas"]["rows"]],
             "work_done": r["done"], "next_steps": [n["title"] for n in r["next"][:2]]}
    system = ("You write the short monthly note a small business owner gets about their Google Business Profile. 4 to 6 plain sentences, to the owner as \"you\". Say what customers did, what changed, one search they are found for "
              f"if there is one, and the next step. Say it honestly when a figure went down. No headings, no lists, no percentages, and never work out a number yourself: use only numbers that are in the data, written in digits.\n{ai.RULES}")
    allowed = set(re.findall(r"\d+(?:\.\d+)?", str(facts) + " " + r["figures_text"]))
    for _ in range(2):
        text = " ".join(ai.complete(system, f"Business: {r['business']}\nData: {facts}\nWrite the note.", max_tokens=450).replace("**", "").split())
        if 80 <= len(text) <= 1500 and "[" not in text and set(re.findall(r"\d+(?:\.\d+)?", text.replace(",", ""))) <= allowed:
            return text
    raise ValueError("The AI's text had a number that is not in your report, so it was not used. Try again.")


def _change(m: dict[str, Any]) -> str:
    if m["before"] is None:
        return ""
    d = m["now"] - m["before"]
    return "no change" if not d else f"{'+' if d > 0 else '-'}{abs(d)}"


def csv_bytes(r: dict[str, Any]) -> bytes:
    out = io.StringIO()
    w = csv.writer(out)

    def line(*cells: Any) -> None:  # a cell that starts like a formula would be run by Excel
        w.writerow([f"'{c}" if isinstance(c, str) and c[:1] in ("=", "+", "-", "@") and not re.fullmatch(r"[+-]\d+", c) else c for c in cells])
    d = r["dates"]
    line(f"{r['business']}: Google profile report", r["title"])
    line(r["words"])
    line()
    line("Figure", f"{d['from']} to {d['to']}", f"{d['before_from']} to {d['before_to']}" if r["compared"] else "", "Change")
    for k, label in METRICS:
        line(label, r["metrics"][k]["now"], r["metrics"][k]["before"] if r["compared"] else "", _change(r["metrics"][k]))
    line("New reviews", r["reviews"]["new"])
    line("Reviews in all", r["reviews"]["total"])
    line("Rating", r["reviews"]["rating"] or "")
    line("Posts published", r["posts"])
    if r["searches"]:
        line()
        line("Search", "Times shown", "Google Maps", "Checked")
        for s in r["searches"]:
            line(s["keyword"], _shown(s), _place(s), str((s["maps"] or {}).get("at") or "")[:10])
    if r["areas"]["rows"]:
        line()
        line("Area on Google Maps", "Distance in km", "In the first 3", "Best place")
        for a in r["areas"]["rows"]:
            line(a["name"], "" if a["km"] is None else a["km"], f"{a['first3']} of {a['of']} searches", a["best"] or "not in the first 20")
    for title, rows in (("What was done", r["done"]), ("Next steps", [n["title"] for n in r["next"]])):
        if rows:
            line()
            line(title)
            for x in rows:
                line(x)
    return (chr(0xFEFF) + out.getvalue()).encode("utf-8")


def pdf(r: dict[str, Any]) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    def clean(x: Any) -> str:  # the PDF's own fonts have no emoji or Indian scripts: those would print as black boxes
        return escape(str(x).encode("cp1252", "ignore").decode("cp1252")).strip()
    ink, soft, rule = colors.HexColor("#0f172a"), colors.HexColor("#475569"), colors.HexColor("#e2e8f0")
    big = ParagraphStyle("big", fontName="Helvetica-Bold", fontSize=20, leading=25, textColor=ink)
    head = ParagraphStyle("head", fontName="Helvetica-Bold", fontSize=12.5, leading=16, textColor=ink, spaceBefore=13, spaceAfter=5)
    text = ParagraphStyle("text", fontName="Helvetica", fontSize=10.5, leading=15.5, textColor=ink)
    small = ParagraphStyle("small", parent=text, fontSize=9, leading=12.5, textColor=soft)
    cell = ParagraphStyle("cell", parent=text, fontSize=9.5, leading=12.5)
    item = ParagraphStyle("item", parent=text, fontSize=9.5, leading=14)
    number = ParagraphStyle("number", fontName="Helvetica-Bold", fontSize=19, leading=23, textColor=ink)
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=15 * mm, bottomMargin=13 * mm, title=f"{r['business']}: Google profile report, {r['title']}")
    d, wide = r["dates"], doc.width
    against = f", compared with {d['before_from']} to {d['before_to']}" if r["compared"] else ""
    story: list[Any] = [Paragraph(clean(r["business"]), big), Paragraph(f"Google profile report, {r['title']}", text), Paragraph(f"{d['from']} to {d['to']}{against}", small), Spacer(1, 10)]
    boxes = Table([[[Paragraph(label, small), Paragraph(f"{r['metrics'][k]['now']:,}", number), Paragraph(f"{_change(r['metrics'][k])}, was {r['metrics'][k]['before']:,}" if r["compared"] else "", small)] for k, label in METRICS]], colWidths=[wide / 4] * 4)
    boxes.setStyle(TableStyle([("BOX", (0, 0), (-1, -1), 0.7, rule), ("INNERGRID", (0, 0), (-1, -1), 0.7, rule), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 7), ("BOTTOMPADDING", (0, 0), (-1, -1), 8)]))
    story += [boxes, Paragraph("The month in short", head), Paragraph(clean(r["words"]), text)]
    rv = r["reviews"]
    story += [Paragraph("Reviews", head), Paragraph(f"{_many(rv['new'], 'new review')}. " + (f"Rating {rv['rating']} from {_many(rv['total'], 'review')}. " if rv["rating"] else "") + f"{_many(rv['replied'], 'reply', 'replies')} posted this month.", text)]
    where = [a for a in r["areas"]["rows"] if clean(a["name"])]
    found = [s for s in r["searches"] if clean(s["keyword"])][:5 if where else 8]  # one page
    if found:
        rows = [[Paragraph(f"<b>{x}</b>", cell) for x in ("Search", "Times shown", "Google Maps")]] + [[Paragraph(clean(x), cell) for x in (s["keyword"], _shown(s).capitalize() or "-", _place(s).capitalize())] for s in found]
        t = Table(rows, colWidths=[wide * 0.56, wide * 0.2, wide * 0.24], repeatRows=1)
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.6, rule), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f8fafc")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5)]))
        m = r["search_months"]
        note = f"Times shown: from Google, {date.fromisoformat(m['from']):%B} to {date.fromisoformat(m['to']):%B %Y}. Google Maps: your position when it was last checked." if m else "Google Maps: your position when it was last checked."
        story += [Paragraph("Searches that showed your profile", head), Paragraph(note, small), Spacer(1, 4), t]
    if where:
        rows = [[Paragraph(f"<b>{x}</b>", cell) for x in ("Area", "Distance", "In the first 3", "Best place")]]
        rows += [[Paragraph(clean(x), cell) for x in (a["name"], "" if a["km"] is None else f"{a['km']:g} km", f"{a['first3']} of {a['of']} searches", f"Number {a['best']}" if a["best"] else "Not in the first 20")] for a in where]
        t = Table(rows, colWidths=[wide * 0.34, wide * 0.18, wide * 0.24, wide * 0.24], repeatRows=1)
        t.setStyle(TableStyle([("LINEBELOW", (0, 0), (-1, -1), 0.6, rule), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#f8fafc")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2.5), ("BOTTOMPADDING", (0, 0), (-1, -1), 2.5)]))
        story += [KeepTogether([Paragraph("Your areas on Google Maps", head), Paragraph("Your place as people in each area see it, when it was last checked.", small), Spacer(1, 4), t])]
    lists = [[Paragraph(title, head)] + [Paragraph(f"\u2022 {clean(x)}", item) for x in rows] for title, rows in (("What was done", r["done"]), ("Next steps", [n["title"] for n in r["next"]])) if rows]
    if lists:  # side by side, so the report stays on one page
        t = Table([lists], colWidths=[wide * 0.4, wide * 0.6] if len(lists) == 2 else [wide], spaceBefore=13)
        t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
        story.append(t)
    story += [Spacer(1, 12), Paragraph("Calls, directions, clicks, views and searches come from Google Business Profile, two or three days late.", small)]
    doc.build(story)
    return buf.getvalue()
