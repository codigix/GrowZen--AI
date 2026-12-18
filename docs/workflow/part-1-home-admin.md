# Part 1: Home section and admin pages

This group covers the pages you use to set the platform up, see the whole client portfolio at a glance, decide what to fix first, report to clients and manage your team and connections. Everything else in the platform (audits, keywords, backlinks, Google Business Profile, content) hangs off the projects created here.

**Recommended order of visit**

1. Business Onboarding (`/onboarding`) - add the client as a project.
2. Connections (`/google-integrations`) and Connect Result (`/connect-result`) - link Google accounts and check which services are switched on.
3. Dashboard (`/dashboard`) and Projects (`/projects`) - see all clients, open one.
4. Project dashboard (`/projects/:projectId`) - one client in depth.
5. Quick Audit (`/quick-audit`) - audit any site (a prospect, a competitor) without a project.
6. Growth Plan (`/growth`), Sector plans (`/plan/:sector`), Areas (`/areas`), Fix guide (`/growth/fix/:id`) - the daily work list and the exact fixes. `/fix-plan` is only a redirect into the Growth Plan.
7. AI Tasks and Approvals (`/automation`) and Automation Pipeline (`/automation-pipeline`) - approve what the AI prepared and schedule automatic work.
8. Reports (`/reports`) and Leads (`/leads`) - results for clients.
9. Data Sources (`/data-sources`) and Team and Permissions (`/users`) - administration.

Most pages work on the project chosen in the project switcher in the header. Dashboard, Projects, Quick Audit, Connections, Data Sources, Automation Pipeline and Onboarding are portfolio-level and do not need a project selected.

---

### Dashboard  (`/dashboard`)
![Dashboard](screenshots/dashboard.png)
- **Where:** Sidebar Home > Dashboard (also where "Work plan" redirects). The page title shown is "Command Center".
- **Purpose:** One screen showing the health of every client project, what needs attention and what the AI agents are doing. It is the agency owner's morning view.
- **When to use it:** At the start of each day, or before a client call, to see which projects are healthy, which are in trouble and what is waiting for approval.
- **What you see:** (1) Row of buttons: Performance, Project health, AI agents, Activity, Reports. (2) Status band with a greeting and one sentence ("3 projects need attention - 2 AI changes waiting for approval") plus Approve, Reports and Add project buttons. (3) Eight clickable KPI tiles. (4) Four split cards: by status, by SEO health, by plan, setup progress. (5) Growth analytics chart (12 weeks, six tabs) next to "Needs your attention". (6) "All projects" table with site health, Google visibility, AI answers, domain rating, errors and next step. (7) SEO health by area, AI agents and Agent schedule cards. (8) "Control panel" grouped list of every part of the software with one number each.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Performance / Project health / AI agents / Activity buttons (top right) | Opens a side drawer with that topic and tabs to switch between the four. Performance shows calls, directions and website clicks for 30 days plus a portfolio status donut and plan chips. Project health shows average score per area and service coverage. AI agents shows what each agent proposed/applied/rejected and the upcoming schedule. Activity shows the latest 8 team and agent actions. | Quick deep-dives without leaving the page. Data from the portfolio summary and the activity log in the database. |
| Reports (top button and status band) | Opens "Monthly reports for every client". "Draft all reports" asks the AI to write this month's plain-words summary for each active client; each result has a PDF button. | Prepare client monthly reports in one go. |
| Approve N (status band, only when tasks wait) | Goes to AI Tasks and Approvals. | Clear the AI approval queue. |
| Add project | Goes to Business Onboarding. | Add a new client. |
| KPI tiles: Total projects, Average SEO health, Need attention, Critical issues, Google profiles, Average rating, Leads (30 days), Customer actions (30 days) | Each tile is a link: Projects, Website Audit, Fix plan (Growth Plan fixes tab), Fix plan, GBP Profile Manager, Reviews, Leads, GBP Profile Manager. | Jump from a number to the page that explains it. |
| Growth analytics tabs: SEO health, Rankings, Customers, Leads, AI work, Portfolio | Switches the weekly chart (last 12 weeks, all projects) and the headline figure with change versus last week. | See the trend of each measure. |
| Needs your attention rows | Selects that project as the active one and opens its Google Business Profile page. | Go straight to the project with critical or serious problems. |
| "All projects" table: search box | Filters by project name or domain. | Find a client. |
| Export CSV | Downloads every project row as a CSV file. | Share or analyse the table. |
| Column headers | Sort the table by that column. | Rank clients by health, errors, etc. |
| Project name / Dashboard button (row) | Opens that project's dashboard (`/projects/:projectId`). | Drill into a client. |
| Site health / Errors / Last update / Pages crawled cells | Open the site audit overview, issues, audit history or crawled pages for that project. | Read the audit behind a number. |
| Next step button (journey button) | Opens the project's guided journey stage. | Know what to do next for that client. |
| Agent schedule "Manage" link | Goes to Automation Pipeline. | Change what runs automatically. |
| Control panel rows (Website and on-page, Competitors, Keywords, Rank tracking, Google profile, Reviews, Citations and NAP, Leads, AI visibility, Posts and content, AI agents, Client reports, Search and visitor insights, Data sources) | Each opens its page. | Navigate by number. |

