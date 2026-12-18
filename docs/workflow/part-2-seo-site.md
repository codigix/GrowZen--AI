# Part 2: SEO section, site, competitor and tracking pages

This part covers the pages that look at **your own website** (audit, indexing, rankings, traffic) and at **your competitors** (who they are, what they rank for, what they change). Everything here is written from what the screens actually do.

Two sidebar layouts exist in the code (`frontend/src/components/sidebarGroups.js`): the classic one (groups **Site Performance** and **Competitive Analysis**) and the rail layout (sections **SEO** and **Traffic & Market**). Each page below names both when they differ.

## Recommended visiting order

1. **Website Audit & X-Ray** (`/website-audit`): find out what is wrong on the site.
2. **Page Indexing** (`/page-indexing`): make sure Google knows the pages.
3. **Position Tracking** (`/rank-tracking/landscape`) and **Organic Rankings** (`/organic-rankings`): see where keywords rank.
4. **Domain Overview**, **Top Pages**, **Search & Visitor Insights**, **Website Traffic**: see what Google and Analytics report about real visitors.
5. **Find Competitors** (`/competitor-finder`): pick 3 to 5 real competitors and study them.
6. **Competitor Watch** (`/competitor-watch`): follow only the chosen competitors every week.
7. **Map Rank Tracker** (`/rank-tracking/geo`): for local businesses, check Google Maps positions around the pin.

Old addresses that only redirect (no screen of their own):

| Address | Goes to |
|---|---|
| `/on-page-seo` | `/website-audit?tab=site` (opens the Website Audit page) |
| `/page-xray` | `/website-audit?tab=xray` (the Page X-Ray tab of the audit page) |
| `/compare-domains` | `/competitor-finder?tab=compare` (the Competitor Finder; there is no tab called "compare" in the finder, so it opens the default tab) |
| `/keyword-gap` | `/competitor-finder?tab=gap` |
| `/competitor-keywords` | `/competitor-finder?tab=keywords` |
| `/organic-traffic` | `/search-insights?tab=pages` |

---

### Website Audit & X-Ray  (`/website-audit`)
![Website Audit & X-Ray](screenshots/website-audit.png)
- **Where:** Sidebar: Site Performance > Website Audit & X-Ray (rail layout: SEO > On-page · Audit > Website audit).
- **Purpose:** Checks a website in one click: a crawl of the whole site (broken pages, missing titles, speed, structure) and a deep read of the home page ("Page X-Ray"). It shows scores and a short list of what to fix.
- **When to use it:** At the start of a project, after big website changes, or to check a competitor's site quickly.
- **What you see:** (1) A "Check a website" card with the address box, pages-to-crawl menu and buttons. (2) Progress pills ("Site audit", "Page X-Ray") and a live scan panel while running. (3) Tabs: Overview, Site audit report (only after an audit exists), Page X-Ray, Schema, Other audits. The Overview tab shows "Business understanding", a "Scores" row, and "What needs attention, from both tools".

**Top card**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Website address box (Enter also works) | Type the address; Enter starts the check | Choose the site to check. If it is not the project's own site, the results are not saved to the project |
| Pages to crawl menu (5, 10, 25, 50, 100, "Crawl all pages (up to 300)") | Sets how many pages the crawler reads | Quick check versus full crawl |
| Check website | Starts the site audit (backend crawler plus Google Lighthouse speed test) and, at the same time, the Page X-Ray of the home page | The main action. Saves into the project only when the address is the project's own website |
| Audit settings | Opens the "New audit" window (tabs General, Crawler, Allow/disallow rules, URL parameter rules; Back, Next, Start). General: pages to crawl (website or sitemap), repeat schedule (own site only). Crawler: desktop or mobile user agent. Rules: pages to crawl only, never crawl, parameters to ignore (button for common tracking parameters) | Fine control of the crawl. For the project's own site the settings are saved and can repeat on a schedule |
| "Use <site>" link (shown when another site is typed) | Puts the project's website back in the box | Return to the project's own site |

**Overview tab**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Build business summary / Refresh summary | Asks the AI to read the website pages, audit and profile and write a "Business understanding" brief | The brief is what competitor and keyword research start from |
| Edit, Save, Cancel, "Use the AI's reading again" | Edit the brief by hand, save it, or restore the AI's wording for fields you changed | Correct what the AI got wrong |
| Show details / Hide details | Expands or collapses the brief | Read audience, strengths, weaknesses |
| Find competitors, Find keywords, Keyword workspace (buttons in the brief) | Open `/competitor-finder`, `/keyword-management/ai`, `/keyword-management/workspace` | Next steps after the brief |
| Get DA, PA and Spam / Refresh / Up to date | Asks the Moz data provider for Domain Authority, Page Authority and Spam Score of the project's own site (not asked again within a day) | Authority numbers in the Scores block |
| Show only what needs attention / Show all N topics | Toggles the merged findings list | See only problems or everything |
| A topic row | Opens it to show what the whole-site audit found and what Page X-Ray found, with notes where they disagree | One merged list, each problem once |
| Exact fix (inside a topic) | Opens the fix task page in the Growth plan | Jump to the step-by-step fix |

