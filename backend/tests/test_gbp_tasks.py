"""The GMB tasks page: live to-dos instead of the audit's old ones, real searches, approvals and what was done."""
from datetime import datetime, timezone

from app.db import SessionLocal
from app.models import AgentTask, Post
from app.routers.gbp_tasks import keyword_tasks


def _project(client):
    bid = client.post("/api/v1/businesses", json={"name": "Asha Rentals", "primary_category": "Clothing rental service", "city": "Pune", "services": [{"name": "Lehenga rental"}]}).json()["id"]
    with SessionLocal() as db:  # SQLite gives a deleted project's id out again, with that project's rows
        db.query(AgentTask).filter(AgentTask.business_id == bid).delete()
        db.commit()
    client.post(f"/api/v1/businesses/{bid}/keywords", json=[{"keyword": "lehenga on rent in pune"}, {"keyword": "sherwani on rent in pune"}])
    return bid, f"/api/v1/businesses/{bid}/gbp/tasks"


def test_old_audit_tasks_are_replaced_by_what_the_profile_needs_now(client):
    bid, url = _project(client)
    with SessionLocal() as db:
        p = Post(business_id=bid, title="Lehengas", body="Lehenga on rent in Pune for your wedding", status="draft")
        db.add(p)
        db.flush()
        db.add(AgentTask(business_id=bid, agent="gbp", kind="profile_edit", title="Services listed (0 of 5+)", detail={"code": "services", "draft": {"changes": []}}))
        db.add(AgentTask(business_id=bid, agent="gbp", kind="profile_edit", title="Profile rewrite", detail={"source": "autopilot", "changes": {"description": "Sherwani on rent in Pune"}}))
        db.add(AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title="Post for Friday", detail={"source": "autopilot", "post_id": p.id}))
        db.add(AgentTask(business_id=bid, agent="gbp", kind="gbp_post", title="Went out", status="applied", applied_at=datetime.now(timezone.utc), decided_by="Asha", detail={}, result={"published": True}))
        db.commit()
    d = client.get(url).json()
    assert {i["title"]: i["uses"] for i in d["approve"]} == {"Profile rewrite": ["sherwani on rent in pune"], "Post for Friday": ["lehenga on rent in pune"]}
    assert "0 of 5" not in str(d) and any(c["key"] == "services" and "1 so far" in c["title"] for c in d["profile"])
    steps = {k["keyword"]: k["title"] for k in d["keywords"]}
    assert steps == {"sherwani on rent in pune": "Add it as a service", "lehenga on rent in pune": "Write a post about it"}
    assert [x["title"] for x in d["done"]] == ["Went out"] and d["counts"]["done"] == 1 and d["counts"]["approve"] == 2
    # The step moves on by itself once the service is there
    client.patch(f"/api/v1/businesses/{bid}", json={"services": [{"name": "Lehenga rental"}, {"name": "Sherwani rental"}]})
    assert {k["keyword"]: k["title"] for k in client.get(url).json()["keywords"]}["sherwani on rent in pune"] == "Write a post about it"


def test_own_tasks_are_done_skipped_and_put_back(client):
    bid, url = _project(client)
    plan = f"/api/v1/businesses/{bid}/workplan/items"
    made = client.post(plan, json={"title": "Call the sign maker", "area": "gmb", "how": "New board"}).json()
    client.post(plan, json={"title": "A website job", "area": "technical"})
    assert [(w["title"], w["own"]) for w in client.get(url).json()["work"]] == [("Call the sign maker", True)]
    client.patch(f"{plan}/{made['id']}", json={"status": "done"})
    d = client.get(url).json()
    assert not d["work"] and d["done"][0]["title"] == "Call the sign maker" and d["done"][0]["can_reopen"] is True
    client.patch(f"{plan}/{made['id']}", json={"status": "skipped"})
    d = client.get(url).json()
    assert d["done"][0]["status"] == "skipped" and d["counts"]["done"] == 0
    client.patch(f"{plan}/{made['id']}", json={"status": "todo"})
    assert client.get(url).json()["work"]


def test_tasks_of_another_owner_are_not_shown(client):
    from test_security import login, user
    user("gt1@x.in", "editor")
    user("gt2@x.in", "editor")
    a, _ = login("gt1@x.in")
    o, _ = login("gt2@x.in")
    _, url = _project(a)
    assert a.get(url).status_code == 200 and o.get(url).status_code == 404


def test_the_same_search_in_other_words_is_one_task():
    def row(k, group, words, **kw):
        return {"keyword": k, "group": group, "service_words": words, "services": None, "posts": 0, "description": False, "missing": [], "reviews": 0, "used": 0, "maps": None} | kw
    rows = [row("cloth on rent", "google", ["cloth", "rent"]), row("rental clothes", "tracked", ["rent", "cloth"]), row("an idea", "idea", ["idea"]),
            row("all done", "tracked", ["x"], services="x", posts=1, description=True, reviews=2)]
    assert [t["keyword"] for t in keyword_tasks(rows)] == ["rental clothes"]


def test_every_screen_counts_the_same_things_waiting_for_approval(client):
    bid = client.post("/api/v1/businesses", json={"name": "Count Rentals", "city": "Pune"}).json()["id"]
    with SessionLocal() as db:
        db.query(AgentTask).filter(AgentTask.business_id == bid).delete()
        db.add_all([AgentTask(business_id=bid, agent="gbp", kind="profile_edit", title="Photos (2 of 10+)", detail={"code": "photos"}),
                    AgentTask(business_id=bid, agent="seo", kind="keyword_add", title="Track “lehenga”", detail={"source": "autopilot", "keyword": "lehenga"}),
                    AgentTask(business_id=bid, agent="gbp", kind="profile_edit", title="Profile rewrite", detail={"source": "autopilot", "changes": {"description": "x"}})])
        db.commit()
    q = f"business_id={bid}&decisions=true"
    assert client.get(f"/api/v1/tasks/counts?{q}").json() == {"pending": 2}
    assert sorted(t["title"] for t in client.get(f"/api/v1/tasks?status=pending&{q}").json()) == ["Profile rewrite", "Track “lehenga”"]
    assert client.get(f"/api/v1/businesses/{bid}/autopilot").json()["counts"]["inbox"] == 2
    assert client.get(f"/api/v1/businesses/{bid}/gbp/tasks").json()["counts"]["approve"] == 2