- **Data comes from:** Database (projects, audits, tasks, schedules, activity log, leads), Google Business Profile insights stored in the database (calls, directions, clicks, ratings), crawler audit results, AI agent task counts. Domain rating comes from Moz via the backend. The page re-checks every 5 seconds while an audit is running.
- **Next step:** Open a project from "All projects" or Projects, or approve waiting AI work in AI Tasks and Approvals.

---

### Business Onboarding  (`/onboarding`)
![Business Onboarding](screenshots/onboarding.png)
- **Where:** Sidebar Home > Business Onboarding (badge "Phase 1"); also the "Add project" and "New project" buttons.
- **Purpose:** Adds a client business as a project in three short steps and starts the automatic audits and plan.
- **When to use it:** When you sign a new client, or want to add a service (SEO, AI search, Google profile) for a new business.
- **What you see:** A progress bar "Step 1 of 3" with the steps **1. Find the business**, **2. Check the details**, **3. Start**. A right-hand "Data sources" panel shows which helpers are on (website reader, Google Maps lookup, Google Business Profile sign-in, PageSpeed, AI engine).

**Step 1 - Find the business.** Business name field with live Google suggestions, City, optional Website.

**Step 2 - Check the details.** Name, city, country, category, phone, website, report email, address; services or products; what the project will use (SEO, AI search, Answer engines, Google Business Profile); business goals; tone of writing; content languages; what makes the business different; known competitors. A collapsed "More options" holds Facebook, Instagram and the plan (Starter, Growth, Pro, Agency).

**Step 3 - Start.** Summary card ("Ready to launch") and a live onboarding run list.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Business name box (suggestions) | Typing searches Google places near the city; picking a suggestion fills in the listing (name, category, address, rating). | Find the business on Google without typing everything. |
| "Not this one" | Clears the chosen listing. | Pick a different listing. |
| Website (optional) | Typed address is read to detect details. | Let the site fill in name, phone, address. |
| Continue (step 1) | Looks the business up and moves to step 2. | Proceed. |
| "Not on Google yet? Enter the details yourself" | Goes to step 2 with an empty form. | Onboard a business without a listing. |
| "Use the detailed source form (Meta, several sources)" | Opens the advanced source form: Website card (Add website, Detect details), Google Business Profile card (search and pick), Meta Business Suite card (Facebook, Instagram, Meta Business ID, Add links), "Skip this source", Client and reach card, then "Continue to review". | Connect each source on its own. |
| Module pills, goal pills, tone pills, language pills | Toggle the choice on or off. | Tell the platform what the project needs and how to write for it. |
| Services / Competitors chips box | Enter adds a chip, x removes one. | Seed keywords and competitor research. |
| Country selector | Opens a searchable list. | Set the Google search country, phone and address rules. |
| More options toggle | Shows or hides social links and plan cards. | Set plan and social accounts. |
| "Want every field? Use the detailed form" | Opens the full review form with tabs (project, contact, location, services and keywords), map pin tools ("Find the typed address on the map", "Use the pin's address"), target market (local areas, national, international countries) and keyword suggestions. | Fine-tune a project for rankings. |
| Back / "Add this business" | Back returns; "Add this business" validates and moves to step 3. | Proceed to launch. |
| Launch (rocket button, step 3) | Creates the project, imports reviews, saves details and plan, reads the site's technology, researches competitors, adds seed keywords, adds website and profile fixes to the to-do list, runs a baseline audit and AI fix plan, starts backlink discovery. Progress ticks live. | One click to set up everything. |
| After launch: Onboard another / Command Center / Open project | Restart the form / go to Dashboard / select the project and open its Google profile page. | Continue. |
| "Manage integrations" (data sources panel) | Goes to Connections. | Switch on missing services. |

- **Data comes from:** Google Places and Google Maps lookup, the client's website (reader), AI (descriptions, suggestions), database (saves the project), crawler (baseline audit), external keyword and competitor providers.
- **Next step:** The Project dashboard or Google profile of the new project; connect Google in Connections if not done.

---

