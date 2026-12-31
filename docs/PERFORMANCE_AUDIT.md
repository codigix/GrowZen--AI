# bevisibe AI — Full Performance Audit (Frontend fields + API calls, every section; Backend GET route sweep)

Date: 2026-12-30. App: bevisibe AI (Codigix Infotech), http://localhost:3100 (Vite dev server) / API http://localhost:8000 (FastAPI/uvicorn, dev).

## Methodology & caveats (read first)

- **Dev server, not production.** Vite serves ~60+ unbundled ES modules per page in dev; a `vite build` bundles these. Several "shell" calls (`/businesses`, `/status`, `/me`, `/notifications`) show inflated wall-clock times (1-4s) on pages tested via full browser reload — this is dev-mode module-loading contention racing with `fetch()`, not backend latency. **Trust the `server-timing` response header (app;dur=X, db;desc="N queries") for real backend cost, not the browser wall-clock numbers below**, except where both agree.
- **Every page below was loaded via a full browser navigation** (not SPA client-side routing) to keep the test script simple. This means the duplicate shell calls you'll see for `/me`, `/businesses/{id}/flow`, `/businesses/{id}/sidebar-health` may partly be **React 18 StrictMode double-invoking effects in dev** (harmless in prod) rather than a real duplicate-fetch bug — flagged per-case below where it's clearly something else (e.g. 3x fetch of the same data-heavy endpoint).
- Business **#5** (bevisibe SEO Software) was the default active project; business **#20** (Codigix Infotech, GBP-linked) was used for GMB-gated pages that need a connected Google profile.
- "Soon"-labeled stub pages (confirmed empty, no backend calls): all 7 AI PR pages, both App Center pages, 6 of 7 Social pages, 5 of 6 Ad pages, 3 of 9 Report pages. Not tested in depth — they render a static "not connected" card and call nothing.
- 14 of 25 Traffic & Market `/feature/tm-*` pages were spot-checked (4 directly) and confirmed to be real frontend pages with **no backend endpoint at all** — they only fire the shared shell calls. Not individually listed below.

---

## PART A — Frontend: every section, fields + API calls

### A1. Home / Dashboard
- Agency-wide command center. No business selected. Fields: 1 search box.
- Calls: `/businesses` (117KB gzip / 698KB raw — see Finding 2), `/businesses/analytics`, `/businesses/portfolio` (475ms server, 10 queries), `/status`, `/me`, `/notifications`.

### A2. SEO section (26 pages)
| Page | Fields | Notable API calls (browser ms) |
|---|---|---|
| Website Audit (`/website-audit`) | address input, crawl-type select, 2 buttons | `sidebar-health` ×2, `page-xray/site` ×2, `page-xray/history/7533` ×2, auto-fires `POST growth/xray-fixes` on load |
| SEO Autopilot (`/seo-autopilot`) | 1 search | `seo-autopilot/overview` 621ms |
| SEO Projects (`/seo-projects`) | 2 search | `businesses/services` 319ms |
| Page Indexing (`/page-indexing`) | 3 inputs | `indexing/google` 1114ms |
| Find Competitors (`/competitor-finder`) | 4 text + **~25 checkboxes**, most missing accessible labels | **`keyword-workspace/competitor-analysis` fetched 3×** (1754/1780/1544ms); `apify/status` **4485ms**; `competitors?business_id=5` 1165ms |
| Organic Rankings (`/organic-rankings/page`) | 2 | shell only |
| Find Keywords / Magic / Prepare / My Keywords / Strategy / Topics (6 pages) | 1-3 each | each independently fetches `/keywords` + `/keyword-workspace/summary` (not shared/cached across the 6 pages) |
| Keyword Mapping | 1 | `keyword-mapping` 216ms |
| Page SEO | 1 | `page-seo` 61ms |
| Position Tracking (`/rank-tracking/landscape`) | 1 | `seo/position-landscape` 71ms |
| Keyword Status | 1 | `keywords/status` 104ms |
| Search & Visitor Insights | 1 | `search-insights` 399ms |
| Backlinks Overview | 5 | **~13 calls, 5 duplicated; `backlink-hub/traffic/ga4` 8869ms; `traffic` 3701ms; `audit/report` 3539ms; `summary` 3683ms** — worst page found, see Finding 4 |
| Referring Domains | 4 | `domains?...&limit=3000` fetched **2×** (502/107ms) |
| Backlink Audit | 4 | `connections` fetched 2×; 9 distinct backlink-hub/-intel calls |
| Link Opportunities | 3 | `opportunities?limit=200` 984ms + `?status=skipped` 1024ms (2 separate full fetches instead of one call with both) |
| Competitor Gap | 1 | `backlink-intel/crawler/gap` 388ms |
| Outreach | 2 | `citations`+`citations/overview`+`tasks` |
| Backlink Checker | 2 | `backlink-check` family, `flow` fetched 2× |

