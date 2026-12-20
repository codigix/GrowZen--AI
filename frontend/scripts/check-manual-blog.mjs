// Browser check of "Paste my own blog" with made-up data: no backend, no login, no AI. The real writer is bundled with esbuild and every
// API call is answered by a stub. Checks: the button is on the Topic & Intent screen; a Google Docs style paste keeps headings,
// paragraphs, lists and real bold (not the whole-paste <b style="font-weight:normal"> wrapper) and drops styles, images and links;
// the save is refused below 50 words; the request carries the title, keywords and meta; the saved article is handed over to be opened.
// Needs Google Chrome.
//
//   node scripts/check-manual-blog.mjs
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const FRONT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(FRONT, 'package.json'));
const CHROME = process.env.CHROME || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'manual-blog-check-'));
const STUDIO = path.join(FRONT, 'src/platform/ContentStudioPage.jsx');

fs.writeFileSync(path.join(WORK, 'entry.jsx'), `
import React from 'react'; import { createRoot } from 'react-dom/client'; import { MemoryRouter } from 'react-router-dom';
import { BlogWriterTab } from 'STUDIO';
window.__CALLS__ = []; window.__OPENED__ = null; window.__TOASTS__ = [];
window.fetch = async (url, opts = {}) => {
  const p = new URL(String(url), 'http://x').pathname.replace(/^\\/api\\/v1/, ''); const body = opts.body ? JSON.parse(opts.body) : null;
  window.__CALLS__.push({ path: p, body, method: opts.method || 'GET' });
  const ok = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  if (p.endsWith('/articles/manual/extract')) { await new Promise(r => setTimeout(r, 600)); return ok({ title: 'Why digital marketing matters', keyword: 'digital marketing', secondary: ['seo services', 'online ads'], meta: 'Digital marketing helps small businesses grow online.', blog_title: 'Why digital marketing matters', body: body.body.replace('<p>SEO Metadata</p>', '').trim(), slug: 'why-digital-marketing-matters', found: { blog_title: true, title: false, keyword: false, secondary: false, meta: true }, ai: true, labels_removed: 1 }); }
  if (p.endsWith('/articles/manual')) return ok({ id: 42, status: 'completed', keyword: body.keyword, title: body.title, body: body.body }, 201);
  if (p === '/keyword-planner/screen') return ok({ business_context: true, keywords: body.keywords.map(kw => ({ keyword: kw, spam: false, hidden: false })) });
  if (p.endsWith('/blog-flow/keyword-clusters')) return ok({ keywords: [], clusters: [], hidden: 0 });
  if (p.endsWith('/blog-flow/overlap')) return ok({ matches: [] });
  return ok({});
};
const b = { id: 1, name: 'Codigix', country: 'IN', seeds: [] };
createRoot(document.getElementById('root')).render(<MemoryRouter><div id="writer" style={{ padding: 16 }}>
  <BlogWriterTab b={b} selectedTopic={{ title: 'digital marketing', selected: ['seo services'] }} selectedArticle={null} onGenerate={async () => {}} generating={false}
    toast={(m) => window.__TOASTS__.push(m)} onSaved={() => {}} onScheduled={() => {}} onManual={(a) => { window.__OPENED__ = a; }} />
</div></MemoryRouter>);
`);
const esbuild = require('esbuild');
await esbuild.build({
  entryPoints: [path.join(WORK, 'entry.jsx')], bundle: true, outfile: path.join(WORK, 'out.js'), format: 'iife', jsx: 'automatic', logLevel: 'error',
  loader: { '.js': 'jsx', '.svg': 'dataurl', '.png': 'dataurl' }, nodePaths: [path.join(FRONT, 'node_modules')],
  define: { 'import.meta.env': '{"DEV":false,"PROD":true,"MODE":"production"}', 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'manual-blog-check',
    setup(build) {
      build.onResolve({ filter: /^STUDIO$/ }, () => ({ path: STUDIO }));
      build.onResolve({ filter: /\.css$/ }, (a) => ({ path: a.path, namespace: 'nocss' }));
      build.onLoad({ filter: /.*/, namespace: 'nocss' }, () => ({ contents: '', loader: 'js' }));
      build.onLoad({ filter: /ContentStudioPage\.jsx$/ }, (a) => ({ contents: `${fs.readFileSync(a.path, 'utf8')}\nexport { BlogWriterTab };\n`, loader: 'jsx', resolveDir: path.dirname(a.path) }));
    }
  }]
});
fs.writeFileSync(path.join(WORK, 'page.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script src="out.js"></script></body></html>');

const PORT = 9400 + Math.floor(Math.random() * 400);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(WORK, 'profile')}`, '--allow-file-access-from-files', '--disable-gpu', '--window-size=1400,1200', 'about:blank'], { stdio: 'ignore' });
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

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     ${detail}`}`); };
const LONG = Array.from({ length: 12 }, () => 'Digital marketing helps small businesses grow online.').join(' ');
// what Google Docs puts on the clipboard: everything inside <b style="font-weight:normal">, styled spans, an image and a link
const GDOCS = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1"><p>SEO Metadata</p><h2 dir="ltr" style="line-height:1.38"><span style="font-size:16pt;font-weight:400">Why digital marketing matters</span></h2><p dir="ltr"><span style="font-weight:400">${LONG} </span><span style="font-weight:700">Key point.</span><a href="https://x.example"><span style="font-weight:400"> a link</span></a></p><ul><li><p><span style="font-weight:400">First item</span></p></li><li><span style="font-style:italic">Second item</span></li></ul><img src="x.png"><p><span style="color:red">Last paragraph.</span></p></b>`;
try {
  await cmd('Page.enable'); await cmd('Runtime.enable');
  await cmd('Page.navigate', { url: `file:///${path.join(WORK, 'page.html').replace(/\\/g, '/')}` });
  await js(`window.BTN = (text) => [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(text));
    window.CLICK = async (el) => { el.click(); await new Promise(r => setTimeout(r, 250)); };
    window.TYPE = async (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 150)); };
    window.Q = (id) => document.querySelector('[data-testid="' + id + '"]');
    window.PASTE = async (html) => { const box = Q('manual-body'); box.innerHTML = html; box.dispatchEvent(new Event('input', { bubbles: true })); box.dispatchEvent(new Event('paste', { bubbles: true })); await new Promise(r => setTimeout(r, 100)); };
    window.SAVE = () => BTN('Save and open in the editor');`);
  check('Topic & Intent: "Paste my own blog" button shown', await until("!!BTN('Paste my own blog')"));
  await js("CLICK(BTN('Paste my own blog'))");
  check('Paste box opens', await until("!!Q('manual-body')"));
  check('Only the paste area at first: no title / keyword / meta fields to fill before pasting', !(await js("!!Q('manual-fields')")));
  await js("PASTE('<p>Too short to read.</p>')");
  check('Too short a paste is not sent for reading', (await js("window.__CALLS__.filter(c => c.path.endsWith('/manual/extract')).length")) === 0);
  await js(`PASTE(${JSON.stringify(GDOCS)})`);
  check('Loading indicator while the blog is read', await until("!!Q('manual-detecting')", 2000));
  check('Save waits while reading', await js('SAVE().disabled'));
  await until("!Q('manual-detecting')");
  const filled = await js("({ t: Q('manual-title').value, k: Q('manual-keyword').value, s: Q('manual-secondary').value, m: Q('manual-meta').value, slug: Q('manual-slug').value, h1: Q('manual-h1').value })");
  check('Fields filled from the pasted blog', filled.t === 'Why digital marketing matters' && filled.k === 'digital marketing' && filled.s === 'seo services, online ads' && filled.m.startsWith('Digital marketing helps') && filled.slug === 'why-digital-marketing-matters' && filled.h1 === 'Why digital marketing matters', JSON.stringify(filled));
  const boxText = await js("Q('manual-body').innerText");
  check('Paste box now shows only the main content (metadata lines removed)', !boxText.includes('SEO Metadata') && boxText.includes('Why digital marketing matters') && boxText.includes('Last paragraph.'), boxText);
  const sent = await js("window.__CALLS__.find(c => c.path.endsWith('/manual/extract')).body.body");
  check('Extraction gets the cleaned blog (headings kept)', sent.includes('<h2>Why digital marketing matters</h2>'), sent);
  const text = await js('document.body.innerText');
  check('Suggested fields are marked "suggested, check it", found ones "from your blog"', text.includes('suggested, check it') && text.includes('from your blog'));
  check('Says the AI suggested the missing fields and a label line was left out', text.includes('suggested by AI') && text.includes('1 line like') && text.includes('taken out of the blog below'));
  await js("TYPE(Q('manual-title'), 'Digital marketing for small business')");
  check('Slug follows the edited title', (await js("Q('manual-slug').value")) === 'digital-marketing-for-small-business');
  await js("TYPE(Q('manual-slug'), 'My Own Slug')");
  await js("TYPE(Q('manual-title'), 'Digital marketing for small business owners')");
  check('A slug edited by hand stays', (await js("Q('manual-slug').value")) === 'my-own-slug');
  check('Save allowed once the blog is read', !(await js('SAVE().disabled')));
  await js('CLICK(SAVE())');
  await until('!!window.__OPENED__');
  const call = await js("window.__CALLS__.find(c => c.path.endsWith('/articles/manual'))");
  const html = call?.body?.body || '';
  check('Save request carries the edited fields and slug', call && call.method === 'POST' && call.body.title === 'Digital marketing for small business owners' && call.body.keyword === 'digital marketing' && call.body.slug === 'my-own-slug' && JSON.stringify(call.body.secondary_keywords) === '["seo services","online ads"]' && call.body.meta_description.startsWith('Digital marketing helps'), JSON.stringify(call?.body));
  check('Heading kept as H2', html.includes('<h2>Why digital marketing matters</h2>'), html);
  check('Google Docs wrapper is not turned into bold', !html.startsWith('<strong>') && (html.match(/<strong>/g) || []).length === 1 && html.includes('<strong>Key point.</strong>'), html);
  check('Lists and italics kept', /<ul>\s*<li>(<p>)?First item(<\/p>)?<\/li>\s*<li><em>Second item<\/em><\/li>\s*<\/ul>/.test(html), html);
  check('Styles, images and links dropped, link text kept', !/style=|<img|<a |href/.test(html) && html.includes('a link') && html.includes('<p>Last paragraph.</p>'), html);
  check('Saved article handed over to open in the editor', (await js('window.__OPENED__?.id')) === 42 && (await js('window.__TOASTS__.length')) === 1);
  check('Paste box closed after saving', await until("!Q('manual-body')"));} catch (e) {
  check('page loaded and ran', false, e.stack || String(e));
} finally {
  ws.close(); chrome.kill();
  try { fs.rmSync(WORK, { recursive: true, force: true }); } catch { /* Chrome may still hold its profile for a moment */ }
}
const failed = results.filter(r => !r.ok).length;
console.log(`\n${failed ? 'FAILED' : 'all passed'}: ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
