import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Client for the SEO platform backend (FastAPI). The login is a session cookie, so every
 * request sends credentials.
 */
// VITE_API_URL wins. Without it: the local backend in dev, and the same origin in a production build
// (the backend serves the built frontend, so /api/v1 is on the same host).
import { withFilter, useFilterVersion } from './reportFilter';
import { loaderBegin, loaderEnd } from '../pageLoader';
export const SEO_API = (import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8000/api/v1' : '/api/v1')).replace(/\/$/, '');

export class SeoApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const messageOf = (body, status) => {
  const d = body?.detail;
  if (typeof d === 'string') return d;
  if (Array.isArray(d)) return d.map(x => `${(x.loc || []).slice(1).join('.')}: ${x.msg}`).join('; ');
  if (d && typeof d === 'object') return (Array.isArray(d.messages) && d.messages.length ? d.messages.join('; ') : d.error || d.message) || `Request failed (${status})`;
  return body?.error || `Request failed (${status})`;
};

// The dev backend restarts when a source file changes and is unreachable for a few seconds. Reads are simply retried; a write is
// never re-sent (it might have arrived), but after a failure it first waits until the backend answers, so it is not lost to a restart.
let lastNetworkFailure = 0;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function waitUntilReachable(tries = 10) {
  for (let i = 0; i < tries; i += 1) {
    try { await fetch(`${SEO_API}/status`, { credentials: 'include', cache: 'no-store' }); return true; } catch (e) { await sleep(700); } // any answer, even 401, means it is up
  }
  return false;
}

// `repeat: true` marks a write that gives the same result when sent twice (a PATCH, an upsert, a match-or-create); it is then retried
// like a read when the backend restarts mid-request.
// Identical GETs that are in flight at the same time share one request (React StrictMode and several components asking for the same data),
// and the last answers are kept for a short while so going back to a page shows its data at once while it refreshes in the background.
const inflight = new Map();
const answers = new Map();
const FRESH_MS = 30000;
/** Forget every cached answer: called on sign-out / account switch so the next user never sees the previous one's projects or data. */
export const clearApiCache = () => { answers.clear(); inflight.clear(); };
if (typeof window !== 'undefined') window.addEventListener('report-filter', clearApiCache); // a new period, country or location means every kept answer is out of date
export const cached = (path) => { const a = answers.get(path); return a && Date.now() - a.at < FRESH_MS ? a.data : undefined; };

export function api(path, opts = {}) {
  const { method = 'GET', raw = false } = opts;
  if (method !== 'GET' && method !== 'HEAD') { // a change may alter anything that was read before, and a read still under way may have missed it: neither is handed out again
    const forget = () => { answers.clear(); inflight.clear(); };
    forget();
    return request(path, opts).finally(forget);
  }
  if (method !== 'GET' || raw) return request(path, opts);
  if (inflight.has(path)) return inflight.get(path);
  const p = request(path, opts).then(data => { if (inflight.get(path) === p) answers.set(path, { data, at: Date.now() }); return data; }).finally(() => { if (inflight.get(path) === p) inflight.delete(path); });
  inflight.set(path, p);
  return p;
}

// Two-step verification: a project's data answers 403 {code:'project_code_required'} until an authenticator code was accepted for it.
// projectCode.js registers a handler that asks for the code; the request is then sent once more.
let codeHandler = null;
export const setProjectCodeHandler = (fn) => { codeHandler = fn; };

// A request that gets no answer must end with a message, not a loader that spins forever (a busy or hung backend never replies).
// Reads wait 60 s, changes 150 s (audits, scans and live checks are slow on purpose); `timeout` (ms) overrides it for one call.
const READ_TIMEOUT_MS = 60000;
const WRITE_TIMEOUT_MS = 150000;
// Pages fed by our backlink crawler: it can take over a minute on a first request, and one page asks it twice, so these reads wait up to 200 s (a loader shows meanwhile).
const CRAWLER_READ_TIMEOUT_MS = 200000;
const CRAWLER_PATH = /\/backlink-intel\/(crawler\/|lookup)/;
const SLOW_MESSAGE = 'The server is taking too long to answer. It may be busy: wait a moment and try again.';

async function request(path, opts = {}) {
  const track = (opts.method || 'GET') === 'GET' && !opts.quiet; // quiet: a page asking again and again in the background never brings the page loader back
  if (track) loaderBegin();
  try { return await requestInner(path, opts); } finally { if (track) loaderEnd(); }
}

// `keepalive: true` lets a small write finish although the page goes to the background at once, such as when a tap opens another app.
async function requestInner(path, { method = 'GET', body, raw = false, repeat = false, codeTried = false, timeout, keepalive = false } = {}) {
  const safeToRepeat = repeat || method === 'GET' || method === 'HEAD';
  if (!safeToRepeat && Date.now() - lastNetworkFailure < 30000) await waitUntilReachable();
  let r;
  for (let attempt = 0; ; attempt += 1) {
    const ctl = new AbortController();
    const limit = timeout || (method === 'GET' || method === 'HEAD' ? (CRAWLER_PATH.test(path) ? CRAWLER_READ_TIMEOUT_MS : READ_TIMEOUT_MS) : WRITE_TIMEOUT_MS);
    const timer = setTimeout(() => ctl.abort(), limit);
    try {
      r = await fetch(`${SEO_API}${withFilter(path)}`, { // the report filter (period, country, location) rides on every project request
        method,
        credentials: 'include',
        cache: 'no-store', // never reuse a cached API answer: a copy cached for another origin carries that origin's CORS header and is refused
        headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
        keepalive,
        signal: ctl.signal
      });
      clearTimeout(timer);
      break;
    } catch (e) {
      clearTimeout(timer);
      if (ctl.signal.aborted) throw new SeoApiError(SLOW_MESSAGE, 504); // a hang is not a restart: never retried
      lastNetworkFailure = Date.now();
      if (safeToRepeat && attempt < 4) { // a restart takes a few seconds: wait until the backend answers, then send again
        if (!(await waitUntilReachable(12))) await sleep(600 * (attempt + 1));
        continue;
      }
      throw new SeoApiError(`The SEO backend is not reachable at ${SEO_API}. Is it running?`, 0);
    }
  }
  if (!r.ok) {
    const b = await r.json().catch(() => ({}));
    // Session ended: the app shell listens for this and shows the login page.
    if (r.status === 401 && !path.startsWith('/auth/')) window.dispatchEvent(new Event('seo:unauthorized'));
    // The project this page is working on no longer exists (deleted, or recreated under a new number): tell the project store, which switches to one that does.
    if (r.status === 404 && b?.detail === 'Business not found') {
      const m = /^\/businesses\/(\d+)(\/|$|\?)/.exec(path);
      if (m) window.dispatchEvent(new CustomEvent('seo:project-missing', { detail: Number(m[1]) }));
    }
    if (r.status === 403 && b?.detail?.code === 'project_code_required' && codeHandler && !codeTried && await codeHandler(b.detail.business_id)) {
      return requestInner(path, { method, body, raw, repeat, codeTried: true });
    }
    throw new SeoApiError(messageOf(b, r.status), r.status);
  }
  if (raw) return r;
  if (r.status === 204) return null;
  return r.json();
}

/** Load `path` (null = don't load). Returns { data, error, loading, reload, setData }.
 *  Pass { quiet: true } to skip the page loader (secondary requests that should not block the page). */
export function useApi(path, { quiet: alwaysQuiet } = {}) {
  const filterVersion = useFilterVersion();
  const [state, setState] = useState(() => { const hit = path ? cached(path) : undefined; return { data: hit ?? null, error: null, loading: Boolean(path) && hit === undefined }; });
  const seq = useRef(0);
  const load = useCallback(async (quiet = false) => {
    if (!path) return;
    const mine = ++seq.current;
    if (!quiet) setState(s => ({ ...s, loading: true, error: null }));
    try {
      if (quiet) answers.delete(path);
      const data = await api(path, alwaysQuiet ? { quiet: true } : undefined);
      if (mine === seq.current) setState({ data, error: null, loading: false });
    } catch (e) {
      if (mine === seq.current) setState(s => ({ ...s, error: e, loading: false }));
    }
  }, [path, alwaysQuiet]);
  useEffect(() => {
    const hit = path ? cached(path) : undefined;
    if (hit !== undefined) { setState(s => (s.data === hit ? s : { data: hit, error: null, loading: false })); load(true); } else load();
  }, [load, path, filterVersion]);
  const setData = useCallback((fn) => setState(s => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), []);
  return { ...state, reload: load, setData };
}

/**
 * Load a list in slabs. `path` is an endpoint that takes `limit` and `offset` and returns an array. Starts with `size` rows;
 * `loadMore()` appends the next slab. `reload()` refreshes what is already shown (as many rows as are loaded, up to 200), so a list does not collapse.
 * Returns { data, error, loading, reload, setData, loadMore, hasMore, loadingMore }.
 */
export function usePaged(path, size = 25) {
  const [state, setState] = useState({ data: null, error: null, loading: Boolean(path), hasMore: false, loadingMore: false });
  const seq = useRef(0);
  const shown = useRef(0);
  const url = useCallback((limit, offset) => `${path}${path.includes('?') ? '&' : '?'}limit=${limit}&offset=${offset}`, [path]);
  const load = useCallback(async (quiet = false) => {
    if (!path) return;
    const mine = ++seq.current;
    if (!quiet) setState(s => ({ ...s, loading: true, error: null }));
    const want = quiet ? Math.min(200, Math.max(size, shown.current)) : size;
    try {
      const rows = await api(url(want, 0));
      if (mine !== seq.current) return;
      shown.current = rows.length;
      setState(s => ({ ...s, data: rows, error: null, loading: false, hasMore: rows.length >= want }));
    } catch (e) {
      if (mine === seq.current) setState(s => ({ ...s, error: e, loading: false }));
    }
  }, [path, size, url]);
  useEffect(() => { shown.current = 0; load(); }, [load]);
  const loadMore = useCallback(async () => {
    const mine = seq.current;
    setState(s => ({ ...s, loadingMore: true }));
    try {
      const rows = await api(url(size, shown.current));
      if (mine !== seq.current) return;
      shown.current += rows.length;
      setState(s => ({ ...s, data: [...(s.data || []), ...rows], hasMore: rows.length >= size, loadingMore: false }));
    } catch (e) {
      setState(s => ({ ...s, error: e, loadingMore: false }));
    }
  }, [size, url]);
  const setData = useCallback((fn) => setState(s => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })), []);
  return { ...state, reload: load, setData, loadMore };
}