### Projects  (`/projects`)
![Projects](screenshots/projects.png)
- **Where:** Sidebar Home > Projects.
- **Purpose:** The list of every client project with the services each one uses, its market and health, and where to remove a service or the whole project.
- **When to use it:** To find a client, switch which services run for it, download a full audit PDF or delete a project.
- **What you see:** Five counters (Projects, SEO, GEO, AEO, GMB projects), search and filter bar, and a sortable table (Project, Plan, Services, Market, Health, Actions) with paging of 10.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Search box | Filters by name, website, city or country. | Find a client. |
| All / SEO / GEO / AEO / GMB filter | Shows only projects with that service. | Filter by service. |
| Refresh | Reloads the list. | Update after changes. |
| New project (also in empty state) | Goes to Business Onboarding. | Add a client. |
| Column headers Project, Plan, Services, Health | Sort the table. | Order clients. |
| Service chip x | After a two-step confirmation that lists what will be deleted (audits, keywords, rank scans, reviews, posts or AI answers), removes that service from the project. Nothing on Google or the site changes. | Turn off a service. |
| Greyed chip + | Re-enables the service. | Turn a service back on. |
| Download audit | Builds the project's full R&D report (runs a 25-page website audit first if none exists), then saves a PDF with a 90-day plan. Progress text shows under the button. | Hand a client a complete audit. |
| Open | Selects the project and opens its project dashboard. | Work on a client. |
| Trash button | After a two-step confirmation, permanently deletes the project and everything stored for it (Google profile itself is untouched). | Remove a client. |
| Pager | Next / previous page of 10. | Browse many projects. |

- **Data comes from:** Database (projects, services, stored audits, keywords, reviews, health), the crawler (website audit for the PDF), external competitor review in the R&D report, AI for report text.
- **Next step:** Open a project to see its project dashboard.

---

### Project dashboard  (`/projects/:projectId`)
![Project dashboard](screenshots/projects-projectId.png)
- **Where:** Reached with Open on Projects, the Dashboard "Dashboard" button or Needs-attention rows. The address names the project; if you cannot open it you are sent back to Projects. `/project-dashboard` redirects to Projects.
- **Purpose:** Everything about one client on one page: overall score, SEO, Google profile, backlinks, AI search, user experience, traffic, progress and setup.
- **When to use it:** Before working on or reporting on a specific client.
- **What you see:** Header card (score ring, name, website, city, phone, category, badges such as Google profile connected, Profile score, Verified on Google). Below it ten tabs: **Overview, SEO, Google profile, Backlinks, AI search, SXO, Search and traffic, Progress, Site audit, Setup**. The tab is kept in the address (`?tab=`).

| Element | What happens when you click | What it is used for |
|---|---|---|
| Website link in header | Opens the client site in a new tab. | Check the site. |
| Overview tab | Shows a connection strip (chips for each connected service; unconnected ones link to where to connect), key figures, "Every area at a glance" cards (each with Details that switches tab, or a link to fix a missing source), "What needs attention" list (links open the fixing page in a new tab; Show more / fewer) and a progress summary. | The one-screen summary. |
| SEO, Google profile, Backlinks, AI search, SXO, Search and traffic tabs | Show the area's cards and a report for it. Google profile adds "Profile fixes"; AI search adds which AI engines are connected; Backlinks has "Open every backlink"; Search and traffic has links to Search insights and Traffic. | Area-by-area detail. |
| Progress tab | Date range selector (All, ranges, Custom with From and To), Group by automatic / weekly / monthly, "Show everything" reset. Charts: Google activity, work done, site health, keywords and backlinks, reviews and leads; lists of actions taken, recently approved, latest backlinks. | See results over time. |
| Site audit tab | Shows the project's site audit (Overview, Issues, Crawled pages, Statistics, Compare crawls, Progress, JS impact). If none exists, "Run the first audit" starts technical and on-page audits. | Read or start the audit. |
| Setup tab | Scores by area, "Fix next" (biggest Google profile gaps, link "Open the Google profile"), Target market, Connections list (each unconnected item has a Connect link), "Waiting for your approval" list, and "Work on this project" cards linking to Website audit, Google Business Profile, Position tracking, Blogs, Backlinks, Website traffic. Warns if nothing is measured yet and links to run an audit. | Complete setup and jump to work pages. |

- **Data comes from:** Database (audits, scores, tasks, leads), Google (Business Profile insights, Search Console, Analytics where linked), crawler, backlink crawler, AI engine tests, Moz for authority.
- **Next step:** Growth Plan (what to do) or the individual tool pages (Website Audit, GBP Profile Manager, etc.).

---

### Quick Audit  (`/quick-audit`)
![Quick Audit](screenshots/quick-audit.png)
- **Where:** Sidebar Home > Quick Audit.
- **Purpose:** Audit any website in about a minute with no project and no setup; nothing is saved to a project.
- **When to use it:** To audit a prospect's site for a sales pitch, or check any competitor.
- **What you see:** A form to paste an address. Before running, four info tiles (Speed, Search readiness, Security and crawling, AI readiness). While running, a spinner. After, a report: Overall score ring with verdict, problems/improvements/pages counts, a sticky jump bar, then seven sections: Executive summary (category scores), Website performance (Lighthouse mobile and desktop, Core Web Vitals, speed gains), Technical SEO (problems by priority, crawling and security checks, missing pages), On-page SEO, Off-page and authority (domain authority, referring domains, internal linking), AI search and structured data, Recommendations and action plan.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Website address box + Run audit | Checks the address, starts a 25-page crawl and polls every 3 seconds until done. | Start the audit. |
| Download PDF report | Builds and downloads a PDF of the report. | Send to a client or prospect. |
| Data (JSON) | Downloads the raw report as JSON. | Keep or analyse the data. |
| Audit again | Re-runs the audit on the same address. | Re-check after fixes. |
| Jump bar (Summary, Performance, Technical, On-page, Off-page, AI and data, Action plan) | Scrolls to that section. | Navigate a long report. |
| Show all N problems / Show fewer | Expands or collapses the technical problem list (12 shown by default). | Read all issues. |
| Try again (on failure) | Restarts the audit. | Retry. |

