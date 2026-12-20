"""Posting to the project's social networks, behind approval.

Networks: Facebook page, Instagram business account, LinkedIn (a member or an organisation), X. Each is connected with an access token the project owner creates in the network's own developer
settings (see NETWORKS[...]["how"]); the token is checked with the network before it is kept, and is stored encrypted.
THE RULE: a post is published only when its status is "scheduled" (a person approved it, or the project's policy for the social action is "auto") and its time has come. Drafts never go out.
Posts are made from the project's real profile and articles; nothing is invented (the AI is told so), and each network's length limit is kept.
"""
from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import Article, Business, SocialAccount, SocialPost
from . import ai, crypto
from .net import site_client

logger = logging.getLogger("seo.social")
GRAPH = "https://graph.facebook.com/v19.0"
LIMITS = {"x": 280, "linkedin": 3000, "facebook": 63206, "instagram": 2200}
MAX_OPEN = 4  # drafts and scheduled posts waiting per network: more looks like spam
NETWORKS: dict[str, dict[str, Any]] = {
    "facebook": {"label": "Facebook page", "id_label": "Page ID", "needs_image": False,
                 "how": "In Meta for Developers create an app, add the Pages API, and generate a long-lived Page access token for your page (permissions pages_manage_posts, pages_read_engagement). Paste the Page ID and the token."},
    "instagram": {"label": "Instagram business account", "id_label": "Instagram business account ID", "needs_image": True,
                  "how": "Link the Instagram professional account to your Facebook page, then in the same Meta app get a token with instagram_basic and instagram_content_publish. Paste the Instagram account ID and the token. Every Instagram post needs a public image address."},
    "linkedin": {"label": "LinkedIn", "id_label": "Author (urn:li:person:… or urn:li:organization:…)", "needs_image": False,
                 "how": "In the LinkedIn developer portal create an app with the “Share on LinkedIn” product (w_member_social) or the Community Management API for a company page. Paste the author URN and the access token."},
    "x": {"label": "X (Twitter)", "id_label": "", "needs_image": False,
          "how": "In the X developer portal create a project with read and write permission and generate an OAuth 2.0 user access token (scopes tweet.read tweet.write users.read). X's API is paid. Paste the token."},
}


class SocialError(RuntimeError):
    pass


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _msg(r: httpx.Response) -> str:
    try:
        j = r.json()
        e = j.get("error") or j.get("detail") or j.get("message") or j
        return (e.get("message") if isinstance(e, dict) else str(e))[:200]
    except Exception:  # noqa: BLE001
        return (r.text or "")[:200]


def _token(acct: SocialAccount) -> str:
    if not acct.token_enc:
        raise SocialError("No access token is saved.")
    return crypto.unseal(acct.token_enc)


# ---------------------------------------------------------------------------------------------------------------- connect
def check(network: str, token: str, external_id: str | None) -> dict[str, Any]:
    """Asks the network who this token is. Returns {label, external_id}; raises SocialError with the network's own reason."""
    with site_client(25) as c:
        if network == "facebook":
            r = c.get(f"{GRAPH}/{external_id}", params={"fields": "name", "access_token": token})
            if r.status_code != 200:
                raise SocialError(_msg(r))
            return {"label": r.json().get("name"), "external_id": external_id}
        if network == "instagram":
            r = c.get(f"{GRAPH}/{external_id}", params={"fields": "username", "access_token": token})
            if r.status_code != 200:
                raise SocialError(_msg(r))
            return {"label": "@" + str(r.json().get("username")), "external_id": external_id}
        if network == "linkedin":
            r = c.get("https://api.linkedin.com/v2/userinfo", headers={"Authorization": f"Bearer {token}"})
            if r.status_code != 200:
                raise SocialError(_msg(r))
            j = r.json()
            return {"label": j.get("name") or "LinkedIn member", "external_id": external_id or f"urn:li:person:{j.get('sub')}"}
        if network == "x":
            r = c.get("https://api.twitter.com/2/users/me", headers={"Authorization": f"Bearer {token}"})
            if r.status_code != 200:
                raise SocialError(_msg(r))
            d = r.json().get("data") or {}
            return {"label": "@" + str(d.get("username")), "external_id": d.get("id")}
    raise SocialError("Unknown network.")


