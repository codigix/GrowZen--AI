/**
 * The six areas of search visibility, each its own hub page: what it is, the steps to work through, the pages that do the work, and how it touches the others.
 * A page may appear in more than one area (the Page X-Ray serves SEO, AEO, GEO and SXO alike): it is one page, with one health reading.
 */
export const AREA_ORDER = ['seo', 'sxo', 'aeo', 'geo', 'aio', 'gmb'];

export const AREAS = {
  seo: {
    name: 'SEO', long: 'Search Engine Optimization', ring: '#6366f1', soft: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
    purpose: 'Earn a place in Google\'s organic results: a site that can be crawled and indexed, pages built around the keywords customers search, and links from other sites that vouch for it.',
    question: 'Can Google find, understand and trust the site?',
    steps: [
      { title: 'Website audit', why: 'Fix what stops Google from reading the site.', pages: [['/website-audit', 'Website audit', 'Technical and on-page problems'], ['/page-indexing', 'Page Indexing', 'Which pages Google knows']] },
      { title: 'Competitor research', why: 'See who wins the searches you want.', pages: [['/competitor-finder', 'Competitors', 'The sites you compete with'], ['/competitor-finder?tab=keywords', 'Competitor Keywords', 'What they rank for'], ['/organic-rankings/page', 'Organic Rankings', 'Where you stand']] },
      { title: 'Keywords', why: 'Choose the searches worth winning.', pages: [['/keyword-management/workspace', 'Find Keywords', 'Candidates from every source'], ['/keyword-management/prepare', 'Prepare Keywords', 'The ones you picked'], ['/keyword-management/tracked', 'My Keywords', 'Tracked on Google'], ['/keyword-management/mapping', 'Keyword Mapping', 'A page for each keyword']] },
      { title: 'Write & update', why: 'Publish and fix pages for those keywords.', pages: [['/ai-content-generation/blog', 'Write content', 'Blog articles'], ['/growth', 'Growth Plan', 'Targets, tasks and every change to make']] },
      { title: 'Track results', why: 'Check that it works.', pages: [['/rank-tracking/landscape', 'Position Tracking', 'Where the keywords rank'], ['/keyword-management/status', 'Keyword Status', 'Moves since the last check'], ['/search-insights', 'Search & Visitor Insights', 'Clicks and impressions']] },
      { title: 'Backlinks', why: 'Earn links that vouch for the site.', pages: [['/backlinks/overview', 'Backlinks', 'Every link we found'], ['/backlink-audit', 'Backlink Audit', 'Toxic links to remove'], ['/backlinks/opportunities', 'Link Opportunities', 'Where to ask'], ['/off-page-seo/outreach', 'Outreach', 'Emails and replies'], ['/backlink-checker', 'Backlink Checker', 'Do the links work?']] },
    ],
  },
  sxo: {
    name: 'SXO', long: 'Search Experience Optimization', ring: '#f59e0b', soft: 'bg-amber-50 text-amber-800 ring-amber-200',
    purpose: 'Turn a ranking into a result: the visitor who clicks should find what they searched for, fast, and know what to do next. SXO joins SEO with usability and conversion.',
    question: 'Does the visitor who arrives get what they came for?',
    steps: [
      { title: 'Page experience', why: 'Fast, readable, crawlable pages.', pages: [['/website-audit', 'Website audit', 'Speed and technical checks'], ['/page-xray', 'Page X-Ray', 'One page, in full'], ['/page-indexing', 'Page Indexing', 'Can it be found?']] },
      { title: 'Search intent', why: 'Match what people want when they search.', pages: [['/serp-xray', 'SERP X-Ray', 'What Google shows for a search'], ['/keyword-management/mapping', 'Keyword Mapping', 'The right page for each search'], ['/seo-brief', 'SEO Brief', 'What a page must cover']] },
      { title: 'Content & usability', why: 'Make the page do its job.', pages: [['/on-page-seo', 'On-page SEO', 'Titles, headings, content'], ['/ai-content-generation/blog', 'Content Creation', 'Write and improve'], ['/growth', 'Growth Plan', 'Targets, tasks and changes to make']] },
      { title: 'Measure the experience', why: 'Visits that turn into customers.', pages: [['/search-insights', 'Search & Visitor Insights', 'Clicks and behaviour'], ['/rank-tracking/landscape', 'Position Tracking', 'Rankings'], ['/traffic', 'Traffic', 'Visits and sources'], ['/leads', 'Leads & Conversions', 'Enquiries won']] },
    ],
  },
  aeo: {
    name: 'AEO', long: 'Answer Engine Optimization', ring: '#0ea5e9', soft: 'bg-sky-50 text-sky-700 ring-sky-200',
    purpose: 'Be the direct answer: featured snippets, "People also ask", voice assistants and AI answers pick the page that states a clear answer to a clear question.',
    question: 'Is there a short, correct answer on the site for each question customers ask?',
    steps: [
      { title: 'Answer readiness', why: 'Structure that answer engines can read.', pages: [['/page-xray', 'Page X-Ray', 'AEO checks per page'], ['/gmb-profile/aeo', 'AEO', 'Your answer-readiness score']] },
      { title: 'Question research', why: 'Find the questions people really ask.', pages: [['/ai-questions', 'Prompt Research', 'Questions and prompts'], ['/serp-xray', 'SERP X-Ray', 'Answer boxes on Google']] },
      { title: 'Write the answers', why: 'A direct answer, then the detail.', pages: [['/seo-brief', 'SEO Brief', 'Questions a page must answer'], ['/ai-content-generation/blog', 'Content Creation', 'FAQ and answer content']] },
      { title: 'Monitor', why: 'See whether the answers are used.', pages: [['/geo-optimization/prompts', 'Prompt Tracking', 'Are you the answer?'], ['/search-insights', 'Search & Visitor Insights', 'Snippet and query data']] },
    ],
  },
  geo: {
    name: 'GEO', long: 'Generative Engine Optimization', ring: '#8b5cf6', soft: 'bg-violet-50 text-violet-700 ring-violet-200',
    purpose: 'Be named and cited by generative engines (ChatGPT, Gemini, Perplexity, Google AI Overviews) when someone asks about your services in your area.',
    question: 'Do AI engines mention the business, and do they cite its pages?',
    steps: [
      { title: 'Machine readiness', why: 'Let AI crawlers read and trust the site.', pages: [['/page-xray', 'Page X-Ray', 'GEO checks per page'], ['/geo-optimization/files', 'llms.txt', 'A guide for AI crawlers'], ['/gmb-profile/geo', 'GEO', 'Your generative-readiness score']] },
      { title: 'Visibility research', why: 'See how AI answers talk about you.', pages: [['/geo-optimization', 'Visibility Overview', 'How often you are named'], ['/ai-questions', 'Prompt Research', 'What customers ask AI']] },
      { title: 'Create citable content', why: 'Facts, sources and clear structure.', pages: [['/seo-brief', 'SEO Brief', 'What to cover'], ['/ai-content-generation/blog', 'Content Creation', 'Articles AI can cite']] },
      { title: 'Monitor citations', why: 'Track mentions and the pages cited.', pages: [['/geo-optimization/prompts', 'Prompt Tracking', 'Mentions over time'], ['/geo-optimization/sources', 'Cited Sources', 'Which pages are cited']] },
    ],
  },
  aio: {
    name: 'AIO', long: 'AI Optimization', ring: '#d946ef', soft: 'bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200',
    purpose: 'The whole of being found by AI assistants: a verified business identity, clean data feeds, an agent that answers for you, and automation that keeps it all current.',
    question: 'Can an AI assistant find, verify and recommend the business?',
    steps: [
      { title: 'Claim & verify', why: 'Be a known, verified business.', pages: [['/chatgpt-business/claim', 'Claim & Verification', 'Your business identity'], ['/chatgpt-business/profile', 'Profile & Policies', 'Facts AI can quote']] },
      { title: 'Data feeds', why: 'Give AI structured facts.', pages: [['/chatgpt-business/feed', 'Product / Service Feed', 'Services as data'], ['/geo-optimization/files', 'llms.txt', 'A guide for AI crawlers']] },
      { title: 'Agent & insights', why: 'Answer customers through AI.', pages: [['/chatgpt-business/agent', 'Business Agent & Insights', 'What AI sends you']] },
      { title: 'Visibility', why: 'Measure how AI sees you.', pages: [['/geo-optimization', 'Visibility Overview', 'Mentions in AI answers'], ['/geo-optimization/prompts', 'Prompt Tracking', 'Prompts you track']] },
      { title: 'Automate', why: 'Keep it current without effort.', pages: [['/automation', 'AI Tasks & Approvals', 'Work waiting for you'], ['/automation-pipeline', 'Automation Pipeline', 'What runs by itself']] },
    ],
  },
  gmb: {
    name: 'GMB', long: 'Google Business Profile & Local', ring: '#10b981', soft: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
    purpose: 'Win the local map pack: a complete Business Profile, fresh reviews and posts, consistent listings everywhere, and rankings checked where your customers stand.',
    question: 'Does the business show up and look trustworthy when someone searches nearby?',
    steps: [
      { title: 'Profile', why: 'A complete, correct listing.', pages: [['/gmb-profile/project', 'Project Overview', 'The selected project at a glance'], ['/gmb-profile/gmb-audit', 'GMB Audit', 'What is missing'], ['/gmb-profile/profile', 'GBP Optimization', 'Edit the profile']] },
      { title: 'Reputation', why: 'Reviews, posts and photos that earn trust.', pages: [['/reviews', 'Reviews & Reputation', 'Reply to customers'], ['/google-posts', 'Posts', 'Fresh updates'], ['/media-management', 'Photos', 'Images of the business']] },
      { title: 'Listings & rankings', why: 'Consistent name, address, phone, and map rank.', pages: [['/off-page-seo/citations', 'Listing Management', 'Citations and NAP'], ['/rank-tracking/geo', 'Map Rank Tracker', 'Rank on the map grid'], ['/gmb-profile/competitors', 'Maps Competitors', 'Who outranks you nearby']] },
      { title: 'Optimization', why: 'Improve what the audit found.', pages: [['/gmb-profile/local-seo', 'Local SEO', 'Local actions'], ['/gmb-profile/ai', 'AI Recommendations', 'What to do next']] },
      { title: 'Measure', why: 'Calls, directions and visits.', pages: [['/gmb-profile/performance', 'Performance', 'Profile actions'], ['/gmb-profile/traffic', 'Website Traffic', 'Visits from the profile'], ['/gmb-profile/reports', 'Reports', 'Send to the client']] },
    ],
  },
};

