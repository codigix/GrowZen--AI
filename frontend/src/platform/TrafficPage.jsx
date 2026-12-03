import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Country } from './CountryFlag';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend as ChartLegend } from 'recharts';
import Tip from './Tip';
import { Info, Lightbulb, Activity, Users, UserPlus, MousePointerClick, Zap, Eye, Clock, Gauge, RefreshCw, Radio, ExternalLink, ShieldCheck, ArrowUpRight, ArrowDownRight, Minus } from 'lucide-react';
import { Drawer, SeoShell, useBusinesses, Card, Stat, Badge, Button, ErrorNote, Empty, Tabs, SERIES, INK, SkPage, refreshBusinesses } from './SeoUi';
import AccessGate from './AccessGate';
import { api, useApi, fmt } from './seoApi';
import Select from '../components/Select';
import TrafficAcquisition from './TrafficAcquisition';
import DateRangePicker from './DateRangePicker';
import { getFilter, setFilter, useFilterVersion, useReportFilter } from './reportFilter';
import { usePager, Pager, useSorted, SortTh } from './DataTable';

/**
 * Website traffic from Google Analytics 4 for a connected Google account / website.
 * Data: GET /analytics/ga4/by-email?business_id=... (the project's own website, after its access checklist is complete: see AccessGate).
 */


const dur = (s) => { const t = Math.floor(s || 0); const m = Math.floor(t / 60); return m ? `${m}m ${t % 60}s` : `${t}s`; };
const pct = (n) => (n == null ? '—' : `${Number(n).toFixed(2).replace(/\.00$/, '')}%`);
const dayLabel = (d) => String(d || '').slice(5);
// GA4 hides "(not set)" rows in its cards
const shown = (rows) => (rows || []).filter(r => !Object.values(r).includes('(not set)'));
const share = (v, total) => (total ? `${((v / total) * 100).toFixed(1)}%` : '—');

/**
 * A GA4 card table. A column sorts by `value(row)` when it has one; otherwise by what it draws (a number for a right-aligned column such as "1,234 (12.3%)", text for the rest).
 * A row with `__total` stays on top, outside the sort and the pages. A long list is paged, with a search box.
 */