/** Re-run `fn` every `ms` while `active`; stops on unmount. When `fn` returns a promise (a request), the next run waits until it has answered, so a slow server is never
 *  sent a second request before the first one is done. While the browser tab is hidden it pauses (and runs once as soon as the tab is shown again), unless `{ background: true }`. */
export function usePoll(fn, active, ms = 2500, options = {}) {
  const saved = useRef(fn);
  saved.current = fn;
  const background = Boolean(options.background);  // true: keep asking while the tab is hidden (the default is to pause: nobody is looking)
  useEffect(() => {
    if (!active) return undefined;
    let busy = false;
    const tick = () => {
      if (busy) return;
      if (!background && typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const r = saved.current();
      if (r && typeof r.then === 'function') {
        busy = true;
        const done = () => { busy = false; };
        r.then(done, done);
      }
    };
    const t = setInterval(tick, ms);
    const shown = () => { if (document.visibilityState === 'visible') tick(); };  // back on the tab: catch up at once, not at the next tick
    if (!background) document.addEventListener('visibilitychange', shown);
    return () => { clearInterval(t); if (!background) document.removeEventListener('visibilitychange', shown); };
  }, [active, ms, background]);
}

/** Backend business (snake_case) -> the shape the screens use. */
export const toUi = (b) => (b ? {
  ...b,
  primaryCategory: b.primary_category || '',
  secondaryCategories: b.secondary_categories || [],
  services: b.services || [],
  attributes: b.attributes || [],
  area: b.area || b.city || '',
  city: b.city || '',
  address: b.address || '',
  phone: b.phone || '',
  website: b.website || '',
  description: b.description || '',
  rating: b.rating ?? null,
  reviewCount: b.review_count ?? 0,
  duplicate: Boolean(b.duplicate_listing),
  seeds: [b.primary_category, ...(b.services || []).map(s => s.name)].filter(Boolean).map(s => s.toLowerCase()).slice(0, 4)
} : null);

export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
export const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