**Site audit report tab** (appears once an audit exists)

| Element | What happens when you click | What it is used for |
|---|---|---|
| Lighthouse device switch (mobile/desktop) | Shows the speed scores for that device | Compare phone and computer |
| Download PDF report | Builds a report with every issue, where to change it and screenshots | Hand to a client |
| Issues CSV | Downloads the issue list | Work in a spreadsheet |
| Re-check | Runs the audit again | Refresh after fixes |
| Level pills (All, critical, serious, warning...) | Filter the issue list | Focus on the worst problems |
| Inner tabs: Findings, Website R&D, Pages, Speed, Google checks | Switch the report view (issues; site research; every crawled page; speed problems; Lighthouse SEO checks) | Detail by area |
| "Show passed / Hide passed" | Toggles passed checks | See what is already fine |
| Structured data (schema) button | Opens the Schema tab | Next step |

**Page X-Ray tab** (a deep read of one page; runs from the Check button, so the tab fills even if you never open it)

| Element | What happens when you click | What it is used for |
|---|---|---|
| Section tabs: Overview, Checks, Page & content, Tech & security, Full page, History & site scan | Switch the report section | Read the page in layers |
| Checks: search box, All areas / area pills, passed/failed filter, a row, Details, Exact fix | Filter and open each check; "Exact fix" opens the fix task | Go through every individual check |
| "Where to add the missing ones" | Reads the live page and shows where to place missing keywords | Keyword placement |
| Copy report, Re-run, Download JSON, Download report, Checks CSV | Copy or download the result; re-scan the page | Share or archive |
| See all failed checks | Jumps to the Checks section | Full list |

**Schema tab** (structured data for Google)

| Element | What happens when you click | What it is used for |
|---|---|---|
| Business (LocalBusiness) / FAQ tabs | Switch the schema type | Generate the right code |
| Draft FAQs from the profile | AI writes FAQ questions and answers from the business profile | Fast FAQ content |
| Add question, remove question, Save to profile | Edit the FAQ list and save it to the business profile | Keep FAQs in the profile |
| Download, Copy code | Gives the ready-to-paste schema script | Put it on the website |
| Test in Google's rich results / Schema validator | Open Google's and schema.org's test tools in a new tab | Check the code |

**Other audits tab** (the list of all projects)

| Element | What happens when you click | What it is used for |
|---|---|---|
| Search box ("Project name or domain") | Filters the project list | Find a project |
| Column headings | Sort by site health, AI search health, errors, warnings, crawlability, HTTPS, performance, markups, Core Web Vitals and so on | Compare projects |
| A score or count in a row | Opens that project's Audit Overview on the right tab (see below) | Drill into one project |
| Dashboard button / project name | Opens that project's dashboard | Go to the project |

Audit Overview (opens over the page, with "All projects" to close): tabs Overview, Issues, Crawled Pages, Statistics, Compare Crawls, Progress, JS Impact; buttons Rerun campaign (starts a technical and on-page audit), Download report, Print / PDF; "View all" links for Top Issues and Pages to Improve; a "Trend of" menu (Site Health or AI Search Health).

- **Data comes from:** Our own crawler (the site audit saves to the database); Google Lighthouse/PageSpeed for speed; AI for the business summary and FAQ drafts; Moz (through a data provider) for DA/PA/Spam; AI answer checks for "AI search health".
- **Next step:** Fix the items in the Growth plan (`/plan/seo`), then go to Page Indexing, or use the Schema tab; use "Find competitors" from the business summary.

---

### Page Indexing  (`/page-indexing`)
![Page Indexing](screenshots/page-indexing.png)
- **Where:** Sidebar: SEO > On-page · Audit > Page Indexing (no item in the classic Site Performance group; reached by link).
- **Purpose:** Shows which pages of the site Google and other search engines know, whether each page can be indexed, and helps new pages get found sooner.
- **When to use it:** After publishing pages, or when pages are missing from Google.
- **What you see:** (1) A summary band: "In Google" ring (indexed of total), "Can Google index them?" (our own check), and three counters (Pages in your sitemap, Sent to other engines, Waiting to be sent). (2) A notice line after an action. (3) "Check any link" form. (4) The pages table with filter, search and action buttons. (5) "Automatic indexing" card. (6) Two cards: "Bing, Yandex and other search engines" (IndexNow key file) and "Google" (Search Console sitemaps).