function Table({ cols, rows, empty = 'No data for this period.', search = false, toolbar = null, size = 8 }) {
  const [q, setQ] = useState('');
  const list = rows || [];
  const totals = list.filter(r => r.__total);
  const body = list.filter(r => !r.__total);
  const cell = (c, r) => (c.value ? c.value(r) : c.render(r));
  const plain = (c, r) => { const v = cell(c, r); return typeof v === 'string' || typeof v === 'number' ? v : null; };
  const sortable = (c) => body.length > 0 && plain(c, body[0]) != null;
  const needle = q.trim().toLowerCase();
  const kept = needle ? body.filter(r => cols.some(c => String(plain(c, r) ?? '').toLowerCase().includes(needle))) : body;
  const { sorted, sort, onSort } = useSorted(kept, (r, k) => {
    const c = cols[k];
    const v = plain(c, r);
    if (v == null || c.value || !c.right) return v;
    const n = parseFloat(String(v).replace(/,/g, ''));
    return Number.isNaN(n) ? null : n;
  });
  const pager = usePager(sorted, { size, resetKey: `${needle}|${sort?.key}|${sort?.dir}` });
  if (!rows?.length) return <Empty>{empty}</Empty>;
  const row = (r, i, key) => (
    <tr key={key} className={r.__total ? 'font-semibold bg-slate-50' : 'hover:bg-slate-50/60'}>
      {cols.map((c, j) => <td key={c.label} className={`py-1.5 pr-4 text-slate-700 ${c.right ? ' tabular-nums' : 'truncate max-w-[320px]'}`}>{c.bar ? <div className="min-w-[96px]"><div>{c.render(r)}</div><div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-1 rounded-full bg-indigo-400" style={{ width: `${Math.min(100, Math.max(0, c.bar(r) || 0))}%` }} /></div></div> : c.render(r)}</td>)}
    </tr>
  );
  return (
    <div>
      {(search || body.length > 12 || toolbar) && <div className="mb-2 flex flex-wrap items-center gap-2">{toolbar}</div>}
      {(search || body.length > 12) && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search this table" aria-label="Search this table" className="mb-2 h-8 w-56 px-2.5 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" />}
      <div className="overflow-x-auto">
        <table className="w-full text-13">
          <thead>
            <tr className="text-11 font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200">
              {cols.map((c, i) => (sortable(c)
                ? <SortTh key={c.label} id={i} sort={sort} onSort={onSort} right={c.right} first={c.right ? 'desc' : 'asc'} className="py-2 pr-4">{c.label}</SortTh>
                : <th key={c.label} className={`py-2 pr-4 font-semibold ${c.right ? 'text-right' : 'text-left'}`}>{c.label}</th>))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {totals.map((r, i) => row(r, i, `t${i}`))}
            {pager.rows.map((r, i) => row(r, i, pager.from + i))}
            {!pager.rows.length && <tr><td colSpan={cols.length} className="py-4 text-center text-slate-500">Nothing matches the search.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pager} label="rows" />
    </div>
  );
}

/** "▲ 12%": how a number moved against the period before. */
function PctMove({ v }) {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return <span className="inline-flex items-center text-11.5 font-semibold text-slate-400"><Minus size={12} />0%</span>;
  const up = n > 0;
  return <span className={`inline-flex items-center text-11.5 font-semibold tabular-nums ${up ? 'text-emerald-600' : 'text-rose-600'}`}>{up ? <ArrowUpRight size={13} strokeWidth={2.5} /> : <ArrowDownRight size={13} strokeWidth={2.5} />}{Math.abs(Math.round(n * 10) / 10)}%</span>;
}

const ORIGIN_HINT = {
  'Google search': 'Visitors who found you in Google results (source google, medium organic).',
  'Other search engines': 'Bing, DuckDuckGo, Yahoo and other search engines.',
  'Backlinks (other websites)': 'Visitors who clicked a link to you on another website (medium referral): blogs, directories, forums and also LinkedIn, Facebook, Tumblr or Reddit posts that link to you. Search engines and AI assistants are not included.',
  'Social media': 'Visits from social apps and tagged campaigns that did not come through a link on a page (for example a tagged LinkedIn campaign link).',
  'AI assistants': 'Visitors from ChatGPT, Perplexity, Gemini and similar assistants.',
  'Paid ads': 'Visitors from paid campaigns (medium cpc, ppc, paid).',
  'Email': 'Visitors from email campaigns.',
  'Direct': 'Visitors who typed your address, used a bookmark, or came from an app that hides where it was.',
  'Untagged / other': 'Visits Analytics could not place: a source with no medium, or a campaign tag that does not match a known group.',
};
const ORIGIN_COLOR = { 'Google search': '#4f46e5', 'Other search engines': '#818cf8', 'Backlinks (other websites)': '#10b981', 'Social media': '#f59e0b', 'AI assistants': '#ec4899', 'Paid ads': '#0ea5e9', Email: '#8b5cf6', Direct: '#94a3b8', 'Untagged / other': '#cbd5e1' };

/** Where the visits came from, in plain groups: Google search, backlinks (links on other websites), social, AI assistants, paid, email, direct. Read from Google Analytics source / medium. */
function Origins({ r }) {
  const list = r.origins || [];
  const [pick, setPick] = useState(null);
  const total = list.reduce((a, x) => a + x.sessions, 0);
  if (!list.length) return null;
  const src = (r.sources || []).filter(x => !pick || x.origin === pick);
  const shownSessions = src.reduce((a, x) => a + x.sessions, 0);
  return (
    <Card title="Where your visitors come from" subtitle={`${fmt(total)} sessions in ${r.period?.days || ''} days, grouped by where they came from`} action={<Src />}>
      <div className="flex h-3 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Share of sessions by origin">
        {list.map(o => <span key={o.origin} style={{ width: `${o.share}%`, background: ORIGIN_COLOR[o.origin], opacity: !pick || pick === o.origin ? 1 : 0.25 }} title={`${o.origin}: ${fmt(o.sessions)} (${o.share}%)`} />)}
      </div>
      <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Filter by origin">
        <button type="button" aria-pressed={!pick} onClick={() => setPick(null)} className={`cursor-pointer rounded-lg px-3 py-1.5 text-12.5 ring-1 ring-inset ${!pick ? 'bg-slate-900 font-semibold text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>All <b className="ml-1 tabular-nums">{fmt(total)}</b></button>
        {list.map(o => (
          <button key={o.origin} type="button" aria-pressed={pick === o.origin} onClick={() => setPick(pick === o.origin ? null : o.origin)} title={ORIGIN_HINT[o.origin]}
            className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-12.5 ring-1 ring-inset ${pick === o.origin ? 'bg-indigo-50 font-semibold text-indigo-800 ring-indigo-400' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>
            <span className="h-2.5 w-2.5 rounded-full" style={{ background: ORIGIN_COLOR[o.origin] }} />{o.origin}
            <b className="tabular-nums">{fmt(o.sessions)}</b><span className="text-11.5 text-slate-500 tabular-nums">{o.share}%</span>
          </button>))}
      </div>
      <div className="mt-3">
        <Table
          search
          size={10}
          toolbar={<span className="text-12.5 text-slate-500">{pick ? `${src.length} sources in “${pick}”` : `${src.length} sources`} · {fmt(shownSessions)} sessions</span>}
          cols={[
            { label: 'Source / medium', render: x => <span className="inline-flex items-center gap-2" title={x.source_medium}><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: ORIGIN_COLOR[x.origin] }} />{x.source_medium}</span> },
            { label: 'Origin', render: x => <span className="text-12 text-slate-600">{x.origin}</span> },
            { label: 'Sessions', right: true, value: x => x.sessions, bar: x => (shownSessions ? (100 * x.sessions) / shownSessions : 0), render: x => fmt(x.sessions) },
            { label: 'Share', right: true, value: x => x.sessions, render: x => (total ? `${((100 * x.sessions) / total).toFixed(1)}%` : '—') },
            { label: 'Users', right: true, value: x => x.active_users, render: x => fmt(x.active_users) },
            { label: 'Sessions / user', right: true, value: x => (x.active_users ? x.sessions / x.active_users : 0), render: x => (x.active_users ? (x.sessions / x.active_users).toFixed(2) : '—') },
          ]}
          rows={src}
          empty="No sources for this origin."
        />
      </div>
      <p className="mt-2 text-12 text-slate-500">Backlinks = visits that came by a link on another website. Click a group to see its sources. Search Console clicks are on the Backlinks overview.</p>
    </Card>
  );
}

/** One headline figure: what it is (with an info icon that explains it), the number, how it moved against the period before (arrow and percent), and a small graph of the days. */
function KpiCard({ icon: Ic, tone, label, value, delta, before, series, info, days }) {
  const n = Number(delta);
  const has = delta != null && Number.isFinite(n);
  const up = has && n > 0, down = has && n < 0;
  const pctText = has ? `${Math.abs(Math.round(n * 10) / 10)}%` : null;
  const id = `g${label.replace(/\W/g, '')}`;
  const data = (series || []).map((v, i) => ({ i, v }));
  return (
    <div className="relative min-w-0 overflow-hidden rounded-xl bg-white p-3.5 ring-1 ring-slate-200 transition-shadow hover:shadow-md">
      <div className="flex items-center gap-2">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg" style={{ background: `${tone}1a`, color: tone }}><Ic size={15} /></span>
        <span className="truncate text-12.5 font-semibold text-slate-600">{label}</span>
        <Tip text={info} wide align="center"><button type="button" aria-label={`About ${label}`} className="ml-auto cursor-help text-slate-400 hover:text-slate-700"><Info size={14} /></button></Tip>
      </div>
      <div className="mt-2 flex items-end justify-between gap-2">
        <div className="min-w-0">
          <div className="text-[26px] font-bold leading-none tabular-nums text-slate-900">{value}</div>
          <Tip text={has ? `${label} ${up ? 'rose' : down ? 'fell' : 'did not change'} ${pctText} against the ${days || ''} days before${before != null ? ` (${before} then)` : ''}.` : 'There is no earlier period to compare with.'} wide>
            <span className={`mt-1.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-11.5 font-semibold tabular-nums ${up ? 'bg-emerald-50 text-emerald-700' : down ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>
              {up ? <ArrowUpRight size={13} strokeWidth={2.6} /> : down ? <ArrowDownRight size={13} strokeWidth={2.6} /> : <Minus size={13} />}{has ? pctText : 'new'}
            </span>
          </Tip>
          <span className="ml-1.5 text-11 text-slate-400">vs previous {days} days</span>
        </div>
        {data.length > 1 && (
          <div className="h-12 w-[42%] min-w-[70px] shrink-0" aria-hidden="true">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 0, left: 0, bottom: 0 }}>
                <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={tone} stopOpacity={0.35} /><stop offset="100%" stopColor={tone} stopOpacity={0} /></linearGradient></defs>
                <Area type="monotone" dataKey="v" stroke={tone} strokeWidth={1.8} fill={`url(#${id})`} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}

/** Which system a card's figures come from, so nothing is guessed. */
const Src = ({ children = 'Google Analytics 4' }) => <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-10.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-100">{children}</span>;

/** One card, two views of the same kind of list, chosen with a small switch (instead of two cards that repeat each other). */
function Switch({ title, src, tabs, subtitle }) {
  const [k, setK] = useState(tabs[0].id);
  const cur = tabs.find(t => t.id === k) || tabs[0];
  return (
    <Card title={title} subtitle={subtitle} action={<div className="flex items-center gap-2"><Src>{src}</Src>{tabs.length > 1 && <span className="inline-flex overflow-hidden rounded-md ring-1 ring-slate-300" role="group">{tabs.map((t, i) => <button key={t.id} type="button" aria-pressed={k === t.id} onClick={() => setK(t.id)} className={`h-7 cursor-pointer px-2.5 text-12 ${i ? 'border-l border-slate-300' : ''} ${k === t.id ? 'bg-indigo-50 font-semibold text-indigo-700' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{t.label}</button>)}</span>}</div>}>
      {cur.body}
    </Card>
  );
}

/** Visitors by country for the chosen period: filter by how many to show or by a minimum, search a country, sort any column. Data: Google Analytics 4. */
function CountryCard({ r, period, totalUsers }) {
  const [top, setTop] = useState(0); // 0 = all
  const [min, setMin] = useState(1);
  const all = shown(r.countries);
  const rows = (top ? all.slice(0, top) : all).filter(x => x.active_users >= min);
  return (
    <Card title="Visitors by country" subtitle={`${fmt(totalUsers)} users from ${all.length} countries · ${period.start} to ${period.end}`}
      action={<Src />}>
      <Table
        search
        size={10}
        toolbar={<>
          <span className="inline-flex overflow-hidden rounded-md ring-1 ring-slate-300" role="group" aria-label="How many countries">{[[0, 'All'], [5, 'Top 5'], [10, 'Top 10']].map(([k, l], i) => <button key={k} type="button" aria-pressed={top === k} onClick={() => setTop(k)} className={`h-7 cursor-pointer px-2.5 text-12 ${i ? 'border-l border-slate-300' : ''} ${top === k ? 'bg-indigo-50 font-semibold text-indigo-700' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>{l}</button>)}</span>
          <label className="flex items-center gap-1.5 text-12 text-slate-500">At least<Select className="h-7 w-24 rounded-md border border-slate-300 bg-white px-1.5 text-12" value={min} onChange={e => setMin(Number(e.target.value))} aria-label="Fewest users">{[1, 2, 5, 10, 50].map(n => <option key={n} value={n}>{n} user{n === 1 ? '' : 's'}</option>)}</Select></label>
          <span className="text-12 text-slate-500">{rows.length} shown</span>
        </>}
        cols={[
          { label: 'Country', render: x => <Country name={x.country} /> },
          { label: 'Users', right: true, value: x => x.active_users, bar: x => (totalUsers ? (100 * x.active_users) / totalUsers : 0), render: x => fmt(x.active_users) },
          { label: 'Share', right: true, value: x => x.active_users, render: x => share(x.active_users, totalUsers) },
          { label: 'New users', right: true, value: x => x.new_users ?? 0, render: x => fmt(x.new_users) },
          { label: 'Sessions', right: true, value: x => x.sessions, render: x => fmt(x.sessions) },
          { label: 'Engaged', right: true, value: x => (x.sessions ? (100 * (x.engaged || 0)) / x.sessions : 0), render: x => (x.sessions ? `${Math.round((100 * (x.engaged || 0)) / x.sessions)}%` : '—') },
        ]}
        rows={rows}
        empty="No visitors match."
      />
    </Card>
  );
}

function Report({ r, bizId }) {
  const t = r.totals || {};
  const ch = r.change_percent || {};
  const channels = r.channels || [];
  const channelNames = useMemo(() => channels.map(c => c.channel), [channels]);
  const channelSeries = useMemo(() => {
    const by = {};
    (r.channel_timeline || []).forEach(p => { (by[p.date] = by[p.date] || { date: p.date })[p.channel] = p.sessions; });
    return rebucket(Object.values(by), channelNames);
  }, [r.channel_timeline, channelNames]);
  const nvr = useMemo(() => {
    const by = {};
    (r.new_vs_returning || []).forEach(p => { (by[p.date] = by[p.date] || { date: p.date, new: 0, returning: 0 })[p.kind] = p.active_users; });
    return rebucket(Object.values(by).sort((a, b) => a.date.localeCompare(b.date)), ['new', 'returning']);
  }, [r.new_vs_returning]);
  const pathRows = useMemo(() => (r.paths?.length ? [{ __total: true, path: 'Total', views: t.screenPageViews, active_users: t.activeUsers, views_per_user: t.activeUsers ? Number((t.screenPageViews / t.activeUsers).toFixed(2)) : 0, engagement_per_user: t.engagementTimePerUser, event_count: t.eventCount, key_events: t.keyEvents }, ...r.paths] : []), [r.paths, t]);
  const totalSessions = channels.reduce((a, c) => a + (c.sessions || 0), 0);
  const totalUsers = (r.countries || []).reduce((a, c) => a + (c.active_users || 0), 0);
  const sum = (key) => (r.timeline || []).reduce((a, p) => a + (p[key] || 0), 0);
  const period = r.period || {};

  const [view, setView] = useState('overview');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-12 text-slate-500">
        <Badge tone="blue">{r.property_name || r.property}</Badge>
        {r.account && <span>{r.account}</span>}
        {(r.websites || []).map(w => <Badge key={w} tone="gray">{w}</Badge>)}
        <span className="ml-auto">{period.start} to {period.end} ({period.days} days, compared with the {period.days} days before)</span>
      </div>

      {Object.keys(r.errors || {}).length > 0 && <ErrorNote>{Object.entries(r.errors).map(([k, v]) => `${k}: ${v}`).join(' · ')}</ErrorNote>}

      <Tabs value={view} onChange={setView} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'acquisition', label: 'Acquisition' }, { id: 'pages', label: 'Pages' }, { id: 'audience', label: 'Audience' }]} />

      {view === 'overview' && (
        <div className="space-y-3">
          {/* KPIs: a card each, with an info tooltip, the change against the period before, and a small graph */}
          {(() => {
            const tl = r.timeline || [];
            const pv = r.previous || {};
            const col = (k) => tl.map(x => x[k] || 0);
            const rate = tl.map(x => (x.sessions ? (100 * (x.engaged || 0)) / x.sessions : 0));
            const avg = tl.map(x => (x.active_users ? (x.engagement_s || 0) / x.active_users : 0));
            const D = period.days;
            const cards = [
              { icon: Users, tone: '#4f46e5', label: 'Active users', value: fmt(t.activeUsers), delta: ch.activeUsers, before: fmt(pv.activeUsers), series: col('active_users'), info: 'People who visited and did something on your site in this period (Google Analytics "active users"). Each person is counted once.' },
              { icon: UserPlus, tone: '#10b981', label: 'New users', value: fmt(t.newUsers), delta: ch.newUsers, before: fmt(pv.newUsers), series: col('new_users'), info: 'People who came to your site for the first time in this period.' },
              { icon: Activity, tone: '#0ea5e9', label: 'Sessions', value: fmt(t.sessions), delta: ch.sessions, before: fmt(pv.sessions), series: col('sessions'), info: 'Visits. One person can make several sessions. A session ends after 30 minutes of doing nothing.' },
              { icon: MousePointerClick, tone: '#8b5cf6', label: 'Engaged sessions', value: fmt(t.engagedSessions), delta: ch.engagedSessions, before: fmt(pv.engagedSessions), series: col('engaged'), info: 'Visits that lasted over 10 seconds, or had a key event, or at least 2 page views.' },
              { icon: Gauge, tone: '#f59e0b', label: 'Engagement rate', value: pct(t.engagementRate), delta: ch.engagementRate, before: pct(pv.engagementRate), series: rate, info: 'Share of sessions that were engaged sessions. Higher is better.' },
              { icon: Clock, tone: '#ec4899', label: 'Avg engagement time', value: dur(t.engagementTimePerUser), delta: ch.engagementTimePerUser, before: dur(pv.engagementTimePerUser), series: avg, info: `Time your site was in the front of the visitor's screen, per active user. ${dur(t.averageSessionDuration)} per session.` },
              { icon: Zap, tone: '#14b8a6', label: 'Event count', value: fmt(t.eventCount), delta: ch.eventCount, before: fmt(pv.eventCount), series: col('events'), info: 'Everything Analytics recorded: page views, clicks, scrolls, form actions and key events.' },
              { icon: Eye, tone: '#6366f1', label: 'Page views', value: fmt(t.screenPageViews), delta: ch.screenPageViews, before: fmt(pv.screenPageViews), series: col('views'), info: `Times a page was loaded or shown. ${fmt(t.keyEvents)} key events (the actions you marked as important) in this period.` },
            ];
            return <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(c => <KpiCard key={c.label} days={D} {...c} />)}</div>;
          })()}

          <Origins r={r} />

          <div className="grid lg:grid-cols-3 gap-3">
            {/* Where the visitors of the chosen period are, with the live count as a small badge */}
            <CountryCard r={r} period={period} totalUsers={totalUsers} />

            {/* Users and sessions over time */}
            <Card className="lg:col-span-2" title="Active users, new users and sessions per day" subtitle={`${fmt(sum('sessions'))} sessions in ${period.days} days`} action={<Src />}>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={rebucket((r.timeline || []).map((x, i) => ({ ...x, prev_active: r.prev_timeline?.[i]?.active_users ?? null, prev_sessions: r.prev_timeline?.[i]?.sessions ?? null })), ['active_users', 'new_users', 'sessions', 'events', 'prev_active', 'prev_sessions'])} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid stroke={INK.grid} vertical={false} />
                    <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} />
                    <Tooltip />
                    <ChartLegend />
                    <Area type="monotone" dataKey="sessions" name="Sessions" stroke={SERIES[1]} fill={SERIES[1]} fillOpacity={0.12} strokeWidth={2} />
                    <Area type="monotone" dataKey="active_users" name="Active users" stroke={SERIES[0]} fill={SERIES[0]} fillOpacity={0.12} strokeWidth={2} />
                    <Area type="monotone" dataKey="prev_active" name="Active users, period before" stroke="#94a3b8" fill="none" strokeWidth={1.5} strokeDasharray="2 3" />
                    <Area type="monotone" dataKey="new_users" name="New users" stroke="#10b981" fill="#10b981" fillOpacity={0.1} strokeWidth={2} strokeDasharray="5 3" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

        </div>
      )}
      {view === 'acquisition' && (
        <div className="space-y-3">
          <Origins r={r} />
          <Card title="Sessions per day by channel" subtitle="Google's channel groups" action={<Src />}>
            {channelSeries.length > 0 && (
              <div className="h-56 mb-3">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={channelSeries} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                    <CartesianGrid stroke={INK.grid} vertical={false} />
                    <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} minTickGap={24} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} />
                    <Tooltip />
                    <ChartLegend />
                    {channelNames.map((n, i) => <Line key={n} type="monotone" dataKey={n} stroke={SERIES[i % SERIES.length]} strokeWidth={2} dot={false} connectNulls />)}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </Card>
          <TrafficAcquisition businessId={bizId} />
        </div>
      )}
      {view === 'pages' && (
        <div className="space-y-3">
          <Switch title="Pages" src="Google Analytics 4" subtitle="What people read on your website" tabs={[
            { id: 'p', label: 'By address', body: <Table cols={[{ label: 'Page', render: p => p.path }, { label: 'Views', right: true, value: p => p.views, bar: p => ((pathRows[0]?.views || 0) ? (100 * p.views) / Math.max(1, ...pathRows.filter(z => !z.__total).map(z => z.views)) : 0), render: p => fmt(p.views) }, { label: 'Users', right: true, render: p => fmt(p.active_users) }, { label: 'Time per user', right: true, value: p => p.engagement_per_user ?? null, render: p => dur(p.engagement_per_user) }, { label: 'Key events', right: true, render: p => fmt(p.key_events) }]} rows={pathRows} /> },
            { id: 't', label: 'By title', body: <Table cols={[{ label: 'Page title', render: p => p.title }, { label: 'Views', right: true, render: p => fmt(p.views) }, { label: 'Users', right: true, render: p => fmt(p.active_users) }, { label: 'Bounce', right: true, value: p => p.bounce_rate ?? null, render: p => `${p.bounce_rate}%` }]} rows={shown(r.pages)} /> },
          ]} />
        </div>
      )}
      {view === 'audience' && (
        <div className="space-y-3">
          <div className="grid lg:grid-cols-2 gap-3">
            <Card title="Countries" subtitle="Where your visitors are" action={<Src />}>
              <Table cols={[{ label: 'Country', render: c => <Country name={c.country} /> }, { label: 'Users', right: true, value: c => c.active_users, bar: c => (totalUsers ? (100 * c.active_users) / totalUsers : 0), render: c => `${fmt(c.active_users)} (${share(c.active_users, totalUsers)})` }, { label: 'Sessions', right: true, render: c => fmt(c.sessions) }]} rows={shown(r.countries)} />
            </Card>
            <Card title="Cities" action={<Src />}>
              <Table cols={[{ label: 'City', render: c => c.city }, { label: 'Users', right: true, value: c => c.active_users, bar: c => (100 * c.active_users) / Math.max(1, ...shown(r.cities).map(z => z.active_users)), render: c => fmt(c.active_users) }]} rows={shown(r.cities)} />
            </Card>
          </div>
          <div className="grid lg:grid-cols-2 gap-3">
            <Card title="Devices" subtitle="Phone, computer or tablet" action={<Src />}>
              <Table cols={[{ label: 'Device', render: d => <span className="capitalize">{d.device}</span> }, { label: 'Sessions', right: true, value: d => d.sessions, bar: d => (totalSessions ? (100 * d.sessions) / totalSessions : 0), render: d => `${fmt(d.sessions)} (${share(d.sessions, totalSessions)})` }, { label: 'Users', right: true, render: d => fmt(d.active_users) }]} rows={r.devices} />
            </Card>
            <Card title="New and returning users" subtitle="Users per day" action={<Src />}>
              {nvr.length ? (
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={nvr} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                      <CartesianGrid stroke={INK.grid} vertical={false} />
                      <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} minTickGap={24} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} />
                      <Tooltip />
                      <ChartLegend />
                      <Line type="monotone" dataKey="new" name="New" stroke={SERIES[1]} strokeWidth={2} dot={false} />
                      <Line type="monotone" dataKey="returning" name="Returning" stroke="#7cb342" strokeWidth={2} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <Empty>No data for this period.</Empty>}
            </Card>
          </div>
          {((r.key_events_platform || []).length > 0 || (r.audiences || []).length > 0) && (
            <div className="grid lg:grid-cols-2 gap-3">
              {(r.key_events_platform || []).length > 0 && <Card title="Key events by platform" action={<Src />}><Table cols={[{ label: 'Platform', render: k => k.platform }, { label: 'Key events', right: true, render: k => fmt(k.key_events) }]} rows={r.key_events_platform} /></Card>}
              {(r.audiences || []).length > 0 && <Card title="Audiences" action={<Src />}><Table cols={[{ label: 'Audience', render: a => a.audience }, { label: 'Users', right: true, render: a => fmt(a.active_users) }]} rows={r.audiences} /></Card>}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The "Reports snapshot": the headline numbers and the top lists of the chosen period, each card with the system it comes from, bars for the share, search and sorting. */
function Snapshot({ r }) {
  const t = r.totals || {};
  const pv = r.previous || {};
  const ch = r.change_percent || {};
  const period = r.period || {};
  const tl = r.timeline || [];
  const col = (k) => tl.map(x => x[k] || 0);
  const nvr = useMemo(() => {
    const by = {};
    (r.new_vs_returning || []).forEach(p => { (by[p.date] = by[p.date] || { date: p.date, new: 0, returning: 0 })[p.kind] = p.active_users; });
    return rebucket(Object.values(by).sort((a, b) => a.date.localeCompare(b.date)), ['new', 'returning']);
  }, [r.new_vs_returning]);
  const pages = shown(r.pages);
  const maxViews = Math.max(1, ...pages.map(x => x.views));
  const first = shown(r.first_sources);
  const sess = shown(r.sources);
  const sessTotal = sess.reduce((a, x) => a + x.sessions, 0);
  const firstTotal = first.reduce((a, x) => a + x.active_users, 0);
  const cities = shown(r.cities);
  const cityTotal = cities.reduce((a, x) => a + x.active_users, 0);
  const avg = tl.map(x => (x.active_users ? (x.engagement_s || 0) / x.active_users : 0));
  const cards = [
    { icon: Users, tone: '#4f46e5', label: 'Active users', value: fmt(t.activeUsers), delta: ch.activeUsers, before: fmt(pv.activeUsers), series: col('active_users'), info: 'People who visited and did something on your site in this period. Each person is counted once.' },
    { icon: UserPlus, tone: '#10b981', label: 'New users', value: fmt(t.newUsers), delta: ch.newUsers, before: fmt(pv.newUsers), series: col('new_users'), info: 'People who came to your site for the first time in this period.' },
    { icon: Clock, tone: '#ec4899', label: 'Avg engagement time', value: dur(t.engagementTimePerUser), delta: ch.engagementTimePerUser, before: dur(pv.engagementTimePerUser), series: avg, info: 'Time your site was in front of the visitor, per active user.' },
    { icon: Zap, tone: '#14b8a6', label: 'Event count', value: fmt(t.eventCount), delta: ch.eventCount, before: fmt(pv.eventCount), series: col('events'), info: 'Everything Analytics recorded: page views, clicks, scrolls and key events.' },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-12 text-slate-500">
        <Badge tone="blue">{r.property_name || r.property}</Badge>
        {(r.websites || []).map(w => <Badge key={w} tone="gray">{w}</Badge>)}
        <span className="ml-auto">{period.start} to {period.end} · {period.days} days, compared with the {period.days} days before</span>
      </div>
      {Object.keys(r.errors || {}).length > 0 && <ErrorNote>{Object.entries(r.errors).map(([k, v]) => `${k}: ${v}`).join(' · ')}</ErrorNote>}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(c => <KpiCard key={c.label} days={period.days} {...c} />)}</div>

      <Card title="Top pages" subtitle={`The ${pages.length} pages read most in this period`} action={<Src />}>
        <Table
          search
          size={8}
          cols={[
            { label: 'Page title', render: p => p.title },
            { label: 'Views', right: true, value: p => p.views, bar: p => (100 * p.views) / maxViews, render: p => fmt(p.views) },
            { label: 'Users', right: true, value: p => p.active_users, render: p => fmt(p.active_users) },
            { label: 'Views / user', right: true, value: p => (p.active_users ? p.views / p.active_users : 0), render: p => (p.active_users ? (p.views / p.active_users).toFixed(2) : '—') },
            { label: 'Events', right: true, value: p => p.event_count, render: p => fmt(p.event_count) },
            { label: 'Bounce', right: true, value: p => p.bounce_rate ?? null, render: p => <span className={p.bounce_rate > 60 ? 'font-semibold text-rose-600' : p.bounce_rate < 30 ? 'font-semibold text-emerald-600' : ''}>{p.bounce_rate}%</span> },
          ]}
          rows={pages}
        />
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="Sessions by source / medium" subtitle="Each visit, by where it came from" action={<Src />}>
          <Table
            search
            size={8}
            cols={[
              { label: 'Source / medium', render: x => <span className="inline-flex items-center gap-2" title={x.source_medium}><span className="h-2 w-2 shrink-0 rounded-full" style={{ background: ORIGIN_COLOR[x.origin] || '#cbd5e1' }} />{x.source_medium}</span> },
              { label: 'Sessions', right: true, value: x => x.sessions, bar: x => (sessTotal ? (100 * x.sessions) / sessTotal : 0), render: x => fmt(x.sessions) },
              { label: 'Share', right: true, value: x => x.sessions, render: x => share(x.sessions, sessTotal) },
              { label: 'Users', right: true, value: x => x.active_users, render: x => fmt(x.active_users) },
            ]}
            rows={sess}
          />
        </Card>
        <Card title="Users by first source / medium" subtitle="Where each person came from the first time" action={<Src />}>
          <Table
            search
            size={8}
            cols={[
              { label: 'First source / medium', render: x => x.source_medium },
              { label: 'Users', right: true, value: x => x.active_users, bar: x => (firstTotal ? (100 * x.active_users) / firstTotal : 0), render: x => fmt(x.active_users) },
              { label: 'Share', right: true, value: x => x.active_users, render: x => share(x.active_users, firstTotal) },
            ]}
            rows={first}
          />
        </Card>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card title="New and returning users" subtitle="Users per day" action={<Src />}>
          {nvr.length ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={nvr} margin={{ top: 8, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid stroke={INK.grid} vertical={false} />
                  <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} minTickGap={24} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} />
                  <Tooltip />
                  <ChartLegend />
                  <Line type="monotone" dataKey="new" name="New" stroke={SERIES[1]} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="returning" name="Returning" stroke="#7cb342" strokeWidth={2} dot={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>No data for this period.</Empty>}
        </Card>
        <Card title="Cities" subtitle={`${fmt(cityTotal)} users in ${cities.length} cities`} action={<Src />}>
          <Table
            search
            size={7}
            cols={[
              { label: 'City', render: c => c.city },
              { label: 'Users', right: true, value: c => c.active_users, bar: c => (cityTotal ? (100 * c.active_users) / cityTotal : 0), render: c => fmt(c.active_users) },
              { label: 'Share', right: true, value: c => c.active_users, render: c => share(c.active_users, cityTotal) },
            ]}
            rows={cities}
          />
        </Card>
      </div>

      {((r.key_events_platform || []).length > 0 || (r.audiences || []).length > 0) && (
        <div className="grid gap-3 lg:grid-cols-2">
          {(r.key_events_platform || []).length > 0 && <Card title="Key events by platform" subtitle="The actions you marked as important" action={<Src />}><Table cols={[{ label: 'Platform', render: k => <span className="capitalize">{k.platform}</span> }, { label: 'Key events', right: true, value: k => k.key_events, render: k => fmt(k.key_events) }]} rows={r.key_events_platform} /></Card>}
          {(r.audiences || []).length > 0 && <Card title="Audiences" subtitle="Groups of users defined in Analytics" action={<Src />}><Table cols={[{ label: 'Audience', render: a => a.audience }, { label: 'Users', right: true, value: a => a.active_users, render: a => fmt(a.active_users) }]} rows={r.audiences} /></Card>}
        </div>
      )}
    </div>
  );
}

/** Shown while Google Analytics answers (it can take several seconds): a radar pulse, rotating status lines and skeleton cards. */
function LiveLoader({ steps, pages }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI(n => (n + 1) % steps.length), 1800); return () => clearInterval(t); }, [steps.length]);
  const bar = 'rounded bg-slate-100 animate-pulse';
  return (
    <div className="space-y-4" role="status" aria-live="polite">
      <style>{`@keyframes gz-sweep{0%{transform:translateX(-100%)}100%{transform:translateX(250%)}}@keyframes gz-rise{0%,100%{transform:scaleY(.25)}50%{transform:scaleY(1)}}`}</style>
      <div className="ai-glass-card rounded px-5 py-6 flex flex-col items-center text-center">
        <div className="relative w-16 h-16 flex items-center justify-center">
          <span className="absolute inset-0 rounded-full bg-indigo-400/30 animate-ping" />
          <span className="absolute inset-2 rounded-full bg-indigo-400/30 animate-ping" style={{ animationDelay: '.5s' }} />
          <span className="relative w-10 h-10 rounded-full bg-indigo-500 text-white flex items-center justify-center"><Radio size={18} /></span>
        </div>
        <div className="mt-4 flex items-end gap-1 h-6" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5, 6].map(n => <span key={n} className="w-1.5 h-full rounded-sm bg-indigo-400 origin-bottom" style={{ animation: 'gz-rise 1.1s ease-in-out infinite', animationDelay: `${n * 0.12}s` }} />)}
        </div>
        <div className="mt-3 text-14 font-semibold text-slate-800">Fetching live data from Google Analytics</div>
        <div key={i} className="text-12.5 text-slate-500 mt-1 min-h-[18px] transition-opacity">{steps[i]}…</div>
        <div className="mt-4 h-1 w-56 max-w-full rounded-full bg-slate-100 overflow-hidden"><div className="h-full w-1/3 rounded-full bg-indigo-500" style={{ animation: 'gz-sweep 1.4s ease-in-out infinite' }} /></div>
      </div>
      <div className="grid sm:grid-cols-2 gap-4">
        {[0, 1].map(n => <div key={n} className="ai-glass-card rounded p-4 space-y-2"><div className={`${bar} h-3 w-2/3`} /><div className={`${bar} h-7 w-1/3`} /></div>)}
      </div>
      <div className="ai-glass-card rounded p-4"><div className={`${bar} h-3 w-40 mb-3`} /><div className="flex items-end gap-1 h-28">{Array.from({ length: 30 }, (_, n) => <div key={n} className={`${bar} flex-1`} style={{ height: `${20 + ((n * 37) % 70)}%`, animationDelay: `${n * 40}ms` }} />)}</div></div>
      {pages && <div className="ai-glass-card rounded p-4 space-y-2">{[0, 1, 2, 3].map(n => <div key={n} className={`${bar} h-4`} style={{ width: `${95 - n * 12}%` }} />)}</div>}
    </div>
  );
}

/** The lists of the detail tabs for the period chosen at the top: locations, audiences, pages, events and key events. */
function PeriodBlock({ r, pages }) {
  const period = r.period || {};
  const loc = shown(r.locations);
  const locTotal = loc.reduce((a, x) => a + x.active_users, 0);
  const ev = r.events_by_name || [];
  const evTotal = ev.reduce((a, x) => a + x.count, 0);
  const ke = r.key_events_by_name || [];
  const keTotal = ke.reduce((a, x) => a + x.count, 0);
  const pg = shown(r.pages);
  const pgTotal = pg.reduce((a, x) => a + x.views, 0);
  const paths = (r.paths || []);
  const pathTotal = paths.reduce((a, x) => a + x.views, 0);
  const aud = r.audiences || [];
  return (
    <div className="space-y-3">

      {Object.keys(r.errors || {}).length > 0 && <ErrorNote>{Object.entries(r.errors).map(([k, v]) => `${k}: ${v}`).join(' · ')}</ErrorNote>}
      {pages ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card title="Pages by address" subtitle={`${fmt(pathTotal)} views`} action={<Src />}>
            <Table search size={8} cols={[{ label: 'Page', render: x => x.path }, { label: 'Views', right: true, value: x => x.views, bar: x => (pathTotal ? (100 * x.views) / pathTotal : 0), render: x => fmt(x.views) }, { label: 'Users', right: true, value: x => x.active_users, render: x => fmt(x.active_users) }, { label: 'Key events', right: true, value: x => x.key_events, render: x => fmt(x.key_events) }]} rows={paths} empty="No page views in this period." />
          </Card>
          <Card title="Views by page title" subtitle={`${fmt(pgTotal)} views`} action={<Src />}>
            <Table search size={8} cols={[{ label: 'Page title', render: x => x.title }, { label: 'Views', right: true, value: x => x.views, bar: x => (pgTotal ? (100 * x.views) / pgTotal : 0), render: x => fmt(x.views) }, { label: 'Users', right: true, value: x => x.active_users, render: x => fmt(x.active_users) }]} rows={pg} empty="No page views in this period." />
          </Card>
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          <Card title="Users by location" subtitle={`${fmt(locTotal)} users · country and city`} action={<Src />}>
            <Table search size={8} cols={[{ label: 'Country', render: x => <Country name={x.country} /> }, { label: 'City', render: x => x.city }, { label: 'Users', right: true, value: x => x.active_users, bar: x => (locTotal ? (100 * x.active_users) / locTotal : 0), render: x => fmt(x.active_users) }, { label: 'Sessions', right: true, value: x => x.sessions, render: x => fmt(x.sessions) }]} rows={loc} empty="No visitors in this period." />
          </Card>
          <Card title="Users by audience" action={<Src />}>
            <Table cols={[{ label: 'Audience', render: x => x.audience }, { label: 'Users', right: true, value: x => x.active_users, render: x => fmt(x.active_users) }]} rows={aud} empty="No audience data in this period." />
          </Card>
          <Card title="Views by page title" subtitle={`${fmt(pgTotal)} views`} action={<Src />}>
            <Table search size={8} cols={[{ label: 'Page title', render: x => x.title }, { label: 'Views', right: true, value: x => x.views, bar: x => (pgTotal ? (100 * x.views) / pgTotal : 0), render: x => `${fmt(x.views)} (${share(x.views, pgTotal)})` }]} rows={pg} empty="No page views in this period." />
          </Card>
          <Card title="Event count by event name" subtitle={`${fmt(evTotal)} events`} action={<Src />}>
            <Table search size={8} cols={[{ label: 'Event name', render: x => x.event }, { label: 'Events', right: true, value: x => x.count, bar: x => (evTotal ? (100 * x.count) / evTotal : 0), render: x => `${fmt(x.count)} (${share(x.count, evTotal)})` }, { label: 'Users', right: true, value: x => x.users, render: x => fmt(x.users) }]} rows={ev} empty="No events in this period." />
          </Card>
          <Card title="Key events by event name" subtitle={`${fmt(keTotal)} key events`} action={<Src />}>
            <Table cols={[{ label: 'Event name', render: x => x.event }, { label: 'Key events', right: true, value: x => x.count, bar: x => (keTotal ? (100 * x.count) / keTotal : 0), render: x => fmt(x.count) }]} rows={ke} empty="No key events in this period." />
          </Card>
        </div>
      )}
    </div>
  );
}

/** The two detail tabs, for the period chosen at the top only: headline figures, users per day, and the lists (locations, audiences, pages, events). */
function PeriodView({ r, pages }) {
  const t = r.totals || {};
  const ch = r.change_percent || {};
  const pv = r.previous || {};
  const period = r.period || {};
  const tl = r.timeline || [];
  const col = (k) => tl.map(x => x[k] || 0);
  const cards = pages
    ? [
      { icon: Eye, tone: '#6366f1', label: 'Page views', value: fmt(t.screenPageViews), delta: ch.screenPageViews, before: fmt(pv.screenPageViews), series: col('views'), info: 'Times a page was loaded or shown in this period.' },
      { icon: Users, tone: '#4f46e5', label: 'Active users', value: fmt(t.activeUsers), delta: ch.activeUsers, before: fmt(pv.activeUsers), series: col('active_users'), info: 'People who visited and did something on your site in this period.' },
    ]
    : [
      { icon: Users, tone: '#4f46e5', label: 'Active users', value: fmt(t.activeUsers), delta: ch.activeUsers, before: fmt(pv.activeUsers), series: col('active_users'), info: 'People who visited and did something on your site in this period.' },
      { icon: Zap, tone: '#14b8a6', label: 'Event count', value: fmt(t.eventCount), delta: ch.eventCount, before: fmt(pv.eventCount), series: col('events'), info: 'Everything Analytics recorded: page views, clicks, scrolls and key events.' },
    ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-12 text-slate-500">
        <Badge tone="blue">{r.property_name || r.property}</Badge>
        {(r.websites || []).map(w => <Badge key={w} tone="gray">{w}</Badge>)}
        <span className="ml-auto">{period.start} to {period.end} · {period.days} days</span>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{cards.map(c => <KpiCard key={c.label} days={period.days} {...c} />)}</div>
      <Card title={pages ? 'Page views per day' : 'Users per day'} subtitle={`${period.start} to ${period.end}`} action={<Src />}>
        <div className="h-52">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rebucket(tl.map(x => ({ date: x.date, active_users: x.active_users, views: x.views })), ['active_users', 'views'])} margin={{ top: 8, right: 8, left: -10, bottom: 0 }} barCategoryGap={2}>
              <CartesianGrid stroke={INK.grid} vertical={false} />
              <XAxis dataKey="date" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: INK.muted }} stroke={INK.axis} />
              <Tooltip />
              <Bar dataKey={pages ? 'views' : 'active_users'} name={pages ? 'Page views' : 'Active users'} fill="#4f46e5" radius={[2, 2, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
      <PeriodBlock r={r} pages={pages} />
    </div>
  );
}

/**
 * Right-hand panel. Everything is computed from the loaded report, so it changes as the site grows:
 *  - stage (starter / growing / established) from sessions in the period, with different advice for each
 *  - "Based on your data": rules that quote your own numbers, pages, cities and sources, each with an example
 *  - "Today's focus": 3 actions that rotate every day (by date) and can be ticked off; ticks are remembered per day
 *  - "Since your last check": change against the snapshot saved the last time this site was viewed
 */
const SNAP_KEY = 'traffic.snapshot';
const DONE_KEY = 'traffic.done';
const today = () => new Date().toISOString().slice(0, 10);
const dayNo = () => Math.floor(Date.now() / 86400000);
const safeGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch (e) { return d; } };
const safeSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage may be blocked */ } };