- **Data comes from:** Crawler (pages, robots, sitemap, schema, llms.txt), Google Lighthouse / PageSpeed (speed), Moz (authority, referring domains, ranking keywords). Not saved to any project.
- **Next step:** If the site is a client, add it in Business Onboarding; otherwise export the PDF.

---

### Growth Plan  (`/growth`)
![Growth Plan](screenshots/growth.png)
- **Where:** Sidebar Home > Growth Plan (badge "New"). The Dashboard "Need attention" and "Critical issues" tiles open its Fixes tab (`/growth#fixes`).
- **Purpose:** Daily, weekly and monthly targets and tasks that raise a client's online presence. A task only counts as done when live data confirms it.
- **When to use it:** Every working day for each active client.
- **What you see:** With no project in the address (`/growth`) it is a table of all projects (Project, Presence, 30 days, Open today, At risk), sortable, with search when there are over 10 and paging. Picking a row opens `/growth?project=<id>`: the project plan with a presence gauge (0-100) with 90-day trend, area meters (Google profile, local SEO, website SEO, answer engines, AI search, ChatGPT), a "Start the plan" card, and nine tabs: **Today, This week, This month, Fixes and upgrades, Issues, Content plan, Reports, Reality checks, History**.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Project row (all-projects table) | Selects that project and opens its plan. | Go to a client's plan. |
| Refresh plan | Re-measures profile, website and live checks (up to a minute) and rebuilds targets. | Update numbers. |
| Open work plan | Goes to Dashboard (work plan redirects there). | Overall view. |
| All projects | Back to the all-projects table. | Switch client. |
| Start plan / Run again | Runs the full set-up: measures live, syncs Google profile, runs audits and rank check, creates a fix task for each issue, drafts replies and a post for approval, sets the day/week/month plan; progress steps tick live. | Kick off a complete plan. |
| Tabs (arrow keys also work) | Switch view; the tab is kept in the address hash. Badges show open counts. | Move between views. |
| Today / This week / This month | Table of targets (baseline > now > goal, status, progress bar) each with its tasks: area, who does it (you / AI drafts, you approve / automatic), due date and minutes, status, live check result. Filter pills: All, To do, Needs a check, Verified, Skipped or blocked. | The work list. |
| Task: Show steps / Hide steps | Expands the how-to steps. | Read instructions. |
| Task icons: Open where it is done | Opens the page or external link where the task is done. | Do the task. |
| Task icon: Mark done | Opens a note box; "Confirm done" saves it as done but not yet counted. | Record work. |
| Task icon: Skip | Needs a reason of at least 5 characters; "Skip this task". | Set aside a task. |
| Task icon: Check now | Reads live data and decides if the fix is really in place (Verified / Not confirmed / Failed). | Prove a fix worked. |
| Fixes and upgrades tab | Changes list with area cards, All changes / By topic / Upgrades / Step by step views, Changes to make / Confirmed, priority pills, search; Download plan (markdown); "Check my fixes" rescans the homepage and confirms fixes with before and after scores; each row opens a Fix drawer / Fix guide. | See and close every fix. |
| Issues tab | Severity and area pills, Scan now (rescans for issues), Developer brief (drawer with all open website fixes and code, Copy brief and Download), expandable issue rows showing why, how to fix, how we know, Mark done, Skip, Check now, "Get the exact fix" (opens Fix guide), and "Write" for AI-drafted Google post text with "Save as a draft post". "Fixed in the last 30 days" list. | Work through problems. |
| Content plan tab | Search; table of keyword topics against places they should appear (pages, profile, posts, articles); a tick means covered, a number is what is missing and links to the place. | Plan content from keywords. |
| Reports tab | This week so far / Last week / Last month builds a report; list of reports; Download PDF; Email this report; notification settings (recipient, timezone, Save settings). | Client progress reports. |
| Reality checks tab | Read-only: how targets are set, capacity per day/week/month, adjustments, caps, blocked, deferred, and what the tool will never ask you to do. | Understand why targets are what they are. |
| History tab | Bar charts for last 8 weeks and last 3 months of targets met, and a sortable table. | Track consistency. |

- **Data comes from:** Database (targets, tasks, history), Google (Business Profile, Search Console where linked), crawler audits, live page checks, AI (drafting posts, replies, fix wording and reports).
- **Next step:** Fix guide for a specific fix, or the page where a task is done; Reports to send results.

---

