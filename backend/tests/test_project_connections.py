def test_a_new_project_shows_what_is_not_connected(client):
    bid = client.post("/api/v1/businesses", json={"name": "Conn Co", "website": "https://conn.example/"}).json()["id"]
    r = client.get(f"/api/v1/businesses/{bid}/connections").json()
    by = {x["key"]: x for x in r["connections"]}
    assert r["connected"] == 0 and r["total"] == 5
    assert set(by) == {"google", "gbp", "search_console", "analytics", "website"}
    assert all(not x["connected"] and x["detail"] for x in by.values())


def test_a_connected_react_website_counts_as_publishing_connected(client):
    from app.db import SessionLocal
    from app.models import ReactSiteConnection, SiteIntegration
    bid = client.post("/api/v1/businesses", json={"name": "React Pub Co", "website": "https://reactpub.example/"}).json()["id"]
    with SessionLocal() as db:
        db.add(SiteIntegration(business_id=bid, platform="nextjs", method="github", status="not_connected"))  # another destination, not set up
        db.add(ReactSiteConnection(business_id=bid, blog_url="https://reactpub.example/blog", status="connected"))
        db.commit()
    by = {x["key"]: x for x in client.get(f"/api/v1/businesses/{bid}/connections").json()["connections"]}
    assert by["website"]["connected"] and "React.js" in by["website"]["detail"] and "reactpub.example/blog" in by["website"]["detail"]
    with SessionLocal() as db:
        db.query(ReactSiteConnection).filter_by(business_id=bid).update({"status": "failed", "last_error": "401 from the API"})
        db.commit()
    by = {x["key"]: x for x in client.get(f"/api/v1/businesses/{bid}/connections").json()["connections"]}
    assert not by["website"]["connected"] and by["website"]["level"] == "warn" and "401" in by["website"]["detail"]
