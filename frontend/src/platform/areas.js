/**
 * The six areas of search visibility, each its own hub page: what it is, the steps to work through, the pages that do the work, and how it touches the others.
 * A page may appear in more than one area (the Page X-Ray serves SEO, AEO, GEO and SXO alike): it is one page, with one health reading.
 */
export const AREA_ORDER = ['seo', 'sxo', 'ai', 'gmb'];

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
    practice: [
      ['Satisfy the search intent', 'Give the visitor what the search was really for, on the first screen, before anything else.', '/keyword-management/mapping', 'Keyword Mapping'],
      ['Readable, logical flow', 'Short sections in the order a reader needs them: problem, answer, detail, next step.', '/seo-brief', 'SEO Brief'],
      ['Mobile-friendly paragraphs', 'Two to four lines a paragraph, clear subheadings, nothing that needs zooming.', '/page-xray', 'Page X-Ray'],
      ['Practical information', 'Prices, steps, hours, examples and answers a person can use right away.', '/ai-content-generation/blog', 'Content Creation'],
      ['Clear navigation', 'The next page is always obvious, and no page is a dead end.', '/page-indexing', 'Page Indexing'],
      ['Relevant conversion points', 'A call, form or booking button placed where the reader is ready to act.', '/leads', 'Leads & Conversions'],
    ],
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
    practice: [
      ['Answer directly', 'State the answer in the first one or two sentences, then explain.', '/ai-questions', 'Prompt Research'],
      ['Question-based headings', 'Use the customer’s own question as a heading (“How much does…?”, “What is…?”).', '/seo-brief', 'SEO Brief'],
      ['Concise definitions', 'One clear sentence that defines each term, before the detail.', '/ai-content-generation/blog', 'Content Creation'],
      ['Practical explanations', 'Show how it works with steps, examples and numbers a person can follow.', '/ai-content-generation/blog', 'Content Creation'],
      ['Structured FAQs', 'A short question-and-answer block with FAQ markup, written the way people speak.', '/page-xray', 'Page X-Ray'],
      ['Match conversational queries', 'Write for full spoken questions, not just keywords.', '/serp-xray', 'SERP X-Ray'],
    ],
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
    practice: [
      ['Factual and self-contained', 'Each section makes sense on its own, so a summary can quote it without losing meaning.', '/seo-brief', 'SEO Brief'],
      ['Context-rich explanations', 'Say who, what, where and why, so nothing depends on the rest of the page.', '/ai-content-generation/blog', 'Content Creation'],
      ['Name the entities', 'Business, people, places, services and products, named the same way everywhere.', '/page-xray', 'Page X-Ray'],
      ['Credible references', 'Link to the sources behind a claim, and keep them current.', '/geo-optimization/sources', 'Cited Sources'],
      ['Verified statistics', 'Use figures you can prove, with the source and the date beside them.', '/geo-optimization', 'Visibility Overview'],
      ['Clear relationships', 'Say how concepts connect (service to problem, problem to outcome) so summaries stay accurate.', '/geo-optimization/files', 'llms.txt'],
    ],
    steps: [
      { title: 'Machine readiness', why: 'Let AI crawlers read and trust the site.', pages: [['/page-xray', 'Page X-Ray', 'GEO checks per page'], ['/geo-optimization/files', 'llms.txt', 'A guide for AI crawlers'], ['/gmb-profile/geo', 'GEO', 'Your generative-readiness score']] },
      { title: 'Visibility research', why: 'See how AI answers talk about you.', pages: [['/geo-optimization', 'Visibility Overview', 'How often you are named'], ['/ai-questions', 'Prompt Research', 'What customers ask AI']] },
      { title: 'Create citable content', why: 'Facts, sources and clear structure.', pages: [['/seo-brief', 'SEO Brief', 'What to cover'], ['/ai-content-generation/blog', 'Content Creation', 'Articles AI can cite']] },
      { title: 'Monitor citations', why: 'Track mentions and the pages cited.', pages: [['/geo-optimization/prompts', 'Prompt Tracking', 'Mentions over time'], ['/geo-optimization/sources', 'Cited Sources', 'Which pages are cited']] },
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

// AI Search is one area: answer engines (AEO) and generative engines (GEO) read the same pages and the same saved AI answers. It is built from the two descriptions above, with the shared steps merged.
const dedupe = (list, key) => list.filter((x, i) => list.findIndex(y => key(y) === key(x)) === i);
AREAS.ai = {
  name: 'AI Search', long: 'AI Search: answer engines and generative engines', ring: '#8b5cf6', soft: 'bg-violet-50 text-violet-700 ring-violet-200',
  purpose: 'Be the direct answer and the cited source: featured snippets, voice and AI assistants (ChatGPT, Gemini, Perplexity, Google AI Overviews) pick pages that state a clear answer and can be trusted, and name the businesses behind them.',
  question: 'Is there a clear answer on the site for each question customers ask, and do AI engines name the business and cite its pages?',
  practice: dedupe([...AREAS.aeo.practice, ...AREAS.geo.practice], x => x[0]),
  steps: [
    { title: 'AI readiness', why: 'Structure and files that AI crawlers and answer engines can read.', pages: [['/page-xray', 'Page X-Ray', 'AI checks per page'], ['/geo-optimization/files', 'llms.txt', 'A guide for AI crawlers'], ['/gmb-profile/aeo', 'AEO', 'Your answer-readiness score'], ['/gmb-profile/geo', 'GEO', 'Your generative-readiness score']] },
    { title: 'Research', why: 'Find the questions people ask and see how AI talks about you.', pages: [['/geo-optimization', 'Visibility Overview', 'How often you are named'], ['/ai-questions', 'Prompt Research', 'Questions and prompts'], ['/serp-xray', 'SERP X-Ray', 'Answer boxes on Google']] },
    { title: 'Write the answers', why: 'A direct answer, then the detail, with facts and sources.', pages: [['/seo-brief', 'SEO Brief', 'Questions a page must answer'], ['/ai-content-generation/blog', 'Content Creation', 'FAQ and answer content']] },
    { title: 'Monitor', why: 'See whether the answers are used and the pages cited.', pages: [['/geo-optimization/prompts', 'Prompt Tracking', 'Mentions over time'], ['/geo-optimization/sources', 'Cited Sources', 'Which pages are cited'], ['/search-insights', 'Search & Visitor Insights', 'Snippet and query data']] },
  ],
};

/** How two areas help each other, in one sentence each way. The key is the two names in order. */
const LINKS = {
  'seo|sxo': 'Rankings bring the visit; the page experience decides whether it turns into a customer. A page that ranks but disappoints loses its position.',
  'seo|aeo': 'Pages that answer a question clearly win featured snippets above the organic results, and the same structure helps every other area.',
  'seo|geo': 'AI engines mostly cite pages that already rank well and are easy to read: strong SEO is the base of being cited.',
  'seo|gmb': 'Local ranking leans on the website, its links and the listings that mention the business: a strong site lifts the map pack.',
  'sxo|aeo': 'A direct answer at the top of the page satisfies the visitor faster, which is exactly what SXO measures.',
  'sxo|geo': 'Clear structure and honest content serve the visitor and the AI crawler at once.',
  'sxo|gmb': 'The profile sends visitors to the website: it must match what the profile promised.',
  'seo|ai': 'Pages that rank well and answer a question clearly win featured snippets and are the pages AI engines cite: strong SEO is the base of being cited.',
  'sxo|ai': 'A direct answer at the top of the page satisfies the visitor faster and gives the AI crawler clear structure: both serve the same page.',
  'ai|gmb': 'Generative engines draw local answers from the Business Profile, reviews and listings, and questions on the profile feed voice answers.',
  'aeo|geo': 'AEO writes the short answer; GEO makes sure AI engines can find, trust and cite it.',
  'aeo|gmb': 'Questions and answers on the profile, and voice search for "near me", are answered from the same facts.',
  'geo|gmb': 'Generative engines draw local answers from the Business Profile, reviews and listings.',
};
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

/** Which growth-plan areas (services/growth_plan.py) belong to each search area, so each area shows only its own targets and tasks and never another's. */
export const GROWTH_AREAS = { seo: ['seo', 'local', 'local_seo'], sxo: [], aeo: ['aeo'], geo: ['geo'], ai: ['geo', 'aeo'], gmb: ['gmb'] };