const STAGES = {
  starter: { label: 'Getting started', tone: 'amber', next: 'Goal: 500 sessions per month. Focus on being found: Google Business Profile, core pages, and getting indexed.' },
  growing: { label: 'Growing', tone: 'blue', next: 'Goal: 5,000 sessions per month. Focus on more content, local pages and reviews.' },
  established: { label: 'Established', tone: 'green', next: 'Focus on conversions, repeat visitors and pages that rank 5-15 so they reach the top 3.' }
};

// Daily action pool. `stage` limits who sees it; `ex` is a concrete example. Placeholders are filled from THIS project (its name,
// category, services, city and pages), so nothing in it is written for another kind of business:
// {name} {category} {service} {city} {page}
const POOL = [
  { id: 'gbp-post', stage: ['starter', 'growing', 'established'], t: 'Publish one Google Business Profile post for {name}', ex: 'Example: a short update or offer about {service} in {city}, with a photo and a "Learn more" button.' },
  { id: 'review', stage: ['starter', 'growing', 'established'], t: 'Ask 3 recent customers of {name} for a Google review', ex: 'Example: send them your review link or QR code (Reviews page, "Get more reviews") right after they use {service}.' },
  { id: 'city-page', stage: ['starter', 'growing'], t: 'Write one page about {service} in {city}', ex: 'Example: "{service} in {city}" with prices, photos, your address and a call or booking button.' },
  { id: 'index', stage: ['starter'], t: 'Check that the main pages of {name} are indexed', ex: 'Example: search "site:{host}" on Google, then submit missing pages in Search Console.' },
  { id: 'directories', stage: ['starter', 'growing'], t: 'Add or fix one directory listing for {name}', ex: 'Example: a local directory for {category} in {city}, with exactly the same name, address and phone as the Google profile.' },
  { id: 'faq', stage: ['starter', 'growing', 'established'], t: 'Add 3 real customer questions as FAQs on "{page}"', ex: 'Example: "How much does {service} cost?", "How do I book?", "Where are you in {city}?".' },
  { id: 'internal', stage: ['growing', 'established'], t: 'Add internal links to "{page}" from 3 related pages', ex: 'Example: link the words "{service}" on other pages to the matching page.' },
  { id: 'title', stage: ['growing', 'established'], t: 'Rewrite one page title to include a search phrase and {city}', ex: 'Example: "{service} in {city} | {name}" (under 60 characters).' },
  { id: 'video', stage: ['growing', 'established'], t: 'Post one short video that answers a common question about {service}', ex: 'Example: a 40-second clip showing {service} at {name}, linked to the page.' },
  { id: 'speed', stage: ['starter', 'growing', 'established'], t: 'Run PageSpeed Insights on "{page}"', ex: 'Example: compress images over 200 KB and remove unused scripts to pass the mobile test.' },
  { id: 'update', stage: ['growing', 'established'], t: 'Update the oldest page or post on {host} with new facts', ex: 'Example: refresh prices and photos for {service}, add a new FAQ and change the "last updated" line.' },
  { id: 'backlink', stage: ['growing', 'established'], t: 'Ask one partner or supplier of {name} to link to you', ex: 'Example: a local association, supplier, college or news site you have worked with in {city}.' },
  { id: 'conv', stage: ['growing', 'established'], t: 'Check that call, WhatsApp and form clicks on {host} are tracked as key events', ex: 'Example: in GA4, mark "click_to_call" and "form_submit" as key events.' },
  { id: 'story', stage: ['established'], t: 'Publish one customer story for {name} (with consent)', ex: 'Example: what the customer needed, how {service} solved it, and a short quote.' },
  { id: 'reengage', stage: ['established'], t: 'Message past customers of {name} about a new offer', ex: 'Example: a WhatsApp broadcast with one link to the page for {service}.' }
];

