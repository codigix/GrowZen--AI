import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ExternalLink, Search, Download, FileText, Link2, Layers, Globe, FileStack, CheckCircle2, Ban, ArrowUp, ArrowDown, ChevronUp, ChevronDown, ChevronRight, ChevronsUpDown, Flame, Gauge, MoreVertical, Plus, Minus, Calendar, X, Info, List, Rows3, Image as ImageIcon } from 'lucide-react';
import { RefreshCw as RefreshIcon, Loader2 as SpinIcon } from 'lucide-react';
import { Card, ErrorNote, Button, Tabs } from './SeoUi';
import Select from '../components/Select';
import Tip from './Tip';
import { api, useApi, usePoll } from './seoApi';
import { Pager, downloadCsv } from './DataTable';
import { useBacklinkOverview } from './projectData';

const PERIODS = [['0', 'All time'], ['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 3 months'], ['180', 'Last 6 months'], ['365', 'Last 12 months'], ['730', 'Last 2 years']];
const AUTH = [['', 'Authority Score'], ['80-100', '80 to 100'], ['60-79', '60 to 79'], ['40-59', '40 to 59'], ['20-39', '20 to 39'], ['0-19', '0 to 19']];
const FOLLOW = { dofollow: ['Follow', 'bg-emerald-50 text-emerald-700 ring-emerald-200'], nofollow: ['Nofollow', 'bg-amber-50 text-amber-700 ring-amber-200'], sponsored: ['Sponsored', 'bg-violet-50 text-violet-700 ring-violet-200'], ugc: ['UGC', 'bg-sky-50 text-sky-700 ring-sky-200'] };
// each tab: how the list is shown (grouped by referring domain, or one row per link) and what it keeps
// Page-level links come first: a site that links from many of its pages is already one row under By Referring Domain
const TABS = {
  page: { label: 'By Page', mode: 'flat', status: 'all', scope: 'page' },
  domain: { label: 'By Referring Domain', mode: 'group', status: 'all' },
  all: { label: 'All Backlinks', mode: 'flat', status: 'all' },
  new: { label: 'New', mode: 'flat', status: 'live', preset: 'new' },
  lost: { label: 'Lost', mode: 'flat', status: 'lost' },
  expired: { label: 'Expired', mode: 'flat', status: 'expired' },
  broken: { label: 'Broken', mode: 'flat', status: 'broken' }
};
const ASC = ['source', 'anchor', 'target', 'type', 'follow', 'status', 'domain'];
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const date = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const path = (u) => { try { const x = new URL(u); return `${x.pathname}${x.search}` || '/'; } catch (e) { return u || '—'; } };
const short = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '');
const barColor = (v) => (v >= 60 ? 'bg-emerald-500' : v >= 30 ? 'bg-amber-400' : 'bg-rose-400');
const sel = 'h-9 text-13 min-w-[130px]';
const ANCHOR_TYPE_LABEL = { branded: 'Brand', compound: 'Brand + words', naked: 'Web address', money: 'Keyword', organic: 'Natural', empty: 'No text', other: 'Other' };
// the newest links come first: sorted by the date each link was first found, newest on top
const defaultSort = () => 'first';

function useDebounced(v, ms = 300) { const [x, setX] = useState(v); useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]); return x; }

function Change({ v }) {
  if (v == null) return null;
  const up = v >= 0;
  return <span className={`inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-12 font-semibold tabular-nums ${up ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>{up ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{up ? '+' : ''}{v}%</span>;
}

/** One of the six figures on top. A figure still being read shows a grey bar instead of a number; one the data cannot give shows a dash. */
function Stat({ label, hint, value, change, sub, onClick, to }) {
  const body = (
    <>
      <div className="inline-flex items-center gap-1 text-12.5 font-medium text-slate-600">{label}<Tip text={hint}><span className="cursor-help text-slate-400">ⓘ</span></Tip></div>
      <div className="flex flex-wrap items-baseline gap-x-2">
        {value === undefined ? <span className="inline-block h-6 w-12 animate-pulse rounded bg-slate-100" /> : <span className="text-20 font-bold tabular-nums leading-tight text-slate-900">{value}</span>}
        {sub && <span className="text-12.5 tabular-nums text-slate-500">{sub}</span>}
        <Change v={change} />
      </div>
    </>
  );
  const cls = 'block min-w-0 w-full px-4 py-2.5 text-left hover:bg-indigo-50/50 transition-colors cursor-pointer';
  if (to) return <Link to={to} className={cls}>{body}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className={cls}>{body}</button>;
  return <div className="min-w-0 px-4 py-2.5">{body}</div>;
}

function StatusBadge({ x, live }) {
  const isLive = x ? x.is_live : live;
  const [tone, label] = x?.expired && !isLive ? ['bg-amber-50 text-amber-800', 'Expired'] : isLive ? (x?.status === 'BROKEN_TARGET' ? ['bg-amber-50 text-amber-700', 'Broken page'] : ['bg-emerald-50 text-emerald-700', 'Active'])
    : x?.status === 'LOST_PENDING' ? ['bg-amber-50 text-amber-700', 'Maybe lost'] : x && x.status !== 'LOST_CONFIRMED' ? ['bg-slate-100 text-slate-600', x.status_label] : ['bg-rose-50 text-rose-700', 'Lost'];
  const dot = tone.includes('emerald') ? 'bg-emerald-500' : tone.includes('rose') ? 'bg-rose-500' : tone.includes('amber') ? 'bg-amber-500' : 'bg-slate-400';
  return <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-12 font-semibold ${tone}`}><span className={`h-1.5 w-1.5 rounded-full ${dot}`} />{label}</span>;
}

const ScopeBadge = ({ scope }) => (scope === 'domain'
  ? <Tip text="This site links to you from many of its pages (usually a header, footer or sidebar)"><span className="inline-block whitespace-nowrap text-12 font-semibold text-indigo-700">Domain-wide</span></Tip>
  : <Tip text="This site links to you from a few of its pages"><span className="inline-block whitespace-nowrap text-12 font-semibold text-sky-600">Page-level</span></Tip>);

