// Tab screenshots, named by the tab that is really selected after the click (not by the tab that was clicked).
//   ROUTES_FILE=routes-tabs.txt OUT=shots3 node capture-tabs.mjs     (run where `playwright` is installed)
// You sign in yourself in the window that opens; nothing is typed for you.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const APP = process.env.APP || 'http://localhost:3100';
const OUT = process.env.OUT || path.resolve('shots3');
fs.mkdirSync(OUT, { recursive: true });
const list = fs.readFileSync(process.env.ROUTES_FILE, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
const slug = r => r.replace(/^\//, '').replace(/[^a-z0-9]+/gi, '-').replace(/-$/, '') || 'home';
const clean = t => t.trim().replace(/\s+/g, ' ').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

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
const activeTab = () => page.evaluate(() => {
  const main = document.querySelector('main') || document.body;
  const a = [...main.querySelectorAll('[role=tab][aria-selected=true]')].map(e => (e.innerText || '').trim());
  return a;
});

for (const route of list) {
  const s = slug(route);
  try {
    await page.goto(APP + route, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForLoadState('networkidle', { timeout: 25000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const n = (await page.$$('main [role=tab]')).length;
    const done = new Set();
    for (let i = 0; i < Math.min(n, 12); i++) {
      const tabs = await page.$$('main [role=tab]');
      if (!tabs[i]) break;
      await tabs[i].scrollIntoViewIfNeeded().catch(() => {});
      await tabs[i].click({ timeout: 5000 }).catch(() => {});
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(1500);
      const act = await activeTab();
      const label = clean(act.join('-')) || `tab${i}`;
      if (done.has(label)) continue;
      done.add(label);
      const lg = await mark();
      await page.screenshot({ path: path.join(OUT, `${s}--${label}.png`) });
      fs.writeFileSync(path.join(OUT, `${s}--${label}.legend.txt`), `active: ${act.join(' | ')}\n` + lg.join('\n'));
      console.log('ok', s, label);
    }
  } catch (e) { console.log('FAIL', s, e.message.split('\n')[0]); }
}
await browser.close();
