"""POST /competitor-analysis: empty domains skip expensive work, the own-domain
metrics query is not duplicated, and the response schema is preserved."""
import pytest
from sqlalchemy import event

from app.db import SessionLocal, engine
from app.models import Competitor


@pytest.fixture()
def db():
    s = SessionLocal()
    yield s
    s.close()


def _project(client):
    r = client.post("/api/v1/businesses", json={
        "name": "Bench Corp", "primary_category": "Plumber",
        "city": "Pune", "country": "IN", "website": "https://benchcorp.example",
    })
    assert r.status_code == 201, r.text
    return r.json()["id"]


def _count_queries(fn):
    stmts = []
    def listener(conn, cursor, statement, parameters, context, executemany):
        stmts.append(statement)
    event.listen(engine, "before_cursor_execute", listener)
    try:
        return fn(), stmts
    finally:
        event.remove(engine, "before_cursor_execute", listener)


def test_empty_domains_returns_immediately_no_queries(client):
    """An empty domain list must not touch the database at all."""
    bid = _project(client)
    (resp, stmts) = _count_queries(
        lambda: client.post(f"/api/v1/businesses/{bid}/keyword-workspace/competitor-analysis",
                            json={"domains": []})
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["metrics"] == {}
    assert body["own"] is None
    analysis_stmts = [s for s in stmts if "competitor_keyword" in s.lower()
                      or "bi_domain_metric" in s.lower()
                      or "competitor_analysis_run" in s.lower()]
    assert len(analysis_stmts) == 0, f"Expected no analysis queries for empty domains, got {len(analysis_stmts)}"


def test_valid_domains_returns_metrics_and_own(client, db):
    """A request with real domains returns a metrics dict keyed by domain and an own dict."""
    bid = _project(client)
    db.add(Competitor(business_id=bid, website="https://rival.example", name="Rival",
                       source="manual", selected=True, domain="rival.example"))
    db.commit()
    resp = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/competitor-analysis",
                       json={"domains": ["rival.example"]})
    assert resp.status_code == 200
    body = resp.json()
    assert "rival.example" in body["metrics"]
    m = body["metrics"]["rival.example"]
    for key in ("da", "keywords", "traffic", "status"):
        assert key in m, f"Missing key {key} in metrics"


def test_duplicate_domains_normalized(client, db):
    """www. prefix is stripped and duplicates are collapsed."""
    bid = _project(client)
    db.add(Competitor(business_id=bid, website="https://rival.example", name="Rival",
                       source="manual", selected=True, domain="rival.example"))
    db.commit()
    resp = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/competitor-analysis",
                       json={"domains": ["rival.example", "www.rival.example", "RIVAL.EXAMPLE"]})
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["metrics"]) == 1
    assert "rival.example" in body["metrics"]


def test_own_domain_not_leaked_into_metrics(client, db):
    """The business's own domain must not appear in metrics unless it was in the request."""
    bid = _project(client)
    db.add(Competitor(business_id=bid, website="https://rival.example", name="Rival",
                       source="manual", selected=True, domain="rival.example"))
    db.commit()
    resp = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/competitor-analysis",
                       json={"domains": ["rival.example"]})
    body = resp.json()
    assert "benchcorp.example" not in body["metrics"]


def test_own_metrics_reuses_batch_query(client, db):
    """When own domain is not in the requested list, own() should reuse the batch query
    rather than issuing a separate metrics() call (fewer total queries)."""
    bid = _project(client)
    domains = [f"comp{i}.example" for i in range(5)]
    for d in domains:
        db.add(Competitor(business_id=bid, website=f"https://{d}", name=d,
                           source="manual", selected=True, domain=d))
    db.commit()

    (resp, stmts) = _count_queries(
        lambda: client.post(f"/api/v1/businesses/{bid}/keyword-workspace/competitor-analysis",
                            json={"domains": domains})
    )
    assert resp.status_code == 200
    # Count how many times bi_domain_metrics is queried — should be once (batch), not twice
    bi_queries = [s for s in stmts if "bi_domain_metrics" in s.lower()]
    assert len(bi_queries) <= 1, f"Expected at most 1 bi_domain_metrics query, got {len(bi_queries)}"


def test_response_schema_unchanged(client, db):
    """The response must have exactly 'metrics' and 'own' keys."""
    bid = _project(client)
    for payload in [{"domains": []}, {"domains": ["example.com"]}]:
        resp = client.post(f"/api/v1/businesses/{bid}/keyword-workspace/competitor-analysis",
                            json=payload)
        assert resp.status_code == 200
        assert set(resp.json().keys()) == {"metrics", "own"}


def test_different_businesses_isolated(client, db):
    """Metrics for one business must not leak into another."""
    bid1 = _project(client)
    db.add(Competitor(business_id=bid1, website="https://shared.example", name="Shared",
                       source="manual", selected=True, domain="shared.example",
                       analysis_status="analyzed", da=55, kw_count=100))
    db.commit()
    r2 = client.post("/api/v1/businesses", json={
        "name": "Other Corp", "primary_category": "Electrician",
        "city": "Mumbai", "country": "IN",
    })
    bid2 = r2.json()["id"]
    resp = client.post(f"/api/v1/businesses/{bid2}/keyword-workspace/competitor-analysis",
                       json={"domains": ["shared.example"]})
    body = resp.json()
    m = body["metrics"].get("shared.example", {})
    assert m.get("keywords") is None or m.get("keywords") == 0