const Authority = ({ v }) => (v == null ? <span className="text-slate-300">—</span>
  : <span className="inline-flex items-center gap-2"><b className="w-6 tabular-nums text-slate-900">{v}</b><span className="h-1.5 w-20 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full rounded-full ${barColor(v)}`} style={{ width: `${v}%` }} /></span></span>);

const Tag = ({ children, tone = 'slate', title }) => {
  const tones = { slate: 'bg-slate-100 text-slate-600', red: 'bg-red-50 text-red-700 ring-1 ring-inset ring-red-200 font-medium', amber: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-200', sky: 'bg-sky-50 text-sky-700' };
  return <span title={title} className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-12 ${tones[tone]}`}>{children}</span>;
};
/** A figure read from the linking page: a grey bar while it is being read, a dash when the page cannot be read. */
const FactNum = ({ f, k }) => (f === undefined || f === 'loading' ? <span className="inline-block h-4 w-6 animate-pulse rounded bg-slate-100" aria-label="Reading the page" /> : f[k] == null ? <span className="text-slate-300" title="The page could not be read">—</span> : <span className="tabular-nums text-slate-800">{fmt(f[k])}</span>);

function RowMenu({ url, target, domain, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const off = (e) => { if (!ref.current?.contains(e.target)) onClose(); }; const key = (e) => { if (e.key === 'Escape') onClose(); }; document.addEventListener('mousedown', off); document.addEventListener('keydown', key); return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key); }; }, [onClose]);
  const item = 'flex w-full items-center gap-2 p-2 text-left text-13 text-slate-700 hover:bg-slate-50 cursor-pointer';
  return (
    <div ref={ref} role="menu" className="absolute right-0 top-8 z-20 w-60 rounded-lg bg-white shadow-lg ring-1 ring-slate-200 py-1">
      <a role="menuitem" href={url} target="_blank" rel="noreferrer" className={item}><ExternalLink size={14} />Open the linking page</a>
      {target && <a role="menuitem" href={target} target="_blank" rel="noreferrer" className={item}><ExternalLink size={14} />Open your page it points to</a>}
      <button type="button" role="menuitem" className={item} onClick={() => { navigator.clipboard?.writeText(url); onClose(); }}><Link2 size={14} />Copy the linking address</button>
      <Link role="menuitem" to={`/backlinks/domains?q=${encodeURIComponent(domain)}`} className={item}><Globe size={14} />More about {domain}</Link>
    </div>
  );
}

function SortHead({ id, sort, onSort, firstDesc, children, tip, className = '' }) {
  const flip = sort.startsWith('-');
  const on = sort.replace(/^-/, '') === id;
  const asc = ASC.includes(id) ? !flip : flip;
  return (
    <th scope="col" aria-sort={on ? (asc ? 'ascending' : 'descending') : 'none'} className={`p-2 text-left font-semibold whitespace-nowrap ${className}`}>
      <button type="button" onClick={() => onSort(id, firstDesc)} className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${on ? 'text-slate-900' : ''}`} title={tip}>{children}{on ? (asc ? <ChevronUp size={13} /> : <ChevronDown size={13} />) : <ChevronsUpDown size={12} className="text-slate-300" />}</button>
    </th>
  );
}

