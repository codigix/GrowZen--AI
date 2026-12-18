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
