"""The final review before publishing: what was reviewed is what is published.

The review names a version of the saved article. Publishing with that version is refused when anything a reader would see has changed since."""
import hashlib
import json
import re

from sqlalchemy.orm import Session

from ..models import Article, Business
from . import articles as svc, blog_tables

CHANGED = "The blog changed after your final review. Review it again, then publish."


class ReviewOutdated(Exception):
    def __init__(self) -> None:
        super().__init__(CHANGED)


def version(a: Article, destination: str) -> str:
    """Changes with the titles, text, tables, pictures, address, table design or website. The keyword marks and the schema are left out: publishing itself renews those."""
    body = svc.strip_emphasis(svc._SCHEMA_RE.sub("\n", blog_tables.convert(a.body)))
    seen = [destination, a.title, a.meta_description, svc.publish_slug(a), a.keyword, a.secondary_keywords, re.sub(r"\s+", " ", body).strip(), a.featured_image_path or a.featured_image_url, a.featured_image_alt,
            blog_tables.saved_designs(a).get(destination) if "<table" in body else None]
    return hashlib.sha256(json.dumps(seen, ensure_ascii=False, sort_keys=True, default=str).encode()).hexdigest()[:32]


def check(a: Article, destination: str, reviewed: str | None) -> None:
    """`reviewed` is None for a publish no person confirmed (the autopilot, an older schedule): those work as before."""
    if reviewed and reviewed != version(a, destination):
        raise ReviewOutdated()


def start(db: Session, b: Business, a: Article, destination: str) -> str:
    """A new review: the website's table design is read again and kept with the article. Returns the version under review."""
    saved = blog_tables.saved_designs(a)
    if destination in saved and not blog_tables.design_for(db, b, destination).get("unread"):  # a website that is down for a moment keeps the design it had
        a.stats = {**a.stats, "table_designs": {k: v for k, v in saved.items() if k != destination}}
    new = blog_tables.convert(a.body)
    if new != (a.body or ""):
        a.body = new  # a table an older version saved as "cell | cell" text: published as the table that is reviewed
    blog_tables.remember_design(db, b, a, destination)
    db.commit()
    return version(a, destination)
