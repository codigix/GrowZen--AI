// Browser check of the keyword clusters (Phase 3) with made-up data: no backend, no login, no AI. The real components are bundled with
// esbuild and every API call is answered by the stub below. Checks:
//   - Topic Finder: the Keyword clusters card is built from the shown, validated ideas only (no hidden, no low-confidence ones) and
//     "Write this cluster" hands the whole cluster (primary + secondary + long-tail) to the writer;
//   - AI Article Generator with a cluster: primary and secondary keywords set from the cluster, long-tail ones marked, no AI keyword
//     rewrite, the overlap warning shown when a similar article exists, a spam keyword blocks "Next", a duplicate is flagged and sent once,
//     and the SEO title request and the generate request carry the primary first and each secondary keyword once;
//   - My saved keywords: flagged (spam / off-topic) keywords hidden by default and never selectable, SEO difficulty "Not checked" (never 0)
//     when it was not worked out, and "Use this cluster" replacing the writer's keywords with the cluster.
// Needs Google Chrome.
//
//   node scripts/check-keyword-clusters.mjs
//
// Exit code 1 when any check fails. SHOTS=<folder> also saves screenshots.
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const FRONT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(FRONT, 'package.json'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const SHOTS = process.env.SHOTS || '';
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'keyword-clusters-check-'));

// --- made-up data ---------------------------------------------------------------------------------------------------------------------
const k = (keyword, volume, extra = {}) => ({ keyword, volume, intent: 'informational', intent_confidence: 'medium', intent_basis: 'test', confidence: 'high', confidence_reasons: [],
  seo_difficulty: null, seo_difficulty_checked: false, spam: false, spam_reason: null, business_relevance: 'direct', business_basis: '', selectable: true, hidden_reason: null, variants: [], ...extra });