The table lists **only pages that need indexing**. Thank-you pages, header/footer parts, cart/login pages, tag and category archives, page 2/3 lists, URLs with query strings (filters, tracking links) and files are left out and counted as **Excluded**. The line "N of M pages" shows how many are listed; "N excluded" is a link that switches the filter to Excluded.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Check any link + "Check if indexed" | Opens the Details window for any address you paste | Test one URL |
| Filter menu: Every page; Blocked or risky: may not be indexed; New this week; Waiting to be sent; Indexed in Google; Not indexed in Google; Not checked yet; Not sent: a problem...; **Excluded: no need to index** | Reloads the list from the server for that status | Focus on a group; "Excluded" shows the pages left out, each with its reason under the status |
| Find a page box | Filters by address | Find one URL |
| "N excluded" link | Sets the filter to Excluded | See what was left out and why |
| Read sitemap | Reads the site's sitemap, finds new and changed pages | Refresh the page list |
| Check pages | Loads each page like a crawler and checks what could stop indexing (noindex, errors, robots) | Our own "Can it be indexed?" verdict (Can be indexed / Risky / Blocked) |
| Check Google (25) | Asks Google (Search Console URL inspection) about up to 25 pages | Real "In Google" status (Indexed / Not indexed / Blocked) |
| Export CSV | Downloads the pages shown | Spreadsheet |
| Send N waiting | Sends waiting pages to Bing, Yandex, Seznam, Naver and Yep (IndexNow) | Faster discovery outside Google. Disabled until the key file is ready |
| Column headings | Sort the table | Order by page, tech verdict, Google status, last crawl, sent date |
| Row button "Index it" / "Check" | Asks Google about the page, sends it to other engines if not indexed, and opens its Search Console report in a new tab (where you press Request indexing) | The one-click route to index a page. A notice explains the outcome |
| Row button Details | Opens a window with tabs "Google index details" and "Live test" (and "More info" / "HTML"), a "Test again" button, Copy and download for the HTML, "Open in Search Console" | See what Google holds for the page and test it fresh |
| Row button Open | Opens the page in a new tab | Look at it |
| Pager | Moves through pages of 25 rows | Large sites |
| Notice: Open in Search Console, Connect Search Console, close (x) | Open the Search Console report, go to `/connections`, or dismiss | Follow up |
| Run it now / Turn on / Turn off (Automatic indexing) | Runs the daily job once now, or switches it on or off. Daily it reads the sitemap, sends new and changed pages and asks Google about each page | Hands-off indexing |
| Download key file, Check the file | Downloads the IndexNow key; checks the key opens at the site's root | One-time setup for other engines |
| Search Console link (Google card) | Opens Search Console | Manual "Request indexing" |

- **Data comes from:** Our crawler and the site's sitemap (database); Google Search Console (URL inspection, sitemaps); IndexNow for the other engines; our own page checks.
- **Next step:** Fix pages marked Blocked or Risky (on the audit page), press Index it on important unindexed pages, watch results in Position Tracking.

---

### Position Tracking  (`/rank-tracking/landscape`)
![Position Tracking](screenshots/rank-tracking-landscape.png)
- **Where:** Sidebar: Site Performance > Position Tracking (rail: SEO > Tracking > Position Tracking). `/rank-tracking` alone redirects here.
- **Purpose:** Shows where the project's tracked keywords rank on Google, how that changed, and how the pages and devices are doing.
- **When to use it:** Weekly, to see who gained or lost positions.
- **What you see:** A "All projects / project name" strip, a sticky row of tabs, then the tab content. The Landscape tab starts with a header (project, domain, tracked keywords, period menu, "Check positions now"), then a table "Where you rank on Google right now", then cards.

Tabs (each has its own address, `/rank-tracking/<tab>`): **Page positions** (`positions`), **Landscape**, **Overview**, **Rankings Distribution** (`distribution`), **Tags**, **Pages**, **Cannibalization** (`cannibal`), **Devices & Locations** (`devices`), **Maps ranking** (`geo`, documented separately below). Left/right arrow keys, Home and End move between tabs. Adding `?kw=<keyword>` opens the single-keyword page (see the end of this section).

| Element | What happens when you click | What it is used for |
|---|---|---|
| All projects link | Opens `/projects` | Switch project |
| Period menu | Changes the date range used by the cards | Compare periods |
| Check positions now | Reads every tracked keyword from Google Search Console (28-day average) and saves a new check. Disabled until a Google account that owns the site is linked | Refresh positions |
| Bucket chips (All keywords, On page 1, On page 2, Page 3 or later, No impressions yet, In Maps top 3, Not checked yet) and "Show all" | Filter the current-positions table | Find keywords by position band |
| Search keywords box, CSV button | Filter / download | Work in a spreadsheet |
| Landscape cards: Rankings distribution, Where they stand now, Summary, Top keywords ("View all"), What moved (Gaining / Losing, "all N") | "View all" opens the full, improved or declined keyword list; "Close" hides it | See winners and losers |
| Tags card, Pages card (Top / Improved / Declined), Visibility by location, Cannibalization health, with "View all" buttons | Jump to the Tags, Pages, Devices or Cannibalization tab. "Tag keywords" opens keyword management | Overview then detail |
| Overview tab: filters (keyword box, intent, position band, tag), metric tiles, "Table settings", Add keywords, Export CSV, row chevron | Choose what chart and table show; add a tag to a keyword (Save); open a position chart per keyword | Detailed rankings table |
| Page positions tab: "Add suggested keywords" | Adds suggested keywords to tracking | Start tracking quickly |
| Page positions tab: filter pills (All, Shown on Google, No impressions yet, Not checked, Needs a fix), search, CSV, a row | Filter and open a row to see what to change; a link opens the single-keyword page | Per-page advice |
| Pages tab: Crawl all pages / Re-crawl all pages | Crawls up to 150 pages of the site | List landing pages |
| Cannibalization tab: keyword and URL filters, view switch, CSV, row caret | Show keywords where two of your pages compete | Fix competing pages |
| Devices & Locations tab | Shows device split (Search Console, last 28 days) and where Google is read from | Mobile vs desktop |
| Copy all / Download / PDF (on summary pages) | Copy the written summary, download it as Markdown, or print to PDF | Share |

