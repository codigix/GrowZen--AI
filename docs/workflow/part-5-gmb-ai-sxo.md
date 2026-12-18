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
