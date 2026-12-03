import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronDown, ChevronUp, ChevronsUpDown, Download, ExternalLink, ListFilter, Search, Settings2 } from 'lucide-react';
import { Head } from './TableBits';
import Select from '../components/Select';

/**
 * The one way a table works in this app: search, filters, a sortable heading on every column that has a value to sort by,
 * page size and page numbers, a Columns menu and a CSV export. Use <DataTable> for a table described by columns, or the
 * pieces (usePager / Pager, useSorted / SortTh) to keep a table's own markup and still get real paging and sorting.
 */

const SIZES = [10, 25, 50, 100];

// ---------------------------------------------------------------------------------------------------------------------------------- how a value is drawn
const URL_RE = /^(https?:\/\/|www\.)\S+$|^[a-z0-9][a-z0-9-]*(\.[a-z0-9-]+)+\.?[a-z]{2,}(\/\S*)?$/i;
export const looksLikeUrl = (v) => typeof v === 'string' && v.length > 3 && v.length < 400 && !/\s/.test(v) && URL_RE.test(v);

/** An address as a link: blue, opens in a new tab, shown without the scheme and wrapped on up to two lines. */
export function UrlLink({ href, children }) {
  const text = String(children ?? href).replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
  const to = /^https?:\/\//i.test(href) ? href : `https://${href}`;
  return <a href={to} target="_blank" rel="noreferrer" title={`Open ${text} in a new tab`} className="inline-flex items-start gap-1 max-w-[22rem] text-blue-700 hover:underline break-all [display:-webkit-box] [-webkit-line-clamp:2] [-webkit-box-orient:vertical] overflow-hidden">{text}<ExternalLink size={12} className="inline shrink-0 mt-0.5 text-slate-400" /></a>;
}

const INTENT = { informational: ['I', 'bg-sky-100 text-sky-700'], navigational: ['N', 'bg-violet-100 text-violet-700'], commercial: ['C', 'bg-amber-100 text-amber-700'], transactional: ['T', 'bg-emerald-100 text-emerald-700'], local: ['L', 'bg-rose-100 text-rose-700'] };
/** The intent of a keyword from its words (the same rules the server uses): local, transactional, commercial or informational. */
export const intentOf = (keyword) => {
  const x = ` ${String(keyword || '').toLowerCase()} `;
  if (x.includes(' near me ') || x.includes(' in ') || x.includes(' nearby ')) return 'local';
  if (/ (cost|price|pricing|book|booking|hire|buy|order|rent|rental|rentals|rates|quote|cheap|affordable) /.test(x)) return 'transactional';
  if (/ (best|top|vs) /.test(x) || x.includes(' review')) return 'commercial';
  if (/ (how|what|why|which|is) /.test(x)) return 'informational';
  return 'commercial';
};

/** Search intent as a small coloured letter (I informational, N navigational, C commercial, T transactional, L local); the word is the hover text. */
export function IntentChip({ value }) {
  const k = String(value || '').toLowerCase();
  const m = INTENT[k];
  if (!m) return null;
  return <span title={k.charAt(0).toUpperCase() + k.slice(1)} aria-label={k} className={`inline-flex items-center justify-center w-5 h-5 rounded text-11 font-bold ${m[1]}`}>{m[0]}</span>;
}

const INTENT_PILL = { informational: 'bg-sky-50 text-sky-700 ring-sky-200', navigational: 'bg-violet-50 text-violet-700 ring-violet-200', commercial: 'bg-amber-50 text-amber-800 ring-amber-200', transactional: 'bg-emerald-50 text-emerald-700 ring-emerald-200', local: 'bg-rose-50 text-rose-700 ring-rose-200' };
/** Search intent as a coloured pill with its word: informational blue, navigational violet, commercial amber, transactional green, local rose. */
export function IntentPill({ value }) {
  const k = String(value || '').toLowerCase();
  if (!INTENT_PILL[k]) return null;
  return <span className={`inline-flex items-center rounded-full px-2 py-px text-11 font-semibold capitalize ring-1 ring-inset ${INTENT_PILL[k]}`}>{k}</span>;
}

