// Browser check of the Topic Finder tables (Blogs → Topic Finder, TrendingTopicsTab) with made-up Keyword Planner data: no backend, no login.
// Regression checks for:
//   - the Query column: right after the checkbox in Top and Rising, the keyword shown on every row and on every page, still on screen
//     (pinned) when the table scrolls sideways on a narrow screen, and the row's own keyword used by Check, bulk check and Write it;
//   - Rising queries: only eligible rows (confidence and minimum volume), sorted by the 3-month AVERAGE growth (growth_3m), not the old
//     point-to-point three_month_change, in one order across both pages;
//   - Top queries sorted by average monthly searches across both pages.
// Needs Google Chrome.
//
//   node scripts/check-topic-finder.mjs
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
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'topic-finder-check-'));

// --- made-up data, shaped like GET /keyword-planner/topics -------------------------------------------------------------------------
const month = (i) => ({ year: 2026, month: ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'][i] });
const row = (keyword, avg, growth3m, extra = {}) => ({
  keyword, variants: [], avg_monthly_searches: avg, planner_avg_monthly_searches: avg,
  monthly_search_volumes: Array.from({ length: 12 }, (_, i) => ({ ...month(i), monthly_searches: avg })),
  growth_3m: growth3m, growth_3m_note: null, recent_3m_avg: avg, previous_3m_avg: avg, year_ago_3m_avg: null, growth_yoy: null, growth_yoy_note: 'needs 15 months of history, has 12',
  months_of_history: 12, steps_moved: 2, confidence: 'high', confidence_reasons: [], rising_eligible: growth3m != null && growth3m > 0,
  relevance: 'direct', relevance_basis: '', hidden_by_default: false, business_relevance: null, intent: 'commercial', intent_confidence: 'medium', intent_basis: 'test',
  paid_competition: 'LOW', paid_competition_index: 10, cpc_low: 10, cpc_high: 50, seo_difficulty: null,
  three_month_change: growth3m, ...extra
});
const rows = [row('garden design', 90000, 4)];
for (let i = 1; i <= 24; i += 1) rows.push(row(`garden idea ${String(i).padStart(2, '0')}`, 1000 + i * 100, 5 + i * 3)); // growth 8..77%, volume 1,100..3,400
// The trap rows: the old point-to-point change says "top of Rising", the 3-month average says otherwise.
rows.push(row('garden pointy spike', 5000, 2, { three_month_change: 900 }));
// Ineligible: biggest growth of all, but low volume / low confidence: must not be in Rising unless asked for.
rows.push(row('garden tiny keyword', 90, 300, { confidence: 'low', confidence_reasons: ['low_volume'], rising_eligible: false }));
// Hidden (unrelated): never in either list by default.
rows.push(row('monkey app', 50000, 60, { relevance: 'weak', hidden_by_default: true }));
const TOPICS = { seed_keyword: 'garden design', country: 'IN', business_context: true, source: 'Google Ads Keyword Planner', returned: rows.length, from_planner: rows.length,
  rejected: [], duplicates_merged: 0, hidden_weak: 1, min_volume: 200, history_note: null, keywords: rows, notes: [] };
const visible = rows.filter(r => !r.hidden_by_default);
const EXPECT_TOP = [...visible].sort((a, b) => b.avg_monthly_searches - a.avg_monthly_searches).slice(0, 20).map(r => r.keyword);
const EXPECT_RISING = visible.filter(r => r.rising_eligible && r.growth_3m > 0).sort((a, b) => b.growth_3m - a.growth_3m).slice(0, 20).map(r => r.keyword);
const FX = { keywords: { keywords: [{ keyword: 'garden design' }] }, screen: { business_context: true, keywords: [{ keyword: 'garden design', spam: false, hidden: false }] }, topics: TOPICS };

// --- the page: the real TrendingTopicsTab, bundled with esbuild; fetch answers from the data above ------------------------------------
const STUDIO = path.join(FRONT, 'src/platform/ContentStudioPage.jsx');
fs.writeFileSync(path.join(WORK, 'entry.jsx'), `
import React from 'react'; import { createRoot } from 'react-dom/client'; import { MemoryRouter } from 'react-router-dom';
import { TrendingTopicsTab } from 'STUDIO';
const FX = ${JSON.stringify(FX)}; window.__CALLS__ = []; window.__TOPIC__ = null;
window.fetch = async (url, opts = {}) => {
  const u = new URL(String(url), 'http://x'); const p = u.pathname.replace(/^\\/api\\/v1/, ''); const body = opts.body ? JSON.parse(opts.body) : null;
  window.__CALLS__.push({ path: p, body });
  const ok = (d) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (p.endsWith('/keywords') && opts.method === 'POST') return ok({ added: body.length, total: body.length, existing: [], updated: 0 });
  if (p.endsWith('/keywords')) return ok(FX.keywords);
  if (p === '/keyword-planner/screen') return ok(FX.screen);
  if (p === '/keyword-planner/topics') return ok(FX.topics);
  if (p.endsWith('/keyword-difficulty/batch')) return ok({ results: body.keywords.map(k => ({ keyword: k, score: 40 })) });
  return ok({});
};
createRoot(document.getElementById('root')).render(<MemoryRouter><div style={{ padding: 16 }}><TrendingTopicsTab b={{ id: 1, name: 'Garden Co', country: 'IN', seeds: [] }} onSelectTopic={(t) => { window.__TOPIC__ = t; }} /></div></MemoryRouter>);
`);
const esbuild = require('esbuild');
await esbuild.build({
  entryPoints: [path.join(WORK, 'entry.jsx')], bundle: true, outfile: path.join(WORK, 'out.js'), format: 'iife', jsx: 'automatic', logLevel: 'error',
  loader: { '.js': 'jsx', '.svg': 'dataurl', '.png': 'dataurl' }, nodePaths: [path.join(FRONT, 'node_modules')],
  define: { 'import.meta.env': '{"DEV":false,"PROD":true,"MODE":"production"}', 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'topic-finder-check',
    setup(build) {
      build.onResolve({ filter: /^STUDIO$/ }, () => ({ path: STUDIO }));
      build.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: 'nocss' }));
      build.onLoad({ filter: /.*/, namespace: 'nocss' }, () => ({ contents: '', loader: 'js' }));
      // the component is not exported by the page: the export is added while bundling, the source file is not changed
      build.onLoad({ filter: /ContentStudioPage\.jsx$/ }, (a) => ({ contents: `${fs.readFileSync(a.path, 'utf8')}\nexport { TrendingTopicsTab };\n`, loader: 'jsx', resolveDir: path.dirname(a.path) }));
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
const shot = async (name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); fs.writeFileSync(path.join(SHOTS, name), Buffer.from((await cmd('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
const size = (width) => cmd('Emulation.setDeviceMetricsOverride', { width, height: 1400, deviceScaleFactor: 1, mobile: false });

const results = [];
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${detail}`}`); };
try {
  await cmd('Page.enable'); await cmd('Runtime.enable'); await size(1500);
  await cmd('Page.navigate', { url: `file:///${path.join(WORK, 'page.html').replace(/\\/g, '/')}` });
  for (let i = 0; i < 80 && !(await js("document.querySelectorAll('tbody tr').length > 10")); i += 1) await sleep(250);
  await sleep(300);
  await shot('topic-finder-1500.png');

  // helpers in the page: table i, its headings, a column's cells, its card's pager
  await js(`window.T = () => [...document.querySelectorAll('table')];
    window.H = (t) => [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
    window.C = (t, name) => [...t.querySelectorAll('tbody tr')].map(tr => tr.children[H(t).indexOf(name)]);
    window.CARD = (t) => t.parentElement.parentElement;
    window.PAGE = async (t, n) => { [...CARD(t).querySelectorAll('button')].find(b => b.textContent.trim() === String(n)).click(); await new Promise(r => setTimeout(r, 250)); };
    window.QUERIES = async (i) => { const out = []; for (const n of [1, 2]) { await PAGE(T()[i], n); out.push(...C(T()[i], 'Query').map(td => td.textContent.trim())); } await PAGE(T()[i], 1); return out; };`);

  for (const [i, label] of [[0, 'Top'], [1, 'Rising']]) {
    const heads = await js(`H(T()[${i}])`);
    check(`${label}: Query column right after the checkbox`, heads[1] === 'Select' && heads[2] === 'Query', JSON.stringify(heads));
    const empty = await js(`C(T()[${i}], 'Query').filter(td => !td.textContent.trim()).length`);
    check(`${label}: every row shows its keyword`, empty === 0, `${empty} empty Query cells`);
  }
  const top = await js('QUERIES(0)');
  check('Top: sorted by average monthly searches across both pages', JSON.stringify(top) === JSON.stringify(EXPECT_TOP), `got ${JSON.stringify(top)}\n     want ${JSON.stringify(EXPECT_TOP)}`);
  const rising = await js('QUERIES(1)');
  check('Rising: 3-month average growth, descending, one order across both pages', JSON.stringify(rising) === JSON.stringify(EXPECT_RISING), `got ${JSON.stringify(rising)}\n     want ${JSON.stringify(EXPECT_RISING)}`);
  // "garden pointy spike" has the biggest point-to-point change (+900%) but only +2% on 3-month averages: it must not lead Rising
  check('Rising: not ordered by the old point-to-point change', rising[0] !== 'garden pointy spike' && rising.indexOf('garden pointy spike') === EXPECT_RISING.indexOf('garden pointy spike'), `first is ${rising[0]}`);
  check('Rising: low-confidence / low-volume rows left out by default', !rising.includes('garden tiny keyword'), 'garden tiny keyword is listed');
  check('Hidden (unrelated) rows in neither list by default', !top.includes('monkey app') && !rising.includes('monkey app'), 'monkey app is listed');

  // the row's own keyword is what Check, bulk check and Write it use
  const actions = await js(`(async () => {
    const t = T()[0]; const q = (r) => C(t, 'Query')[r].textContent.trim(); window.__CALLS__.length = 0;
    C(t, 'SEO difficulty')[1].querySelector('button').click(); await new Promise(r => setTimeout(r, 300));
    const single = window.__CALLS__.filter(c => c.path.includes('difficulty')).map(c => c.body.keywords);
    window.__CALLS__.length = 0;
    const boxes = [...t.querySelectorAll('tbody input[type=checkbox]')]; boxes[2].click(); boxes[3].click(); await new Promise(r => setTimeout(r, 100));
    [...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Check SEO difficulty')).click(); await new Promise(r => setTimeout(r, 300));
    const bulk = window.__CALLS__.filter(c => c.path.includes('difficulty')).map(c => c.body.keywords);
    [...C(t, 'Action')[4].querySelectorAll('button')].find(b => b.textContent.trim() === 'Write it').click();
    return { single, row1: q(1), bulk, rows23: [q(2), q(3)], write: window.__TOPIC__ && window.__TOPIC__.title, row4: q(4) };
  })()`);
  check('Check sends the row\'s keyword', JSON.stringify(actions.single) === JSON.stringify([[actions.row1]]), JSON.stringify(actions));
  check('Bulk check sends the ticked rows\' keywords', JSON.stringify(actions.bulk) === JSON.stringify([actions.rows23]), JSON.stringify(actions));
  check('Write it hands over the row\'s keyword', actions.write === actions.row4, JSON.stringify(actions));

  // Save to My Keywords: the row's keyword through the existing save endpoint; an already saved keyword is never sent again
  const save = await js(`(async () => {
    const t = T()[0]; const q = (r) => C(t, 'Query')[r].textContent.trim(); const btn = (r, txt) => [...C(t, 'Action')[r].querySelectorAll('button')].find(b => b.textContent.trim() === txt);
    const savedRow = C(t, 'Query').findIndex(td => td.textContent.trim() === 'garden design');
    const before = btn(savedRow, 'Save') ? 'button' : C(t, 'Action')[savedRow].textContent.includes('Saved') ? 'saved' : '?';
    window.__CALLS__.length = 0;
    btn(5, 'Save').click(); await new Promise(r => setTimeout(r, 400));
    const single = window.__CALLS__.filter(c => c.path === '/businesses/1/keywords' && c.body).map(c => c.body.map(k => k.keyword));
    const one = window.__CALLS__.find(c => c.path === '/businesses/1/keywords' && c.body)?.body[0] || {};
    const after = C(t, 'Action')[5].textContent;
    window.__CALLS__.length = 0;
    const boxes = [...t.querySelectorAll('tbody input[type=checkbox]')]; boxes.filter(x => x.checked).forEach(x => x.click()); await new Promise(r => setTimeout(r, 100));
    for (const i of [5, 6, savedRow]) boxes[i].click();
    await new Promise(r => setTimeout(r, 100));
    [...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Save to My Keywords')).click(); await new Promise(r => setTimeout(r, 400));
    const bulk = window.__CALLS__.filter(c => c.path === '/businesses/1/keywords' && c.body).map(c => c.body.map(k => k.keyword));
    return { before, single, row5: q(5), row6: q(6), one, after, bulk, note: document.querySelector('[role=status]')?.textContent || '' };
  })()`);
  check('Save: an already saved keyword shows Saved, no Save button', save.before === 'saved', JSON.stringify(save));
  check('Save: sends the row\'s keyword, marked for blogs, from the Topic Finder', eq(save.single, [[save.row5]]) && eq(save.one.uses, ['blog']) && save.one.source?.kind === 'topic_finder' && save.one.difficulty === undefined, JSON.stringify(save));
  check('Save: the row then shows Saved', save.after.includes('Saved'), save.after);
  check('Save to My Keywords (bulk): only the selected keywords not saved yet', eq(save.bulk, [[save.row6]]) && /saved to My Keywords/.test(save.note), JSON.stringify(save));

  // narrow screen: the table scrolls sideways and the Query cell stays on screen, on top
  await size(900); await sleep(300);
  const pinned = await js(`(() => { const t = T()[0], box = t.parentElement; box.scrollLeft = box.scrollWidth;
    const td = C(t, 'Query')[0], r = td.getBoundingClientRect(), b = box.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + 15, r.top + r.height / 2);
    return { scrolls: box.scrollWidth > box.clientWidth, inView: r.left >= b.left - 1 && r.right <= b.right + 1, onTop: td.contains(hit), text: td.textContent.trim() }; })()`);
  await shot('topic-finder-900-scrolled.png');
  check('Narrow screen: Query stays visible and on top when scrolled sideways', pinned.scrolls && pinned.inView && pinned.onTop && Boolean(pinned.text), JSON.stringify(pinned));
} catch (e) {
  check('page loaded and ran', false, e.stack || String(e));
} finally {
  ws.close(); chrome.kill();
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile for a moment */ }
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