/** How two areas help each other, in one sentence each way. The key is the two names in order. */
const LINKS = {
  'seo|sxo': 'Rankings bring the visit; the page experience decides whether it turns into a customer. A page that ranks but disappoints loses its position.',
  'seo|aeo': 'Pages that answer a question clearly win featured snippets above the organic results, and the same structure helps every other area.',
  'seo|geo': 'AI engines mostly cite pages that already rank well and are easy to read: strong SEO is the base of being cited.',
  'seo|aio': 'The site and links that search engines trust are the same facts AI assistants use to verify the business.',
  'seo|gmb': 'Local ranking leans on the website, its links and the listings that mention the business: a strong site lifts the map pack.',
  'sxo|aeo': 'A direct answer at the top of the page satisfies the visitor faster, which is exactly what SXO measures.',
  'sxo|geo': 'Clear structure and honest content serve the visitor and the AI crawler at once.',
  'sxo|aio': 'Fast, clean pages are easier for AI agents to read and quote.',
  'sxo|gmb': 'The profile sends visitors to the website: it must match what the profile promised.',
  'aeo|geo': 'AEO writes the short answer; GEO makes sure AI engines can find, trust and cite it.',
  'aeo|aio': 'Answers are the content AI assistants repeat: the claimed business profile is how they know it is yours.',
  'aeo|gmb': 'Questions and answers on the profile, and voice search for "near me", are answered from the same facts.',
  'geo|aio': 'GEO measures the mentions; AIO builds the identity, feeds and agent that earn them.',
  'geo|gmb': 'Generative engines draw local answers from the Business Profile, reviews and listings.',
  'aio|gmb': 'A verified profile and consistent listings are the facts an AI assistant checks before recommending a local business.',
};
export const relation = (a, b) => LINKS[`${a}|${b}`] || LINKS[`${b}|${a}`] || '';