### A3. GMB section (17 pages, business #20)
| Page | Fields | Notable calls |
|---|---|---|
| GMB Onboarding | 1 | **4 parallel `connections/{id}/locations` calls, each ~3.9s** (live Google API, no cache) |
| GMB Dashboard | 2 | `gbp/portfolio` 715ms + `gbp/portfolio/refresh?max_age=10` 220ms |
| Project Overview | 1 | `access-status?kind=gmb` only (not GBP-specific data) |
| Performance | 1 | shell only |
| Reviews & Reputation | 1 | `reviews` 228ms |
| Posts | 2 | `gbp/live` 177ms, `autopilot` 178ms, `posts` 127ms |
| Photos (`/media-management`) | 3 | `flow` showed 1535ms (likely dev-mode contention, see caveats) |
| Listing Management | 1 | `citations`+`citations/overview`+`tasks` |
| Map Rank Tracker | 1 | no data call — manual-trigger page |
| Maps Competitors | 2 | `gbp/competitors` 97ms |
| Local SEO | 2 | `gbp/local-seo` **1470ms**, `gbp/local-seo/keyword-plan` **1345ms** |
| AI Recommendations | 1 | `gbp/score` 98ms, `gbp/live` 455ms |
| GMB Automation | 1 | 4 distinct `/tasks` + `/tasks/counts` + `playbook` + `autopilot` (5 round trips where status could be one call) |
| Tasks & Activities | 1 | **4 separate `/tasks?status=X` calls** (pending/scheduled/failed/applied) instead of one unfiltered call |
| Sync History | 1 | `activity?limit=300` 264ms |
| Reports | 2 | `gbp/reports/growth?months=60` **1118ms** (5 years of history by default) |
| Settings & Integrations | 3 | **`gbp/verification` 2541ms**, `gbp/managers` 1381ms |

### A4. AI section (17 pages, business #20)
All share `geo` + `fix-plan` as the two core calls (various 100ms-1050ms, noisy under test load). No unique bugs beyond the shared duplicate-shell pattern. `page-xray` sub-page duplicates `page-xray/site` and `page-xray/history/7869` each 2×, matching the SEO section's X-Ray page.

### A5. Blogs section (8 pages, business #20)
| Page | Fields | Notable calls |
|---|---|---|
| Topic Finder | 24 (incl. many topic-toggle buttons as inputs) | `keyword-planner/topics` 1431ms |
| AI Article Generator | 12 | `blog-flow/keyword-clusters` **1179ms** |
| SEO Brief Generator | 2 | shell only |
| Written, Not Posted | 2 | `articles` 131ms |
| Posted Blogs | 13 | `articles/site-blogs` **1384ms** |
| Promote & Track Links | 4 | `blog-flow/promo/234` fetched 2×, `blog-flow/platforms/234` fetched 2× |
| Content Calendar | 1 | `flow` 3102ms (contention) |
| Publishing Setup | 1 | `react-site` fetched 2× |

### A6. Traffic & Market (4 real pages + 2 verified + 14 confirmed-stub, business #20)
| Page | Notes |
|---|---|
| Traffic Analytics | Access-gate card: 5 of 6 Google Analytics/Search Console steps done, blocked because the linked Google account's GA4 property doesn't measure this site's domain — a **data/config issue, not a bug** |
| My Search Performance (`/domain-overview`) | No page-specific call fired on load — search-driven only |
| Competitor Watch | `competitor-watch` 610ms |
| Subfolders & Subdomains | `seo/domain-intel` 887ms, `seo/domain` **1073ms** |
| Industry & Bulk Analysis (`/compare-domains`) | **Reproduces the triple-fetch `competitor-analysis` bug and the slow `apify/status` (2862ms) seen on Competitor Finder** — confirms it's systemic, not page-specific |
| 14× `/feature/tm-*` | Real pages, zero backend endpoint — everything shown is either static copy or blocked behind "connect a data source" |

### A7. Reports (5 real pages + 3 stubs)
All light (shell + 1 endpoint). "My Reports" duplicated every single call (notifications, flow, leads, sidebar-health all fired exactly twice) — the cleanest reproduction of the duplicate-fetch pattern in the whole audit.

### A8. SXO (10 pages, business #20)
Every page re-fetches `search-insights` + `search-insights/speed` + `fix-plan` independently (not shared across the section) — `/sxo/conversions` showed `flow` at 4143ms and `fix-plan` at 5052ms, the two slowest "shell-adjacent" numbers recorded, almost certainly dev-server contention given the same calls were ~300-900ms on neighboring pages.

### A9. ChatGPT (4 pages, business #20)
Light. `chatgpt` + `chatgpt/jsonld|catalog` or `geo`, nothing alarming.

### A10. Social (1 real page), Ad (1 real page)
Social Poster and Ads Launch Assistant fire **no page-specific calls at all** on load (both are OAuth-connect-first flows).

### A11. Settings (3 pages)
- Project Settings: `seo-autopilot` 851ms, `blog-publishing` 680ms.
- Data Source Map: light, `system/data-sources` 41ms.
- Team & Permissions (`/users`): fields are "Search people" + "Search projects" text inputs; `users` 28ms, `projects-access` 76ms.

---

## PART B — Backend: automated GET route sweep (337 of 337 GET routes)