/** Keyword difficulty as the number with a dot: green up to 30, amber up to 60, red above. */
export function KdDot({ value }) {
  const n = Number(value);
  return <span title={`Difficulty ${n} of 100: ${n <= 30 ? 'easier' : n <= 60 ? 'a fair fight' : 'hard'}`} className="inline-flex items-center gap-2 tabular-nums">{n}<span className={`w-2.5 h-2.5 rounded-full ${n <= 30 ? 'bg-emerald-500' : n <= 60 ? 'bg-amber-400' : 'bg-rose-500'}`} /></span>;
}

/** What a column's values look like, from the rows: numbers (a range), a few different words (a list to tick), or neither (no filter). */
function shapeOf(rows, c) {
  if (!c.value || c.filter === false) return null;
  const seen = [];
  for (const r of rows) { const v = c.value(r); if (v != null && v !== '' && !(typeof v === 'number' && Number.isNaN(v))) seen.push(v); }
  if (seen.length < 2) return null;
  if (seen.every(v => typeof v === 'number')) { const lo = Math.min(...seen); const hi = Math.max(...seen); return lo === hi ? null : { kind: 'range', lo, hi }; }
  const counts = new Map();
  for (const v of seen) { const k = String(v); counts.set(k, (counts.get(k) || 0) + 1); }
  return counts.size >= 2 && counts.size <= 12 ? { kind: 'list', options: [...counts.entries()].sort((a, b) => b[1] - a[1]) } : null;
}

/** The small filter button in a column heading: a range (from / to) for numbers, ticks for a few words. */
function HeaderFilter({ c, shape, value, onChange }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const on = shape.kind === 'range' ? (value?.min !== '' && value?.min != null) || (value?.max !== '' && value?.max != null) : (value?.in || []).length > 0;
  const name = typeof c.header === 'string' ? c.header : c.label || c.id;
  return (
    <span ref={box} className="relative inline-block align-middle">
      <button type="button" aria-label={`Filter ${name}`} aria-expanded={open} title={`Filter by ${name}`} onClick={() => setOpen(o => !o)} className={`ml-0.5 p-0.5 rounded cursor-pointer ${on ? 'text-indigo-600 bg-indigo-50' : 'text-slate-300 hover:text-slate-600'}`}><ListFilter size={12} /></button>
      {open && (
        <div role="dialog" aria-label={`Filter ${name}`} className="absolute left-0 top-full mt-1 z-30 w-52 rounded-lg bg-white shadow-lg ring-1 ring-slate-200 p-2.5 normal-case font-normal text-13 text-slate-700 cursor-default">
          {shape.kind === 'range' ? (
            <div className="space-y-2">
              <div className="text-12 text-slate-500">{name}: {shape.lo.toLocaleString('en-US')} to {shape.hi.toLocaleString('en-US')}</div>
              <div className="flex items-center gap-1.5">
                <input type="number" inputMode="decimal" placeholder="From" aria-label={`${name} from`} value={value?.min ?? ''} onChange={e => onChange({ ...(value || {}), min: e.target.value })} className="h-8 w-full rounded-md border border-slate-200 px-2 text-13" />
                <input type="number" inputMode="decimal" placeholder="To" aria-label={`${name} to`} value={value?.max ?? ''} onChange={e => onChange({ ...(value || {}), max: e.target.value })} className="h-8 w-full rounded-md border border-slate-200 px-2 text-13" />
              </div>
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-0.5">
              {shape.options.map(([v, n]) => <label key={v} className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-slate-50 cursor-pointer"><input type="checkbox" checked={(value?.in || []).includes(v)} onChange={() => { const cur = new Set(value?.in || []); cur.has(v) ? cur.delete(v) : cur.add(v); onChange({ in: [...cur] }); }} /><span className="flex-1 truncate">{v}</span><span className="text-12 text-slate-400 tabular-nums">{n}</span></label>)}
            </div>
          )}
          <div className="mt-2 pt-2 border-t border-slate-100 flex justify-end"><button type="button" onClick={() => onChange(null)} disabled={!on} className="text-12.5 font-semibold text-indigo-700 hover:underline disabled:text-slate-300 disabled:no-underline cursor-pointer">Clear</button></div>
        </div>
      )}
    </span>
  );
}

/** Pages of a list. The page goes back to 1 when `resetKey` changes (a filter, a search) and never points past the end. */
export function usePager(rows, { size = 25, resetKey = '' } = {}) {
  const [page, setPage] = useState(1);
  const [per, setPer] = useState(size);
  useEffect(() => { setPage(1); }, [resetKey, per]);
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / per));
  const at = Math.min(page, pages);
  const from = total ? (at - 1) * per : 0;
  return { page: at, setPage, size: per, setSize: setPer, pages, total, from, to: Math.min(total, from + per), rows: useMemo(() => rows.slice(from, from + per), [rows, from, per]) };
}