def connect(db: Session, b: Business, network: str, token: str, external_id: str | None) -> SocialAccount:
    if network not in NETWORKS:
        raise SocialError("Unknown network.")
    if NETWORKS[network]["id_label"] and not (external_id or network == "linkedin"):
        raise SocialError(f"{NETWORKS[network]['id_label']} is needed.")
    got = check(network, token.strip(), (external_id or "").strip() or None)
    acct = db.scalar(select(SocialAccount).where(SocialAccount.business_id == b.id, SocialAccount.network == network))
    if acct is None:
        acct = SocialAccount(business_id=b.id, network=network)
        db.add(acct)
    acct.token_enc, acct.label, acct.external_id = crypto.seal(token.strip()), got["label"], got["external_id"]
    acct.status, acct.last_error, acct.last_checked_at = "connected", None, _now()
    db.commit()
    return acct


# ---------------------------------------------------------------------------------------------------------------- publish
def _facebook(acct: SocialAccount, p: SocialPost) -> tuple[str, str | None]:
    tok = _token(acct)
    with site_client(40) as c:
        if p.image_url:
            r = c.post(f"{GRAPH}/{acct.external_id}/photos", data={"url": p.image_url, "caption": p.text + (f"\n{p.link}" if p.link else ""), "access_token": tok})
        else:
            r = c.post(f"{GRAPH}/{acct.external_id}/feed", data={"message": p.text, **({"link": p.link} if p.link else {}), "access_token": tok})
    if r.status_code != 200:
        raise SocialError(_msg(r))
    pid = r.json().get("post_id") or r.json().get("id")
    return str(pid), f"https://www.facebook.com/{pid}"


def _instagram(acct: SocialAccount, p: SocialPost) -> tuple[str, str | None]:
    if not p.image_url:
        raise SocialError("An Instagram post needs a public image address.")
    tok = _token(acct)
    with site_client(60) as c:
        r = c.post(f"{GRAPH}/{acct.external_id}/media", data={"image_url": p.image_url, "caption": p.text, "access_token": tok})
        if r.status_code != 200:
            raise SocialError(_msg(r))
        r2 = c.post(f"{GRAPH}/{acct.external_id}/media_publish", data={"creation_id": r.json()["id"], "access_token": tok})
    if r2.status_code != 200:
        raise SocialError(_msg(r2))
    return str(r2.json().get("id")), None


def _linkedin(acct: SocialAccount, p: SocialPost) -> tuple[str, str | None]:
    body: dict[str, Any] = {"author": acct.external_id, "lifecycleState": "PUBLISHED", "visibility": {"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"},
                            "specificContent": {"com.linkedin.ugc.ShareContent": {"shareCommentary": {"text": p.text}, "shareMediaCategory": "NONE"}}}
    if p.link:
        body["specificContent"]["com.linkedin.ugc.ShareContent"].update(shareMediaCategory="ARTICLE", media=[{"status": "READY", "originalUrl": p.link}])
    with site_client(40) as c:
        r = c.post("https://api.linkedin.com/v2/ugcPosts", json=body, headers={"Authorization": f"Bearer {_token(acct)}", "X-Restli-Protocol-Version": "2.0.0"})
    if r.status_code not in (200, 201):
        raise SocialError(_msg(r))
    pid = r.headers.get("x-restli-id") or r.json().get("id")
    return str(pid), f"https://www.linkedin.com/feed/update/{pid}/"


def _x(acct: SocialAccount, p: SocialPost) -> tuple[str, str | None]:
    text = p.text if not p.link or p.link in p.text else f"{p.text} {p.link}"
    with site_client(40) as c:
        r = c.post("https://api.twitter.com/2/tweets", json={"text": text[:280]}, headers={"Authorization": f"Bearer {_token(acct)}"})
    if r.status_code not in (200, 201):
        raise SocialError(_msg(r))
    pid = (r.json().get("data") or {}).get("id")
    return str(pid), f"https://x.com/i/web/status/{pid}"


SENDERS = {"facebook": _facebook, "instagram": _instagram, "linkedin": _linkedin, "x": _x}


