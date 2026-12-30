"""The Rs 99 complete report: grouped findings and a 3 month plan, and before payment only counts (never a finding's text or fix)."""
from fastapi.testclient import TestClient

from app.main import app
from app.services import report_pack as rp

SEO = {"technical": {"issues": [
    {"title": "Pages return errors", "priority": "High", "fix": "SECRET FIX 1", "area": "crawl", "kind": "error", "pages": 3},
    {"title": "Missing meta descriptions", "priority": "Medium", "fix": "SECRET FIX 2", "area": "content", "kind": "warning", "pages": 5},
    {"title": "No backlinks from local directories", "priority": "Medium", "fix": "SECRET FIX 3", "area": "links", "kind": "notice", "pages": None},
]}, "categories": [{"key": "offpage", "label": "Off-Page", "score": 20}]}
GMB = {"problems": [{"key": "site_https", "label": "Website is not secure", "priority": "High", "fix": "SECRET G1"}, {"key": "reply_rate", "label": "Reviews unanswered", "priority": "Medium", "fix": "SECRET G2"}]}


def test_pack_groups_findings_and_plans_three_months():
    p = rp.build("seo", SEO)
    by = {s["key"]: [i["title"] for i in s["items"]] for s in p["sections"]}
    assert "Pages return errors" in by["technical"] and "Missing meta descriptions" in by["on_page"] and "No backlinks from local directories" in by["off_page"]
    assert any("authority" in t.lower() for t in by["off_page"])
    assert [m["month"] for m in p["plan"]] == [1, 2, 3]
    g = rp.build("gmb", GMB)
    assert g["total"] == 2


def test_teaser_has_counts_only():
    t = rp.teaser(rp.build("seo", SEO))
    flat = str(t)
    assert "SECRET" not in flat and "Pages return errors" not in flat
    assert t["total"] >= 3 and len(t["plan"]) == 3


def test_paying_is_switched_off_until_a_provider_is_connected():
    with TestClient(app) as c:
        r = c.post("/api/v1/free-audit/seo/anything/pay")
    assert r.status_code == 503