function windowOf(page, pages) {
  const set = new Set([1, pages, page, page - 1, page + 1]);
  if (page <= 3) { set.add(2); set.add(3); }
  if (page >= pages - 2) { set.add(pages - 1); set.add(pages - 2); }
  const list = [...set].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
  const out = [];
  list.forEach((n, i) => { if (i && n - list[i - 1] > 1) out.push('…'); out.push(n); });
  return out;
}

/** "Showing 1 to 25 of 140", the page size and the page numbers. Draws nothing for a list that fits one small page. */
export function Pager({ p, sizes = SIZES, label = 'rows' }) {
  if (p.total <= Math.min(...sizes) && p.pages === 1) return null;
  const btn = 'h-8 min-w-[2rem] px-2 rounded-md text-13 font-semibold inline-flex items-center justify-center cursor-pointer ring-1 ring-inset ring-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed';
  return (
    <nav aria-label="Pages of the table" className="px-4 py-3 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-13 text-slate-600">
      <span role="status">Showing <b className="text-slate-900 tabular-nums">{p.total ? p.from + 1 : 0}</b> to <b className="text-slate-900 tabular-nums">{p.to}</b> of <b className="text-slate-900 tabular-nums">{p.total}</b> {label}</span>
      <label className="inline-flex items-center gap-1.5">Rows per page
        <Select value={p.size} onChange={e => p.setSize(Number(e.target.value))} aria-label="Rows per page" className="h-8 rounded-md border border-slate-200 bg-white text-13 cursor-pointer">{sizes.map(s => <option key={s} value={s}>{s}</option>)}</Select>
      </label>
      <div className="ml-auto flex items-center gap-1">
        <button type="button" className={btn} disabled={p.page <= 1} onClick={() => p.setPage(1)} aria-label="First page"><ChevronsLeft size={15} /></button>
        <button type="button" className={btn} disabled={p.page <= 1} onClick={() => p.setPage(p.page - 1)} aria-label="Previous page"><ChevronLeft size={15} /></button>
        {windowOf(p.page, p.pages).map((n, i) => (n === '…' ? <span key={`g${i}`} className="px-1 text-slate-400">…</span>
          : <button key={n} type="button" aria-current={n === p.page ? 'page' : undefined} onClick={() => p.setPage(n)} className={`${btn} ${n === p.page ? '!bg-slate-900 !text-white !ring-slate-900' : ''}`}>{n}</button>))}
        <button type="button" className={btn} disabled={p.page >= p.pages} onClick={() => p.setPage(p.page + 1)} aria-label="Next page"><ChevronRight size={15} /></button>
        <button type="button" className={btn} disabled={p.page >= p.pages} onClick={() => p.setPage(p.pages)} aria-label="Last page"><ChevronsRight size={15} /></button>
      </div>
    </nav>
  );
}

const cmp = (a, b) => {
  const na = a == null || a === '' || (typeof a === 'number' && Number.isNaN(a));
  const nb = b == null || b === '' || (typeof b === 'number' && Number.isNaN(b));
  if (na || nb) return na === nb ? 0 : na ? 1 : -1; // nothing to compare always sorts last
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
};