### Sector Growth Plan  (`/plan/:sector`)
![Sector Growth Plan](screenshots/plan-sector.png)
- **Where:** Under the sector's section in the sidebar ("Growth Plan" link in SEO, GMB and other sections, e.g. `/plan/seo`, `/plan/gmb`, `/plan/sxo`, `/plan/ai`, `/plan/blogs`, `/plan/traffic`, `/plan/aipr`, `/plan/chatgpt`, `/plan/ads`, `/plan/social`). `/plan/aeo` and `/plan/geo` redirect to `/plan/ai`; an unknown sector goes to `/growth`.
- **Purpose:** The growth plan for one area only, so SEO tasks are not mixed with Google profile or blog tasks.
- **When to use it:** When you are working inside one area (e.g. only Google profile today).
- **What you see:** SEO, GMB and ChatGPT have two tabs: **1 - Fixes and upgrades** and **2 - Growth plan**, with an area hero above. Other sectors show one view. Area sectors (SEO, GMB, AI Search) show Today / This week / This month with only their own targets. Measure sectors (SXO, Blogs, Traffic, AI PR, ChatGPT, Ads, Social) show measure cards (current vs target, status, progress) and a Tasks list.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Tabs "1 - Fixes and upgrades" / "2 - Growth plan" | Switch between the fix list and the targets and tasks. | Fix first, then plan. |
| Today / This week / This month | Same target and task table as Growth Plan, filtered to the area (Mark done, Skip, Check now, steps). | Daily work for one area. |
| Refresh (area plan) | Rebuilds the whole growth plan from live data. | Update numbers. |
| "Whole project plan" | Goes to `/growth?project=<id>`. | See every area. |
| Measure cards Refresh | Reloads the measurements. | Update readings. |
| Task "Open" (measure sectors) | Opens the page that fixes it. | Do the task. |
| Fixes view controls | Same as the Growth Plan Fixes tab (All changes, By topic, Upgrades, Step by step; Check my fixes). | Close fixes. |

- **Data comes from:** Database (growth plan and measurements stored per project), live checks, crawler, Google where linked. Measure sectors show "not available" with a note until their source is connected.
- **Next step:** The page where the task is done, or Fix guide.

---

### Fix guide  (`/growth/fix/:id`)
![Fix guide](screenshots/growth-fix-id.png)
- **Where:** Opened from "Fix it" / "Get the exact fix" on the Growth Plan Issues and Fixes views.
- **Purpose:** The exact change to make for one issue on this client's site, with copy-ready code or text and a live check.
- **When to use it:** When you or a developer are about to fix a specific issue.
- **What you see:** "All issues" back link, a card with severity, time estimate, who should do it (yourself or a developer) and an "AI-written" badge; a "Where to make this change" card (pages, which part, how to get there, what not to touch); a numbered "Do this" list; copyable code or text blocks; "How it is confirmed".

| Element | What happens when you click | What it is used for |
|---|---|---|
| All issues | Returns to the Growth Plan Issues tab. | Go back. |
| Open where it is done | Opens the related in-app page in a new tab. | Make the change. |
| Check now | Reads the live data and says Fixed / Not fixed yet / Could not be checked. | Confirm the fix. |
| Page links in "Where" card | Open the live page in a new tab. | See the page to change. |
| Copy (on each code block) | Copies the text (if blocked, selects it for Ctrl+C). | Paste into the site. |
| Build the solution again / Try again | Regenerates the solution for the site. | Refresh after the site changes. |

- **Data comes from:** The live page and profile (read by the backend), the issue record in the database, AI for wording only.
- **Next step:** Back to Growth Plan Issues; press Check now so the issue closes.

---

### Areas overview  (`/areas` and `/areas/:area`)
![Areas](screenshots/areas.png)
![Areas (one area)](screenshots/areas-area.png)
- **Where:** `/areas` is the overview; `/areas/seo`, `/areas/gmb`, `/areas/ai` come from "SEO overview", "GMB overview" links in their sidebar sections. `/areas/sxo` redirects to `/sxo`, `/areas/aeo` and `/areas/geo` to `/areas/ai`; unknown areas to `/areas`.
- **Purpose:** Shows how healthy each search-visibility area is (SEO, SXO, AI Search, GMB) and the steps to work through each one.
- **When to use it:** To decide which area of a client needs work next.
- **What you see:** Overview: an explainer plus one card per area (health ring, verdict, healthy / to check / urgent counts, the first urgent pages, "Open the flow"). Single area: health ring and verdict, KPI tiles (Google profile shows rating, search views, calls, directions, website clicks; others show healthy / to check / urgent / not read), targets and tasks for the area, "What good looks like" practice cards, and a sticky "The steps" panel listing pages with health badges.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Area card (overview) | Opens `/areas/<area>`. | Drill into an area. |
| "Open the full plan" | Opens `/plan/<area>`. | Full targets and tasks. |
| Today / This week / This month, Refresh, "Whole project plan" | As in Sector Growth Plan. | Work the area's tasks. |
| Practice card link | Opens the page where that good-practice is done. | Do the step. |
| Step page links with health badge | Open that tool page (badge colour shows healthy, to check or urgent). | Work top to bottom. |

