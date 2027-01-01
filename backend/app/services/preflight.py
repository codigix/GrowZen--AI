"""Checked before anything is queued for, or sent to, a Google profile: is it about this business, and may it go out without a person?

`problem` gives a reason to refuse: the text or a link names another of the owner's projects (its website or phone number), the picture was uploaded for another project, the linked
Google profile belongs to another website, a reply shares a phone number or email that is not the business's own, or an offer has already ended.
`risk` sorts what is left: "low" is routine, "high" is always read and decided by a person, one item at a time.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..models import AgentTask, Business, Post, Review
from . import site_guard

# Addresses many businesses share: one project having its page there says nothing about a link to the same site.
SHARED = ("facebook.com", "instagram.com", "linkedin.com", "youtube.com", "youtu.be", "twitter.com", "x.com", "pinterest.com", "google.com", "goo.gl", "g.page", "g.co", "wa.me", "whatsapp.com", "justdial.com",
          "indiamart.com", "sulekha.com", "tradeindia.com", "linktr.ee", "bit.ly", "t.me")
CLAIM = re.compile(r"\b(best|no\.?\s?1|number one|#1|cheapest|lowest price\w*|guarantee\w*|100\s?%|award[- ]winning|world[- ]class|certified|cure[sd]?|risk[- ]free)\b", re.I)
_PHONE = re.compile(r"(?<![\w/])\+?\d(?:[\s().-]{0,2}\d){9,13}(?!\d)")
_EMAIL = re.compile(r"[\w.+-]+@([\w-]+(?:\.[\w-]+)+)")
SAME_TOPIC = timedelta(days=30)


class PreflightError(ValueError):
    """Refused before it reached the queue or Google (answered as 422)."""


def _digits(v: Any) -> str:
    return re.sub(r"\D", "", str(v or ""))[-10:]


def _phones(b: Any) -> set[str]:
    return {d for d in (_digits(p) for p in (getattr(b, "phone", None), *(getattr(b, "additional_phones", None) or []))) if len(d) == 10}


def _shared(host: str) -> bool:
    return any(host == s or host.endswith("." + s) for s in SHARED)


class Guard:
    """The other projects of the owner and the recent posts, read once for a list of items."""

    def __init__(self, db: Session, b: Business):
        self.db, self.b = db, b
        q = select(Business.name, Business.website, Business.phone, Business.additional_phones).where(Business.id != b.id)
        if b.owner_id is not None:
            q = q.where(Business.owner_id == b.owner_id)
        mine, me = _phones(b), site_guard.host_of(b.website)
        self.hosts: dict[str, str] = {}
        self.phones: dict[str, str] = {}
        self.names: list[str] = []
        for o in db.execute(q):
            h = site_guard.host_of(o.website)
            if h and not _shared(h) and not (me and (site_guard.belongs_to(h, me) or site_guard.belongs_to(me, h))):
                self.hosts.setdefault(h, o.name)
            for p in _phones(o) - mine:  # a number both projects use is this project's own
                self.phones.setdefault(p, o.name)
            if o.name and len(o.name) > 3 and o.name.strip().lower() != (b.name or "").strip().lower():
                self.names.append(o.name.strip())
        self._recent: list[tuple[int, set[str]]] | None = None

    # ---- refused
    def foreign(self, *texts: str | None) -> str | None:
        """What in these texts or links belongs to another project."""
        for t in texts:
            if not t:
                continue
            for h, name in self.hosts.items():
                if site_guard.mentions_host(t, h):
                    return f"It has {h}, the website of your project \"{name}\", but this is {self.b.name}" + (f" ({site_guard.host_of(self.b.website)})" if self.b.website else "") + ". Nothing was queued or sent."
            for m in re.finditer(r"\d(?:[\s().-]{0,2}\d){9,13}", t):
                if (name := self.phones.get(_digits(m.group()))) is not None:
                    return f"It has {m.group().strip()}, the phone number of your project \"{name}\", but this is {self.b.name}. Nothing was queued or sent."
        return None

    def private(self, reply: str | None) -> str | None:
        """A public reply must not carry anyone's private contact details."""
        own = _phones(self.b)
        for m in _PHONE.finditer(reply or ""):
            if re.match(r"\d{4}-\d\d-\d\d", m.group()):
                continue  # a date
            if _digits(m.group()) not in own:
                return f"The reply has a phone number ({m.group().strip()}) that is not on this business's profile. Replies are public: take it out, or add it to the profile's numbers first."
        ours = {e.strip().lower() for e in (self.b.contact_email, self.b.connection.email if self.b.connection else None) if e}
        for m in _EMAIL.finditer(reply or ""):
            if m.group().lower().rstrip(".") not in ours and not site_guard.belongs_to(m.group(1), self.b.website):
                return f"The reply has an email address ({m.group()}) that is not this business's own. Replies are public: take it out."
        return None

    def profile(self) -> str | None:
        """The linked Google profile was found to belong to another website."""
        return (self.b.gbp_status or {}).get("site_mismatch")

    def post(self, p: Any) -> str | None:
        """`p`: a Post, or anything with its fields."""
        get = p.get if isinstance(p, dict) else lambda k: getattr(p, k, None)
        if not isinstance(p, dict) and p.business_id != self.b.id:
            return "This post belongs to another project, so it was not queued or sent."
        if why := self.foreign(get("title"), get("body"), get("cta_url"), get("redeem_url"), get("terms")):
            return why
        m = re.search(r"/public/gbp-post-image/upload/(\d+)/", get("image_url") or "")
        if m and int(m.group(1)) != self.b.id:
            return "The picture was uploaded for another project. Choose a picture of this business."
        ends = get("ends_on")
        if ends and get("post_type") in ("Offer", "Event"):
            from . import localtime
            if ends < localtime.today(self.b):
                return f"This {str(get('post_type')).lower()} ended on {ends:%d %b %Y}. Change its dates before publishing it."
        return None

    def fields(self, changes: dict[str, Any]) -> str | None:
        """Changed profile fields: texts, links and phone numbers."""
        links = [x.get("url") for x in changes.get("action_links") or [] if isinstance(x, dict)]
        texts = [f"{s.get('name') or ''} {s.get('description') or ''}" for s in changes.get("services") or [] if isinstance(s, dict)]
        if why := self.foreign(changes.get("description"), changes.get("website"), changes.get("booking_url"), *links, *texts):
            return why
        for p in (changes.get("phone"), *(changes.get("additional_phones") or [])):
            if (name := self.phones.get(_digits(p))) is not None:
                return (f"{p} is the phone number of your project \"{name}\", so it was not saved for {self.b.name}. "
                        "If both businesses really share it, set it on the Google profile itself and press Sync now.")
        return None

    def task(self, t: AgentTask) -> str | None:
        """Why this prepared item must not be queued or sent, or None."""
        d = t.detail or {}
        if t.business_id != self.b.id:
            return "This item belongs to another project, so it was not queued or sent."
        if t.kind in ("gbp_post", "review_reply", "gbp_photo", "profile_edit") and (why := self.profile()):
            return why
        if t.kind in ("gbp_post", "review_reply", "gbp_photo") and self.b.gbp_location and self.b.verification in ("suspended", "disabled"):  # profile edits stay possible: they are how it is put right
            return f"Google has {self.b.verification} this profile, so nothing is sent to it. Put that right with Google, press Sync now, then approve it again."
        if t.kind == "gbp_post":
            p = self.db.get(Post, d.get("post_id"))
            return self.post(p) if p is not None else None
        if t.kind == "review_reply":
            r = self.db.get(Review, d.get("review_id"))
            if r is not None and r.business_id != self.b.id:
                return "This review belongs to another project, so the reply was not queued or sent."
            text = d.get("text") or (r.reply_text if r else None)
            return self.foreign(text) or self.private(text)
        if t.kind == "gbp_photo":
            f = str(d.get("file") or "")
            return "This photo was uploaded for another project." if f.startswith("autopilot/") and not f.startswith(f"autopilot/{self.b.id}/") else None
        if t.kind == "profile_edit" and isinstance(d.get("changes"), dict):
            now = {k: getattr(self.b, k, None) for k in d["changes"]}
            return self.fields({k: v for k, v in d["changes"].items() if v != now[k]})
        return None

    # ---- how much care it needs
    def similar(self, p: Post) -> bool:
        """Nearly the same words as another post that went out, or is about to, within 30 days."""
        if self._recent is None:
            since = datetime.now(timezone.utc) - SAME_TOPIC
            self._recent = [(x.id, _words(x.body)) for x in self.db.scalars(select(Post).where(Post.business_id == self.b.id, Post.status.in_(("published", "scheduled")), Post.updated_at >= since))]
        mine = _words(p.body)
        return len(mine) >= 6 and any(i != p.id and len(w) >= 6 and len(mine & w) / len(mine | w) >= 0.6 for i, w in self._recent)

    def risk(self, t: AgentTask) -> tuple[str, str]:
        """("low" | "high", why). High always waits for a person and is never approved in bulk."""
        from . import auto_publish
        d = t.detail or {}
        if why := self.task(t):
            return "high", why
        if t.kind == "keyword_add":
            return "low", "Only starts tracking a search. Nothing changes on Google."
        if auto_publish.blocked(self.b):
            return "high", "A health business: a person reads every item."
        if t.kind == "profile_edit":
            return "high", "Changes what the public reads on the profile."
        if t.kind == "gbp_photo":
            return ("high", "Replaces the cover photo or logo.") if d.get("category") in ("COVER", "LOGO", "PROFILE") else ("low", "A photo added to the gallery.")
        if t.kind == "review_reply":
            r = self.db.get(Review, d.get("review_id"))
            stars, body = (r.rating if r else d.get("rating")) or 0, (r.body if r else "") or ""
            flags = auto_publish.risk_flags(body) or d.get("risk_flags") or []
            if flags:
                return "high", f"The review mentions: {', '.join(flags)}."
            if stars <= 3:
                return "high", f"A {stars}-star review."
            if auto_publish.COMPLAINT.search(body):
                return "high", "A good rating, but the review may hold a complaint."
            if auto_publish.SENSITIVE.search(d.get("text") or (r.reply_text if r else "") or ""):
                return "high", "The reply has a price, offer, link or number."
            return "low", f"A thank-you for a {stars}-star review."
        p = self.db.get(Post, d.get("post_id"))
        if p is None:
            return "high", "The post could not be read."
        from . import post_products
        text = post_products.unproved(f"{p.title or ''} {p.body or ''}", d)  # a price the app read from the product's page itself is no risk: it is read again before it is sent
        if p.post_type in ("Offer", "Event"):
            return "high", f"An {p.post_type.lower()} is a promise with dates."
        from .post_plan import claims_place
        if d.get("area") and claims_place(text, {"name": d["area"], "home": d.get("area_home")}):
            return "high", f"It says the business has a place in {d['area']}."
        if auto_publish.SENSITIVE.search(text):
            return "high", "It has a price, offer, link or number."
        if m := CLAIM.search(text):
            return "high", f"It makes a claim (\"{m.group().strip()}\") that must be true."
        if name := next((n for n in self.names if re.search(rf"(?<!\w){re.escape(n)}(?!\w)", text, re.I)), None):
            return "high", f"It names your other project \"{name}\"."
        host = site_guard.host_of(p.cta_url)
        if host and not _shared(host) and not site_guard.belongs_to(host, self.b.website) and host != site_guard.host_of(self.b.booking_url):
            return "high", f"Its button opens {host}, which is not this business's website."
        from . import picture_check
        if picture_check.failed(t, p):
            return "high", "Its picture has something to fix first."
        if self.similar(p):
            return "high", "Nearly the same as another post of the last 30 days."
        if d.get("price"):
            return "low", "A routine post. Its price was typed in by you." if not d["price"].get("page") or d["price"].get("typed") else "A routine post. Its price is the one on your website."
        return "low", "A routine post with no price, offer, link or claim."


def _words(text: str | None) -> set[str]:
    return set(re.findall(r"[^\W\d_]{4,}", (text or "").lower()))


def require(why: str | None) -> None:
    if why:
        raise PreflightError(why)