/** The health of an area: how many of its pages (counted once) have a reading, and how many are healthy. */
export function areaHealth(area, items) {
  const seen = new Set();
  const rows = [];
  AREAS[area].steps.forEach((st, si) => st.pages.forEach(([to, label, hint]) => {
    if (seen.has(to)) return;
    seen.add(to);
    rows.push({ to, label, hint, step: si, h: items[to] || null });
  }));
  const read = rows.filter(r => r.h);
  const good = read.filter(r => r.h.tone === 'good').length, warn = read.filter(r => r.h.tone === 'warn').length, bad = read.filter(r => r.h.tone === 'bad').length;
  const score = read.length ? Math.round((100 * (good + 0.5 * warn)) / read.length) : null;
  return { rows, read: read.length, total: rows.length, good, warn, bad, score };
}

/** The pages that appear in more than one area, with the other areas that use them. */
export function sharedAreas(to, except) {
  return AREA_ORDER.filter(k => k !== except && AREAS[k].steps.some(st => st.pages.some(p => p[0] === to)));
}

/** Which growth-plan areas (services/growth_plan.py) belong to each search area, so each area shows only its own targets and tasks and never another's. */
export const GROWTH_AREAS = { seo: ['seo', 'local', 'local_seo'], sxo: [], aeo: ['aeo'], geo: ['geo'], aio: ['aeo', 'geo'], gmb: ['gmb'] };
