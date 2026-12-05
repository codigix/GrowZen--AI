import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, ComposedChart, Bar, Line, AreaChart, Area, PieChart as RPie, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { Search, Eye, Users, FileText, MousePointerClick, Clock, Target, Gauge, Layers, Smartphone, Monitor, Zap, ExternalLink, CheckCircle2, AlertTriangle, ArrowRight, TrendingUp, ShieldCheck, ListChecks } from 'lucide-react';
import { Card, Badge, Meter, SkList } from './SeoUi';
import DataTable from './DataTable';
import { Kpi, COLORS } from './GeoViews';
import { useSxo, fmt, dur, pct, avg, SEV, word, tone, weekOf, short, AX, Gate } from './SxoDashboardPage';

const G = ({ n = 4, children }) => <div className={`grid grid-cols-2 gap-3 ${n === 6 ? 'lg:grid-cols-3 2xl:grid-cols-6' : n === 5 ? 'lg:grid-cols-5' : n === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>{children}</div>;
const Empty = ({ children }) => <div className="py-10 text-center text-13 text-slate-500">{children}</div>;
const col = (v) => (v == null ? '#cbd5e1' : v >= 70 ? '#10b981' : v >= 40 ? '#f59e0b' : '#f43f5e');
const num = (v, d = 1) => (v == null || Number.isNaN(Number(v)) ? '—' : Number(v).toFixed(d));
const pageUrl = (b, path) => `${(b.website || '').replace(/\/$/, '').replace(/^(?!https?:)/, 'https://')}${path}`;

/** Every SXO page reads the same stored Google readings; this waits for them and explains a missing Analytics connection. */
function Frame({ b, need, children }) {
  const x = useSxo(b);
  if (x.ins.error && !x.ins.data) return <Card><p className="text-13 text-rose-700">{x.ins.error.message}</p></Card>;
  if (!x.ins.data) return <SkList rows={6} />;
  const miss = need === 'ga' ? !x.gaOk : need === 'sc' ? !x.scOk : false;
  const what = need === 'ga' ? 'Google Analytics' : 'Search Console';
  const part = need === 'ga' ? x.ga : x.sc;
  return (
    <div className="space-y-4">
      {x.ins.data.refreshing && !x.ins.data.data && <div className="rounded-lg bg-indigo-50 px-4 py-2.5 text-13 text-indigo-800">Reading Google for the first time. This takes a minute: the page fills in by itself.</div>}
      {miss && x.ins.data.data ? <Gate title={`${what} is not connected`}>{part?.message || `Connect ${what} for this site to fill this page.`} <Link to="/search-insights" className="font-semibold text-indigo-700 hover:underline">Connect it</Link></Gate> : children(x)}
    </div>
  );
}

function Donut({ rows, centre, sub }) {
  const total = rows.reduce((n, r) => n + r.value, 0);
  if (!total) return <Empty>Nothing to show yet.</Empty>;
  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="relative h-36 w-36 shrink-0"><ResponsiveContainer width="100%" height="100%"><RPie><Pie data={rows} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>{rows.map((r, i) => <Cell key={r.name} fill={COLORS[i % COLORS.length]} />)}</Pie></RPie></ResponsiveContainer>
        <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-22 font-bold leading-none tabular-nums text-slate-900">{centre}</div><div className="text-11 text-slate-500">{sub}</div></div></div></div>
      <ul className="min-w-[160px] flex-1 space-y-1.5">{rows.map((r, i) => <li key={r.name} className="flex items-center gap-2 text-13"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} /><span className="min-w-0 flex-1 truncate capitalize text-slate-700">{r.name}</span><b className="tabular-nums text-slate-900">{fmt(r.value)}</b><span className="w-11 text-right text-12 text-slate-500">{pct(r.value, total)}%</span></li>)}</ul>
    </div>
  );
}

function Ring({ v, size = 150 }) {
  const C = 2 * Math.PI * 70;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}><svg viewBox="0 0 160 160" className="h-full w-full"><circle cx="80" cy="80" r="70" fill="none" stroke="#e2e8f0" strokeWidth="14" />{v != null && <circle cx="80" cy="80" r="70" fill="none" stroke={col(v)} strokeWidth="14" strokeLinecap="round" strokeDasharray={`${(v / 100) * C} ${C}`} transform="rotate(-90 80 80)" />}</svg>
      <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-32 font-bold leading-none tabular-nums text-slate-900">{v ?? '—'}<span className="text-14 text-slate-400">/100</span></div></div></div></div>
  );
}

const Bars = ({ items }) => <ul className="space-y-3">{items.map(([l, v, hint]) => <li key={l} title={hint}><div className="mb-1 flex justify-between text-13"><span className="text-slate-700">{l}</span><b className={`tabular-nums ${tone(v)}`}>{v == null ? '—' : `${v}%`}</b></div><Meter value={v ?? 0} color={col(v)} height={7} /></li>)}</ul>;

/* ---------------- Search experience ---------------- */
function SearchPage({ b }) {
  return <Frame b={b} need="sc">{(x) => {
    const o = x.sc.overview || {}, tt = o.totals || {}, ctr = tt.ctr > 1 ? tt.ctr : (tt.ctr || 0) * 100;
    const queries = o.queries || [], low = x.sc.low_ctr_pages?.rows || [];
    const qc = [{ id: 'q', header: 'Query', value: r => r.query, cell: r => <span className="font-medium text-slate-900">{r.query}</span>, className: 'px-3 py-2.5' },
      { id: 'c', header: 'Clicks', right: true, first: 'desc', value: r => r.clicks, cell: r => <b className="tabular-nums">{fmt(r.clicks)}</b>, className: 'px-3 py-2.5' },
      { id: 'i', header: 'Impressions', right: true, value: r => r.impressions, cell: r => <span className="tabular-nums">{fmt(r.impressions)}</span>, className: 'px-3 py-2.5' },
      { id: 'r', header: 'CTR', right: true, value: r => r.ctr, cell: r => <span className="tabular-nums">{r.ctr}%</span>, className: 'px-3 py-2.5' },
      { id: 'p', header: 'Position', right: true, value: r => r.position, cell: r => <span className="tabular-nums">{r.position}</span>, className: 'px-3 py-2.5' }];
    return (
      <>
        <G n={4}>
          <Kpi icon={Search} tone="bg-violet-50 text-violet-600" label="Search visibility" value={x.dims[0][1] == null ? '—' : `${x.dims[0][1]}%`} sub="top pages earning usual clicks" />
          <Kpi icon={MousePointerClick} tone="bg-sky-50 text-sky-600" label="Click-through rate" value={`${num(ctr)}%`} sub={`${fmt(tt.clicks)} clicks`} />
          <Kpi icon={TrendingUp} tone="bg-emerald-50 text-emerald-600" label="Avg. position" value={num(tt.position)} sub="in Google results" />
          <Kpi icon={Eye} tone="bg-amber-50 text-amber-600" label="Impressions" value={fmt(tt.impressions)} sub={`last ${x.sc.period?.days || 90} days`} />
        </G>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card title="Search performance" subtitle="Clicks and impressions, week by week">
            {x.scWeeks.length > 1 ? <div className="h-64"><ResponsiveContainer width="100%" height="100%"><ComposedChart data={x.scWeeks} margin={{ top: 8, right: 8, left: -8, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} /><XAxis dataKey="at" tick={AX} axisLine={false} tickLine={false} minTickGap={20} /><YAxis yAxisId="a" tick={AX} axisLine={false} tickLine={false} width={42} /><YAxis yAxisId="b" orientation="right" tick={AX} axisLine={false} tickLine={false} width={46} />
              <Tooltip /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} /><Bar yAxisId="a" dataKey="clicks" name="Clicks" fill="#6366f1" radius={[3, 3, 0, 0]} isAnimationActive={false} /><Line yAxisId="b" type="monotone" dataKey="impressions" name="Impressions" stroke="#c4b5fd" strokeWidth={2} dot={false} isAnimationActive={false} /></ComposedChart></ResponsiveContainer></div> : <Empty>Not enough days of data yet.</Empty>}
          </Card>
          <Card title="Searches by device"><Donut rows={(o.devices || []).map(d => ({ name: d.device, value: d.clicks }))} centre={fmt(tt.clicks)} sub="clicks" /></Card>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title="Top search queries" subtitle="What people typed before seeing your site" pad={false}>{queries.length ? <DataTable bare rows={queries} rowKey={r => r.query} columns={qc} initialSort={{ key: 'c', dir: 'desc' }} pageSize={8} sizes={[8, 25]} search={queries.length > 8} columnsMenu={false} serial={false} minWidth={460} label="queries" exportName="sxo-queries" /> : <Empty>No queries yet.</Empty>}</Card>
          <Card title="Pages that show but are not clicked" subtitle="Clicked clearly less than usual for their position" pad={false}>{low.length ? (
            <ul className="divide-y divide-slate-100">{low.slice(0, 8).map(r => <li key={r.page} className="flex items-center gap-3 px-4 py-2.5 text-13"><span className="min-w-0 flex-1 truncate font-medium text-slate-900" title={r.page}>{r.page.replace(/^https?:\/\/[^/]+/, '') || '/'}</span><span className="text-12 text-slate-500">pos {r.position}</span><Badge tone="amber">{r.ctr}% vs {r.expected_ctr}%</Badge></li>)}</ul>) : <Empty>Every page earns at least the usual click rate.</Empty>}</Card>
        </div>
      </>
    ); }}</Frame>;
}

/* ---------------- User behaviour ---------------- */
function BehaviorPage({ b }) {
  return <Frame b={b} need="ga">{(x) => {
    const t = x.t, wk = {};
    (x.ga.series || []).forEach(d => { const k = weekOf(d.date); const w = (wk[k] = wk[k] || { week: k, users: 0, sessions: 0 }); w.users += d.users; w.sessions += d.sessions; });
    const weeks = Object.values(wk).sort((p, q) => p.week.localeCompare(q.week)).map(w => ({ ...w, at: short(w.week) }));
    const dev = (x.ga.devices?.rows || []).map(r => ({ name: r.device, value: r.sessions }));
    const ret = (x.ga.returning?.rows || []).map(r => ({ name: r.kind, value: r.users }));
    const cities = x.ga.cities?.rows || [];
    return (
      <>
        <G n={4}>
          <Kpi icon={Users} tone="bg-sky-50 text-sky-600" label="Users" value={fmt(t.users)} sub={`${fmt(t.sessions)} visits`} />
          <Kpi icon={Eye} tone="bg-indigo-50 text-indigo-600" label="Page views" value={fmt(t.page_views)} sub="all pages" />
          <Kpi icon={FileText} tone="bg-emerald-50 text-emerald-600" label="Pages / session" value={t.pages_per_session || '—'} sub="pages read per visit" />
          <Kpi icon={MousePointerClick} tone="bg-rose-50 text-rose-600" label="Bounce rate" value={`${t.bounce_rate ?? num(100 - t.engagement_rate)}%`} sub="visits that did not engage" />
        </G>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <Card title="User engagement trend" subtitle="Users and visits, week by week">
            {weeks.length > 1 ? <div className="h-60"><ResponsiveContainer width="100%" height="100%"><AreaChart data={weeks} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}><CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} /><XAxis dataKey="at" tick={AX} axisLine={false} tickLine={false} minTickGap={20} /><YAxis tick={AX} axisLine={false} tickLine={false} width={42} /><Tooltip /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="users" name="Users" stroke="#6366f1" fill="#6366f1" fillOpacity={0.12} strokeWidth={2} dot={false} isAnimationActive={false} /><Area type="monotone" dataKey="sessions" name="Visits" stroke="#0ea5e9" fill="#0ea5e9" fillOpacity={0.08} strokeWidth={2} dot={false} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div> : <Empty>Not enough days of data yet.</Empty>}
          </Card>
          <Card title="Traffic by device"><Donut rows={dev} centre={fmt(t.users)} sub="users" /></Card>
        </div>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title="New and returning visitors" subtitle="Returning visitors engage more when the site works for them">{ret.length ? <><Donut rows={ret} centre={fmt(ret.reduce((n, r) => n + r.value, 0))} sub="users" /><ul className="mt-3 space-y-1 text-12.5 text-slate-600">{(x.ga.returning.rows || []).map(r => <li key={r.kind} className="capitalize">{r.kind}: {r.engagement_rate}% engaged · {r.key_events} conversions</li>)}</ul></> : <Empty>No data yet.</Empty>}</Card>
          <Card title="Where visitors are" subtitle="Top cities" pad={false}>{cities.length ? <ul className="divide-y divide-slate-100">{cities.slice(0, 8).map(c => <li key={c.city} className="flex items-center gap-3 px-4 py-2 text-13"><span className="flex-1 text-slate-800">{c.city}</span><span className="tabular-nums text-slate-700">{fmt(c.sessions)}</span><span className="w-20 text-right text-12 text-slate-500">{c.engagement_rate}% engaged</span></li>)}</ul> : <Empty>No city data yet.</Empty>}</Card>
        </div>
      </>
    ); }}</Frame>;
}

/* ---------------- Content engagement ---------------- */
function ContentPage({ b }) {
  return <Frame b={b} need="ga">{(x) => {
    const t = x.t, rows = x.landing;
    const type = {};
    rows.forEach(r => { const f = r.path === '/' ? 'Home' : `/${r.path.split('/')[1]}/`; const g = (type[f] = type[f] || { f, s: 0, e: 0, n: 0 }); g.s += r.sessions; g.e += r.sessions * r.engagement_rate; g.n += 1; });
    const types = Object.values(type).map(g => ({ name: g.f, rate: Math.round(g.e / (g.s || 1)), pages: g.n, sessions: g.s })).sort((p, q) => q.sessions - p.sessions).slice(0, 7);
    const top = rows.filter(r => r.sessions >= 20).sort((p, q) => q.engagement_rate - p.engagement_rate).slice(0, 8);
    const cols = [{ id: 'p', header: 'Page', value: r => r.path, cell: r => <a href={pageUrl(b, r.path)} target="_blank" rel="noreferrer" className="inline-flex max-w-[260px] items-center gap-1 truncate font-medium text-indigo-700 hover:underline">{r.path}<ExternalLink size={11} /></a>, className: 'px-3 py-2.5' },
      { id: 't', header: 'Avg. time', right: true, value: r => r.avg_engagement_seconds, cell: r => dur(r.avg_engagement_seconds), className: 'px-3 py-2.5 tabular-nums' },
      { id: 'e', header: 'Engagement', right: true, first: 'desc', value: r => r.engagement_rate, cell: r => <b className="tabular-nums">{r.engagement_rate}%</b>, className: 'px-3 py-2.5' },
      { id: 's', header: 'Visits', right: true, value: r => r.sessions, cell: r => fmt(r.sessions), className: 'px-3 py-2.5 tabular-nums' }];
    return (
      <>
        <G n={4}>
          <Kpi icon={Clock} tone="bg-violet-50 text-violet-600" label="Avg. time per visit" value={dur(t.avg_engagement_seconds)} sub="active on the site" />
          <Kpi icon={Layers} tone="bg-sky-50 text-sky-600" label="Scroll rate" value={x.scroll == null ? '—' : `${x.scroll}%`} sub="scroll events per visit" />
          <Kpi icon={Users} tone="bg-emerald-50 text-emerald-600" label="Content interaction" value={`${t.engagement_rate}%`} sub="engaged sessions" />
          <Kpi icon={MousePointerClick} tone="bg-amber-50 text-amber-600" label="Conversion rate" value={x.calc.conv == null ? '—' : `${x.calc.conv}%`} sub="visits with a key event" />
        </G>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title="Engagement by content type" subtitle="Engaged visits by the first folder of the page address">{types.length ? <ul className="space-y-3">{types.map(r => <li key={r.name}><div className="mb-1 flex justify-between text-13"><span className="text-slate-700">{r.name}<span className="ml-1.5 text-11.5 text-slate-400">{r.pages} page{r.pages === 1 ? '' : 's'}</span></span><b className={`tabular-nums ${tone(r.rate)}`}>{r.rate}%</b></div><Meter value={r.rate} color={col(r.rate)} height={7} /></li>)}</ul> : <Empty>No landing pages yet.</Empty>}</Card>
          <Card title="Top engaging pages" subtitle="Pages with at least 20 visits, best engagement first" pad={false}>{top.length ? <DataTable bare rows={top} rowKey={r => r.path} columns={cols} initialSort={{ key: 'e', dir: 'desc' }} pageSize={8} sizes={[8]} columnsMenu={false} serial={false} minWidth={460} label="pages" exportName="sxo-engaging-pages" /> : <Empty>No page has enough visits yet.</Empty>}</Card>
        </div>
      </>
    ); }}</Frame>;
}

/* ---------------- Conversion tracking ---------------- */
function ConversionsPage({ b }) {
  return <Frame b={b} need="ga">{(x) => {
    const t = x.t, ev = x.ga.events?.key || [], ch = x.ga.by_channel || [];
    const converting = x.landing.filter(r => r.key_events > 0).length;
    const chRows = (ch.some(c => c.key_events) ? ch.map(c => ({ name: c.channel, value: c.key_events })) : ch.map(c => ({ name: c.channel, value: c.sessions }))).filter(r => r.value);
    const cc = [{ id: 'e', header: 'Key event', value: r => r.event, cell: r => <span className="font-medium text-slate-900">{r.event}</span>, className: 'px-3 py-2.5' }, { id: 'n', header: 'Count', right: true, first: 'desc', value: r => r.count, cell: r => <b className="tabular-nums">{fmt(r.count)}</b>, className: 'px-3 py-2.5' }];
    return (
      <>
        <G n={4}>
          <Kpi icon={Target} tone="bg-emerald-50 text-emerald-600" label="Total conversions" value={fmt(t.key_events)} sub="key events" extra={x.dChg(x.calc.d.key)} />
          <Kpi icon={TrendingUp} tone="bg-sky-50 text-sky-600" label="Conversion rate" value={x.calc.conv == null ? '—' : `${x.calc.conv}%`} sub="of visits" />
          <Kpi icon={ListChecks} tone="bg-violet-50 text-violet-600" label="Key events set up" value={ev.length} sub="in Analytics" />
          <Kpi icon={FileText} tone="bg-amber-50 text-amber-600" label="Converting pages" value={converting} sub={`of ${x.landing.length} landing pages`} />
        </G>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title="Conversion funnel" subtitle="From visit to conversion"><div className="space-y-2">{x.stages.map(([l, v], i) => <div key={l} className="flex items-center gap-3"><div className="flex-1"><div className="mx-auto flex h-10 items-center justify-center rounded-md text-13 font-bold text-white" style={{ width: `${Math.max(24, ((v || 0) / x.funnelMax) * 100)}%`, background: COLORS[(i + 1) % COLORS.length] }}>{fmt(v)}</div></div><div className="w-32 shrink-0 text-right"><div className="text-12.5 font-semibold text-slate-800">{l}</div><div className="text-11.5 text-slate-500">{i === 0 ? '100%' : `${pct(v, x.stages[0][1]) ?? 0}% of visits`}</div></div></div>)}</div></Card>
          <Card title={ch.some(c => c.key_events) ? 'Conversions by source' : 'Visits by source'} subtitle={ch.some(c => c.key_events) ? 'Where converting visits came from' : 'No conversions are recorded yet, so visits are shown'}><Donut rows={chRows} centre={fmt(chRows.reduce((n, r) => n + r.value, 0))} sub={ch.some(c => c.key_events) ? 'conversions' : 'visits'} /></Card>
        </div>
        <Card title="Key events" subtitle="The actions Analytics counts as conversions" pad={false}>{ev.length ? <DataTable bare rows={ev} rowKey={r => r.event} columns={cc} initialSort={{ key: 'n', dir: 'desc' }} pageSize={8} sizes={[8]} columnsMenu={false} serial={false} minWidth={320} label="events" /> : <div className="p-6"><Gate title="No key events are marked">{x.ga.events?.message}</Gate></div>}</Card>
      </>
    ); }}</Frame>;
}

/* ---------------- Page experience (UX) ---------------- */
function UxPage({ b }) {
  return <Frame b={b}>{(x) => {
    const mScore = x.mobile?.lab?.score ?? null, dScore = x.desktop?.lab?.score ?? null;
    const dev = x.gaOk ? x.ga.devices?.rows || [] : [];
    const mob = dev.find(d => d.device === 'mobile'), mshare = x.gaOk && x.t.sessions && mob ? pct(mob.sessions, dev.reduce((n, d) => n + d.sessions, 0)) : null;
    const issues = [...x.SX.open].sort((p, q) => x.order.indexOf(p.severity) - x.order.indexOf(q.severity)).slice(0, 8);
    return (
      <>
        <G n={4}>
          <Kpi icon={Gauge} tone="bg-violet-50 text-violet-600" label="UX score" value={x.dims[2][1] ?? '—'} sub="Core Web Vitals / lab score" />
          <Kpi icon={Smartphone} tone="bg-sky-50 text-sky-600" label="Mobile speed" value={mScore == null ? '—' : `${mScore}%`} sub="PageSpeed lab score" />
          <Kpi icon={Monitor} tone="bg-emerald-50 text-emerald-600" label="Desktop speed" value={dScore == null ? '—' : `${dScore}%`} sub="PageSpeed lab score" />
          <Kpi icon={Users} tone="bg-amber-50 text-amber-600" label="Mobile visitors" value={mshare == null ? '—' : `${mshare}%`} sub="of all visits" />
        </G>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          <Card title="UX health by category" subtitle="Each area is a share of real readings"><Bars items={x.dims.map(d => [d[0], d[1], d[2]])} /></Card>
          <Card title="Top UX issues" subtitle="Open experience problems on the website" pad={false} action={<Link to="/website-audit" className="text-12.5 font-semibold text-indigo-600 hover:underline">Site audit</Link>}>{issues.length ? <ul className="divide-y divide-slate-100">{issues.map(r => { const [tn, lb] = SEV[r.severity] || SEV.info; return <li key={r.id ?? r.key} className="flex items-center gap-3 px-4 py-2.5 text-13"><span className="min-w-0 flex-1 truncate text-slate-800" title={r.title}>{r.title}</span><Badge tone={tn}>{lb}</Badge></li>; })}</ul> : <Empty>{x.fixes.data ? 'No experience problems are open.' : 'Loading…'}</Empty>}</Card>
        </div>
      </>
    ); }}</Frame>;
}

/* ---------------- Core Web Vitals ---------------- */
const RANK = { green: 0, amber: 1, red: 2, gray: -1 };
function VitalsPage({ b }) {
  return <Frame b={b}>{(x) => {
    if (!x.sp || x.sp.state !== 'ok') return <Card><Empty>{x.spd.data?.refreshing ? 'Measuring the site speed…' : x.sp?.message || 'Speed has not been measured yet.'}</Empty></Card>;
    const f = (blk, k) => blk?.[k];
    const sets = [['Mobile · whole site', x.mobile?.site], ['Mobile · home page', x.mobile?.page], ['Desktop · whole site', x.desktop?.site], ['Desktop · home page', x.desktop?.page]];
    const fv = { lcp: (v) => (v == null ? '—' : `${(v / 1000).toFixed(1)} s`), inp: (v) => (v == null ? '—' : `${Math.round(v)} ms`), cls: (v) => (v == null ? '—' : v >= 1 ? (v / 100).toFixed(2) : Number(v).toFixed(2)) };
    const main = x.mobile?.site || x.mobile?.page || x.desktop?.site || x.desktop?.page;
    const worst = main ? ['lcp', 'inp', 'cls'].map(k => word(main[k]?.rating)).sort((p, q) => RANK[q[0]] - RANK[p[0]])[0] : ['gray', 'No data'];
    const cell = (blk, k) => { const m = f(blk, k); const [tn, lb] = word(m?.rating); return m ? <span className="inline-flex items-center gap-2"><b className="tabular-nums text-slate-900">{fv[k](m.p75)}</b><Badge tone={tn}>{lb}</Badge></span> : <span className="text-slate-300">—</span>; };
    return (
      <>
        <G n={4}>
          <Kpi icon={ShieldCheck} tone="bg-violet-50 text-violet-600" label="Overall CWV status" value={worst[1]} sub="worst of the three vitals" />
          {[['lcp', 'LCP', 'Largest Contentful Paint'], ['inp', 'INP', 'Interaction to Next Paint'], ['cls', 'CLS', 'Cumulative Layout Shift']].map(([k, n, d]) => { const m = main?.[k]; const [tn, lb] = word(m?.rating); return <Kpi key={k} icon={Zap} tone={tn === 'green' ? 'bg-emerald-50 text-emerald-600' : tn === 'red' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'} label={n} value={m ? fv[k](m.p75) : '—'} sub={`${d} · ${lb}`} />; })}
        </G>
        <Card title="Real visitors: mobile and desktop" subtitle="75th percentile of Chrome visitors over 28 days" pad={false}>
          <div className="overflow-x-auto"><table className="w-full text-13"><thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2 text-left font-semibold">Where</th><th className="px-4 py-2 text-left font-semibold">LCP</th><th className="px-4 py-2 text-left font-semibold">INP</th><th className="px-4 py-2 text-left font-semibold">CLS</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{sets.map(([l, blk]) => <tr key={l}><td className="px-4 py-2.5 font-medium text-slate-800">{l}</td><td className="px-4 py-2.5">{cell(blk, 'lcp')}</td><td className="px-4 py-2.5">{cell(blk, 'inp')}</td><td className="px-4 py-2.5">{cell(blk, 'cls')}</td></tr>)}</tbody></table></div>
        </Card>
        <Card title="Lab test" subtitle="One controlled PageSpeed run of the home page">
          <div className="grid gap-4 md:grid-cols-2">{[['Mobile', x.mobile?.lab], ['Desktop', x.desktop?.lab]].map(([n, lab]) => lab ? (
            <div key={n} className="rounded-xl bg-slate-50 p-4 ring-1 ring-inset ring-slate-100"><div className="mb-2 flex items-center justify-between"><b className="text-14 text-slate-900">{n}</b><b className={`text-20 tabular-nums ${tone(lab.score)}`}>{lab.score ?? '—'}</b></div>
              <ul className="space-y-1.5 text-13">{[['LCP', lab.lcp], ['TBT', lab.tbt], ['CLS', lab.cls]].map(([k, m]) => { const [tn, lb] = word(m?.rating); return <li key={k} className="flex items-center gap-2"><span className="w-10 font-semibold text-slate-700">{k}</span><span className="flex-1 tabular-nums text-slate-800">{m?.display || '—'}</span><Badge tone={tn}>{lb}</Badge></li>; })}</ul></div>) : null)}</div>
        </Card>
      </>
    ); }}</Frame>;
}

/* ---------------- SXO audit ---------------- */
function AuditPage({ b }) {
  return <Frame b={b}>{(x) => {
    const finds = [...x.SX.open].sort((p, q) => x.order.indexOf(p.severity) - x.order.indexOf(q.severity)).slice(0, 8);
    return (
      <>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <Card title="Overall SXO health" subtitle={`${x.dims.filter(d => d[1] != null).length} of 5 areas measured`}>
            <div className="flex flex-wrap items-center gap-6"><Ring v={x.score} /><div className="grid min-w-[200px] flex-1 grid-cols-2 gap-2">{x.dims.map(d => <div key={d[0]} className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-inset ring-slate-100"><div className="truncate text-11.5 text-slate-500">{d[0]}</div><div className={`text-20 font-bold tabular-nums ${tone(d[1])}`}>{d[1] == null ? '—' : `${d[1]}%`}</div></div>)}</div></div>
          </Card>
          <Card title="Score by category" subtitle="How each area is worked out is shown on hover"><Bars items={x.dims.map(d => [d[0], d[1], d[2]])} /></Card>
        </div>
        <Card title={`Audit findings (${x.SX.open.length})`} subtitle="Open problems that shape the visitor’s experience" pad={false} action={<Link to="/website-audit" className="text-12.5 font-semibold text-indigo-600 hover:underline">Run the site audit</Link>}>
          {finds.length ? <ul className="divide-y divide-slate-100">{finds.map(r => { const [tn, lb] = SEV[r.severity] || SEV.info; return <li key={r.id ?? r.key} className="flex items-center gap-3 px-4 py-3"><AlertTriangle size={15} className={`shrink-0 ${tn === 'red' ? 'text-rose-500' : tn === 'amber' ? 'text-amber-500' : 'text-slate-400'}`} /><div className="min-w-0 flex-1"><div className="truncate text-13.5 font-medium text-slate-900">{r.title}</div>{r.why && <div className="line-clamp-1 text-12 text-slate-500">{r.why}</div>}</div><Badge tone={tn}>{lb}</Badge>{r.link && <Link to={r.link} className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Fix</Link>}</li>; })}</ul> : <Empty>{x.fixes.data ? 'No experience problems are open.' : 'Loading…'}</Empty>}
        </Card>
      </>
    ); }}</Frame>;
}

/* ---------------- Recommendations ---------------- */
function RecsPage({ b }) {
  const [f, setF] = useState('all');
  return <Frame b={b}>{(x) => {
    const rows = x.SX.open.map(r => ({ ...r, pr: (SEV[r.severity] || SEV.info)[1] }));
    const n = (k) => rows.filter(r => r.pr === k).length;
    const shown = f === 'all' ? rows : rows.filter(r => r.pr === f);
    const cols = [{ id: 'r', header: 'Recommendation', value: r => r.title, cell: r => <div className="min-w-[260px] max-w-[460px]"><div className="font-semibold text-slate-900">{r.title}</div>{r.why && <div className="mt-0.5 line-clamp-2 text-12 text-slate-500">{r.why}</div>}</div>, className: 'px-3 py-2.5' },
      { id: 'c', header: 'Category', value: r => r.area_label || r.area, cell: r => <span className="whitespace-nowrap text-12.5 text-slate-600">{r.area_label || (r.area === 'local' ? 'Listings' : 'Website')}</span>, className: 'px-3 py-2.5' },
      { id: 'p', header: 'Priority', value: r => x.order.indexOf(r.severity), cell: r => <Badge tone={(SEV[r.severity] || SEV.info)[0]}>{r.pr}</Badge>, className: 'px-3 py-2.5' },
      { id: 'i', header: 'Est. impact', right: true, value: r => r.points ?? -1, cell: r => (r.points ? <b className="text-emerald-700">+{r.points} pts</b> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5 tabular-nums whitespace-nowrap' },
      { id: 's', header: 'Status', value: r => (r.overdue ? 0 : 1), cell: r => (r.overdue ? <Badge tone="red">Overdue</Badge> : r.due_on ? <Badge tone="amber">Due {short(r.due_on)}</Badge> : <Badge tone="gray">To do</Badge>), className: 'px-3 py-2.5 whitespace-nowrap' },
      { id: 'g', header: '', cell: r => (r.link ? <Link to={r.link} className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Fix</Link> : null), className: 'px-3 py-2.5 text-right' }];
    return (
      <Card title={`Recommendations (${rows.length})`} subtitle="Every open experience fix, with what it is worth" pad={false}
        action={<div className="flex gap-1">{[['all', `All (${rows.length})`], ['High', `High (${n('High')})`], ['Medium', `Medium (${n('Medium')})`], ['Low', `Low (${n('Low')})`]].map(([k, l]) => <button key={k} type="button" onClick={() => setF(k)} className={`h-8 cursor-pointer rounded-md px-2.5 text-12.5 font-semibold ${f === k ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>)}</div>}>
        {shown.length ? <DataTable bare rows={shown} rowKey={r => r.id ?? r.key} columns={cols} initialSort={{ key: 'p', dir: 'asc' }} pageSize={10} sizes={[10, 25, 50]} search searchPlaceholder="Search recommendations" columnsMenu={false} serial={false} exportName="sxo-recommendations" label="recommendations" minWidth={760} /> : <Empty>{x.fixes.data ? 'No recommendations in this group.' : 'Loading…'}</Empty>}
      </Card>
    ); }}</Frame>;
}

export const TAB_PAGES = { search: SearchPage, behavior: BehaviorPage, content: ContentPage, conversions: ConversionsPage, ux: UxPage, vitals: VitalsPage, audit: AuditPage, recommendations: RecsPage };
