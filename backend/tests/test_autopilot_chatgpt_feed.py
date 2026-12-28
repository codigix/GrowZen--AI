"""The autopilot's ChatGPT feed step lists only services that have a price and a link, never changes an item already there, and in ask mode writes nothing."""
from app.db import SessionLocal
from app.models import Business, CatalogItem
from app.services import seo_autopilot as sa


def _project(client, mode):
    bid = client.post("/api/v1/businesses", json={"name": "Feed Co", "website": "https://feed.example/"}).json()["id"]
    with SessionLocal() as db:
        b = db.get(Business, bid)
        b.country = "IN"
        b.services = [{"name": "Teeth Whitening", "price": "Rs 4,500", "description": "One visit."}, {"name": "Free Checkup"}]
        b.seo_autopilot = {"enabled": True, "policy": {"chatgpt_feed": mode}}
        db.commit()
    return bid


def test_auto_lists_priced_services_and_names_the_rest(client):
    bid = _project(client, "auto")
    with SessionLocal() as db:
        r = sa._step_chatgpt_feed(db, db.get(Business, bid))
        assert r["done"] == 1 and "Free Checkup" not in [i.title for i in db.query(CatalogItem).filter_by(business_id=bid)] and "free-checkup" in r["note"]
        assert db.query(CatalogItem).filter_by(business_id=bid).one().price is not None
        again = sa._step_chatgpt_feed(db, db.get(Business, bid))
        assert "skipped" in again


def test_ask_mode_writes_nothing(client):
    bid = _project(client, "ask")
    with SessionLocal() as db:
        r = sa._step_chatgpt_feed(db, db.get(Business, bid))
        assert r["done"] == 0 and "waits" in r["note"]
        assert db.query(CatalogItem).filter_by(business_id=bid).count() == 0


def test_every_action_has_a_cadence_so_the_overview_can_plan_the_week():
    assert set(sa.ORDER) <= set(sa.CADENCE)
