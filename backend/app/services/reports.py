"""Monthly client report: numbers vs last month, audit scores, top fixes, plain-words summary, PDF."""
import hashlib
import io
import threading
import time
from datetime import date, timedelta
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from datetime import datetime

from ..backlinks.models import Backlink, BacklinkEvent, BiDomain
from ..backlinks.summary import own_site_links
from ..db import release_connection
from ..models import Business, InsightDay, Keyword, Lead, Review
from . import ai, audits
from .activity import log
from .notify import send_email


def _month_range(month: str) -> tuple[date, date, date, date]:
    y, m = map(int, month.split("-"))
    start = date(y, m, 1)
    end = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1))
    prev_end = start - timedelta(days=1)
    return start, end, prev_end.replace(day=1), prev_end


def _sums(db: Session, b: Business, a: date, z: date) -> dict[str, int]:
    row = db.execute(select(func.coalesce(func.sum(InsightDay.calls), 0), func.coalesce(func.sum(InsightDay.directions), 0), func.coalesce(func.sum(InsightDay.website_clicks), 0),
                            func.coalesce(func.sum(InsightDay.views_search + InsightDay.views_maps), 0)).where(InsightDay.business_id == b.id, InsightDay.day.between(a, z))).one()
    return dict(zip(["calls", "directions", "website_clicks", "views"], map(int, row)))


def monthly_summary(db: Session, b: Business, month: str | None = None, ai_words: bool = True) -> dict[str, Any]:
    month = month or date.today().strftime("%Y-%m")
    start, end, pstart, pend = _month_range(month)
    cur, prev = _sums(db, b, start, end), _sums(db, b, pstart, pend)
    leads = db.scalar(select(func.count(Lead.id)).where(Lead.business_id == b.id, Lead.lead_date.between(start, end))) or 0
    new_reviews = db.scalar(select(func.count(Review.id)).where(Review.business_id == b.id, Review.gone_at.is_(None), Review.review_date.between(start, end))) or 0
    latest = audits.latest(db, b, with_result=False)
    scores = {k: a.score for k, a in latest.items()}
    fixes = sorted((i for a in latest.values() for i in a.issues), key=lambda i: {"critical": 0, "serious": 1, "warning": 2}.get(i.get("level"), 3))[:5]
    kws = [{"keyword": k.keyword, "rank": k.rank, "prev_rank": k.prev_rank} for k in db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.rank.is_not(None)).limit(10))]
    own = own_site_links(db, b.id)
    gained = lost = 0
    if own:
        for kind in ("NEW", "LOST_CONFIRMED"):
            n = db.scalar(select(func.count(func.distinct(BacklinkEvent.backlink_id))).join(Backlink, Backlink.id == BacklinkEvent.backlink_id)
                          .join(BiDomain, BiDomain.id == Backlink.target_domain_id)
                          .where(BiDomain.registrable_domain == own["domain"], BacklinkEvent.event_type == kind, BacklinkEvent.event_at >= datetime.combine(start, datetime.min.time()),
                                 BacklinkEvent.event_at < datetime.combine(end + timedelta(days=1), datetime.min.time()))) or 0
            gained, lost = (n, lost) if kind == "NEW" else (gained, n)
    summary = {"business": b.name, "month": month, "insights": cur, "previous": prev, "leads": leads, "new_reviews": new_reviews,
               "scores": scores, "overall": audits.overall(db, b), "top_fixes": fixes, "keywords": kws,
               "backlinks": ({**own, "new_this_month": gained, "lost_this_month": lost} if own else None)}
    if ai_words and ai.is_configured():
        release_connection(db)  # everything the report says is read: the connection is not held while the AI writes the summary
    summary["plain_words"] = _plain_words(b, summary, use_ai=ai_words)
    return summary


_WORDS_TTL, _WORDS_MAX = 3600, 200
_words: dict[tuple[int, str], tuple[float, str]] = {}  # (project, hash of the figures) -> (when, the AI's summary)
_words_lock = threading.Lock()


def plain_words_text(name: str, business_id: int, s: dict[str, Any], use_ai: bool = True) -> str:
    """The plain-words summary of a report, from plain values only (so it can run in a worker thread). The AI's text is kept for an hour for the same project and the same figures:
    the report's page, its PDF and its CSV ask for it one after another and need not each pay for an AI call."""
    calls, prev = s["insights"]["calls"], s["previous"]["calls"]
    fallback = (f"This month {calls} people called {name} from Google ({'the same as last month' if calls == prev else f'up from {prev}' if calls > prev else f'down from {prev}'}) and "
                f"{s['insights']['directions']} asked for directions. " + (f"Overall score: {s['overall']}/100. " if s['overall'] is not None else "") +
                f"Next step: {s['top_fixes'][0]['title'] if s['top_fixes'] else 'keep posting weekly and replying to reviews'}.")
    if not use_ai or not ai.is_configured():
        return fallback
    facts = {k: v for k, v in s.items() if k != "plain_words"}
    key = (business_id, hashlib.sha1(repr(sorted(facts.items(), key=lambda kv: kv[0])).encode()).hexdigest())
    now = time.time()
    with _words_lock:
        hit = _words.get(key)
    if hit and now - hit[0] < _WORDS_TTL:
        return hit[1]
    try:
        text = ai.complete(f"You write short monthly reports for small business owners. Plain words, no jargon, 4-6 sentences.\n{ai.RULES}",
                           f"Business: {name}\nData (use only this): {facts}\nWrite the summary.", max_tokens=400)
    except Exception:
        return fallback
    with _words_lock:
        if len(_words) >= _WORDS_MAX:  # keep it small: forget what is stale, then the oldest
            for k in [k for k, (t, _) in _words.items() if now - t >= _WORDS_TTL] or [min(_words, key=lambda k: _words[k][0])]:
                _words.pop(k, None)
        _words[key] = (now, text)
    return text