**Single keyword page (`?kw=`)**: Update report (re-checks the keyword), "Track" and "Prepare it first" buttons for untracked keywords, tabs for pages, competitors (top 10 on Google now), performance chart with range switch, device and country split.

- **Data comes from:** Google Search Console (positions, clicks, impressions); saved rank checks in the database; the keyword list; Google Maps (Places) for Maps positions; crawler for page lists.
- **Next step:** Fix pages that slipped (Website Audit, content), add keywords, or look at local Maps positions (Map Rank Tracker).

---

### Map Rank Tracker  (`/rank-tracking/geo`)
![Map Rank Tracker](screenshots/rank-tracking-geo.png)
- **Where:** The "Maps ranking" tab of Position Tracking; sidebar rail: SEO > Off-page > Listings & Rankings > Map Rank Tracker. Also embedded in the "Google Maps" tab of Find Competitors.
- **Purpose:** Shows how the business ranks on Google Maps for a keyword from different places around it.
- **When to use it:** For local businesses, to see which areas you win and lose.
- **What you see:** A switch "By area and keyword" / "Street grid around the pin".

| Element | What happens when you click | What it is used for |
|---|---|---|
| View switch (By area and keyword, Street grid around the pin) | Changes the method | Two ways to measure |
| Area picker ("Add an area, e.g. Hinjewadi") and remove (x) on an area | Add or remove a place (found through a Google Maps place search) | Choose areas |
| Keyword chips, "Add another keyword from your list" + Add | Choose which keywords to measure | Choose keywords |
| Measure N areas | Searches each keyword on Google Maps as if from the centre of each area and records your position | Area ranking measurement |
| Area card / table cell | Opens the per-keyword record for that area (Close to hide); colors: green top 3, amber 4 to 10, orange 11 to 20, dash not in the first 20; arrows show change | Read the results |
| Grid view: keyword box, grid size and radius, Run scan, Scan all (up to 10), table row "Scan", Export grid CSV | Runs a scan: one Maps request per grid point around the business pin, drawn on a map with a rank per point | Street-level view. "Set the pin" opens the Business Profile page if no pin is set |
| Grid view cards: "Who beats you here", "Average rank over time" | Show competitors seen most often and your trend | See rivals |

- **Data comes from:** Google Maps (Places API) scans saved in the database; the project's pin and target areas.
- **Next step:** Improve the Business Profile for weak areas; pick competitors in Find Competitors.

---

### Organic Rankings  (`/organic-rankings`)
![Organic Rankings](screenshots/organic-rankings.png)
- **Where:** Sidebar: Competitive Analysis > Organic Rankings (rail: Traffic & Market > My Search Performance, also SEO > Competitors > Organic Rankings which opens the page view). Part of a three-view switch "My search performance": Overview (`/domain-overview`), Keyword rankings (`/organic-rankings`), Pages (`/top-pages`).
- **Purpose:** Shows the keywords the site ranks for on Google, estimated traffic, position changes, SERP features, pages and competing domains.
- **When to use it:** To see where the site stands and which keywords moved.
- **What you see:** A domain header, a source bar (Search Console account, market menu, fetched time, Refresh data), tabs, and cards. If Search Console is not connected, a purple banner explains what to connect.

Tabs (also reachable as `/organic-rankings/<tab>`): Overview, Positions, Position changes, Competitors, Topics, Pages, Subdomains.

| Element | What happens when you click | What it is used for |
|---|---|---|
| My search performance switch | Opens Domain Overview, Keyword rankings or Pages | Move between the three views |
| Market menu (when several markets) | Re-reads the figures for that country | Compare markets |
| Refresh data | Fetches the domain figures again from the provider | Update |
| Overview: trend range buttons (6M, 1Y, 2Y, All time) | Change the chart range | History |
| Overview: "View all N keywords" / "View all N pages" | Jump to Positions or Pages tab | Detail |
| Overview: change cards "New / Lost / Improved / Declined" and SERP features "New / Lost" | Switch the list | See movers |
| SERP features trend: 1M, 2M, 3M | Change the range | Feature trend |
| Positions tab: Intent menu, Filter box, Export, keyword link | Filter keywords; a keyword opens that search on Google | Keyword table |
| Competitors tab: "Keyword gap" and "Compare domains" buttons | Open the Competitor Finder gap tab / compare view | Next step |
| Topics tab | Groups your keywords by cluster with ranking and average position | Topic view |
| Subdomains tab: "Scan again" | Looks for subdomains of the site | Find subdomains |
| Tables: Export buttons | Download CSV | Spreadsheets |

- **Data comes from:** Google Search Console (domain figures); a data provider for estimated competitor and traffic data; saved Google rank checks of tracked keywords (position changes, SERP features); AI visibility figures (AI brand block).
- **Next step:** Open a single page (`/organic-rankings/page`), research competitors, or add keywords.

