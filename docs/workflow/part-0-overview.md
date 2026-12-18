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

*The pages below follow the sidebar. Each one lists what it is for, what is on it, what every click does, where its data comes from and where to go next. The pictures are in `screenshots/`; to refresh them run `capture-screenshots.mjs` (instructions at the top of that file).*
