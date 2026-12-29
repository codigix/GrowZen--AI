"""Triage: before the autopilot works, it lists what is wrong with the project, ranks the problems by how serious they are, and works in that order.

Only data the software already holds is read (the last audit's numbers, the backlink audit's reading, the website-change queue, the outreach drafts): no
network call, nothing invented. A problem that was not measured is not listed. Generic: it knows no project by name.

Severity: critical (losing visibility or value now) > high > medium > low. A step with a critical or high problem is moved up to just after the audit, but only
steps that need nothing from the research steps (PULLABLE): the page and keyword steps keep their place because they depend on the competitor and keyword research.
"""
from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..models import Business

RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3}
PULLABLE = ("fix_critical", "code_fixes", "site_gaps", "indexing", "backlinks")  # need nothing from the research steps
FIRST = "audit"  # always first: it produces the numbers the list is built from


def _item(severity: str, step: str, title: str, count: int | None, why: str) -> dict[str, Any]:
    return {"severity": severity, "step": step, "title": title, "count": count, "why": why}


def _site_items(db: Session, b: Business) -> list[dict[str, Any]]:
    """What the website audit found, grouped like the audit page groups it (same kind of problem = one line), each saying whether the agent can fix it or a person must.
    Read from the audit that is in memory (right after the audit step, or while the server has it); without it the last audit's counts are used by `build`."""
    from . import seo_autopilot as ap
    out: list[dict[str, Any]] = []
    sev = {"critical": "critical", "serious": "high", "warning": "medium"}
    for level in ("critical", "serious", "warning"):
        try:
            rep = ap.critical_report(db, b, level)
        except Exception:  # noqa: BLE001 - an unreadable level is not listed
            db.rollback()
            continue
        for g in rep.get("items", []):
            if g.get("done") or not g.get("count"):
                continue
            mine = g["who"] == "agent"
            step = ("fix_critical" if level == "critical" else "code_fixes") if mine else None
            out.append({**_item(sev[level], step or "", g.get("title") or g["code"], int(g["count"]), (g.get("how") or g.get("fix") or "")[:220]),
                        "owner": "agent" if mine else "you", "area": g.get("area"), "code": g["code"]})
    return out


def _xray_items(b: Business) -> list[dict[str, Any]]:
    """The whole-site Page X-Ray averages kept by the audit step: weak AI-answer (AEO) and AI-search (GEO) pages."""
    x = (b.seo_autopilot or {}).get("xray_site") or {}
    out = []
    for k, label in (("aeo", "AI answers (AEO)"), ("geo", "AI search (GEO)")):
        v = x.get(k)
        if isinstance(v, (int, float)) and v < 60:
            out.append({**_item("medium", "ai_pages", f"Pages weak for {label}", int(x.get("pages") or 0), f"Average {k.upper()} score {int(v)} across {x.get('pages')} pages; the weakest are listed in the Page X-Ray."), "owner": "agent"})
    return out


def build(db: Session, b: Business) -> list[dict[str, Any]]:
    """The project's problems, most serious first. Each says which autopilot step works on it."""
    ap = b.seo_autopilot or {}
    out: list[dict[str, Any]] = []
    a = ap.get("audit_summary") or {}
    detail = _site_items(db, b)
    out += detail
    if not detail and a.get("critical"):  # the audit itself is not in memory (server restarted): the counts kept from the last audit
        out.append(_item("critical", "fix_critical", "Critical site problems", int(a["critical"]), "Found by the last audit" + (f" in {', '.join(a['areas'][:3])}" if a.get("areas") else "") + "; they can stop pages being found."))
    if not detail and a.get("serious"):
        out.append(_item("high", "code_fixes", "Serious site problems", int(a["serious"]), "Found by the last audit; fixed in the site's code where the site is connected."))
    out += _xray_items(b)
    h = ap.get("backlink_health") or {}
    tr = h.get("trend") or {}
    if h.get("links_broken"):
        out.append(_item("critical" if int(h["links_broken"]) >= 20 else "high", "backlinks", "Backlinks pointing at broken pages", int(h["links_broken"]), "Each one passes no value until the page works or redirects."))
    if tr.get("rising"):
        out.append(_item("critical", "backlinks", "Toxic linking sites are rising", int(tr.get("change") or 0), f"{tr.get('change')} more than {tr.get('weeks')} weeks ago."))
    if h.get("risk") == "High" and h.get("review_toxic"):
        out.append(_item("high", "backlinks", "Toxic backlinks waiting for a decision", int(h["review_toxic"]), f"{h.get('toxic_share')}% of links come from sites flagged toxic; a person decides what to disavow."))
    sp = ap.get("disavow_spam") or {}
    if sp.get("count"):
        out.append({**_item("medium", "backlinks", "Spam sites ready for the disavow file", int(sp["count"]), "Real spam only (own and client sites are whitelisted). Download the file in Backlink Audit and upload it in Search Console: Google takes it from a person."), "owner": "you"})
    try:
        from ..models import SiteChange
        rows = dict(db.execute(select(SiteChange.status, func.count()).where(SiteChange.business_id == b.id, SiteChange.status.in_(("failed", "pending"))).group_by(SiteChange.status)).all())
        if rows.get("failed"):
            out.append(_item("high", "website_changes", "Website changes that failed", int(rows["failed"]), "They did not reach the site; the reason is on each change."))
        if rows.get("pending"):
            out.append(_item("medium", "website_changes", "Website changes waiting to be applied", int(rows["pending"]), "Written and checked, not on the site yet."))
    except Exception:  # noqa: BLE001 - an unreadable queue is simply not listed
        db.rollback()
    drafts = sum(1 for x in (ap.get("link_drafts") or []) if isinstance(x, dict) and x.get("status") == "draft")
    if drafts:
        out.append(_item("low", "link_building", "Outreach emails waiting", drafts, "Drafted, not sent."))
    return sorted(out, key=lambda x: (RANK[x["severity"]], -(x["count"] or 0)))


def order(base: list[str], items: list[dict[str, Any]]) -> list[str]:
    """`base` is the normal journey order. Steps with a critical or high problem (and that may move) go right after the audit, most serious first; the rest keep their place."""
    pull: list[str] = []
    for it in items:
        if it["severity"] in ("critical", "high") and it["step"] in PULLABLE and it["step"] in base and it["step"] not in pull:
            pull.append(it["step"])
    if not pull:
        return list(base)
    rest = [k for k in base if k not in pull]
    at = rest.index(FIRST) + 1 if FIRST in rest else 0
    return rest[:at] + pull + rest[at:]