---

### Organic Rankings: one page  (`/organic-rankings/page`)
![Organic Rankings page view](screenshots/organic-rankings-page.png)
- **Where:** Reached from other pages (top pages tables, Keyword Overview top-10 tables); also listed in SEO > Competitors.
- **Purpose:** Analyses one web page: how strong its site is, which searches show it, where it ranks, who sits next to it.
- **When to use it:** To study a single URL, yours or a competitor's.
- **What you see:** An address box with country menu and Analyze, a page header, tabs Overview, Positions, Position changes, Competitors, Page.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Page address box (Enter works), country menu, Analyze | Reads the page and looks up the searches Google ties to it, then measures its position in the top 20 for each | Start the analysis |
| "Keyword Overview" back link | Opens `/keyword-overview` | Return to the keyword |
| Open-in-new-tab icon | Opens the page | Look at it |
| Tabs | Switch Overview / Positions / Position changes (only your own pages) / Competitors / Page | Detail |
| Overview "View all" buttons | Open Positions or Competitors | Detail |
| Keyword links | Open the Keyword Overview for that search | Research the keyword |
| Page tab | Shows what the page says (title, description, headings) | On-page check |
| Top pages of your site (Search Console) link | Opens that page here | Drill down |

- **Data comes from:** The page itself (read live); Moz for authority and ranking keywords; Google results for positions; Google Search Console for your own pages (clicks, views, changes).
- **Next step:** Improve the page, or add its keywords to tracking.

---

### Top Pages  (`/top-pages`)
![Top Pages](screenshots/top-pages.png)
- **Where:** Sidebar: Competitive Analysis > Top Pages (rail: Traffic & Market > My Search Performance; third view of the switch).
- **Purpose:** One list of every page of the site: where it ranks, what traffic it earns, whether AI answers cite it, and what is wrong.
- **When to use it:** To find which pages deserve work or are in trouble.
- **What you see:** Domain header with a period menu (30, 60, 90 days for new/lost pages), a "Sources" strip, a Summary (organic traffic, cited pages, trend with 6M/1Y/2Y), and the "All pages" table.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Period menu | Changes the window for "New" and "Lost" pages | Compare |
| Filter by URL box | Filters pages | Find a page |
| All URLs / New / Lost chips | Show all pages, pages that appeared, or pages that dropped out (need two position checks) | Spot changes |
| Source menu (all, Google, AI answers, Crawl only) | Filter by where the page was found | Source filter |
| With issues checkbox | Show only pages with problems | Fix list |
| Column headings | Sort (page, top keyword, difficulty, traffic, positions, AI prompts, issues, schema, and so on) | Order the list |
| Page link | Opens the page in a new tab | Look at it |
| Export CSV | Downloads all pages with filters applied | Spreadsheet |
| Pager | Next rows | Large sites |
| "Audit the website" button (empty state) | Opens the Website Audit page | List pages first |

- **Data comes from:** Our crawler (page list, issues, schema); saved Google rank checks and Search Console (positions, clicks); a data provider (traffic estimates); AI answer checks (cited pages).
- **Next step:** Fix pages with issues, improve weak ones, or open one in Organic Rankings (page view).

---

### Domain Overview  (`/domain-overview`)
![Domain Overview](screenshots/domain-overview.png)
- **Where:** Sidebar: Competitive Analysis > Domain Overview (rail: Traffic & Market > "My Search Performance"; first view of the switch).
- **Purpose:** The site's real Google traffic, keywords, countries, backlinks and AI visibility on one page.
- **When to use it:** For a quick health read or a client report.
- **What you see:** Domain header with country buttons (Worldwide and top countries), a device menu, a period menu; tabs Overview, Keywords & pages (when Search Console data exists), Backlinks, Market intelligence (when traffic is connected), Growth report (when data exists). Overview shows an "AI Search" card (AI visibility, mentions, cited pages and each AI engine), an "SEO" card (authority, organic traffic, impressions, keywords, referring domains, backlinks), Google strip (clicks, impressions, click rate, average position), traffic chart (Days / Months) and "Distribution by country".

| Element | What happens when you click | What it is used for |
|---|---|---|
| Country buttons, device menu, period menu | Filter the whole page | Segment the figures |
| Country row in the table | Filters the page to that country; "Worldwide: clear filter" resets | Country view |
| Days / Months switch, metric chips | Change chart granularity and lines | Trend |
| Keywords & pages tab: "Organic keywords" / "Top pages" switch | Show searches or landing pages | Detail |
| Backlinks tab: "Open the explorer", "View details" | Open `/backlinks/links` | Backlink detail (found by our discovery bot, partly verified by crawl) |
| AI Search "Open" | Opens the AI Search (geo) page | AI visibility |
| Market intelligence tab: Refresh data | Reload provider figures | Market view |
| Growth report tab | Clicks by month and month-over-month table | Growth |
| Connect Search Console / Reconnect / "Use <email>" / Open Search Console (when not connected) | Starts Google sign-in, links an already connected account, or opens Search Console | Fix the missing data |
| Export CSV buttons | Download tables | Spreadsheets |