function Suggestions({ data, b }) {
  const r = data?.matched ? data.reports?.[0] : null;
  const doneKey = `${DONE_KEY}.${b?.id ?? 'x'}`; // ticks belong to this project only, not to every project in the browser
  const [done, setDone] = useState(() => { const d = safeGet(doneKey, {}); return d.date === today() ? d : { date: today(), ids: [] }; });
  const [since, setSince] = useState(null);

  const m = useMemo(() => {
    if (!r) return null;
    const t = r.totals || {};
    const channels = r.channels || [];
    const total = channels.reduce((a, c) => a + (c.sessions || 0), 0);
    const chan = (re) => channels.find(c => re.test(c.channel));
    const share = (c) => (total && c ? (c.sessions / total) * 100 : 0);
    const devs = r.devices || [];
    const devTotal = devs.reduce((a, d) => a + (d.sessions || 0), 0);
    const mobile = devs.find(d => /mobile/i.test(d.device));
    const pages = shown(r.pages);
    const cities = shown(r.cities);
    const sessions = t.sessions || 0;
    const days = Math.max(1, r.period?.days || 28);
    const perMonth = (sessions / days) * 30;
    const stage = perMonth < 500 ? 'starter' : perMonth < 5000 ? 'growing' : 'established';
    const nvr = r.new_vs_returning || [];
    return {
      t, ch: r.change_percent || {}, stage, sessions, perMonth, days, pages, cities,
      organic: share(chan(/organic search/i)), social: share(chan(/social/i)), referral: share(chan(/referral/i)),
      mobilePct: devTotal && mobile ? (mobile.sessions / devTotal) * 100 : 0,
      topCity: cities[0]?.city, topPage: pages[0],
      weakPage: pages.filter(p => p.views >= 10 && p.bounce_rate > 70).sort((a, b) => b.views - a.views)[0],
      returning: nvr.filter(p => p.kind === 'returning').reduce((a, p) => a + p.active_users, 0),
      newUsers: nvr.filter(p => p.kind === 'new').reduce((a, p) => a + p.active_users, 0),
      keyEvents: t.keyEvents || 0
    };
  }, [r]);

  // Compare with the snapshot from the last day this site was checked, then save today's numbers (once per day).
  useEffect(() => {
    if (!m) return;
    const all = safeGet(SNAP_KEY, {});
    const prev = all[r.property];
    if (prev && prev.date !== today()) setSince(prev);
    else if (prev && prev.since) setSince(prev.since);
    if (!prev || prev.date !== today()) {
      all[r.property] = {
        date: today(), days: m.days, sessions: m.sessions, organic: m.organic,
        since: prev ? { date: prev.date, days: prev.days, sessions: prev.sessions, organic: prev.organic } : undefined
      };
      safeSet(SNAP_KEY, all);
    }
  }, [m, r]);

  const toggle = (id) => {
    const ids = done.ids.includes(id) ? done.ids.filter(x => x !== id) : [...done.ids, id];
    const next = { date: today(), ids };
    setDone(next); safeSet(doneKey, next);
  };

  if (!m) {
    return (
      <aside className="space-y-4 lg:sticky lg:top-24 self-start">
        <Card title="Suggestions"><p className="text-13 text-slate-500">Load a website's traffic to see suggestions based on its own numbers. They change as the site grows and rotate every day.</p></Card>
      </aside>
    );
  }

  const service = (b?.services || []).map(x => x?.name).find(Boolean) || (b?.primary_category || '').toLowerCase() || 'your main service';
  const host = (b?.website || r?.property_name || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '') || 'your website';
  const fill = (txt) => txt
    .replace(/\{city\}/g, b?.city || m.topCity || 'your city')
    .replace(/\{page\}/g, m.topPage?.title || 'your main service page')
    .replace(/\{service\}/g, service)
    .replace(/\{name\}/g, b?.name || 'your business')
    .replace(/\{category\}/g, (b?.primary_category || 'business').toLowerCase())
    .replace(/\{host\}/g, host);

  // Tips from the data, most important first. Each says what was seen, what to do, and an example.
  const tips = [];
  const { ch, organic, social, referral, mobilePct, topPage, weakPage, stage, keyEvents, returning, newUsers } = m;
  if (m.sessions === 0) tips.push({ tone: 'red', h: 'No visits in this period', t: 'Check that the Analytics tag is on every page and that the website in this form is correct.', ex: 'Example: open your site, then look at "Realtime overview" here; your own visit should appear within a minute.' });
  if (ch.sessions != null && ch.sessions <= -10) tips.push({ tone: 'red', h: `Sessions fell ${Math.abs(ch.sessions).toFixed(0)}%`, t: 'Find which channel dropped, then refresh the pages that lost traffic.', ex: 'Example: if Organic Search fell, open Search Console > Performance, compare dates and update the pages that lost clicks.' });
  if (ch.sessions != null && ch.sessions >= 10) tips.push({ tone: 'green', h: `Sessions grew ${ch.sessions.toFixed(0)}%`, t: 'Find what worked and repeat it.', ex: topPage ? `Example: "${topPage.title}" is your top page; write 2 related posts and link them to it.` : 'Example: check which channel grew most and publish more in it.' });
  if (organic < 30 && m.sessions > 0) tips.push({ tone: 'amber', h: `Organic search is ${organic.toFixed(0)}% of visits`, t: 'Too few people find you on Google.', ex: `Example: create "{service} in ${m.topCity || 'your city'}" pages and add the city and service to titles and headings.` });
  if (organic >= 50) tips.push({ tone: 'green', h: `Organic search is ${organic.toFixed(0)}% of visits`, t: 'Good: Google is your main source. Protect it.', ex: 'Example: keep updating your top pages every few months and add FAQ schema.' });
  if (social < 3 && stage !== 'starter') tips.push({ tone: 'blue', h: 'Almost no social traffic', t: 'Share every new page and link it from your profiles.', ex: 'Example: post a 30-second video each week with the page link in the bio and the caption.' });
  if (referral < 3 && stage !== 'starter') tips.push({ tone: 'blue', h: 'Few other sites link to you', t: 'Build links from trusted local sites.', ex: 'Example: get listed in local business directories and ask partners for an "Our partners" link.' });
  if (mobilePct > 60) tips.push({ tone: 'blue', h: `${mobilePct.toFixed(0)}% of visits are on mobile`, t: 'Make the phone experience the main one.', ex: 'Example: a sticky "Call now" and WhatsApp button, and text that is readable without zooming.' });
  if (m.t.engagementRate != null && m.t.engagementRate < 50) tips.push({ tone: 'amber', h: `Engagement rate is ${Number(m.t.engagementRate).toFixed(0)}%`, t: 'Visitors leave fast.', ex: 'Example: move the booking or contact button above the fold and cut slow images.' });
  if (weakPage) tips.push({ tone: 'amber', h: `"${weakPage.title}" has a ${Number(weakPage.bounce_rate).toFixed(0)}% bounce rate`, t: `${weakPage.views} views but most people leave.`, ex: 'Example: add a clear next step (button), related links and a short FAQ.' });
  if (keyEvents === 0 && m.sessions > 50) tips.push({ tone: 'amber', h: 'No key events recorded', t: 'You cannot see what brings enquiries.', ex: 'Example: in GA4 mark call clicks and form submits as key events.' });
  if (returning + newUsers > 30 && returning / (returning + newUsers) < 0.1) tips.push({ tone: 'blue', h: 'Few returning visitors', t: 'People visit once and do not return.', ex: 'Example: send a monthly update about {service} and share it by WhatsApp or email.' });
  if (m.topCity) tips.push({ tone: 'gray', h: `Most visitors come from ${m.topCity}`, t: 'Build more content for that area.', ex: `Example: add a "How to reach us from ${m.topCity}" section and Google Business Profile posts mentioning it.` });

  // 3 daily actions: the pool for this stage, rotated by the date; ticked ones are kept for today.
  const pool = POOL.filter(x => x.stage.includes(m.stage));
  const start = (dayNo() + (b?.id || 0)) % pool.length; // rotates by day, and differs between projects
  const todays = [0, 1, 2].map(i => pool[(start + i * 4) % pool.length]).filter((x, i, a) => a.indexOf(x) === i);
  const doneCount = todays.filter(x => done.ids.includes(x.id)).length;

  const sincePct = since && since.days === m.days && since.sessions ? `${m.sessions >= since.sessions ? '+' : ''}${(((m.sessions - since.sessions) / since.sessions) * 100).toFixed(0)}%` : null;
  const st = STAGES[m.stage];
  return (
    <aside className="space-y-4 lg:sticky lg:top-24 self-start">
      <Card title="Your stage" action={<Badge tone={st.tone}>{st.label}</Badge>}>
        <p className="text-13 text-slate-600">About {fmt(Math.round(m.perMonth))} sessions per month. {st.next}</p>
        {sincePct && <p className="text-12 text-slate-500 mt-2">Since your last check ({since.date}): sessions {sincePct}{since.organic != null ? `, organic share ${since.organic.toFixed(0)}% to ${m.organic.toFixed(0)}%` : ''}.</p>}
      </Card>

      <Card title="Today's focus" subtitle={`${b?.name ? `For ${b.name} · ` : ''}${doneCount} of ${todays.length} done · new actions tomorrow`}>
        <ul className="space-y-3">
          {todays.map(x => (
            <li key={x.id} className="text-13">
              <label className="flex gap-2 cursor-pointer">
                <input type="checkbox" className="mt-1" checked={done.ids.includes(x.id)} onChange={() => toggle(x.id)} />
                <span>
                  <span className={`font-semibold ${done.ids.includes(x.id) ? 'line-through text-slate-400' : 'text-slate-800'}`}>{fill(x.t)}</span><br />
                  <span className="text-slate-500">{fill(x.ex)}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Based on your data" subtitle="Updates whenever the numbers change">
        {tips.length ? (
          <ul className="space-y-3.5">
            {tips.slice(0, 6).map((x, i) => (
              <li key={i} className="text-13">
                <div className="flex items-start gap-2"><Badge tone={x.tone}>{x.tone === 'green' ? 'Good' : x.tone === 'red' ? 'Fix' : 'Tip'}</Badge><span className="font-semibold text-slate-800">{x.h}</span></div>
                <div className="text-slate-600 mt-1">{fill(x.t)}</div>
                <div className="text-slate-500 mt-0.5">{fill(x.ex)}</div>
              </li>
            ))}
          </ul>
        ) : <Empty>No issues found. Keep publishing and check again tomorrow.</Empty>}
      </Card>
    </aside>
  );
}

const PERIODS = [['today', 'Today'], ['7d', 'Last 7 days'], ['28d', 'Last 28 days'], ['this_month', 'This month'], ['last_month', 'Last month'], ['90d', 'Last 3 months'], ['365d', 'Last 12 months'], ['this_year', 'This year'], ['all', 'All time'], ['custom', 'Custom range']];
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

/** The period of this page: Today, week, month, year, all time or a custom from-to. It is the same choice as the period in the page header, so every page follows it. */
function PeriodPicker({ sel }) {
  const f = useReportFilter();
  const preset = f.preset === 'default' || !PERIODS.some(x => x[0] === f.preset) ? '28d' : f.preset;
  const change = (v) => {
    if (v === 'custom') { const t = todayIso(); setFilter({ preset: 'custom', from: f.from && f.to ? f.from : t, to: f.from && f.to ? f.to : t }); } else setFilter({ preset: v, from: '', to: '' });
  };
  const date = 'h-9 px-2 rounded text-13 bg-white ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900';
  return (
    <div className="flex flex-wrap items-end gap-2">
      <label className="block">
        <span className="block text-12 font-semibold text-slate-600 mb-1">Period</span>
        <Select className={`${sel} min-w-[150px]`} value={preset} onChange={(e) => change(e.target.value)}>{PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
      </label>
      {preset === 'custom' && (
        <>
          <label className="block"><span className="block text-12 font-semibold text-slate-600 mb-1">From</span><input type="date" className={date} value={f.from || ''} max={f.to || todayIso()} onChange={(e) => e.target.value && setFilter({ preset: 'custom', from: e.target.value, to: f.to || e.target.value })} aria-label="From date" /></label>
          <label className="block"><span className="block text-12 font-semibold text-slate-600 mb-1">To</span><input type="date" className={date} value={f.to || ''} min={f.from || undefined} max={todayIso()} onChange={(e) => e.target.value && setFilter({ preset: 'custom', from: f.from || e.target.value, to: e.target.value })} aria-label="To date" /></label>
        </>
      )}
    </div>
  );
}

/** A long period would draw thousands of points: days are summed into weeks (over four months) or months (over eighteen). */
function rebucket(rows, fields, groupBy) {
  if (!rows || rows.length <= 120) return rows || [];
  const dates = rows.map(x => x.date).sort();
  const span = (new Date(dates[dates.length - 1]) - new Date(dates[0])) / 864e5;
  const key = (d) => { if (span > 540) return d.slice(0, 7); const t = new Date(`${d}T00:00:00`); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const by = new Map();
  rows.forEach(x => {
    const k = `${key(x.date)}|${groupBy ? x[groupBy] : ''}`;
    const cur = by.get(k) || { ...x, date: key(x.date), ...Object.fromEntries(fields.map(f => [f, 0])) };
    fields.forEach(f => { cur[f] += x[f] || 0; });
    by.set(k, cur);
  });
  return [...by.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** The project's own site, its Google account and the period; below it the report. Only rendered once the access checklist is complete. */
function TrafficDashboard({ b, access, view: viewProp, initialView = 'overview' }) {
  const host = access.data?.website?.host || '';
  const conns = useApi('/connections');
  const fv = useFilterVersion(); // the period (shared with the page header) changed: read again
  const days = ({ today: 1, '7d': 7, '28d': 28, '90d': 90, '365d': 365 })[getFilter().preset] || 28;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const [linking, setLinking] = useState(false);
  const [view, setView] = useState(initialView);
  const [tips, setTips] = useState(false); // the stage and today's focus, in a side panel
  const shownView = viewProp || view;
  const requestNo = useRef(0); // only the latest request may update the page

  const load = async (period = days) => {
    const mine = ++requestNo.current;
    setBusy(true); setError(null);
    try {
      const result = await api(`/analytics/ga4/by-email?business_id=${b.id}&days=${period}`);
      if (mine === requestNo.current) setData(result);
    } catch (e) {
      if (mine !== requestNo.current) return;
      setData(null);
      if (e.status === 409) access.recheck(); // access changed on Google's side: show the checklist again
      else setError(e);
    } finally { if (mine === requestNo.current) setBusy(false); }
  };
  useEffect(() => { load(); }, [b.id, fv]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeAccount = async (id) => {
    if (!id || id === access.data?.connection?.id) return;
    setLinking(true);
    try {
      await api(`/businesses/${b.id}/seo/link-account`, { method: 'POST', body: { connection_id: id } });
      await refreshBusinesses();
      setData(null);
      access.recheck(); // the new account must pass the same checklist before any data shows
    } catch (e) { setError(e); } finally { setLinking(false); }
  };

  const account = access.data?.connection;
  const accounts = (conns.data || []).filter(c => c.status === 'active' || c.id === account?.id);
  const sel = 'h-9 px-3 rounded text-13 bg-white ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900';

  return (
    <div className="space-y-3 min-w-0">
      <div className="ai-glass-card rounded px-4 py-3 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-3 min-w-0 flex-1 basis-64">
          <img src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`} alt="" width="40" height="40" className="w-9 h-9 rounded bg-slate-50 ring-1 ring-slate-200 p-1.5 shrink-0" />
          <div className="min-w-0">
            <div className="text-15 font-semibold text-slate-900 truncate">{b.name}</div>
            <a href={b.website?.startsWith('http') ? b.website : `https://${host}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-12.5 text-indigo-600 hover:underline max-w-full"><span className="truncate">{host}</span><ExternalLink size={12} className="shrink-0" /></a>
            <div className="mt-0.5 flex flex-wrap gap-1.5"><Badge tone="green"><ShieldCheck size={11} className="inline -mt-0.5 mr-0.5" />Access complete</Badge><Badge tone="blue">Google Analytics 4</Badge></div>
          </div>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="block">
            <span className="block text-12 font-semibold text-slate-600 mb-1">Google account</span>
            <Select className={`${sel} min-w-[200px] max-w-[260px]`} value={account?.id || ''} disabled={linking || accounts.length < 2} onChange={(e) => changeAccount(Number(e.target.value))} title={accounts.length < 2 ? 'Only one Google account is connected' : 'Switching account re-checks access before showing data'}>
              {accounts.length ? accounts.map(c => <option key={c.id} value={c.id}>{c.email}</option>) : <option value="">{account?.email || '—'}</option>}
            </Select>
          </label>
          <DateRangePicker />
          <Button icon={Lightbulb} onClick={() => setTips(true)} disabled={!data?.matched} title="Your stage and today's focus">Insights</Button>
          <Button variant="primary" icon={RefreshCw} busy={busy} onClick={() => load()}>Refresh</Button>
        </div>
      </div>

      {error && <ErrorNote>{error.message}</ErrorNote>}

      {data?.matched && (
        <div>
          <div className="space-y-3 min-w-0">
            {!viewProp && <Tabs tabs={[{ id: 'overview', label: 'Overview' }, { id: 'snap', label: 'Reports snapshot' }, { id: 'rt', label: 'Locations and events' }, { id: 'rtp', label: 'Page views' }]} value={view} onChange={setView} />}
            {!data.reports?.length && <Empty>Google Analytics returned no report for this property and period.</Empty>}
            {shownView === 'snap' && data.reports.map(r => <Snapshot key={r.property} r={r} />)}
            {shownView === 'overview' && data.reports.map(r => <Report key={r.property} r={r} bizId={b.id} />)}
            {(shownView === 'rt' || shownView === 'rtp') && data.reports.map(r => <PeriodView key={`${r.property}-${shownView}`} r={r} pages={shownView === 'rtp'} />)}
          </div>
          <Drawer open={tips} onClose={() => setTips(false)} title="Your stage and today's focus" subtitle={b.name} width="max-w-md"><Suggestions data={data} b={b} /></Drawer>
        </div>
      )}

      {!data && busy && <LiveLoader pages steps={["Reading the project's Analytics property", 'Loading users, sessions and channels', 'Loading pages, countries and devices']} />}
      {!data && !busy && !error && <Empty>No traffic data yet for {host}.</Empty>}
    </div>
  );
}

/** Website traffic for one project: its own website only, shown after the project's access checklist (website, Google account, Analytics, Search Console) is complete. */
export function BusinessTraffic({ b, view, initialView }) {
  return (
    <div id="website-traffic" className="space-y-3 scroll-mt-24">
      <AccessGate b={b} kind="website" title={`Finish the access steps to see ${b.name}'s website traffic`}>
        {(access) => <TrafficDashboard key={`${b.id}-${access.data?.connection?.id}`} b={b} access={access} view={view} initialView={initialView} />}
      </AccessGate>
    </div>
  );
}

export default function TrafficPage() {
  const { list } = useBusinesses();
  return <SeoShell title="Website Traffic" subtitle="Visitors, sessions, channels, countries and pages from Google Analytics 4, for the selected project's website only" needsBusiness={false} hideSwitcher>{(business) => (!list ? <SkPage header={false} /> : business ? <BusinessTraffic key={business.id} b={business} /> : <Empty>Add a project first: website traffic is shown for the selected project's website only.</Empty>)}</SeoShell>;
}
