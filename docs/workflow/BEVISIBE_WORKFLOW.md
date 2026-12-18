# bevisibe: how the whole platform works

bevisibe (GrowZen AI) is one workspace where an agency adds a client business as a **project**, connects the client's Google accounts, and then works the project through SEO, Google Business Profile (GMB), blogs, AI-search visibility, backlinks and reports. Every page reads one project at a time: the project chosen in the header.

Everything you see comes from only three places: **the database** (what was saved by you or by earlier runs), **our crawler** (reads the client's website and the backlink data) and **Google / the connected providers** (Search Console, Business Profile, Places, Ads Keyword Planner, PageSpeed). A figure that nobody measured says "not measured" instead of showing a guess.

## 1. The big picture

```mermaid
flowchart TD
  A[1. Add the business<br/>Business Onboarding] --> B[2. Connect Google<br/>Integrations & APIs]
  B --> C[3. First audit<br/>Website Audit, GMB audit]
  C --> D[4. Growth Plan<br/>what to fix first]
  D --> E[5. Know the competitors<br/>Find Competitors]
  E --> F[6. Find and save keywords<br/>Keywords]
  F --> G[7. Fix the site and index pages<br/>Website Audit, Page Indexing]
  F --> H[8. Write content<br/>Blogs / SEO Writing]
  G --> I[9. Earn links<br/>Backlinks, Citations]
  H --> I
  D --> J[10. Local profile<br/>GMB: posts, photos, reviews]
  H --> K[11. AI search visibility<br/>AI, SXO, ChatGPT]
  I --> L[12. Track and report<br/>Position Tracking, Reports]
  J --> L
  K --> L
  L --> D
```

The loop at the end is the point: reports and tracking feed the Growth Plan, which tells you what to do next.

## 2. The twelve steps in plain words

| # | Step | Where you click | What you get |
|---|------|-----------------|--------------|
| 1 | Add the business | Home › **Business Onboarding** (`/onboarding`) | Type the business name and city, pick it from the Google Maps suggestions (or enter it by hand), check the details, press Continue. The project is created and its first audits start by themselves. |
| 2 | Connect Google | Settings / **Integrations & APIs** (`/google-integrations`) | Sign in with the client's Google account for Business Profile, Search Console and Analytics. Without this, pages that need live Google data say so instead of showing numbers. |
| 3 | First audit | SEO › **Website audit** (`/website-audit`); GMB › **Project Overview › GMB Audit** | Technical, on-page, security, speed and profile scores with a list of problems. |
| 4 | Growth Plan | the **Growth Plan** button at the top of every sidebar panel | The problems from all audits turned into an ordered to-do list per area (SEO, GMB, Blogs, AI, SXO…). |
| 5 | Competitors | SEO › **Find Competitors** (`/competitor-finder`) | Who ranks on Google and Maps for your services in your area. Tick the ones that are real competitors: only ticked ones are saved. |
| 6 | Keywords | SEO › **Keywords** group (Find Keywords, Magic Tool, Prepare, Strategy Builder, My Keywords) | A saved, grouped list of keywords, each mapped to the page that should rank for it. Keywords you already worked on can be added by hand with their page. |
| 7 | Fix and index | **Website audit**, **Page Indexing** (`/page-indexing`) | Fix what the audit found; see which pages Google has indexed and send the new ones. Pages that do not need indexing (thank-you, header/footer, carts, archives) are shown as *Excluded*. |
| 8 | Content | **Blogs** section (Topic Finder, AI Article Generator, Written / Posted, Promote) | Topics from your keywords and gaps, articles written with AI, reviewed, scheduled and published to the client's site. |
| 9 | Links | SEO › **Backlinks**, **Backlink Audit**, **Backlink Checker**, **Citations & outreach** | The links pointing to the site, which are healthy, which are harmful, and where to earn new ones. |
| 10 | Local profile | **GMB** section | Posts, photos, review replies, listing details, Map Rank Tracker, local competitors. |
| 11 | AI search | **AI**, **SXO** and **ChatGPT** sections | Whether AI platforms name the brand, which prompts and sources matter, and what to improve. |
| 12 | Track and report | **Position Tracking**, **Traffic & Market**, **Reports** | Rankings and traffic over time, monthly reports and the leads they produced. |

## 3. How the screen is laid out

- **Left rail (icons):** the sections: Home, SEO, GMB, AI, Blogs, Traffic & Market, Reports, SXO, ChatGPT, Social, Ad, AI PR, Apps, Settings. Pressing one opens its panel.
- **Panel (next to the rail):** at the top the highlighted **Growth Plan** button for that section, then the numbered pages of the section in priority order. Pages marked *Soon* are not built yet and are listed last.
- **Header:** *Search any page* (Ctrl K) jumps to any page by name; **Quick actions** starts the common jobs; the bell shows notifications.
- **Project switcher:** every data page has one. Changing it re-reads the page for that project.
- **Breadcrumb and title:** the page you are on, with a one-line explanation under the title.
- **Common buttons on tables:** the filter drop-downs narrow the list, the search box finds a row, the column headings sort, **CSV**/**TXT** download what is shown, the pager at the bottom moves between pages of rows.

## 4. A first-day routine for a new client

1. **Business Onboarding:** add the business (2 minutes).
2. **Integrations & APIs:** connect Google (Business Profile, Search Console, Analytics).
3. **Dashboard / Projects:** open the project; see the first scores arrive.
4. **Growth Plan:** read the top three fixes.
5. **Find Competitors:** search each main service, tick the real competitors.
6. **Keywords:** *Find Keywords* for new ideas, and *Add my existing keywords* for the ones already worked on, then open *My Keywords* to see their positions.
7. **Website audit** and **Page Indexing:** fix the red items; send new pages.
8. **GMB:** check the profile, answer reviews, schedule a post.
9. **Reports:** download the first report for the client.

## 5. Daily and monthly routine

| When | What | Page |
|------|------|------|
| Every day | Answer new reviews, check what needs attention | GMB › Dashboard (`/gmb-profile/overview`: the *Needs attention* column and *Refresh from Google*) |
| Every day | Approve what the AI proposes | **AI Tasks & Approvals** (`/automation`) |
| Weekly | Look at ranking changes and new competitor pages | **Position Tracking**, **Competitor Watch** |
| Weekly | Publish content | **Blogs** › Written, Not Posted / Posted Blogs |
| Monthly | Backlink health and new links | **Backlinks**, **Backlink Audit** |
| Monthly | Client report | **Reports** |

---

## Contents

- [1. The big picture](#1-the-big-picture)
- [2. The twelve steps in plain words](#2-the-twelve-steps-in-plain-words)
- [3. How the screen is laid out](#3-how-the-screen-is-laid-out)
- [4. A first-day routine for a new client](#4-a-first-day-routine-for-a-new-client)
- [5. Daily and monthly routine](#5-daily-and-monthly-routine)
- [Part 1: Home section and admin pages](#part-1-home-section-and-admin-pages)
- [Part 2: SEO section, site, competitor and tracking pages](#part-2-seo-section-site-competitor-and-tracking-pages)
- [Recommended visiting order](#recommended-visiting-order)
- [Part 3: Keywords and Content](#part-3-keywords-and-content)
- [Keyword journey](#keyword-journey)
- [A. Keyword pages](#a-keyword-pages)
- [B. Content pages](#b-content-pages)
- [C. Helper tools](#c-helper-tools)
- [Not fully documented](#not-fully-documented)
- [Part 4: Link building](#part-4-link-building)
- [Link building journey](#link-building-journey)
- [Part 5 - Google Business Profile, AI Search, SXO and ChatGPT](#part-5---google-business-profile-ai-search-sxo-and-chatgpt)
- [Section A - GMB (Google Business Profile)](#section-a---gmb-google-business-profile)
- [Section B - AI search (GEO and AEO)](#section-b---ai-search-geo-and-aeo)
- [Section C - SXO (Search Experience Optimization)](#section-c---sxo-search-experience-optimization)
- [Section D - ChatGPT (your business in ChatGPT)](#section-d---chatgpt-your-business-in-chatgpt)
- [Section E - `/feature/:slug` placeholder pages](#section-e---featureslug-placeholder-pages)
- [Not documented or only partly documented](#not-documented-or-only-partly-documented)

---

*The pages below follow the sidebar. Each one lists what it is for, what is on it, what every click does, where its data comes from and where to go next. The pictures are in `screenshots/`; to refresh them run `capture-screenshots.mjs` (instructions at the top of that file).*

---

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

---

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

---

# Part 3: Keywords and Content

This part covers everything from finding keywords to writing, publishing and promoting content. All of it is written from what the screens actually do.

## Keyword journey

Keywords move through the product in a fixed order:

1. **Find.** Look for ideas in Find Keywords, Keyword Magic Tool, Keyword Magic Tool 2.0 or the Keyword Overview. Numbers come from Google (Keyword Planner and Google results).
2. **Prepare.** Pick the keywords you like and send them to Prepare Keywords. There you choose wordings, mark one keyword as Primary (the main one for a page) and others as Secondary, and set a priority.
3. **Saved.** "Add to My Keywords" stores them in Saved Keywords (My Keywords). You can also paste keywords you already worked on in the past, with the page each one belongs to.
4. **Strategy and Mapping.** Strategy Builder turns a few seed words into topics and pages. Keyword Topics groups saved keywords. Keyword Mapping gives every keyword one page on your website and warns about two pages fighting for the same keyword.
5. **Use in content.** The Use grid and "Use a keyword" page write ready text for a page, FAQ, meta data, blog, Google post, Google profile or AI questions. The AI Article Generator writes full blogs from your saved keywords.
6. **Track.** Keyword Status shows how each keyword is doing on Google (from Search Console). Position Tracking (another part of the product) checks ranks.

Content pages (Topic Finder, AI Article Generator, Written not posted, Posted Blogs, Promote, Calendar, Publishing Setup) and the helper tools (SEO Brief, Social Poster, Ads Assistant, Prompt Research) are documented after the keyword pages.

Note: the old Find Keywords sub-tabs (`/keyword-management/ai`, `/discover`, `/planner`, `/explorer`) now redirect to `/keyword-management/workspace`. `/keyword-overview` redirects to `/keyword-management/magic`.

---

## A. Keyword pages

### Find Keywords  (`/keyword-management/workspace`)
![Find Keywords](screenshots/keyword-management-workspace.png)
- **Where:** Keywords > Find Keywords
- **Purpose:** One working list of every keyword idea collected for your business, with search numbers, difficulty and where you stand. You decide which to pick and which to set aside.
- **When to use it:** At the start, or any time you want fresh keyword ideas, and when you want to shortlist keywords before preparing them.
- **What you see:** Header with the keyword count, "Find more ideas", Export CSV and "Collect keywords". Tabs (To look at, Suggested, Gaps, Almost there, Picked, Set aside). A search box, "Find new ideas in Keyword Planner", a place picker and a time select. The keyword table. A banner "Map them to pages" at the bottom, and a selection bar when rows are ticked.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Find more ideas | Opens `/keyword-management/ai` (redirects back to this page) | Jump to idea sources |
| Export CSV | Downloads the list | Share or keep a copy |
| Collect keywords / Collect again | Opens a window with one checkbox per source (AI is off by default) and a competitors link; Start calls the collect service | Pull keywords from your site, search data, competitors and optionally AI |
| Tabs (To look at, Suggested, Gaps, Almost there, Picked, Set aside) | Filters the table | Work through the list in groups |
| Search box | Filters by text | Find one keyword |
| Find new ideas in Keyword Planner | Asks Google Ads Keyword Planner for ideas from the search text | Get new ideas with volumes |
| Place picker | Chooses the area | Numbers for a country or city |
| Time select (12/6/3 months or a month) | Reloads volumes for that period | See seasonal numbers |
| Row click | Ticks or unticks the row | Select keywords |
| Pick and prepare (row) | Opens Prepare Keywords with that keyword | Shortlist one keyword |
| Set aside / Put back (row) | Hides or restores the keyword | Remove noise |
| Check (row) | Opens Keyword Overview for it | Deeper look |
| Difficulty Retry | Re-runs the difficulty score for that row | Fix a failed score |
| Map them to pages banner | Opens the Mapping tab | Next step |
| Selection bar: Pick and prepare / Set aside / Put back / Clear | Acts on all ticked rows | Bulk work |

- **Data comes from:** your database (collected keywords), Google Ads Keyword Planner (volumes, cost per click), Google results through a scraper (difficulty), Google Search Console (your rank over 90 days), competitor research, and AI (a relevance check that sends unrelated keywords to Set aside).
- **Next step:** Prepare Keywords, then Saved Keywords and Mapping.

### Keyword Magic Tool  (`/keyword-management/magic`)
![Keyword Magic Tool](screenshots/keyword-management-magic.png)
- **Where:** Keywords > Keyword Magic Tool (Keyword Research group; also reached from `/keyword-overview`)
- **Purpose:** Look up any keyword to see how hard it is, how many people search, what it costs, who ranks, and thousands of related ideas.
- **When to use it:** To check one keyword or to browse a big list of ideas for a topic.
- **What you see:** Two tabs: **Overview** and **Keyword ideas** (`?tab=ideas`).
- **Clicks (Overview tab):**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Search box, Country, Place picker (up to 5 areas), Period, Analyze | Runs the keyword analysis | Get all the numbers |
| Update metrics | Refreshes numbers | Newer data |
| Export PDF | Builds a PDF report | Share with a client |
| Track | Saves the keyword and opens Saved Keywords | Start tracking |
| Cards (Difficulty, Search volume, Cost per click, Global volume, Keyword ideas, SERP overview, People also ask, Related searches, Ads on this search) with "More" | Opens a detail window | Read the detail |
| Keyword ideas "More" | Opens the Keyword ideas tab | Browse ideas |
| SERP "See" link | Opens the Organic Rankings page view | Study a ranking page |
| People also ask and Related searches items | Re-analyzes that phrase | Follow the trail |
| Position Tracking button | Opens `/rank-tracking` | Check rankings |
| Add all ideas to the Keyword Workspace | Sends all ideas to Find Keywords | Save the ideas |

- **Clicks (Keyword ideas tab):**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Keyword box and Find keywords | Fetches ideas | Start a list |
| Database (country) select, Place picker | Sets the market | Local numbers |
| Recent chips | Re-run an earlier search (kept in your browser) | Quick repeat |
| Groups sidebar (By number / By volume, expand words) | Filters by a word in the keyword | Narrow the list |
| Segments All/Nearby, All/Questions, match type (All, Broad, Phrase, Exact, Related) | Filters the list | Focus on a kind of keyword |
| Pill filters (Volume, Index, Intent, CPC, Words, Include words, Exclude words, Clear filters) | Filters the list | Fine filtering |
| Prepare | Opens Prepare Keywords with up to 12 ticked keywords | Shortlist |
| Send N keywords | Adds them to Find Keywords (source "Keyword Magic Tool") | Keep them |
| Check KD for 10 shown | Gets difficulty for 10 rows | See difficulty |
| Update, Export CSV | Refresh or download | Keep a copy |
| Keyword link, wand icon | Opens Overview, or finds ideas for that keyword | Drill down |

- **Data comes from:** Google Ads Keyword Planner (volume, cost, competition), Google results with Moz authority scores (difficulty, about a minute per keyword), Google autocomplete and AI for related ideas.
- **Next step:** Prepare Keywords or Find Keywords; Track to Saved Keywords.

### Keyword Overview  (`/keyword-overview`)
![Keyword Overview](screenshots/keyword-overview.png)
- **Where:** Keyword Research group (reached through the Keyword Magic Tool)
- **Purpose:** This address just forwards to the Keyword Magic Tool Overview tab. `/keyword-overview/ideas` forwards to its Keyword ideas tab. The keyword is kept in the web address as `?q=` so it is analyzed automatically.
- **When to use it:** When another page links you here (for example the "Check" button).
- **What you see:** The Keyword Magic Tool page (see above).
- **Clicks:** Same as Keyword Magic Tool above; there is nothing separate to click.
- **Data comes from:** Same as Keyword Magic Tool.
- **Next step:** Track the keyword, or go to Prepare Keywords.

### Keyword Magic Tool 2.0  (`/keyword-management/magic2`)
![Keyword Magic Tool 2.0](screenshots/keyword-management-magic2.png)
- **Where:** Keywords > Keyword Magic Tool 2.0 (badge "New")
- **Purpose:** A newer view that groups keyword ideas into topics, plus a bulk checker for up to 100 keywords at once.
- **When to use it:** To plan topics around a keyword, or to test a long pasted list.
- **What you see:** Keyword search plus Database select, and two tabs: **Overview and Research** and **Bulk Analysis**.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Keyword search and Database | Loads the keyword | Start |
| Keyword card: volume, difficulty ring, global volume bars, intent, CPC, competition | Shows numbers | Judge the keyword |
| View topics | Jumps to the topic ideas | Plan topics |
| Topic card (total volume, keywords, topics, intent bar, top 3 competitors) | Shows the topic summary | Size the topic |
| Research topic ideas tabs (Keywords / Topics) | Switch lists | See keywords or topics |
| Topics sidebar | Filters to a topic | Narrow |
| Filters (text, All/Questions, Volume, difficulty band) | Filters the table | Narrow |
| Check KD | Gets difficulty for that row | See difficulty |
| Save keywords | Adds ticked rows to Find Keywords (label "Keyword Magic Tool 2.0") | Keep them |
| Export | Downloads CSV | Share |
| Bulk Analysis: paste box, Try an example, Analyse N keywords | Looks up volumes for all pasted keywords, then difficulty in small groups | Rank a long list |
| Bulk tiles and Verdict column | Show checked count, searches a month, average difficulty and "Worth going for" (difficulty under 30 and 100+ searches) | Spot easy wins |
| Band filter, Save keywords, Export | Filter, save to Find Keywords, download | Next actions |

- **Data comes from:** Google Ads Keyword Planner (volumes), Google results with Moz scores (difficulty), AI and your database.
- **Next step:** Find Keywords, then Prepare Keywords.

### Prepare Keywords  (`/keyword-management/prepare`)
![Prepare Keywords](screenshots/keyword-management-prepare.png)
- **Where:** Keywords > Prepare Keywords
- **Purpose:** Turn rough keywords into the exact wordings you will use, and decide which is Primary and which are Secondary.
- **When to use it:** After picking keywords elsewhere and before saving them.
- **What you see:** Keyword chips (from `?k=`, or your first 12 saved ones). Step 1 "pick": suggestions for each keyword. Step 2 "roles": Our keywords table and a Secondary keywords card. A sticky bottom bar.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Add / remove chip | Changes the keywords being prepared | Set the list |
| Kind chips (Wordings, Near me, In a place, With your services, Rising, What people type, Buying words, Related, Your own) | Filters suggestions | Browse ways to say it |
| Pencil (reword) | Edits a wording and looks up its volume | Fine-tune |
| Select, Select all shown, Clear selection | Choose suggestions | Build the list |
| Own wording form | Adds your own phrase | Add what you know |
| Next: Primary / secondary | Moves to roles | Step 2 |
| Role (Primary / Secondary), Priority (High / Medium / Low), X | Sets or removes | Organise |
| Find secondary keywords / Refresh | Asks for supporting keywords | Fill gaps |
| Secondary chips | Add that keyword | Quick add |
| Back | Returns to step 1 | Change picks |
| Add to My Keywords | Saves them with role, priority and source, marks them picked in Find Keywords, quietly checks ranks, then opens Saved Keywords | Finish |

- **Data comes from:** your database, Google Keyword Planner (volumes), Google autocomplete, your services and areas, and AI.
- **Next step:** Saved Keywords.

### Keyword Strategy Builder  (`/keyword-management/strategy`)
![Keyword Strategy Builder](screenshots/keyword-management-strategy.png)
- **Where:** Keywords > Strategy Builder
- **Purpose:** Enter up to 5 seed words and get a full plan of topics and pages (a main page keyword with supporting keywords).
- **When to use it:** When starting a site or a new service and you want a page-by-page plan.
- **What you see:** Seed box, stat tiles, preset buttons, a Topics and pages / Table view toggle, topic cards with pages and keywords.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Seeds (up to 5, kept in `?s=`) | Sets the starting words | Define the plan |
| Create strategy / Rebuild the plan | Builds the plan | Get topics and pages |
| Presets: Best for Strategy, Quick Conversions, More Potential Traffic, All Pages | Re-ranks pages | Choose your goal |
| View toggle (Topics and pages / Table) | Changes layout | Read it your way |
| Topic expand | Shows pages inside | Detail |
| Page checkboxes | Choose pages | Select what to keep |
| Prepare (per page) | Opens Prepare Keywords for that page | Refine |
| Add N keywords of M selected pages / Add all pages | Saves keywords (main one Primary/High, others Secondary/Medium, up to 300), checks ranks, opens Saved Keywords | Adopt the plan |
| Export | Downloads the plan | Share |
| Link to Keyword Topics | Opens topics tab | Group your saved ones |

- **Data comes from:** Google Keyword Planner, search results, AI grouping and your database.
- **Next step:** Saved Keywords, then Keyword Mapping.

### Saved Keywords  (`/keyword-management/tracked`)
![Saved Keywords](screenshots/keyword-management-tracked.png)
- **Where:** Keyword Research group > Saved Keywords (called My Keywords in the Keywords menu)
- **Purpose:** The keywords you decided to work on, with volume, difficulty, rank and what page each belongs to.
- **When to use it:** To review your list, check positions, add old keywords, and open the next action for each one.
- **What you see:** Header buttons, tabs (All, My List, Blog Ideas, Competitors), filters, the table, bulk bar and pager.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Save keywords | Window: type up to 12 keywords, one per line; opens Prepare Keywords | Add new ones properly |
| Add my existing keywords | Window: paste one per line, optionally with page address and start year (separated by comma, tab or a bar). A live preview table (Keyword, Page, Since) shows up to 300. Submit saves them as tracked (Primary if a page is given, source "Already used") and then checks positions from Search Console (28 days). Already saved ones just get the page and details updated | Bring in keywords you worked on before and track how they perform |
| Export | Downloads CSV | Share |
| Tabs All / My List / Blog Ideas / Competitors | Filter by where the keyword came from | Organise |
| Search, Difficulty, Intent, Volume, Added filters | Filter rows | Narrow |
| Check positions | Reads your Google positions (first 25) | See rank |
| Keyword link | Opens Keyword Magic Tool for it | Deeper look |
| Mapping status | Opens Keyword Mapping | See page match |
| Track position icon | Opens Position Tracking for it | Rank history |
| View trend icon | Opens Keyword Magic Tool for it | Trend |
| More menu: Track in Position Tracking, Open Position Tracking, Prepare variations, Map to a page, Status and next step, Export this keyword, Remove from list | Each does what it says | Per-keyword actions |
| Bulk bar: Export, Remove, Clear | Acts on ticked rows | Bulk |
| Pager | Next pages | Browse |

Rows show badges such as Primary, Secondary, High priority, a topic and "Existing since YYYY". Missing difficulty is filled automatically in batches of 10.
- **Data comes from:** your database, Google Search Console (position), Google results (difficulty) and Keyword Planner (volume, cost).
- **Next step:** Keyword Mapping, Keyword Status, or write content.

### Keyword Topics  (`/keyword-management/topics`)
![Keyword Topics](screenshots/keyword-management-topics.png)
- **Where:** Keywords > Keyword Topics
- **Purpose:** Group your saved keywords into topics so each topic can get one page.
- **When to use it:** After you have a good list of saved keywords.
- **What you see:** Stats, view buttons (All topics, Missing a page, On more than one page, Ranking on Google, Not grouped), and topic cards. The header text on screen reads "Keyword Strategy Builder".
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| View buttons | Filter topics | Find problems |
| Group into topics with AI | Asks AI to cluster the keywords | Auto-organise |
| Export CSV | Downloads | Share |
| Choose pages link | Opens Mapping | Assign pages |
| Pencil | Rename a topic | Tidy |
| Move keyword (select) | Moves a keyword to another topic | Fix grouping |
| Where to use | Opens the usage window | Plan usage |
| Write | Opens the blog writer with the keyword | Write |
| Choose page / Change page | Opens Mapping | Assign page |

- **Data comes from:** your database and AI.
- **Next step:** Keyword Mapping.

### Keyword Mapping  (`/keyword-management/mapping`)
![Keyword Mapping](screenshots/keyword-management-mapping.png)
- **Where:** Keywords > Keyword Mapping (also holds the Use grid, `/keyword-management/use`)
- **Purpose:** Give every keyword a page on your website, find pages that need to be made, and warn when two pages compete for the same keyword.
- **When to use it:** After saving keywords and when your website has been crawled.
- **What you see:** If you have no saved keywords or no crawl, links to Find Keywords / Website Audit. Otherwise four views: **Keywords N**, **Pages N**, **To create N**, **Status and risks**. Progress text "x/y keywords have a page".
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| View buttons | Switch view | Move around |
| Save the mapping | Stores the page choices | Confirm |
| Brief buttons (developer brief) | Download or copy a brief for a developer | Hand over work |
| Keywords view: use grid, filters All/Used/Weak/Not used, area tick boxes (Website, FAQ/AEO, Meta, Blog, Google post, Google profile, AI), suggestion cards with Copy, plan/unplan, create the page, "Where to add", "Write it", Export CSV | Mark where a keyword is used, copy ready text, jump to create | Plan usage |
| Pages view: "Your pages" table (Main keyword, Searches, Also on this page, Status, Overview/Open/Check keyword) | Shows each page and its keyword | Check pages |
| Page overview window | Reads the page live, highlights keyword words, lists what to add (title, heading, description, first paragraph, sections) with copy text | Improve a page |
| To create: Make a Page / Blog post, suggested address, Copy brief, Write, Download briefs (.md) | Prepare new content | Fill gaps |
| Status view: counts (Not mapped, Mapped, Optimization required, New page required, Completed), cannibalization risks, duplicate targeting | Shows problems | Fix clashes |
| Row buttons Optimize / New page / Done | Set the status | Track progress |
| Bulk bar: Put on this page, Make main, Make supporting, Set status | Change many keywords | Bulk work |

`?page=` or `?keyword=` in the address opens the page overview.
- **Data comes from:** your database (saved keywords), the website crawl, and AI for suggestions.
- **Next step:** Use a keyword (write text), then Keyword Status.

### Use a keyword  (`/keyword-management/use/:purpose`)
![Use a keyword](screenshots/keyword-management-use-purpose.png)
- **Where:** Keywords > Keyword Mapping > "Where to use" and Use grid links
- **Purpose:** Gives ready-to-paste text for one keyword for one purpose.
- **When to use it:** When you are ready to put a keyword onto a page, FAQ, meta data, blog, Google post, Google profile or AI question.
- **What you see:** A keyword select, purpose buttons (Page, FAQ, Meta data, Blog, Google post, Google profile, AI questions; a check means used, a dot means planned), and text blocks.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Keyword select | Picks a saved keyword | Choose |
| Purpose buttons | Prepare text for that purpose | Choose where |
| Copy / Copy everything | Copies text | Paste elsewhere |
| Open button | Opens blog writer, Google posts, Google profile editor, AI questions, or your page | Go do it |
| Back to the Use grid | Returns to mapping Keywords view | Back |

The text is a draft built from your business facts.
- **Data comes from:** your database and AI.
- **Next step:** Publish the content, then check Keyword Status.

### Keyword Status  (`/keyword-management/status`)
![Keyword Status](screenshots/keyword-management-status.png)
- **Where:** Tracking > Keyword Status
- **Purpose:** Shows which saved keywords are working on Google and what to do next for each.
- **When to use it:** Regularly, to see progress.
- **What you see:** A summary line, a notice if your Google account is not linked, filters and a table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Check positions now | Opens Position Tracking | Refresh ranks |
| Filters All / Working / Can climb / Weak / Not showing / Not checked | Filter | Focus |
| Search, Export CSV | Find, download | Keep |
| Used where link | Opens the Use page | See use |
| Page | Opens the page | Look |
| Actions (the one suggested next step) | Goes to the suggested action | Act |

Columns: Keyword, Status, Position (with change), Impressions, Clicks, Searches, Potential per month (modelled). Working = page 1 with clicks; Can climb = page 1 without clicks or page 2; Weak = page 3 or lower; Not showing = no impressions.
- **Data comes from:** Google Search Console (last 28 days), Keyword Planner and your database.
- **Next step:** Fix weak keywords (write or improve the page).

---

## B. Content pages

The Content Studio page is titled "AI Blog Studio & Autonomous Content Engine". Visible tabs: Trending Topics Radar, AI Blog & Article Writer, Written not posted, Posted Blogs, Promote & Track Links, Publishing Calendar & CMS Queue. The Publishing Setup tab is reachable from the sidebar but has no tab button.

### Topic Finder  (`/ai-content-generation/trends`)
![Topic Finder](screenshots/ai-content-generation-trends.png)
- **Where:** Content Ideas > Topic Research (sidebar), Content > Topic Finder
- **Purpose:** Find what people are searching for and which topics are rising, so you know what to write about.
- **When to use it:** Before writing a blog.
- **What you see:** Search box, seed chips (from your keywords), Location and Period selects, a 12-month chart summary, Top queries and Rising queries tables.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Search box | Looks up a topic | Find ideas |
| Seed chips (up to 6) | Search with that seed | Quick start |
| Location (19 countries), Period (3/6/12 months) | Reload numbers | Right market |
| Filters Intent / Change / Competition | Filter tables | Narrow |
| Checkbox (up to 10) | Select topics | Batch |
| Write it | Sends the topic to the blog writer | Start writing |
| Write an article | Same, for the selection | Start writing |
| "did you mean" hint | Retry with the spelling | Fix typos |

- **Data comes from:** Google Ads Keyword Planner (with monthly history) and your tracked keywords.
- **Next step:** AI Article Generator.

### AI Article Generator  (`/ai-content-generation/blog`)
![AI Article Generator](screenshots/ai-content-generation-blog.png)
- **Where:** Content Ideas > SEO Writing Assistant (badge AI), Content > AI Article Generator
- **Purpose:** Writes a full blog post from a topic and keywords, checks it, and publishes it.
- **When to use it:** To create a blog post. `?topic=` or `?keyword=` pre-fills it.
- **What you see:** Six steps: Topic and Intent, AI Draft, Images and Analysis, Real Details, Quality Checks, Publish and Schedule.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Topic field | Sets the topic | Start |
| My Keywords toggle (list with sort, "Meant for blogs" filter, Export, "Add to this blog") | Picks from saved keywords | Reuse research |
| Generate Keywords / Regenerate Secondary Keywords | Asks AI for primary and secondary keywords with volumes | Set keywords |
| Article length (Short about 850, Standard about 2,000, Long about 2,500 words) | Sets length | Size |
| Next: Choose SEO Title | Goes to titles | Step on |
| Regenerate Titles, edit title (30 to 60 characters) | Gets 5 SEO title options | Choose title |
| Suggest Blog titles (35 to 90) | Suggests the H1 | Pick heading |
| Back to keywords | Goes back | Change |
| Next: Generate Blog | Runs research and writes the article, live progress | Write |
| Step 2 editor: slug (AI button, Use the primary keyword), Break into short chunks, Add a keyword to those paragraphs, meta description AI, Update heading only, Regenerate article for this title, featured image, HTML editor / Preview toggle, downloads, Regenerate content | Edit the draft | Polish |
| Preview tabs (Article, Blog details page, Blog list; Desktop / Mobile), Refresh with my edits, Use another post | Preview on your site design | Check look |
| Save changes | Stores edits (unsaved edits can be restored) | Keep work |
| Step 3 Images and Analysis | Checks the images | Image quality |
| Step 4 Real Details: Include button | Inserts a true sentence (name, place, phone, site, service) | Add facts |
| Step 5 Quality Checks | Runs 11 checks and the SEO checklist | Final review |
| Step 6 destination cards (WordPress, React.js, Next.js, HTML) | Choose where to publish | See Publishing Setup |
| Promote this blog and track the links | Opens Promote for this article | Next step |
| View all articles, Back to my blogs and a new topic | Navigate | Move on |

- **Data comes from:** AI (writing), Google Keyword Planner (volumes), Google results (research), your website crawl and business facts.
- **Next step:** Publish, then Promote.

### Written, not posted  (`/ai-content-generation/articles`)
![Written, not posted](screenshots/ai-content-generation-articles.png)
- **Where:** Content > Written, Not Posted
- **Purpose:** All articles you have written, with status, and what to do with each.
- **When to use it:** To finish, schedule, retry or delete articles.
- **What you see:** Toggle "Not posted yet N / All N", a link to Posted Blogs, filters and article cards. The list refreshes itself.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Not posted yet / All toggle | Changes list | Focus |
| Posted Blogs link | Opens Posted Blogs | Go live |
| Filters All / Drafts / Scheduled / Published / Failed / Writing, search | Filter | Find |
| Export CSV | Download | Keep |
| Review and edit | Opens the editor | Edit |
| Downloads | Save article files | Offline copy |
| Schedule | Opens the schedule window | Plan |
| Publish now | Publishes | Go live |
| Retry now, Reschedule, Cancel schedule | Fix a schedule | Manage |
| Retry writing | Restarts a failed write | Recover |
| View on website | Opens live post | Check |
| Delete post (WordPress and React) | Removes it from the website | Take down |
| Delete (double confirm) | Removes the article | Clean up |

- **Data comes from:** your database and your connected website.
- **Next step:** Posted Blogs or Calendar.

### Posted Blogs  (`/ai-content-generation/posted`)
![Posted Blogs](screenshots/ai-content-generation-posted.png)
- **Where:** Content > Posted Blogs
- **Purpose:** The blogs that are live, plus those already on your site.
- **When to use it:** To see live posts, add old ones, or take one down.
- **What you see:** Views: Live, Not posted yet, Found on my website, Removed.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Fetch from my website | Reads your sitemap and lists blogs (runs by itself the first time the list is empty) | Import |
| Add a blog already on my site | Window: title, address, optional keyword | Add one |
| Write a new blog | Opens the writer | New post |
| Found on my website: tick, Add N ticked, Add all (up to 40) | Adds found blogs | Bulk import |
| View blog | Opens it | Look |
| Take down | Removes it from the website (WordPress or React) | Unpublish |
| Delete | Removes it from website and list | Remove |
| List only | Removes from the list only | Tidy |

- **Data comes from:** your database, your website sitemap, and the connected CMS.
- **Next step:** Promote and Track Links.

### Promote & Track Links  (`/ai-content-generation/promote`)
![Promote and Track Links](screenshots/ai-content-generation-promote.png)
- **Where:** Content > Promote and Track Links
- **Purpose:** Plan where to share a live blog and check that links to it really exist. Nothing is posted for you.
- **When to use it:** After a blog is live.
- **What you see:** A list of live blogs with search on the left; on the right "Open the blog" and the promotion card (live link, tiles for places, posted, confirmed, not found, progress bar). If nothing is live, a prompt to go to Posted Blogs.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Blog list and search | Choose a blog | Select |
| Open the blog | Opens the live post | Look |
| Check all links | Checks every place's link | Verify |
| Copy link, Open | Copy or open the blog address | Share |
| Where competitors post, Top blogging platforms | Suggested places | Ideas |
| Your promotion plan cards | Write an overview for a place, paste your post address, link is checked | Track |
| Add another platform (name, optional page, Add / Cancel) | Adds a place | Custom |
| Find more places for links | Opens Backlinks opportunities | More ideas |

- **Data comes from:** your database, competitor research and checks of the pages you paste.
- **Next step:** Re-check later, and watch rankings.

### Content Calendar & CMS  (`/ai-content-generation/calendar`)
![Content Calendar](screenshots/ai-content-generation-calendar.png)
- **Where:** Content Ideas > Content Calendar and CMS, Content > Content Calendar (`/content-calendar` redirects here)
- **Purpose:** See scheduled and published posts on a month grid.
- **When to use it:** To plan posts or fix failed ones.
- **What you see:** Month grid (Monday to Sunday), a status legend with counts, post chips. Refreshes every 30 seconds.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Previous, Today, Next, Refresh | Change month | Navigate |
| A day | Opens the schedule window: pick a draft, destination, date, AM/PM time (default India time) | Plan |
| A post chip | Opens details | Manage |
| Cancel schedule, Reschedule, Retry now, Review and edit | Manage the post | Fix |

- **Data comes from:** your database and your website connection.
- **Next step:** Posted Blogs, then Promote.

### Publishing Setup  (`/ai-content-generation/publishing`)
![Publishing Setup](screenshots/ai-content-generation-publishing.png)
- **Where:** Content > Publishing Setup (`/website-builder` redirects here)
- **Purpose:** Connect your website so posts can be sent to it.
- **When to use it:** Once, before publishing.
- **What you see:** "Blog publishing setup" and four destination cards with Connected / Not connected: WordPress, React.js Website, Next.js Website, HTML Website.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| WordPress: web address box and Detect / Detect again | Reads your site technology | Find the right method |
| WordPress methods (WordPress, GitHub, Ghost, Shopify, Webhook) | Choose a method; each shows its own fields | Connect |
| WordPress username and application password | Fields (password stored encrypted) | Sign in |
| GitHub: repository, branch, posts folder, file format, site address, address pattern, token | Fields | Publish through GitHub |
| Ghost and Shopify: site address and key | Fields | Connect |
| Webhook: endpoint, signing secret with Generate and Copy | Fields | Send signed posts |
| Test and connect | Tests and connects | Finish |
| Re-check, Disconnect | Re-test or remove (asks confirm) | Maintain |
| Save as draft / Publish now / Schedule, then the action button | Sends this article | Publish |
| Update post as draft / Update and publish | Updates a post already on the site | Edit live |
| View website, Delete post | Open or remove the live post | Manage |
| Held by bevisibe for later (trash icon) | Cancels a pending scheduled post | Manage |
| React.js panel and HTML panel | Own connect forms | Not read in detail |
| Next.js panel: With admin panel (uses the React panel) or Without admin panel (signed webhook with copyable receiver code, "Copy code") | Connect Next.js | Connect |

- **Data comes from:** your database, your website (detected by reading the homepage, headers and API) and the connected CMS.
- **Next step:** Publish from the AI Article Generator.

---

## C. Helper tools

### SEO Brief Generator  (`/seo-brief`)
![SEO Brief](screenshots/seo-brief.png)
- **Where:** Content > SEO Brief Generator
- **Purpose:** A plan for one keyword to beat the pages that rank for it.
- **When to use it:** Before writing, or when briefing a writer.
- **What you see:** Keyword input and a Generate button; then cards: Title and description, Outline (H2/H3), How to beat the pages that rank, Questions to answer, Terms to include, Internal link ideas, Ranking now.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Generate brief | Builds the brief | Plan |
| Copy brief | Copies text | Paste |
| Download .md / Download document (.html) | Saves a file | Share |

- **Data comes from:** live Google results when available (otherwise AI plus Keyword Planner), and AI.
- **Next step:** AI Article Generator.

### Social Poster  (`/social-poster`)
![Social Poster](screenshots/social-poster.png)
- **Where:** Social > Social Poster
- **Purpose:** Writes ready posts for social platforms. Nothing is posted.
- **When to use it:** When you need social text for a topic.
- **What you see:** Topic box, platform checkboxes (Facebook, Instagram, X, LinkedIn, Google Business post; the first three are ticked), tone select (friendly, professional, playful, urgent), and a result card per platform.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Platform checkboxes, tone select | Set options | Choose |
| Write posts | Creates posts | Generate |
| Copy (per card) | Copies the post | Paste into the platform |

Each card shows a length badge against the platform limit, a call to action and an image idea.
- **Data comes from:** AI and your business facts.
- **Next step:** Copy and post yourself.

### Ads Launch Assistant  (`/ads-assistant`)
![Ads Assistant](screenshots/ads-assistant.png)
- **Where:** Ads > Ads Launch Assistant
- **Purpose:** Plans a Google Ads campaign from your saved keywords. Nothing is created or spent.
- **When to use it:** Before setting up ads.
- **What you see:** Goal select (Leads, Phone calls, Bookings, Website visits), optional daily budget, then campaign name and bidding, ad groups (keywords, negative keywords, headlines up to 30 characters, descriptions up to 90 characters), extensions, and a "Before you launch" checklist.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Goal and budget | Set the aim | Shape plan |
| Plan campaign | Builds the plan | Generate |
| Copy group | Copies one ad group | Paste into Google Ads |

- **Data comes from:** your saved keywords, AI and business facts.
- **Next step:** Create the campaign in Google Ads yourself.

### Prompt Research  (`/ai-questions`)
![Prompt Research](screenshots/ai-questions.png)
- **Where:** AI research > Prompt Research
- **Purpose:** Finds the questions people ask AI assistants about your topics, so you can track whether AI mentions you.
- **When to use it:** For AI search (GEO) work.
- **What you see:** A Find questions button, the saved question list.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Find questions / Find new questions | Uses up to 5 tracked keywords (one Google search credit each) and saves the questions | Collect |
| Track in AI answers (per question) | Adds it to AI answer tracking; the row shows a Tracking badge | Monitor |

- **Data comes from:** Google search results (one credit per keyword), your tracked keywords and your database.
- **Next step:** Watch the AI visibility pages.

---

## Not fully documented

- React.js and HTML publishing panels were not read line by line; they are described only from the shared destination cards.
- Details of the image analysis, SEO checklist, featured image and layout check components inside the blog writer were not inspected.
- Screenshots are referenced by name only; the image files are not created here.

---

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

---

# Part 5 - Google Business Profile, AI Search, SXO and ChatGPT

This part covers four areas of the platform. Every page below is described from what its screen code does. Screenshots are expected at `docs/workflow/screenshots/<slug>.png`.

Common behaviour that applies to nearly every page in this part:

- Most pages work on **one project at a time**. The project is chosen in the project switcher at the top of the page; the page then reloads for that project. (The GMB Dashboard `/gmb-profile/overview` is the exception: it lists all projects.)
- Pages that need a connected Google profile are wrapped in an **access gate**. If the project has no Google connection yet, the page shows the steps to connect instead of numbers.
- Buttons labelled "Sync now" or "Fetch new reviews from Google" read fresh data from the Google Business Profile API and save it in the database.

---

## Section A - GMB (Google Business Profile)

**What this section is.** The GMB section manages every client's Google Business Profile (the listing that appears on Google Maps and Search): profile details, hours, photos, posts, reviews, search statistics, competitors, local SEO, reports and the Google account connection. Changes saved here are sent to Google; numbers shown here are read from Google and stored.

**Suggested order to visit:**

1. GMB Dashboard (`/gmb-profile/overview`) - pick a project and see who needs attention.
2. Project Overview, then GMB Audit, then Profile & optimization - fix the profile.
3. Performance - see how customers find and use the profile.
4. Reviews & Reputation, Posts, Photos - day-to-day work.
5. Map Rank Tracker and Maps Competitors - see where the business ranks.
6. Local SEO and AI Recommendations - decide what to fix next.
7. Tasks & Activities, Sync History, Reports - manage and report to the client.
8. Settings & Integrations - connect or change the Google account (usually done first for a new client).

Sidebar group names used below: **GMB > Dashboard**, **GMB > Project** (Project Overview, Performance, Reviews, Posts, Photos), **GMB > Listings & Rankings**, **GMB > Optimization**, **GMB > Manage**, **GMB > Settings**.

### GMB Dashboard - all projects  (`/gmb-profile/overview`)
![GMB Dashboard - all projects](screenshots/gmb-profile-overview.png)
- **Where:** GMB > GMB Dashboard
- **Purpose:** One page that shows every client project side by side: whether Google is connected, rating, reviews waiting for a reply, posts, photos, profile updates, and results from the last 30 days. It also lists what needs attention for each client.
- **When to use it:** At the start of the day or week to see which clients need work, and to jump into one client's profile.
- **What you see:** Heading "All projects" with an "Updated ... ago" stamp and the **Refresh from Google** button; an amber notice if Google could not be read for some projects; a row of eight tiles (Projects, Need attention, Profile views 30 d, Customer actions 30 d, Reviews to reply, Posts 30 d, Photos added 30 d, Profile updates 30 d); then a "Projects" table with a filter switch and search; a footer note linking to monthly reports.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Refresh from Google | Forces every connected project to be read from Google right now, then reloads the table. The page also does a gentle refresh on its own when it opens (projects synced in the last 10 minutes are skipped). | Get live numbers instead of the last saved sync. |
| Show projects switch: All / Need attention / Connected / Not connected | Filters the table rows. | Narrow the list to problem projects or unconnected ones. |
| Search projects box | Filters rows by project name. | Find one client quickly. |
| Page size selector (10 / 25 / 50) and pager | Changes rows per page / page. | Browse long lists. |
| Export (CSV, "all-projects") | Downloads the table as a file. | Share or archive the list. |
| Column headers | Sort the table by that column. | Rank clients, e.g. most reviews waiting. |
| Project name / avatar in a row | Opens that project's own overview (`?project=<id>`) and selects it as the active project. | Move from the overview to one client. |
| Open button at the end of a row | Same as clicking the project name. | Same. |
| "Monthly reports" link in the footer | Goes to `/gmb-profile/reports`. | Reach client reports. |

  Row columns: Project (name, category, city), Google (Connected or Not connected, verification state, last sync), Rating, Review replies (waiting, replied and new in 30 days), Posts (published, scheduled, drafts), Photos (total, added), Updates (profile changes, services, last change), Customer actions 30 d (calls + directions + website clicks with change arrow and mini graph), Views 30 d, and **Needs attention** (up to three reasons, or a green "All clear" badge).
- **Data comes from:** The platform database (saved Google syncs and actions taken in the software) through the portfolio endpoint; "Refresh from Google" calls the Google Business Profile API per connected project.
- **Next step:** Open a project (Project Overview), or go to Reports.

### Project Overview  (`/gmb-profile/project`)
![Project Overview](screenshots/gmb-profile-project.png)
- **Where:** GMB > Project > Project Overview
- **Purpose:** The home screen of one client's Google profile: connection status, headline numbers, what to fix next and progress month by month.
- **When to use it:** When you open a client to see how the profile is doing.
- **What you see:** A "← All projects" link when you arrived from the dashboard; a client bar (name, category, address, Connected / Needs attention / Not connected with the Google email, last synced time, verification status, "New profile" button, "Sync now" or "Connect Google account" button); a "listing status" helper if the profile is not linked; three small tabs (Overview, GMB Audit, Profile & optimization); then, in a blue panel "Your business on Google": interaction count for 30 days, a Profile strength ring, six tiles (Average rating, Search views, Maps views, Calls, Directions, Website clicks), eight quick shortcut tiles, and a "new review" banner when there are unseen reviews. Below it, "Progress month by month" with four growth tiles (Profile views, Calls, Directions, Website clicks) and a growth chart/table. In the right column: "Share your profile" card (link and QR code), "Add missing information" card, and "Fix next" card (top five gaps).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| ← All projects | Returns to `/gmb-profile/overview`. | Go back to the portfolio. |
| Connect Google account (top card, client bar) | Opens a window to sign in to Google and choose which business to add. | Link a client to Google for the first time. |
| Find by email (shown when not linked) | Opens a panel to find a business on Google Maps by its business email (public data). | Add a profile without signing in. |
| Create new profile / New profile | Opens a form to create a new Google Business Profile from the project's details. | Start a profile for a business that has none. |
| Sync now | Reads reviews, photos, hours and performance from Google again and refreshes the page. | Pull the newest data. |
| Overview / GMB Audit / Profile & optimization tabs | Go to `/gmb-profile/project`, `/gmb-profile/gmb-audit`, `/gmb-profile/profile` (keeping the selected project). | Move between the three project views. |
| Quick tiles: Edit profile, Read reviews, Photos, Posts, Performance, Advertise, Get profile QR, Ask for reviews | Go to profile editor, reviews, `/media-management`, `/google-posts`, performance, settings, scroll to the share card, and reviews respectively. A red dot on "Read reviews" means unanswered reviews. | One-click shortcuts to the common jobs. |
| Reply (on the new-review banner) | Opens the reviews tab. | Answer a fresh review. |
| Dismiss (on the banner) | Marks the notification as read. | Clear the banner. |
| Reports and client link (in Progress month by month) | Opens the Reports tab. | Share results with the client. |
| Share your profile card (copy link / QR) | Copies the review-and-profile link or shows the QR code for this business. | Put the link on receipts or at the counter. |
| Add (in "Add missing information") | Opens the relevant place in a new tab to add the missing item. | Fill gaps Google rewards. |
| See all recommendations | Opens AI Recommendations. | See the full checklist. |

- **Data comes from:** Google Business Profile API (saved by sync) for ratings, views, calls, directions, website clicks, verification; profile strength and "Fix next" are calculated by the platform from the profile checklist (not a Google score); the database for notifications and monthly history.
- **Next step:** GMB Audit for a deep check, or Profile & optimization to fix the gaps.

### GMB Audit  (`/gmb-profile/gmb-audit`)
![GMB Audit](screenshots/gmb-profile-gmb-audit.png)
- **Where:** GMB > Project > Project Overview > "GMB Audit" tab (also in the sidebar group)
- **Purpose:** A scored health check of the Google profile across nine areas ("pillars") with the exact fix for every problem.
- **When to use it:** When taking on a client, before a monthly report, or after big profile changes.
- **What you see:** Header "GMB Audit Dashboard" with action buttons; four tiles (overall score with grade, Critical Fixes, Opportunities, Passed Checks); an "audited profile snapshot" of the live Google data; a filter strip (All Checks, Fix Needed, Can Improve, Passed) with a search box; the list of checks with their findings and fixes; a "High-Impact Action Queue", a "Score Breakdown by Pillar", and "Direct Actions & Shortcuts" (Geo-Grid Rank, Upload Media, Reply to Reviews, Create Post).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Auto-optimize with AI | Asks the AI to write ready-to-use profile improvements (suggested text) and shows them on the page. | Get drafted fixes without writing them yourself. |
| Download report | Saves the whole audit as an HTML file named `gmb-audit-<client>-<date>.html`. | Share or archive the audit. |
| PDF | Opens the audit in a new window for printing or "Save as PDF" (pop-ups must be allowed). | Make a PDF. |
| Re-scan Profile | Re-runs the audit with the latest Google data. | Check after changes. |
| Critical Fixes / Opportunities / Passed tiles | Click to filter the list to that status; click again to clear. | Focus on one group. |
| Filter strip (All / Fix Needed / Can Improve / Passed) | Filters the checks. | Same. |
| "Filter parameter..." search box | Filters checks by name or summary. | Find a specific check. |
| A check row | Opens it to show findings and the fix; failing checks open by default. | Read what to do. |
| Direct Actions: Geo-Grid Rank, Upload Media, Reply to Reviews, Create Post | Go to the Map Rank Tracker, Photos, Reviews and Posts pages. | Jump to the place where the fix is made. |

- **Data comes from:** Live Google Business Profile data plus the platform's own scoring against Google local-SEO guidelines (the audit endpoint); AI suggestions come from the AI engine.
- **Next step:** Profile & optimization to fix items, then Re-scan.

### Profile & optimization  (`/gmb-profile/profile`)
![Profile & optimization](screenshots/gmb-profile-profile.png)
- **Where:** GMB > Project > Project Overview > "Profile & optimization" tab
- **Purpose:** View and edit the Google Business Profile: name, categories, contact, address, description, services, highlights, hours and FAQs. Saved changes are sent to Google.
- **When to use it:** To correct or complete a profile.
- **What you see:** Heading "Business Profile" and four sub-tabs: **Live from Google**, **Edit profile**, **Hours**, **Q&A / FAQs** (the sub-tab is kept in the address as `?sub=`; old links `/gmb-profile/live`, `/hours`, `/faq` map here).
- **Clicks (page level):**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Live from Google | Shows the profile exactly as Google holds it now. | Verify what is public. |
| Edit profile | Shows the step-by-step editor with a live Google-style preview. | Change profile details. |
| Hours | Shows the opening-hours editor. | Change hours. |
| Q&A / FAQs | Shows the FAQ editor. | Keep answers for customers and AI. |

#### Live from Google (sub-tab)
- **What you see:** Cards: "Profile on Google" ("As it is on Google right now"), "Opening hours", "Photos (n)", "Posts (n)" (updates, offers and events), "Reviews", and "Searches that found the profile" (last 3 full months by monthly impressions, with a search box).
- **Clicks:** "Connect Google account" or "Reconnect" (opens the Google sign-in window), the keywords search box, and links on photos/posts. It is read-only.
- **Data:** Google Business Profile API (`/gbp/live`), stored from the last sync.

#### Edit profile (sub-tab)
- **What you see:** A cover/logo header with a "Linked to Google" or "Not linked to Google" badge; a completeness ring ("% complete") with six step buttons: **Basics, Contact, Location, About, Services, Highlights**; the form for the chosen step; Back / Next buttons ("Step n of 6"); a "Waiting for Google to show your changes" notice after saving; a "Google's rules for this profile" box that checks text as you type (red items must be fixed; amber items are allowed but risky); a sticky save bar (Discard, Save changes); and on the right a **live preview** "How it looks on Google" with Directions / Call / Website / Book buttons and Overview, Reviews, Photos, About tabs. Under the form: tabs **Google report**, **Autopilot** and **Target market**; and for linked profiles the Google category, address, service-area and attribute cards.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Step buttons (Basics ... Highlights) and Back / Next | Switch the step. | Move through the form. |
| Business name field | Warns "Looks keyword-stuffed" if the name has words like "best" or "cheap". | Avoid suspension. |
| "Google shows ... as the main category: use it" | Copies Google's category into the field (unlinked profiles). | Match Google. |
| Add another phone number / remove icon | Adds or removes an extra number (max 2). | Extra contact numbers. |
| Book an appointment link and "Add another button" | Adds booking/order/reserve/delivery/takeaway/shop buttons with a link each; the help box shows which buttons Google offers for this category. | Create buttons on the Google listing. |
| "write a post with a Book button" link | Goes to Posts. | Alternative when no booking button is offered. |
| Write with AI (About step) | The AI drafts the description (600-750 characters advised) which you review and edit. | Faster description. |
| Add to the description / Add as a service (when a keyword brought you here) | Inserts the prepared sentence or service. | Use a keyword idea from the keyword tools. |
| Add service / Paste the services list from Google / Add these services | Add rows or paste a list (one per line); each row shows "Saved", "Changed" or "Not saved yet". | Maintain services and prices. |
| Highlights box (type + Enter) and × | Adds or removes a tag. | Short highlight tags. |
| Category, Address, Service area, Attributes cards: "Save categories to Google", "Save address to Google", "Save to Google", "Save attributes to Google" | Sends that item to Google. Changing the address may trigger re-verification. | Edit things Google needs in its own format. |
| Check now (waiting notice) | Asks Google whether the changes are live yet. | Confirm publication. |
| Discard / Save changes | Reverts, or saves to the database and sends to Google (message says if it was pushed, confirmed or under review). | Publish edits. |
| Preview buttons and tabs | Open maps, call, website, booking link; switch preview tabs. | Check how it looks. |
| Google report / Autopilot / Target market tabs | Show the public Google report, AI-prepared drafts waiting for approval, and the target-market card. | Extra help while editing. |

- **Data:** Platform database (PATCH of the business), then Google Business Profile API; rule checks on the server; description by the AI engine; preview partly from the public Google Maps listing (Places API).

#### Hours (sub-tab)
- **What you see:** Open status card (open / temporarily closed / opening date); "Opening hours" week editor with quick actions; "Special hours" (festivals and holidays); more-hours card (extra hour types); a sticky "Save hours" bar.
- **Clicks:** quick-hours actions and day editors, "Add day" (special hours: date, name, Open/Closed, times, remove icon), "Save hours" (saves and sends to Google).
- **Data:** Database and Google Business Profile API.

#### Q&A / FAQs (sub-tab)
- **What you see:** Card "Questions & answers" with a note that Google is replacing public Q&A with AI answers.
- **Clicks:** Add (new row), Question and Answer fields with a remove icon, **Save FAQs** (saves to the project), **Copy FAQ schema** (copies FAQ markup to paste on the website).
- **Data:** Database; the schema is generated in the browser.
- **Next step for the whole page:** Performance to see the effect, or Posts and Photos.

### Performance  (`/gmb-profile/performance`)
![Performance](screenshots/gmb-profile-performance.png)
- **Where:** GMB > Project > Performance
- **Purpose:** Shows how customers find the profile and what they do (views, calls, directions, website clicks, bookings).
- **When to use it:** Weekly or monthly to track results.
- **What you see:** A period switch (Last 7 days / Last 28 days) with the date range and comparison range; stat cards (profile views, customer actions, Search and Maps impressions, website clicks, calls, directions, bookings) each with the change arrow and a mini daily graph; a bar chart "Profile views per week" (Google Search and Google Maps); and "Monthly search keywords" table (searchable, sortable by impressions, paged).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Last 7 days / Last 28 days | Reloads figures for that period against the same-length previous period. | Compare periods. |
| Keyword search box (shown with more than 10 keywords) | Filters the keyword table. | Find a search term. |
| Keyword column headers and pager | Sort and page. | Browse keywords. |

  If no daily numbers exist the page tells you to press Sync on the Google profile (Google reports each day about two days late).
- **Data comes from:** Google Business Profile Performance API (synced daily), stored in the database.
- **Next step:** Reports, or Local SEO.

### Reviews & Reputation  (`/reviews`)
![Reviews & Reputation](screenshots/reviews.png)
- **Where:** GMB > Project > Reviews & Reputation (also the AI-search-neutral "Reviews" step)
- **Purpose:** Reply to every review, ask customers for reviews, and see what customers talk about.
- **When to use it:** Daily or whenever the dashboard shows "reviews waiting".
- **What you see:** Page title "Reviews" with three tabs: **Review inbox**, **Review requests**, **Replies on Google** (opened with `?tab=`; the old `/gmb-profile/reviews` redirects to `?tab=google`).
- **Clicks (tabs):**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Review inbox | Shows five stat tiles (Average rating, Reviews here, Reply rate, Waiting for a reply, Negative unanswered), the review list, a rating breakdown and "What customers talk about" topic tags. | Work through reviews. |
| Review requests | Shows the Ask-for-a-review tools. | Collect new reviews. |
| Replies on Google | Shows the live reviews from Google with reply editing, plus the AI replies waiting for approval (Autopilot). | Reply directly on Google. |

#### Review inbox
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| All / Waiting for reply / 1-2 stars / 4-5 stars | Filters the list. | Triage. |
| Sync from Google | Pulls new reviews from Google (only if a profile is linked). | Get the latest. |
| Draft all | The AI drafts a reply for every review without one (English). | Save time. |
| Reply language (English / Hindi / Marathi) | Chooses the language of the draft. | Reply in the customer's language. |
| Draft reply / Redraft | The AI writes a reply for that review. | Starting point. |
| Write / Edit / Done | Opens the text box so you can change the reply. | Edit before sending. |
| Approve & post | Saves the reply and posts it to Google (message says whether Google confirmed it; if not linked it is only saved). | Publish the reply. |

  Reviews no longer listed by Google are marked "Not on Google now" and cannot be replied to.
- **Data:** Database (synced reviews) and Google Business Profile API; replies drafted by the AI engine.

#### Review requests
- **What you see:** Cards "Ask for a review", "Review link", "Review rules we enforce".
- **Clicks:** Customer name and Phone or email fields; WhatsApp / SMS / Email choice; **Open WhatsApp / SMS / Email** (opens that app with a ready message containing the Google review link - needs the profile's Place ID); **Copy link**.
- **Data:** The Place ID saved in the database; nothing is sent by the platform itself.

#### Replies on Google
- **What you see:** AI reply drafts waiting (Autopilot), four tiles (Average rating, Total reviews, Unanswered, Response rate), "Rating distribution", and the "Reviews" card.
- **Clicks:** **Fetch new reviews from Google**; Unanswered / All switch; per review **Reply** or **Edit reply**, **Write with AI**, **Post reply to Google** / **Update reply on Google**, **Copy the reply**, **Open on Google Maps**, **Cancel**, and **Delete reply** (removes your reply on Google; the review stays, asks to confirm twice).
- **Data:** Google Business Profile API and database.
- **Next step:** Posts, or Reports.

### Posts  (`/google-posts`)
![Google Posts](screenshots/google-posts.png)
- **Where:** GMB > Project > Posts
- **Purpose:** Write, schedule and publish Google posts (updates, offers, events) and see which are live, scheduled, draft or failed, with link clicks.
- **When to use it:** For weekly posting on each client's profile.
- **What you see:** Autopilot panel (AI drafts waiting for approval); a "Posts (n)" table with columns Heading and text, Type, Status, Date, Button, Clicks, Actions; filters for Status (Live, Scheduled, Draft, Failed); search; export.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| AI draft | Creates this week's post draft in the approval queue. | Quick content idea. |
| New post | Opens the "New post" window. | Write a post. |
| Status filter / search / export / paging | Filter, search, download table. | Manage many posts. |
| Open (arrow icon) | Opens the post on Google. | See it as customers do. |
| Edit (pencil) | Edits a live post on Google (text, button and, for offers/events, dates). | Fix a live post. |
| Edit & approve / Open | Opens the AI-prepared draft to change text, picture or time, then approve it. | Approve autopilot drafts. |
| Post now | Publishes a draft/scheduled post at once. | Publish immediately. |
| Schedule / Change time | Opens "When should it go live?" (date and time, at least 5 minutes ahead; up to 180 days) and then Schedule post. | Plan ahead. |
| Unschedule | Returns the post to draft; nothing is sent. | Cancel a schedule. |
| Delete (bin) | Removes a live post from Google or deletes a draft (double confirmation). | Clean up. |

- **New post window:** type tabs What's new / Offer / Event; **Picture** (drag, paste, **Upload photo**, **Profile photos**, paste a public image link, "Create a picture from the words", "Make it again"); title, text and hashtags; **AI** write (heading, text and hashtags from the topic or picture) and "suggest hashtags"; button type (Book, Order online, Learn more, Sign up, Call now) and link; offer fields (coupon, redeem link, terms, dates); event dates and times; timing choice **Save as draft / Post now / Schedule**; the live preview on the right; footer **Cancel** and **Save draft / Post now / Schedule post**. A picture is required to post or schedule; text is limited to 1500 characters.
- **Data comes from:** Database (posts), Google Business Profile API (publish, edit, delete, live list), Google Analytics tagged links for the click counts, and the AI engine for drafts and pictures.
- **Next step:** Performance to see the result; Photos.

### Photos & Media  (`/media-management`)
![Photos & Media](screenshots/media-management.png)
- **Where:** GMB > Project > Photos
- **Purpose:** Upload and delete photos and videos on the Google profile and check the photo checklist.
- **When to use it:** To add real photos regularly (10 or more is the target).
- **What you see:** Heading "Photos & Media"; an Autopilot panel for queued photos; the "Photos and videos (n)" manager with a grid; a right-hand "Photo checklist" card (photo count, bar, "10 or more photos", "Cover photo set", "Logo set") and, for projects not linked to Google, a "Cover photo and logo" card.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| All / Photos / Videos switch | Filters the grid. | Browse media. |
| Photo category selector | Chooses the type (exterior and others) for the next upload. | Label photos for Google. |
| When to send: Upload now / Schedule: I approve first | "Now" sends straight to Google; "Schedule" queues the photo for approval and a later photo day (not for videos). | Control timing. |
| Upload photo or video (Choose photo to schedule) | Opens the file picker (JPG/PNG, MP4 up to 25 MB here). | Add media. |
| Paste a public image link + Add link | Sends that image address to Google. | Add by link. |
| Size rules (hover) | Shows Google's size rules. | Avoid rejection. |
| Delete icon on a tile | Removes it from Google after double confirmation. | Remove a bad photo. |
| Cover photo URL / Logo URL + Save (unlinked projects) | Saves the addresses in the project. | Set images without Google. |

- **Data comes from:** Google Business Profile API (media list, upload, delete) and the database for queued photos.
- **Next step:** Posts, or the GMB Audit to see the effect.

### Map Rank Tracker  (`/rank-tracking/geo`)
![Map Rank Tracker](screenshots/rank-tracking-geo.png)
- **Where:** GMB > Listings & Rankings > Map Rank Tracker
- **Purpose:** Shows where the business ranks in the Google Maps results for chosen keywords, by area and as a street-by-street grid around the business pin.
- **When to use it:** To prove local visibility and see which areas are weak.
- **What you see:** Page "Position Tracking" with a sticky tab row (Page positions, the Landscape views, **Maps ranking** is the one opened by this address). Inside it a switch: **By area and keyword** (default) and **Street grid around the pin**.
- **Clicks - By area and keyword:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Add an area box (search Google Maps or click the map) | Adds an area (suburb or region) with its map pin. | Choose where to measure. |
| x on an area chip | Removes the area. | Drop an area. |
| Keyword chips (up to 12) | Select or deselect keywords; your tracked keywords are offered. | Choose what to measure. |
| Add another keyword + Add (or Enter) | Adds a keyword from your list. | More terms. |
| Measure N areas x M keywords | Searches each keyword on Google Maps as if from the centre of each area (about areas x keywords requests) and saves the rank. | Take a measurement. |
| Area tile | Opens that area's record by keyword. | See detail. |
| "Every area, every keyword" table | Shows rank chips (green top 3, amber 4-10, orange 11-20, dash = not in top 20) with arrows for change since last time; searchable, sortable, exportable. | Compare areas. |
| Close (area detail) | Closes the detail table (position, before, who is shown ahead, when measured). | Return. |

- **Clicks - Street grid around the pin:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Keyword box | Chooses which keyword to scan or view. | Pick the search. |
| Grid and Radius selectors | Choose grid size (e.g. 5 x 5) and radius (1 to 10 km). | Set the scan area. |
| Run scan | Starts a scan; the page waits and then shows the result. | Measure the grid. |
| Scan all | Scans every keyword in the table (up to 10; asks to confirm when live Google requests will be made). | Bulk scan. |
| Earlier scan selector, Export grid CSV | Shows an older scan; downloads every point. | Compare and share. |
| "Use the map grid anyway" | Shows the grid view when no live source is connected (sample data). | Preview. |
| Result blocks | Tiles Top-3 coverage, Average rank, Found in top 20, Data source; rank-on-a-map grid; "Average rank over time"; "Who beats you here". | Interpret results. |

- **Data comes from:** Google Maps / Places search (needs `GOOGLE_PLACES_API_KEY` on the server; otherwise the grid is shown as sample data), saved scans in the database.
- **Next step:** Maps Competitors or Local SEO.

### Maps Competitors  (`/gmb-profile/competitors`)
![Maps Competitors](screenshots/gmb-profile-competitors.png)
- **Where:** GMB > Listings & Rankings > Maps Competitors
- **Purpose:** Finds businesses that show up around the client on Google Maps and compares their public listings with the client's.
- **When to use it:** To see gaps in reviews, photos, website and categories.
- **What you see:** Heading "Competitor Analysis"; cards "You and your competitors" (sorted by review count), "Your profile against theirs", "What this means for you", and "Go deeper" links.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Find competitors / Search again | Searches Google Maps for nearby competitors (disabled if the project lacks what it needs). | Build the list. |
| Add one | Opens "Add a competitor": name, website (their-site.com) and Google Maps link; **Add competitor** / **Cancel**. | Add a rival by hand. |
| Remove (per competitor) | Deletes it from the list. | Tidy up. |
| Go deeper links: Competitor finder, Competitor watch, Compare domains and more | Open those pages (`/competitor-finder`, `/competitor-watch`, `/compare-domains`, ...). | Website-side competitor work. |

- **Data comes from:** Public Google listings (Places API) read and checked the same way as the client's, stored in the database.
- **Next step:** Local SEO.

### Local SEO  (`/gmb-profile/local-seo`)
![Local SEO](screenshots/gmb-profile-local-seo.png)
- **Where:** GMB > Optimization > Local SEO
- **Purpose:** Scores how findable the business is on Maps and Search and lists the biggest gaps first.
- **When to use it:** To plan the next optimisation steps.
- **What you see:** Heading "Local SEO"; a score with bands Strong / Needs work / Weak / Not measured; "How the score is worked out"; "Do these next" (single-step fixes); "Where you rank for local searches"; "Go deeper" cards (Map rank tracker, Keyword research, Site audit and more).
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Check rankings now | Checks Google positions for the tracked keywords now (disabled with no keywords). | Refresh ranks. |
| Add suggested keywords (seed keywords) | Fills keywords from the business details when none exist. | Get started. |
| Open (on each "Go deeper" or fix card) | Goes to the page that fixes it. | Act on a gap. |

- **Data comes from:** Google Business Profile data, tracked keyword positions (external rank provider) and the platform's own calculation.
- **Next step:** AI Recommendations or Map Rank Tracker.

### AI Recommendations  (`/gmb-profile/ai`)
![AI Recommendations](screenshots/gmb-profile-ai.png)
- **Where:** GMB > Optimization > AI Recommendations
- **Purpose:** Profile score and a ranked checklist of what to fix first. (The name says AI, but the score is calculated by the platform from the profile.)
- **When to use it:** To decide the next fix on a profile.
- **What you see:** "Profile score" ring with Relevance, Distance and Prominence bars; "Alerts" (Critical / Warning); "Profile checklist" sorted by impact with ticks and the fix text for each missing item.
- **Clicks:** **Edit profile** (opens Profile & optimization > Edit profile).
- **Data comes from:** Platform calculation from the saved profile (score endpoint).
- **Next step:** Edit the profile, then re-check.

### Tasks & Activities  (`/gmb-profile/tasks`)
![Tasks & Activities](screenshots/gmb-profile-tasks.png)
- **Where:** GMB > Manage > Tasks & Activities
- **Purpose:** Shows what is waiting for approval for this client and the history of changes made.
- **When to use it:** To see what the platform or AI has queued and what was done.
- **What you see:** A summary with **Open approvals**; a "Waiting for approval (n)" table (search, export) with **Review** per row; "Activity history" (latest first, searchable).
- **Clicks:** Open approvals / Review go to `/automation`; search and export.
- **Data comes from:** Database (tasks and activity log).
- **Next step:** AI Tasks & Approvals (`/automation`).

### Sync History  (`/gmb-profile/sync`)
![Sync History](screenshots/gmb-profile-sync.png)
- **Where:** GMB > Manage > Sync History
- **Purpose:** Shows when data was last pulled from Google and what was done on the profile month by month.
- **When to use it:** To check freshness or prove work done.
- **What you see:** "Last synchronisation" card (time, any last error); "What we did in <Month>" log with month arrows, category filter chips and a table of actions with proof of what was sent to Google.
- **Clicks:** **Sync now**; previous/next month arrows; category chips; **Export CSV**.
- **Data comes from:** Database activity log and the Google connection record.
- **Next step:** Reports.

### Reports  (`/gmb-profile/reports`)
![Reports](screenshots/gmb-profile-reports.png)
- **Where:** GMB > Manage > Reports
- **Purpose:** Builds the client's monthly Google profile report and a live link the client can open without signing in.
- **When to use it:** Monthly, to deliver results.
- **What you see:** Heading "Reports"; month chooser; cards for the month ("<Month> ..." results), "Audit scores", "Search positions" ("Tracked searches and where they stand on Google"), "Next steps" ("The biggest fixes from the latest audits"), "Live report link for your client", and "Reports sent".
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Download PDF | Downloads the month's report as PDF. | Send to client. |
| Download Excel (CSV) | Downloads the figures. | Spreadsheet use. |
| Email report | Opens a window: enter the client's address then **Send PDF** (disabled if email is not set up on the server). | Send directly. |
| Print | Prints the page. | Paper copy. |
| Make the link | Creates a public link that always shows the latest results with graphs. | Live client view. |
| Copy / Open | Copies or opens the link. | Share. |
| New link | Makes a new link; old links stop working at once. | Revoke access. |
| Switch off | Turns the public link off. | Stop sharing. |
| Rewrite with AI | The AI rewrites the report's summary wording. | Plain-language summary. |
| Link to Local SEO | Opens Local SEO. | Fix items shown. |

- **Data comes from:** Database (saved Google syncs, audits, tracked keyword positions), AI engine for wording; email via the server's SMTP.
- **Next step:** Back to Project Overview or Local SEO.

### Settings & Integrations  (`/gmb-profile/settings`)
![Settings & Integrations](screenshots/gmb-profile-settings.png)
- **Where:** GMB > Settings > Settings & Integrations
- **Purpose:** The Google account connection for this client, verification, who can manage the profile, advertising and the delete option.
- **When to use it:** When connecting a client, verifying the listing, adding a manager or removing the profile.
- **What you see:** Cards "Connected Google account" (account email, status, access role, mapped location, verification), "Integrations", **Verification**, "People with access", "Advertise on Google", and (linked profiles) a danger card to delete the profile on Google.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Connect another account / add locations (or Connect Google account) | Opens the Google sign-in and business picker. | Link or add more profiles. |
| All connected accounts / Open integrations | Go to `/google-integrations`. | Manage Search Console, WordPress, disconnect accounts (admin only). |
| Verification: start, then **Verify** (enter the PIN, at least 3 characters) | Asks Google to verify the business and completes it with the code. | Needed before editing hours, posting or replying. |
| Invite (manager email) / remove a person | Adds or removes a manager on Google. | Share access. |
| Plan ads with our assistant / Open Google Ads | Go to the ads assistant / Google Ads. | Promote the listing. |
| Delete on Google | Deletes the profile on Google after typing the exact business name. | Remove a listing (final). |

- **Data comes from:** Google Business Profile API and the database.
- **Next step:** Project Overview after connecting.

### Other `/gmb-profile/:tab` addresses
These addresses are accepted by the same screen. They have no separate sidebar item or have been moved:

| Address | What it shows |
|---|---|
| `/gmb-profile` | The same as `/gmb-profile/overview` (all-projects page, or one project when `?project=<id>` is added). |
| `/gmb-profile/posts`, `/gmb-profile/photos` | The Posts and Photos pages above (also reached through `/google-posts` and `/media-management`). |
| `/gmb-profile/reviews` | Redirects to `/reviews?tab=google`. |
| `/gmb-profile/traffic` | Redirects to `/traffic` (website traffic lives in the SEO section). |
| `/gmb-profile/live`, `/hours`, `/faq` | Open Profile & optimization on the matching sub-tab. |
| `/gmb-profile/audit`, `/insights` | Aliases of AI Recommendations and Performance. |
| `/gmb-profile/aeo`, `/gmb-profile/geo` | A small hub page ("AEO" and "GEO: Generative Engine Optimization") with cards that link on: AI content and FAQ generation, AI search visibility tracking (`/geo-optimization`), Domain overview, Backlink intelligence. Each card has an **Open** button. The sidebar "AEO Dashboard" item points to `/gmb-profile/aeo`. |

---

## Section B - AI search (GEO and AEO)

**What this section is.** AI search tracking measures whether AI assistants (Gemini, Groq, NVIDIA models, Claude) name the business when someone asks a question like "best dentist near me". The platform stores a list of questions ("prompts"), asks each connected AI engine, saves the answers and works out visibility, mentions, links ("citations"), competitors and which business facts the AI recognises. All numbers come from those saved answers, nothing is estimated.

**Suggested order to visit** (this matches the sidebar numbering):

1. AI Readiness (`/ai-readiness`) - is the website ready?
2. Prompt tracking: add questions, press **Run now** once.
3. Visibility Overview, then Prompt Tracking, Cited Sources, Brand Performance, Perception.
4. Competitor Research.
5. Improve: AI Content Analysis, GEO Audit, Recommendations, llms.txt.

The main hub is `/geo-optimization` ("GEO Dashboard") with tabs; the sidebar also opens single views at `/ai/...` addresses that show one tab without the tab row.

### GEO Dashboard  (`/geo-optimization`)
![GEO Dashboard](screenshots/geo-optimization.png)
- **Where:** AI Search > Overview > GEO Dashboard
- **Purpose:** Home of AI search tracking for the selected project: how visible the brand is inside AI answers, by engine and over time.
- **When to use it:** After running the AI check, for a weekly read of AI visibility.
- **What you see:** A blue info bar ("Each prompt is asked to every connected AI engine ... read as a trend") with a source label and the **Run now** button; a tab row (Overview, AI visibility, Prompt tracking, Brand mentions, AI citations, Competitors, AI content, Entities, GEO audit, Recommendations, llms.txt); the selected tab's content; and under most tabs a "How to start" (before the first run) or "How to improve this score" guide with up to four steps and links.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Run now | Asks every prompt to every connected AI engine (about a minute), then refreshes; shows "Checking..." and a message if no engine answered within 5 minutes (check the keys in Data Sources). | Take a new measurement. |
| Tabs | Switch the view (the tab is kept in the address, e.g. `/geo-optimization/prompts`). | Move between views. |
| Guide step links | Go to the page where that step is done (Add prompts, Write content, Entity analysis and so on). | Follow the advice. |

- **Overview tab:** six tiles (AI visibility score with change vs last week, AI brand mentions, AI citations, Share of voice, Prompts tracked, Competitor mentions); "AI platform performance" (bar per engine); "AI visibility trend" (weekly chart, needs two weeks); "Prompt tracking" top five (Mentioned / Not mentioned / Not checked) with **View all**; "Competitor comparison" with **View all**; "GEO optimization health" meters; "Recommended actions" cards with **All recommendations** and **Fix this** links.
- **Data comes from:** AI engines (Gemini, Groq, NVIDIA, Claude) answers saved in the database; recommended actions come from the growth fix plan.
- **Next step:** Prompt tracking, then improve content.

### AI visibility tab  (`/geo-optimization/visibility`) and Visibility Overview  (`/ai/visibility`)
![Visibility Overview](screenshots/ai-visibility.png)
- **Where:** AI Search > 2 AI research > Visibility Overview
- **Purpose:** How often AI platforms name the brand, per platform and over time.
- **When to use it:** To see which AI engine ignores the brand.
- **What you see:** Tiles (Overall visibility and one per engine, up to four); "Visibility trend by platform" chart; "Visibility share" donut; "Top performing prompts" (named by the most engines); "Prompts to win" (no engine names you).
- **Clicks:** Run now (on the GEO tab version only); otherwise read-only. The `/ai/visibility` page shows just this view with the title "Visibility Overview" and no tab row or Run now bar.
- **Data comes from:** Saved AI answers.
- **Next step:** Prompt Tracking.

### Prompt Tracking  (`/ai/prompts`, also `/geo-optimization/prompts`)
![Prompt Tracking](screenshots/ai-prompts.png)
- **Where:** AI Search > 3 Monitor in AI > Prompt Tracking
- **Purpose:** Manage the questions asked to the AI and see, per question, whether and where the brand is named.
- **When to use it:** To add real customer questions (aim for 30 to 100) and find questions you lose.
- **What you see:** Tiles (Prompts tracked, Mentioned, Not mentioned, Avg. position, Coverage); a "Prompts (n)" table with columns Search prompt, Platforms (a chip per engine), AI result (Mentioned / Not mentioned / Not checked / Checking...), Position, Last checked, Answers, delete; filter buttons All / Mentioned / Not mentioned / Not checked; an Add-a-prompt box.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Add a prompt box + Add (or Enter) | Saves a new prompt (at least 3 characters); the example text uses your category and area. | Track a new question. |
| Filter buttons | Filter the table by result. | Focus. |
| Answers (per row) | Opens the engine answers for that prompt; click again to close. | Read what each AI said. |
| Bin icon | Removes the prompt after double confirmation (past answers stay in history). | Stop asking it. |
| Run now (on the GEO tab version) | Asks the engines. | Refresh answers. |

- **Data comes from:** Database prompts and saved AI answers.
- **Next step:** Cited Sources and Brand Performance.

### Cited Sources  (`/ai/sources`, also `/geo-optimization/sources` "AI citations")
![Cited Sources](screenshots/ai-sources.png)
- **Where:** AI Search > 3 Monitor in AI > Cited Sources
- **Purpose:** Shows which pages and websites AI platforms link to in their answers, and how often they link to the client's own site.
- **When to use it:** To find sites to get listed on and which of your pages are cited.
- **What you see:** Tiles (Total citations, Citing platforms, Unique pages, Citation growth vs last week); "Citations trend" chart; "Citations by platform" donut; "Top cited pages" and "Top cited sources" tables (sortable, paged).
- **Clicks:** Table sorting and paging only (and Run now on the GEO tab version).
- **Data comes from:** Saved AI answers (URLs the AI cited).
- **Next step:** Create or improve content, or llms.txt.

### Brand Performance  (`/ai/brand`, also `/geo-optimization/mentions` "Brand mentions")
![Brand Performance](screenshots/ai-brand.png)
- **Where:** AI Search > 3 Monitor in AI > Brand Performance
- **Purpose:** Where and how AI platforms mention the brand, including tone.
- **When to use it:** To check accuracy and sentiment of mentions.
- **What you see:** Six tiles (Total mentions, Unique prompts, Across platforms, Positive, Neutral, Negative); "Mentions trend"; "Mentions by platform"; "Recent brand mentions" table (platform, prompt, snippet, position, sentiment, checked date).
- **Clicks:** Table sorting, paging, search only.
- **Data comes from:** Saved AI answers.
- **Next step:** Perception, or fix wrong facts at the source.

### Perception  (`/ai/perception`, also `/geo-optimization/entity` "Entities")
![Perception](screenshots/ai-perception.png)
- **Where:** AI Search > 3 Monitor in AI > Perception
- **Purpose:** Checks the people, services and places the AI uses to recognise the business: organisation, category, services, location, phone, website.
- **When to use it:** To see which business facts are missing or not yet seen in AI answers.
- **What you see:** Tiles (Entity score, Entities in profile, Recognised by AI, Missing); "Detected entities" table with status Recognised by AI / In profile, not seen in AI / Missing; "Entity health" donut with a link to edit the profile.
- **Clicks:** Table controls; link to Profile & optimization (`/gmb-profile/profile`).
- **Data comes from:** The business profile in the database compared with the saved AI answers.
- **Next step:** Edit the profile and website.

### Competitor Research  (`/feature/ai-competitors`)
![Competitor Research](screenshots/feature-ai-competitors.png)
- **Where:** AI Search > 2 AI research > Competitor Research (also `/geo-optimization/competitors`)
- **Purpose:** Which brands each AI platform names instead of you.
- **When to use it:** After the AI check, to see rivals and lost prompts.
- **What you see:** If no answers are saved: a message and an **Open Prompt Tracking** button. Otherwise: a tab row "All platforms" plus one per engine; tiles (Your visibility, Top competitor, Competitors named, Prompts lost); "Brands across all platforms" table; "Competitors by platform" matrix (all-platforms tab); "Prompts where a competitor is named instead of you".
- **Clicks:** Platform tabs; table sorting, paging, export.
- **Data comes from:** Saved AI answers.
- **Next step:** Write content for lost prompts.

### AI Readiness  (`/ai-readiness`)
![AI Readiness](screenshots/ai-readiness.png)
- **Where:** AI Search > 1 AI readiness > AI Readiness
- **Purpose:** Shows how ready the website is for AI search, read from the latest Website Audit.
- **When to use it:** First step in AI search.
- **What you see:** If there is no audit: "Run the Website Audit first" with an **Open Website Audit** button. Otherwise four tiles (AI Search Health, Site Health, Pages crawled, Errors) and "What to fix for AI search" with a count per issue, plus an "Open the full audit" link.
- **Clicks:** Open Website Audit / Open the full audit (go to `/website-audit`).
- **Data comes from:** The project's finished Website Audit in the database (it never runs a second audit).
- **Next step:** Fix the issues, then llms.txt and Page X-Ray.

### Other GEO Dashboard tabs
Each opens inside `/geo-optimization/<tab>` with the Run now bar above.

### AI content tab  (`/geo-optimization/content`)
![AI Content Analysis](screenshots/geo-optimization-content.png)
- **Where:** AI Search > 4 Improve > AI Content Analysis
- **Purpose:** Shows the GEO and AEO scores of pages already analysed in Page X-Ray.
- **When to use it:** To find pages AI will not quote.
- **What you see:** Tiles (GEO readiness, AEO answer score, Pages analysed, Avg. words, Pages to improve under 60); "Content analysis by page" table (page, GEO, AEO, GEO checks passed, words, checked).
- **Clicks:** **Open** (per row, opens Page X-Ray for that page); "Run Page X-Ray" link when empty.
- **Data comes from:** Page X-Ray results saved in the database.
- **Next step:** Page X-Ray, then rewrite.

### GEO audit tab  (`/geo-optimization/audit`)
![GEO Audit](screenshots/geo-optimization-audit.png)
- **Where:** AI Search > 4 Improve > GEO Audit
- **Purpose:** One GEO score from five areas.
- **When to use it:** To pick the weakest area.
- **What you see:** "Overall GEO score" ring; "Audit summary" rows for Content, AI visibility, Prompt coverage, Citations, Entities, each with a meter and a link (Analyse pages, See visibility, Open prompts, See citations, Review entities); "Fix next" (top three GEO fixes).
- **Clicks:** The five row links and the "Fix this" links on the fix cards.
- **Data comes from:** Saved AI answers, Page X-Ray scores, business profile, growth fix plan.
- **Next step:** Recommendations.

### Recommendations tab  (`/geo-optimization/recommendations`)
![GEO Recommendations](screenshots/geo-optimization-recommendations.png)
- **Where:** AI Search > 4 Improve > Recommendations
- **Purpose:** Every open GEO fix, most serious first; each is also a task in the growth plan.
- **What you see:** Cards with title, why, severity badge (High, Medium, Low) and a "Fix this" link.
- **Clicks:** Fix this.
- **Data comes from:** The growth fix plan.
- **Next step:** Do the fix, then re-run the AI check.

### llms.txt tab  (`/geo-optimization/files`)
![llms.txt](screenshots/geo-optimization-files.png)
- **Where:** AI Search > 1 AI readiness > llms.txt
- **Purpose:** Gives a ready-made summary file for AI crawlers built from the business profile (name, category, services, contact).
- **What you see:** Card "llms.txt" with the file text and a note to allow AI crawlers in robots.txt.
- **Clicks:** **Copy**.
- **Data comes from:** Business profile in the database. The file is not published by the platform; you place it on the website yourself.
- **Next step:** Publish on the website.

The tabs "Competitors" (`/geo-optimization/competitors`), "Brand mentions", "AI citations", "Entities", "AI visibility" and "Prompt tracking" are the same views as Competitor Research, Brand Performance, Cited Sources, Perception, Visibility Overview and Prompt Tracking described above.

---

## Section C - SXO (Search Experience Optimization)

**What this section is.** SXO looks at what happens after a person finds the site on Google: do they click, stay, read and convert, and is the page fast. It combines Google Analytics 4, Google Search Console, Google PageSpeed (Core Web Vitals) and the growth fix plan. If Analytics or Search Console is not connected, the page says so (with a Connect link) instead of showing guesses.

**Suggested order to visit:** SXO Dashboard, then Search Experience, User Behaviour, Content Engagement, Conversion Tracking, Page Experience (UX), Core Web Vitals, then SXO Audit and Recommendations. All screens share the same stored readings; the first visit says "Reading Google Analytics and Search Console for the first time ... fills in by itself".

### SXO Dashboard  (`/sxo`)
![SXO Dashboard](screenshots/sxo.png)
- **Where:** SXO > SXO Dashboard
- **Purpose:** One score (0-100) for search experience plus the main traffic and engagement figures.
- **When to use it:** For a weekly overview of how visitors from Google behave.
- **What you see:** Tiles (SXO score, Organic traffic, Engaged sessions, Conversion rate, Avg. engagement time, Bounce rate); "SXO performance trend" (visits and conversions by week); "SXO score breakdown" donut with five areas (Search visibility, Content experience, Page experience, User engagement, Conversion optimisation); "Core Web Vitals" (LCP, INP, CLS from real visitors, or lab scores); "User behaviour overview"; "Content engagement" bars; "Conversion funnel" (visits, engaged sessions, conversions); "Top SXO landing pages"; "SXO audit summary"; "Top recommendations"; a score-over-time card; a footnote with the period (last 90 days) and read time.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Connect it (in the "Google Analytics is not connected" box) | Goes to `/search-insights?tab=analytics`. | Connect GA4. |
| All pages | Goes to `/search-insights?tab=analytics`. | Full landing-page list. |
| A landing page path | Opens that page on the client's site in a new tab. | Check the page. |
| Open audit | Goes to `/website-audit`. | Run or read the site audit. |
| View all (Top recommendations) | Goes to `/plan/sxo`. | Growth plan. |
| A recommendation title | Goes to the page that fixes it. | Act on it. |

- **Data comes from:** Google Analytics 4 and Search Console (saved readings), Google PageSpeed / Chrome field data, the growth fix plan.
- **Next step:** The measuring tabs below.

### Search Experience  (`/sxo/search`)
![Search Experience](screenshots/sxo-search.png)
- **Where:** SXO > Measure the experience > Search Experience
- **Purpose:** How people find the site on Google and whether they click.
- **What you see:** Tiles (Search visibility, Click-through rate, Avg. position, Impressions); "Search performance" (clicks and impressions by week); "Searches by device" donut; "Top search queries" table (Query, Clicks, Impressions, CTR, Position); "Pages that show but are not clicked".
- **Clicks:** Table sorting, search, paging. No buttons. Needs Search Console (else a "Search Console is not connected" notice with a Connect link to `/search-insights`).
- **Data comes from:** Google Search Console.
- **Next step:** Improve titles and descriptions on low-click pages (On-page SEO).

### User Behaviour  (`/sxo/behavior`)
![User Behaviour](screenshots/sxo-behavior.png)
- **Where:** SXO > Measure the experience > User Behaviour
- **Purpose:** How visitors use the site.
- **What you see:** Tiles (Users, Page views, Pages per session, Bounce rate); "User engagement trend"; "Traffic by device"; "New and returning visitors"; "Where visitors are" (top cities).
- **Clicks:** Read-only. Needs Google Analytics.
- **Data comes from:** Google Analytics 4.
- **Next step:** Content Engagement.

### Content Engagement  (`/sxo/content`)
![Content Engagement](screenshots/sxo-content.png)
- **Where:** SXO > Measure the experience > Content Engagement
- **Purpose:** Which pages and content types hold attention.
- **What you see:** Tiles (Avg. time per visit, Scroll rate, Content interaction, Conversion rate); "Engagement by content type" (by first folder of the page address); "Top engaging pages" (pages with at least 20 visits; page, avg. time, engagement, visits).
- **Clicks:** Page links open the page in a new tab; table sorting and paging. Needs Google Analytics.
- **Data comes from:** Google Analytics 4.
- **Next step:** Conversion Tracking.

### Conversion Tracking  (`/sxo/conversions`)
![Conversion Tracking](screenshots/sxo-conversions.png)
- **Where:** SXO > Measure the experience > Conversion Tracking
- **Purpose:** The actions Analytics counts as conversions (key events) and where they come from.
- **What you see:** Tiles (Total conversions, Conversion rate, Key events set up, Converting pages); "Conversion funnel"; "Conversions by source" (or "Visits by source" when none are recorded); "Key events" table.
- **Clicks:** Table sorting and paging. If no key events exist, a note says to mark form sends, calls and bookings as key events in Analytics.
- **Data comes from:** Google Analytics 4.
- **Next step:** Page Experience.

### Page Experience (UX)  (`/sxo/ux`)
![Page Experience (UX)](screenshots/sxo-ux.png)
- **Where:** SXO > Measure the experience > Page Experience (UX)
- **Purpose:** Speed and usability picture of the site.
- **What you see:** Tiles (UX score, Mobile speed, Desktop speed, Mobile visitors share); "UX health by category" bars; "Top UX issues" (open experience problems).
- **Clicks:** "Site audit" link (to `/website-audit`) and links on issues.
- **Data comes from:** PageSpeed lab scores, Core Web Vitals, Google Analytics, growth fix plan.
- **Next step:** Core Web Vitals.

### Core Web Vitals  (`/sxo/vitals`)
![Core Web Vitals](screenshots/sxo-vitals.png)
- **Where:** SXO > Measure the experience > Core Web Vitals
- **Purpose:** Real-world loading, responsiveness and stability of the site.
- **What you see:** "Overall CWV status" (worst of the three), tiles for LCP, INP and CLS; "Real visitors: mobile and desktop" table (75th percentile over 28 days); "Lab test" (one PageSpeed run of the home page, Mobile and Desktop).
- **Clicks:** Read-only. While measuring it says "Measuring the site speed...".
- **Data comes from:** Google PageSpeed Insights and Chrome real-user data.
- **Next step:** SXO Audit.

### SXO Audit  (`/sxo/audit`)
![SXO Audit](screenshots/sxo-audit.png)
- **Where:** SXO > Improve > SXO Audit
- **Purpose:** Overall SXO health with the findings that hurt visitor experience.
- **What you see:** "Overall SXO health" score; "Score by category" bars (hover for how each is worked out); "Audit findings (n)" list with severity badges and links; a link to the website audit.
- **Clicks:** Link to `/website-audit`; each finding's link to its fix page.
- **Data comes from:** Growth fix plan and the readings above.
- **Next step:** Recommendations.

### SXO Recommendations  (`/sxo/recommendations`)
![SXO Recommendations](screenshots/sxo-recommendations.png)
- **Where:** SXO > Improve > Recommendations
- **Purpose:** Every open experience fix with its value.
- **What you see:** "Recommendations (n)" table: Recommendation (with why), Category (Website or Listings), Priority (High, Medium, Low), Est. impact (+n pts), Status (Overdue, Due date, To do), Fix button.
- **Clicks:** Filter buttons All / High / Medium / Low; search box; column sorting; page size; export; **Fix** (goes to the page that fixes it).
- **Data comes from:** Growth fix plan in the database.
- **Next step:** Do the fix, then On-page SEO.

Note: `/sxo/overview` or any unknown `/sxo/<tab>` shows the SXO Dashboard.

---

## Section D - ChatGPT (your business in ChatGPT)

**What this section is.** A hub to prepare a client business for ChatGPT's Business Hub: record the claim and verification status, keep ready-to-copy profile wording, host a live product/service feed, and write rules for the ChatGPT Business Agent. OpenAI does the actual claim and verification on its own site (chatgpt.com/business-hub); this hub keeps the information and tracks the status. A dismissible blue note on every tab says this. Field limits follow the brief the team was given and should be checked against OpenAI's current instructions.

**Suggested order to visit:** Claim & Verification, then Profile & Policies, then Product / Service Feed, then Business Agent & Insights. A "Readiness" bar (four steps, each worth 25%: Profile filled, Policies written, Feed items added, Verification completed) is shown above every tab; each step links to the tab where it is done, and recommended extras (not counted in the percentage) appear as small pills.

Shared behaviour: the page loads one record per project (`/businesses/<id>/chatgpt`). If the server module is missing it says "This module is not available on the server yet" with a Try again button.

### Claim & Verification  (`/chatgpt-business/claim`)
![Claim & Verification](screenshots/chatgpt-business-claim.png)
- **Where:** ChatGPT > Claim & Verification (also `/chatgpt-business`, which opens this tab)
- **Purpose:** Record where this business is in the three-step ChatGPT claim process.
- **When to use it:** First, and whenever the status changes in the Business Hub.
- **What you see:** Card "Claim & verification" with three step boxes (1 Claim in ChatGPT Business Hub, 2 Verify ownership, 3 Persona ID check); a red alert if status is Disputed; fields; "History" of status changes; "All your businesses" table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Open ChatGPT Business Hub | Opens chatgpt.com/business-hub in a new tab. | Do the real claim there. |
| Claim status | Choose Unclaimed, Claim pending, Claim approved or Disputed. | Record the status. |
| Verification method | Choose Not chosen yet, DNS TXT record, Shopify, Business email or Business phone. | Record how you verify. |
| DNS TXT record box | Paste the record OpenAI gives you. | Keep it for whoever manages DNS. |
| Copy TXT record | Copies it. | Hand it over. |
| Persona identity check approved (tick) | Marks the verified-badge check done (only enabled once the claim is approved). | Record the badge. |
| Save | Saves the claim record for this project. | Keep the status. |
| A row in "All your businesses" (search box appears with more than 10) | Switches to that project. | Compare clients. |

- **Data comes from:** The platform database only; nothing is read from OpenAI.
- **Next step:** Profile & Policies.

### Profile & Policies  (`/chatgpt-business/profile`)
![Profile & Policies](screenshots/chatgpt-business-profile.png)
- **Where:** ChatGPT > Profile & Policies
- **Purpose:** Keep the wording you will paste into the Business Hub, and produce website markup that matches it.
- **When to use it:** Before or while claiming.
- **What you see:** Card "Profile & policies" with fields Business name, Category, Description (character counter against the limit, default 500), Website URL, Logo URL (with preview), Delivery policy, Return policy; and card "Schema markup (JSON-LD)" with the generated code and any warnings.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Copy for Business Hub (each field) | Copies that field. | Paste into the Hub. |
| Use from profile (Description) | Fills the description from the business profile. | Save typing. |
| Save | Saves the profile (disabled if unchanged or over the limit). | Keep the text. |
| Copy JSON-LD | Copies the markup. | Paste in the site's page head in a `script type="application/ld+json"` tag. |

- **Data comes from:** The database and the business profile; JSON-LD is generated by the server.
- **Next step:** Product / Service Feed.

### Product / Service Feed  (`/chatgpt-business/feed`)
![Product / Service Feed](screenshots/chatgpt-business-feed.png)
- **Where:** ChatGPT > Product / Service Feed
- **Purpose:** Builds the list of products or services ChatGPT can read from a live web address.
- **When to use it:** After the profile is filled.
- **What you see:** A "Your live product feed" box with the hosted CSV address and item count/last change; a "Products & services" table (search appears with more than 10 items) with a delete icon per row.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Copy Feed URL / Open | Copies the address / opens the CSV. | Paste into the Hub's Product Feed section (the address must be reachable from the internet). |
| Import from my services | Adds the project's services as feed items. | Quick start. |
| Paste CSV | Opens a window to paste CSV text; shows a check; **Import n items**. | Bulk add. |
| Add item | Opens a form: SKU*, Title*, Description, Price*, Currency*, Availability, Item link*, Image link; **Add item** / **Cancel**. | Add one item. |
| Bin icon | Removes the item after double confirmation. | Clean up. |

- **Data comes from:** The database; the feed is hosted by this platform.
- **Next step:** Business Agent & Insights.

### Business Agent & Insights  (`/chatgpt-business/agent`)
![Business Agent & Insights](screenshots/chatgpt-business-agent.png)
- **Where:** ChatGPT > Business Agent & Insights
- **Purpose:** Write the rules the ChatGPT Business Agent follows for this business and log monthly numbers you read from the Business Hub.
- **When to use it:** After claiming.
- **What you see:** Card "Business Agent" (enable switch, "Agent instructions" with a character counter, default limit 4000); card "ChatGPT Business Hub insights" (enter numbers by hand: ChatGPT does not send them), with a Mentions and Website clicks chart per month and a monthly table.
- **Clicks:**

| Element | What happens when you click | What it is used for |
|---|---|---|
| Save (top card) | Saves the agent settings (disabled if unchanged or over limit). | Keep the rules. |
| Generate starter from my profile | The AI writes starter guidelines from the profile into the box. | Draft quickly. |
| Copy agent instructions | Copies them. | Paste into the Hub. |
| Month, Mentions, Website clicks, Discovery topics (type, Enter) | Fields for one month. | Record insights. |
| Save month | Saves or replaces that month's numbers. | Build a history. |
| Bin icon (per month) | Deletes that month's numbers (double confirmation). | Fix mistakes. |

- **Data comes from:** Database; the starter text is written by the AI engine; insight numbers are typed by you.
- **Next step:** Back to Readiness; check the Growth Plan.

---

## Section E - `/feature/:slug` placeholder pages

Some sidebar items have a **Soon** badge. They open `/feature/<name>` (for example `/feature/ai-narrative` "Narrative Drivers" in the AI search group).

![Feature placeholder](screenshots/feature-slug.png)

- **Where:** Wherever the sidebar shows an item with a "Soon" badge.
- **Purpose:** Tells you honestly that the page needs a data source the platform does not have yet.
- **What you see:** The page title and description; a card "Not connected yet" with an amber "Needs a data source" badge; a "What it needs" line (for example "Saved AI answers: add prompts and run them in AI Search Visibility first", a market-data provider, connected social accounts, a Google Ads account, or a media contact database); the sentence "Nothing is estimated here: a figure appears only when a real source supplies it."
- **Clicks:** One button, "Use <closest page> meanwhile", which goes to the nearest working page (for example AI Search Visibility, Traffic Analytics or Domain Overview).
- **Data comes from:** A fixed catalogue in the app (`featureCatalog`); no live data. Some slugs that are marked live (for example the traffic-source views `tm-ai-traffic`, `tm-referral`, `tm-organic-search`) do show the project's own traffic instead of this placeholder. An unknown slug redirects to `/dashboard`.
- **Next step:** Use the suggested working page.
- Within this part, the only "Soon" item is **Narrative Drivers** (`/feature/ai-narrative`, "The sources and topics that shape what AI says about you"), pointing to Cited Sources. The catalogue also lists `ai-competitors`, `ai-brand` and `ai-perception`, but these now have real pages (Competitor Research, Brand Performance, Perception).

---

## Not documented or only partly documented

- **GMB Audit** has 1300+ lines; its nine individual checks and their exact wording were not listed one by one, only the structure and buttons.
- **Posts "New post" window, Edit profile cards** (categories, address, service area, attributes, more-hours, Autopilot panel, Target market, Google report) are summarised, not listed field by field. Autopilot panels and the Target market card live in shared components outside this group.
- **Map Rank Tracker:** the other tabs of the Position Tracking page (Page positions and Landscape views) belong to another part and are not covered here.
- GEO prompt "Answers" panel contents and the exact chips shown in engine columns were read only briefly.
- Screenshot file names follow the slug rule; no screenshot was checked to exist.
