"""Project setup: how each kind of website is connected, and the checklist."""
from app.services import project_setup as ps


def test_each_kind_of_website_has_an_honest_connection_plan():
    wp = ps.plan_for("wordpress")
    assert wp["status"] == "ready" and wp["methods"][0][0] == "wordpress"
    for p in ("nextjs", "react", "node", "php", "python", "static", "unknown"):
        plan = ps.plan_for(p)
        assert plan["group"] == "code" and plan["status"] == "ready"
        assert [k for k, _ in plan["methods"]] == ["github", "gitlab", "netlify", "ftp", "sftp"]
    assert ps.plan_for("shopify")["status"] == "partial"
    assert [k for k, _ in ps.plan_for("webflow")["methods"]] == ["webflow"] and ps.plan_for("webflow")["status"] == "partial"
    for p in ("wix", "squarespace"):
        plan = ps.plan_for(p)
        assert plan["status"] == "planned" and plan["methods"] == []  # no connector yet: it says so
    assert ps.plan_for(None)["group"] == "code"


def test_step_status_is_ok_warn_or_todo():
    assert ps._step("a", "A", True, "x")["status"] == "ok"
    assert ps._step("a", "A", False, "x", warn=True)["status"] == "warn"
    assert ps._step("a", "A", False, "x")["status"] == "todo"
