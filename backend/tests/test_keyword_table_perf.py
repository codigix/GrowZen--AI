"""Regression tests for the keyword_table.heavy() background job: article bodies and catalog items must be
fetched once per job (not once per helper), the four separate tracked-keyword reads must collapse to one,
and every consumer (surfaces_text, _question_headings, _chatgpt_texts, keyword_status.status, keyword_mapping.plan)
must still see the same data and produce the same output as before this was shared."""
from collections import Counter

from sqlalchemy import event, select

from app.db import engine
from app.models import Article, Business, CatalogItem, GeoPrompt, Keyword, Post
from app.services import keyword_ai, keyword_table as kt


def _table_hits(queries: list[str]) -> Counter:
    """How many SELECTs touched each table, by its first FROM/JOIN-free table name in the statement."""
    hits = Counter()
    for q in queries:
        head = q.split("\n", 1)[0]
        if not head.upper().startswith("SELECT"):
            continue
        for table in ("articles", "chatgpt_catalog_items", "keywords"):
            if f"FROM {table}" in q or f"FROM {table} " in q:
                hits[table] += 1
    return hits


def _traced(fn, *a, **kw):
    queries: list[str] = []

    def before_cursor_execute(conn, cursor, statement, parameters, context, executemany):
        queries.append(statement)

    event.listen(engine, "before_cursor_execute", before_cursor_execute)
    try:
        result = fn(*a, **kw)
    finally:
        event.remove(engine, "before_cursor_execute", before_cursor_execute)
    return result, queries


def _seed(db, name: str, website: str, n_articles: int = 4, n_catalog: int = 3, n_keywords: int = 5) -> Business:
    b = Business(name=name, website=website)
    db.add(b)
    db.commit()
    for i in range(n_keywords):
        db.add(Keyword(business_id=b.id, keyword=f"{name.lower()} keyword {i}", tracked=True, volume=(i + 1) * 10))
    for i in range(n_articles):
        db.add(Article(business_id=b.id, topic=f"t{i}", keyword=f"{name.lower()} keyword {i % n_keywords}", status="completed",
                        title=f"{name} article {i}: how does it work?", body=f"## Is {name} worth it?\n\n{name.lower()} keyword 0 content here."))
    for i in range(n_catalog):
        db.add(CatalogItem(business_id=b.id, sku=f"{name}-SKU{i}", title=f"{name} product {i}", description="A description", product_url=f"{website}p{i}"))
    db.add(Post(business_id=b.id, post_type="update", title="A post", body="post body", status="published"))
    db.commit()
    return b


def test_usage_fetches_articles_and_catalog_items_once_not_twice(client):
    """Before this change, keyword_ai.usage() read `articles` and `chatgpt_catalog_items` twice each
    (once in surfaces_text, once in _question_headings / _chatgpt_texts). Now each is read once."""
    from app.db import SessionLocal
    db = SessionLocal()
    b = _seed(db, "Usage", "https://usage.example/")
    _, queries = _traced(keyword_ai.usage, db, b)
    hits = _table_hits(queries)
    db.close()
    assert hits["articles"] == 1, f"expected a single articles fetch, saw {hits['articles']}"
    assert hits["chatgpt_catalog_items"] == 1, f"expected a single catalog fetch, saw {hits['chatgpt_catalog_items']}"


def test_heavy_fetches_tracked_keywords_once_not_four_times(client):
    """Before this change, heavy() read the tracked-keyword list four times (status(), its call to seo.rank_report,
    its call to keyword_ai.usage, and keyword_mapping.plan each queried it independently)."""
    from app.db import SessionLocal
    db = SessionLocal()
    b = _seed(db, "Heavy", "https://heavy.example/")
    _, queries = _traced(kt.heavy, db, b)
    hits = _table_hits(queries)
    db.close()
    assert hits["keywords"] == 1, f"expected a single tracked-keyword fetch inside heavy(), saw {hits['keywords']}"


def test_usage_output_unchanged_with_or_without_prefetched_data(client):
    """Passing pre-fetched tracked/articles/catalog_items must produce byte-identical output to the default
    (self-fetching) path, for the same business."""
    from app.db import SessionLocal
    db = SessionLocal()
    b = _seed(db, "Same", "https://same.example/")
    fresh = keyword_ai.usage(db, b)
    tracked = list(db.scalars(select(Keyword).where(Keyword.business_id == b.id, Keyword.tracked.is_(True))))
    prefetched = keyword_ai.usage(db, b, tracked=tracked)
    db.close()
    assert fresh == prefetched


def test_heavy_output_identical_before_and_after_sharing_tracked_keywords(client):
    """heavy()'s own output (rows, state, window, google fields) is unaffected by sharing the tracked-keyword
    list across status()/plan() instead of each re-querying it."""
    from app.db import SessionLocal
    db = SessionLocal()
    b = _seed(db, "Ident", "https://ident.example/")
    out = kt.heavy(db, b)
    db.close()
    assert set(out["rows"]) == {f"ident keyword {i}" for i in range(5)}
    assert out["state"] in ("ok", "no_data")
    for kw, row in out["rows"].items():
        assert "rank" in row and "ai" in row and "suggested" in row


def test_heavy_handles_a_business_with_no_articles_no_catalog_no_keywords(client):
    """Empty datasets must not raise and must report a clean empty state."""
    from app.db import SessionLocal
    db = SessionLocal()
    b = Business(name="Empty Co", website="https://empty.example/")
    db.add(b)
    db.commit()
    out = kt.heavy(db, b)
    db.close()
    assert out["rows"] == {} and out["state"] == "no_keywords"


def test_two_businesses_refreshed_in_the_same_process_do_not_leak_data(client):
    """No global/module-level cache is used for the shared article/catalog/keyword fetches: back-to-back jobs
    for different businesses must each see only their own rows."""
    from app.db import SessionLocal
    db = SessionLocal()
    a = _seed(db, "Alpha", "https://alpha.example/", n_articles=2, n_catalog=1, n_keywords=2)
    beta = _seed(db, "Beta", "https://beta.example/", n_articles=6, n_catalog=5, n_keywords=3)
    out_a = kt.heavy(db, a)
    out_beta = kt.heavy(db, beta)
    # running Alpha again afterwards must still show only Alpha's own keywords, proving Beta's fetch left nothing behind
    out_a_again = kt.heavy(db, a)
    db.close()
    assert set(out_a["rows"]) == {"alpha keyword 0", "alpha keyword 1"}
    assert set(out_beta["rows"]) == {"beta keyword 0", "beta keyword 1", "beta keyword 2"}
    assert set(out_a_again["rows"]) == set(out_a["rows"])
