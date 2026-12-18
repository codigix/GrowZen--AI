# Part 4: Link building

## Link building journey

Think of link building as four steps that feed each other.

1. **Our backlink crawler collects links.** A separate crawler server reads the web and records which websites link to yours (and to your competitors). The platform copies what it found into your project. This happens on a schedule ("Sync automatically") or when you press **Find backlinks now** / **Sync now**.
2. **The Backlinks hub shows them.** The `/backlinks/*` pages turn those raw links into an overview, a network graph, a link list, anchors, referring domains, DR, pages, outbound links, and a competitor gap with ready-made link opportunities.
3. **Audit and Checker clean them.** The **Backlink Audit** judges every linking site (Toxic / Potentially toxic / Non-toxic) so you can whitelist, ask for removal, or disavow. The **Backlink Checker** opens the linking pages live to confirm the link is really there, follow or nofollow, and whether your own page loads.
4. **Outreach and citations earn new ones.** **Link opportunities** and **Outreach** help you ask sites for links (email written by AI, sent only when you press Send). **Local Citations & NAP** keeps your business name, address and phone identical on listing sites. When a new link goes live the crawler confirms it, and the cycle starts again.

Sidebar section for all pages below: **Link Building** (Backlinks, Backlink Audit, Backlink Checker, Outreach). Local Citations & NAP sits in **Local SEO & Maps**.

Routing notes (from `App.jsx`):
- `/backlinks` redirects to `/backlinks/overview`. `/backlinks/audit` redirects to `/backlink-audit`.
- An unknown `/backlinks/<anything>` redirects to `/backlinks/links`.
- `/backlink-intelligence` and `/backlink-intelligence/:tab` are an **old page that no longer exists**. It only redirects: `gap` goes to `/backlinks/opportunities`; `targets`, `bot`, `collect` go to `/backlinks/sites`; `explorer`, `report`, `overview`, `seed` and anything else go to `/backlinks/links`.
- `/off-page-seo` and `/off-page-seo/:tab` is one page with two tabs (`citations`, `outreach`). The old tab `backlinks` redirects to `/backlinks/links`.
- Every `/backlinks/*` page shows the same tab strip across the top: Overview, Network graph, Backlinks, Anchors, Referring domains, DR, Indexed pages, Outbound domains, and **Bulk analysis** (a link to `/backlink-checker`). The views Authority score, Countries, Backlink types, Link attributes, Link opportunities, Competitor gap and Tracked sites are reached from links on other pages (not shown as tabs).
- Most hub pages need the project to have a website saved. If not, they say "Add the project's website first".

---

### Backlinks Overview  (`/backlinks/overview`)
![Backlinks Overview](screenshots/backlinks-overview.png)
- **Where:** Link Building > Backlinks (first tab, "Overview"; the sidebar item itself opens `/backlinks/links`).
- **Purpose:** One-page health report of every link that points to your website: how many sites link to you, how strong your site looks, and how the numbers moved.
- **When to use it:** To get the big picture before a client call, or to spot anything unusual (a drop in links, risky sites, too many keyword anchors).
- **What you see:** (1) Heading "Backlinks: yourdomain.com" plus "Live Update: N backlinks found today". (2) Toolbar: time filter (All time / Last 1 year), Compare competitors, Export to CSV, Export to PDF. (3) A strip of six figures: Referring Domains, Backlinks, Visits from backlinks (or Monthly Visits), Organic Traffic, Outbound Domains, Overall Toxicity Score. (4) Authority Score card with radar chart, Authority Score Trend, Network Graph preview. (5) Two growth charts (Referring domains, Backlinks by month). (6) Cards: Referring domains by country, Backlink types, Link attributes. (7) Top anchor texts and Top referring domains tables. (8) New and lost domains / backlinks bar charts. (9) Categories of referring domains and Referring domains by Authority. (10) TLD distribution and Top pages. (11) Link profile distribution (domains / IPs / subnets) and Similar profiles. (12) A grey note that every figure counts links our own crawler found.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Show: All time / Last 1 year | Re-draws every card using all history or only the last 12 months | Compare long-term vs recent growth (reads the same overview data, year version loaded on demand) |
| Compare competitors | Opens a window with the "You" chip and 4 boxes for competitor domains (suggestions come from your tracked competitors). **Compare** puts the page into compare mode; **Stop comparing** / **Cancel** closes it | Put your link profile beside up to 4 competitors. Authority and referring domains come from Moz, visits from Similarweb, links from our crawler |
| Compare mode: Edit competitors / Stop comparing | Re-opens the window or returns to the normal overview | Change the rivals |
| Compare mode: legend checkboxes (under the referring-domains line chart) | Hide or show that site's line | Keep the chart readable |
| Compare mode: Go to Backlink Gap | Opens `/backlinks/gap` | Turn the comparison into link targets |
| Export to CSV | Downloads the figures, top anchors and top referring domains as a CSV | Sharing numbers with a client |
| Export to PDF | Opens the browser print dialog | Save the page as PDF |
| "N backlinks" in Live Update | Opens `/backlinks/links?tab=new` | See the links found today |
| Referring Domains figure / "N new in 30 days" | Opens `/backlinks/domains` (or the same filtered to new) | Drill into domains |
| Backlinks figure / "N lost" | Opens `/backlinks/links` (or filtered to lost) | Drill into links |
| Visits from backlinks / Monthly Visits | Opens `/traffic` | Visits that came from other sites (Google Analytics) or an estimate (Similarweb) |
| Organic Traffic (arrow) | Opens a dropdown of Google clicks by country; each country opens `/organic-rankings?country=...`. The label links to `/organic-rankings`. If Search Console is not connected it shows "connect Search Console" linking to `/backlink-audit` | See Google clicks (Search Console, 28 days) |
| Outbound Domains | Opens `/backlinks/outbound` | See who you link to |
| Overall Toxicity Score (arrow) | Opens a small panel with Toxic / Potentially toxic / Non-toxic counts (each links to `/backlink-audit?tab=audit`) and **Open Backlink Audit** | Quick risk reading. Shows "Set up Backlink Audit" until the audit has a result |
| Authority Score title, number, verdict, **View full report**, Authority Score Trend title / "View full report" | Open `/backlinks/authority` | Full score report |
| Network Graph title / **View full report** / "Backlink audit" link | Opens `/backlinks/graph` or `/backlink-audit` | See the picture; the badge (Good / Needs attention / Dangerous) follows the audit result |
| Referring domains and Backlinks chart titles | Open `/backlinks/domains` and `/backlinks/links` | Details behind the charts |
| Country rows / "View full report" | Row opens Referring domains searched by that country ending (.in, .uk); link opens `/backlinks/countries` | Where linking sites are |
| Backlink types / Link attributes titles and "View full report" | Open `/backlinks/types` and `/backlinks/attributes`. Each attribute name (Follow, Nofollow, Sponsored, UGC) opens the link list filtered to it | Link mix |
| Top anchor text name | Opens the link list searched for that text; "View full report" opens `/backlinks/anchors` | Anchor profile |
| Top referring domain name / its backlink number | Name opens the site; number opens the link list for that domain; "View full report" opens `/backlinks/domains` | Strongest sites |
| New/Lost checkboxes and bars | Hide or show bars; clicking a "new" bar opens domains for that month (or live links); a "lost" bar opens the lost list | Spot spikes and losses |
| Category bars, Authority bands | Open Referring domains filtered to that category or DA range | Segment the sites |
| Top pages: URL, counts, **View full report** | URL opens the page; counts open the link list for that URL; button opens `/backlinks/pages` | Most linked pages |
| Similar profiles: site name | Opens that site | Sites that share your linking sites |