- **Data comes from:** Google Search Console (clicks, impressions, keywords, pages, countries); our backlink discovery bot (database); AI answer checks; a provider for market figures. Items Google does not provide show "—".
- **Next step:** Organic Rankings, Top Pages, or Backlinks.

---

### Find Competitors  (`/competitor-finder`)
![Find Competitors](screenshots/competitor-finder.png)
- **Where:** Sidebar: Competitive Analysis > Find Competitors (rail: SEO > Competitors). The tab can be set with `?tab=`.
- **Purpose:** Finds businesses that compete with you on Google Maps and Google search, lets you **choose the 3 to 5 real competitors**, and then compares them with you (keywords, traffic, pages, links, Maps).
- **When to use it:** Right after the business summary, then again when the market changes.
- **What you see:** (1) A top bar with a service search box, place picker, and "Find competitors". (2) A row with figures, "Find on Google Maps", "Research this place" / "Run research again", and a "More" panel. (3) A tab strip. First visit with no research: a "Research your competitors" form.

**Important behaviour:** Searches show results **without saving them**. A competitor is saved only when you tick its Choose box. The message says "N found. Only the ones you tick are saved."

**Top bar and actions**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Service search box (suggestions list, arrow keys, Enter, Escape) | Type a service, for example "saree rental"; pick a suggestion | What to search on Google Maps |
| Place picker | Opens a panel to search any place on Google Maps (with a map), or choose the project area and target areas | Where to search from |
| Find competitors | Finds the businesses Google Maps shows for that service in that place and distance and lists them; nothing is saved until ticked | Service-specific discovery |
| Find on Google Maps | Looks up businesses Google Maps shows for your business category around the place; pressing again refreshes | Category discovery |
| Research this place / Run research again | Reads Google's results for your seed keywords from that place; tabs fill with positions, visibility and the Maps results | Measures who actually outranks you. A yellow note appears if the last research was for another place |
| More > Keywords & settings | Opens the settings window (keywords to research, location) | Change research keywords |
| More > Download the report | Downloads the research as Markdown | Share |
| More > Discovery options: Business category, Primary services (up to 3), Seed keywords, Country menu, Language menu | Changing them searches Maps again by itself after you stop typing; a status badge shows Applying, found and "none saved" | Tune the search |
| Setup form (first visit): keyword chips, Add, remove (x), Research competitors | Choose the searches customers type and start the research | First run |

**Tab: Competitors**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Stats strip | Shows how many are analysed, chosen and so on | Progress |
| Choose checkbox (row and header) | Ticks a competitor as chosen (saved at that moment) or unticks; the header box chooses every competitor shown | Decide who counts: only chosen ones feed the other tabs, the keyword workspace, the backlink gap and Competitor Watch |
| All / Chosen toggle | Filter the table | See the chosen list |
| Competitor name | Opens the full profile window (rankings, Maps details, links; Visit site; Open on Google Maps; download profile) | Study one competitor |
| Match score | Shows how closely it matches you (services, area, keywords, Google presence, intent, authority) | Rank by relevance |
| Direct / Indirect tag button | Cycles Direct, Indirect, not judged | Your own judgement |
| DA, Keywords, Top 3, Top 10, Avg position, Traffic, Ref. domains columns | Numbers; each is a link into the matching tab for that competitor | Compare strength |
| Maps column | Its best Google Maps position and rating | Local strength |
| Status badge | Analyzed / needs analysis; clicking runs the analysis or opens the traffic tab | Analysis state |
| Row icons: View, Refresh/Analyze, Its keywords, Analysis history, Select, Remove | View the profile; read its Domain Authority and up to 100 keywords (costs data-provider credit); open keywords tab; list earlier reads; choose; delete | Per-competitor actions. Competitors without a website can have their Google Maps listing read instead |
| Analyze all (bulk window: new chosen, chosen, everything shown, all found; Analyze N; Stop after this one) | Reads many competitors in turn | Save time |
| Add competitor / Add: website, name, Add / Cancel (also "Add & audit") | Adds a competitor by address | Add one you already know |
| Find more | Runs the Maps search again | More candidates |
| Bottom bar when some are chosen: Open Competitor Watch, Analyze chosen | Opens `/competitor-watch`; analyses the chosen | Continue |
| Settings and usage / automatic analysis switch | Turns automatic reading on or off; window for what is fetched, retries, refresh days, cache hours, daily limit and usage | Control costs |
| My competitors drawer | List with add, find, remove, choose | Manage the list |
| Export CSV, search, column menu, pager | Standard table tools | Spreadsheet |

For the next five tabs a green bar says "Only your N chosen competitors" with "Change the choice" returning to Competitors. If none are chosen the page says "Please select a competitor first" and offers "Go to Competitors".