- **Data comes from:** Database (sidebar health per page stored for the project), Google Business Profile live figures (GMB), growth plan data.
- **Next step:** The tool pages listed in the steps, or Growth Plan.

---

### Fix plan  (`/fix-plan` and `/fix-plan/:area`)
![Fix plan](screenshots/fix-plan-area.png)
- **Where:** Old links only. Dashboard tiles "Need attention" and "Critical issues" use it.
- **Purpose:** The Fix plan is now part of the Growth Plan; these addresses redirect to the Fixes tab (`/growth#fixes`, or `/growth?area=<area>#fixes`).
- **When to use it:** You do not use it directly; follow the redirect and see "Growth Plan" (Fixes and upgrades tab).
- **What you see:** The Growth Plan Fixes and upgrades tab, filtered to the area when one is given.

| Element | What happens when you click | What it is used for |
|---|---|---|
| (no controls of its own) | Redirects to Growth Plan Fixes tab. | Keeps old bookmarks working. |

- **Data comes from:** Same as the Growth Plan Fixes tab: database, crawler scans of the homepage and live checks.
- **Next step:** Fix guide for each change; "Check my fixes" afterwards.

---

### Reports  (`/reports` and `/reports/:tab`)
![Reports](screenshots/reports.png)
![Reports (tab)](screenshots/reports-tab.png)
- **Where:** Sidebar Business Results > Analytics and Client Reports. Tab values: `report`, `tasks`, `progress`, `leads`.
- **Purpose:** The monthly client report, the weekly task list and weekly and monthly progress, plus leads, in one place.
- **When to use it:** To prepare or send results to a client, or log leads.
- **What you see:** Page title "Reports and leads" with four tabs: **Monthly report, All tasks, Weekly and monthly progress, Leads**.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Month picker (Monthly report) | Loads that month's report (not later than this month). | Pick the month. |
| Download PDF report | Downloads the month's PDF. | Send to a client. |
| Download Excel (CSV) | Downloads a CSV that opens in Excel or Google Sheets. | Analyse in a spreadsheet. |
| Report cards | Show calls, directions, website clicks, profile views (with change vs last month), leads and new reviews, a plain-words summary written by the Reporter agent, next steps, scores and keyword positions. Read-only. | The monthly story. |
| All tasks tab | The week's work plan for the project: previous / next week arrows, Plan week (generates this week's tasks), Download CSV, Add task (title, area, how), counters (planned, done, in progress, backlog) and a future-scope backlog; items can be changed in place. | Manage weekly work. |
| Weekly and monthly progress tab | Weekly / Monthly sub-tabs, history of past periods, PDF download, previous vs this period completion, "What changed". | Report on progress. |
| Leads tab | See Leads page below. | Track enquiries. |

- **Data comes from:** Database (stored Google Business Profile insights, leads, scores, keyword positions, work plan), AI (plain-words summary), PDF built by the backend.
- **Next step:** Email or hand the PDF to the client; log new leads in Leads.

---

### Leads  (`/leads`)
![Leads](screenshots/leads.png)
- **Where:** Sidebar Business Results > Leads and Conversions (opens Reports on the Leads tab).
- **Purpose:** A list of enquiries (calls, WhatsApp, forms, directions, bookings) for the selected project and what became of them.
- **When to use it:** After a client reports a call or enquiry, or to review conversion.
- **What you see:** "Leads (N)" card with type filter pills and a list: type icon, name, contact, note, source, date, status select and status badge.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Type pills: all, call, whatsapp, form, direction, booking | Filter the list. | Focus on one lead type. |
| Add lead | Opens a form: Type, Source (Google Business Profile, Website, Google Ads, WhatsApp), Name, Phone or email, Note. "Add" saves it. | Record an enquiry manually. |
| Status select (new, contacted, won, lost) | Saves the new status on that lead. | Track the outcome. |
| Reports tabs above | Switch to the monthly report, tasks or progress. | Move between result views. |

- **Data comes from:** Database (leads stored per project; entered by hand here).
- **Next step:** Monthly report in Reports.

---