- **Data comes from:** Our backlink crawler (links, domains, anchors, DNS/IP data); Moz (via Apify/other key) for Authority/DA; Similarweb for estimated visits; Google Search Console for organic clicks; Google Analytics for "Visits from backlinks"; your own pages (read live) for outbound domains; the Backlink Audit for the toxicity badge; the database for the daily Authority Score history.
- **Next step:** Open the link list or referring domains for detail, then Backlink Audit if toxicity is Medium/High.

---

### Network graph  (`/backlinks/graph`)
![Network graph](screenshots/backlinks-graph.png)
- **Where:** Link Building > Backlinks > tab "Network graph".
- **Purpose:** Draws the websites that link to you as dots around your site: bigger dot = more links, colour = kind of site, risk or authority.
- **When to use it:** To spot suspicious clusters of low-quality sites, or to explain your link profile visually.
- **What you see:** Five figure tiles; a verdict box (Good / Needs attention / Dangerous) with reasons; "Top categories" bars; the Network graph with a "Colour by" dropdown, zoom buttons, legend; a side panel listing sites (most links first) with a search box, or the details of a picked site.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Strong sites tile | Colours the graph by authority | See strongest sites |
| Judged useful tile | Colours the graph by risk | See useful vs risky |
| Judged risky tile | Colours by risk | Find risky sites first |
| Category bars | Opens Referring domains filtered to that category | Drill in |
| Colour by (Kind of site / Risk / Authority) | Re-colours the dots and legend | Different views of the same sites |
| Zoom in / Zoom out / Reset | Scales the drawing | Read crowded graphs |
| A dot, or a site in the list | Shows that site's detail (links to you, authority, risk, judged, share of links) | Inspect one site |
| Find a site or a kind of site | Filters the list | Locate a site |
| Open the site | Opens the site in a new tab | Look at it |
| See its links | Opens the link list searched for that domain | See its exact links |
| Back to the list | Returns to the list | Pick another |

- **Data comes from:** Our crawler's linking sites (top by link count), the "useful/risky" judgement from our AI/risk reading, Moz authority where available.
- **Next step:** Risky sites go to the Backlink Audit; interesting sites to the link list.

---

### Backlinks (link list)  (`/backlinks/links`)
![Backlinks](screenshots/backlinks-links.png)
- **Where:** Link Building > Backlinks (the sidebar item opens this page).
- **Purpose:** Every link to your website that the crawler found, one by one or grouped by referring site, with status, anchor, follow type and authority.
- **When to use it:** For day-to-day link work: find new links, check lost ones, export lists.
- **What you see:** Header with domain and period filter; quick views (All / Best / Top New / Lost and Vital); seven stat tiles (Total Backlinks, Domain Rating, Referring Domains, Domain-wide Links, Page-level Links, Follow Links, Nofollow Links); a sync bar; tabs By Page, By Referring Domain, All Backlinks, New, Lost, Expired, Broken with counts; filters; the table with a pager.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Get Authority Score for N sites (only if Moz is set up and some are missing) | Fetches DA/PA/Spam for linking sites | Fill authority numbers |
| First seen in (period select) | Filters to links first found in that period | Focus on recent links |
| Export to PDF | Browser print | PDF copy |
| Export to CSV | Downloads every row matching the filters (in pages of 200) | Spreadsheets |
| Quick views All / Best / Top New / Lost and Vital | Switch the list (follow links, recent links, lost links worth restoring) | Fast presets |
| Stat tiles Total Backlinks / Referring Domains / Domain-wide / Page-level | Jump to the matching tab; Domain Rating and Follow/Nofollow tiles open `/backlinks/reports` and `/backlinks/attributes` | Navigate |
| Sync now | Starts the crawler read for this project | Bring in new links |
| Auto-update every hour switch | Turns hourly automatic reading on or off | Keep list fresh |
| Tabs By Page / By Referring Domain / All Backlinks / New / Lost / Expired / Broken | Change which links show and whether grouped | Work queues |
| Search box | Filters by referring domain, URL or anchor text | Find a link |
| Link Scope, Link Type, Link Attribute, Authority Score selects | Filter | Narrow the list |
| More Filters | Shows Category, Anchor type, Useful or not | Extra filters |
| Group icon / one-row icon | Switch grouped-by-domain or one row per link | View preference |
| Row checkbox / select-all | Select links | Bulk actions |
| Check status (with selection) | Opens the Backlink Checker with those pages queued | Confirm the links live |
| Export selected / Clear | CSV of selected; clear selection | Partial export |
| Per-row refresh icon | Opens the linking page now and updates the status (with a message; "The link is there / gone" buttons if the site blocks automatic checks) | Verify one link |
| Per-row open icon | Opens the linking page | Look at it |
| Per-row three-dot menu | Open the linking page, open your target page, copy the linking address, "More about domain" | Quick actions |
| Arrow beside a domain (grouped view) | Expands to show its linking URLs and anchor texts; "View all N linking URLs" switches to the one-row view | See details |
| Anchor/target URL links | Open the page | Inspect |
| "See them in Referring Domains" (note about directories) | Opens `/backlinks/domains?ref=1` | Directories are counted as domains only |
| Page-size select and pager | Change rows per page | Navigation |