/** Sorting a list: `valueOf(row, key)` says what to compare for a column. Empty values stay at the bottom whichever way it sorts. */
// ------------------------------------------------------------------------------------------------------------------------ newest first
// A table whose author did not choose an order shows its most recent dates on top. The date column is found by its name and by its values (they must really be dates).
const DATE_KEYS = ['date', 'day', 'at', 'when', 'time', 'sent', 'posted', 'created', 'createdat', 'first', 'firstseen', 'found', 'published', 'checked', 'finished', 'started', 'scheduled', 'updated', 'updatedat', 'last', 'lastseen', 'seen', 'month', 'week'];
const plain = (k) => String(k ?? '').toLowerCase().replace(/[^a-z]/g, '');
/** A value that is a moment in time: a date, an ISO date or date-time text, or a timestamp in milliseconds or seconds. */
export function dateLike(v) {
  if (v instanceof Date) return !Number.isNaN(v.getTime());
  if (typeof v === 'number') return (v > 9.46e11 && v < 4.1e12) || (v > 9.46e8 && v < 4.1e9);
  return typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?([T ]|$)/.test(v) && !Number.isNaN(Date.parse(v));
}
/**
 * The sort that puts the newest date first, or null when the table has no date column. `keys` are the sort keys the table has (a DataTable's column ids); without them the usual names are tried.
 * A name that says "date" wins over a name that only holds dates, in the order of DATE_KEYS.
 */
export function newestFirst(rows, valueOf, keys) {
  const sample = (rows || []).slice(0, 30);
  if (sample.length < 2) return null;
  const holdsDates = (k) => {
    let n = 0;
    let d = 0;
    for (const r of sample) {
      let v;
      try { v = valueOf(r, k); } catch (e) { return false; }
      if (v == null || v === '' || (typeof v === 'number' && Number.isNaN(v))) continue;
      n += 1;
      if (dateLike(v)) d += 1;
    }
    return n >= 2 && d / n >= 0.6;
  };
  const pool = keys || DATE_KEYS;
  for (const want of DATE_KEYS) {
    const k = pool.find(x => plain(x) === want);
    if (k !== undefined && holdsDates(k)) return { key: k, dir: 'desc' };
  }
  if (keys) { const k = keys.find(holdsDates); if (k !== undefined) return { key: k, dir: 'desc' }; }
  return null;
}

/**
 * Sorting for a table that draws its own heads. `initial` = the sort to start with ({ key, dir }), `null` for no order at all, left out for "the newest dates first when the table has a date".
 * `keys` = the sort keys of the table (when they are not the usual names). Clicking a head always takes over.
 */
export function useSorted(rows, valueOf, initial, keys) {
  const [picked, setPicked] = useState(initial); // undefined until a head is clicked, when no starting sort was given
  const guess = useMemo(() => (initial === undefined ? newestFirst(rows, valueOf, keys) : null), [rows, valueOf, initial, keys]); // eslint-disable-line react-hooks/exhaustive-deps
  const auto = useMemo(() => guess, [guess?.key, guess?.dir]); // eslint-disable-line react-hooks/exhaustive-deps
  const sort = picked !== undefined ? picked : auto;
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return rows.map((r, i) => [r, i]).sort(([a, ai], [b, bi]) => {
      const x = valueOf(a, sort.key); const y = valueOf(b, sort.key);
      const empty = (v) => v == null || v === '' || (typeof v === 'number' && Number.isNaN(v));
      if (empty(x) || empty(y)) return (empty(x) ? 1 : 0) - (empty(y) ? 1 : 0) || ai - bi;
      return dir * cmp(x, y) || ai - bi;
    }).map(([r]) => r);
  }, [rows, sort, valueOf]);
  const onSort = (key, first = 'asc') => setPicked(prev => { const cur = prev !== undefined ? prev : auto; return { key, dir: cur?.key === key ? (cur.dir === 'asc' ? 'desc' : 'asc') : first }; });
  return { sorted, sort, onSort };
}