def _plain_words(b: Business, s: dict[str, Any], use_ai: bool = True) -> str:
    return plain_words_text(b.name, b.id, s, use_ai)


def csv_bytes(summary: dict[str, Any]) -> bytes:
    """The monthly report as CSV: opens in Excel and Google Sheets (UTF-8 with a byte-order mark so ₹ and accents show correctly)."""
    import csv
    out = io.StringIO()
    w = csv.writer(out)
    cur, prev = summary["insights"], summary["previous"]
    w.writerow([f"{summary['business']}: monthly report", summary["month"]])
    w.writerow([])
    w.writerow(["Metric", "This month", "Last month"])
    for k in ("calls", "directions", "website_clicks", "views"):
        w.writerow([k.replace("_", " ").capitalize(), cur[k], prev[k]])
    w.writerow(["Leads", summary["leads"], ""])
    w.writerow(["New reviews", summary["new_reviews"], ""])
    if summary.get("backlinks"):
        bl = summary["backlinks"]
        w.writerow(["Backlinks (live)", bl["backlinks"], ""])
        w.writerow(["Referring domains", bl["referring_domains"], ""])
        w.writerow(["Links gained this month", bl["new_this_month"], ""])
        w.writerow(["Links lost this month", bl["lost_this_month"], ""])
    w.writerow([])
    w.writerow(["Audit area", "Score"])
    w.writerow(["Overall", summary["overall"] if summary["overall"] is not None else ""])
    for k, v in summary["scores"].items():
        w.writerow([k, v if v is not None else ""])
    w.writerow([])
    w.writerow(["Keyword", "Rank now", "Rank before"])
    for k in summary["keywords"]:
        w.writerow([k["keyword"], k["rank"], k["prev_rank"]])
    w.writerow([])
    w.writerow(["Next steps"])
    for f in summary["top_fixes"]:
        w.writerow([f["title"]])
    w.writerow([])
    w.writerow(["Summary", summary["plain_words"]])
    return (chr(0xFEFF) + out.getvalue()).encode("utf-8")


def pdf(summary: dict[str, Any], agency: str = "Codigix Infotech") -> bytes:
    from reportlab.lib import colors  # loaded when a PDF is made, not at start-up: it takes a quarter of a second and memory the other pages never use
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4, title=f"{summary['business']} report {summary['month']}")
    st = getSampleStyleSheet()
    cur, prev = summary["insights"], summary["previous"]
    rows = [["", "This month", "Last month"]] + [[k.replace("_", " ").capitalize(), cur[k], prev[k]] for k in ("calls", "directions", "website_clicks", "views")]
    rows += [["Leads", summary["leads"], ""], ["New reviews", summary["new_reviews"], ""]]
    if summary.get("backlinks"):
        bl = summary["backlinks"]
        rows += [["Backlinks (live, found by our bot)", bl["backlinks"], f"{bl['referring_domains']} referring domains"], ["Links gained / lost this month", bl["new_this_month"], bl["lost_this_month"]]]
    t = Table(rows, colWidths=[200, 120, 120])
    t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#2a78d6")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                           ("GRID", (0, 0), (-1, -1), 0.25, colors.HexColor("#e1e0d9")), ("FONTSIZE", (0, 0), (-1, -1), 10)]))
    story = [Paragraph(f"{summary['business']}: monthly visibility report", st["Title"]), Paragraph(f"{summary['month']} · {agency}", st["Normal"]), Spacer(1, 12),
             Paragraph(summary["plain_words"], st["BodyText"]), Spacer(1, 12), t, Spacer(1, 12),
             Paragraph(f"Overall score: {summary['overall'] if summary['overall'] is not None else '—'}/100 · " + ", ".join(f"{k} {v}" for k, v in summary["scores"].items() if v is not None), st["Normal"]), Spacer(1, 12),
             Paragraph("Next steps", st["Heading2"])] + [Paragraph(f"• {f['title']}", st["BodyText"]) for f in summary["top_fixes"]]
    doc.build(story)
    return buf.getvalue()


def send_monthly(db: Session, b: Business) -> bool:
    s = monthly_summary(db, b)
    sent = send_email(b.contact_email or "", f"{b.name}: your monthly visibility report", s["plain_words"], [(f"{b.name}-{s['month']}.pdf", pdf(s), "application/pdf")]) if b.contact_email else False
    log(db, "reporter", "report_sent" if sent else "report_built", b.id, month=s["month"], emailed=sent)
    db.commit()
    return sent