- **Data comes from:** Our crawler (links, status, anchors); linking pages read live in small batches (language, mobile-friendly, external/internal link counts); Moz for authority; the Backlink Checker for status updates.
- **Next step:** Backlink Checker or Backlink Audit for problem links.

---

### Anchors  (`/backlinks/anchors`)
![Anchors](screenshots/backlinks-anchors.png)
- **Where:** Link Building > Backlinks > tab "Anchors".
- **Purpose:** Shows the words other sites use when linking to you and whether the mix looks natural or over-optimised.
- **When to use it:** To check for too many keyword ("money") anchors, which can look bought.
- **What you see:** Four figure cards; a Healthy / Watch / High verdict bar; "Top anchors" word cloud; "Kinds of anchor text" bar and list; the Anchors table with kind filter chips and a "New this month" toggle.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| "Keyword (money) anchors" card | Opens the link list filtered to keyword anchors | See those links |
| Words in the cloud | Open the link list filtered to that exact anchor | See the links |
| Kind bars and rows | Open the link list filtered to that anchor kind | Review a kind |
| Kind chips (All kinds, Brand, Web address, ...) | Filter the table | Focus |
| New this month checkbox | Only anchors first seen in 30 days | Recent anchors |
| Filter box | Searches anchor text | Find an anchor |
| Column headers | Sort | Order |
| Anchor, Kind, Backlinks, Domains links | Open the link list for that anchor, kind, or domains using it | Drill in |
| Export CSV | Downloads the table | Spreadsheet |

- **Data comes from:** Our crawler (anchor text and its classification into Brand, Web address, Keyword, Generic, Brand + words, Natural, No text, Other).
- **Next step:** Link list for specific links; Backlink Audit for risky ones.

---

### Referring domains  (`/backlinks/domains`)
![Referring domains](screenshots/backlinks-domains.png)
- **Where:** Link Building > Backlinks > tab "Referring domains" (also linked from many cards).
- **Purpose:** The websites that link to you, with link counts, kind of site, status of their links and whether they help or hurt.
- **When to use it:** To find your best linking sites, new sites, and sites that dropped your link.
- **What you see:** Six clickable tiles; "New and Lost Referring Domains" weekly bar chart; a filter toolbar; a state-filter row (All domains, With live links, With new links, With broken target, With lost links, Page unavailable); the domains table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Tiles (Referring domains, Active, New last 30 days, Lost, With a follow link) | Apply or remove that filter | Quick filters |
| Chart range select | Last 3 / 6 / 12 months, All time | Time range |
| New / Lost checkboxes; a bar | Hide or show; clicking a bar lists just those domains in the table | See who joined or left in a week |
| Get / Refresh DA, PA and Spam (if Moz is set up) | Fetches authority for sites without it | Fill authority |
| Search, Status, Follow type, Referral only, Useful or not, Sort | Filter and sort | Narrow list. "Referral only" = directories and bookmarking sites |
| Filter badges with × / Clear filters | Remove filters | Reset |
| Export CSV | Downloads domains shown | Spreadsheet |
| A row | Expands to show the linking pages of that site (title, URL, anchor, target, follow, first/last seen, language, mobile) | Inspect |
| Domain name / open icon | Opens the site | Look at it |
| Link icon | Opens the link list searched for that domain | See its links |
| Pager | Next pages | Navigation |

- **Data comes from:** Our crawler; Moz/Apify for AS/DA/PA/Spam; DNS lookup for country and IP; the site's pages read live when a row is opened.
- **Next step:** Link list, or Backlink Audit for risky domains.

---

### DR (Domain Rating)  (`/backlinks/dr`)
![DR](screenshots/backlinks-dr.png)
- **Where:** Link Building > Backlinks > tab "DR".
- **Purpose:** Shows the Domain Rating our crawler gives each linking site, checked against Moz Domain Authority and against link counts, so you can see where sources disagree.
- **When to use it:** To verify data quality or find strong (DR 50+) sites.
- **What you see:** "Overview" back link; five figure cards (linking sites, rated by crawler, average DR, strong sites, link counts that match); "Sites by DR" bands; a "Cross-check" card; a filtered table (Website, DR, Domain Authority, Gap, Links (our list), Links (crawler), Link check).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Overview | Opens `/backlinks/overview` | Go back |
| Filter chips (All, Link count differs, DR and DA far apart, Not rated) | Filter the table | Find disagreements |
| Download CSV | Downloads the table | Spreadsheet |
| Website name | Opens Referring domains searched for it | See its links |
| Pager | Pages | Navigation |