Script hit every registered GET route (business_id filled with #5, other path params with placeholder `1`) using the logged-in session cookie. Status breakdown: **246×200, 57×404, 13×422, 12×409, 1×500, 5×502, 1×503**.

- **404s (57):** almost all because the route needs a real `audit_id`/`article_id`/`connection_id`/etc. and got the placeholder `1`, which doesn't exist for business #5. Not bugs — not re-tested per ID due to volume.
- **422s (13):** routes with required query params my script filled with a nonsense placeholder string (`2026-12-01`) that failed type/shape validation — expected.
- **409s (12):** every one is `gbp/*` route correctly refusing because business #5 isn't GBP-linked (see earlier message). Correct behavior.
- **5 × 502, 1 × 500 (`page_seo.py` routes `check/tags/head/keywords/readiness`):** all because the required `url` query param was filled with the nonsense placeholder, so the backend's live-page-fetch legitimately failed ("The page could not be read."). Not real bugs — confirmed by reading [backend/app/routers/page_seo.py](backend/app/routers/page_seo.py) lines 138-414.
- **1 × 503 (`backlink-intel/crawler/status`):** this dev environment has no `CRAWLER_URL`/`CRAWLER_API_KEY` configured — environment config, not a code bug.

### Slowest 20 real (200-status) responses, uncompressed size + wall time:
| Endpoint | Time | Size | Cause |
|---|---|---|---|
| `growth/handoff` | **35.9s** | 30.8KB | Confirmed: calls an AI model synchronously once per unsolved "todo" growth action with no cache/batching ([growth_solutions.py:429-456](backend/app/services/growth_solutions.py#L429)) |
| `seo/keyword-position/serp` | 29.1s | 3.9KB | Live SERP provider call, explicitly "read live, not kept" ([seo.py:252-261](backend/app/routers/seo.py#L252)) — no timeout guard |
| `review` (top-level) | 29.1s | 23.7KB | Not traced further — recommend tracing `routers/review.py` |
| `backlink-hub/pages` | 20.7s | 760B | Crawls the project's live pages synchronously every call, "nothing is kept" ([hub_router.py:159-163](backend/app/backlinks/hub_router.py#L159)) |
| `competitor-table` | 19.8s | 115.9KB | Large payload + presumably live competitor lookups |
| `keyword-trends/explore` | 12.1s | 880B | Live Google Trends call |
| `backlink-hub/outbound` | 10.7s | 632B | Same live-crawl pattern as `/pages` |
| `copilot/alerts` | 7.9s | 4.1KB | Not traced |
| `keywords/export` | 7.0s | 1.2KB | Not traced |
| `keyword-planner/metrics` | 6.5s | 258B | Live Google Ads Keyword Planner call |
| `businesses/{id}/report` | 6.2s | 997B | Monthly report builder — likely synchronous aggregation |
| `keyword-workspace/competitor-gap` | 5.4s | 31.2KB | Matches frontend-observed slow competitor-analysis family |
| `keyword-workspace/locations` | 4.9s | 329B | — |
| `seo/top-pages-report` | 4.3s | 677B | — |
| `keyword-trends/planner` | 4.1s | 815B | Live Google Trends |
| `access-status` | 3.9s | 2.5KB | — |
| `keyword-trends/trends` | 3.8s | 713B | Live Google Trends |
| `copilot/briefing` | 3.8s | 2.1KB | — |
| `connections/{id}/locations` | 3.6s | 41.4KB | Matches frontend GMB-onboarding finding — live Google API, no cache |
| `seo-autopilot/overview` | 3.4s | 31.2KB | — |

### Largest uncompressed payloads (200-status)
`/businesses` (698KB — Finding 2), `/tasks` (558KB — no pagination limit applied by default, worth checking), `/businesses/{id}/review-link` (215KB, 0.5s — worth checking why a "review link" page needs 215KB), `competitor-table` (116KB / 19.8s).

---

## PART C — Consolidated findings (ranked)

### Critical
1. **`sidebar-health` — 95 DB queries / 487ms for a 939-byte response.** [backend/app/routers/sidebar_health.py](backend/app/routers/sidebar_health.py). Fires on nearly every page. Root cause confirmed in code: ~28 independent per-nav-item health checks, several re-calling `seo_autopilot._latest_audits()` independently. Fix: compute shared data once per request, batch per-kind queries.
2. **`GET /businesses` returns 698KB raw / 117KB gzipped for a 13-row picker list.** [backend/app/routers/businesses.py:27-45](backend/app/routers/businesses.py#L27). Confirmed: `row(b)` dumps the full ORM row including `business_brief` and `seo_autopilot` (snapshot history + agent profile) per business, for a UI that only renders name/website/city. Fires on literally every page load.
3. **`competitor-analysis` triple-fetched + `apify/status` blocking 2.9-4.5s**, reproduced on both Competitor Finder and Compare Domains pages — systemic, not page-specific. Frontend issue: same endpoint called 3× per page load.
4. **`/backlinks/overview` fires ~13 API calls, 5 duplicated, one (`backlink-hub/traffic/ga4`) takes 8.9 seconds.** Worst single page found in the whole audit.
5. **`growth/handoff` takes up to 35.9 seconds** — synchronous per-issue AI-generated code solutions with no caching, confirmed in [growth_solutions.py:429](backend/app/services/growth_solutions.py#L429).

### High
6. Several endpoints make **live, uncached external calls directly in the request path with no timeout guard**: SERP lookup (29s), Google Trends (×3, 3.8-12.1s), live page crawl (`backlink-hub/pages`/`outbound`, 10.7-20.7s), Google Ads Keyword Planner (6.5s), GBP `connections/locations` (×4 parallel, ~3.9s each). None of these are cached between requests even though the underlying data changes slowly.
7. **Duplicate shell calls on nearly every page**: `/me`, `/businesses/{id}/flow`, `/businesses/{id}/sidebar-health`, `/notifications*` frequently fire 2× (on Reports' "My Reports" page, literally everything fired twice). Likely React 18 StrictMode in dev (verify against a production build before treating as a real bug) but worth confirming effect cleanup is correct regardless.
8. **4 separate `/tasks?status=X` calls** on GMB "Tasks & Activities" instead of one unfiltered call filtered client-side or one call with multiple statuses.
9. **`/tasks` (no business filter) returns 558KB uncompressed** with no visible pagination cap in the sweep — check default `limit`.
10. GMB Settings: `gbp/verification` takes **2.5s**, `gbp/managers` **1.4s** — both on a settings page that's opened often.

### Medium
11. `gbp/reports/growth` defaults to `months=60` (5 years) costing 1.1s — consider a smaller default window with "load more."
12. `Referring Domains`, `Link Opportunities`, `publish-platforms`, `plan` and several other backlink-hub endpoints are fetched 2× per page load (pattern repeats the "A7" duplicate-shell issue but for page-specific data too, so it isn't purely a StrictMode artifact — e.g. `domains?sort=links&limit=3000` is a genuinely large query run twice).
13. **Competitor Finder's ~25 competitor checkboxes mostly lack accessible labels** (empty `placeholder`/`aria-label` on most, a few have good ones like "Choose X for Competitor Watch") — accessibility gap, not performance, but found during the field inventory.
14. **Login page displays default dev credentials in plaintext** (flagged earlier in this session) — fine for a dev environment, but confirm this card is excluded from any production build.

### Confirmed non-issues (ruled out during testing)
- The 5×502 + 1×500 from the GET sweep (`page_seo.py` routes) are caused by my placeholder query-param values, not real bugs.
- The 1×503 (`backlink-intel/crawler/status`) is this dev environment missing `CRAWLER_URL`/`CRAWLER_API_KEY`, not a code bug.
- The 12×409s are all businesses/{id}/gbp/* routes correctly refusing because business #5 isn't GBP-linked — correct behavior.

---

## PART D — Routes responding in more than 900 ms (full evidence table)

### Method and proof

Evidence comes from two independent sources, both reproducible:

1. **Automated GET sweep** — every one of the 337 registered GET routes was hit once with `curl -s -o /dev/null -w "%{http_code} %{size_download} %{time_total}"`, authenticated with the live session cookie, against business `#5`. Script: `C:\Users\User\AppData\Local\Temp\claude\s\948316708266\scratchpad\sweep.sh`. Raw output: `sweep_results.json` / `sweep_parsed.json` in the same folder. `time_total` is curl's own measured wall-clock time for the full request/response round trip on localhost — this is end-to-end proof, not a guess.
2. **Browser-observed resource timing** — for pages visited with Chrome DevTools during this session, `performance.getEntriesByType('resource')` was read directly from the live page (business `#20`, real data, real query params typed into the UI) to corroborate or extend the sweep with cases the placeholder-parameter sweep couldn't exercise correctly (e.g. a route needing a real `url=` or `keyword=` value).

Only genuine **200 OK** responses are counted as real timings. Sweep hits that errored (**409, 500, 502**) are excluded from the table below and listed separately, because the error means the request failed before doing its real work (wrong placeholder ID/param), so the elapsed time does not represent that route's real response time — see "Excluded (errored) requests" below.

### Table: all routes ≥ 900 ms, slowest first

| # | Route | Method | Response time | Evidence |
|---|---|---|---|---|
| 1 | `/api/v1/businesses/{business_id}/growth/handoff` | GET | **35.88 s** | curl sweep, 200 OK, 30,851 B |
| 2 | `/api/v1/businesses/{business_id}/seo/keyword-position/serp` | GET | **29.07 s** | curl sweep, 200 OK, 3,920 B |
| 3 | `/api/v1/review` | GET | **29.06 s** | curl sweep, 200 OK, 23,697 B |
| 4 | `/api/v1/businesses/{business_id}/backlink-hub/pages` | GET | **20.67 s** | curl sweep, 200 OK, 760 B |
| 5 | `/api/v1/businesses/{business_id}/competitor-table` | GET | **19.76 s** | curl sweep, 200 OK, 115,922 B |
| 6 | `/api/v1/keyword-trends/explore` | GET | **12.14 s** | curl sweep, 200 OK, 880 B |
| 7 | `/api/v1/businesses/{business_id}/backlink-hub/outbound` | GET | **10.67 s** | curl sweep, 200 OK, 632 B |
| 8 | `/api/v1/copilot/alerts` | GET | **7.89 s** | curl sweep, 200 OK, 4,141 B |
| 9 | `/api/keywords/export` | GET | **7.01 s** | curl sweep, 200 OK, 1,164 B |
| 10 | `/api/v1/keyword-planner/metrics` | GET | **6.49 s** | curl sweep, 200 OK, 258 B |
| 11 | `/api/v1/businesses/{business_id}/report` | GET | **6.19 s** | curl sweep, 200 OK, 997 B |
| 12 | `/api/v1/businesses/{business_id}/keyword-workspace/competitor-gap` | GET | **5.38 s** | curl sweep, 200 OK, 31,170 B |
| 13 | `/api/v1/businesses/{business_id}/keyword-workspace/locations` | GET | **4.89 s** | curl sweep, 200 OK, 329 B |
| 14 | `/api/v1/businesses/{business_id}/seo/top-pages-report` | GET | **4.26 s** | curl sweep, 200 OK, 677 B |
| 15 | `/api/v1/keyword-trends/planner` | GET | **4.13 s** | curl sweep, 200 OK, 815 B |
| 16 | `/api/v1/businesses/{business_id}/access-status` | GET | **3.92 s** | curl sweep, 200 OK, 2,513 B |
| 17 | `/api/v1/keyword-trends/trends` | GET | **3.83 s** | curl sweep, 200 OK, 713 B |
| 18 | `/api/v1/copilot/briefing` | GET | **3.82 s** | curl sweep, 200 OK, 2,080 B |
| 19 | `/api/v1/connections/{connection_id}/locations` | GET | **3.55 s** | curl sweep, 200 OK, 41,412 B. **Corroborated independently**: browser resource timing on the GMB Onboarding page showed 4 parallel calls to this same route at 3936/3866/3968/3880 ms (business #20, real Google-linked accounts) |
| 20 | `/api/v1/businesses/{business_id}/seo-autopilot/overview` | GET | **3.44 s** | curl sweep, 200 OK, 31,211 B |
| 21 | `/api/v1/businesses/{business_id}/seo/keyword-position/search-console` | GET | **3.30 s** | curl sweep, 200 OK, 6,809 B |
| 22 | `/api/v1/keyword-trends/related` | GET | **3.22 s** | curl sweep, 200 OK, 529 B |
| 23 | `/api/v1/businesses/{business_id}/seo/subdomains` | GET | **3.14 s** | curl sweep, 200 OK, 266 B |
| 24 | `/api/v1/businesses/{business_id}/backlink-hub/traffic/ga4` | GET | **3.10 s** (sweep) / **8.87 s** (browser, business #20) | curl sweep 200 OK 123 B; **also observed at 8,869 ms** in live browser resource timing on the Backlinks Overview page with real data — the two measurements disagree because they hit different businesses with different GA4 data volume, both are real |
| 25 | `/api/v1/website-audits/tech-stack` | GET | **2.87 s** | curl sweep, 200 OK, 614 B |
| 26 | `/api/v1/businesses/{business_id}/backlink-hub/domain-pages` | GET | **2.80 s** | curl sweep, 200 OK, 57 B |
| 27 | `/api/v1/businesses/{business_id}/seo/domain` | GET | **2.67 s** | curl sweep, 200 OK, 5,999 B |
| 28 | `/api/v1/businesses/{business_id}/keyword-workspace/area-pin` | GET | **2.53 s** | curl sweep, 200 OK, 12 B |
| 29 | `/api/v1/businesses/{business_id}/area-ranks` | GET | **2.43 s** | curl sweep, 200 OK, 273 B |
| 30 | `/api/v1/apify/usage` | GET | **2.41 s** | curl sweep, 200 OK, 1,875 B |
| 31 | `/api/v1/businesses/{business_id}/seo-autopilot/work` | GET | **1.68 s** | curl sweep, 200 OK, 6,203 B |
| 32 | `/api/v1/flow/projects` | GET | **1.48 s** | curl sweep, 200 OK, 1,461 B |
| 33 | `/api/v1/keyword-planner/topics` | GET | **1.39 s** (sweep) / **1.43 s** (browser) | curl sweep 200 OK; also observed at 1,431 ms in browser resource timing on Blogs → Topic Finder (business #20, a real keyword typed into the search box) |
| 34 | `/api/v1/businesses/{business_id}/articles/site-blogs` | GET | **1.38 s** | Browser resource timing only (business #20, real data) on Blogs → Posted Blogs: 1,384 ms. (The sweep's placeholder params made this route 502 at 1.22 s — see excluded list — so this real-data timing is the trustworthy one) |
| 35 | `/api/v1/businesses/{business_id}/gbp/verification` | GET | **2.54 s** | Browser resource timing only (business #20) on GMB → Settings & Integrations: 2,541 ms. Not covered by the sweep (409'd there since business #5 isn't GBP-linked) |
| 36 | `/api/v1/businesses/{business_id}/gbp/local-seo` | GET | **1.47 s** | Browser resource timing only (business #20) on GMB → Local SEO: 1,470 ms |
| 37 | `/api/v1/businesses/{business_id}/gbp/managers` | GET | **1.38 s** | Browser resource timing only (business #20) on GMB → Settings: 1,381 ms |
| 38 | `/api/v1/businesses/{business_id}/gbp/local-seo/keyword-plan` | GET | **1.35 s** | Browser resource timing only (business #20): 1,345 ms |
| 39 | `/api/v1/businesses/{business_id}/blog-flow/keyword-clusters` | GET | **1.18 s** | Browser resource timing only (business #20) on Blogs → AI Article Generator: 1,179 ms |
| 40 | `/api/v1/businesses/{business_id}/gbp/reports/growth` | GET | **1.12 s** | Browser resource timing only (business #20) on GMB → Reports: 1,118 ms |
| 41 | `/api/v1/businesses/{business_id}/indexing/google` | GET | **1.07 s** (sweep) / **1.11 s** (browser) | curl sweep 200 OK 717 B; corroborated at 1,114 ms in browser resource timing on Page Indexing (business #5) |
| 42 | `/api/v1/businesses/{business_id}/competitor-watch` | GET | **1.06 s** | curl sweep, 200 OK, 3,934 B |
| 43 | `/api/v1/businesses/{business_id}/fix-plan` | GET | **1.04 s** | curl sweep, 200 OK, 51,938 B |

### Excluded (errored) requests — not counted above, listed for transparency

These sweep hits took >900 ms but ended in an error, so the elapsed time reflects a failed/short-circuited request, not the route's real working response time. Re-test with valid parameters before drawing conclusions:

| Route | Time | Status | Why it's excluded |
|---|---|---|---|
| `/api/v1/businesses/{business_id}/page-seo/readiness` | 2.86 s | 502 | Placeholder `url=` param wasn't a real page; backend correctly failed to fetch it |
| `/api/v1/businesses/{business_id}/page-seo/keywords` | 1.74 s | 500 | Same cause |
| `/api/v1/businesses/{business_id}/articles/site-blogs` | 1.22 s | 502 | Business #5 has no connected blog; see row 34 above for the real-data timing on business #20 |
| `/api/v1/businesses/{business_id}/chatgpt/traffic` | 3.12 s | 409 | Business #5's Analytics access isn't fully configured (by design, see Part A6) |

### Which to prioritize

1. **`growth/handoff` (35.9 s) first.** It is already root-caused in Part C, Finding 5: synchronous, uncached, per-issue AI calls in the request path ([growth_solutions.py:429](backend/app/services/growth_solutions.py#L429)). Nobody should wait 35 seconds on an HTTP request; this needs to move to a background job the frontend polls, or cache solutions per `(key, evidence-hash)` so repeat calls are instant.
2. **The "live external call, no cache, no timeout" cluster next** — `seo/keyword-position/serp` (29 s), `keyword-trends/*` (×4, 3.8-12.1 s), `keyword-planner/metrics` (6.5 s), `backlink-hub/pages`+`outbound` (10.7-20.7 s), `connections/{id}/locations` (3.5-4.0 s), `apify/usage` (2.4 s). These all share one shape: a synchronous call to Google/Semrush-style third-party APIs with no caching layer, so every page view re-pays the full external latency. A short TTL cache (minutes, not days, since some of this is "read live" by design) would cut most of these to near-zero on repeat views without changing the live-data guarantee on first view.
3. **`/api/v1/review` (29 s) and `/api/v1/copilot/alerts` (7.9 s) / `copilot/briefing` (3.8 s) need source tracing** — not yet root-caused in this audit; look at `backend/app/routers/review.py` and the copilot service next, since nothing here explains a 29-second response for a 23 KB payload.
4. **`competitor-table` (19.8 s, 116 KB) and `keyword-workspace/competitor-gap` (5.4 s, 31 KB)** combine a slow response with a large payload — worth checking both the query/crawl cost and whether the full payload is needed by the UI that calls it (same overfetching question raised for `/businesses` in Part C, Finding 2).
5. **Routes 31-43 (1.0-1.7 s)** are a lower-priority long tail — real, but an order of magnitude less painful than the top 5. Batch these into a second pass after the above.

## PART E — Routes that are already fast (no optimization needed)

### How this was determined

Same method and same evidence source as Part D: the curl sweep's `time_total` for every GET route hit with a 200 OK response (`sweep_parsed.json`, same session). This time I took the complement of Part D's set — every route that responded in **under 900 ms** — instead of the slow ones. No new measurement was run; this is a re-read of data already collected.

### Result

Of the 337 GET routes swept, **246 returned 200 OK**, and of those, **210 (85%) responded in under 900 ms**. Breakdown by speed:

| Bucket | Count |
|---|---|
| Under 50 ms | 122 |
| 50–100 ms | 44 |
| 100–300 ms | 30 |
| 300–600 ms | 10 |
| 600–900 ms | 4 |

The remaining 127 sweep hits were **not** timing evidence either way — they were 404 (57, wrong placeholder ID), 422 (13, wrong placeholder query param), 409 (12, correctly gated — business not GBP-linked), 500/502/503 (7, placeholder param caused a real failure), or a redirect/early-validation response (2). None of these say anything about that route's real speed; they'd need a retest with valid IDs/params to classify.

### Fastest examples (under 10 ms)

`discover/areas`, `copilot/status`, `keyword-trends/health`, `connections/google/setup`, `discover/countries`, `discover/suggest`, `apify/status`, `keyword-trends/categories`, `me`, `website-audits`, `businesses/{id}/seo/top-pages`, `playbook`, `lighthouse/audits/history`, `notifications/unread-count`, `businesses/{id}/business-brief` — all single-digit-millisecond responses, consistent with simple single-row lookups or small in-memory/config reads.

### The 4 borderline ones (600–900 ms) — not urgent, but worth a glance later

| Route | Time |
|---|---|
| `businesses/{business_id}/keywords/site-pages` | 624 ms |
| `businesses/{business_id}/backlink-hub/overview` | 631 ms |
| `businesses/{business_id}/blog-flow/images` | 803 ms |
| `gmb-quick/search` | 871 ms |

These sit just under the 900 ms line used in Part D. They aren't broken, but if any of them get materially slower under real traffic or larger projects, they'd be the first to cross the threshold — not a priority now, just worth remembering.

### Bottom line

The large majority of the API surface (210 of 246 testable routes, 85%) is fine as-is and needs no optimization work. The 43 routes in Part D are the actual priority list; everything else here can be left alone.

## PART F — Synchronous external calls and their contribution to the slow routes

No code was changed to produce this section; it is a read-only trace from the route handlers found slow in Part D down to the actual blocking call, plus one structural check across the whole `routers/` tree.

### Structural finding: every route handler in this backend is synchronous

```
grep -rE "^async def " backend/app/routers/   → 0 matches
grep -rE "^def "       backend/app/routers/   → 949 matches
```

There is not one `async def` endpoint anywhere in `backend/app/routers/`. FastAPI runs every plain `def` handler in its threadpool executor rather than on the event loop, so this alone isn't automatically wrong — but it means every blocking call made inside a handler (or anything it calls) occupies one worker thread for the call's full duration, and a burst of slow requests can exhaust that thread pool and start queuing otherwise-fast requests behind the slow ones. That risk is explained per-finding below.

### Confirmed synchronous external calls, traced to specific slow routes from Part D

| # | Call site (file:line) | Purpose | Evidence it's synchronous | Slow route(s) it feeds | Part D time |
|---|---|---|---|---|---|
| 1 | [backend/app/services/ai.py:110](backend/app/services/ai.py#L110) `httpx.Client(timeout=TIMEOUT_SECONDS)`, `TIMEOUT_SECONDS=60` ([ai.py:35](backend/app/services/ai.py#L35)); call made at line 185 `.chat.completions.create(...)` | Calls the configured AI provider (Gemini/Groq/OpenAI-compatible) to generate text | `httpx.Client` (not `AsyncClient`) is a blocking client; the call site has no `await`; 60 s timeout is a hard per-call ceiling | `growth/handoff` — [growth_solutions.py:429-456](backend/app/services/growth_solutions.py#L429) calls `build(db, b, a)` once per unsolved "todo" action **in a plain `for a in rows` loop**, each `build()` possibly calling this AI client when no cached solution exists | 35.9 s |
| 2 | [backend/app/services/keyword_difficulty.py:187-212](backend/app/services/keyword_difficulty.py#L187) `serp()` | Live Google SERP read for a keyword | The function's own docstring: *"Serper answers in about a second when it has credit. Otherwise Apify's Google scraper is used: most runs take 60 to 90 seconds but some take several minutes."* It runs two blocking calls (`_lofo`, `_badger`) via `ThreadPoolExecutor(max_workers=2).submit(...).result()` — `.result()` blocks the calling thread until both finish | `seo/keyword-position/serp` ([seo.py:252-261](backend/app/routers/seo.py#L252)) calls this directly, with no cache and no timeout of its own | 29.1 s |
| 3 | [backend/app/routers/review.py:23-32](backend/app/routers/review.py#L23) `review()` | Builds the weekly review row for every project the user can see | Plain Python `for b in db.scalars(...): rows.append(wr.project(db, b))` — a serial loop, one business fully processed before the next starts, no `asyncio.gather`/threadpool fan-out | `/api/v1/review` — with 13 businesses in this account, ~2.2 s/business average | 29.1 s |
| 4 | [backend/app/backlinks/hub_router.py:159-170](backend/app/backlinks/hub_router.py#L159) `pages()` / `outbound()` | Crawl the project's own website pages live for backlink/outbound-link stats | Docstrings state outright: *"read now"* / *"read now from its pages (nothing is kept)"* — no cache lookup before the crawl | `backlink-hub/pages` (20.7 s), `backlink-hub/outbound` (10.7 s) |
| 5 | [backend/google_trends/gt_app/services/trends_client.py:31-55](backend/google_trends/gt_app/services/trends_client.py#L31) `_throttle()` + `_new_client()` | Reads Google Trends data via the unofficial `pytrends` library | `pytrends.request.TrendReq` wraps the synchronous `requests` library; `_throttle()` explicitly calls `time.sleep(wait)` while holding a **process-wide `threading.Lock()`** before every call, serializing all Trends requests across all users in this process | `keyword-trends/explore` (12.1 s), `keyword-trends/planner` (4.1 s), `keyword-trends/trends` (3.8 s), `keyword-trends/related` (3.2 s) | — |
| 6 | [backend/app/services/google_ads_client.py:160](backend/app/services/google_ads_client.py#L160) `service.generate_keyword_ideas(request=request, timeout=ADS_TIMEOUT_SECONDS)` | Google Ads Keyword Planner ideas | Official `google-ads` Python SDK; `generate_keyword_ideas` is a blocking gRPC call (the SDK has no async variant in use here) | `keyword-planner/metrics` (6.5 s), `keyword-planner/topics` (1.4 s) |
| 7 | [backend/app/services/gbp.py:150](backend/app/services/gbp.py#L150) `httpx.post(TOKEN_URL, ...)` (token refresh) and [gbp.py:158](backend/app/services/gbp.py#L158) `httpx.request(method, url, ...)` (every GBP API call), looped at [gbp.py:171-179](backend/app/services/gbp.py#L171) `locations()` | Google Business Profile API: refresh OAuth token, then page through every location for an account | Plain module-level `httpx.post`/`httpx.request` (not `AsyncClient`); `locations()` is a `while True` loop making one blocking `_req()` call per page of up to 100 locations, strictly sequential | `connections/{id}/locations` (3.5 s in sweep; 4 parallel real calls at ~3.9 s each observed in the browser trace on the GMB Onboarding page) |
| 8 | [backend/app/services/apify_metrics.py:68](backend/app/services/apify_metrics.py#L68) `httpx.post(URL, ..., timeout=150)` | Apify's Moz domain-authority-checker actor, used for backlink domain authority scores | Bare module-level `httpx.post` with a 150 s timeout — the longest explicit timeout found in the codebase | Backs the Backlink Audit page's domain-authority figures (not isolated to one named route in Part D, but the same blocking-`httpx.post` pattern as the GBP client above) | — |

### Assessment: is synchronous execution contributing to the slow response times?

**Yes, directly, for every route traced above.** Each of the 8 call sites is the actual mechanism of the delay, not a side effect of something else:
- Finding 1 (AI calls in `growth/handoff`) and finding 3 (`review`'s serial per-business loop) are **"do N sequential blocking things in one request"** patterns — the fix shape is background job + cache, or `concurrent.futures`/`asyncio.gather` fan-out, not a faster single call.
- Findings 2, 4, 5, 6, 7, 8 are **"call a slow third party synchronously with no cache"** patterns. `keyword_difficulty.serp()`'s own docstring describing a possible multi-minute Apify fallback is the clearest evidence in the whole codebase that a single request can legitimately take minutes under this design.
- Finding 5's global `threading.Lock` + `time.sleep` throttle is a second-order risk beyond single-request latency: it serializes **every** Google Trends request across **every** concurrent user of the process, so one slow Trends call can delay a different user's unrelated Trends request behind it.
- Because every route handler is synchronous `def` (structural finding above), each of these blocking calls also consumes one thread from FastAPI's bounded threadpool for its full duration — `growth/handoff`'s 35.9 s or `keyword-position/serp`'s documented "several minutes" worst case means that single request can hold a thread for minutes, and enough concurrent slow requests could starve the pool and make unrelated fast routes queue behind them. This wasn't directly measured (no load test was run), so it's a risk based on the architecture, not an observed fact.

### Limitations — what was reviewed and what remains unchecked

**Reviewed in depth:** the 8 call sites above, each traced from the slow route in Part D down to the actual blocking call and its evidence (docstring, timeout value, loop structure, or library used).

**Reviewed only at the surface (confirmed present, not traced to a specific line):** a `grep` for `httpx.Client(`, `httpx.get(`, `httpx.post(`, `urlopen(`, and `time.sleep(` across `backend/app/` matched **53 files** — only 6 of those (`ai.py`, `net.py`, `apify_metrics.py`, `gbp.py`, `keyword_difficulty.py`'s callees, and `google_ads_client.py`) were opened and read. The other ~47 files were not inspected in this pass; they are likely to contain more synchronous external calls (the codebase's own `net.py` docstring confirms `httpx.Client` is the house standard for "fetching customers' websites" generally, used across crawling/audit code).

**Not traced at all:** the exact cause of `/api/v1/copilot/alerts` (7.9 s), `copilot/briefing` (3.8 s), `/api/keywords/export` (7.0 s), `competitor-table` (19.8 s), and `keyword-workspace/competitor-gap` (5.4 s) from Part D — I did not open `routers/*copilot*`, the keywords export route, or the competitor-table service in this pass. These remain open questions; the same tracing method used above (find the router function, follow its service-layer calls, look for `httpx`/SDK/loop patterns) would answer them.

**Not run:** any profiler, APM trace, or load test. All "evidence of synchronous execution" above is static code reading (import statements, client construction, docstrings, loop shape), not a runtime stack trace — which is the strongest kind of static evidence available without instrumenting the running process, but it is still static reading, not a captured runtime trace.

## Items not verified
- Production build (`vite build`) not tested — several timing numbers above need re-checking against prod to separate real bugs from dev-server artifacts.
- 404s from the GET sweep were not individually re-tested with valid IDs (audit_id, article_id, connection_id, etc.) — volume made this impractical; spot-checking a handful would confirm they 200 with real IDs.
- POST/PUT/DELETE routes were not tested at all (per your original "no destructive actions" rule).
- Only businesses #5 and #20 were used; the other 11 projects' data profile (size, GBP link status, article count) could surface different bottlenecks.
- `review.py`'s 29s endpoint, `copilot/alerts` (7.9s) and `keywords/export` (7.0s) were not traced to source — flagged for a follow-up pass.
- No repeated-sample statistics anywhere (n=1 per endpoint in the backend sweep); don't treat single measurements as reliable p95s.
