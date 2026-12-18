// Annotated screenshots: you sign in yourself in the browser window that opens; nothing is typed for you.
//   ROUTES_FILE=routes.txt node capture-annotated.mjs      (run where `playwright` is installed)
// Env: APP=http://localhost:3100  ONLY=/website-audit,/page-indexing  OUT=<folder>
// For each page it saves <slug>.png with numbered red arrows on the main controls, <slug>.legend.txt naming each number,
// and one more picture per tab it finds (<slug>--tab-<name>.png).
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const APP = process.env.APP || 'http://localhost:3100';
const OUT = process.env.OUT || path.resolve('screenshots');
fs.mkdirSync(OUT, { recursive: true });
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const fromFile = process.env.ROUTES_FILE ? fs.readFileSync(process.env.ROUTES_FILE, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
const list = only.length ? only : fromFile;
const slug = r => r.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '') || 'home';

const browser = await chromium.launch({ headless: false });
const ctx = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
const page = await ctx.newPage();
await page.goto(`${APP}/login`);
console.log('Sign in in the browser window (and pick the project). Waiting up to 10 minutes...');
await page.waitForURL(u => !/login|register/.test(u.pathname), { timeout: 600000 });
await page.waitForTimeout(2000);

const mark = () => page.evaluate(() => {
  document.querySelectorAll('.__arr').forEach(e => e.parentNode.removeChild(e));
  const main = document.querySelector('main') || document.body;
  const els = [...main.querySelectorAll('button,[role=tab],a[href],input,select')].filter(e => {
    const r = e.getBoundingClientRect();
    return r.width > 24 && r.height > 14 && r.top > 150 && r.top < innerHeight - 20 && r.left > 330 && getComputedStyle(e).visibility !== 'hidden';
  });
  const seen = new Set();
  const pick = [];
  for (const e of els) {
    const t = (e.innerText || e.placeholder || e.getAttribute('aria-label') || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!t || seen.has(t) || /^(Step \d+ of|Default period|Home$)/.test(t)) continue;
    seen.add(t);
    pick.push([e, t]);
    if (pick.length >= 8) break;
  }
  return pick.map(([e, t], i) => {
    const r = e.getBoundingClientRect();
    const d = document.createElement('div');
    d.className = '__arr';
    d.style.cssText = `position:fixed;z-index:99999;left:${Math.max(0, r.left - 38)}px;top:${r.top + r.height / 2 - 13}px;pointer-events:none;display:flex;align-items:center;font:700 13px sans-serif;color:#fff`;
    d.innerHTML = `<span style="background:#dc2626;border-radius:13px;min-width:26px;height:26px;display:flex;align-items:center;justify-content:center">${i + 1}</span><span style="color:#dc2626;font-size:22px;line-height:1;margin-left:1px">&#10132;</span>`;
    document.body.appendChild(d);
    e.style.outline = '2px solid #dc2626';
    e.style.outlineOffset = '1px';
    return `${i + 1}. ${t}`;
  });
});

for (const route of list) {
  const s = slug(route);
  try {
    await page.goto(APP + route, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const legend = await mark();
    await page.screenshot({ path: path.join(OUT, `${s}.png`) });
    fs.writeFileSync(path.join(OUT, `${s}.legend.txt`), legend.join('\n'));
    console.log('ok', s, legend.length, 'marks');
    const tabs = await page.$$('main [role=tab]');
    for (let i = 0; i < Math.min(tabs.length, 8); i++) {
      const t = (await tabs[i].innerText()).trim().replace(/\s+/g, '-').toLowerCase().slice(0, 30);
      if (!t) continue;
      await tabs[i].click().catch(() => {});
      await page.waitForTimeout(1500);
      const lg = await mark();
      await page.screenshot({ path: path.join(OUT, `${s}--tab-${t}.png`) });
      fs.writeFileSync(path.join(OUT, `${s}--tab-${t}.legend.txt`), lg.join('\n'));
    }
  } catch (e) { console.log('FAIL', s, e.message.split('\n')[0]); }
}
await browser.close();