### Connections  (`/google-integrations`)
![Connections](screenshots/google-integrations.png)
- **Where:** Sidebar Business Results area Administration > Integrations and APIs. Page title "Connections and plans". Dashboard-side links ("Manage integrations") also lead here.
- **Purpose:** Shows what the backend is connected to (AI, Google, PageSpeed, email, scheduler), which Google accounts are linked, the plans and the built-in safety rules.
- **When to use it:** When something shows "sample data", or you need to check a Google account's permissions.
- **What you see:** Four tabs: **Data sources, Google accounts, Plans, Safety rules**.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Data sources tab | "Connect AI platforms" card (needs at least one project): lists AI engines with a Test button that asks the engine a test prompt for the first project. Below, a list of backend settings (AI, Google sign-in, PageSpeed, onboarding mailbox, webhook, email out, AI engines for GEO, background scheduler) each marked Connected or Not set up with the setting name. | Check service status; anything off runs on sample data or stays off. |
| Test (per AI engine) | Sends a test question and shows the result. | Confirm the AI key works. |
| Google accounts tab | Read-only list: email, number of businesses, last sync, permission chips (Business Profile, Search Console, Analytics, Google Ads; crossed out means reconnect), status and last error. | See what each Google account may access. Add or sync accounts from the GBP Profile Manager. |
| Plans tab | Read-only cards for each plan (who it is for, price, what is included). | Explain plans to clients; the plan decides which automatic jobs run. |
| Safety rules tab | Read-only list: approval before going live, profile edits always ask, no invented facts, no fake reviews, outreach drafts only, licensed data only, encrypted tokens, allowed senders only. | Reassure clients and the team. |

- **Data comes from:** Backend status check (settings in the server configuration), database (Google connections), AI provider test calls, plan definitions in the app.
- **Next step:** Connect a Google account from GBP Profile Manager (returns through Connect Result), then Data Sources.

---

### Data Sources  (`/data-sources`)
![Data Sources](screenshots/data-sources.png)
- **Where:** Dashboard Control panel > Data sources, and the "Data source" badges shown on other pages.
- **Purpose:** One list that says where every value in the software comes from and which pages show it.
- **When to use it:** To answer a client's "where does this number come from?" or see which services are switched off.
- **What you see:** Counters (sources, switched on, pages using them), tabs **By source** and **By page**, and a searchable, exportable table.

| Element | What happens when you click | What it is used for |
|---|---|---|
| By source / By page tabs | Switch the table. | Two views of the same facts. |
| By source: search, Type filter (Google, AI, Our own tools, Open data, System, Software), Status filter (On / Not set up), paging and sizes, Export | Filter, page or download the list. Columns: Source, What it provides, Shown on these pages, Status, How it is connected. | Find a source. |
| Page chips | Open that page. | Jump to where the value is shown. |
| By page: page name | Opens the page; shows its source badges (grey when not set up). | See what feeds a page. |

- **Data comes from:** The backend's own source registry (system data-sources service). Keys and tokens are never shown, only on/off.
- **Next step:** Switch on missing sources in Connections.

---

### Connect Result  (`/connect-result`)
![Connect Result](screenshots/connect-result.png)
- **Where:** Not in the sidebar. Google sends your browser here after you sign in to connect a Google account.
- **Purpose:** Finishes the Google connection and lets you choose which Business Profiles to add as projects.
- **When to use it:** Automatically, right after Google sign-in.
- **What you see:** Success: you are immediately forwarded to the GBP Profile Manager with the account open. Failure: "Google sign-in did not finish" with the reason. Otherwise "Nothing to show".

| Element | What happens when you click | What it is used for |
|---|---|---|
| Try again (on error) | Returns to the GBP Profile Manager connect screen. | Retry sign-in. |
| Location picker (when shown) | Lists the account's Business Profiles; importing selects the first new project and opens the GBP page. | Add profiles as projects. |

- **Data comes from:** Google (Business Profile account and locations through the sign-in), stored encrypted in the database.
- **Next step:** GBP Profile Manager (`/gmb-profile`).

---

### Team and Permissions  (`/users`)
![Team and Permissions](screenshots/users.png)
- **Where:** Sidebar Administration > Team and Permissions (admins only; the route does not exist for other users). Page title "Team and Access Control".
- **Purpose:** Add teammates, set their role and choose which client projects each one can open.
- **When to use it:** When someone joins or leaves, or a client project must be shared.
- **What you see:** Header with Add Member; a searchable, exportable table of people (User, Role, Last Active, Status, Actions); a second table "Projects and who can open them" (Project, Added by, Shared with).

| Element | What happens when you click | What it is used for |
|---|---|---|
| Add Member | Opens a form: Full name, Email, Temporary password (at least 8 characters, with a show/hide eye), Role (Admin or Manager). "Create Member" saves; a non-admin then immediately gets the Projects chooser. | Add a teammate. |
| Role select | Changes the person's role at once (not possible for yourself). | Admin opens all projects and manages the team; Manager opens only given or own projects. |
| Projects (non-admins) | Opens "Projects <name> can open": search, "Tick all shown", Clear, checkboxes (projects they added and those given by email are locked); "Save access". | Share specific clients. |
| Reset Password | Prompts for a new password and saves it. | Recover access. |
| Disable / Enable (not yourself) | Turns sign-in off or on. | Suspend a person without deleting. |
| Delete (not yourself) | Confirms, then removes the person; projects they added stay and admins can open them. | Offboard. |
| Search, Export on tables | Filter or download. | Audit access. |

- **Data comes from:** Database (users, roles, project access).
- **Next step:** Return to Projects or Dashboard.

---

