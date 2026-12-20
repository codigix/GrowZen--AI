"""The backlink numbers shown outside the Backlink Intelligence page (dashboard, Domain Overview, assistant): what our own bot has found."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import analytics
from .models import BiTrackedTarget


def own_site_links(db: Session, business_id: int) -> dict | None:
    """None when the business tracks no site of its own; otherwise the live-link totals for it (zeros until the bot has found links)."""
    t = db.scalar(select(BiTrackedTarget).where(BiTrackedTarget.business_id == business_id, BiTrackedTarget.is_competitor.is_(False)).order_by(BiTrackedTarget.id))
    if t is None:
        return None
    from ..models import Business  # noqa: PLC0415
    from . import hub  # noqa: PLC0415
    s = analytics.counts(db, t.domain)  # only for how many the bot itself verified
    b = db.get(Business, business_id)
    h = hub.counts(db, b) if b is not None and hub.own_domain(db, business_id) == t.domain else s  # one count for the site everywhere
    return {"domain": t.domain, "backlinks": h["backlinks"], "referring_domains": h["referring_domains"], "crawler_verified": h["crawler_verified"]}