**Tab: Keyword gap**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Status buttons Missing, Weak, Shared, Strong, Only you (with counts) | Filter the table (click again to clear) | Missing = they rank, you do not. Weak = they are 4+ positions above. Shared = within 3. Strong = you are 4+ above. Only you |
| "N worth targeting" badge | Count of missing keywords that fit the business | Priority |
| Filters: Useful, Opportunity type, Competitor, Their best, Searches, Ad competition, Intent; search box | Narrow the table | Find easy wins |
| Send useful to Find Keywords | Adds the keywords marked Useful/Maybe (up to 300) to the keyword workspace | Move to keyword work |
| Read KD (top 20) | Reads the real SEO difficulty of the 20 best useful keywords from Google's top 10 (costs data-provider credit; already read ones are kept) | Know how hard |
| Sync figures | Asks Google Keyword Planner again for searches, ad competition and cost per click | Refresh numbers |
| Prepare link on a row | Opens `/keyword-management/prepare` for that keyword | Plan the content |

**Tab: Competitor keywords**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Competitor multi-select, filters (Their position, Against you, Searches, Difficulty, Intent, Useful) and from/to ranges (position, searches a month, difficulty, ranking page contains) + "Clear ranges" | Narrow what shows | Focus |
| Tick boxes, "Add N ticked" / row plus icon | Add keywords to My Keywords (duplicates are not repeated; new sources recorded) | Build the keyword list |
| Eye icon / keyword name | Opens a detail window: searches, difficulty, intent, their position, yours, ranking page, estimated visits, other competitors ranking, related keywords, "Add to My Keywords" | Understand one keyword |
| Show topics / Refresh ("Topics they are about") | Asks Google Keyword Planner to list topics from each competitor's address; then "Send useful to Find Keywords" | Free topic ideas without positions |

**Tab: Traffic comparison** shows estimated organic visits for each chosen competitor next to your verified Google clicks: bar charts (traffic, ranking keywords, keywords in top 3 and top 10), "Where the competitors' traffic is" share bar, "Traffic over time" chart, a "Keywords that bring the most traffic" chart with a competitor menu, and a table with filters (Keywords read/not read, Rankings), search and Export.

**Tab: Top pages** lists the best pages of the chosen competitors. "Check pages are live" asks each page whether it still exists (gone pages stop counting). Filter "Opportunity" shows pages with keywords you do not rank for. A page opens a drawer with its keywords, "Read KD" and "Add N to My Keywords".

**Tab: Backlink comparison** shows Domain Authority and referring domains (Moz through a data provider) for each competitor in two bar charts and a table with Authority (strong 60+, medium, weak, not read) and Spam score filters.

**Tab: Google Maps** has a switch: "Found on Google Maps (N)" (a table with category, address, distance, rating, reviews, website, Maps link, services; filters Rating, Reviews, Distance, Website, Selection; a "Discovery only" note), "Local rank tracking" (the Map Rank Tracker described above, with the message that scans use one Places request per grid point) and, when research exists, "Maps results for your research searches".

**Tab: Research** has a switch: Keyword Discovery (seed keyword chips, your services, places, "Find keywords"; results with filters Type, Intent, Searches, Saved; "Add N ticked"), Competitor Research (the competitor-keywords table), Location-Based Keywords (services and places, "Generate and check searches"), Keyword Opportunities (cards: Missing competitor keywords, Low difficulty relevant, High volume relevant and more), and "Research run" (Overview and "Rankings on your keywords" with the research result).

- **Data comes from:** Google Maps (Places) for businesses, distance, rating; Google search results read through a data provider for positions; Moz (via provider) for authority and backlinks; Google Keyword Planner for volumes and topics; Search Console for your own figures; AI for the match score and relevance; our database for chosen competitors.
- **Next step:** Competitor Watch (follows the chosen ones), the Backlink gap, Find Keywords / My Keywords.

---

### Competitor Watch  (`/competitor-watch`)
![Competitor Watch](screenshots/competitor-watch.png)
- **Where:** Sidebar: Competitive Analysis > Competitor Watch (rail: Traffic & Market).
- **Purpose:** Every week visits the websites of the competitors you chose and tells you what is new, what changed and what disappeared.
- **When to use it:** Weekly, after you have chosen competitors.
- **What you see:** A slim "Weekly watch" bar (status, schedule), "Competitors you chose" table with totals, "This week" report, "What changed" list, "Earlier weeks".

| Element | What happens when you click | What it is used for |
|---|---|---|
| "Choose the 3 to 5 that really compete with you" link (no one chosen) | Opens `/competitor-finder` | Choose first |
| Visit every week checkbox | Switches the weekly visit on or off | Automatic schedule |
| Check now | Starts a visit to all chosen competitors now | On-demand |
| Export CSV (competitors) | Downloads the table | Spreadsheet |
| "Change the choice" link | Opens the Competitors tab | Edit the chosen set |
| Row actions: Top pages | Opens that competitor's Top pages tab | Their best pages |
| Row actions: Compare | Opens the finder in compare mode for that domain | Site next to yours |
| Row actions: Backlinks | Opens `/backlinks/gap` for that competitor | Link opportunities |
| Row actions: Leave out | Unchooses the competitor (stays in the found list) | Stop watching |
| Competitor domain link | Opens its website | Look at it |
| Download report (This week / Earlier weeks) | Downloads the weekly written report as Markdown | Share |
| Change type buttons (All, New page, Changed, Removed) | Filter the changes | Focus |
| Show all N / Show fewer | Expands the list past 10 | Full list |
| Export CSV (changes) | Downloads the change events | Spreadsheet |

