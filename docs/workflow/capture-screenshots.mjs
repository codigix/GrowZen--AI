// Takes one screenshot of every page the workflow document shows, into docs/workflow/screenshots/<slug>.png.
//
//   cd frontend && npm i -D playwright && npx playwright install chromium     (once)
//   BEVISIBE_EMAIL=you@x.com BEVISIBE_PASSWORD=... [PROJECT_ID=4] node ../docs/workflow/capture-screenshots.mjs
//
// Optional: APP=http://localhost:3100  API=http://localhost:8000  ONLY=quick-audit,dashboard (just these slugs)
// It reads the page list from the part-*.md files ("### Name (`/route`)" followed by the image line), so the document and the pictures always match.
// Use a project with real data (and Google connected) so the pictures are not empty.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const APP = process.env.APP || 'http://localhost:3100';
const API = process.env.API || 'http://localhost:8000';
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const { BEVISIBE_EMAIL: email, BEVISIBE_PASSWORD: password, PROJECT_ID: project } = process.env;
if (!email || !password) { console.error('Set BEVISIBE_EMAIL and BEVISIBE_PASSWORD.'); process.exit(1); }

// page list from the documents
const pages = [];
for (const f of fs.readdirSync(here).filter(n => /^part-.*\.md$/.test(n)).sort()) {
  const md = fs.readFileSync(path.join(here, f), 'utf8');
  for (const m of md.matchAll(/^###\s+.*?\(`([^`]+)`\)\s*\n!\[[^\]]*\]\(screenshots\/([^)]+)\.png\)/gm)) pages.push({ route: m[1], slug: m[2] });
}
const seen = new Set();
const list = pages.filter(p => !seen.has(p.slug) && seen.add(p.slug) && (!only.length || only.includes(p.slug)));
console.log(`${list.length} pages`);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const login = await ctx.request.post(`${API}/api/v1/auth/login`, { data: { email, password } });
if (!login.ok()) { console.error('Sign-in failed:', login.status(), await login.text()); process.exit(1); }
if (project) await ctx.addCookies([{ name: 'seo_project', value: String(project), url: APP }]);
const page = await ctx.newPage();
fs.mkdirSync(path.join(here, 'screenshots'), { recursive: true });

for (const { route, slug } of list) {
  const url = route.includes(':') ? null : `${APP}${route}`; // a route with :id needs a real id: open it from its list page and shoot that instead
  if (!url) { console.log('skip (needs an id):', route); continue; }
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(here, 'screenshots', `${slug}.png`), fullPage: false });
    console.log('ok  ', slug);
  } catch (e) { console.log('FAIL', slug, e.message.split('\n')[0]); }
}
await browser.close();
