def test_the_portfolio_lists_every_project_with_its_numbers(client):
    a = client.post("/api/v1/businesses", json={"name": "Alpha Co", "website": "https://alpha.example/"}).json()["id"]
    b = client.post("/api/v1/businesses", json={"name": "Beta Co", "website": "https://beta.example/"}).json()["id"]
    from app.db import SessionLocal
    from app.models import Business
    import test_gbp as g
    db = SessionLocal()
    try:  # only a project whose Google profile is connected belongs to this dashboard; Beta stays unconnected
        cid = g.connection()
        ba = db.get(Business, a)
        ba.gbp_account, ba.gbp_location, ba.connection_id = "accounts/111", f"locations/pf{a}", cid
        db.commit()
        d = client.get("/api/v1/gbp/portfolio").json()
        ids = [p["id"] for p in d["projects"]]
        assert a in ids and b not in ids and d["totals"]["projects"] >= 1
        r = next(p for p in d["projects"] if p["id"] == a)
        assert r["google"]["linked"] is True
    finally:
        db.close()
    assert len(r["insights"]["actions"]) == 30 and set(r["posts"]) >= {"published_30d", "scheduled", "drafts"}
    assert d["totals"]["connected"] == sum(1 for p in d["projects"] if p["google"]["linked"])
