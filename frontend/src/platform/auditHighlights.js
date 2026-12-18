/** The two sides of a website audit, from its own figures: what is wrong (the problems, worst first) and what is working (the strengths). Used on the quick-audit page and in its PDF. */
const RANK = { High: 0, Medium: 1, Low: 2 };

export function highlights(r) {
  const facts = r.technical?.facts || {};
  const content = r.onpage?.content || {};
  const ai = r.ai || {};
  const lk = r.offpage?.linking || {};
  const au = r.offpage?.authority;
  const perf = r.performance || {};
  const dev = perf[perf.primary] || null;
  const pages = facts.pages || r.crawled || 0;

  const problems = [...(r.technical?.issues || [])].sort((a, b) => (RANK[a.priority] ?? 3) - (RANK[b.priority] ?? 3)).map(i => ({ label: i.title, priority: i.priority, pages: i.pages, fix: i.fix, area: i.area || 'Technical' }));
  (r.categories || []).filter(c => c.score != null && c.score < 55).forEach(c => problems.unshift({ label: `${c.label} scores ${c.score}/100`, priority: 'High', pages: null, fix: 'Open the section below for the checks behind this score.', area: c.label }));

  const wins = [];
  const win = (cond, text) => { if (cond) wins.push(text); };
  (r.categories || []).filter(c => c.score != null && c.score >= 85).forEach(c => wins.push(`${c.label} scores ${c.score}/100`));
  win(facts.https, 'Every page is served over HTTPS');
  win(facts.sitemap, `An XML sitemap is published (${facts.sitemap_pages} URLs)`);
  win(facts.robots && !facts.robots_blocks_all, 'robots.txt allows search engines to crawl the site');
  win(pages > 0 && facts.with_canonical === pages, `Canonical tag on all ${pages} pages`);
  win(pages > 0 && !(facts.missing || 0), 'No broken pages: every address answered');
  win(pages > 0 && !(facts.noindex || 0), 'No page is blocked from indexing');
  win(pages > 0 && !(facts.no_viewport || 0), 'A mobile viewport tag is set on every page');
  win(content.with_title === 100, 'Every page has a title tag');
  win(content.with_meta === 100, 'Every page has a meta description');
  win(content.one_h1 === 100, 'Every page has exactly one H1 heading');
  win(content.alt_ok === 100, 'All images have alt text');
  win(content.duplicate_titles === 0 && content.duplicate_meta === 0, 'No duplicate titles or meta descriptions');
  win(content.thin === 0 && content.pages > 0, 'No thin pages: all have 300 words or more');
  (dev?.vitals || []).filter(v => v.status === 'good' && v.value).forEach(v => wins.push(`${v.label} is ${v.value} (target ${v.target})`));
  win(ai.with_schema === ai.pages && ai.pages > 0, `Structured data on all ${ai.pages} pages`);
  win(ai.llms_txt, 'An llms.txt file is published for AI assistants');
  win(ai.robots && !(ai.ai_bots_blocked || []).length, 'No AI crawler is blocked');
  win(ai.faq_pages > 0, `${ai.faq_pages} pages have a question-style heading that answer engines can quote`);
  win(pages > 0 && lk.orphans === 0, 'Every page is linked from another page');
  win(au && au.da >= 30, `Domain authority is ${au?.da}/100`);
  return { wins: [...new Set(wins)], problems };
}
