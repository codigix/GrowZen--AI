// Full-page loader: shown on first load and on every page change, until the page's data requests have finished.
const MODULES = [
  ['SEO', 'Analyzing keyword rankings', '<path d="M22 7l-8.5 8.5-5-5L2 17"/><path d="M16 7h6v6"/>'],
  ['GMB', 'Syncing Business Profile', '<path d="M20 10c0 5-5.5 10.2-7.4 11.8a1 1 0 0 1-1.2 0C9.5 20.2 4 15 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>'],
  ['Blogs', 'Loading your content', '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8M16 13H8M16 17H8"/>'],
  ['AI', 'Warming up AI tools', '<path d="M9.9 15.5a2 2 0 0 0-1.4-1.4l-6.1-1.6a.5.5 0 0 1 0-1l6.1-1.6a2 2 0 0 0 1.4-1.4l1.6-6.1a.5.5 0 0 1 1 0l1.6 6.1a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1l-6.1 1.6a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0z"/><path d="M20 3v4M22 5h-4M4 17v2M5 18H3"/>'],
  ['SXO', 'Measuring search experience', '<path d="M14 4.1L12 6M5.1 8l-2.9-.8M6 12l-1.9 2M7.2 2.2L8 5.1"/><path d="M9 9.7a.5.5 0 0 1 .7-.7l11 4.5a.5.5 0 0 1-.1.9l-4.3 1a1 1 0 0 0-.7.8l-1.1 4.3a.5.5 0 0 1-.9.1z"/>'],
  ['AEO', 'Checking answer-engine visibility', '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6M10 22h4"/>'],
  ['GEO', 'Scanning generative-engine results', '<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20"/>'],
  ['Traffic & Market', 'Fetching traffic data', '<path d="M3 3v16a2 2 0 0 0 2 2h16"/><path d="M18 17V9M13 17V5M8 17v-3"/>'],
  ['Reports', 'Compiling your reports', '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 18v-2M12 18v-6M16 18v-4"/>']
];
const LOGO = '/bevisibe-mark.png';
// No artificial waiting: the loader goes as soon as the page's data has arrived. GRACE_MS is only the moment a page needs to start its own requests after a route change.
const STEP_MS = 900, LOGO_MS = 800, MIN_MS = 0, GRACE_MS = 120, SETTLE_MS = 60, MAX_MS = 15000;

const CSS = `
main.bl-host{position:relative}
#page-loader{position:absolute;inset:0;z-index:20;display:block;background:rgba(255,255,255,.18);-webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);font-family:Barlow,system-ui,-apple-system,sans-serif;color:#0f1f3d;transition:opacity .15s ease,visibility .15s ease}
#page-loader .bl-box{position:sticky;top:calc(50vh - 70px);display:flex;flex-direction:column;align-items:center;height:110px}
#page-loader.bl-fixed{position:fixed;z-index:99999}
#page-loader.bl-hidden{opacity:0;visibility:hidden;pointer-events:none}
.bl-card{position:relative;width:56px;height:56px;transform-origin:50% 100%}
.bl-card.bl-jump{animation:bl-jump .62s cubic-bezier(.3,.7,.4,1)}
@keyframes bl-jump{0%{transform:none}12%{transform:scale(1.06,.92)}45%{transform:translateY(-10px) scale(.96,1.05)}75%{transform:scale(1.05,.95)}100%{transform:none}}
.bl-item{position:absolute;inset:0;display:grid;place-items:center}
.bl-item svg{width:100%;height:100%;fill:none;stroke:url(#blIconGrad);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.bl-item img{width:100%;height:auto;object-fit:contain}
.bl-in{animation:bl-in .48s cubic-bezier(.34,1.56,.64,1) .16s both}
.bl-out{animation:bl-out .22s cubic-bezier(.5,0,.75,0) both}
@keyframes bl-in{from{transform:translateY(45%) scale(.5);opacity:0}to{transform:none;opacity:1}}
@keyframes bl-out{from{transform:none;opacity:1}to{transform:translateY(-45%) scale(.5);opacity:0}}
.bl-label{position:relative;height:22px;margin-top:14px;overflow:hidden;min-width:260px;text-align:center}
.bl-label span{position:absolute;left:0;right:0;font-size:16px;font-weight:700;letter-spacing:-.01em;white-space:nowrap}
.bl-label .bl-in{animation:bl-tin .38s cubic-bezier(.34,1.4,.64,1) .14s both}
.bl-label .bl-out{animation:bl-tout .18s ease-in both}
@keyframes bl-tin{from{transform:translateY(100%);opacity:0}to{transform:none;opacity:1}}
@keyframes bl-tout{to{transform:translateY(-100%);opacity:0}}
.bl-status{margin-top:4px;font-size:13px;color:#6b7a93;min-height:20px;transition:opacity .18s}
.bl-status.bl-fade{opacity:0}
#page-slow{position:absolute;inset:0;z-index:20;pointer-events:none}
#page-slow p{position:sticky;top:130px;margin:64px auto 0;width:max-content;max-width:calc(100% - 32px);border-radius:10px;background:#fffbeb;box-shadow:inset 0 0 0 1px #fde68a;color:#78350f;padding:10px 16px;font:600 14px Barlow,system-ui,-apple-system,sans-serif}
@media (prefers-reduced-motion:reduce){.bl-card.bl-jump,.bl-in,.bl-out{animation:none!important}}`;

