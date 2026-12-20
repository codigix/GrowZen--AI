import React, { createContext, useContext, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ExternalLink, RefreshCw, ClipboardCheck, Plus, Check, Download } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { SeoShell, Card, Button, Badge, ErrorNote, SkList, Modal, Tabs, Segmented } from './SeoUi';
import { Act } from './TableBits';
import { usePager, Pager, useSorted, SortTh, downloadCsv, downloadFile } from './DataTable';
import { api, useApi, usePoll } from './seoApi';

const TAB_CLS = (on) => `h-8 px-3 text-12.5 font-semibold rounded-md cursor-pointer whitespace-nowrap ${on ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'}`;
const TH = 'px-3 py-2 text-left font-semibold text-11.5 text-slate-500 whitespace-nowrap';
const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-IN'));
/** The change against the period before, small and coloured (green up, red down). */
function Chg({ now, prev, abs = false }) {
  if (prev == null || now == null) return null;
  if (!prev && !now) return null;
  const v = prev ? Math.round(((now - prev) * 1000) / prev) / 10 : null;
  if (abs) { const d = Math.round((now - prev) * 10) / 10; return d ? <div className={`text-11.5 font-semibold tabular-nums ${d > 0 ? 'text-emerald-600' : 'text-red-500'}`}>{d > 0 ? '+' : ''}{d}</div> : null; }
  if (v == null) return <div className="text-11.5 font-semibold text-emerald-600">new</div>;
  return v ? <div className={`text-11.5 font-semibold tabular-nums ${v > 0 ? 'text-emerald-600' : 'text-red-500'}`}>{v > 0 ? '+' : ''}{v}%</div> : null;
}
const secs = (s) => (s == null ? '—' : s >= 60 ? `${Math.floor(s / 60)}m ${Math.round(s % 60)}s` : `${Math.round(s)}s`);
/** A page address in full: the site's own address in front of a path. */
const abs = (p, site) => (/^https?:/.test(p || '') ? p : `${(site || '').replace(/\/$/, '')}${String(p || '').startsWith('/') ? p : `/${p || ''}`}`);
const CsvBtn = ({ onClick, label = 'Export CSV', className = '', title = 'Download every row of this table (all pages, with the search applied) as a CSV file' }) => <button type="button" onClick={onClick} title={title} className={`h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white text-12.5 font-semibold text-slate-700 cursor-pointer hover:bg-slate-50 ${className}`}><Download size={13} />{label}</button>;
/** What a row means in plain words, from its position, impressions and click rate. */
const readRow = (r) => {
  const pos = Number(r.position), imp = r.impressions || 0, ctr = Number(r.ctr) || 0;
  if (pos && pos <= 3 && r.clicks > 0) return ['Top 3 and getting clicks', 'win'];
  if (pos > 10 && pos <= 20 && imp >= 20) return ['Almost on page 1: a small push can lift it', 'near'];
  if (pos && pos <= 10 && imp >= 50 && ctr < 5) return ['On page 1 but few click: improve the title and description', 'ctr'];
  if (!r.clicks && imp >= 50) return ['Seen often, never clicked', 'ctr'];
  if (pos > 20 && imp >= 20) return ['Far down: needs a stronger page', 'far'];
  return null;
};
const posLook = (p) => { const n = Number(p); return !n ? 'bg-slate-100 text-slate-500' : n <= 3 ? 'bg-emerald-50 text-emerald-700' : n <= 10 ? 'bg-sky-50 text-sky-700' : n <= 20 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'; };
const TONE = { win: 'text-emerald-700', near: 'text-amber-700', ctr: 'text-orange-700', far: 'text-slate-500' };
const CHIPS = [['all', 'All', () => true], ['p1', 'On page 1', r => Number(r.position) <= 10], ['near', 'Almost page 1 (11 to 20)', r => Number(r.position) > 10 && Number(r.position) <= 20], ['clicks', 'Got clicks', r => r.clicks > 0], ['noclick', 'No clicks', r => !r.clicks], ['todo', 'Can improve', r => { const k = readRow(r)?.[1]; return k === 'near' || k === 'ctr'; }]];
const posBadge = (p) => <span className={`inline-block min-w-[2.5rem] rounded-md px-1.5 py-0.5 text-center font-semibold ${posLook(p)}`}>{p}</span>;
/** The click rate against the usual one for that position: a bar with a marker for the usual, so the gap is seen at once. */
const CtrGap = ({ ctr, usual }) => { const top = Math.max(Number(usual) * 1.6, Number(ctr), 1); return <span className="inline-flex items-center gap-2"><span className="relative hidden h-1.5 w-20 rounded-full bg-slate-100 sm:block"><span className="absolute left-0 top-0 h-1.5 rounded-full bg-orange-400" style={{ width: `${Math.min(100, (Number(ctr) / top) * 100)}%` }} /><span className="absolute -top-0.5 h-2.5 w-0.5 bg-slate-700" style={{ left: `${Math.min(100, (Number(usual) / top) * 100)}%` }} title={`Usual ${usual}%`} /></span><span className="tabular-nums">{ctr}%</span></span>; };
const Why = ({ rows, what }) => { const miss = rows.reduce((a, r) => a + (r.clicks_missing || 0), 0); return rows.length ? <p className="mb-2 rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-900 ring-1 ring-inset ring-amber-200"><b>{rows.length}</b> {what} get fewer clicks than usual for where they rank: about <b>~{num(miss)}</b> clicks missing. Start with the first rows: the biggest gap is listed first. A clearer title and description usually closes it.</p> : null; };
/** Status of a page's rich results, and the schema a page of that kind usually should carry. */
const richState = (p) => p.error ? ['Not read', 'gray', 1] : (p.types || []).some(t => t.errors) ? ['Errors', 'red', 4] : (p.types || []).some(t => t.warnings) ? ['Warnings', 'amber', 3] : (p.types || []).length ? ['Rich results', 'green', 0] : ['Nothing found', 'amber', 2];
const richNeed = (p) => {
  if ((p.types || []).length || p.error) return '';
  const u = String(p.url || '').replace(/^https?:\/\/[^/]+/, '').toLowerCase();
  if (u === '' || u === '/') return 'Organization + LocalBusiness: your name, address, phone, logo';
  if (/about/.test(u)) return 'Organization: who you are, links to your profiles';
  if (/contact/.test(u)) return 'LocalBusiness: address, phone, opening hours';
  if (/blog|news|article|post/.test(u)) return 'Article (and FAQ if it answers questions)';
  if (/faq/.test(u)) return 'FAQPage: the questions and answers';
  return 'Service: what you offer here (add FAQ if it has questions)';
};
/** Whether a page seen on the site but missing from the sitemap belongs in it. */
const sitemapAdvice = (url) => {
  const u = String(url || '').replace(/^https?:\/\/[^/]+/, '').toLowerCase();
  if (/\/tag\/|\/category\/|\/author\/|\/page\/\d+|\/blogs?\/\d+\/?$|[?&](s|replytocom|filter|orderby)=/.test(u)) return ['Leave out', 'gray', 'A list or archive page with nothing of its own: it need not be in the sitemap.'];
  if (/thank|test|staging|wp-admin|cart|checkout/.test(u)) return ['Leave out', 'gray', 'A page that should not be found in search.'];
  return ['Add', 'amber', 'A real page: add it so Google finds it.'];
};
const RATING = { GOOD: ['Good', 'green'], NEEDS_IMPROVEMENT: ['Needs improvement', 'amber'], POOR: ['Poor', 'red'] };

const ago = (iso) => {
  if (!iso) return 'not read yet';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/** When the stored data was read, and that a refresh is running in the background. The page shows the stored data at once and swaps in the new data when it arrives. */
function Freshness({ snap, onRefresh }) {
  const busy = Boolean(snap?.refreshing);
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-12 text-slate-500">
      <span title={snap?.fetched_at ? new Date(snap.fetched_at).toLocaleString('en-GB') : ''}>Updated {ago(snap?.fetched_at)}{snap?.every_hours ? ` · refreshes itself every ${snap.every_hours} h` : ''}</span>
      {snap?.error && !busy && <span className="text-amber-700" title={snap.error}>last refresh failed</span>}
      <Button size="sm" variant="secondary" icon={RefreshCw} busy={busy} disabled={busy} onClick={onRefresh}>{busy ? 'Refreshing…' : 'Refresh now'}</Button>
    </span>
  );
}

/** Nothing is stored yet: the first read of Google is running in the background. */
function FirstRead({ what }) {
  return <Card><div className="flex items-center gap-3"><RefreshCw size={16} className="animate-spin text-indigo-600 shrink-0" /><p className="text-13 text-slate-700">Reading {what} for the first time. This takes up to a minute; it is stored, so the next time this page opens at once. It appears here by itself.</p></div></Card>;
}

const G = { blue: '#4285f4', purple: '#7e57c2', green: '#0f9d58', orange: '#f4811f' };
const shortDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** One metric tile, in the style of Google's own reports: coloured when switched on, with the change against the period before. */
function MetricTile({ label, value, change, color, on, onClick, sub }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} disabled={!onClick}
      className={`text-left rounded-xl px-4 py-3 min-w-[150px] flex-1 transition-colors ${onClick ? 'cursor-pointer' : 'cursor-default'} ${on ? 'text-white shadow-sm' : 'bg-white ring-1 ring-slate-200 text-slate-900 hover:ring-slate-300'}`}
      style={on ? { background: color } : undefined}>
      <div className={`text-12 font-medium ${on ? 'text-white/90' : 'text-slate-500'}`}>{label}</div>
      <div className="text-26 font-bold tabular-nums leading-tight mt-0.5">{value}</div>
      <div className={`text-11.5 mt-0.5 ${on ? 'text-white/85' : change == null ? 'text-slate-500' : change > 0 ? 'text-emerald-700' : change === 0 ? 'text-slate-500' : 'text-red-600'}`}>{sub ?? (change == null ? 'no change figure' : `${change > 0 ? '+' : ''}${change}% vs the period before`)}</div>
    </button>
  );
}

