# Keyword Position / SERP endpoint — performance investigation

Investigation only. No application code was changed. All temporary measurement scripts used for this report were deleted afterward; nothing was left in the repo.

## A. Route identification

**`GET /api/v1/businesses/{business_id}/keywords/table`** — [backend/app/routers/growth.py:60-67](backend/app/routers/growth.py#L60-L67)

This is the "My Keywords" table: per tracked keyword it shows Google position, Search Console figures, AI-mention tracking, page mapping vs. the page Google actually shows, index status, and GA landing-page stats. It is the page that displays keyword rank / SERP position, and the only one matching "Keyword Position" in the product.

Call chain:
1. `growth.keyword_table()` — [growth.py:60](backend/app/routers/growth.py#L60)
2. → `search_insights.snapshot(db, user, b, "kwtable")` — [search_insights.py:928](backend/app/services/search_insights.py#L928) — returns the **stored** result immediately; if it is missing or older than 30 min (`TTL["kwtable"] = 1800`) it spawns a **background thread** (`durable.spawn`) that recomputes it, and returns at once with `refreshing: true/false`.
3. → `keyword_table.merge(db, b, stored_rows)` — [keyword_table.py:91](backend/app/services/keyword_table.py#L91) — runs synchronously on every request, combining the stored (slow) figures with live DB reads (index status, GA, page mapping, keyword difficulty).
4. The background job (only when stale) calls `keyword_table.heavy(db, b)` — [keyword_table.py:27](backend/app/services/keyword_table.py#L27), which calls:
   - `keyword_status.status(db, b)` → `seo.rank_report(b, db)` (saved rank-check log) + `keyword_ai.usage(db, b)` (where each keyword is used) + an `Article` count query
   - `keyword_mapping.plan(db, b)` (page-to-keyword mapping suggestions)
   - `GeoPrompt` / `GeoResult` queries (AI-mention tracking)
   - `google_rank.organic_positions(db, b, keywords, 28)` — **one** Google Search Console API call covering all tracked keywords at once (not one per keyword) — [google_rank.py:34-59](backend/app/services/google_rank.py#L34-L59)

Separate, unrelated endpoints that also touch "rank": `GET/POST /businesses/{id}/area-ranks*` (Maps rank, one Google Places call per keyword — already async/explicit) and `POST/GET /businesses/{id}/rank-scans` (keyword grid scan, already queued via `BackgroundTasks`, not synchronous). Neither was touched; they are not the table the position data is read from in day-to-day use.

## B. Benchmark results

Measured with the existing `client` fixture (DB-backed `TestClient`, real SQLAlchemy session, SQLite — see "Measurement limitations" below), on a project with 30 tracked keywords (one `/keywords/table` call per row; first call has no stored snapshot).

| Metric | Cold (no snapshot) | Warm 1 | Warm 2 | Warm 3 |
|---|---:|---:|---:|---:|
| Response time | 64.2 ms | 38.9 ms | 34.3 ms | 29.9 ms |
| SQL queries | 10 | 6 | 6 | 6 |
| Response size | 22.5 KB | 25.6 KB | 25.6 KB | 25.6 KB |
| `refreshing` | true | false | false | false |

The synchronous request handler (`merge()`) itself is **not** the bottleneck: it answers in under 65 ms with 6 fixed queries regardless of cache state, because it never runs `heavy()` inline — a background thread does, and the HTTP response doesn't wait on it.

Separately, `keyword_table.heavy()` — the function the background refresh actually runs — was timed directly (bypassing the HTTP layer, same DB):

| Scale | Time | SQL queries |
|---|---:|---:|
| 30 keywords, no articles/catalog/posts | 66.7 ms | 16 |
| 50 keywords, 80 completed articles (~3.7 KB body each), 30 catalog items, 40 posts | 110.4 ms | 16 |

SQL execution time itself is a small fraction of these totals on SQLite (sub-millisecond per query); most of the time is Python-side (regex keyword matching over fetched text, building the merged row dicts).

## C. External API breakdown

| Provider/function | Calls per refresh | Sequential/concurrent | Notes |
|---|---:|---|---|
| Google Search Console (`sc.query`, via `google_rank.organic_positions`) | 1 | — (single call) | Covers **all** tracked keywords in one query (25,000-row limit), not one call per keyword. Confirmed by reading [google_rank.py:34-59](backend/app/services/google_rank.py#L34-L59); not independently re-measured against live Google because the test environment has no Search Console credentials (by design — `conftest.py` strips all such keys) and this task says not to make unneeded paid/external calls. |
| Google Places (Maps rank, `area-ranks/scan`) | 1 per keyword, sequential | sequential | Confirmed by reading [area_ranks.py:112-136](backend/app/routers/area_ranks.py#L112-L136). **This is a different route from the one audited here** — flagged for awareness only; it is a synchronous per-keyword loop, so it would be the right place to look if "SERP" is later taken to mean the Maps/local-pack scan instead of the organic keyword table. |

No other external call sits in the `/keywords/table` chain — `keyword_ai.usage()` and related helpers read only from the local database.

## D. Bottleneck analysis

Ranked by measured impact, scoped to the `/keywords/table` → `heavy()` chain:

1. **Duplicate full-article-body fetches inside `keyword_ai.usage()`.** Confirmed by direct SQL trace: a single `usage()` call issues the `articles` SELECT **twice**, each time loading the full `body` column (no `defer()`), via two independent helpers that don't share data:
   - [growth_content.py:179](backend/app/services/growth_content.py#L179) (`surfaces_text`, builds a keyword-matching corpus from article bodies)
   - [keyword_ai.py:140-143](backend/app/services/keyword_ai.py#L140-L143) (`_question_headings`, re-parses the same bodies with two regexes to find heading-shaped questions)
   A third, separate query in [keyword_table.py:46](backend/app/services/keyword_table.py#L46) re-reads `Article` a third time (this one deferring `body`, just to count). Net effect: 2 full-body reads of every completed article per refresh, where 1 would do. On SQLite with small bodies this cost 110 ms total for 80 articles; on Postgres with a large content library (hundreds of long-form articles) this is proportional network + transfer cost, repeated every time the 30-minute cache goes stale, for every business.

2. **Duplicate `CatalogItem` (ChatGPT catalog) fetch inside `keyword_ai.usage()`.** Confirmed in the same trace: `chatgpt_catalog_items` is queried twice — once in [growth_content.py:177](backend/app/services/growth_content.py#L177) (`surfaces_text`) and again in [keyword_ai.py:156](backend/app/services/keyword_ai.py#L156) (`_chatgpt_texts`). Same root cause as #1: two independently-written helpers each fetch what the other already fetched, with nothing cached or passed between them.

3. **`Keyword` table re-queried 4 times per `heavy()` call.** Confirmed in trace: `keyword_status.status()`, `keyword_ai.usage()`, `keyword_mapping.plan()`, and `keyword_table.heavy()` itself each independently `SELECT`s the business's tracked keywords, instead of one caller fetching the list once and passing it down. Lower relative cost than #1/#2 (small row, no body text) but it's the same "each service refetches what the one before it just fetched" pattern across the whole call chain.

4. **CPU-bound keyword matching, not I/O, dominates once content is non-trivial.** `usage()`'s `has_keyword()` calls run once per tracked keyword per "area" (8 areas) against several prebuilt text corpora. This isn't broken, but it's pure-Python regex work with no caching across refreshes, so it scales linearly with tracked keywords × content volume on every stale-cache refresh, even when nothing in the underlying content changed since the last refresh.

5. **Hypothesis, not confirmed:** in production (Postgres, not SQLite), the duplicated queries in #1/#2 will cost more per round trip than observed here, and the doubled article-body transfer could matter for businesses with a large content library. This needs to be re-measured against a Postgres instance with realistic article volume to put a number on it — flagged as a hypothesis because the only database available in this environment is the test suite's SQLite.

What is **not** a bottleneck, confirmed:
- The synchronous HTTP handler (`merge()`) answers in ~30-65 ms regardless of cache state; it does not block on `heavy()`.
- The Search Console call is already batched (1 call for all keywords), not N+1.
- No N+1 pattern was found in `merge()`'s own 6 fixed queries.

## E. Optimization recommendations (not implemented — investigation only)

For #1 (duplicate article-body fetch):
- **Root cause:** `surfaces_text()` and `_question_headings()` each run their own `select(Article)...` with no defer, instead of sharing one fetch.
- **Proposed fix:** have `keyword_ai.usage()` fetch completed articles (with body) once and pass the list into both `surfaces_text()` and `_question_headings()`.
- **Expected benefit:** halves Article I/O and body transfer per refresh; proportional to article count and average body size.
- **Risk:** low — pure refactor of an internal data-passing path, same data, same output, as long as both callers are updated to accept the shared list.
- **Verify by:** re-run the SQL trace used here (`before_cursor_execute` listener) against `keyword_ai.usage()` and confirm the `articles` SELECT drops from 2 (with body) to 1.

For #2 (duplicate catalog fetch): same pattern, same fix shape — fetch `CatalogItem` once in `usage()` and pass it to both `surfaces_text()` and `_chatgpt_texts()`. Verify the same way.

For #3 (repeated `Keyword` fetch): fetch tracked keywords once in `keyword_table.heavy()` and pass the list through `keyword_status.status()`, `keyword_mapping.plan()`, and `keyword_ai.usage()` instead of each re-querying. Larger change (touches multiple service signatures) — worth doing only if #1/#2 don't already bring the refresh time where it needs to be, since this table is small and cheap compared to the article-body duplication.

For #5: before changing anything, re-run the same measurement against a Postgres copy of production data (or a realistic synthetic dataset) to get real numbers, since SQLite in-process timings understate network-bound query cost.

## F. Baseline (for comparison after any future change)

- `GET /keywords/table`, 30 tracked keywords, warm cache: **~30-39 ms, 6 SQL queries, ~25.6 KB response** (SQLite, this environment).
- `keyword_table.heavy()` direct call, 50 keywords / 80 articles (~3.7 KB body) / 30 catalog items / 40 posts: **110.4 ms, 16 SQL queries**, with `articles` and `chatgpt_catalog_items` each read twice.
- `keyword_table.heavy()` direct call, 30 keywords / no content: **66.7 ms, 16 SQL queries**.

## Measurement limitations (reported honestly)

- All measurements ran against the test suite's **SQLite** database (per-process, no network latency), not the production **Postgres** instance. Query *counts* and the *duplication pattern* are architecture facts verified directly from the code and will hold in production; the *absolute milliseconds* will not transfer — Postgres round trips over a network will cost more per query than SQLite's in-process calls, so the duplicated queries in #1/#2 are proportionally more expensive in production than the numbers above show.
- No real Google Search Console or Search Console-backed call was made; the test environment has no credentials configured (intentionally, per `conftest.py`) and this task explicitly said not to spend unnecessary external API calls. The "1 call for all keywords, not N+1" finding is confirmed by **reading the code**, not by observing a live call.
- I did not run `EXPLAIN ANALYZE` against Postgres, since the only database running locally is SQLite (`EXPLAIN QUERY PLAN` doesn't carry over meaningfully) and no Postgres instance was available in this environment without provisioning one — doing so wasn't justified for queries that are already confirmed cheap in row count (at most tens to low hundreds of rows per table, no joins across large tables).
- Content volume (80 articles, 30 catalog items) was synthetic, not read from a real customer's data; the direction of the finding (3x article reads instead of 1x) is solid, but the real-world magnitude depends on how much content real businesses actually have.