let loader, card, label, statusEl, root;
let idx = -1, started = 0, visible = false, pending = 0, timers = [], loop = null, maxT = null, graceT = null, idleT = null;

const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const clearAll = () => { timers.forEach(clearTimeout); timers = []; clearInterval(loop); clearTimeout(maxT); };

function build() {
  if (loader) return;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  loader = document.createElement('div');
  loader.id = 'page-loader'; loader.className = 'bl-hidden';
  loader.setAttribute('role', 'status'); loader.setAttribute('aria-live', 'polite'); loader.setAttribute('aria-label', 'Loading');
  loader.innerHTML = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs><linearGradient id="blIconGrad" gradientUnits="userSpaceOnUse" x1="2" y1="2" x2="22" y2="22"><stop offset="0%" stop-color="#1e63e9"/><stop offset="100%" stop-color="#16c08c"/></linearGradient></defs></svg><div class="bl-box"><div class="bl-card" id="blCard"></div><div class="bl-label" id="blLabel"></div><div class="bl-status" id="blStatus"></div></div>';
  card = loader.querySelector('#blCard'); label = loader.querySelector('#blLabel'); statusEl = loader.querySelector('#blStatus'); root = document.documentElement;
}

// Only the page area is covered (menu and header stay usable); before the page area exists, the whole screen.
function host() {
  const m = document.querySelector('main');
  if (m) { m.classList.add('bl-host'); if (loader.parentNode !== m) m.appendChild(loader); loader.classList.remove('bl-fixed'); }
  else { loader.classList.add('bl-hidden'); setTimeout(() => { if (visible) { host(); loader.classList.remove('bl-hidden'); } }, 150); } // no page area yet (login): wait for it, never cover the header
}
function swap(box, html, tag) {
  const old = box.querySelector('.is-cur');
  const el = document.createElement(tag || 'div');
  el.className = (tag ? '' : 'bl-item ') + 'is-cur bl-in';
  el.innerHTML = html;
  box.appendChild(el);
  if (old) { old.classList.remove('is-cur', 'bl-in'); old.classList.add('bl-out'); later(() => old.remove(), 360); }
}
function showItem(html, name, msg) {
  card.classList.remove('bl-jump'); void card.offsetWidth; card.classList.add('bl-jump');
  swap(card, html); swap(label, name, 'span');
  statusEl.classList.add('bl-fade');
  later(() => { statusEl.textContent = msg; statusEl.classList.remove('bl-fade'); }, 200);
}
const logoHTML = `<img alt="" src="${LOGO}">`;
const next = () => { idx = (idx + 1) % MODULES.length; const [n, m, ic] = MODULES[idx]; showItem(`<svg viewBox="0 0 24 24">${ic}</svg>`, n, `${m}…`); };

function show() {
  build();
  if (visible) return;
  visible = true; clearAll(); idx = -1; started = Date.now();
  card.innerHTML = ''; label.innerHTML = '';
  host();
  loader.classList.remove('bl-hidden');
  showItem(logoHTML, 'Getting things ready', 'Just a moment…');
  later(() => { next(); loop = setInterval(next, STEP_MS); }, LOGO_MS);
  maxT = setTimeout(slow, MAX_MS);
}
function hide() {
  if (!visible) return;
  visible = false; clearTimeout(maxT);
  const wait = Math.max(0, MIN_MS - (Date.now() - started));
  later(() => {
    clearInterval(loop);
    if (visible) return;
    loader.classList.add('bl-hidden');
  }, wait);
}

// The data is still on its way after MAX_MS: the cover goes, so what has arrived can be used, and a line says that the rest is awaited. Without it the page would look empty.
function slow() {
  hide();
  const m = document.querySelector('main');
  if (!pending || !m || document.getElementById('page-slow')) return;
  const el = document.createElement('div');
  el.id = 'page-slow'; el.setAttribute('role', 'status');
  el.innerHTML = '<p>Still waiting for the server. The data appears here as soon as it answers.</p>';
  m.appendChild(el);
}
const unslow = () => document.getElementById('page-slow')?.remove();

// A page change (or the first load) arms the loader: it shows at once and stays until the page's data requests are all done.
export function armLoader() {
  if (typeof document === 'undefined') return;
  build(); unslow(); show();
  clearTimeout(graceT);
  graceT = setTimeout(() => { if (pending === 0) hide(); }, GRACE_MS); // a page that asks for nothing does not wait
}
export function loaderBegin() { pending += 1; clearTimeout(idleT); }
export function loaderEnd() {
  pending = Math.max(0, pending - 1);
  if (pending === 0) unslow();
  if (pending === 0 && visible) { clearTimeout(idleT); idleT = setTimeout(() => { if (pending === 0) hide(); }, SETTLE_MS); }
}