### AI Tasks and Approvals  (`/automation`)
![AI Tasks and Approvals](screenshots/automation.png)
- **Where:** Sidebar AI and Automation > AI Tasks and Approvals; the Dashboard "Approve N" button. Page title "AI Assistant: approvals and automation". Works on the selected project.
- **Purpose:** Review what the AI proposed, approve or reject it, choose which actions may run on their own, see what worked and read the activity log.
- **When to use it:** Whenever the Dashboard says AI changes are waiting.
- **What you see:** Four KPI tiles (Waiting for Approval, Applied and Executed, Autopilot Triggers, Rejected) and four tabs: **Approval Queue, Automation rules, What worked, Activity log**. A Refresh button sits in the page header.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Refresh | Reloads tasks, counts, playbook and log. | Pick up new proposals. |
| Queue search box | Filters pending tasks by keyword, area or slug. | Find a task. |
| Agent chips: All Agents, GBP, Review, Audit / Code, Planner, Outreach | Filter by the agent that proposed it. | Focus on one agent. |
| Approve N low-risk | Approves every pending task the AI rated low risk (text or markup only). | Clear safe items in bulk. |
| Approve High Impact (Top 5) | Approves up to five pending high-impact tasks one by one. | Fast-track important items. |
| Task card: Approve and Apply | Approves the task; it is applied or queued. | Let the AI change Google or the site. |
| Task card: Reject | Opens a reason box with quick-reason chips (Too promotional, Exceeds Google character limit, Facts are not accurate, Wrong tone, Not relevant); "Confirm Rejection and Teach AI" saves the reason to the Playbook Memory; Cancel closes. | Teach the AI what not to propose. |
| Task card: Redraft | Asks the AI to write the draft again. | Improve a draft. |
| Task card: Copy | Copies the proposed text. | Use it elsewhere. |
| Show more | Loads the next 40 pending tasks. | Page through a long queue. |
| "Run a site audit" (empty queue) | Opens Website Audit. | Generate new proposals. |
| Automation rules switches | Turn each action kind (positive review replies, critical review replies, Google posts, website code and schema fixes, blog drafts, citation outreach emails) between "needs approval" and "runs on its own". Core profile edits (name, category, address, phone) are locked off. | Control autopilot. |
| What worked tab | Measured, waiting, "moved the right way / wrong way" counters, results by kind of action, and before and after results measured 14 and 30 days later. | Learn which actions help. |
| Activity log tab | Filter All, Agent, Admin, Scheduler events; list of the last 200 events with time, actor, action and detail. | Audit trail. |

- **Data comes from:** Database (tasks, playbook rules, activity log, outcomes), AI (drafts and redrafts), Google (applied changes go to the Business Profile or the client site once approved).
- **Next step:** Reports to show results, or Automation Pipeline to change schedules.

---

### Automation Pipeline  (`/automation-pipeline`)
![Automation Pipeline](screenshots/automation-pipeline.png)
- **Where:** Sidebar AI and Automation > Automation Pipeline; Dashboard "Agent schedule" > Manage.
- **Purpose:** Turns onboarding emails into audited, scheduled client profiles automatically, and sets what runs on each client and how often.
- **When to use it:** To feed clients in by email, tune schedules or edit the standard process the AI follows.
- **What you see:** Four counters (Client profiles, Emails waiting or running, Need details, Failed) and four tabs: **Live pipeline, Onboarding inbox, Profiles and schedule, AI playbook**.

| Element | What happens when you click | What it is used for |
|---|---|---|
| Check mailbox | Fetches new emails from the onboarding mailbox. | Pull in new clients. |
| Paste email | Opens a form (From address, Subject, Email text); Process extracts the business from the text. Emails from non-allowed senders are rejected. | Onboard from a pasted message. |
| Live pipeline steps | Shows eight steps (AI reads the email; profile created; Google profile matched; audits; fixes planned; report written; schedule created; team notified), refreshed every 2 seconds. A needs-info notice lists missing items; "Open overview" opens the new client's dashboard. | Watch an onboarding run. |
| Recent emails list | Selects an email to display. | Switch between emails. |
| Onboarding inbox tab | Every received email; clicking one shows the email text and the extracted fields; "Run pipeline again" re-runs it. | Fix and re-run failed or incomplete emails. |
| Profiles and schedule tab | Searchable, exportable table (Business, Plan, Source, Score, Status, Waiting tasks, Next job); "Schedule" opens a window where each job (Full audit, Rank-grid scan, Reviews and reply drafts, GBP post draft, Website speed check, Client report, AI visibility check) is set to daily, weekly, fortnightly, monthly or off. | Set what runs on each client. |
| AI playbook tab | Edit the ordered standard-process steps (remove, add), writing tone and languages, and per-plan default schedules; Save applies to the next runs. | Define how the AI works for your agency. |

- **Data comes from:** Email (mailbox or webhook), AI (reads the email), Google (profile match), crawler and the audits, database (schedules, playbook), scheduler.
- **Next step:** AI Tasks and Approvals for what the pipeline prepared, then Dashboard.