/** A heading that sorts when pressed, with the arrow of the current order. `tip` carries what/why/from for the hover text. */
export function SortTh({ id, sort, onSort, right = false, first, children, className = 'px-3 py-2', tip = {}, filterNode = null, ...rest }) {
  const on = sort?.key === id;
  return (
    <th scope="col" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`${className} font-semibold ${right ? 'text-left' : 'text-left'}`} {...rest}>
      <div className="flex items-center gap-0.5 whitespace-nowrap">
        <button type="button" onClick={() => onSort(id, first)} className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${on ? 'text-slate-900' : ''}`}>
          <Head right={right} {...tip}>{children}</Head>
          {on ? (sort.dir === 'asc' ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : <ChevronsUpDown size={11} className="text-slate-300" />}
        </button>
        {filterNode}
      </div>
    </th>
  );
}

/** Save any text as a file (a report, a brief, a JSON or llms.txt): `name` with its extension, `mime` such as text/markdown or application/json. */
export function downloadFile(name, content, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadCsv(name, head, body) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const url = URL.createObjectURL(new Blob([`﻿${[head, ...body].map(r => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/**
 * columns: [{ id, header, value?(row) for sorting, search and export, cell?(row) to draw it, right?, first?: 'asc'|'desc', tip?: {what, why, from}, className?, hide?: false to start hidden, csv?: false }]
 * filters: [{ id, label, options: [[value, label]], test(row, value) }]
 */
export default function DataTable({
  columns, rows, rowKey = (r, i) => r.id ?? i, initialSort, pageSize = 25, search = true, searchPlaceholder = 'Search this table', filters = [], exportName = '',
  empty = 'Nothing to show.', minWidth = 640, rowClass, toolbar = null, label = 'rows', columnsMenu = true, compactTools = false, bare = false, sizes = SIZES, serial = true, headClass = 'bg-slate-50 text-slate-500', onState, initialSearch = '', initialFilters = {}, collapseFilters = false, filtersExtra = null, columnsKey = '', dense = false
}) {
  const [q, setQ] = useState(initialSearch);
  const [fv, setFv] = useState(initialFilters);
  const [hf, setHf] = useState({}); // filters set from a column heading: {columnId: {min, max} | {in: [...]}}
  const [showF, setShowF] = useState(() => Object.values(initialFilters).some(Boolean)); // with collapseFilters the filters (and filtersExtra) sit behind one button
  const defaultHidden = () => new Set(columns.filter(c => c.hide === true).map(c => c.id));
  // the columns a person ticks are remembered on this device for tables that pass columnsKey, and come back after a reload
  const [hidden, setHidden] = useState(() => {
    if (columnsKey) { try { const v = JSON.parse(localStorage.getItem(`dt.columns.${columnsKey}`)); if (Array.isArray(v)) { const ids = new Set(columns.map(c => c.id)); return new Set(v.filter(x => ids.has(x))); } } catch { /* not remembered */ } }
    return defaultHidden();
  });
  useEffect(() => { if (columnsKey) { try { localStorage.setItem(`dt.columns.${columnsKey}`, JSON.stringify([...hidden])); } catch { /* private window */ } } }, [hidden, columnsKey]);
  const colsMenu = useRef(null);
  useEffect(() => { // the Columns menu closes when you click anywhere else
    const away = (e) => { const d = colsMenu.current; if (d && d.open && !d.contains(e.target)) d.open = false; };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const cols = columns.filter(c => !hidden.has(c.id));
  const byId = useMemo(() => Object.fromEntries(columns.map(c => [c.id, c])), [columns]);
  const valueOf = useMemo(() => (r, key) => { const c = byId[key]; return c?.value ? c.value(r) : undefined; }, [byId]);
  const text = (r) => columns.map(c => { const v = c.value ? c.value(r) : undefined; return v == null ? '' : String(v); }).join(' ').toLowerCase();
  const needle = q.trim().toLowerCase();
  const shapes = useMemo(() => Object.fromEntries(columns.map(c => [c.id, shapeOf(rows, c)])), [rows, columns]); // eslint-disable-line react-hooks/exhaustive-deps
  const passesHeader = (r) => Object.entries(hf).every(([id, f]) => {
    const c = byId[id];
    if (!f || !c?.value) return true;
    const v = c.value(r);
    if (f.in) return !f.in.length || f.in.includes(String(v));
    const lo = f.min === '' || f.min == null ? null : Number(f.min);
    const hi = f.max === '' || f.max == null ? null : Number(f.max);
    if (lo == null && hi == null) return true;
    if (typeof v !== 'number') return false; // a row with no figure is not within a range
    return (lo == null || v >= lo) && (hi == null || v <= hi);
  });
  const kept = useMemo(() => rows.filter(r => (!needle || text(r).includes(needle)) && filters.every(f => !fv[f.id] || f.test(r, fv[f.id])) && passesHeader(r)), [rows, needle, fv, hf]); // eslint-disable-line react-hooks/exhaustive-deps
  const sortKeys = useMemo(() => columns.filter(c => c.value).map(c => c.id), [columns]);
  const { sorted, sort, onSort } = useSorted(kept, valueOf, initialSort, sortKeys);
  const pager = usePager(sorted, { size: pageSize, resetKey: `${needle}|${JSON.stringify(fv)}|${JSON.stringify(hf)}|${sort?.key}|${sort?.dir}` });
  useEffect(() => { onState?.({ rows: sorted, pager }); }, [sorted, pager.page, pager.size]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = Object.values(fv).filter(Boolean).length + Object.values(hf).filter(Boolean).length + (needle ? 1 : 0);
  const exportable = columns.filter(c => c.csv !== false && c.value);
  const bar = search || filters.length > 0 || exportName || columnsMenu || toolbar;
  const filterEls = filters.map(f => (
    <label key={f.id} className="inline-flex items-center gap-1.5 text-12 font-semibold text-slate-500">{f.label}
      <Select value={fv[f.id] || ''} onChange={e => setFv(x => ({ ...x, [f.id]: e.target.value }))} aria-label={`Filter by ${f.label.toLowerCase()}`} className={`h-8 rounded-md border text-12.5 font-medium cursor-pointer max-w-[11rem] ${fv[f.id] ? 'border-indigo-400 bg-indigo-50 text-indigo-800' : 'border-slate-200 bg-white text-slate-700'}`}>
        <option value="">All</option>{f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </Select>
    </label>));
  const box = (
    <>
      {bar && (
        <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
          {search && <label className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder} className="h-8 w-56 pl-8 pr-2 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" /></label>}
          {collapseFilters && (filters.length > 0 || filtersExtra) && <button type="button" aria-expanded={showF} onClick={() => setShowF(v => !v)} className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-md border text-12.5 font-semibold cursor-pointer ${showF || Object.values(fv).some(Boolean) ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>Filters{Object.values(fv).filter(Boolean).length ? ` (${Object.values(fv).filter(Boolean).length})` : ''}<ChevronDown size={13} className={showF ? 'rotate-180' : ''} /></button>}
          {!collapseFilters && filterEls}
          {toolbar}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {active > 0 && <span className="text-12.5 text-slate-500" role="status">{sorted.length} of {rows.length} · <button type="button" onClick={() => { setQ(''); setFv({}); setHf({}); }} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Clear filters</button></span>}
            {columnsMenu && columns.length > 3 && (
              <details ref={colsMenu} className="relative">
                <summary className="h-8 px-3 inline-flex items-center rounded-md border border-slate-200 bg-white text-12.5 font-semibold text-slate-700 cursor-pointer list-none hover:bg-slate-50 gap-1.5"><Settings2 size={13} />{compactTools ? null : 'Manage columns'}<span className="ml-1 rounded-full bg-slate-100 px-1.5 text-11.5 tabular-nums text-slate-600">{columns.length - hidden.size}/{columns.length}</span></summary>
                <div className="absolute right-0 z-20 mt-1 w-60 max-h-80 overflow-y-auto rounded-lg bg-white shadow-lg ring-1 ring-slate-200 p-2">
                  <div className="flex items-center justify-between px-2 pb-1.5 mb-1 border-b border-slate-100 text-12.5"><button type="button" onClick={() => setHidden(new Set())} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Show all</button><button type="button" onClick={() => setHidden(defaultHidden())} className="font-semibold text-slate-600 hover:underline cursor-pointer">Reset</button></div>
                  {columns.map(c => <label key={c.id} className="flex items-center gap-2 px-2 py-1.5 text-13 text-slate-700 rounded hover:bg-slate-50 cursor-pointer"><input type="checkbox" checked={!hidden.has(c.id)} onChange={() => setHidden(h => { const x = new Set(h); x.has(c.id) ? x.delete(c.id) : x.add(c.id); return x; })} />{typeof c.header === 'string' ? c.header : c.label || c.id}</label>)}
                </div>
              </details>)}
            {exportName && exportable.length > 0 && <button type="button" onClick={() => downloadCsv(exportName, exportable.map(c => (typeof c.header === 'string' ? c.header : c.label || c.id)), sorted.map(r => exportable.map(c => c.value(r))))} className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white text-12.5 font-semibold text-slate-700 cursor-pointer hover:bg-slate-50" title="Download the rows shown (with the search and filters applied) as a CSV file"><Download size={13} />{compactTools ? null : 'Export'}</button>}
          </span>
        </div>)}
      {collapseFilters && showF && (filters.length > 0 || filtersExtra) && <div className="px-4 py-2.5 border-b border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-x-4 gap-y-2">{filterEls}{filtersExtra}</div>}
      <div className="overflow-auto max-h-[75vh]">
        <table className={`w-full text-13 ${dense ? '[&_td]:!px-2 [&_th]:!px-2' : ''}`} style={{ minWidth }}>
          <thead className={`${headClass} text-12 sticky top-0 z-10 shadow-[0_1px_0_0_rgb(226_232_240)]`}>
            <tr>{serial && <th scope="col" className="pl-4 pr-1 py-2 w-10 text-left font-semibold" title="Row number">#</th>}{cols.map(c => (c.value
              ? <SortTh key={c.id} id={c.id} sort={sort} onSort={onSort} right={c.right} first={c.first} tip={c.tip} className={c.thClass || 'px-3 py-2'} filterNode={null}>{c.header}</SortTh>
              : <th key={c.id} scope="col" className={`${c.thClass || 'px-3 py-2'} font-semibold ${c.right ? 'text-right' : 'text-left'}`}><Head right={c.right} {...(c.tip || {})}>{c.header}</Head></th>))}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pager.rows.map((r, i) => (
              <tr key={rowKey(r, pager.from + i)} className={rowClass ? rowClass(r) : 'hover:bg-slate-50'}>
                {serial && <td className="pl-4 pr-1 py-3 text-12 text-slate-400 tabular-nums">{pager.from + i + 1}</td>}
                {cols.map(c => {
                  const v = c.value ? c.value(r) : undefined;
                  let content;
                  if (c.id === 'intent' && INTENT[String(v || '').toLowerCase()]) content = <IntentChip value={v} />;
                  else if ((c.id === 'kd' || c.id === 'seokd') && typeof v === 'number') content = <KdDot value={v} />;
                  else if (c.cell) content = c.cell(r);
                  else if (looksLikeUrl(v)) content = <UrlLink href={v}>{v}</UrlLink>;
                  else content = c.value ? (v ?? '—') : '';
                  return <td key={c.id} className={c.className || `px-3 py-3 ${c.right ? ' tabular-nums' : ''}`}>{content}</td>;
                })}
              </tr>))}
            {!pager.rows.length && <tr><td colSpan={Math.max(1, cols.length + (serial ? 1 : 0))} className="px-5 py-10 text-center text-13 text-slate-500">{active ? <>Nothing matches. <button type="button" onClick={() => { setQ(''); setFv({}); setHf({}); }} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Clear filters</button></> : empty}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pager} sizes={sizes} label={label} />
    </>
  );
  return bare ? box : <div className="rounded-xl bg-white ring-1 ring-slate-200 overflow-hidden">{box}</div>;
}
