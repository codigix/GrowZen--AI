"""Backlink clean-up the autopilot can do on its own, safely.

* Whitelist: a referring site that belongs to this account (the project's own site, or another project the same owner manages, such as a client site that carries a
  "designed by" credit) is never a toxic link. It is marked whitelisted unless a person already decided about it. Profiles on shared platforms (tumblr, blogspot, pinterest)
  cannot be told apart from other people's by domain, so they are left for a person.
* Disavow file: only sites that look like real spam are listed: the audit marked them toxic AND they show a spam marker of their own (spam score, spam-only domain ending,
  spam words in the name, a link network, forum or comment links). A weak or irrelevant site alone is not spam. The file is only prepared: Google accepts it from a person
  in Search Console, so nothing is sent and no site is marked disavowed here.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Business
from . import audit as backlink_audit
from .models import BiDomainReview
from .urls import registrable_domain

SPAM_MARKERS = {"spam_score", "spam_tld", "spam_words", "network_ip", "forum_comment"}


def own_domains(db: Session, b: Business) -> set[str]:
    """Registrable domains of the websites of every project the same owner manages (this project included)."""
    out: set[str] = set()
    rows = db.scalars(select(Business.website).where(Business.owner_id == b.owner_id)) if b.owner_id else [b.website]
    for w in list(rows) + [b.website]:
        host = (w or "").replace("https://", "").replace("http://", "").split("/")[0].strip().lower()
        if host:
            out.add(registrable_domain(host))
    return out


def pick_own(domains: list[dict[str, Any]], own: set[str]) -> list[str]:
    return [d["domain"] for d in domains if d.get("group") == "review" and registrable_domain(d["domain"]) in own]


def pick_spam(domains: list[dict[str, Any]], own: set[str]) -> list[dict[str, Any]]:
    return [d for d in domains if d.get("band") == "toxic" and d.get("group") == "review" and registrable_domain(d["domain"]) not in own and SPAM_MARKERS & set(d.get("markers") or [])]


def file_text(domain: str, picks: list[dict[str, Any]]) -> str:
    lines = [f"# Disavow file prepared by the GrowZen backlink audit for {domain}: real spam only. Check each site, then upload it in Search Console (Disavow links tool)."]
    for d in picks:
        hit = ", ".join(sorted(SPAM_MARKERS & set(d["markers"])))
        lines += [f"# {hit} ({d['links']} link{'s' if d['links'] != 1 else ''})", f"domain:{d['domain']}"]
    return "\n".join(lines) + "\n"


def run(db: Session, b: Business) -> dict[str, Any]:
    """Whitelist the account's own sites and prepare the spam-only disavow file. Returns {whitelisted, spam, file} (None when the project has no backlink data)."""
    r = backlink_audit.report(db, b)
    if r.get("state") != "ok":
        return {}
    own = own_domains(db, b)
    target = r["domain"]
    done = pick_own(r["domains"], own)
    have = {x.source_domain: x for x in db.scalars(select(BiDomainReview).where(BiDomainReview.business_id == b.id, BiDomainReview.target_domain == target))}
    for dom in done:
        row = have.get(dom)
        if row is None:
            db.add(BiDomainReview(business_id=b.id, target_domain=target, source_domain=dom, status="whitelisted", note="Own or client site of this account (set by the software)"))
        elif row.status == "review":  # a comment and no decision yet
            row.status = "whitelisted"
    spam = pick_spam(r["domains"], own)
    ap = dict(b.seo_autopilot or {})
    ap["disavow_spam"] = {"at": datetime.now(timezone.utc).isoformat(), "count": len(spam), "domains": [d["domain"] for d in spam][:60]}
    b.seo_autopilot = ap
    db.add(b)
    db.commit()
    return {"whitelisted": len(done), "spam": len(spam), "file": file_text(target, spam) if spam else ""}