const mkCluster = (primary, secondary, longTail) => ({
  id: primary.keyword.replace(/ /g, '-'), name: primary.keyword, intent: primary.intent, primary, secondary, long_tail: longTail, left_out: [],
  keywords: [primary, ...secondary, ...longTail].map(x => x.keyword), total_volume: [primary, ...secondary, ...longTail].reduce((s, x) => s + (x.volume || 0), 0), size: 1 + secondary.length + longTail.length
});
// the cluster the Topic Finder hands over (and the writer opens with)
const GARDEN = mkCluster(k('garden design', 9000, { variants: ['design garden'] }), [k('garden design ideas', 2400), k('garden layout', 1300, { seo_difficulty: 41 })], [k('small garden design ideas for beginners', 320)]);
// the saved-keywords cluster used from inside the writer
const LAWN = mkCluster(k('lawn care', 5000, { seo_difficulty: 33 }), [k('lawn mowing', 900)], [k('lawn care tips for summer months', 210)]);
const SAVED_ROWS = [
  { ...k('lawn care', 5000, { seo_difficulty: 33 }), rank: 12, for_blog: true, used: 0 },
  { ...k('garden tools', 700), rank: null, for_blog: false, used: 0 },
  { ...k('garden casino bonus', 4000, { spam: true, spam_reason: 'gambling', selectable: false, hidden_reason: 'looks like gambling spam' }), rank: null, for_blog: false, used: 0 },
  { ...k('monkey app', 9000, { business_relevance: 'unrelated', selectable: false, hidden_reason: 'no word in common with this business' }), rank: null, for_blog: false, used: 0 }
];
const month = (i) => ({ year: 2026, month: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'][i] });
const idea = (keyword, avg, extra = {}) => ({
  keyword, variants: [], avg_monthly_searches: avg, planner_avg_monthly_searches: avg, monthly_search_volumes: Array.from({ length: 12 }, (_, i) => ({ ...month(i), monthly_searches: avg })),
  growth_3m: 5, growth_3m_note: null, growth_yoy: null, growth_yoy_note: null, months_of_history: 12, steps_moved: 1, confidence: 'high', confidence_reasons: [], rising_eligible: true,
  relevance: 'direct', relevance_basis: '', hidden_by_default: false, business_relevance: null, intent: 'informational', intent_confidence: 'medium', intent_basis: 'test',
  paid_competition: 'LOW', paid_competition_index: 10, cpc_low: 10, cpc_high: 50, seo_difficulty: null, ...extra
});
const IDEAS = [idea('garden design', 9000), idea('garden design ideas', 2400), idea('garden layout', 1300), idea('small garden design ideas for beginners', 320),
  idea('garden tiny keyword', 90, { confidence: 'low', confidence_reasons: ['low_volume'], rising_eligible: false }), idea('monkey app', 50000, { relevance: 'weak', hidden_by_default: true })];
const FX = { topics: { seed_keyword: 'garden design', country: 'IN', business_context: true, returned: IDEAS.length, rejected: [], duplicates_merged: 0, hidden_weak: 1, min_volume: 200, history_note: null, keywords: IDEAS, notes: [] },
  garden: GARDEN, lawn: LAWN, saved: { keywords: SAVED_ROWS, hidden: 2, clusters: [LAWN], duplicates_merged: 0, not_selectable: 2 } };

// --- the page: the real components; fetch answers from the data above -----------------------------------------------------------------
const STUDIO = path.join(FRONT, 'src/platform/ContentStudioPage.jsx');
fs.writeFileSync(path.join(WORK, 'entry.jsx'), `
import React from 'react'; import { createRoot } from 'react-dom/client'; import { MemoryRouter } from 'react-router-dom';
import { TrendingTopicsTab, BlogWriterTab } from 'STUDIO';
const FX = ${JSON.stringify(FX)}; window.__CALLS__ = []; window.__TOPIC__ = null; window.__GEN__ = null;
window.fetch = async (url, opts = {}) => {
  const u = new URL(String(url), 'http://x'); const p = u.pathname.replace(/^\\/api\\/v1/, ''); const body = opts.body ? JSON.parse(opts.body) : null;
  window.__CALLS__.push({ path: p, body });
  const ok = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  if (p === '/keyword-planner/screen') return ok({ business_context: true, keywords: body.keywords.map(kw => ({ keyword: kw, spam: /casino/.test(kw), reason: /casino/.test(kw) ? 'gambling' : null, hidden: /casino|monkey/.test(kw) })) });
  if (p === '/keyword-planner/topics') return ok(FX.topics);
  if (p.endsWith('/blog-flow/clusters')) return ok({ keywords: [], clusters: [FX.garden], duplicates_merged: 0, not_selectable: 0 });
  if (p.endsWith('/blog-flow/keyword-clusters')) return ok(FX.saved);
  if (p.endsWith('/blog-flow/overlap')) return ok({ matches: body.primary === 'garden design' ? [{ article_id: 7, title: 'Garden design: a complete guide', keyword: 'garden design', status: 'completed', publishing_status: 'published', reason: 'same primary keyword', level: 'high' }] : [] });
  if (p.endsWith('/articles/keywords')) return ok({ primary: body.primary || (body.topic + ' guide'), secondary: [body.topic + ' tips', body.topic + ' ideas'], intent: 'informational', volumes: {}, trends: 'ok' });
  if (p.endsWith('/articles/titles')) return ok({ titles: ['Garden Design Ideas That Work in Small Spaces'] });
  if (p.endsWith('/articles/workflow-stage')) return ok({ detail: 'no research in this check' }, 500);
  if (p.endsWith('/keywords')) return ok({ keywords: [{ keyword: 'garden design' }] });
  return ok({});
};
const b = { id: 1, name: 'Garden Co', country: 'IN', seeds: [] };
function Writer() {
  const [topic, setTopic] = React.useState(null);
  window.__OPEN__ = (t) => setTopic(t);
  return topic ? <BlogWriterTab key={topic.cluster ? topic.cluster.id : topic.title} b={b} selectedTopic={topic} selectedArticle={null} onGenerate={async (x) => { window.__GEN__ = x; }} generating={false} toast={() => {}} onSaved={() => {}} onScheduled={() => {}} /> : null;
}
createRoot(document.getElementById('root')).render(<MemoryRouter><div style={{ padding: 16 }}>
  <div id="tf"><TrendingTopicsTab b={b} onSelectTopic={(t) => { window.__TOPIC__ = t; }} /></div>
  <div id="writer"><Writer /></div>
</div></MemoryRouter>);
`);
const esbuild = require('esbuild');
await esbuild.build({
  entryPoints: [path.join(WORK, 'entry.jsx')], bundle: true, outfile: path.join(WORK, 'out.js'), format: 'iife', jsx: 'automatic', logLevel: 'error',
  loader: { '.js': 'jsx', '.svg': 'dataurl', '.png': 'dataurl' }, nodePaths: [path.join(FRONT, 'node_modules')],
  define: { 'import.meta.env': '{"DEV":false,"PROD":true,"MODE":"production"}', 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'keyword-clusters-check',
    setup(build) {
      build.onResolve({ filter: /^STUDIO$/ }, () => ({ path: STUDIO }));
      build.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: 'nocss' }));
      build.onLoad({ filter: /.*/, namespace: 'nocss' }, () => ({ contents: '', loader: 'js' }));
      // the components are not exported by the page: the export is added while bundling, the source file is not changed
      build.onLoad({ filter: /ContentStudioPage\.jsx$/ }, (a) => ({ contents: `${fs.readFileSync(a.path, 'utf8')}\nexport { TrendingTopicsTab, BlogWriterTab };\n`, loader: 'jsx', resolveDir: path.dirname(a.path) }));
    }
  }]
});
const postcss = require('postcss');
const css = await postcss([require('tailwindcss')({ config: path.join(FRONT, 'tailwind.config.js') })])
  .process(fs.readFileSync(path.join(FRONT, 'src/index.css'), 'utf8'), { from: path.join(FRONT, 'src/index.css') });