- **Data comes from:** Our crawler (DR and link counts); Moz via a key (DA). It shows "—" where the crawler has no rating; nothing is estimated. Uses the 300 sites with most links.
- **Next step:** Referring domains or Backlink Audit.

---

### Indexed pages  (`/backlinks/pages`)
![Indexed pages](screenshots/backlinks-pages.png)
- **Where:** Link Building > Backlinks > tab "Indexed pages".
- **Purpose:** Lists the pages of your own site, how many links each page has, and which pages are broken, so lost link value can be fixed.
- **When to use it:** To find broken pages that still have backlinks (redirect them) or pages with no links.
- **What you see:** Five tiles (Pages of your site, With backlinks, Without backlinks, Broken pages, Backlinks in all); a warning when broken pages still have links; the "Indexed pages" table with filter chips, search, and a **TXT** download. Shows "Reading your pages, one by one... about 20 seconds" while loading.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Tiles | Filter the table (all, linked, orphan, broken) | Quick filters |
| TXT button | Downloads the pages currently shown (filter applies) as a text file, one address per line. Disabled when nothing shown | Feed a list to other tools |
| Chips All / With backlinks / No backlinks / Broken | Filter | Same |
| Filter box | Searches URL or title | Find a page |
| Column headers | Sort | Order |
| Page URL | Opens the page in a new tab | Check it |
| Export CSV | Downloads rows | Spreadsheet |

- **Data comes from:** Your own pages (read live now), the crawler's links per page, and the last Website Audit scan.
- **Next step:** Redirect broken pages (Website Audit / your CMS).

---

### Outbound domains  (`/backlinks/outbound`)
![Outbound domains](screenshots/backlinks-outbound.png)
- **Where:** Link Building > Backlinks > tab "Outbound domains".
- **Purpose:** Shows which other websites your own pages link to and whether those links pass your value (follow) or not (nofollow).
- **When to use it:** To check you only send follow links to sites you trust.
- **What you see:** Four tiles; a note naming the site you link to most; the table (Website, Pages linking, Links, Follow, Nofollow, Example anchor).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Tiles Outbound domains / Follow links out / Nofollow links out | Filter All / Follow / Nofollow | Focus |
| Chips (All, Gets a follow link, Nofollow only) | Filter | Same |
| Filter box | Searches domain or anchor | Find |
| Website name | Opens the site | Check it |
| Export CSV | Downloads | Spreadsheet |

- **Data comes from:** Your own pages, read live.
- **Next step:** Change links on your site (CMS) if needed.

---

### Authority score  (`/backlinks/authority`)
![Authority score](screenshots/backlinks-authority.png)
- **Where:** Reached from the Overview (Authority Score cards), not a tab.
- **Purpose:** Explains your 0-100 Authority Score and what it is made of.
- **When to use it:** To find what to improve first.
- **What you see:** Overview back link; the score with change and verdict; Domain Authority, referring domains, ranking keywords, spam score; "History" chart (one reading a day); "What it is made of" (Link power, Organic traffic, Natural profile); "Authority of the sites that link to you" bands.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Overview | Opens `/backlinks/overview` | Go back |
| Authority band label | Opens Referring domains filtered to that DA range | See those sites |

- **Data comes from:** Moz (Domain Authority, spam), our crawler, Search Console (organic clicks), and our own daily score reading stored in the database (history builds from first use).
- **Next step:** Improve the weakest part: earn links, grow traffic, or clean toxic ones.

---

### Referring domains by country  (`/backlinks/countries`)
![Referring domains by country](screenshots/backlinks-countries.png)
- **Where:** Reached from the Overview "Referring domains by country" card.
- **Purpose:** Groups linking sites by the country ending of their address (.in, .uk). General endings like .com count as Other.
- **When to use it:** For local SEO: are your links from the right country?
- **What you see:** A table: Country, Referring domains, Share, Backlinks, Follow, Avg. authority; pager; Export CSV.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Country name | Opens Referring domains searched by that ending | See those sites |
| Export CSV | Downloads | Spreadsheet |
| Overview | Back to overview | Go back |

- **Data comes from:** Our crawler's linking sites (top 300 by links) and Moz authority.
- **Next step:** Referring domains.

---

### Backlink types  (`/backlinks/types`)
![Backlink types](screenshots/backlinks-types.png)
- **Where:** Reached from the Overview "Backlink types" card.
- **Purpose:** Splits links into Text, Web address, or No text (image/icon) and lists them.
- **When to use it:** To see what your links are made of.
- **What you see:** A donut with the split; a "The links" card with a segmented filter, table (Source URL, Target URL, Type, Attr., Authority, First seen) of the 200 newest live links, and "Open the full Backlinks list".
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Type name in the donut list / segmented buttons | Filter the table | Focus |
| Source URL | Opens the page | Check |
| Export CSV | Downloads shown links | Spreadsheet |
| Open the full Backlinks list | `/backlinks/links` | Full list |

- **Data comes from:** Our crawler.
- **Next step:** Backlinks list.

---

### Link attributes  (`/backlinks/attributes`)
![Link attributes](screenshots/backlinks-attributes.png)
- **Where:** Reached from the Overview "Link attributes" card or the Backlinks tiles.
- **Purpose:** Shows how links are marked: Follow, Nofollow, Sponsored, UGC.
- **When to use it:** To check you have a natural mix (some nofollow is normal).
- **What you see:** Total live backlinks; bars per attribute; same "The links" table as Backlink types.
- **Clicks:** Same as Backlink types (attribute name and segmented buttons filter; Source URL opens page; Export CSV; Open the full Backlinks list).
- **Data comes from:** Our crawler.
- **Next step:** Backlinks list.

---