def publish_one(db: Session, p: SocialPost) -> SocialPost:
    """Publishes ONE post that is scheduled. A post in any other state is refused: nothing goes out without an approval."""
    if p.status != "scheduled":
        raise SocialError("Only an approved post can be published.")
    acct = db.scalar(select(SocialAccount).where(SocialAccount.business_id == p.business_id, SocialAccount.network == p.network))
    p.attempts += 1
    try:
        if acct is None or acct.status != "connected":
            raise SocialError(f"{NETWORKS[p.network]['label']} is not connected.")
        if len(p.text) > LIMITS[p.network]:
            raise SocialError(f"The text is longer than {LIMITS[p.network]} characters.")
        p.external_id, p.post_url = SENDERS[p.network](acct, p)
        p.status, p.posted_at, p.error = "posted", _now(), None
    except Exception as exc:  # noqa: BLE001
        p.error = str(exc)[:300]
        p.status = "failed"
        if acct is not None and re.search(r"token|expired|permission|oauth|unauthor", p.error, re.I):
            acct.status, acct.last_error = "error", p.error
    db.commit()
    return p


def publish_due(db: Session, limit: int = 10) -> int:
    n = 0
    for p in db.scalars(select(SocialPost).where(SocialPost.status == "scheduled", SocialPost.due_at <= _now()).order_by(SocialPost.due_at).limit(limit)):
        publish_one(db, p)
        n += 1
    return n


# ---------------------------------------------------------------------------------------------------------------- drafting
def next_slot(db: Session, b: Business, network: str) -> datetime:
    """The next free weekday morning (10:00 in the project's zone is approximated as 04:30 UTC for India, 10:00 UTC elsewhere) after the last scheduled post of the network."""
    last = db.scalar(select(SocialPost.due_at).where(SocialPost.business_id == b.id, SocialPost.network == network, SocialPost.due_at.is_not(None)).order_by(SocialPost.due_at.desc()).limit(1))
    day = max((last or _now()) + timedelta(days=1), _now() + timedelta(hours=2))
    while day.weekday() >= 5:
        day += timedelta(days=1)
    return day.replace(hour=4, minute=30, second=0, microsecond=0) if (b.country or "IN").upper() == "IN" else day.replace(hour=10, minute=0, second=0, microsecond=0)


def draft(db: Session, b: Business, networks: list[str], topic: str | None = None, link: str | None = None, source: str = "manual") -> list[SocialPost]:
    """One draft per network, written from the project's real profile (and the topic or article), within each network's limit. Not scheduled."""
    from ..routers.tools import _about  # noqa: PLC0415
    if not ai.is_configured():
        raise SocialError("AI is not set up, so posts cannot be written.")
    networks = [n for n in networks if n in LIMITS]
    if not networks:
        return []
    prompt = (f"{_about(b)}\nTopic: {topic or 'something useful for this business’s customers, from the profile above'}\n" + (f"Link to include: {link}\n" if link else "")
              + f"Networks and their maximum lengths: { {n: LIMITS[n] for n in networks} }\n"
              'Return {"posts": [{"network": "...", "text": "the post, within the limit", "hashtags": ["..."]}]} with exactly one post per network. Use only facts from the profile and topic: '
              "no invented offers, prices, awards or claims. No emoji spam. Write for that network's readers.")
    out = ai.complete_json("You write social media posts for a local business. Return JSON only.", prompt, temperature=0.6, max_tokens=1800)
    made = []
    for x in out.get("posts") or []:
        net = x.get("network")
        if net not in networks:
            continue
        tags = " ".join(f"#{t.lstrip('#')}" for t in (x.get("hashtags") or [])[:6])
        text = f"{(x.get('text') or '').strip()}\n\n{tags}".strip() if net != "x" else (x.get("text") or "").strip()
        text = text[:LIMITS[net]].rstrip()
        if not text:
            continue
        p = SocialPost(business_id=b.id, network=net, text=text, link=link, source=source, status="draft")
        db.add(p)
        made.append(p)
    db.commit()
    return made


def open_count(db: Session, b: Business, network: str) -> int:
    return len(db.scalars(select(SocialPost.id).where(SocialPost.business_id == b.id, SocialPost.network == network, SocialPost.status.in_(("draft", "scheduled")))).all())


def latest_article_link(db: Session, b: Business) -> tuple[str | None, str | None]:
    a = db.scalar(select(Article).where(Article.business_id == b.id, Article.wp_url.is_not(None)).order_by(Article.id.desc()).limit(1))
    return (a.wp_url, a.title) if a else (None, None)


def public(p: SocialPost) -> dict[str, Any]:
    return {"id": p.id, "network": p.network, "text": p.text, "link": p.link, "image_url": p.image_url, "status": p.status, "due_at": p.due_at.isoformat() if p.due_at else None,
            "posted_at": p.posted_at.isoformat() if p.posted_at else None, "post_url": p.post_url, "error": p.error, "source": p.source, "limit": LIMITS.get(p.network)}