fs.writeFileSync(path.join(WORK, 'page.css'), css.css);
fs.writeFileSync(path.join(WORK, 'page.html'), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="page.css"></head><body><div id="root"></div><script src="out.js"></script></body></html>');

// --- Chrome over the DevTools protocol ----------------------------------------------------------------------------------------------
const PORT = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(WORK, 'profile')}`, '--allow-file-access-from-files', '--disable-gpu', '--window-size=1500,1400', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let target;
for (let i = 0; i < 60 && !target; i += 1) { try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).find(t => t.type === 'page'); } catch { await sleep(200); } }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0; const waiting = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
const cmd = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; waiting.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result))); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => { const r = await cmd('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
const until = async (expr, ms = 8000) => { for (let t = 0; t < ms; t += 100) { if (await js(expr)) return true; await sleep(100); } return false; };
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from((await cmd('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })).data, 'base64')); };

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${detail}`}`); };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
try {
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1400, deviceScaleFactor: 1, mobile: false });
  await cmd('Page.navigate', { url: `file:///${path.join(WORK, 'page.html').replace(/\\/g, '/')}` });
  // page helpers: the buttons / inputs of a part of the page, a click that lets React render, typing into a React input
  await js(`window.BTN = (root, text) => [...document.querySelector(root).querySelectorAll('button')].find(b => b.textContent.trim().startsWith(text));
    window.CLICK = async (el) => { el.click(); await new Promise(r => setTimeout(r, 250)); };
    window.TYPE = async (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 150)); };
    window.PRIMARY = () => [...document.querySelectorAll('#writer label, #writer div')].find(d => d.textContent.trim().startsWith('Primary keyword'))?.querySelector('input')?.value;
    window.SECONDARY = () => [...document.querySelectorAll('#writer input[aria-label^="Secondary keyword"]')];`);

  // 1. Topic Finder: clusters card
  check('Topic Finder: Keyword clusters card shown', await until("!!document.querySelector('[data-testid=topic-clusters]') && !!BTN('#tf', 'Write this cluster')"), 'no cluster card / button');
  const sent = await js("(window.__CALLS__.find(c => c.path.endsWith('/blog-flow/clusters')) || {}).body?.keywords?.map(r => r.keyword)");
  check('Topic Finder: clusters built from the shown, validated ideas only', eq(sent, ['garden design', 'garden design ideas', 'garden layout', 'small garden design ideas for beginners']), JSON.stringify(sent));
  const card = await js("document.querySelector('[data-testid=topic-clusters]').innerText");
  check('Cluster card: primary, secondary and long-tail groups', /Primary \(1\)/i.test(card) && /Secondary \(2\)/i.test(card) && /Long-tail \(1\)/i.test(card), card);
  check('Cluster card: SEO difficulty only when checked ("Not checked", never 0)', /Not checked/.test(card) && /41/.test(card) && !/\b0\b/.test(card.replace(/\d[\d,]*0\b/g, '')), card);
  await shot('clusters-topic-finder.png');
  await js("CLICK(BTN('#tf', 'Write this cluster'))");
  const handed = await js('window.__TOPIC__');
  check('Write this cluster hands the whole cluster to the writer', handed && handed.title === 'garden design' && eq(handed.cluster?.keywords, GARDEN.keywords) && eq(handed.selected, GARDEN.keywords.slice(1)), JSON.stringify(handed && { title: handed.title, selected: handed.selected }));

  // 2. Writer opened with that cluster
  await js('window.__CALLS__.length = 0; window.__OPEN__(window.__TOPIC__)');
  await until('!!PRIMARY()');
  await sleep(1200); // the screening (500 ms) and overlap (700 ms) checks run once typing pauses
  check('Writer: primary keyword from the cluster', (await js('PRIMARY()')) === 'garden design', await js('PRIMARY()'));
  check('Writer: secondary + long-tail keywords from the cluster, in order', eq(await js('SECONDARY().map(i => i.value)'), GARDEN.keywords.slice(1)), JSON.stringify(await js('SECONDARY().map(i => i.value)')));
  check('Writer: long-tail keyword marked', (await js("SECONDARY()[2].parentElement.textContent.includes('long-tail')")) === true);
  check('Writer: the cluster is not rewritten by the AI keyword generator', (await js("window.__CALLS__.filter(c => c.path.endsWith('/articles/keywords')).length")) === 0);
  check('Writer: overlap warning when a similar article exists', await until("(document.querySelector('[data-testid=overlap-warning]')?.innerText || '').includes('Garden design: a complete guide')"), 'no warning');
  const ov = await js("(window.__CALLS__.find(c => c.path.endsWith('/blog-flow/overlap')) || {}).body");
  check('Overlap check sends the primary and the secondary keywords', ov && ov.primary === 'garden design' && eq(ov.secondary, GARDEN.keywords.slice(1)), JSON.stringify(ov));
  await shot('clusters-writer.png');

  // spam keyword typed by hand: flagged, Next blocked; removing it unblocks
  await js("(async () => { await CLICK(BTN('#writer', 'Add keyword')); const s = SECONDARY(); await TYPE(s[s.length - 1], 'garden casino bonus'); })()");
  await sleep(900);
  const nextOff = await js("BTN('#writer', 'Next: Choose SEO Title').disabled");
  check('Writer: a spam keyword is flagged and blocks Next', nextOff && (await js("document.querySelector('#writer').innerText.includes('Spam keyword')")), `disabled=${nextOff}`);
  await js("(async () => { const s = SECONDARY(); await CLICK(s[s.length - 1].parentElement.querySelector('button[title=Remove]')); })()");
  // duplicate typed by hand: flagged, sent once
  await js("(async () => { await CLICK(BTN('#writer', 'Add keyword')); const s = SECONDARY(); await TYPE(s[s.length - 1], 'Garden  Design Ideas'); })()");
  await sleep(900);
  check('Writer: Next allowed again once the spam keyword is removed', (await js("BTN('#writer', 'Next: Choose SEO Title').disabled")) === false);
  check('Writer: a duplicate keyword is flagged', await js("document.querySelector('#writer').innerText.includes('Duplicate: already in this article')"));
  // a keyword unrelated to the business: taken out of the secondary keywords, with no "not related" note
  await js("(async () => { await CLICK(BTN('#writer', 'Add keyword')); const s = SECONDARY(); await TYPE(s[s.length - 1], 'monkey app'); })()");
  await sleep(900);
  const left = await js('SECONDARY().map(i => i.value)');
  check('Writer: an unrelated secondary keyword is removed from the list, no note shown', !left.includes('monkey app') && !(await js("document.querySelector('#writer').innerText.includes('Not related to this business')")), JSON.stringify(left));

  // SEO title, then generation: primary first, each secondary once, cluster order kept
  await js("CLICK(BTN('#writer', 'Next: Choose SEO Title'))");
  await until("window.__CALLS__.some(c => c.path.endsWith('/articles/titles'))");
  const titleBody = await js("window.__CALLS__.find(c => c.path.endsWith('/articles/titles')).body");
  check('SEO title request: primary + secondary keywords without duplicates', titleBody.primary === 'garden design' && eq(titleBody.secondary, GARDEN.keywords.slice(1)), JSON.stringify(titleBody));
  await until("!!BTN('#writer', 'Next: Generate Blog') && !BTN('#writer', 'Next: Generate Blog').disabled");
  await js("CLICK(BTN('#writer', 'Next: Generate Blog'))");
  await until('!!window.__GEN__', 15000);
  const gen = await js('window.__GEN__');
  check('Article generation: the complete cluster, primary first, no duplicates', gen && eq(gen.keywords, GARDEN.keywords) && gen.title === 'Garden Design Ideas That Work in Small Spaces', JSON.stringify(gen && { keywords: gen.keywords, title: gen.title }));

  // 3. My saved keywords, inside a writer opened without a cluster
  await js("window.__OPEN__({ title: 'lawn', selected: [] })");
  await until("document.querySelector('#writer').innerText.includes('My saved keywords') && document.querySelector('#writer').innerText.includes('lawn care')");
  const picker = await js("[...document.querySelectorAll('#writer table')].find(t => t.innerText.includes('Your rank'))?.innerText || ''");
  check('Saved keywords: Intent, Confidence and SEO difficulty columns', /Intent/.test(picker) && /Confidence/.test(picker) && /SEO difficulty/.test(picker), picker.slice(0, 200));
  check('Saved keywords: spam / unrelated keywords hidden by default', !/casino|monkey/.test(picker), picker);
  check('Saved keywords: SEO difficulty shown only when checked', /33/.test(picker) && /Not checked/.test(picker), picker);
  await js("CLICK(BTN('#writer', 'Show hidden (2)'))");
  const flagged = await js(`(() => { const t = [...document.querySelectorAll('#writer table')].find(t => t.innerText.includes('Your rank'));
    return [...t.querySelectorAll('tbody tr')].filter(tr => /casino|monkey/.test(tr.innerText)).map(tr => ({ text: tr.innerText, disabled: tr.querySelector('input').disabled })); })()`);
  check('Saved keywords: flagged keywords shown on request, not selectable', flagged.length === 2 && flagged.every(f => f.disabled) && /spam/.test(flagged[0].text + flagged[1].text), JSON.stringify(flagged));
  await js("CLICK(BTN('#writer', 'Clusters'))");
  await shot('clusters-saved.png');
  await js("CLICK(BTN('#writer', 'Use this cluster'))");
  await sleep(300);
  check('Use this cluster: primary and secondary keywords replaced by the cluster', (await js('PRIMARY()')) === 'lawn care' && eq(await js('SECONDARY().map(i => i.value)'), LAWN.keywords.slice(1)), JSON.stringify({ p: await js('PRIMARY()'), s: await js('SECONDARY().map(i => i.value)') }));

  // 4. Regenerate: the primary keyword is kept while the topic is unchanged; after the Topic field changes it is written from the new topic
  await js(`window.TOPICBOX = () => document.querySelector('#writer input[placeholder^="e.g. social media"]'); window.REGEN = () => BTN('#writer', 'Regenerate');`);
  await js("window.__CALLS__.length = 0; CLICK(REGEN())");
  await until("window.__CALLS__.some(c => c.path.endsWith('/articles/keywords'))");
  await sleep(300);
  const same = await js("({ sent: window.__CALLS__.filter(c => c.path.endsWith('/articles/keywords')).pop().body.primary, now: PRIMARY(), label: REGEN().textContent.trim() })");
  check('Regenerate, topic unchanged: primary keyword kept', same.sent === 'lawn care' && same.now === 'lawn care', JSON.stringify(same));
  await js("TYPE(TOPICBOX(), 'stock work')");
  const label = await js('REGEN().textContent.trim()');
  check('Topic changed: the button says Regenerate Keywords', label === 'Regenerate Keywords', label);
  await js("window.__CALLS__.length = 0; CLICK(REGEN())");
  await until("window.__CALLS__.some(c => c.path.endsWith('/articles/keywords'))");
  await sleep(300);
  const fresh = await js("({ body: window.__CALLS__.filter(c => c.path.endsWith('/articles/keywords')).pop().body, now: PRIMARY(), sec: SECONDARY().map(i => i.value), label: REGEN().textContent.trim() })");
  check('Regenerate after the topic changed: primary keyword written from the new topic', fresh.body.topic === 'stock work' && fresh.body.primary === '' && fresh.now === 'stock work guide' && fresh.sec.includes('stock work tips'), JSON.stringify(fresh));
  check('After regenerating: back to Regenerate Secondary Keywords', fresh.label === 'Regenerate Secondary Keywords', fresh.label);
} catch (e) {
  check('page loaded and ran', false, e.stack || String(e));
} finally {
  ws.close(); chrome.kill();
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile for a moment */ }
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