### Link opportunities  (`/backlinks/opportunities`)
![Link opportunities](screenshots/backlinks-opportunities.png)
- **Where:** Link Building (no sidebar item of its own; opened from "Find sites to contact", Backlink Audit "Start outreach", and the Growth plan). Compare: Competitor gap.
- **Purpose:** Gives you three ways to earn links: ask sites that link to competitors, publish on platforms yourself, or pitch editors and directories.
- **When to use it:** When you want a to-do list of places to get links, best first.
- **What you see:** Three big cards (1 Ask sites for a link, 2 Publish on platforms, 3 Editors and directories) that act as tabs. Under 1: competitors line, a hint about sites linking to 2+ competitors, a pipeline card (To do / In progress / Got the link / Skipped with filters and table), and "Find more sites to email". Under 2 and 3: a platform table; under 3 also an AI suggestion card.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Card 1 / 2 / 3 | Switches the mode | Choose the method |
| Manage competitors | Opens `/competitor-finder` | Add competitors |
| Stage buttons (To do, In progress, Got the link, Skipped) | Show that list | Work queue |
| Priority buttons High/Medium/Low | Filter | Best first |
| Method buttons (Post it yourself / Submit a listing / Email them) | Filter by way to earn it | Choose effort |
| Category select, Search | Filter | Narrow |
| Export CSV | Downloads the list (up to 200 loaded) | Spreadsheet |
| Status select on a row | Saves To do / Planned / Contacted / Got the link / Skipped to your plan | Track progress |
| Ask for a link | Opens the advice window (see below) | Get steps and email |
| Contact page / Post here / Submit page | Finds and opens the right page on that site (uses the site's pages) | Act |
| Open icon | Opens the linking page of the competitor | See the link |
| Growth Plan link | Opens `/growth#issues` | Best ones also become tasks |
| Find platforms and emails for me | Runs searches, opens found sites and reads published emails (about a minute) | Build a prospect list |
| Checkbox + Write and send emails to N chosen | Opens a bulk window: AI writes one email each, you edit, **Send N emails** (max 10) | Outreach in bulk |
| Email / Open icons in found table | Adds site to plan and opens advice; opens the site | Act |
| Site box + Add and write the email | Adds a site you found and opens advice | Add your own prospects |
| Search icon in the searches table | Runs that Google search in a new tab | Find sites by hand |
| Platforms table: Post here/Submit page, Guide, Add to plan / Add to Outreach, status select, group pills, SEO priority toggle, Search | Open the sign-up page; open advice; save to plan; change status; filter | Platform work |
| Continue in Outreach | Opens `/off-page-seo/outreach` | Editors/directories are tracked there |
| Suggest places / Suggest again (mode 3) | Asks AI for sites that fit your business | New ideas |
| AI table Add (+), Guide (book), Open | Add to plan; open advice; open site | Use a suggestion |

  **Advice window** (opened by Ask for a link / Guide): shows what the site is, effort, steps, and an **Email this site** panel. Buttons: Find email / Search again (looks for published addresses), Write the email for me (choose Post my link for me / Guest article / Add me to your list / Link my mention, then **Write the email**: AI, or a template if AI is not set up), **Send email** (asks to confirm; only sends when pressed; max 25 a day across the platform), They replied / Not replied, **Check the link** (opens the page you paste and looks for your link), Add to my plan, I contacted them, I got the link, Not for us, Write the advice again.
- **Data comes from:** Our crawler (competitor links), the database (your plan, sent emails, replies), AI for advice/emails/suggestions, Google searches opened by you, the site's own contact pages, and your platform mail account for sending.
- **Next step:** Outreach to track replies; Competitor gap for deeper comparison.

---

### Competitor gap  (`/backlinks/gap`)
![Competitor gap](screenshots/backlinks-gap.png)
- **Where:** Link Building (reached from Competitor Watch, the Overview compare mode, and Link opportunities; no sidebar item).
- **Purpose:** Pick a competitor and see the sites and pages that link to them but not to you.
- **When to use it:** To find where competitors earned links that you can ask for.
- **What you see:** A bar with your site, a "Compare with" select, four mini figures (sites to ask, pages, link both, only you) and Refresh; "Competitors targeted on the crawler" table; the gap card with two tabs (Websites to get links from, Pages that link to them); a "Showing N of total" footer.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Compare with | Choose one competitor or all | Narrow the gap |
| Refresh | Asks the crawler for a fresh answer | Newest data |
| A row in the competitors table | Compares with that competitor | Select |
| View links | Opens a window "Who links to <competitor>" with Referring domains / Backlinks toggle, search, group-by-domain, Previous/Next | Inspect competitor links |
| Tabs Websites / Pages | Switch lists | Two views |
| Linked by 2+ competitors | Shows only the strongest signals | Priorities |
| Search, Export CSV | Filter; download (up to 500 loaded) | Spreadsheet |
| Open icon | Opens the site or example page | Look |
| Add to link plan (+) | Saves the site as Planned in Link opportunities | Start outreach |
| Show next N | Loads the next batch | More rows |
| Details (warning) | Opens crawler coverage warnings | Know data is partial |

- **Data comes from:** Our backlink crawler (competitor and your links, with a stored last answer); the database for the plan.
- **Next step:** Link opportunities / Outreach.

---

### Tracked sites and sync  (`/backlinks/sites`)
![Tracked sites and sync](screenshots/backlinks-sites.png)
- **Where:** Reached from "Tracked sites" in the hub summary; no sidebar item.
- **Purpose:** Controls which websites the crawler collects links for and how often they are copied into the project.
- **When to use it:** When setting up a new project, or if links look out of date.
- **What you see:** A "Crawler sync" card (status badge, Sync automatically, Every, Sync now, last sync stats, crawler status); a "Tracked domains" card with Add form and list.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Sync automatically checkbox | Turns scheduled sync on or off | Automation |
| Every (15 min to 24 h) | Sets interval | Frequency |
| Sync now | Starts a sync | Bring in links |
| Domain + Competitor checkbox + Add | Adds a tracked domain | Track a competitor |
| Add my website and saved competitors | Adds your site and saved competitors | Quick setup |
| Trash icon | Asks for confirmation, then stops tracking (links already found stay) | Clean up |

- **Data comes from:** Our crawler server (needs CRAWLER_URL and CRAWLER_API_KEY in backend settings) and the database.
- **Next step:** Backlinks list.

---

### Backlink Audit  (`/backlink-audit`)
![Backlink Audit](screenshots/backlink-audit.png)
- **Where:** Link Building > Backlink Audit.
- **Purpose:** Finds links that can hurt your site and helps you decide for each linking site: keep, ask for removal, or disavow.
- **When to use it:** Monthly, or after a drop in traffic, or when the Overall Toxicity Score is Medium/High.
- **What you see:** Top row: title, domain, risk chip (if High/Medium), "Updated" date, **Rerun campaign**, **Integrations** (n/2), **Export to PDF**. Then seven tabs: Overview, Audit, Remove, Disavow, Lost & Found, Target Pages, About. Above Overview and Audit tabs, a scrolling strip of **insight cards** (problems first, then set-up steps).
- **Clicks (page level and insight strip):**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Rerun campaign | Asks the crawler to look for backlinks again | Refresh data |
| Risk chip | Opens the Audit tab on toxic sites | Review toxic ones |
| Integrations | Opens `/connections` | Connect Search Console / Analytics |
| Export to PDF | Browser print | PDF |
| Tabs | Switch tab (counts shown) | Navigate |
| Insight strip arrows | Scroll the cards | Browse |
| Card Rerun campaign / Clean up profile / Review toxic domains / Review backlinks / Recover domains / Fix pages / Judge sites | Rerun; open Audit on toxic; open the matching tab; judge 15 linking sites with the risk reading (press again for more) | Fix what matters first |
| Connect GSC / Check property / Manage | Opens a window to sign in with Google, Check again, Open Search Console, All connections (`/google-integrations`) | Organic traffic data |
| Add / Edit categories | Opens a theme checklist (Save, Clear all, Restore default, then **Judge sites**) | Tell the audit your topics |
| Connect / Manage Google Analytics | Same Google window | Traffic data |
| Upload CSV | Opens a window: Choose CSV file, **Import N links** (up to 5,000; long files in background with progress) | Add links from another tool |
| Connect email / Manage mailbox | Window to save your reply address and send a test email | Send removal requests from the tool (max 25 a day) |
| Schedule rerun / Change schedule | Window: every 6 h / 12 h / day; Save schedule; Turn off | Keep data fresh |
| Start outreach | Opens `/backlinks/opportunities` | Build links |
| See the links (audit item cards) | Opens `/backlinks/links` | Inspect |

- **Data comes from:** Our crawler (links), AI/risk reading (toxicity per site), Moz spam score, Search Console and Analytics (your Google sign-in), your uploaded CSV, the database (your decisions), and the platform mail account.
- **Next step:** Work through Audit, then Remove, then Disavow.

#### Backlink Audit: Overview tab  (`/backlink-audit?tab=overview`)
![Backlink Audit Overview](screenshots/backlink-audit-tab-overview.png)
- **Where:** Backlink Audit > Overview (default).
- **Purpose:** Summary of risk, progress and breakdowns.
- **When to use it:** First stop each time.
- **What you see:** Overall Toxicity Score (High/Medium/Low) with a toxic-share bar and a gauge; counts of toxic / potentially toxic / non-toxic domains; Referring Domains and Analyzed Backlinks (New / Broken / Lost); Authority Score; a chart with views Profile Dynamic, New & Lost Domains, Domains by Toxicity Score (Last 3M / 12M); three cards (Backlinks to Review, Backlink Removal Requests, Items to Disavow); the full referring-domains table; breakdowns (categories, authority, anchor types, target URLs with errors, link attributes, link types).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Toxic / Potential / Non-toxic boxes and bar segments, chart bars | Open the Audit tab filtered to that band | Review them |
| "N toxic sites need a decision" | Opens Audit on toxic | Decide |
| New / Broken / Lost numbers | Open Audit or Lost & Found for that kind | Drill in |
| View trend | Opens `/backlinks/authority` | Score history |
| View selector, Last 3M/12M, legend buttons | Change the chart; hide/show bands | Explore |
| View full report | Opens the Audit tab | Full list |
| Review ... sites / Go to Remove / Go to Disavow | Open the matching tab | Next step |
| Referring domains table: search, filters (toxicity, status, category), Export CSV, sort, domain name (opens its links in Audit), Whitelist shield, Remove paper-plane, Disavow ban, Undo | Whitelist keeps it; Remove adds it to the removal list; Disavow adds it to the disavow list; Undo returns it to review | Decide per site |
| Breakdown "View full" links and bars | Open the audit list filtered to that item | Drill in |

- **Data comes from:** Same as the Backlink Audit above (crawler, risk reading, Moz).
- **Next step:** Audit tab.

#### Backlink Audit: Audit tab  (`/backlink-audit?tab=audit`)
![Backlink Audit Audit tab](screenshots/backlink-audit-tab-audit.png)
- **Where:** Backlink Audit > Audit.
- **Purpose:** The working list of links to review.
- **When to use it:** To whitelist, remove or disavow sites.
- **What you see:** Chips For review / Whitelist / All links with counts; "How to fix" steps; insight tiles grouped by warning signs (link networks, harmful environment, etc.); toolbar; the table (Page title, Source URL, Target URL, anchor, AS, TS, actions).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Chips | Switch list | Focus |
| How to fix / Hide insights | Shows steps / hides tiles | Help |
| Insight tile chips | Show only links with that warning sign | Review a pattern |
| Group by Domain / URL | Change grouping | View |
| Search + "search in" select | Filter by URL, target, title, anchor, comment | Find |
| New, Target URL error | Filters | Focus |
| Whitelist / Remove / Disavow (toolbar, for selected) | Saves decision for chosen sites | Bulk |
| Export to CSV | Downloads rows | Spreadsheet |
| Date / AS / TS headers | Sort | Order |
| Arrow beside a domain | Expands its links | Detail |
| TS pill | Explains the score and the toxic markers found | Understand |
| Row Whitelist / Remove / Disavow / Undo | Per-site decision | Decide |
| Comment | Writes a note on the site | Memory |
| Copy / open icons on URLs | Copy or open | Inspect |

- **Data comes from:** Crawler, risk reading, your decisions in the database.
- **Next step:** Remove or Disavow tab.

#### Backlink Audit: Remove tab  (`/backlink-audit?tab=remove`)
![Backlink Audit Remove](screenshots/backlink-audit-tab-remove.png)
- **Where:** Backlink Audit > Remove.
- **Purpose:** Ask site owners to take links down, and track answers ("ask first, disavow last").
- **When to use it:** After pressing Remove on a site.
- **What you see:** Removal progress (To contact, Not replied, Replied, Removed); the removal-requests table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Stage buttons | Filter by stage | Focus |
| Connect your email to send from here | Opens the mailbox window | Enable sending |
| Search, Order, Export to CSV | Filter, sort, download | Manage |
| Status select | Updates the stage | Track |
| Send email | Opens a window: finds the site's public contact addresses, you edit subject and message, **Send email**; moves the site to "Not replied" | Ask for removal |
| Write email | Opens your mail app with the message ready | Use your own mail |
| Copy | Copies the message | Paste elsewhere |
| Disavow | Moves it to the disavow list | Site did not answer |
| Undo arrow | Back to review | Mistake |
| Review toxic sites (empty state) | Audit tab on toxic | Start |

- **Data comes from:** Database (your decisions), the site's public contact pages, the platform mail account.
- **Next step:** Disavow for sites that did not answer.

#### Backlink Audit: Disavow tab  (`/backlink-audit?tab=disavow`)
![Backlink Audit Disavow](screenshots/backlink-audit-tab-disavow.png)
- **Where:** Backlink Audit > Disavow.
- **Purpose:** Build the disavow file for Google.
- **When to use it:** For links that could not be removed.
- **What you see:** Three steps (Build the list, Export and upload, Confirm); four figures; the list table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Import disavow file | Choose a .txt file; adds its domains | Bring an existing list |
| Export to TXT | Downloads `disavow-<domain>.txt` (one `domain:` line per site) | Upload to Google's Disavow tool |
| I uploaded it (N) | Marks waiting sites as disavowed (we cannot see Google's side) | Record progress |
| Figure tiles "Not uploaded yet" / "Disavowed" | Filter | Focus |
| Search, Export to CSV | Filter, download | Manage |
| Remove (row) | Takes the site off the list | Undo |

- **Data comes from:** Database and your uploads; the file itself goes to Google by you.
- **Next step:** Upload in Google Search Console; Google can take weeks.

#### Backlink Audit: Lost & Found tab  (`/backlink-audit?tab=lost`)
![Backlink Audit Lost and Found](screenshots/backlink-audit-tab-lost.png)
- **Where:** Backlink Audit > Lost & Found.
- **Purpose:** New, Broken (point to a page of yours that does not load) and Lost links.
- **When to use it:** To recover lost links or fix broken targets.
- **What you see:** Period select; three tiles (New, Broken, Lost); a bar chart of domains per day; the same working table as the Audit tab.
- **Clicks:** Tiles switch New / Broken / Lost; "Show links of" sets the period; chart legend buttons hide series; 30/60/90 days buttons; the table works as in the Audit tab.
- **Data comes from:** Crawler.
- **Next step:** Fix pages, contact sites, or recheck in the Backlink Checker.

#### Backlink Audit: Target Pages tab  (`/backlink-audit?tab=pages`)
![Backlink Audit Target Pages](screenshots/backlink-audit-tab-pages.png)
- **Where:** Backlink Audit > Target Pages.
- **Purpose:** The pages of your site that get links, with their counts of active/new/broken/lost, follow share and toxic links.
- **When to use it:** To find pages with errors.
- **What you see:** Four tiles; search; Ref. Domains / Backlinks switch; New pages and Target URL error filters; table.
- **Clicks:** Tiles With an error / New pages filter; page path opens that page's links in the Audit tab; number buttons open Audit or Lost & Found for that page; open icon opens the page; headers sort; Export to CSV.
- **Data comes from:** Crawler.
- **Next step:** Redirect or fix broken pages.

#### Backlink Audit: About tab  (`/backlink-audit?tab=about`)
![Backlink Audit About](screenshots/backlink-audit-tab-about.png)
- **Where:** Backlink Audit > About.
- **Purpose:** Plain-words explanation of the audit.
- **When to use it:** To learn what scores mean.
- **What you see:** Counts; the four-step flow (Audit, Remove, Disavow, Whitelist); "How the scores work"; list of toxic markers checked and which are not.
- **Clicks:** None (read-only).
- **Data comes from:** The audit report.
- **Next step:** Back to Overview.

---

### Backlink Checker  (`/backlink-checker`)
![Backlink Checker](screenshots/backlink-checker.png)
- **Where:** Link Building > Backlink Checker (also the "Bulk analysis" tab of the Backlinks hub).
- **Purpose:** Opens the pages that should link to you and proves whether the link still works: follow or nofollow, anchor, kind of site, and whether your page loads. Results update the Backlink Audit and the Backlinks list.
- **When to use it:** After building links, or to confirm lost/suspicious ones.
- **What you see:** A "Check your backlinks" panel (five buttons and a "Links must point to" box); progress cards; "Backlink health" with figures and Result / Toxicity bars; the results table (Pages or Domains view). With nothing checked yet, it says "No page has been checked yet".
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Recent or problem links | Window with search, "Added" and "Result" filters and **Check N pages** | Check what changed |
| Paste links | Window to paste one link per line, **Check N links** | Spot check |
| Referring domains | Window with tick boxes, **Check N selected domains** or per-row **Check** | Check by site |
| Check all backlinks | **Check all my backlinks** runs in the background with progress | Full audit |
| Find more backlinks | Paste pages/domains (up to 100) and **Send to the crawler** | Ask the crawler to explore them |
| Links must point to | Domain to look for | Change target |
| Stop (progress card) | Cancels the background check | Abort |
| Backlink health: Report (CSV) / Print | Download / print | Report |
| Check them now | Checks unchecked backlinks | Complete coverage |
| Result and Toxicity chips | Filter the table | Focus |
| Judge the other N sites | Gets toxicity for unjudged sites | Fill toxicity |
| Pages / Domains switch | Change table | View |
| Row checkbox then Check N selected | Checks those pages | Bulk |
| 30-day sites / Re-posted (with selection) | Marks sites that delete posts after about 30 days; checks re-posted links and restarts the clock | Manage expiring links |
| Check N blocked in my browser | Uses the GrowZen Chrome extension to open blocked pages in your own browser (install instructions window) | Sites that block the server |
| Search, Follow select, More columns, Get DA PA Spam, CSV | Filter, extra columns, fetch Moz figures when a key exists, download | Analysis |
| Row refresh icon | Check now | One link |
| Row clipboard icon | Paste the page source to check a blocked page | Manual check |
| Row Post again / Timer / open / chevron / trash | Re-post check; mark 30-day site; open page; show details; remove from list | Maintenance |
| Domain name | Filters to that domain | Focus |
| Domains view: Check N pages | Checks that domain | By domain |
| Back to Backlinks (when arriving from the list) | Opens `/backlinks/links?tab=lost` | Return |

- **Data comes from:** The linking pages opened live by the server (or your browser), our crawler's known links, the Backlink Audit's toxicity reading, Moz/DataForSEO/Apify scores if keys exist, Google search lookup if set up. Results are saved in the database.
- **Next step:** Backlinks list or Backlink Audit for the updated status.

---

### Outreach  (`/off-page-seo/outreach`)
![Outreach](screenshots/off-page-seo-outreach.png)
- **Where:** Link Building > Outreach (tab "Outreach" of "Citations & outreach").
- **Purpose:** Pipeline of sites you write to for links: To contact, Waiting for a reply, Follow up, Replied, Got the link.
- **When to use it:** To send and track link requests.
- **What you see:** A note (self-publish platforms are not here); four steps; six tiles; "Real outreach, never bought" note; the pipeline table (Site, Stage, Contact, Emailed, Reply, Link, Note); "Suggested outreach from your audits" tasks if any.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Tiles | Filter by stage | Focus |
| Search | Site or email | Find |
| Add a site | Shows a box; **Add to the plan** | Add a prospect |
| Find sites to contact | Opens `/backlinks/opportunities` | Find prospects |
| Export CSV | Downloads rows | Spreadsheet |
| Site name | Opens the site | Look |
| Replied / Undo | Marks reply | Track |
| Write & send / Open / Follow up | Opens the advice and email window (see Link opportunities) | Send and follow up |
| Link opportunities link in the note | `/backlinks/opportunities` | Self-publish platforms live there |

- **Data comes from:** The database (plan, emails sent, replies), the crawler/checker for link confirmation, AI for drafts, the platform mail account for sending.
- **Next step:** Backlinks list to see the link arrive.

---

### Citations & NAP (Local Citations & NAP)  (`/off-page-seo/citations`)
![Local Citations & NAP](screenshots/off-page-seo-citations.png)
- **Where:** Local SEO & Maps > Local Citations & NAP (tab "Citations & NAP" of "Citations & outreach").
- **Purpose:** Make sure your business name, address and phone are identical on listing sites.
- **When to use it:** For local clients, when setting up and quarterly.
- **What you see:** Four steps; "Your business details (NAP)" with copy buttons and **Edit in profile**; status tiles (Correct, Need fixing, Not listed yet, Waiting); "Listing sites" table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Copy buttons | Copy name/address/phone | Paste on listing sites |
| Edit in profile | Opens GBP profile contact step | Fix details |
| Status tiles | Filter | Focus |
| Export CSV | Downloads listing sites | Spreadsheet |
| Scan my links | Opens every saved listing link and compares name, phone, address | Verify |
| Find listings | Starts a citation re-check via Google search | Find unknown listings |
| Add business | Opens the site's submit page | Create the listing |
| Check | Opens the saved listing page and compares details | Confirm |
| I have a link / Edit link | Enter the listing URL; **Save and check** / Cancel | Record a listing |
| Mark submitted | Sets "Waiting" | Track |
| Manage | Opens GBP profile | Google listing |
| Trash (your own entries) | Confirms, then removes the saved entry | Clean up |

- **Data comes from:** Your business profile (NAP), Google search results, the listing pages opened by the server, and the database.
- **Next step:** Fix mismatches on the listing sites; then Outreach for links.

---

### Citations & outreach page shell  (`/off-page-seo`)
Both routes share a title "Citations & outreach" and a two-tab strip: **Citations & NAP** and **Outreach**. Clicking a tab changes the URL (`/off-page-seo/citations`, `/off-page-seo/outreach`). Visiting `/off-page-seo` opens Citations & NAP by default.