/** What is inside one referring domain: its linking pages, and the anchor texts it uses. */
function GroupDetail({ g, onViewAll }) {
  const [inner, setInner] = useState('urls');
  const anchors = useMemo(() => { const m = new Map(); g.links.forEach(l => { const k = l.anchor || '(no text)'; m.set(k, (m.get(k) || 0) + 1); }); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [g]);
  const tabBtn = (k, label) => <button type="button" onClick={() => setInner(k)} className={`rounded-md px-3 py-1.5 text-13 font-semibold cursor-pointer ${inner === k ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{label}</button>;
  const shown = g.links.slice(0, 5);
  return (
    <div className="px-6 pb-4 pt-1 bg-white">
      <div className="flex gap-2 py-3">{tabBtn('urls', `Linking URLs (${g.links.length})`)}{tabBtn('anchors', `Anchor Texts (${anchors.length})`)}</div>
      {inner === 'urls' ? (
        <div className="overflow-x-auto">
          <table className="w-full  text-13">
            <thead className="text-12 text-slate-600"><tr className="bg-slate-50">{['#', 'Source URL (Linking Page)', 'Target URL', 'Anchor Text', 'Link Type', 'Attribute', 'Status', 'First Seen', 'Last Seen'].map(h => <th key={h} className="p-2 text-left font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map((x, i) => {
                const [fl, ftone] = FOLLOW[x.follow] || FOLLOW.dofollow;
                return (
                  <tr key={x.id}>
                    <td className="p-2 text-slate-500">{i + 1}</td>
                    <td className="p-2 max-w-[260px]"><a href={x.source_url} target="_blank" rel="noreferrer" className="block truncate text-indigo-700 hover:underline" title={x.source_url}>{x.source_url}<ExternalLink size={11} className="ml-1 inline text-slate-400" /></a></td>
                    <td className="p-2 max-w-[220px]"><a href={x.target_url} target="_blank" rel="noreferrer" className="block truncate text-slate-700 hover:underline" title={x.target_url}>{x.target_url}<ExternalLink size={11} className="ml-1 inline text-slate-400" /></a></td>
                    <td className="p-2 max-w-[160px]"><span className="block truncate" title={x.anchor || ''}>{x.anchor || <span className="text-slate-400">no text</span>}</span></td>
                    <td className="p-2"><span className={`whitespace-nowrap rounded-md px-2 py-0.5 text-12 font-semibold ${x.link_type === 'Image' ? 'bg-sky-50 text-sky-700' : 'bg-violet-50 text-violet-700'}`}>{x.link_type}</span></td>
                    <td className="p-2"><span className={`whitespace-nowrap rounded-md px-2.5 py-0.5 text-12 font-semibold ring-1 ring-inset ${ftone}`}>{fl}</span></td>
                    <td className="p-2"><span className="inline-flex items-center gap-1.5 text-slate-700"><span className={`h-1.5 w-1.5 rounded-full ${x.is_live ? 'bg-emerald-500' : 'bg-rose-500'}`} />{x.is_live ? 'Active' : x.status_label}</span></td>
                    <td className="p-2 whitespace-nowrap text-slate-600">{date(x.first_seen)}</td>
                    <td className="p-2 whitespace-nowrap text-slate-600">{date(x.last_seen)}</td>
                  </tr>);
              })}
            </tbody>
          </table>
          {g.links.length > shown.length && <button type="button" onClick={onViewAll} className="mt-3 inline-flex items-center gap-1 text-13 font-semibold text-indigo-700 hover:underline cursor-pointer">View all {g.links.length} linking URLs →</button>}
        </div>
      ) : (
        <table className="w-full max-w-xl text-13"><thead className="text-12 text-slate-600"><tr className="bg-slate-50"><th className="p-2 text-left font-semibold">Anchor Text</th><th className="p-2 text-right font-semibold">Backlinks</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{anchors.map(([a, n]) => <tr key={a}><td className="p-2">{a}</td><td className="p-2 text-right tabular-nums">{n}</td></tr>)}</tbody></table>
      )}
    </div>
  );
}

const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

/** Brings in what our crawler has found since the last read: a Sync now button, and an automatic update every hour. */
function SyncBar({ b, onDone }) {
  const base = `/businesses/${b.id}/backlink-intel/bot`;
  const s = useApi(base);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const d = s.data;
  const running = Boolean(d?.running) || busy;
  const was = useRef(false);
  usePoll(() => s.reload(true), running, 4000);
  usePoll(() => s.reload(true), Boolean(d?.config?.enabled) && !running, 60000); // while the page is open, notice an hourly run that finished
  useEffect(() => {
    if (was.current && !d?.running && !busy) { onDone(); const n = d?.last_stats?.new_backlinks; if (n != null) setNote(n ? `${n} new backlink${n === 1 ? '' : 's'} found.` : 'Up to date: no new backlinks.'); }
    was.current = Boolean(d?.running);
  }, [d?.running, d?.last_run_at]); // eslint-disable-line react-hooks/exhaustive-deps
  const start = async () => {
    setBusy(true); setNote(null);
    try { await api(`${base}/run`, { method: 'POST' }); await s.reload(true); }
    catch (e) { setNote(e.message || 'Could not start the sync.'); }
    finally { setBusy(false); }
  };
  const auto = async () => {
    try { await api(base, { method: 'PUT', body: { enabled: !d.config.enabled, interval_minutes: 60 } }); await s.reload(true); setNote(d.config.enabled ? 'Automatic update is off.' : 'Automatic update is on: the crawler is read every hour.'); }
    catch (e) { setNote(e.message || 'Could not change the setting.'); }
  };
  if (!d) return null;
  const on = d.config.enabled;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white px-4 py-2.5 ring-1 ring-slate-200">
      <div className="min-w-0 text-13 text-slate-600">
        {d.source !== 'crawler' ? <span className="text-amber-700">The backlink crawler is not connected, so there is nothing to sync.</span>
          : running ? <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-700"><SpinIcon size={14} className="animate-spin" />Reading the latest links from the crawler…</span>
          : <>Last synced <b className="text-slate-900">{ago(d.last_run_at)}</b>{d.last_stats?.links_read != null && !d.last_stats?.skipped ? <> · {fmt(d.last_stats.links_read)} links read</> : null}</>}
        {note && !running && <span className="ml-2 font-semibold text-emerald-700">{note}</span>}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-13 text-slate-700" title="Reads the crawler again every hour and saves new, lost and changed links">
          <button type="button" role="switch" aria-checked={on} onClick={auto} className={`relative h-5 w-9 rounded-full transition-colors ${on ? 'bg-indigo-600' : 'bg-slate-300'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} /></button>
          Auto-update every hour
        </label>
        <Button size="sm" variant="secondary" icon={RefreshIcon} busy={running} disabled={running || d.source !== 'crawler'} onClick={start}>Sync now</Button>
      </div>
    </div>
  );
}

export default function BacklinksList({ b }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const first = TABS[params.get('tab')] ? params.get('tab') : params.get('status') === 'lost' ? 'lost' : params.get('status') === 'broken' ? 'broken' : params.get('preset') === 'new' ? 'new' : 'page';
  const [tab, setTab] = useState(first);
  const [mode, setMode] = useState(null); // null = the tab's own way of showing the list
  const [f, setF] = useState({ kind: '', follow: params.get('follow') || '', auth: '', category: '', useful: params.get('useful') || '', since: '0', anchorType: params.get('anchor_type') || '' });
  const [exact, setExact] = useState(params.get('anchor') || ''); // one exact anchor text, from the Anchors tab
  const [q, setQ] = useState(params.get('q') || '');
  const [more, setMore] = useState(Boolean(params.get('useful')));
  const T = TABS[tab];
  const view = mode || T.mode;
  const [sort, setSort] = useState(() => defaultSort(TABS[first].mode));
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [picked, setPicked] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());
  const [menu, setMenu] = useState(null);
  const [scopeF, setScopeF] = useState('');
  const dq = useDebounced(q);
  const [tile, setTile] = useState(''); // the strip on top: best | new | lost_vital (empty = all)
  const scope = scopeF || T.scope || '';

  const [lo, hi] = f.auth ? f.auth.split('-') : ['', ''];
  const qs = new URLSearchParams(Object.entries({ status: tile ? 'all' : T.status, preset: tile || T.preset || '', scope, follow: f.follow, kind: f.kind, category: f.category, useful: f.useful, anchor: exact, anchor_type: f.anchorType, q: dq, sort, min_authority: lo, max_authority: hi, since_days: f.since === '0' ? '' : f.since, group: view === 'group' ? 1 : '', limit: size, offset: (page - 1) * size }).filter(([, v]) => v !== '' && v != null)).toString();
  const r = useApi(`/businesses/${b.id}/backlink-hub/links?${qs}`);
  const ov = useBacklinkOverview(b); // the figures on top: read apart, so the list does not wait for them
  const d = r.data;
  const filterKey = `${tile}|${tab}|${view}|${scopeF}|${JSON.stringify(f)}|${exact}|${dq}|${size}`;
  useEffect(() => { setPage(1); setPicked(new Set()); setOpen(new Set()); }, [filterKey]);

  const set = (k) => (e) => setF(prev => ({ ...prev, [k]: e.target.value }));
  const t = ov.data?.totals, fol = ov.data?.follow;
  const tiles = d?.tiles || {};
  const live = tiles.domain_wide != null ? tiles.domain_wide + tiles.page_level : null;
  const pct = (n, of) => (of ? `(${(100 * n / of).toFixed(1)}%)` : null);
  const nofollow = fol ? (fol.nofollow || 0) + (fol.sponsored || 0) + (fol.ugc || 0) : null;
  const counts = { all: tiles.all, domain: t?.referring_domains, page: tiles.page_level, wide: tiles.domain_wide, new: tiles.new, lost: tiles.lost, expired: tiles.expired, broken: tiles.broken };

  const rows = d?.links || [];
  // what each linking page says about itself (language, mobile setup, link counts, where our link sits): read from the pages five at a time, so the list is there at once and the cells fill in
  const [facts, setFacts] = useState({});
  const asked = useRef(new Set());
  useEffect(() => {
    if (view !== 'flat') return;
    const todo = rows.filter(x => !asked.current.has(x.id));
    if (!todo.length) return;
    todo.forEach(x => asked.current.add(x.id));
    setFacts(prev => ({ ...prev, ...Object.fromEntries(todo.map(x => [x.id, 'loading'])) }));
    (async () => {
      for (let i = 0; i < todo.length; i += 5) {
        const chunk = todo.slice(i, i + 5);
        let got = {};
        try { got = (await api(`/businesses/${b.id}/backlink-hub/link-facts`, { method: 'POST', body: { items: chunk.map(x => ({ id: x.id, source_url: x.source_url, target_url: x.target_url })) } })).facts || {}; } catch (e) { got = {}; }
        setFacts(prev => ({ ...prev, ...Object.fromEntries(chunk.map(x => [x.id, got[x.id] || { read: false }])) }));
      }
    })();
  }, [rows, view, b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = view === 'group' ? (d?.sites_total ?? 0) : (d?.total ?? 0);
  const pages = Math.max(1, Math.ceil(total / size));
  const at = Math.min(page, pages);
  const pager = { page: at, setPage, size, setSize: (n) => { setSize(n); setPage(1); }, pages, total, from: total ? (at - 1) * size : 0, to: Math.min(total, at * size) };
  const activeFilters = [f.kind, f.follow, f.auth, f.category, f.useful, f.anchorType, exact, scopeF, f.since !== '0' ? f.since : '', dq].filter(Boolean).length;

  const groups = useMemo(() => {
    const m = new Map();
    rows.forEach(x => { if (!m.has(x.source_domain)) m.set(x.source_domain, []); m.get(x.source_domain).push(x); });
    return [...m.entries()].map(([domain, links]) => {
      const anchors = new Map(); links.forEach(l => anchors.set(l.anchor || '(no text)', (anchors.get(l.anchor || '(no text)') || 0) + 1));
      return {
        domain, links, scope: links[0].scope, category: links[0].category?.label, authority: links.map(l => l.authority).filter(v => v != null).sort((a, c) => c - a)[0] ?? null,
        anchor: [...anchors.entries()].sort((a, c) => c[1] - a[1])[0]?.[0], first: links.map(l => l.first_seen).filter(Boolean).sort()[0], last: links.map(l => l.last_seen).filter(Boolean).sort().slice(-1)[0], live: links.some(l => l.is_live)
      };
    });
  }, [rows]);

  const sortBy = (k, firstDesc) => setSort(prev => (prev.replace(/^-/, '') === k ? (prev.startsWith('-') ? k : `-${k}`) : (firstDesc || !ASC.includes(k) ? `-${k}` : k)));
  const pickTab = (k) => { setTile(''); setTab(k); setMode(null); setScopeF(''); setSort(defaultSort(TABS[k].mode)); };
  const pickMode = (m) => { setMode(m); setSort(defaultSort(m)); };

  // every row that matches the filters, in pages of 200 (the server's largest page)
  const everyRow = async () => {
    const out = [];
    const flat = qs.replace(/group=1&?/, '').replace(/limit=\d+/, 'limit=200');
    for (let off = 0; off < 5000; off += 200) {
      const p = await api(`/businesses/${b.id}/backlink-hub/links?${flat.replace(/offset=\d+/, `offset=${off}`)}`);
      out.push(...(p.links || []));
      if (!p.links?.length || out.length >= p.total) break;
    }
    return out;
  };
  const head = ['Source URL', 'Source title', 'Target URL', 'Anchor text', 'Link type', 'Attribute', 'Link scope', 'Authority Score', 'First seen', 'Last seen', 'Status'];
  const csvRows = (list) => list.map(x => [x.source_url, x.source_title || '', x.target_url, x.anchor || '', x.link_type, (FOLLOW[x.follow] || FOLLOW.dofollow)[0], x.scope === 'domain' ? 'Domain-wide' : 'Page-level', x.authority ?? '', date(x.first_seen), date(x.last_seen), x.is_live ? 'Active' : x.status_label]);
  const [busyCsv, setBusyCsv] = useState(false);
  const [busyScores, setBusyScores] = useState(false);
  const sc = d?.scores || {};
  const getScores = async () => { setBusyScores(true); try { await api(`/businesses/${b.id}/backlink-hub/metrics/refresh`, { method: 'POST' }); r.reload(true); } finally { setBusyScores(false); } };
  const exportCsv = async () => { setBusyCsv(true); try { downloadCsv(`backlinks-${d?.domain || 'site'}`, head, csvRows(await everyRow())); } finally { setBusyCsv(false); } };
  const pickedLinks = view === 'group' ? groups.filter(g => picked.has(g.domain)).flatMap(g => g.links) : rows.filter(x => picked.has(x.id));
  const [checking, setChecking] = useState(() => new Set()); // linking pages being read right now
  const [checkNote, setCheckNote] = useState(null);
  /** Read each linking page live with the Backlink Checker: it finds the link (or not), and the status here is updated from what it saw. */
  const checkLinks = async (links) => {
    const urls = [...new Set(links.map(x => x.source_url).filter(Boolean))];
    if (!urls.length) return;
    setChecking(prev => new Set([...prev, ...urls])); setCheckNote({ tone: 'info', text: `Checking ${urls.length} page${urls.length === 1 ? '' : 's'}…` });
    const got = { working: 0, link_missing: 0, page_error: 0, unconfirmed: 0 };
    const un = [];
    try {
      for (let i = 0; i < urls.length; i += 60) {
        const res = await api(`/businesses/${b.id}/backlink-check`, { method: 'POST', body: { sources: urls.slice(i, i + 60) }, timeout: 180000 });
        (res.rows || []).forEach(x => { got[x.state] = (got[x.state] || 0) + 1; if (x.state === 'unconfirmed') un.push({ id: x.id, why: x.error || x.data?.error }); });
      }
      const parts = [`${got.working} link${got.working === 1 ? '' : 's'} still there`, `${got.link_missing} missing`, `${got.page_error} page${got.page_error === 1 ? '' : 's'} not loading`, got.unconfirmed ? `${got.unconfirmed} could not be confirmed` : null].filter(Boolean);
      setCheckNote({ tone: got.unconfirmed ? 'warn' : 'ok', un, text: `Checked ${urls.length} page${urls.length === 1 ? '' : 's'}: ${parts.join(', ')}. The status below is updated; a link is marked lost after two checks agree.${got.unconfirmed ? ` ${un[0]?.why || 'The site blocks automated checks or builds its page with JavaScript, so the link cannot be seen from here.'}` : ''}` });
      r.reload(true);
    } catch (e) { setCheckNote({ tone: 'bad', text: `Could not check: ${e.message}` }); }
    finally { setChecking(prev => { const n = new Set(prev); urls.forEach(u => n.delete(u)); return n; }); }
  };
  /** For pages the checker could not read (a site that blocks it, or a JavaScript page): the person opens the page, sees the link, and says so. It is saved like any check. */
  const markUn = async (state) => {
    const ids = (checkNote?.un || []).map(x => x.id).filter(Boolean);
    if (!ids.length) return;
    try { await api(`/businesses/${b.id}/backlink-check/manual`, { method: 'PUT', body: { ids, state } }); setCheckNote({ tone: 'ok', text: `${ids.length} link${ids.length === 1 ? '' : 's'} marked ${state === 'working' ? 'as working' : 'as gone'}. The status below is updated.` }); r.reload(true); }
    catch (e) { setCheckNote({ tone: 'bad', text: `Could not save: ${e.message}` }); }
  };
  const goCheck = (links) => {
    const urls = [...new Set(links.map(x => x.source_url).filter(Boolean))];
    if (!urls.length) return;
    try { sessionStorage.setItem('bc.queue', JSON.stringify(urls)); } catch { /* too large: the checker opens empty */ }
    navigate('/backlink-checker?from=links');
  };
  const exportPicked = () => downloadCsv(`backlinks-selected-${d?.domain || 'site'}`, head, csvRows(pickedLinks));

  const keys = view === 'group' ? groups.map(g => g.domain) : rows.map(x => x.id);
  const allOnPage = keys.length > 0 && keys.every(k => picked.has(k));
  const togglePage = () => setPicked(prev => { const n = new Set(prev); keys.forEach(k => (allOnPage ? n.delete(k) : n.add(k))); return n; });
  const toggleOne = (k) => setPicked(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const toggleOpen = (k) => setOpen(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const clear = () => { setTile(''); setF({ kind: '', follow: '', auth: '', category: '', useful: '', since: '0', anchorType: '' }); setExact(''); setQ(''); setScopeF(''); };
  const viewAll = (domain) => { setQ(domain); pickMode('flat'); };

  if (r.error && !d) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  const cols = 9;
  const checkbox = 'h-4 w-4 rounded border-slate-300 cursor-pointer';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-18 font-bold text-slate-900 inline-flex items-center gap-2">Backlinks: {d?.domain ? <a href={`https://${d.domain}`} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1.5">{d.domain}<ExternalLink size={16} /></a> : <span className="inline-block h-6 w-40 rounded bg-slate-100 animate-pulse" />}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {sc.configured && sc.missing > 0 && <Button size="sm" variant="primary" busy={busyScores} onClick={getScores}>Get Authority Score for {sc.missing} site{sc.missing === 1 ? '' : 's'}</Button>}
          <label className="relative"><Calendar size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 z-10" /><Select value={f.since} onChange={set('since')} className="h-9 text-13 min-w-[170px] pl-6" aria-label="First seen in">{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></label>
          <Button size="sm" icon={FileText} onClick={() => window.print()}>Export to PDF</Button>
          <Button size="sm" icon={Download} busy={busyCsv} onClick={exportCsv} disabled={!d?.total}>Export to CSV</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 rounded-xl bg-white ring-1 ring-slate-200 divide-x divide-slate-100 overflow-hidden" role="group" aria-label="Quick views">
        {[['', 'All', tiles.all, 'Every backlink our crawler has found', null], ['best', 'Best', tiles.best, 'Backlinks with follow attribute', <Flame key="f" size={15} className="text-orange-500" />],
        ['new', 'Top New', tiles.new, 'Recently acquired backlinks', null], ['lost_vital', 'Lost and Vital', tiles.lost_vital, 'Restore these backlinks first', null]].map(([k, label, n, sub, icon]) => (
          <button key={k || 'all'} type="button" title={sub} onClick={() => setTile(k)} aria-pressed={tile === k} className={`text-left px-4 py-2 cursor-pointer transition-colors ${tile === k ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
            <div className="flex items-center gap-2"><span className="inline-flex items-center gap-1 text-14 font-semibold text-slate-900">{icon}{label}</span>{n == null ? <span className="inline-block h-4 w-10 rounded bg-slate-100 animate-pulse" /> : <span className={`text-14 tabular-nums ${tile === k ? 'text-indigo-700 font-semibold' : 'text-slate-500'}`}>{fmt(n)}</span>}</div>
          </button>))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-7 divide-x divide-y xl:divide-y-0 divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
        <Stat icon={Link2} tint="indigo" label="Total Backlinks" hint="Live links our crawler has found to your website." value={live != null ? fmt(live) : t ? fmt(t.backlinks) : ov.error ? '—' : undefined} sub={live != null ? 'the crawler\'s total' : null} change={t?.links_change} onClick={() => pickTab('all')} />
        <Stat icon={Gauge} tint="amber" label="Domain Rating" hint="How strong your website is, 0 to 100 (its Domain Authority, from Moz)." value={ov.data ? (ov.data.authority?.da ?? '—') : ov.error ? '—' : undefined} sub={ov.data?.authority?.score != null ? `Authority Score ${ov.data.authority.score}` : null} to="/backlinks/reports" />
        <Stat icon={Layers} tint="violet" label="Referring Domains" hint="Different websites that link to you." value={t ? fmt(t.referring_domains) : ov.error ? '—' : undefined} change={t?.domains_change} onClick={() => pickTab('domain')} />
        <Stat icon={Globe} tint="blue" label="Domain-wide Links" hint="Links the crawler found in a footer, sidebar or header: they repeat on every page of that site." value={live != null ? fmt(tiles.domain_wide) : undefined} sub={live != null ? pct(tiles.domain_wide, live) : null} onClick={() => pickTab('domain')} />
        <Stat icon={FileStack} tint="sky" label="Page-level Links" hint="Links inside the content of a page (a post, an article, a listing): one link on one page." value={live != null ? fmt(tiles.page_level) : undefined} sub={live != null ? pct(tiles.page_level, live) : null} onClick={() => pickTab('page')} />
        <Stat icon={CheckCircle2} tint="emerald" label="Follow Links" hint="Links that can pass ranking value." value={fol ? fmt(fol.follow) : ov.error ? '—' : undefined} sub={fol?.total ? pct(fol.follow, fol.total) : null} to="/backlinks/attributes" />
        <Stat icon={Ban} tint="rose" label="Nofollow Links" hint="Links marked nofollow, sponsored or UGC: they bring visitors but pass little ranking value." value={fol ? fmt(nofollow) : ov.error ? '—' : undefined} sub={fol?.total ? pct(nofollow, fol.total) : null} to="/backlinks/attributes" />
      </div>

      {d?.referral_domains > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-3 py-1.5 text-12.5 text-slate-700">
          <Info size={15} className="shrink-0 text-slate-500" />
          <span><b className="text-slate-900">{fmt(d.referral_domains)}</b> directory, bookmarking and submission platform{d.referral_domains === 1 ? ' is' : 's are'} not listed here: they are places your site is listed, so they count as <b>referring domains only</b>. <Link to="/backlinks/domains?ref=1" className="font-semibold text-indigo-700 hover:underline">See them in Referring Domains</Link></span>
        </div>)}


      <SyncBar b={b} onDone={() => { r.reload(true); ov.reload?.(true); }} />

      <Tabs label="Backlinks" className="!mb-0" wrap value={tab} onChange={pickTab} tabs={Object.entries(TABS).map(([k, { label }]) => ({ id: k, label, count: counts[k] != null ? fmt(counts[k]) : undefined }))} />

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[240px] max-w-md"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search referring domain, URL or anchor text…" aria-label="Search backlinks" className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-13 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" /></label>
        <Select value={scopeF || T.scope || ''} onChange={e => setScopeF(e.target.value)} disabled={Boolean(T.scope)} className={sel} aria-label="Link scope"><option value="">Link Scope: All</option><option value="domain">Domain-wide</option><option value="page">Page-level</option></Select>
        <Select value={f.kind} onChange={set('kind')} className={sel} aria-label="Link type"><option value="">Link Type</option><option value="Text">Text</option><option value="Image">Image</option></Select>
        <Select value={f.follow} onChange={set('follow')} className={sel} aria-label="Link attribute"><option value="">Link Attribute</option>{Object.entries(FOLLOW).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Select value={f.auth} onChange={set('auth')} className={sel} aria-label="Authority Score">{AUTH.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <button type="button" onClick={() => setMore(v => !v)} aria-expanded={more} className="inline-flex h-9 items-center gap-1 px-2 text-13 font-semibold text-indigo-700 hover:underline cursor-pointer">{more ? <Minus size={14} /> : <Plus size={14} />}More Filters</button>
        <span className="ml-auto inline-flex rounded-lg ring-1 ring-inset ring-slate-300 overflow-hidden" role="group" aria-label="How to show the list">
          <button type="button" onClick={() => pickMode('group')} aria-pressed={view === 'group'} title="Group by referring domain" className={`grid h-9 w-10 place-items-center cursor-pointer ${view === 'group' ? 'bg-indigo-100 text-indigo-700' : 'bg-white text-slate-500 hover:bg-slate-50'}`}><Rows3 size={16} /></button>
          <button type="button" onClick={() => pickMode('flat')} aria-pressed={view === 'flat'} title="One row for every backlink" className={`grid h-9 w-10 place-items-center cursor-pointer border-l border-slate-300 ${view === 'flat' ? 'bg-indigo-100 text-indigo-700' : 'bg-white text-slate-500 hover:bg-slate-50'}`}><List size={16} /></button>
        </span>
      </div>
      {more && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 ring-1 ring-slate-200 p-2.5">
          <Select value={f.category} onChange={set('category')} className={sel} aria-label="Category"><option value="">Any category</option>{Object.keys(d?.facets?.category || {}).map(k => <option key={k} value={k}>{k}</option>)}</Select>
          <Select value={f.anchorType} onChange={set('anchorType')} className={sel} aria-label="Anchor type"><option value="">Any anchor type</option>{Object.entries(ANCHOR_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <Select value={f.useful} onChange={set('useful')} className={sel} aria-label="Useful"><option value="">Useful or not</option><option value="useful">Useful</option><option value="neutral">Neutral</option><option value="risky">Risky</option><option value="unscored">Not judged</option></Select>
          <span className="text-12 text-slate-500">Our own judgement of the linking site, from its relevance to your business and its spam risk.</span>
        </div>)}
      {(exact || f.anchorType) && (
        <div className="flex flex-wrap items-center gap-2 text-13">
          {exact && <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 font-semibold text-indigo-800">Anchor: “{exact}”<button type="button" aria-label="Remove the anchor filter" onClick={() => setExact('')} className="cursor-pointer text-indigo-600"><X size={13} /></button></span>}
          {f.anchorType && <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 font-semibold text-indigo-800">Anchor type: {ANCHOR_TYPE_LABEL[f.anchorType] || f.anchorType}<button type="button" aria-label="Remove the anchor type filter" onClick={() => setF(p => ({ ...p, anchorType: '' }))} className="cursor-pointer text-indigo-600"><X size={13} /></button></span>}
          <Link to="/backlinks/anchors" className="text-indigo-700 hover:underline font-semibold">Back to Anchors</Link>
        </div>)}
      {activeFilters > 0 && <div className="text-12.5 text-slate-500 flex items-center gap-2">Showing {fmt(d?.total)} of {fmt(tiles.all)} backlinks<button type="button" onClick={clear} className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline cursor-pointer"><X size={12} />Clear filters</button></div>}

      <Card pad={false}>
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-slate-100">
          <h3 className="text-16 font-semibold text-slate-900">{view === 'group' ? `Referring Domains (${d ? fmt(total) : '…'})` : `Backlinks (${d ? fmt(total) : '…'})`}</h3>
          {picked.size > 0
            ? <span className="inline-flex items-center gap-3 text-13 text-slate-600"><b className="text-slate-900">{picked.size}</b> selected<button type="button" title="Open the Backlink Checker with the selected links: it reads each page and updates their status" onClick={() => goCheck(pickedLinks)} className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 py-1 font-semibold text-white hover:bg-indigo-700 disabled:opacity-60 cursor-pointer"><RefreshIcon size={13} />Check status</button><button type="button" onClick={exportPicked} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Export selected</button><button type="button" onClick={() => setPicked(new Set())} className="text-slate-500 hover:underline cursor-pointer">Clear</button></span>
            : <label className="inline-flex items-center gap-2 text-13 text-slate-500">Show:<Select value={size} onChange={e => pager.setSize(Number(e.target.value))} className="h-8 text-13 min-w-[110px]" aria-label="Rows per page">{[10, 25, 50, 100].map(n => <option key={n} value={n}>{n} per page</option>)}</Select></label>}
        </div>
        {checkNote && <div className={`flex items-start gap-2 border-b px-5 py-2.5 text-13 ${checkNote.tone === 'ok' ? 'border-emerald-100 bg-emerald-50 text-emerald-800' : checkNote.tone === 'warn' ? 'border-amber-100 bg-amber-50 text-amber-900' : checkNote.tone === 'bad' ? 'border-rose-100 bg-rose-50 text-rose-800' : 'border-indigo-100 bg-indigo-50 text-indigo-800'}`}>{checkNote.tone === 'info' && <SpinIcon size={15} className="mt-0.5 shrink-0 animate-spin" />}<span className="flex-1">{checkNote.text}{checkNote.un?.length > 0 && <span className="mt-1.5 flex flex-wrap items-center gap-2"><span className="font-semibold">I opened {checkNote.un.length === 1 ? 'it' : 'them'} myself:</span><button type="button" onClick={() => markUn('working')} className="cursor-pointer rounded-md bg-emerald-600 px-2.5 py-1 text-12.5 font-semibold text-white hover:bg-emerald-700">The link is there</button><button type="button" onClick={() => markUn('link_missing')} className="cursor-pointer rounded-md bg-white px-2.5 py-1 text-12.5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">The link is gone</button></span>}</span>{checkNote.tone !== 'info' && <button type="button" aria-label="Dismiss" onClick={() => setCheckNote(null)} className="cursor-pointer"><X size={14} /></button>}</div>}
        <div className={`overflow-x-auto transition-opacity ${r.loading && d ? 'opacity-60' : ''}`}>
          <table className={`w-full text-13 ${view === 'group' ? 'min-w-[1050px]' : 'min-w-[1200px]'}`}>
            <thead className="bg-slate-50 text-12 text-slate-600">
              {view === 'group' ? (
                <tr>
                  <th className="w-10 pl-5 py-3"><input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select every domain on this page" className={checkbox} /></th>
                  <SortHead id="domain" sort={sort} onSort={sortBy} className="pl-8">Referring Domain ({fmt(total)})</SortHead>
                  <th className="p-2 text-left font-semibold">Link Scope</th>
                  <th className="p-2 text-left font-semibold">Backlinks</th>
                  <th className="p-2 text-left font-semibold">Anchor Text (Top)</th>
                  <SortHead id="authority" sort={sort} onSort={sortBy} firstDesc tip="Our Authority Score of the linking site, 0 to 100 (its Domain Authority and spam score together)">Authority Score</SortHead>
                  <SortHead id="first" sort={sort} onSort={sortBy} firstDesc>First Seen</SortHead>
                  <SortHead id="last" sort={sort} onSort={sortBy} firstDesc>Last Seen</SortHead>
                  <th className="p-2 text-left font-semibold">Status</th>
                  <th className="p-2 text-right font-semibold pr-5">Actions</th>
                </tr>
              ) : (
                <tr>
                  <th className="w-10 pl-5 py-3"><input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select every backlink on this page" className={checkbox} /></th>
                  <SortHead id="authority" sort={sort} onSort={sortBy} firstDesc tip="Our Authority Score of the linking site, 0 to 100 (its Domain Authority and spam score together). We do not have a score for the single page.">AS</SortHead>
                  <SortHead id="source" sort={sort} onSort={sortBy}>Source page Title and URL</SortHead>
                  <th className="p-2 text-left font-semibold whitespace-nowrap" title="Links on the linking page that lead to other websites (read from the page)">Ext. Links</th>
                  <th className="p-2 text-left font-semibold whitespace-nowrap" title="Links on the linking page that lead to its own pages (read from the page)">Int. Links</th>
                  <SortHead id="anchor" sort={sort} onSort={sortBy}>Anchor and Target URL</SortHead>
                  <SortHead id="first" sort={sort} onSort={sortBy} firstDesc>First Seen</SortHead>
                  <SortHead id="last" sort={sort} onSort={sortBy} firstDesc>Last Seen</SortHead>
                  <th className="p-2 text-left font-semibold">Status</th>
                  <th className="p-2 text-right font-semibold pr-5">Actions</th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {!d && Array.from({ length: 8 }).map((_, i) => <tr key={i}><td colSpan={cols + 1} className="px-5 py-3"><div className="h-9 rounded bg-slate-100 animate-pulse" /></td></tr>)}
              {d?.state === 'no_target' && <tr><td colSpan={cols + 1} className="px-5 py-10 text-center text-slate-500">Add the project's website first.</td></tr>}
              {d?.state === 'ok' && !rows.length && <tr><td colSpan={cols + 1} className="px-5 py-10 text-center text-slate-500">{tiles.all ? 'No backlink matches these filters.' : 'No backlinks yet. Connect the crawler and press “Find backlinks now”.'}</td></tr>}

              {view === 'group' && groups.map(g => {
                const isOpen = open.has(g.domain);
                return (
                  <React.Fragment key={g.domain}>
                    <tr className={`align-middle hover:bg-slate-50 ${isOpen ? 'bg-indigo-50/40' : ''}`}>
                      <td className="pl-5 py-3"><input type="checkbox" checked={picked.has(g.domain)} onChange={() => toggleOne(g.domain)} aria-label={`Select ${g.domain}`} className={checkbox} /></td>
                      <td className="p-2 max-w-[280px]">
                        <span className="flex items-start gap-2 min-w-0">
                          <button type="button" onClick={() => toggleOpen(g.domain)} aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} the links from ${g.domain}`} className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded text-slate-500 hover:bg-slate-200 cursor-pointer">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>
                          <span className="min-w-0"><a href={`https://${g.domain}`} target="_blank" rel="noreferrer" title={g.domain} className="flex items-center gap-1 font-semibold text-indigo-700 hover:underline"><span className="truncate">{g.domain}</span><ExternalLink size={11} className="shrink-0 text-slate-400" /></a>{g.links.some(l => l.is_new) && <span title="Links first found in the last 7 days" className="mt-0.5 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-11 font-bold uppercase tracking-wide text-emerald-700">{g.links.every(l => l.is_new) ? 'New' : `${g.links.filter(l => l.is_new).length} new`}</span>}<span className="block truncate text-12 text-slate-500" title={g.category}>{g.category}</span></span>
                        </span>
                      </td>
                      <td className="p-2 whitespace-nowrap"><ScopeBadge scope={g.scope} /></td>
                      <td className="p-2 whitespace-nowrap tabular-nums font-semibold text-slate-800">{fmt(g.links.length)}</td>
                      <td className="p-2 max-w-[220px]"><span className="block truncate" title={g.anchor}>{g.anchor}</span></td>
                      <td className="p-2 whitespace-nowrap"><Authority v={g.authority} /></td>
                      <td className="p-2 whitespace-nowrap text-slate-600">{date(g.first)}</td>
                      <td className="p-2 whitespace-nowrap text-slate-600">{date(g.last)}</td>
                      <td className="p-2 whitespace-nowrap"><StatusBadge live={g.live} /></td>
                      <td className="p-2 pr-5">
                        <span className="relative inline-flex items-center gap-2 justify-end w-full">
                          <button type="button" aria-label={`Check the links from ${g.domain} now`} title="Check these links now: reads the pages and updates the status" disabled={g.links.some(l => checking.has(l.source_url))} onClick={() => checkLinks(g.links)} className="text-slate-500 hover:text-indigo-700 disabled:opacity-60 cursor-pointer">{g.links.some(l => checking.has(l.source_url)) ? <SpinIcon size={16} className="animate-spin" /> : <RefreshIcon size={16} />}</button>
                          <a href={`https://${g.domain}`} target="_blank" rel="noreferrer" aria-label={`Open ${g.domain}`} title={`Open ${g.domain}`} className="text-slate-500 hover:text-indigo-700"><ExternalLink size={16} /></a>
                          <button type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu === g.domain} onClick={() => setMenu(menu === g.domain ? null : g.domain)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"><MoreVertical size={16} /></button>
                          {menu === g.domain && <RowMenu url={g.links[0].source_url} target={g.links[0].target_url} domain={g.domain} onClose={() => setMenu(null)} />}
                        </span>
                      </td>
                    </tr>
                    {isOpen && <tr><td colSpan={cols + 1} className="p-0 border-t border-indigo-100"><GroupDetail g={g} onViewAll={() => viewAll(g.domain)} /></td></tr>}
                  </React.Fragment>);
              })}

              {view === 'flat' && rows.map(x => {
                const fx = facts[x.id];
                const read = fx && fx !== 'loading' ? fx : null;
                const attr = x.follow !== 'dofollow' ? (FOLLOW[x.follow] || FOLLOW.nofollow)[0] : null;
                return (
                  <tr key={x.id} className={`align-top hover:bg-slate-50 ${picked.has(x.id) ? 'bg-indigo-50/60' : x.is_new ? 'bg-emerald-50/40' : ''}`}>
                    <td className="pl-5 pt-4"><input type="checkbox" checked={picked.has(x.id)} onChange={() => toggleOne(x.id)} aria-label={`Select the link from ${x.source_domain}`} className={checkbox} /></td>
                    <td className="p-2 pt-3.5 text-right font-semibold tabular-nums text-slate-900">{x.authority ?? <span className="font-normal text-slate-300">—</span>}</td>
                    <td className="p-2 max-w-[320px]">
                      <div className="flex items-center gap-2"><span className="truncate font-semibold text-slate-900" title={x.source_title || x.source_domain}>{x.source_title || x.source_domain}</span>{x.is_new && <span title="First found in the last 7 days" className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-11 font-bold uppercase tracking-wide text-emerald-700">New</span>}</div>
                      <a href={x.source_url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 text-indigo-600 hover:underline" title={x.source_url}><span className="truncate">{short(x.source_url)}</span><ExternalLink size={12} className="shrink-0 text-slate-400" /></a>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {x.category?.label && <Tag title="The kind of site this is">{x.category.label}</Tag>}
                        {read?.lang && <Tag title="The language of the page">{read.lang}</Tag>}
                        {read?.mobile && <Tag title="The page has a mobile viewport">Mobile friendly</Tag>}
                      </div>
                    </td>
                    <td className="p-2 pt-3.5"><FactNum f={fx} k="ext" /></td>
                    <td className="p-2 pt-3.5"><FactNum f={fx} k="int" /></td>
                    <td className="p-2 max-w-[300px]">
                      <div className="truncate font-semibold text-slate-900" title={x.anchor || ''}>{x.anchor || <span className="inline-flex items-center gap-1 font-normal text-slate-400"><ImageIcon size={13} />No text</span>}</div>
                      <a href={x.target_url} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 text-indigo-600 hover:underline" title={x.target_url}><span className="truncate">{short(x.target_url)}</span><ExternalLink size={12} className="shrink-0 text-slate-400" /></a>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <Tag tone={x.link_type === 'Image' ? 'sky' : 'slate'} title={x.link_type === 'Image' ? 'The link has no text: an image or an icon' : 'The link has words as its text'}>{x.link_type}</Tag>
                        {read?.placement && read.placement !== 'Page' && <Tag title="Where on the page the link sits">{read.placement}</Tag>}
                        {x.scope === 'domain' && <Tag title="This site links to you from many of its pages">Sitewide</Tag>}
                        {attr && <Tag tone="amber">{attr}</Tag>}
                      </div>
                    </td>
                    <td className="p-2 pt-3.5 whitespace-nowrap text-slate-700">{date(x.first_seen)}</td>
                    <td className={`p-2 pt-3.5 whitespace-nowrap ${x.is_live ? 'text-slate-700' : 'font-medium text-red-600'}`}>{date(x.last_seen)}</td>
                    <td className="p-2 pt-3">
                      <StatusBadge x={x} />
                      {!x.is_live && <div className="mt-1 max-w-[150px] text-12 leading-snug text-slate-500">{x.expired ? 'Post it again' : x.lost_reason || 'Link removed'}</div>}
                      {x.is_live && x.status === 'BROKEN_TARGET' && <div className="mt-1 text-12 text-slate-500">Your page does not load</div>}
                    </td>
                    <td className="p-2 pr-5 pt-3.5">
                      <span className="relative inline-flex items-center gap-2 justify-end w-full">
                        <button type="button" aria-label="Check the status of this link now" title="Check this link now: reads the page and updates the status" disabled={checking.has(x.source_url)} onClick={() => checkLinks([x])} className="text-slate-500 hover:text-indigo-700 disabled:opacity-60 cursor-pointer">{checking.has(x.source_url) ? <SpinIcon size={16} className="animate-spin" /> : <RefreshIcon size={16} />}</button>
                        <a href={x.source_url} target="_blank" rel="noreferrer" aria-label="Open the linking page" title="Open the linking page" className="text-slate-500 hover:text-indigo-700"><ExternalLink size={16} /></a>
                        <button type="button" aria-label="More actions" aria-haspopup="menu" aria-expanded={menu === x.id} onClick={() => setMenu(menu === x.id ? null : x.id)} className="rounded p-0.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"><MoreVertical size={16} /></button>
                        {menu === x.id && <RowMenu url={x.source_url} target={x.target_url} domain={x.source_domain} onClose={() => setMenu(null)} />}
                      </span>
                    </td>
                  </tr>);
              })}
            </tbody>
          </table>
        </div>
        <Pager p={pager} label={view === 'group' ? 'referring domains' : 'backlinks'} sizes={[10, 25, 50, 100]} />
      </Card>
      <p className="text-11.5 text-slate-400">Follow type, anchor and link type are read from the page by your crawler (a link with no text is shown as an Image). Domain-wide means the site links to you from {tiles.sitewide_pages || 5} or more of its pages. The Authority Score is our own, from the linking site's Domain Authority and spam score.</p>
    </div>
  );
}
