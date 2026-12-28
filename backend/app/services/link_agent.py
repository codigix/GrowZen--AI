"""Link agent: earns new backlinks by outreach, from places that really link to the project's competitors.

Each weekly run (at most MAX_PER_RUN sites):
  1. takes the best unused opportunities of the Backlink Intelligence page (a competitor has a link there, we do not, quality-checked, not risky)
  2. reads each site's PUBLIC contact addresses (only addresses the site itself publishes)
  3. writes one short email per site (guest post, listing or link request) from the project's real facts
  ask   -> the emails wait as drafts on the SEO Autopilot page: Send or Skip
  auto  -> they are sent from the connected Google account, never more than the daily limit; each place is marked "contacted"
Places that need the owner's own account (posting a profile or an article yourself) cannot be done by email: they stay in the Backlinks plan.
No payment, no link swaps, nothing invented, and nobody is emailed twice.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business

logger = logging.getLogger("seo.link_agent")
MAX_PER_RUN = 5
KEEP_DRAFTS = 60  # drafts waiting, and the record of what was sent: room for both


def drafts(b: Business) -> list[dict[str, Any]]:
    return list((b.seo_autopilot or {}).get("link_drafts") or [])


def _save(db: Session, b: Business, items: list[dict[str, Any]]) -> None:
    b.seo_autopilot = {**(b.seo_autopilot or {}), "link_drafts": items[:KEEP_DRAFTS]}
    db.add(b)
    db.commit()


def _kind(x: dict[str, Any]) -> str:
    cat = ((x.get("category") or {}).get("key") or "").lower()
    if cat in ("directory", "listing", "citation", "business_directory"):
        return "listing"
    if cat in ("blog", "website", "news", "magazine"):
        return "guest_post"
    return "submit_link"


def run(db: Session, b: Business, mode: str) -> dict[str, Any]:
    from ..backlinks import hub, pitch
    from ..services import gmail_send
    if not b.website:
        return {"skipped": "The project has no website address."}
    items = drafts(b)
    sent = 0
    if mode == "auto":  # earlier drafts that were waiting go out first
        left = []
        for d in items:
            if d.get("status") == "draft":
                try:
                    pitch.send(db, b, d["domain"], d["to"], d["subject"], d["body"], None, "competitor")
                    d["status"], d["at"] = "sent", datetime.now(timezone.utc).isoformat()
                    sent += 1
                except ValueError as exc:
                    d["error"] = str(exc)[:200]
            left.append(d)
        items = left
    o = hub.opportunities(db, b)
    if o.get("state") != "ok":
        _save(db, b, items)
        return {"done": sent, "note": f"{sent} sent. " + {"no_target": "The project has no tracked website domain yet.", "no_competitors": "No competitors are saved yet, so there is nothing to compare links with."}.get(o.get("state"), "")} if sent else {"skipped": {"no_target": "The project has no tracked website domain yet.", "no_competitors": "No competitors are saved yet, so there is nothing to compare links with."}.get(o.get("state"), "No link opportunities are available.")}
    known = {d["domain"] for d in items}
    pool = [x for x in o.get("opportunities") or [] if x["status"] == "new" and x["domain"] not in known and (x.get("action") or {}).get("method") == "email" and x.get("useful") != "risky"]
    if not pool:
        _save(db, b, items)
        manual = sum(1 for x in o.get("opportunities") or [] if x["status"] == "new" and (x.get("action") or {}).get("method") != "email")
        return {"done": sent, "note": f"{sent} sent. No new site that can be emailed" + (f"; {manual} others need your own account (see Backlinks, opportunities)." if manual else ".")} if sent else {"skipped": "No new competitor link source can be reached by email." + (f" {manual} need your own account (see Backlinks, opportunities)." if manual else "")}
    made, skipped = 0, 0
    want_send = mode == "auto" and gmail_send.can_send(gmail_send.connection_for(db, b))
    for x in pool:
        if made >= MAX_PER_RUN:
            break
        try:
            contacts = pitch.find_contacts(x["domain"])["contacts"]
        except Exception:  # noqa: BLE001
            contacts = []
        if not contacts:
            skipped += 1
            continue
        to = contacts[0] if isinstance(contacts[0], str) else (contacts[0].get("email") or "")
        if not to:
            skipped += 1
            continue
        d = pitch.generate(b, x["domain"], _kind(x), url=b.website, title=b.name or "", description=(b.description or "")[:200], about=(x.get("sample") or {}).get("title") or "")
        row = {"domain": x["domain"], "to": to, "kind": _kind(x), "subject": d["subject"], "body": d["body"], "why": f"{x.get('competitor_count', 1)} competitor(s) have a link there; quality: {(x.get('quality') or {}).get('verdict') or 'checked'}",
               "status": "draft", "created": datetime.now(timezone.utc).isoformat()}
        if want_send:
            try:
                pitch.send(db, b, row["domain"], to, row["subject"], row["body"], None, "competitor")
                row["status"], row["at"] = "sent", datetime.now(timezone.utc).isoformat()
                sent += 1
            except ValueError as exc:
                row["error"] = str(exc)[:200]
        items.insert(0, row)
        made += 1
    _save(db, b, items)
    if mode == "auto" and not want_send:
        tail = " Nothing was sent: no Google account with permission to send email is connected, so the emails wait as drafts."
    else:
        tail = ""
    waiting = sum(1 for d in items if d.get("status") == "draft")
    return {"done": made, "note": f"{made} outreach email{'s' if made != 1 else ''} written for competitor link sources; {sent} sent, {waiting} waiting for you.{tail}" + (f" {skipped} sites had no public contact address." if skipped else "")}


def act(db: Session, b: Business, domain: str, what: str) -> dict[str, Any]:
    """Send or skip one waiting draft (a person pressed the button)."""
    from ..backlinks import pitch, playbook
    items = drafts(b)
    d = next((x for x in items if x["domain"] == domain and x.get("status") == "draft"), None)
    if d is None:
        raise ValueError("That draft is no longer waiting.")
    if what == "send":
        pitch.send(db, b, domain, d["to"], d["subject"], d["body"], None, "competitor")
        d["status"], d["at"] = "sent", datetime.now(timezone.utc).isoformat()
    else:
        playbook.set_status(db, b, domain, "skipped", "Skipped from the SEO autopilot", "competitor")
        d["status"] = "skipped"
    d.pop("error", None)
    _save(db, b, items)
    return d
