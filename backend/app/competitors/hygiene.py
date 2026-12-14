"""What is not a competitor: the business's own website, and social, video, directory and link-in-bio pages (a competitor's Instagram is not a site to audit or compare)."""
import re
from typing import Any
from urllib.parse import urlparse

from . import intel

LINK_HOSTS = {"linktr.ee", "linkin.bio", "beacons.ai", "bio.link", "carrd.co", "wa.me", "whatsapp.com", "bit.ly", "g.page", "goo.gl", "maps.app.goo.gl"}


def clean_name(name: str | None) -> str:
    """The business's own name from a Google Maps title that carries its keywords: "Digimarketerz | Best Digital Marketing" and "Matrix Bricks India - Digital Marketing Agency" both become
    the first part, and a broken separator character (a lost dash, shown as a replacement mark) ends the name too. A hyphen inside a word (Coca-Cola) is kept."""
    n = str(name or "").strip()
    parts = [p.strip(" ,.-") for p in re.split(r"\s*[|\u2022\u00b7\ufffd]\s*|\s+[-\u2013\u2014]\s+|\s*\ufffd\s*", n) if p.strip(" ,.-")]
    return (parts[0] if parts and len(parts[0]) >= 2 else n)[:90]


def host_of(url: str | None) -> str:
    return intel.host_of(url if "//" in (url or "") else f"https://{url or ''}")


def _session(b: Any) -> Any:
    from sqlalchemy import inspect
    from sqlalchemy.orm import object_session
    try:
        return object_session(b) if inspect(b, raiseerr=False) is not None else None
    except Exception:  # noqa: BLE001 - a stand-in object (no database row) has no sibling projects
        return None


def skip_reason(business: Any, website: str | None, siblings: list[str] | None = None) -> str | None:
    """Why this website must not be a competitor of `business`, or None when it can be.
    `siblings` (optional): the websites of the owner's other projects, when the caller checks many websites and has read them once (`site_guard.sibling_hosts`);
    by default they are read here, for each call."""
    host = host_of(website)
    if not host or "." not in host:
        return "It is not a website address."
    mine = host_of(getattr(business, "website", None))
    if mine and (host == mine or host.endswith(f".{mine}")):
        return "That is your own website."
    from ..services import site_guard
    from sqlalchemy.orm import object_session
    own_sites = siblings if siblings is not None else site_guard.sibling_hosts(_session(business), business)
    if any(site_guard.belongs_to(host, o) for o in own_sites):
        return "That is another of your own websites, not a competitor."
    if intel.is_directory(host):
        return "That is a social network or directory page, not a competitor's own website."
    if host in LINK_HOSTS or any(host.endswith(f".{h}") for h in LINK_HOSTS):
        return "That is a link page, not a competitor's own website."
    return None


def real_competitor_domains(business: Any, domains: list[str]) -> list[str]:
    """Only the domains that can be competitors: never the business itself or a social, video, directory or link page. A link-graph read for instagram.com or youtube.com
    counts hundreds of thousands of links and runs for minutes, and says nothing about a competitor."""
    return [d for d in domains if not skip_reason(business, d)]


def saved_competitor_domains(db: Any, business: Any, monitored_only: bool = False, limit: int = 8) -> list[str]:
    """The business's competitors, from every place they are saved: the competitor research / Maps list and the Backlink Intelligence targets.
    One list, so a competitor added in one tool is watched, compared and used for the link gap in the others."""
    from urllib.parse import urlsplit

    from sqlalchemy import select

    from ..backlinks.models import BiTrackedTarget
    from ..models import Competitor
    found: list[str] = []
    rows = list(db.scalars(select(Competitor).where(Competitor.business_id == business.id).order_by(Competitor.id)))
    host_of_ = lambda raw: (lambda h: h[4:] if h.startswith("www.") else h)((urlsplit(raw if "//" in raw else f"//{raw}").hostname or "").lower())  # noqa: E731
    not_chosen = {host_of_((c.website or "").strip()) for c in rows if c.selected is False}  # found by the research or Maps but left out: they feed nothing
    for t in db.scalars(select(BiTrackedTarget).where(BiTrackedTarget.business_id == business.id, BiTrackedTarget.is_competitor.is_(True)).order_by(BiTrackedTarget.id)):
        if t.monitoring_enabled or not monitored_only:
            d = (t.domain or "").lower()
            d = d[4:] if d.startswith("www.") else d  # the same site with and without www is one competitor
            if d not in not_chosen:
                found.append(d)
    for c in rows:
        if c.selected is not False:
            found.append(host_of_((c.website or "").strip()))  # host_of_ drops a leading www as well
    return list(dict.fromkeys(d for d in real_competitor_domains(business, [d for d in found if d])))[:limit]


def invalid_targets(db: Any, business: Any) -> list[tuple[str, str]]:
    """Competitor targets already tracked in Backlink Intelligence that are not competitors (a tracked instagram.com makes every link-gap read count hundreds of thousands of links)."""
    from sqlalchemy import select

    from ..backlinks.models import BiTrackedTarget
    out = []
    for t in db.scalars(select(BiTrackedTarget).where(BiTrackedTarget.business_id == business.id, BiTrackedTarget.is_competitor.is_(True))):
        why = skip_reason(business, t.domain)
        if why:
            out.append((t.domain, why))
    return out


def invalid_rows(db: Any, business: Any) -> list[tuple[Any, str]]:
    from sqlalchemy import select

    from ..models import Competitor
    out = []
    for c in db.scalars(select(Competitor).where(Competitor.business_id == business.id)):
        why = skip_reason(business, c.website)
        if why:
            out.append((c, why))
    return out