The watch reads public pages only, respects robots.txt and uses polite delays, up to 25 pages per competitor per visit. The first visit only sets a starting point. Reports are written by AI or by rules ("Written by AI" / "Rule-based").

- **Data comes from:** Weekly visits by our crawler to the competitors' public pages (saved in the database); AI for the written report; the competitor choice from Find Competitors.
- **Next step:** Act on changes (write better content), use Compare and Backlinks links, or adjust the choice.

---

### Website Traffic  (`/traffic`)
![Website Traffic](screenshots/traffic.png)
- **Where:** Sidebar: Site Performance > Website Traffic (rail: Traffic & Market > Traffic Analytics).
- **Purpose:** Real visitors from Google Analytics 4: visitors, visits, channels, countries and pages for the selected project's website only.
- **When to use it:** To see whether visitors grow and where they come from.
- **What you see:** First an **access checklist** (website, Google account, Analytics, Search Console) that must be complete. Then a header card (project, website link, "Access complete" and "Google Analytics 4" badges, Google account menu, date range picker, Insights, Refresh), then tabs Overview, Reports snapshot, Locations and events, Page views.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Google account menu | Switches the linked Google account and re-checks access (disabled with only one account) | Use the right account |
| Date range picker | Changes the period (today, 7, 28, 90, 365 days) and reloads | Time range |
| Insights | Opens a side panel with "Your stage and today's focus" | Suggested focus |
| Refresh | Reads Analytics again | Update |
| Overview tab | KPI cards (Active users, New users, Sessions, Engaged sessions, Engagement rate, Average engagement time, Event count, Page views) each with change versus the period before, charts per day and by channel; inner sub-tabs Overview, Acquisition, Pages, Audience | Main view |
| Acquisition: origin buttons | Filter source/medium rows by origin | Where visitors come from |
| Pages: By address / By title switch | Switch page list | Best pages |
| Audience: country filters (All, Top 5, Top 10, "At least" menu) | Filter countries | Where visitors live |
| Reports snapshot tab | Top pages, sessions by source/medium, first source, new vs returning, cities, key events, audiences | Compact summary |
| Locations and events / Page views tabs | Period tables by location, audience, event name, page address and title | Detail |
| Tables: search box, sortable headings | Filter and sort | Find rows |

- **Data comes from:** Google Analytics 4 through the linked Google account (read live; compared with the earlier period).
- **Next step:** Search & Visitor Insights for Search Console plus Analytics together, or fix weak landing pages.

---

### Search & Visitor Insights  (`/search-insights`)
![Search & Visitor Insights](screenshots/search-insights.png)
- **Where:** Sidebar: rail SEO > Tracking > Search & Visitor Insights (the classic sidebar lists no direct item).
- **Purpose:** What Google Search Console and Google Analytics 4 know about the site that a crawl and a rank tracker cannot see.
- **When to use it:** To find lost clicks, unseen pages and technical gaps.
- **What you see:** Tabs Overview, Pages, Searches, Visitors, Technical, Site files, and a freshness line with "Refresh now". Older tab names (search, analytics, together, speed) still open the right tab.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Refresh now | Re-reads Search Console and Analytics (runs in the background and the page updates) | Update |
| Overview | Performance tiles (clicks, impressions, average click rate, average position, selectable lines), Analytics visitors, "Did the AI changes move clicks?" (14 days before against 14 days after), what is not available and why | Big picture |
| Pages | Landing pages with engagement, Search Console pages, "Pages that show but are not clicked", "Indexed but unseen pages" | Page work list |
| Searches | "Searches you do not track yet", "Searches that show but are not clicked" | Keyword ideas |
| Visitors | New and returning visitors, cities, conversions and actions, phones against computers | Audience |
| Technical | Rich results Google found, "Which pages Google indexed, and why not", "Speed for real visitors" (Core Web Vitals from real Chrome users, 28 days) | Technical health |
| Site files | Sitemap, robots.txt, llms.txt (read from the website now); "Copy the XML for these pages"; "Create llms.txt and llms-full.txt" with Copy and Download | Fix site files |
| Row action Check | Reads that page of the website and lists what to fix (opens a window) | Quick page check |
| Row action Open | Opens the page in a new tab | Look at it |
| Row action Add keyword / Add all N to My Keywords | Puts the search into My Keywords | Track it |
| Table search, CSV | Filter, download | Spreadsheet |

- **Data comes from:** Google Search Console (clicks, impressions, sitemaps, indexing, rich results); Google Analytics 4 (visitors, landing pages); Chrome user experience data (speed); the website itself (sitemap, robots, llms.txt); AI for llms.txt.
- **Next step:** Page Indexing for unindexed pages, My Keywords for the new searches, Website Audit for technical fixes.

---

### Page X-Ray and Compare Domains  (`/page-xray`, `/compare-domains`)
These two addresses have no screen of their own. `/page-xray` opens the **Page X-Ray tab** of Website Audit & X-Ray (see above). `/compare-domains` opens Find Competitors (the gap and compare ideas are in its Competitors and Traffic tabs). Screenshots: use `screenshots/website-audit.png` and `screenshots/competitor-finder.png`.