/** The table under the Performance chart: sortable headings, a search box for a long list and real pages. */
function PerfTable({ view, rows, rowKey: key, maxImp }) {
  const c = useContext(Ctx);
  const [q, setQ] = useState('');
  const [chip, setChip] = useState('all');
  const needle = q.trim().toLowerCase();
  const chipFn = (CHIPS.find(x => x[0] === chip) || CHIPS[0])[2];
  const kept = rows.filter(r => (!needle || String(r[key] ?? '').toLowerCase().includes(needle)) && chipFn(r));
  const totClicks = rows.reduce((a, r) => a + (r.clicks || 0), 0), totImp = rows.reduce((a, r) => a + (r.impressions || 0), 0);
  const smart = view === 'queries' || view === 'pages';
  const count = (fn) => rows.filter(fn).length;
  const { sorted, sort, onSort } = useSorted(kept, (r, k) => (k === 'first' ? r[key] : r[k]));
  const pager = usePager(sorted, { size: 25, resetKey: `${needle}|${chip}|${sort?.key}|${sort?.dir}` });
  const sh = (id, label, color, right = true) => <SortTh id={id} sort={sort} onSort={onSort} right={right} first={id === 'first' || id === 'position' ? 'asc' : 'desc'} className="px-3 py-2 text-11.5 text-slate-500 whitespace-nowrap" style={color ? { color } : undefined}>{label}</SortTh>;
  return (
    <>
      {rows.length > 0 && smart && <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-3 py-2.5">{CHIPS.map(([id, l, fn]) => <button key={id} type="button" aria-pressed={chip === id} onClick={() => setChip(id)} className={`h-7 cursor-pointer rounded-full px-2.5 text-12 font-semibold ring-1 ring-inset ${chip === id ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className={chip === id ? 'text-white/80' : 'text-slate-400'}>{count(fn)}</span></button>)}<span className="ml-auto text-12 text-slate-500">{kept.length} of {rows.length} shown</span></div>}
      {rows.length > 0 && <div className="px-3 py-2 border-b border-slate-100 flex flex-wrap items-center gap-2">{rows.length > 12 && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search this table" aria-label="Search this table" className="h-8 w-56 px-2.5 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" />}
        <CsvBtn className="ml-auto" onClick={() => downloadCsv(`search-performance-${{ queries: 'searches', pages: 'pages', devices: 'devices', countries: 'countries' }[view]}-${c?.name || 'site'}`, [{ queries: 'Search', pages: 'Page address', devices: 'Device', countries: 'Country' }[view], 'Clicks', 'Impressions', 'Click rate (%)', 'Position'], sorted.map(r => [view === 'pages' ? abs(r.page, c?.site) : r[key], r.clicks, r.impressions, r.ctr, r.position]))} /></div>}
      <div className="overflow-x-auto">
        <table className="w-full text-13">
          <thead><tr className="text-11.5 text-slate-500">{sh('first', { queries: 'Top searches', pages: 'Top pages', devices: 'Device', countries: 'Country' }[view], null, false)}{sh('clicks', 'Clicks', G.blue)}{sh('impressions', 'Impressions', G.purple)}{sh('ctr', 'Click rate')}{sh('position', 'Position')}{smart && <th scope="col" className={`${TH} text-left`}>What it means</th>}<th scope="col" className={`${TH} text-right`}>Actions</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pager.rows.map(r => (
              <tr key={r[key]} className="hover:bg-slate-50">
                <td className="px-3 py-2 text-slate-900 max-w-[420px]">{view === 'pages' ? <Path p={r.page} /> : <span className={view === 'devices' ? 'capitalize' : ''}>{r[key]}</span>}</td>
                <td className="px-3 py-2 tabular-nums font-medium">{num(r.clicks)}{totClicks > 0 && r.clicks > 0 && <span className="ml-1.5 text-11.5 font-normal text-slate-400" title="Share of all clicks in this table">{Math.round((r.clicks / totClicks) * 100)}%</span>}</td>
                <td className="px-3 py-2  tabular-nums"><span className="inline-flex items-center gap-2 justify-end"><span className="hidden sm:block h-1.5 rounded-full" style={{ width: Math.max(2, (r.impressions / maxImp) * 70), background: `${G.purple}55` }} />{num(r.impressions)}</span></td>
                <td className="px-3 py-2  tabular-nums">{r.ctr}%</td>
                <td className="px-3 py-2 tabular-nums"><span className={`inline-block min-w-[2.5rem] rounded-md px-1.5 py-0.5 text-center font-semibold ${posLook(r.position)}`} title={Number(r.position) <= 10 ? 'On the first page of Google' : Number(r.position) <= 20 ? 'On the second page' : 'Deeper than page 2'}>{r.position}</span></td>
                {smart && <td className="px-3 py-2 text-12.5">{(() => { const m = readRow(r); return m ? <span className={`font-medium ${TONE[m[1]]}`}>{m[0]}</span> : <span className="text-slate-300">—</span>; })()}</td>}
                <td className={ACT_TD}>{view === 'queries' ? <KeywordAction q={r.query} /> : view === 'pages' ? <PageActions url={r.page} /> : null}</td>
              </tr>))}
            {!pager.rows.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">{rows.length ? 'Nothing matches these filters.' : 'Nothing to show for this period.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pager} label="rows" />
    </>
  );
}

/** Clicks, impressions, click rate and position with a daily line chart: the look of Google Search Console's Performance report. */
function Performance({ o }) {
  const [on, setOn] = useState({ clicks: true, impressions: true, ctr: false, position: false });
  const [view, setView] = useState('queries');
  const cx = useContext(Ctx);
  if (!o || o.state !== 'ok') return o ? <Card><p className="text-13 text-amber-800">{o.message}</p></Card> : null;
  const t = o.totals, pv = o.previous, ch = o.change;
  const dpp = (a, b) => Math.round((a - b) * 10) / 10;
  const signed = (n) => `${n > 0 ? '+' : ''}${n}`;
  const tiles = [
    { k: 'clicks', label: 'Total clicks', value: num(t.clicks), change: ch.clicks, color: G.blue, sub: ch.clicks == null ? `${num(pv.clicks)} in the period before` : undefined },
    { k: 'impressions', label: 'Total impressions', value: num(t.impressions), change: ch.impressions, color: G.purple },
    { k: 'ctr', label: 'Average click rate', value: `${t.ctr}%`, color: G.green, sub: pv.ctr ? `${signed(dpp(t.ctr, pv.ctr))} points vs before` : 'no figure before' },
    { k: 'position', label: 'Average position', value: t.position ?? '—', color: G.orange, sub: pv.position && t.position ? `${signed(dpp(t.position, pv.position))} vs before (lower is better)` : 'no figure before' },
  ];
  const lines = tiles.filter(x => on[x.k]);
  const views = [['queries', 'Searches'], ['devices', 'Devices'], ['countries', 'Countries']];
  const rows = o[view] || [];
  const key = { queries: 'query', devices: 'device', countries: 'code' }[view];
  const maxImp = Math.max(1, ...rows.map(r => r.impressions));
  return (
    <section className="rounded-xl bg-white ring-1 ring-slate-200 shadow-sm overflow-hidden">
      <div className="flex flex-wrap gap-2.5 p-4">{tiles.map(x => <MetricTile key={x.k} {...x} on={on[x.k]} onClick={() => setOn(v => ({ ...v, [x.k]: !v[x.k] }))} />)}</div>
      <div className="px-2 pb-2 h-64">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={o.series} margin={{ top: 8, right: 14, left: 6, bottom: 0 }}>
            <CartesianGrid stroke="#eef0f3" vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={36} axisLine={false} tickLine={false} />
            {tiles.map(x => <YAxis key={x.k} yAxisId={x.k} hide reversed={x.k === 'position'} domain={x.k === 'position' ? [1, 'auto'] : [0, 'auto']} />)}
            <Tooltip labelFormatter={shortDate} formatter={(v, n) => [n === 'Average click rate' ? `${v}%` : v, n]} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
            {lines.map(x => <Line key={x.k} yAxisId={x.k} type="monotone" dataKey={x.k} name={x.label} stroke={x.color} strokeWidth={2} dot={false} connectNulls />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="border-t border-slate-200">
        <div className="flex gap-1 px-3 pt-2 border-b border-slate-200">{views.map(([id, label]) => <button key={id} type="button" onClick={() => setView(id)} className={`px-3 py-2 text-13 font-medium cursor-pointer border-b-2 -mb-px ${view === id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>)}<CsvBtn className="ml-auto self-center mb-1" label="Daily numbers CSV" title="Download the clicks, impressions, click rate and position of every day in this period as a CSV file" onClick={() => downloadCsv(`search-performance-daily-${cx?.name || 'site'}`, ['Date', 'Clicks', 'Impressions', 'Click rate (%)', 'Position'], (o.series || []).map(x => [x.date, x.clicks ?? '', x.impressions ?? '', x.ctr ?? '', x.position ?? '']))} /></div>
        <PerfTable key={view} view={view} rows={rows} rowKey={key} maxImp={maxImp} />
      </div>
    </section>
  );
}

/** The same overview for Analytics 4: visitors, visits, engagement and conversions. */
function VisitorsOverview({ a }) {
  const [on, setOn] = useState({ sessions: true, users: true, key_events: false });
  const t = a.totals;
  const tiles = [
    { k: 'users', label: 'Visitors', value: num(t.users), color: G.blue }, { k: 'sessions', label: 'Visits', value: num(t.sessions), color: G.purple },
    { k: 'engagement', label: 'Engaged visits', value: `${t.engagement_rate}%`, color: G.green, sub: `${secs(t.avg_engagement_seconds)} average time per visit` },
    { k: 'key_events', label: 'Key events', value: num(t.key_events), color: G.orange, sub: t.key_events ? 'conversions counted' : 'none marked yet' },
  ];
  const cx = useContext(Ctx);
  const lines = tiles.filter(x => on[x.k] && x.k !== 'engagement');
  return (
    <section className="rounded-xl bg-white ring-1 ring-slate-200 shadow-sm overflow-hidden">
      <div className="flex flex-wrap gap-2.5 p-4">{tiles.map(x => <MetricTile key={x.k} {...x} sub={x.sub ?? 'in this period'} on={on[x.k]} onClick={x.k === 'engagement' ? undefined : () => setOn(v => ({ ...v, [x.k]: !v[x.k] }))} />)}</div>
      <div className="px-2 pb-2 h-40">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={a.series} margin={{ top: 8, right: 14, left: 6, bottom: 0 }}>
            <CartesianGrid stroke="#eef0f3" vertical={false} />
            <XAxis dataKey="date" tickFormatter={shortDate} tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={36} axisLine={false} tickLine={false} />
            {tiles.map(x => <YAxis key={x.k} yAxisId={x.k} hide domain={[0, 'auto']} />)}
            <Tooltip labelFormatter={shortDate} contentStyle={{ borderRadius: 8, fontSize: 12 }} />
            {lines.map(x => <Line key={x.k} yAxisId={x.k} type="monotone" dataKey={x.k} name={x.label} stroke={x.color} strokeWidth={2} dot={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="px-4 pb-3 flex justify-end"><CsvBtn label="Daily numbers CSV" title="Download the visitors, visits and key events of every day in this period as a CSV file" onClick={() => downloadCsv(`visitor-numbers-daily-${cx?.name || 'site'}`, ['Date', 'Visitors', 'Visits', 'Key events'], (a.series || []).map(x => [x.date, x.users ?? '', x.sessions ?? '', x.key_events ?? '']))} /></div>
    </section>
  );
}

const Ctx = createContext(null);
const ACT_TD = 'px-3 py-2  whitespace-nowrap';
const LEVEL = { critical: ['Fix now', 'red'], warning: ['Improve', 'amber'], info: ['Consider', 'blue'], good: ['Good', 'green'] };

/** What a row can do with a page of the site: open it, or read it and list what to fix. */
function PageActions({ url }) {
  const c = useContext(Ctx);
  const abs = /^https?:/.test(url) ? url : `${(c.site || '').replace(/\/$/, '')}${url.startsWith('/') ? url : `/${url}`}`;
  return (
    <span className="inline-flex gap-1.5">
      <Act icon={ClipboardCheck} tone="indigo" tip="Check page: read this page of your website and list what to fix" onClick={() => c.check(url)}>Check</Act>
      <a href={abs} target="_blank" rel="noreferrer noopener"><Act icon={ExternalLink} tone="slate" tip="Open: show the page in a new tab">Open</Act></a>
    </span>
  );
}

/** Put a search that already shows your site on Google into My Keywords. */
function KeywordAction({ q }) {
  const c = useContext(Ctx);
  const done = c.added.has(q.toLowerCase());
  return <Act icon={done ? Check : Plus} tone={done ? 'green' : 'teal'} busy={c.adding === q} disabled={done} tip={done ? 'Added to My Keywords' : 'Add keyword: put this search in My Keywords'} onClick={() => c.addKeywords([q])}>{done ? 'Added' : 'Add keyword'}</Act>;
}

function CheckModal({ s, onClose }) {
  const r = s?.res;
  return (
    <Modal open={Boolean(s)} onClose={onClose} width="max-w-3xl" title={s ? `Check page: ${(s.url || '').replace(/^https?:\/\/[^/]+/, '') || '/'}` : ''}>
      {s?.loading && <p className="text-13 text-slate-500">Reading the page on your website…</p>}
      {s?.error && <ErrorNote>{s.error}</ErrorNote>}
      {r && (
        <div className="max-h-[70vh] overflow-y-auto pr-1 space-y-4">
          <div className="flex flex-wrap gap-2 items-center"><Badge tone={r.summary.problems ? 'amber' : 'green'}>{r.summary.problems} to fix</Badge><Badge tone="green">{r.summary.good} good</Badge><a href={r.url} target="_blank" rel="noreferrer" className="text-12.5 text-indigo-700 hover:underline inline-flex items-center gap-1">{r.url}<ExternalLink size={11} /></a></div>
          {r.google && !r.google.error && <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">{[['Clicks', r.google.clicks, G.blue], ['Impressions', num(r.google.impressions), G.purple], ['Click rate', `${r.google.ctr}%`, G.green], ['Position', r.google.position ?? '—', G.orange]].map(([l, v, col]) => <div key={l} className="rounded-lg ring-1 ring-slate-200 px-3 py-2"><div className="text-11.5 text-slate-500">{l} (Google, 90 days)</div><div className="text-20 font-bold tabular-nums" style={{ color: col }}>{v}</div></div>)}</div>}
          {r.google?.queries?.length > 0 && <div><div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Searches that show this page</div><div className="flex flex-wrap gap-1.5">{r.google.queries.map(q => <span key={q.query} className="px-2.5 py-1 rounded-full bg-slate-100 text-12.5 text-slate-800">{q.query} <b className="tabular-nums">{q.impressions}</b></span>)}</div></div>}
          <ul className="space-y-2">{r.findings.map((f, i) => { const [w, tone] = LEVEL[f.level] || LEVEL.info; return <li key={i} className="rounded-lg ring-1 ring-slate-200 px-4 py-2.5 flex gap-3 items-start"><Badge tone={tone}>{w}</Badge><div><div className="text-13 font-semibold text-slate-900">{f.title}</div>{f.fix && <div className="text-12.5 text-slate-600 mt-0.5">{f.fix}</div>}</div></li>; })}</ul>
          <details className="text-12.5 text-slate-600"><summary className="cursor-pointer font-semibold">What the page says now</summary>
            <div className="mt-2 space-y-1"><div><b>Title:</b> {r.facts.title || '—'}</div><div><b>Description:</b> {r.facts.description || '—'}</div><div><b>Main heading:</b> {r.facts.h1.join(' | ') || '—'}</div></div></details>
          <p className="text-11.5 text-slate-500">Read from your own website the way a crawler first sees it, before JavaScript runs. Only pages of this project's website can be checked.</p>
        </div>)}
    </Modal>
  );
}

/** A table with paging. Give `data` + `row(item)` + `by` (a value per heading, or null) to also sort by a heading and search a long list; plain `children` rows are only paged. */
function Table({ head, children, empty, data, row, by, size = 10, init = null, csv = null }) {
  const c = useContext(Ctx);
  const list = data || React.Children.toArray(children);
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const searchable = Boolean(data && by);
  const kept = needle && searchable ? data.filter(r => by.some(f => f && String(f(r) ?? '').toLowerCase().includes(needle))) : list;
  const { sorted, sort, onSort } = useSorted(kept, (r, k) => (by && by[k] ? by[k](r) : null), init);
  const pager = usePager(sorted, { size, resetKey: `${needle}|${sort?.key}|${sort?.dir}` });
  if (!list.length) return <p className="text-13 text-slate-500 px-1 py-2">{empty}</p>;
  return (
    <div className="rounded-lg border border-slate-200 overflow-hidden">
      {((searchable && list.length > 12) || (data && csv)) && <div className="px-3 py-2 border-b border-slate-100 flex flex-wrap items-center gap-2">{searchable && list.length > 12 && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search this table" aria-label="Search this table" className="h-8 w-56 px-2.5 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" />}{data && csv && <CsvBtn className="ml-auto" onClick={() => downloadCsv(`${csv.name}-${c?.name || 'site'}`, csv.head, sorted.map(csv.row))} />}</div>}
      <div className="overflow-x-auto">
        <table className="w-full text-13"><thead className="bg-slate-50"><tr>{head.map((h, i) => (data && by && by[i]
          ? <SortTh key={h} id={i} sort={sort} onSort={onSort} className="px-3 py-2 text-11.5 text-slate-500 whitespace-nowrap">{h}</SortTh>
          : <th key={h} scope="col" className={TH}>{h}</th>))}</tr></thead>
          <tbody className="divide-y divide-slate-100">{data ? pager.rows.map((r, i) => <React.Fragment key={pager.from + i}>{row(r)}</React.Fragment>) : pager.rows}
            {!pager.rows.length && <tr><td colSpan={head.length} className="px-3 py-6 text-center text-slate-500">Nothing matches the search.</td></tr>}</tbody></table>
      </div>
      <Pager p={pager} label="rows" />
    </div>
  );
}

const Path = ({ p, site }) => {
  const url = /^https?:/.test(p) ? p : `${(site || '').replace(/\/$/, '')}${p}`;
  return <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-700 hover:underline max-w-[340px] truncate" title={url}><span className="truncate">{p.replace(/^https?:\/\/[^/]+/, '') || '/'}</span><ExternalLink size={11} className="shrink-0" /></a>;
};

/** A section that could not be read says so, with Google's reason; one that has no rows says what that means. */
function Section({ title, subtitle, part, children, why, wide }) {
  if (!part) return null;
  return (
    <Card title={title} subtitle={subtitle} className={wide ? 'xl:col-span-2' : ''}>
      {part.state && part.state !== 'ok' ? <p className="text-13 text-amber-800 bg-amber-50 rounded px-3 py-2">{part.message || 'Not available right now.'}</p> : children}
      {why && <p className="mt-2 text-11.5 text-slate-500">{why}</p>}
    </Card>
  );
}

function Gate({ part, name }) {
  if (!part || part.state === 'ok') return null;
  const todo = (part.steps || []).filter(x => x.action || x.detail);
  return (
    <Card title={`${name} is not available yet`} subtitle="What is missing, and what to do">
      {!todo.length && <p className="text-13 text-amber-900">{part.message}</p>}
      {todo.length > 0 && <ul className="space-y-2">{todo.map((x, i) => <li key={i} className="rounded-lg ring-1 ring-amber-200 bg-amber-50/60 px-4 py-2.5"><div className="text-13 font-semibold text-slate-900">{x.label}</div><div className="text-12.5 text-slate-700 mt-0.5">{x.detail}</div>{x.url && <a href={x.url} target="_blank" rel="noreferrer" className="mt-1.5 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">{x.button || 'Open'}<ExternalLink size={12} /></a>}</li>)}</ul>}
      {part.site_tag && <p className="mt-3 text-12.5 text-slate-700 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-3 py-2">Your website sends its visitors to the Google Analytics tag <b className="font-mono">{part.site_tag}</b>. In Google Analytics, open the property that has this measurement ID (Admin &gt; Data streams) and add the linked Google account there as a Viewer. If that property is in another Google account, link that account to this project instead.</p>}
      <p className="mt-2 text-11.5 text-slate-500">Business Profile access does not include website visitors: Analytics is a separate Google permission and a separate property. Search Console data above works without it.</p>
    </Card>
  );
}

function SearchConsole({ d, show }) {
  const s = d.search_console;
  if (s.state !== 'ok') return <Gate part={s} name="Search Console" />;
  const ix = s.index;
  if (show === 'overview') return (
    <div className="space-y-4">
      <p className="text-12.5 text-slate-500">Search Console · <b className="text-slate-700">{s.property}</b> · last {s.period.days} days to {s.period.end} · read with {s.account}</p>
      <Performance o={s.overview} />
    </div>
  );
  if (show === 'searches') return (
    <div className="space-y-4">
      <Section title="Searches you do not track yet" subtitle="What people really typed before seeing your site, that is not in your keywords" part={s.untracked}
        why="Add the ones that fit your business to My Keywords: they already bring impressions, so they are the cheapest keywords to win.">
        {s.untracked.state === 'ok' && <>
          {(() => { const u = s.untracked.rows || []; const imp = u.reduce((a, r) => a + (r.impressions || 0), 0), clk = u.reduce((a, r) => a + (r.clicks || 0), 0), near = u.filter(r => Number(r.position) > 10 && Number(r.position) <= 20).length, p1 = u.filter(r => Number(r.position) <= 10).length;
            return (<div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              {[['Not tracked', num(s.untracked.untracked), `of ${num(s.untracked.total)} searches that showed you`, 'text-slate-900'], ['Impressions they carry', num(imp), 'people already see you for these', 'text-indigo-700'], ['Already on page 1', p1, 'add these first: quick wins', p1 ? 'text-emerald-700' : 'text-slate-900'], ['Almost page 1 (11 to 20)', near, `${num(clk)} clicks so far in this list`, near ? 'text-amber-700' : 'text-slate-900']].map(([l, v, sub, c]) => <div key={l} className="rounded-xl bg-white p-3 ring-1 ring-slate-200"><div className="text-12 text-slate-500">{l}</div><div className={`mt-0.5 text-22 font-bold leading-tight tabular-nums ${c}`}>{v}</div><div className="text-11.5 text-slate-500">{sub}</div></div>)}
            </div>); })()}
          <Table head={['Search', 'Impressions', 'Clicks', 'Click rate', 'Position', 'What it means', 'Actions']} empty="Every search that showed your site is already in your keywords." csv={{ name: 'searches-not-tracked', head: ['Search', 'Impressions', 'Clicks', 'Click rate (%)', 'Position'], row: r => [r.query, r.impressions, r.clicks, r.ctr, r.position] }} data={s.untracked.rows} by={[r => r.query, r => r.impressions, r => r.clicks, r => r.ctr, r => r.position, null, null]} row={r => <tr key={r.query} className="hover:bg-slate-50"><td className="px-3 py-2 font-medium text-slate-900">{r.query}</td><td className="px-3 py-2 tabular-nums">{num(r.impressions)}</td><td className="px-3 py-2 tabular-nums">{num(r.clicks)}</td><td className="px-3 py-2 tabular-nums">{r.ctr}%</td><td className="px-3 py-2 tabular-nums"><span className={`inline-block min-w-[2.5rem] rounded-md px-1.5 py-0.5 text-center font-semibold ${posLook(r.position)}`}>{r.position}</span></td><td className="px-3 py-2 text-12.5">{(() => { const m = readRow(r); return m ? <span className={`font-medium ${TONE[m[1]]}`}>{m[0]}</span> : <span className="text-slate-400">Worth tracking: people already see your site for it</span>; })()}</td><td className={ACT_TD}><KeywordAction q={r.query} /></td></tr>}></Table>
          {s.untracked.rows.length > 1 && <div className="mt-2"><AddAll list={s.untracked.rows.map(r => r.query)} /></div>}</>}
      </Section>
        <Section title="Searches that show but are not clicked" subtitle="The same check for the searches" part={s.low_ctr_queries}>
          {s.low_ctr_queries.state === 'ok' && <Why rows={s.low_ctr_queries.rows || []} what="searches" />}
          <Table head={['Search', 'Position', 'Click rate against usual', 'Usual', 'Clicks missing', 'Actions']} empty="No search with enough impressions earns clearly less than usual." csv={{ name: 'searches-shown-but-not-clicked', head: ['Search', 'Position', 'Click rate (%)', 'Usual click rate (%)', 'Clicks missing'], row: r => [r.query, r.position, r.ctr, r.expected_ctr, r.clicks_missing] }} size={10} data={s.low_ctr_queries.rows} by={[r => r.query, r => r.position, r => r.ctr, r => r.expected_ctr, r => r.clicks_missing, null]} init={{ key: 4, dir: 'desc' }} row={r => <tr key={r.query} className="hover:bg-slate-50"><td className="max-w-[220px] truncate px-3 py-2 font-medium text-slate-900" title={r.query}>{r.query}</td><td className="px-3 py-2">{posBadge(r.position)}</td><td className="px-3 py-2"><CtrGap ctr={r.ctr} usual={r.expected_ctr} /></td><td className="px-3 py-2 tabular-nums text-slate-500">{r.expected_ctr}%</td><td className="px-3 py-2 tabular-nums font-semibold text-amber-700">~{num(r.clicks_missing)}</td><td className={ACT_TD}><KeywordAction q={r.query} /></td></tr>}></Table>
        </Section>
    </div>
  );
  if (show === 'pages') return (
    <div className="space-y-4">
        <Section title="Pages that show but are not clicked" subtitle="Position 3 to 12, clicked clearly less than usual for that position" part={s.low_ctr_pages} why="The usual click rate by position is an industry average: it only points to pages worth a better title and description.">
          {s.low_ctr_pages.state === 'ok' && <Why rows={s.low_ctr_pages.rows || []} what="pages" />}
          <Table head={['Page', 'Position', 'Click rate against usual', 'Usual', 'Clicks missing', 'Actions']} empty="No page with enough impressions earns clearly less than usual." csv={{ name: 'pages-shown-but-not-clicked', head: ['Page address', 'Position', 'Click rate (%)', 'Usual click rate (%)', 'Clicks missing'], row: r => [abs(r.page, d.website), r.position, r.ctr, r.expected_ctr, r.clicks_missing] }} size={10} data={s.low_ctr_pages.rows} by={[r => r.page, r => r.position, r => r.ctr, r => r.expected_ctr, r => r.clicks_missing, null]} init={{ key: 4, dir: 'desc' }} row={r => <tr key={r.page} className="hover:bg-slate-50"><td className="px-3 py-2"><Path p={r.page} site={d.website} /></td><td className="px-3 py-2">{posBadge(r.position)}</td><td className="px-3 py-2"><CtrGap ctr={r.ctr} usual={r.expected_ctr} /></td><td className="px-3 py-2 tabular-nums text-slate-500">{r.expected_ctr}%</td><td className="px-3 py-2 tabular-nums font-semibold text-amber-700">~{num(r.clicks_missing)}</td><td className={ACT_TD}><PageActions url={r.page} /></td></tr>}></Table>
        </Section>
    </div>
  );
  if (show === 'sitemaps') return (
    <div className="space-y-4">
      <Section title="Sitemaps" subtitle="What Google read from each sitemap" part={s.sitemaps}>
        {s.sitemaps.state === 'ok' && (s.sitemaps.sitemaps.length ? <Table head={['Sitemap', 'Pages submitted', 'Errors', 'Warnings', 'Last read by Google']} empty="" csv={{ name: 'sitemaps-read-by-google', head: ['Sitemap address', 'Pages submitted', 'Errors', 'Warnings', 'Last read by Google'], row: r => [abs(r.path, d.website), r.submitted, r.errors, r.warnings, r.last_read || ''] }} data={s.sitemaps.sitemaps} by={[r => r.path, r => r.submitted, r => r.errors, r => r.warnings, r => (r.last_read ? Date.parse(r.last_read) : null)]} row={m => <tr key={m.path}><td className="px-3 py-2"><Path p={m.path} /></td><td className="px-3 py-2 tabular-nums">{m.submitted}</td><td className={`px-3 py-2 tabular-nums ${m.errors ? 'text-red-600 font-semibold' : ''}`}>{m.errors}</td><td className={`px-3 py-2 tabular-nums ${m.warnings ? 'text-amber-700 font-semibold' : ''}`}>{m.warnings}</td><td className="px-3 py-2">{m.last_read ? new Date(m.last_read).toLocaleDateString('en-GB') : 'Not read yet'}</td></tr>}></Table> : <p className="text-13 text-amber-800">{s.sitemaps.message || 'Google has no sitemap on record for this site. Submit your sitemap.xml in Search Console (Indexing, Sitemaps) so Google reads it, then refresh here.'}</p>)}
      </Section>
    </div>
  );
  return (
    <div className="space-y-4">
      <Section wide title="Which pages Google indexed, and why not" subtitle="Google's own reason for each page it was asked about" part={ix} why="Pages are checked from Page Indexing. Press Check there to refresh Google's answers.">
        {ix.state === 'ok' && (ix.total === 0 ? <p className="text-13 text-slate-500">{ix.message}</p> : <>
          <div className="flex flex-wrap gap-2 mb-3">
            <Badge tone="green">{ix.states.indexed || 0} indexed</Badge><Badge tone="amber">{ix.states.not_indexed || 0} not indexed</Badge>{ix.states.blocked ? <Badge tone="red">{ix.states.blocked} blocked</Badge> : null}{ix.unchecked ? <Badge tone="gray">{ix.unchecked} not asked yet</Badge> : null}
          </div>
          <Table head={['Google says', 'Pages', 'Example', 'Actions']} empty="Google has not been asked about any page yet." csv={{ name: 'google-indexing-reasons', head: ['Google says', 'Pages', 'Example page address'], row: r => [r.reason, r.pages, r.example ? abs(r.example, d.website) : ''] }} size={10} data={ix.reasons} by={[r => r.reason, r => r.pages, r => r.example, null]} init={{ key: 1, dir: 'desc' }} row={r => { const good = /indexed|shows in google|submitted and indexed/i.test(r.reason) && !/not indexed|currently not/i.test(r.reason); const tot = Math.max(1, ix.total || 0); return <tr key={r.reason} className="hover:bg-slate-50"><td className="px-3 py-2 text-slate-900"><span className="inline-flex items-start gap-2"><span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${good ? 'bg-emerald-500' : 'bg-amber-500'}`} aria-hidden="true" /><span>{r.reason}<span className="block text-11.5 text-slate-500">{good ? 'Fine: nothing to do' : 'Google did not index these: open one and Check it'}</span></span></span></td><td className="px-3 py-2 tabular-nums"><span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-16 rounded-full bg-slate-100 sm:block"><span className={`block h-1.5 rounded-full ${good ? 'bg-emerald-400' : 'bg-amber-400'}`} style={{ width: `${Math.max(4, (r.pages / tot) * 100)}%` }} /></span><b>{r.pages}</b><span className="text-11.5 text-slate-400">{Math.round((r.pages / tot) * 100)}%</span></span></td><td className="px-3 py-2">{r.example ? <Path p={r.example} site={d.website} /> : '—'}</td><td className={ACT_TD}>{r.example ? <PageActions url={r.example} /> : null}</td></tr>; }}></Table></>)}
      </Section>
      <Section title="Rich results Google found" subtitle="Structured data Google itself detected on your busiest pages" part={s.rich_results}>
        {s.rich_results.state === 'ok' && (() => { const pg = [...new Map((s.rich_results.pages || []).map(x => [x.url, x])).values()]; const withR = pg.filter(x => (x.types || []).length).length, bad = pg.filter(x => (x.types || []).some(t => t.errors || t.warnings)).length;
          return (<>
            <div className="mb-3 flex flex-wrap gap-2"><Badge tone="gray">{pg.length} pages checked</Badge><Badge tone={withR ? 'green' : 'amber'}>{withR} with rich results</Badge>{bad ? <Badge tone="red">{bad} with problems</Badge> : null}</div>
            {!withR && pg.length > 0 && <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-900 ring-1 ring-inset ring-amber-200">Google found no structured data on these pages. Adding it (Organization, LocalBusiness, FAQ, Service) can earn richer listings in search. Plan it in the Growth plan.</p>}
          <Table size={10} head={['Page', 'Status', 'Google found', 'What to add', 'Problems', 'Actions']} empty="" csv={{ name: 'rich-results-found', head: ['Page address', 'Status', 'Rich result types found', 'Errors', 'Warnings', 'Messages'], row: p => [abs(p.url, d.website), richState(p)[0], (p.types || []).map(t => t.type).join('; '), (p.types || []).reduce((n, x) => n + (x.errors || 0), 0), (p.types || []).reduce((n, x) => n + (x.warnings || 0), 0), (p.types || []).map(t => t.message).filter(Boolean).join('; ')] }} data={pg} init={{ key: 1, dir: 'desc' }} by={[r => r.url, r => richState(r)[2], r => (r.types || []).length, null, r => (r.types || []).reduce((n, x) => n + (x.errors || 0) + (x.warnings || 0), 0), null]} row={p => { const [w, tone] = richState(p); const need = richNeed(p); return (
            <tr key={p.url} className="hover:bg-slate-50"><td className="px-3 py-2"><Path p={p.url} site={d.website} /></td>
              <td className="px-3 py-2 whitespace-nowrap"><Badge tone={tone}>{w}</Badge></td>
              <td className="px-3 py-2">{p.error ? <span className="text-slate-500">{p.error}</span> : (p.types || []).length ? <div className="flex flex-wrap gap-1">{p.types.map(t => <Badge key={t.type} tone={t.errors ? 'red' : t.warnings ? 'amber' : 'green'}>{t.type}</Badge>)}</div> : <span className="text-slate-400">None</span>}</td>
              <td className="px-3 py-2 text-12.5 text-slate-600">{need || <span className="text-slate-300">—</span>}</td>
              <td className="px-3 py-2 text-12.5">{(p.types || []).filter(t => t.errors || t.warnings).map(t => <div key={t.type} className="text-red-700">{t.type}: {t.errors} errors, {t.warnings} warnings{t.message ? ` (${t.message})` : ''}</div>)}{!(p.types || []).some(t => t.errors || t.warnings) && <span className="text-slate-300">—</span>}</td>
              <td className={ACT_TD}><PageActions url={p.url} /></td></tr>); }}></Table></>); })()}
      </Section>
    </div>
  );
}


/** One device's speed: a score ring (test only) and each Core Web Vital with its rating, the limit for "good", what it means and what to do. */
const VITALS = {
  lcp: ['Largest Contentful Paint', 'Good: 2.5 s or less', 'How long the main content takes to appear.', 'Compress and resize the big hero image, serve it in WebP, and use caching or a CDN.'],
  inp: ['Interaction to Next Paint', 'Good: 200 ms or less', 'How fast the page reacts to a tap or click.', 'Remove heavy scripts and chat or tracking widgets that run on every page.'],
  cls: ['Layout Shift', 'Good: 0.1 or less', 'How much the page jumps around while loading.', 'Give images, videos and banners a fixed width and height.'],
  tbt: ['Total Blocking Time', 'Good: 200 ms or less', 'How long the page is frozen by scripts while loading (a test stand-in for interaction).', 'Defer or remove unused JavaScript; load plugins only on the pages that need them.'],
};
const RING = { GOOD: '#059669', NEEDS_IMPROVEMENT: '#d97706', POOR: '#dc2626' };
function SpeedCard({ dev, score, items, note }) {
  const scoreCol = score == null ? '#94a3b8' : score >= 90 ? '#059669' : score >= 50 ? '#d97706' : '#dc2626';
  const r = 26, c = 2 * Math.PI * r;
  const bad = items.filter(([, m]) => m && m.rating && m.rating !== 'GOOD');
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex items-center gap-3">
        {score != null && <svg width="64" height="64" viewBox="0 0 64 64" role="img" aria-label={`Speed score ${score} of 100`}><circle cx="32" cy="32" r={r} fill="none" stroke="#e5e7eb" strokeWidth="7" /><circle cx="32" cy="32" r={r} fill="none" stroke={scoreCol} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(c * score) / 100} ${c}`} transform="rotate(-90 32 32)" /><text x="32" y="37" textAnchor="middle" fontSize="16" fontWeight="700" fill={scoreCol}>{score}</text></svg>}
        <div className="min-w-0"><div className="text-15 font-semibold capitalize text-slate-900">{dev}</div><div className="text-12 text-slate-500">{note || (bad.length ? `${bad.length} of ${items.length} measures to improve` : 'All measures are good')}</div></div>
        <Badge tone={bad.length ? (bad.some(([, m]) => m.rating === 'POOR') ? 'red' : 'amber') : 'green'}>{bad.length ? (bad.some(([, m]) => m.rating === 'POOR') ? 'Needs work' : 'Almost') : 'Good'}</Badge>
      </div>
      <ul className="mt-3 space-y-2">
        {items.map(([k, m]) => { const v = VITALS[k]; const [w, tone] = RATING[m?.rating] || ['Not measured', 'gray']; return (
          <li key={k} className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-100">
            <div className="flex items-center justify-between gap-2"><span className="text-13 font-semibold text-slate-800">{v[0]}</span><span className="inline-flex items-center gap-2"><span className="text-14 font-bold tabular-nums" style={{ color: RING[m?.rating] || '#64748b' }}>{m ? (m.display || m.p75 || m.value) : '—'}</span><Badge tone={tone}>{w}</Badge></span></div>
            <div className="text-11.5 text-slate-500">{v[2]} <span className="text-slate-400">· {v[1]}</span></div>
            {m?.rating && m.rating !== 'GOOD' && <div className="mt-1 text-12 text-amber-900"><b>Fix:</b> {v[3]}</div>}
          </li>); })}
      </ul>
    </div>
  );
}

function Speed({ b }) {
  const r = useApi(`/businesses/${b.id}/search-insights/speed`);
  usePoll(() => r.reload(true), Boolean(r.data?.refreshing), 4000);
  const snap = r.data;
  const data = snap?.data;
  const refreshSpeed = async () => { await api(`/businesses/${b.id}/search-insights/refresh?kind=speed`, { method: 'POST' }); await r.reload(true); };
  const cell = (m) => { if (!m) return <span className="text-slate-400">—</span>; const [w, tone] = RATING[m.rating] || ['—', 'gray']; return <span className="inline-flex items-center gap-1.5"><Badge tone={tone}>{w}</Badge><span className="text-12 text-slate-500 tabular-nums">{m.p75 ?? ''}</span></span>; };
  return (
    <Card title="Speed for real visitors" subtitle="Core Web Vitals from real Chrome users (28 days), not a single test" action={<Freshness snap={snap} onRefresh={refreshSpeed} />}>
      {snap && !data && <p className="text-13 text-slate-500">{snap.refreshing ? "Reading Google's speed data for the first time (about a minute). It appears here by itself." : snap.error || 'No speed data yet.'}</p>}
      {r.error && <ErrorNote>{r.error.message}</ErrorNote>}
      {data?.state === 'error' && <p className="text-13 text-amber-800">{data.message}</p>}
      {data?.state === 'ok' && (data.message ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3 rounded-lg bg-sky-50 px-4 py-3 text-13 text-sky-900 ring-1 ring-inset ring-sky-200"><span className="mt-0.5 font-bold">i</span><p>{data.message} This is normal for a site with little traffic: Google only publishes real-visitor figures once enough Chrome users have loaded the site. Below is a lab test instead.</p></div>
          <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">Lab test (not real visitors)</div>
          <div className="grid gap-3 md:grid-cols-2">{['mobile', 'desktop'].map(dev => { const l = data[dev]?.lab || {}; return <SpeedCard key={dev} dev={dev} score={l.score ?? null} items={[['lcp', l.lcp], ['cls', l.cls], ['tbt', l.tbt]]} />; })}</div>
          <div className="rounded-lg bg-slate-50 ring-1 ring-slate-200 px-4 py-3 text-12.5 text-slate-700"><b>What to do:</b> keep the test scores in the green, and bring more real visitors to the site (Google ranking, your Business Profile, posts). Once enough Chrome users visit over 28 days, the real figures appear here by themselves. You can also measure your own visitors' speed in Google Analytics once it measures this site.</div>
        </div>) : (
        <div className="grid gap-3 md:grid-cols-2">{['mobile', 'desktop'].map(dev => { const m = data[dev].page || data[dev].site; return <SpeedCard key={dev} dev={dev} score={null} items={[['lcp', m?.lcp], ['inp', m?.inp], ['cls', m?.cls]]} note={!data[dev].page && data[dev].site ? 'Whole site, real visitors' : 'This page, real visitors'} />; })}</div>))}
    </Card>
  );
}

function Analytics({ d, show }) {
  const a = d.analytics;
  const [lp, setLp] = useState('organic'); // landing pages: organic | sources
  if (a.state !== 'ok') return <Gate part={a} name="Google Analytics 4" />;
  const eng = (r) => <><td className="px-3 py-2 tabular-nums">{num(r.sessions)}</td><td className="px-3 py-2 tabular-nums"><span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-12 rounded-full bg-slate-100 sm:block"><span className={`block h-1.5 rounded-full ${r.engagement_rate >= 60 ? 'bg-emerald-500' : r.engagement_rate >= 40 ? 'bg-amber-400' : 'bg-red-400'}`} style={{ width: `${Math.min(100, r.engagement_rate)}%` }} /></span>{r.engagement_rate}%</span></td><td className="px-3 py-2 tabular-nums text-slate-500">{r.bounce_rate}%</td><td className="px-3 py-2 tabular-nums">{secs(r.avg_engagement_seconds)}</td><td className="px-3 py-2 tabular-nums">{num(r.key_events)}</td></>;
  const H = ['Sessions', 'Engaged', 'Bounce', 'Time per visit', 'Key events'];
  // Search Console's numbers for the same pages, so one row shows what Google sent and what the visitors then did
  const pathKey = (u) => { try { const x = new URL(u, 'https://x.invalid'); return (x.pathname || '/') + (x.search || ''); } catch { return u || '/'; } };
  const gsc = new Map(((d.search_console?.overview?.pages) || []).map(p => [pathKey(p.page), p]));
  const pk = d.search_console?.page_keywords || {};
  const lpRows = a.landing_pages.rows.map(r => { const g = gsc.get(r.path); return { ...r, kw: pk[r.path]?.now ?? null, kwPrev: pk[r.path]?.prev ?? null, clicks: g ? g.clicks : null, impressions: g ? g.impressions : null, position: g ? g.position : null, share: a.totals.sessions ? Math.round(r.sessions * 1000 / a.totals.sessions) / 10 : 0 }; });
  const dash = <span className="text-slate-300">—</span>;
  // the same rule the server uses for "visitors arrive but do not engage": a busy page whose visits are short or never convert
  const flagOf = (r) => { if (r.sessions < 20) return dash; const w = []; if (r.engagement_rate < 40) w.push('Low engagement'); if (r.sessions >= 50 && r.key_events === 0) w.push('No conversion'); return w.length ? <span title="The ranking works, the page does not: check that it answers the search, and put a clear call to action near the top." className="inline-flex flex-wrap gap-1">{w.map(x => <Badge key={x} tone="amber">{x}</Badge>)}</span> : <span className="text-12 text-emerald-700">Good</span>; };
  const errNote = (
    Object.keys(a.errors || {}).length > 0 && <p className="text-12 text-amber-800">Google refused {Object.keys(a.errors).length} report(s): {Object.values(a.errors)[0]}</p>
  );
  if (show === 'overview') return (
    <div className="space-y-4">
      <p className="text-12.5 text-slate-500">Analytics 4 · <b className="text-slate-700">{a.property_name || a.property}</b> · last {a.period.days} days to {a.period.end}</p>
      <VisitorsOverview a={a} />
    </div>
  );
  const T = a.totals, TP = T.previous;
  const strip = [
    ['Users', num(T.users), T.users, TP?.users], ['New users', num(T.new_users), T.new_users, TP?.new_users], ['Sessions', num(T.sessions), T.sessions, TP?.sessions],
    ['Engaged sessions', num(T.engaged_sessions), T.engaged_sessions, TP?.engaged_sessions], ['Avg. engagement time', secs(T.avg_engagement_seconds), T.avg_engagement_seconds, TP?.avg_engagement_seconds],
    ['Engagement rate', `${T.engagement_rate}%`, T.engagement_rate, TP?.engagement_rate, true], ['Conversions', num(T.key_events), T.key_events, TP?.key_events],
  ];
  if (show === 'landing') return (
    <div className="space-y-4">
      <Card title="Organic search traffic" subtitle={`Visitors measured by Google Analytics 4, ${a.period.start} to ${a.period.end}, against the ${a.period.days} days before`}>
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4 xl:grid-cols-7">{strip.map(([l, v, now, prev, ab]) => <div key={l} className="min-w-0 border-slate-200 xl:border-l xl:pl-4 first:xl:border-l-0 first:xl:pl-0"><div className="text-12.5 text-slate-600">{l}</div><div className="mt-0.5 flex items-baseline gap-1.5"><span className="text-22 font-bold leading-tight tabular-nums text-slate-900">{v}</span><Chg now={now} prev={prev} abs={ab} /></div></div>)}</div>
        <p className="mt-2 text-11.5 text-slate-400">Totals are for the whole site; the change is against the previous {a.period.days} days.</p>
      </Card>
      <Section title="Landing pages" subtitle="Where visitors arrive, and what they do next" part={{ state: 'ok' }} why={lp === 'organic' ? 'Engaged = a visit longer than 10 seconds, with a key event or 2+ pages. Bounce is the opposite.' : undefined}>
        <div className="mb-2"><Segmented size="sm" label="Landing pages" value={lp} onChange={setLp} options={[['organic', 'From Google search: do they engage?'], ['sources', "Where each page's visitors come from"]]} /></div>
        {lp === 'organic' ? (<>
        <Table head={['Landing page', 'Keywords', 'Google clicks', 'Position', 'Users', 'New users', 'Sessions', 'Engaged sessions', 'Time per visit', 'Engaged', 'Conversions', 'Check', 'Actions']} empty="No organic landing-page visits were recorded in this period." init={{ key: 6, dir: 'desc' }} csv={{ name: 'organic-landing-pages', head: ['Landing page address', 'Keywords in Google', 'Keywords before', 'Google clicks', 'Impressions', 'Average position', 'Users', 'New users', 'Sessions', 'Sessions before', 'Share of all sessions (%)', 'Engaged sessions', 'Time per visit (seconds)', 'Engaged visits (%)', 'Key events'], row: r => [abs(r.path, d.website), r.kw ?? '', r.kwPrev ?? '', r.clicks ?? '', r.impressions ?? '', r.position ?? '', r.users, r.new_users, r.sessions, r.previous?.sessions ?? '', r.share, r.engaged_sessions, r.avg_engagement_seconds, r.engagement_rate, r.key_events] }} data={lpRows} by={[r => r.path, r => r.kw, r => r.clicks, r => r.position, r => r.users, r => r.new_users, r => r.sessions, r => r.engaged_sessions, r => r.avg_engagement_seconds, r => r.engagement_rate, r => r.key_events, null, null]} row={r => { const pv = r.previous; return <tr key={r.path} className="hover:bg-slate-50"><td className="px-3 py-2"><Path p={r.path} site={d.website} /></td><td className="px-3 py-2 tabular-nums">{r.kw == null ? dash : <><div>{num(r.kw)}</div><Chg now={r.kw} prev={r.kwPrev} /></>}</td><td className="px-3 py-2 tabular-nums">{r.clicks == null ? dash : num(r.clicks)}</td><td className="px-3 py-2 tabular-nums">{r.position == null ? dash : r.position}</td><td className="px-3 py-2 tabular-nums"><div>{num(r.users)}</div><Chg now={r.users} prev={pv?.users} /></td><td className="px-3 py-2 tabular-nums"><div>{num(r.new_users)}</div><Chg now={r.new_users} prev={pv?.new_users} /></td><td className="px-3 py-2 tabular-nums"><div>{num(r.sessions)} <span className="text-11.5 font-normal text-slate-400">{r.share}%</span></div><Chg now={r.sessions} prev={pv?.sessions} /></td><td className="px-3 py-2 tabular-nums"><div>{num(r.engaged_sessions)}</div><Chg now={r.engaged_sessions} prev={pv?.engaged_sessions} /></td><td className="px-3 py-2 tabular-nums"><div>{secs(r.avg_engagement_seconds)}</div><Chg now={r.avg_engagement_seconds} prev={pv?.avg_engagement_seconds} /></td><td className="px-3 py-2 tabular-nums"><div>{r.engagement_rate}%</div><Chg now={r.engagement_rate} prev={pv?.engagement_rate} abs /></td><td className="px-3 py-2 tabular-nums"><div>{num(r.key_events)}</div><Chg now={r.key_events} prev={pv?.key_events} /></td><td className="px-3 py-2">{flagOf(r)}</td><td className={ACT_TD}><PageActions url={r.path} /></td></tr>; }}></Table>
      </>) : (<>
        <Table head={['Landing page', 'Sessions', 'Channels']} empty="No visits were recorded." csv={{ name: 'landing-page-traffic-sources', head: ['Landing page address', 'Sessions', 'Channels (share of visits)'], row: r => [abs(r.path, d.website), r.total, r.channels.map(x => `${x.channel} ${x.share}%`).join('; ')] }} data={a.landing_channels.rows} by={[r => r.path, r => r.total, null]} row={r => <tr key={r.path}><td className="px-3 py-2"><Path p={r.path} site={d.website} /></td><td className="px-3 py-2 tabular-nums">{num(r.total)}</td><td className="px-3 py-2"><div className="flex flex-wrap gap-1.5">{r.channels.map(c => <span key={c.channel} className="px-2 py-0.5 rounded-full bg-slate-100 text-12 text-slate-700">{c.channel} <b className="tabular-nums">{c.share}%</b></span>)}</div></td></tr>}></Table>
      </>)}
      </Section>
    </div>
  );
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Section title="Cities" subtitle="Where engaged visitors are" part={{ state: 'ok' }}>
          <Table head={['City', ...H]} empty="No city data." csv={{ name: 'visitor-cities', head: ['City', 'Sessions', 'Engaged visits (%)', 'Bounce (%)', 'Time per visit (seconds)', 'Key events'], row: r => [r.city, r.sessions, r.engagement_rate, r.bounce_rate, r.avg_engagement_seconds, r.key_events] }} data={a.cities.rows} by={[r => r.city, r => r.sessions, r => r.engagement_rate, r => r.bounce_rate, r => r.avg_engagement_seconds, r => r.key_events]} row={r => <tr key={r.city}><td className="px-3 py-2 font-medium">{r.city}</td>{eng(r)}</tr>}></Table>
        </Section>
        <div className="space-y-4">
        <Section title="Conversions and actions" subtitle="Key events your property counts, and other events visitors trigger" part={{ state: 'ok' }}>
          {a.events.message && <p className="text-13 text-amber-800 bg-amber-50 rounded px-3 py-2 mb-2">{a.events.message}</p>}
          {a.events.key.length > 0 && <Table head={['Key event', 'Times']} empty="" csv={{ name: 'key-events', head: ['Key event', 'Times'], row: r => [r.event, r.count] }} data={a.events.key} by={[r => r.event, r => r.count]} row={e => <tr key={e.event}><td className="px-3 py-2 font-medium">{e.event}</td><td className="px-3 py-2 tabular-nums">{num(e.count)}</td></tr>}></Table>}
          {a.events.other.length > 0 && <div className="mt-3"><div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Other events (not marked as key)</div><div className="flex flex-wrap gap-1.5">{a.events.other.map(e => <span key={e.event} className="px-2.5 py-1 rounded-full bg-slate-100 text-12.5 text-slate-800">{e.event} <b className="tabular-nums">{num(e.count)}</b></span>)}</div></div>}
        </Section>
        <Section title="New and returning visitors" subtitle="Whether visitors come back" part={{ state: 'ok' }}>
          <Table head={['Visitors', 'People', 'Engaged', 'Key events']} empty="No data.">
            {a.returning.rows.map(r => <tr key={r.kind}><td className="px-3 py-2 font-medium capitalize">{r.kind}</td><td className="px-3 py-2 tabular-nums">{num(r.users)}</td><td className="px-3 py-2 tabular-nums">{r.engagement_rate}%</td><td className="px-3 py-2 tabular-nums">{num(r.key_events)}</td></tr>)}
          </Table>
        </Section>
        <Section title="Phones against computers" subtitle="How each device engages and converts" part={{ state: 'ok' }}>
          <Table head={['Device', ...H]} empty="No data.">{a.devices.rows.map(r => <tr key={r.device}><td className="px-3 py-2 font-medium capitalize">{r.device}</td>{eng(r)}</tr>)}</Table>
        </Section>
        </div>
      </div>
      {errNote}
    </div>
  );
}


function Together({ d, show }) {

  const j = d.joined || {};
  const ch = j.changes;
  const none = (p) => p && p.state !== 'ok';
  const gaps = j.engagement_gaps?.rows || [];
  const z = j.zombies;
  // while the 14 days after the changes are still running, show how far along they are
  const dates = (ch?.message || '').match(/\d{4}-\d{2}-\d{2}/g) || [];
  const day = 86400000, from = dates[0] && Date.parse(dates[0]), ready = dates[1] && Date.parse(dates[1]);
  const prog = from && ready ? Math.max(0, Math.min(100, Math.round(((Date.now() - from) / (ready - from)) * 100))) : null;
  const left = ready ? Math.max(0, Math.ceil((ready - Date.now()) / day)) : null;
  const lead = (n, label, sub, tone) => <div className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 ring-1 ring-inset ring-slate-200"><div className={`text-24 font-bold leading-none tabular-nums ${tone}`}>{n}</div><div className="min-w-0 text-12.5 leading-tight text-slate-700">{label}<div className="truncate text-11.5 text-slate-500">{sub}</div></div></div>;
  if (show === 'lead') return (
      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
        {lead(gaps.length, 'Pages visitors leave or ignore', gaps.length ? 'organic visits, weak result' : 'none: visitors engage', gaps.length ? 'text-amber-700' : 'text-emerald-700')}
        {lead(z?.state === 'ok' ? z.count : '—', 'Indexed but unseen pages', z?.state === 'ok' ? `of ${z.of} indexed pages` : 'not read', z?.state === 'ok' && z.count ? 'text-amber-700' : 'text-emerald-700')}
      </div>
  );
  if (show === 'changes') return (
    <div className="space-y-4">
        <Section title="Did the AI changes move clicks?" subtitle="How it works: clicks in the 14 days before the latest applied changes, against the 14 days after. Google's data lags two days, so the result needs 16 days." part={ch && { state: 'ok' }}>
          {ch?.state === 'ok' ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[['Before', ch.before], ['After', ch.after]].map(([l, x]) => <div key={l} className="rounded-lg p-3 ring-1 ring-slate-200"><div className="text-12 text-slate-500">{l}</div><div className="text-22 font-bold tabular-nums">{num(x.clicks)} clicks</div><div className="text-12 text-slate-500">{num(x.impressions)} impressions · position {x.position ?? '—'}</div></div>)}
              <div className="rounded-lg p-3 ring-1 ring-slate-200"><div className="text-12 text-slate-500">Change in clicks</div><div className={`text-22 font-bold tabular-nums ${(ch.change.clicks || 0) >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>{ch.change.clicks == null ? '—' : `${ch.change.clicks > 0 ? '+' : ''}${ch.change.clicks}%`}</div><div className="text-12 text-slate-500">{ch.note}</div></div>
              <p className="text-12 text-slate-500 sm:col-span-3">{ch.batch} changes applied on {ch.anchor}.</p>
            </div>) : (
            <div>
              <p className="text-13 text-slate-700">{ch?.message}</p>
              {prog != null && <div className="mt-3"><div className="mb-1 flex justify-between text-12 text-slate-500"><span>Applied {dates[0]}</span><span>Result ready {dates[1]}{left != null ? ` · ${left} day${left === 1 ? '' : 's'} to go` : ''}</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-2 rounded-full bg-indigo-500" style={{ width: `${prog}%` }} /></div></div>}
              <p className="mt-3 rounded-lg bg-sky-50 px-3 py-2 text-12 text-sky-900 ring-1 ring-inset ring-sky-200">Google reports its numbers two days late, and a fair comparison needs 14 days after the change. Check back on the ready date.</p>
            </div>)}
        </Section>
    </div>
  );
  return (
    <div className="space-y-4">
        <Section title="Indexed but unseen pages" subtitle="How it works: pages Google has indexed that got no impressions in 90 days and no Analytics visits. Merge, improve or remove them." part={none(z) ? z : { state: 'ok' }} why={z?.basis}>
          {z?.state === 'ok' && (z.count === 0
            ? <div className="flex items-start gap-3 rounded-lg bg-emerald-50 px-4 py-3 ring-1 ring-inset ring-emerald-200"><span className="text-20 font-bold text-emerald-700">0</span><p className="text-13 text-emerald-900">of {z.of} indexed pages are unseen. Every indexed page shows in search results, so there is nothing to merge or remove.</p></div>
            : <>
              <p className="mb-2 text-13 text-slate-600"><b>{z.count}</b> of {z.of} indexed pages. {z.fix}</p>
              <Table size={10} head={['Page', 'Last crawled by Google', 'Actions']} empty="" csv={{ name: 'indexed-but-unseen-pages', head: ['Page address', 'Last crawled by Google'], row: r => [abs(r.url, d.website), r.last_crawl || ''] }} data={z.rows} by={[r => r.url, r => (r.last_crawl ? Date.parse(r.last_crawl) : null), null]} row={r => <tr key={r.url} className="hover:bg-slate-50"><td className="px-3 py-2"><Path p={r.url} /></td><td className="px-3 py-2">{r.last_crawl ? new Date(r.last_crawl).toLocaleDateString('en-GB') : '—'}</td><td className={ACT_TD}><PageActions url={r.url} /></td></tr>}></Table></>)}
        </Section>
    </div>
  );
}


/** Where each signal can be seen, and what the software shows instead. */
const NA_HELP = (item) => {
  const t = String(item || '').toLowerCase();
  if (/manual|security/.test(t)) return { open: ['Open in Search Console', 'https://search.google.com/search-console/manual-actions'], instead: ['Page indexing and robots checks', '/search-insights?tab=files'], tone: 'bg-red-50 text-red-700', tag: 'Security' };
  if (/backlink|links report/.test(t)) return { open: ['Open in Search Console', 'https://search.google.com/search-console/links'], instead: ['Backlink Audit: found with our own bot', '/backlink-audit'], tone: 'bg-violet-50 text-violet-700', tag: 'Links' };
  if (/funnel|cohort|retention/.test(t)) return { open: ['Open Analytics Explore', 'https://analytics.google.com/'], instead: ['New against returning visitors', '/search-insights?tab=analytics'], tone: 'bg-sky-50 text-sky-700', tag: 'Visitors' };
  return { open: ['Open Analytics', 'https://analytics.google.com/'], instead: null, tone: 'bg-amber-50 text-amber-800', tag: 'Modeling' };
};

function NotAvailable({ d }) {
  const list = d.not_available || [];
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="flex w-full cursor-pointer items-center justify-between rounded-xl bg-white px-4 py-3 text-left ring-1 ring-slate-200 hover:bg-slate-50"><span className="text-13 font-semibold text-slate-800">{list.length} signals Google shows only in its own screens</span><span className="text-12.5 font-semibold text-indigo-700">Show where to find them</span></button>;
  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 rounded-xl bg-sky-50 px-4 py-3 ring-1 ring-inset ring-sky-200">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-sky-600 text-12 font-bold text-white">i</span>
        <p className="text-13 text-sky-900"><b>{list.length} signals</b> are real and useful, but Google shows them only in its own screens, never through an API. This software cannot read them, so it does not guess. Open each one where it lives; where we have a substitute it is listed.</p>
      </div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {list.map((n) => { const h = NA_HELP(n.item); return (
          <div key={n.item} className="flex flex-col rounded-xl bg-white p-4 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-0.5 text-11.5 font-semibold ${h.tone}`}>{h.tag}</span><span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-11.5 font-semibold text-slate-600">Not in any API</span></div>
            <div className="mt-2 text-15 font-semibold text-slate-900">{n.item}</div>
            <p className="mt-1 flex-1 text-12.5 leading-relaxed text-slate-600">{n.why}</p>
            <dl className="mt-3 space-y-1.5 text-12.5">
              <div className="flex gap-2"><dt className="w-20 shrink-0 font-semibold text-slate-700">Where</dt><dd className="text-slate-600">{n.where}</dd></div>
              {h.instead && <div className="flex gap-2"><dt className="w-20 shrink-0 font-semibold text-slate-700">Instead</dt><dd><Link to={h.instead[1]} className="font-semibold text-indigo-700 hover:underline">{h.instead[0]}</Link></dd></div>}
            </dl>
            <div className="mt-3"><a href={h.open[1]} target="_blank" rel="noreferrer noopener" className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-12.5 font-semibold text-slate-700 hover:bg-slate-50">{h.open[0]}<ExternalLink size={12} /></a></div>
          </div>); })}
      </div>
    </div>
  );
}

/** The llmstxt.org format, checked on the text as it is edited: the first line is the title, then a short summary, then link lists. */
function llmsChecks(text, file) {
  const lines = (text || '').split('\n');
  const first = lines.find(l => l.trim());
  const links = lines.filter(l => /^\s*[-*]\s+\[[^\]]+\]\([^)\s]+\)/.test(l));
  const bad = links.filter(l => !/\]\(https?:\/\//.test(l));
  const checks = [
    [Boolean(first && /^# \S/.test(first)), 'The first line is a title (# Name): the one thing the format requires'],
    [lines.filter(l => /^# \S/.test(l)).length === 1 || file === 'llms-full.txt', 'Exactly one # title'],
    [lines.some(l => l.startsWith('>')), 'A short summary in a quote line (> what the site is)'],
    [!/<\/?[a-z][^>]*>/i.test(text || ''), 'Plain Markdown: no HTML tags'],
  ];
  if (file === 'llms.txt') checks.push([lines.some(l => /^## \S/.test(l)), 'Sections with ## headings'], [links.length > 0, `Links as - [Name](https://…): ${links.length} found`], [!bad.length, 'Every link is a full web address']);
  else checks.push([lines.some(l => /^Source: https?:\/\//.test(l)), 'Each page names its Source address']);
  checks.push([(text || '').length < 200000, 'Under 200,000 characters']);
  return checks;
}

/** Writes llms.txt and llms-full.txt from what the software knows about the business and its pages, to review, edit, download and upload to the site's root. */
function LlmsMaker({ b, missing }) {
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [file, setFile] = useState('llms.txt');
  const [text, setText] = useState({});
  const [copied, setCopied] = useState(false);
  const make = async () => {
    setBusy(true); setErr('');
    try { const r = await api(`/businesses/${b.id}/search-insights/llms`, { method: 'POST', timeout: 120000 }); setRes(r); setText({ 'llms.txt': r.llms_txt, 'llms-full.txt': r.llms_full_txt }); }
    catch (e) { setErr(e.message || 'The files could not be written.'); } finally { setBusy(false); }
  };
  const download = () => downloadFile(file, text[file] || '', 'text/plain');
  const copy = async () => { try { await navigator.clipboard.writeText(text[file]); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the text is in the box */ } };
  return (
    <div className="rounded-xl ring-1 ring-indigo-200 bg-indigo-50/40 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">{missing ? 'Create the files for your site' : 'Create fresh files'}</div><div className="text-12.5 text-slate-600">Written from your business profile, business summary and what each page of the site says. Nothing is invented, and nothing is published: you review and download.</div></div>
        <Button variant="primary" size="sm" icon={ClipboardCheck} busy={busy} onClick={make}>{res ? 'Write again' : 'Create llms.txt and llms-full.txt'}</Button>
      </div>
      {err && <p className="mt-2 text-13 text-red-600" role="alert">{err}</p>}
      {res && (
        <div className="mt-3 space-y-3">
          {res.notes.map(n => <p key={n} className="text-12.5 text-amber-900 bg-amber-50 rounded px-3 py-1.5">{n}</p>)}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex gap-0.5 p-0.5 bg-slate-100 rounded-lg">{['llms.txt', 'llms-full.txt'].map(f => <button key={f} type="button" onClick={() => setFile(f)} className={TAB_CLS(file === f)}>{f}</button>)}</div>
            <span className="text-12 text-slate-500">{(text[file] || '').length.toLocaleString('en-IN')} characters · {res.pages.length} pages · you can edit the text</span>
            <span className="ml-auto flex gap-2"><Button size="sm" variant="secondary" icon={copied ? Check : Plus} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button><Button size="sm" variant="primary" icon={Download} onClick={download} title="Download the text as you have edited it, to upload to the root of your site">Download {file}</Button></span>
          </div>
          <textarea value={text[file] || ''} onChange={e => setText(v => ({ ...v, [file]: e.target.value }))} spellCheck={false} aria-label={file} className="w-full h-72 rounded-lg ring-1 ring-slate-300 bg-white p-3 text-12.5 font-mono focus:outline-none focus:ring-2 focus:ring-indigo-400" />
          <div className="rounded-lg bg-white ring-1 ring-slate-200 px-4 py-3">
            <div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Format check (llmstxt.org), live as you edit</div>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1">{llmsChecks(text[file], file).map(([ok, label]) => <li key={label} className="text-12.5 flex items-center gap-2"><Badge tone={ok ? 'green' : 'red'}>{ok ? 'OK' : 'Fix'}</Badge>{label}</li>)}</ul>
            <p className="mt-2 text-12 text-slate-600">Before you upload, you can also run the file through an outside checker such as <a className="text-indigo-700 hover:underline" href="https://llmstxtvalidator.dev" target="_blank" rel="noreferrer">llmstxtvalidator.dev</a>, <a className="text-indigo-700 hover:underline" href="https://www.seoptimer.com/llms-txt-validator" target="_blank" rel="noreferrer">SEOptimer</a> or <a className="text-indigo-700 hover:underline" href="https://www.rankability.com/tools/llms-txt-checker" target="_blank" rel="noreferrer">Rankability</a>. Most of them read the file from your live site, so upload it first, or paste the text where they allow it. There is no official approval: the format is a proposal at <a className="text-indigo-700 hover:underline" href="https://llmstxt.org" target="_blank" rel="noreferrer">llmstxt.org</a>.</p>
          </div>
          <div className="text-12.5 text-slate-700 rounded-lg bg-white ring-1 ring-slate-200 px-4 py-3"><b>To put it on your site:</b> upload the file to the root of your website so it opens at <span className="font-mono">{res.upload_to.replace('llms.txt', file)}</span> (the same folder as robots.txt). Then press Read again above to check it.</div>
        </div>)}
    </div>
  );
}

/** The site's own files, read live: the sitemap against the pages the audits found, robots.txt, and the llms.txt files for AI assistants. */
function SiteFiles({ b }) {
  const r = useApi(`/businesses/${b.id}/search-insights/site-files`);
  usePoll(() => r.reload(true), Boolean(r.data?.refreshing), 4000);
  const [copied, setCopied] = useState(false);
  const [mf, setMf] = useState('add'); // which missing pages: add | skip
  if (r.error && !r.data) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!r.data) return <SkList rows={5} />;
  const snap = r.data;
  const d = snap.data;
  if (!d) return <FirstRead what="your sitemap, robots.txt and llms.txt" />;
  const refreshFiles = async () => { await api(`/businesses/${b.id}/search-insights/refresh?kind=files`, { method: 'POST' }); await r.reload(true); };
  if (d.state !== 'ok') return <Card><p className="text-13 text-amber-800">{d.message}</p></Card>;
  const sm = d.sitemap, rb = d.robots;
  const copy = async () => { try { await navigator.clipboard.writeText(d.missing_xml); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* the text is shown below */ } };
  const tile = (label, value, tone, sub) => <div className="flex min-w-[150px] flex-1 items-center gap-3 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-200" title={sub || ''}><div className={`text-22 font-bold leading-none tabular-nums ${tone}`}>{value}</div><div className="min-w-0 text-12 leading-tight text-slate-600">{label}{sub && <div className="truncate text-11 text-slate-400">{sub}</div>}</div></div>;
  return (
    <div className="space-y-4">
      <div className="-mt-2 flex flex-wrap items-center gap-3"><p className="text-12.5 text-slate-500">Sitemap, robots.txt and llms.txt read live from <b className="text-slate-700">{d.host}</b></p><span className="ml-auto"><Freshness snap={snap} onRefresh={refreshFiles} /></span></div>

      <Card title="Sitemap" subtitle="Read from your website now, against every page the audits and scans have seen">
        {!sm.found ? <p className="text-13 text-amber-800 bg-amber-50 rounded px-3 py-2">{sm.message} Publish a sitemap.xml and list it in robots.txt.</p> : <>
          {(() => { const seen = Math.max(1, d.audited || 0), miss = d.missing_from_sitemap.length, pct = Math.max(0, Math.min(100, Math.round(((seen - miss) / seen) * 100))); return <div className="mb-3"><div className="mb-1 flex items-center justify-between text-12.5"><span className="font-semibold text-slate-800">Sitemap coverage</span><span className="text-slate-600"><b className={pct >= 90 ? 'text-emerald-700' : 'text-amber-700'}>{pct}%</b> of the {seen} pages the software has seen are in your sitemap</span></div><div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-2 rounded-full ${pct >= 90 ? 'bg-emerald-500' : 'bg-amber-400'}`} style={{ width: `${pct}%` }} /></div></div>; })()}
          <div className="flex flex-wrap gap-2.5 mb-3">
            {tile('Pages in the sitemap', sm.count, 'text-slate-900')}
            {tile('Pages the software has seen', d.audited, 'text-slate-900', 'audit crawl, scans, indexing')}
            {tile('Seen but not in the sitemap', d.missing_from_sitemap.length, d.missing_from_sitemap.length ? 'text-amber-700' : 'text-emerald-700', d.missing_from_sitemap.length ? 'add them' : 'nothing missing')}
            {tile('In the sitemap, never audited', d.sitemap_not_audited.length, d.sitemap_not_audited.length ? 'text-slate-900' : 'text-emerald-700')}
          </div>
          <div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Seen on the site but missing from the sitemap</div>
          {d.missing_from_sitemap.length > 0 && (() => { const addN = d.missing_from_sitemap.filter(m => sitemapAdvice(m.url)[0] === 'Add').length, skipN = d.missing_from_sitemap.length - addN; return <div className="mb-2 flex flex-wrap items-center gap-2"><span className="inline-flex rounded-full bg-slate-100 p-0.5" role="group" aria-label="Missing pages">{[['add', `To add ${addN}`], ['skip', `Leave out ${skipN}`]].map(([k, l]) => <button key={k} type="button" aria-pressed={mf === k} onClick={() => setMf(k)} className={`h-7 cursor-pointer rounded-full px-3 text-12 font-semibold ${mf === k ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{l}</button>)}</span><span className="text-12 text-slate-500">{mf === 'add' ? 'Real pages Google cannot find through the sitemap.' : 'Tag, archive and page-2 lists: they need not be in the sitemap.'}</span></div>; })()}
          <Table head={['Page', 'Advice', 'Seen by', 'Actions']} empty="Every page the software has seen is in the sitemap." csv={{ name: 'pages-missing-from-sitemap', head: ['Page address', 'Advice', 'Seen by'], row: r => [abs(r.url, b.website), sitemapAdvice(r.url)[0], (r.sources || []).join('; ')] }} data={d.missing_from_sitemap.filter(m => (sitemapAdvice(m.url)[0] === 'Add') === (mf === 'add'))} init={{ key: 1, dir: 'asc' }} by={[r => r.url, r => sitemapAdvice(r.url)[0], r => (r.sources || []).join(', '), null]} row={m => { const [w, tone, why] = sitemapAdvice(m.url); return <tr key={m.url} className="hover:bg-slate-50"><td className="px-3 py-2"><Path p={m.url} /></td><td className="px-3 py-2" title={why}><Badge tone={tone}>{w}</Badge></td><td className="px-3 py-2 text-12 text-slate-500">{m.sources.map(x => x.replace('Website audit crawl', 'Audit').replace('Page X-Ray scan', 'X-Ray')).join(' · ')}</td><td className={ACT_TD}><PageActions url={m.url} /></td></tr>; }}></Table>
          {d.missing_from_sitemap.length > 0 && <div className="mt-2 flex flex-wrap items-center gap-2"><Button size="sm" icon={copied ? Check : Plus} onClick={copy}>{copied ? 'Copied' : 'Copy the XML for these pages'}</Button><Button size="sm" icon={Download} onClick={() => downloadFile(`sitemap-missing-pages-${d.host}-${new Date().toISOString().slice(0, 10)}.xml`, d.missing_xml || '', 'application/xml')} title="Download the XML lines for these pages as a file">Download the XML</Button><span className="text-12 text-slate-500">Paste it inside the sitemap's &lt;urlset&gt;, then submit the sitemap in Search Console. Leave out pages that should not be found (thank-you pages, tests).</span></div>}
          {d.sitemap_not_audited.length > 0 && <details className="mt-3 text-13"><summary className="cursor-pointer font-semibold text-slate-700">{d.sitemap_not_audited.length} sitemap pages the audits have not seen</summary><div className="mt-2"><CsvBtn onClick={() => downloadCsv(`sitemap-pages-not-audited-${d.host}`, ['Page address'], d.sitemap_not_audited.map(u => [abs(u, b.website)]))} /></div><ul className="mt-2 space-y-1">{d.sitemap_not_audited.map(u => <li key={u} className="flex items-center gap-2"><Path p={u} /><PageActions url={u} /></li>)}</ul></details>}
          <details className="mt-3 text-13"><summary className="cursor-pointer font-semibold text-slate-700">All {sm.count} pages in the sitemap</summary><div className="mt-2"><CsvBtn onClick={() => downloadCsv(`sitemap-pages-${d.host}`, ['Page address', 'Last updated'], sm.urls.map(x => [abs(x.url, b.website), x.lastmod || '']))} /></div><ul className="mt-2 space-y-1">{sm.urls.map(x => <li key={x.url} className="flex flex-wrap items-center gap-x-3"><Path p={x.url} />{x.lastmod && <span className="text-11.5 text-slate-500">updated {x.lastmod}</span>}</li>)}</ul></details></>}
      </Card>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
      <Card title="robots.txt" subtitle="What search engines and AI crawlers may read">
        {!rb.found ? <p className="text-13 text-amber-800 bg-amber-50 rounded px-3 py-2">{rb.message}</p> : <div className="space-y-3">
          <div className="flex flex-wrap gap-2"><Badge tone={rb.blocks_google ? 'red' : 'green'}>{rb.blocks_google ? 'Google is blocked from the site' : 'Google may read the site'}</Badge><Badge tone={rb.sitemaps.length ? 'green' : 'amber'}>{rb.sitemaps.length ? `${rb.sitemaps.length} sitemap line${rb.sitemaps.length === 1 ? '' : 's'}` : 'No Sitemap line'}</Badge><Badge tone="gray">{rb.lines} lines</Badge></div>
          {!rb.sitemaps.length && <p className="text-12.5 text-amber-800">Add <code>Sitemap: https://{d.host}/sitemap.xml</code> so every search engine finds the sitemap.</p>}
          {rb.sitemaps.length > 0 && <div className="text-12.5 text-slate-600">{rb.sitemaps.map(x => <div key={x}><Path p={x} /></div>)}</div>}
          {rb.blocked_pages.length > 0 && <div><div className="text-12 font-semibold uppercase tracking-wide text-red-700 mb-1">Pages in your sitemap or audits that robots.txt blocks for Google</div><ul className="space-y-1">{rb.blocked_pages.map(u => <li key={u}><Path p={u} /></li>)}</ul></div>}
          <div><div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">AI assistants</div>
            <div className="flex flex-wrap gap-1.5">{rb.ai_bots.map(x => <span key={x.bot} title={`${x.bot}: ${x.purpose}`} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-12 ring-1 ring-inset ${x.allowed ? 'bg-emerald-50 text-emerald-800 ring-emerald-200' : 'bg-red-50 text-red-700 ring-red-200'}`}><span className={`h-1.5 w-1.5 rounded-full ${x.allowed ? 'bg-emerald-500' : 'bg-red-500'}`} />{x.bot}<span className="text-11 opacity-70">{x.purpose}</span></span>)}</div>
            <p className="mt-1.5 text-11.5 text-slate-500">Blocking an AI crawler keeps your site out of that assistant's answers. Allow the ones you want to appear in.</p></div>
          {rb.rules.length > 0 && (() => { const m = new Map(); rb.rules.forEach(g => { const k = `${g.disallow.join(' ')}|${g.allow.join(' ')}`; if (!m.has(k)) m.set(k, { agents: [], disallow: g.disallow, allow: g.allow }); m.get(k).agents.push(...g.agents); }); return <Table head={['For', 'Blocked paths', 'Allowed paths']} empty="">{[...m.values()].map((g, i) => <tr key={i} className="align-top"><td className="px-3 py-2 text-12.5"><div className="flex flex-wrap gap-1">{g.agents.map(a => <span key={a} className="rounded-full bg-slate-100 px-2 py-0.5 text-12 text-slate-700">{a === '*' ? 'All other crawlers' : a}</span>)}</div></td><td className="px-3 py-2 text-12.5 font-mono">{g.disallow.length ? g.disallow.map(x => <div key={x}>{x}</div>) : <span className="font-sans text-emerald-700">Nothing blocked</span>}</td><td className="px-3 py-2 text-12.5 font-mono">{g.allow.length ? g.allow.map(x => <div key={x}>{x}</div>) : '—'}</td></tr>)}</Table>; })()}
          <details className="text-12.5"><summary className="cursor-pointer font-semibold text-slate-700">The file</summary><div className="mt-2"><CsvBtn label="Download robots.txt" title="Download the robots.txt file as it is on your site now" onClick={() => downloadFile(`robots-${d.host}-${new Date().toISOString().slice(0, 10)}.txt`, rb.text || '', 'text/plain')} /></div><pre className="mt-2 p-3 rounded-lg bg-slate-50 ring-1 ring-slate-200 overflow-x-auto text-12 whitespace-pre-wrap">{rb.text}</pre></details>
        </div>}
      </Card>

      <Card title="llms.txt" subtitle="The files that tell AI assistants what your site is and which pages matter">
        <div className="space-y-4">
          <LlmsMaker b={b} missing={d.llms.some(f => !f.found)} />
          {d.llms.map(f => (
            <div key={f.name}>
              <div className="flex flex-wrap items-center gap-2 mb-1.5"><span className="text-13 font-semibold text-slate-900">/{f.name}</span><Badge tone={f.found ? 'green' : f.name === 'llms.txt' ? 'amber' : 'gray'}>{f.found ? 'Found' : 'Not found'}</Badge>{f.found && <span className="text-12 text-slate-500">{f.lines} lines · {f.links} links</span>}</div>
              {!f.found ? <p className="text-12.5 text-slate-600">{f.name === 'llms.txt' ? 'Publish /llms.txt: a short Markdown file with your name, a one-line summary and links to your main pages and services, so AI assistants describe you correctly.' : 'Optional: the full text of your key pages in one file.'}</p> : <>
                <ul className="space-y-1 mb-2">{f.checks.map(c => <li key={c.text} className="text-12.5 flex items-center gap-2"><Badge tone={c.ok ? 'green' : 'amber'}>{c.ok ? 'OK' : 'Missing'}</Badge>{c.text}{!c.ok && <span className="text-12 text-amber-800">· add them with “Create llms.txt” above</span>}</li>)}</ul>
                {f.links_not_in_sitemap.length > 0 && <div className="mb-2"><div className="text-12 font-semibold text-amber-800 mb-1">Linked here but not in the sitemap</div><ul className="space-y-1">{f.links_not_in_sitemap.map(u => <li key={u}><Path p={u} /></li>)}</ul></div>}
                <details className="text-12.5"><summary className="cursor-pointer font-semibold text-slate-700">The file</summary><pre className="mt-2 p-3 rounded-lg bg-slate-50 ring-1 ring-slate-200 overflow-x-auto text-12 whitespace-pre-wrap">{f.preview}{f.chars > 1200 ? '\n…' : ''}</pre></details></>}
            </div>))}</div>
      </Card>
      </div>
    </div>
  );
}

function AddAll({ list }) {
  const c = useContext(Ctx);
  const todo = list.filter(k => !c.added.has(k.toLowerCase()));
  return <Button size="sm" variant="secondary" icon={Plus} busy={c.adding === '*'} disabled={!todo.length} onClick={() => c.addKeywords(todo)}>{todo.length ? `Add all ${todo.length} to My Keywords` : 'All added'}</Button>;
}

function Insights({ b }) {
  const [qp] = useSearchParams();
  const OLD = { search: 'overview', analytics: 'visitors', together: 'pages', speed: 'technical', na: 'overview' }; // the earlier tab names still open the right tab
  const want = OLD[qp.get('tab')] || qp.get('tab');
  const [tab, setTab] = useState(['overview', 'pages', 'searches', 'visitors', 'technical', 'files'].includes(want) ? want : 'overview');
  const [chk, setChk] = useState(null);
  const [added, setAdded] = useState(() => new Set());
  const [adding, setAdding] = useState('');
  const [note, setNote] = useState('');
  const r = useApi(`/businesses/${b.id}/search-insights`);
  usePoll(() => r.reload(true), Boolean(r.data?.refreshing), 4000);
  if (r.error && !r.data) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!r.data) return <SkList rows={6} />;
  const snap = r.data;
  const d = snap.data;
  if (!d) return <FirstRead what="Search Console and Analytics" />;
  const refresh = async () => { await api(`/businesses/${b.id}/search-insights/refresh?kind=all`, { method: 'POST' }); await r.reload(true); };
  const ctx = {
    site: b.website || '', name: b.name || 'site', added, adding,
    check: async (url) => { setChk({ url, loading: true }); try { setChk({ url, res: await api(`/businesses/${b.id}/search-insights/check-page`, { method: 'POST', body: { url }, timeout: 60000 }) }); } catch (e) { setChk({ url, error: e.message }); } },
    addKeywords: async (list) => {
      setAdding(list.length === 1 ? list[0] : '*'); setNote('');
      try {
        const out = await api(`/businesses/${b.id}/search-insights/add-keywords`, { method: 'POST', body: { keywords: list } });
        setAdded(s => new Set([...s, ...list.map(k => k.toLowerCase())]));
        setNote(out.added ? `${out.added} keyword${out.added === 1 ? '' : 's'} added to My Keywords.` : 'Already in My Keywords.');
      } catch (e) { setNote(`Could not add: ${e.message}`); } finally { setAdding(''); }
    },
  };
  const tabs = [['overview', 'Overview'], ['pages', 'Pages'], ['searches', 'Searches'], ['visitors', 'Visitors'], ['technical', 'Technical'], ['files', 'Site files']];
  return (
    <Ctx.Provider value={ctx}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <Tabs label="Search and visitor insights" className="!mb-0 min-w-0 flex-1" tabs={tabs} value={tab} onChange={setTab} />
          {tab !== 'files' && <span className="ml-auto"><Freshness snap={snap} onRefresh={refresh} /></span>}
        </div>
        {note && <p role="status" className="text-12.5 text-emerald-800 bg-emerald-50 rounded px-3 py-1.5">{note}</p>}
        {tab === 'overview' && <div className="space-y-4">
          <SearchConsole d={d} show="overview" />
          <Analytics d={d} show="overview" />
          <Together d={d} show="lead" />
          <Together d={d} show="changes" />
          <NotAvailable d={d} />
        </div>}
        {tab === 'pages' && <div className="space-y-4"><Analytics d={d} show="landing" /><SearchConsole d={d} show="pages" /><Together d={d} show="pages" /></div>}
        {tab === 'searches' && <SearchConsole d={d} show="searches" />}
        {tab === 'visitors' && <Analytics d={d} show="visitors" />}
        {tab === 'technical' && <div className="space-y-4"><SearchConsole d={d} show="technical" /><Speed b={b} /></div>}
        {tab === 'files' && <div className="space-y-4"><SearchConsole d={d} show="sitemaps" /><SiteFiles b={b} /></div>}
        <CheckModal s={chk} onClose={() => setChk(null)} />
      </div>
    </Ctx.Provider>
  );
}

export default function SearchInsightsPage() {
  return (
    <SeoShell step="connect|track" title="Search & Visitor Insights" subtitle="What Google Search Console and Google Analytics 4 know about your site that a crawl and a rank tracker cannot see.">
      {(b) => <Insights key={b.id} b={b} />}
    </SeoShell>
  );
}
