import React, { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, PieChart as RPie, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { Gauge, Search, Users, Target, Clock, MousePointerClick, Eye, FileText, ArrowRight, ExternalLink, CheckCircle2, AlertTriangle, PlugZap, Zap } from 'lucide-react';
import { SeoShell, Card, Badge, Meter, SkList } from './SeoUi';
import { TAB_PAGES } from './SxoTabs';
import { useApi, usePoll } from './seoApi';
import { Kpi, COLORS } from './GeoViews';

export const AX = { fontSize: 11, fill: '#64748b' };
export const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
export const dur = (s) => (s == null ? '—' : `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s`);
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
export const avg = (a) => { const v = a.filter(x => x != null); return v.length ? Math.round(v.reduce((n, x) => n + x, 0) / v.length) : null; };
const SXO_RE = /speed|perf|vital|lcp|cls|mobile|viewport|image|alt|redirect|broken|404|heading|h1|readab|title|description|link/i;
export const SEV = { critical: ['red', 'High'], serious: ['red', 'High'], warning: ['amber', 'Medium'], info: ['gray', 'Low'] };
const good = (r) => (/FAST|GOOD/i.test(r || '') ? 100 : /SLOW|POOR/i.test(r || '') ? 20 : r ? 60 : null);
export const word = (r) => (/FAST|GOOD/i.test(r || '') ? ['green', 'Good'] : /SLOW|POOR/i.test(r || '') ? ['red', 'Poor'] : r ? ['amber', 'Needs work'] : ['gray', 'No data']);
export const tone = (v) => (v == null ? 'text-slate-400' : v >= 70 ? 'text-emerald-600' : v >= 40 ? 'text-amber-600' : 'text-rose-600');
const bar = (v) => (v == null ? '#cbd5e1' : v >= 70 ? '#10b981' : v >= 40 ? '#f59e0b' : '#f43f5e');
export const weekOf = (d) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
export const short = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export function Gate({ title, children }) {
  return <div className="flex items-start gap-3 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-4 text-13 text-slate-600"><PlugZap size={17} className="mt-0.5 shrink-0 text-slate-400" /><div><b className="text-slate-800">{title}</b><div className="mt-0.5">{children}</div></div></div>;
}

export function useSxo(b) {
  const ins = useApi(`/businesses/${b.id}/search-insights`);
  const spd = useApi(`/businesses/${b.id}/search-insights/speed`);
  const fixes = useApi(`/businesses/${b.id}/fix-plan`);
  usePoll(() => ins.reload(true), Boolean(ins.data?.refreshing), 4000);
  usePoll(() => spd.reload(true), Boolean(spd.data?.refreshing), 4000);
  const ga = ins.data?.data?.analytics, sc = ins.data?.data?.search_console;
  const gaOk = ga?.state === 'ok', scOk = sc?.state === 'ok';
  const t = gaOk ? ga.totals : null;
  const landing = gaOk ? ga.landing_pages?.rows || [] : [];
  const sp = spd.data?.data, vitals = sp?.state === 'ok' ? (sp.mobile?.site || sp.mobile?.page || sp.desktop?.site || sp.desktop?.page) : null;
  const lab = sp?.state === 'ok' ? sp.mobile?.lab : null;

  const calc = useMemo(() => {
    if (!gaOk) return {};
    const organic = landing.reduce((n, r) => n + (r.sessions || 0), 0);
    const engaged = Math.round((t.sessions || 0) * (t.engagement_rate || 0) / 100);
    const conv = t.sessions ? Math.round((t.key_events * 1000) / t.sessions) / 10 : null;
    const s = ga.series || [], half = Math.floor(s.length / 2);
    const sum = (arr, k) => arr.reduce((n, x) => n + (x[k] || 0), 0);
    const cmp = (k) => { const a = sum(s.slice(half), k), z = sum(s.slice(0, half)); return z ? Math.round(((a - z) / z) * 100) : null; };
    const wk = {};
    s.forEach(x => { const k = weekOf(x.date); (wk[k] = wk[k] || { week: k, sessions: 0, key_events: 0 }); wk[k].sessions += x.sessions; wk[k].key_events += x.key_events; });
    const weeksArr = Object.values(wk).sort((a, z) => a.week.localeCompare(z.week)).map(w => ({ ...w, at: short(w.week) }));
    const big = landing.filter(r => r.sessions >= 20);
    return { organic, engaged, conv, d: { sessions: cmp('sessions'), users: cmp('users'), key: cmp('key_events') }, weeksArr, big };
  }, [gaOk, ga, t, landing]);

  // SXO score = the average of the five areas below; each is a plain share worked out from real readings
  const dims = useMemo(() => {
    const scPages = scOk ? sc.overview?.pages || [] : [];
    const lowCtr = scOk ? (sc.low_ctr_pages?.rows || []).length : 0;
    const vit = vitals ? avg([good(vitals.lcp?.rating), good(vitals.inp?.rating), good(vitals.cls?.rating)]) : (lab?.score ?? null);
    const big = calc.big || [];
    return [
      ['Search visibility', scPages.length ? Math.max(0, pct(scPages.length - lowCtr, scPages.length)) : null, 'top pages that get at least the usual clicks for their position', Search],
      ['Content experience', big.length ? pct(big.filter(r => r.engagement_rate >= 40).length, big.length) : null, 'landing pages where 40%+ of visits engage', FileText],
      ['Page experience (UX)', vit, vitals ? 'Core Web Vitals rated good by real visitors' : 'PageSpeed lab score', Zap],
      ['User engagement', gaOk ? Math.round(t.engagement_rate) : null, 'of visits are engaged sessions', Users],
      ['Conversion optimisation', big.length ? pct(big.filter(r => r.key_events > 0).length, big.length) : null, 'landing pages that produce at least one conversion', Target],
    ];
  }, [sc, scOk, vitals, lab, calc.big, gaOk, t]);
  const score = avg(dims.map(x => x[1]));
  const donut = dims.filter(x => x[1] != null).map(x => ({ name: x[0], value: x[1] }));

  const SX = useMemo(() => {
    const pick = (x) => ['seo', 'local'].includes(x.area) && SXO_RE.test(`${x.key} ${x.title}`);
    return { open: (fixes.data?.open || []).filter(pick), closed: (fixes.data?.closed || []).filter(pick) };
  }, [fixes.data]);
  const order = ['critical', 'serious', 'warning', 'info'];
  const top = [...SX.open].sort((a, z) => order.indexOf(a.severity) - order.indexOf(z.severity)).slice(0, 5);
  const cnt = (k) => SX.open.filter(x => x.severity === k).length;

  const stages = gaOk ? [['Organic visits', t.sessions], ['Engaged sessions', calc.engaged], ['Conversions', t.key_events]] : [];
  const funnelMax = Math.max(1, ...stages.map(s => s[1] || 0));
  const scroll = gaOk && ga.event_counts?.scroll != null && t.sessions ? Math.min(100, Math.round((ga.event_counts.scroll / t.sessions) * 100)) : null;
  const dChg = (v) => (v == null ? null : <span className={v >= 0 ? 'text-emerald-600' : 'text-rose-600'}>{v >= 0 ? '+' : ''}{v}% <span className="text-slate-400">vs previous half</span></span>);

  const scWeeks = useMemo(() => {
    const wk = {};
    (scOk ? sc.overview?.series || [] : []).forEach(x => { const k = weekOf(x.date); const w = (wk[k] = wk[k] || { week: k, clicks: 0, impressions: 0 }); w.clicks += x.clicks; w.impressions += x.impressions; });
    return Object.values(wk).sort((p, q) => p.week.localeCompare(q.week)).map(w => ({ ...w, at: short(w.week) }));
  }, [sc, scOk]);
  const mobile = sp?.state === 'ok' ? sp.mobile : null, desktop = sp?.state === 'ok' ? sp.desktop : null;
  return { ins, spd, fixes, ga, sc, gaOk, scOk, t, landing, sp, vitals, lab, calc, dims, score, donut, SX, top, cnt, stages, funnelMax, scroll, dChg, order, scWeeks, mobile, desktop, b };
}

function Dashboard({ b }) {
  const { ins, spd, fixes, ga, sc, gaOk, scOk, t, landing, sp, vitals, lab, calc, dims, score, donut, SX, top, cnt, stages, funnelMax, scroll, dChg, order, scWeeks, mobile, desktop } = useSxo(b);
  if (ins.error && !ins.data) return <Card><p className="text-13 text-rose-700">{ins.error.message}</p></Card>;
  if (!ins.data) return <SkList rows={6} />;
  const waiting = ins.data.refreshing && !ins.data.data;

  return (
    <div className="space-y-4">
      {waiting && <div className="rounded-lg bg-indigo-50 px-4 py-2.5 text-13 text-indigo-800">Reading Google Analytics and Search Console for the first time. This takes a minute: the dashboard fills in by itself.</div>}
      {!gaOk && ins.data.data && <Gate title="Google Analytics is not connected">{ga?.message || 'Connect Google Analytics 4 for this site to see visits, engagement and conversions.'} <Link to="/search-insights?tab=analytics" className="font-semibold text-indigo-700 hover:underline">Connect it</Link></Gate>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">
        <Kpi icon={Gauge} tone="bg-violet-50 text-violet-600" label="SXO score" value={score == null ? '—' : <>{score}<span className="text-16 text-slate-400">/100</span></>} sub={`${dims.filter(x => x[1] != null).length} of 5 areas measured`} />
        <Kpi icon={Search} tone="bg-sky-50 text-sky-600" label="Organic traffic" value={gaOk ? fmt(calc.organic) : '—'} sub="visits from Google search" extra={gaOk ? dChg(calc.d.sessions) : null} />
        <Kpi icon={Users} tone="bg-indigo-50 text-indigo-600" label="Engaged sessions" value={gaOk ? fmt(calc.engaged) : '—'} sub={gaOk ? `${t.engagement_rate}% of ${fmt(t.sessions)} visits` : ''} />
        <Kpi icon={Target} tone="bg-emerald-50 text-emerald-600" label="Conversion rate" value={calc.conv == null ? '—' : `${calc.conv}%`} sub={gaOk ? `${fmt(t.key_events)} key events` : ''} extra={gaOk ? dChg(calc.d.key) : null} />
        <Kpi icon={Clock} tone="bg-amber-50 text-amber-600" label="Avg. engagement time" value={gaOk ? dur(t.avg_engagement_seconds) : '—'} sub="per visit" />
        <Kpi icon={MousePointerClick} tone="bg-rose-50 text-rose-600" label="Bounce rate" value={gaOk ? `${t.bounce_rate || Math.round((100 - t.engagement_rate) * 10) / 10}%` : '—'} sub="visits that did not engage" />
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,3fr)]">
        <Card title="SXO performance trend" subtitle="Visits and conversions, week by week">
          {calc.weeksArr?.length > 1 ? (
            <div className="h-60"><ResponsiveContainer width="100%" height="100%"><LineChart data={calc.weeksArr} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} /><XAxis dataKey="at" tick={AX} axisLine={false} tickLine={false} minTickGap={20} />
              <YAxis yAxisId="a" tick={AX} axisLine={false} tickLine={false} width={44} allowDecimals={false} /><YAxis yAxisId="b" orientation="right" tick={AX} axisLine={false} tickLine={false} width={34} allowDecimals={false} />
              <Tooltip /><Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
              <Line yAxisId="a" type="monotone" dataKey="sessions" name="Visits" stroke="#6366f1" strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line yAxisId="b" type="monotone" dataKey="key_events" name="Conversions" stroke="#10b981" strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart></ResponsiveContainer></div>
          ) : <div className="py-12 text-center text-13 text-slate-500">{gaOk ? 'Not enough days of data yet.' : 'Connect Google Analytics to draw the trend.'}</div>}
        </Card>

        <Card title="SXO score breakdown" subtitle="The score is the average of these five areas">
          <div className="flex flex-wrap items-center gap-4">
            <div className="relative h-36 w-36 shrink-0">
              {donut.length ? <ResponsiveContainer width="100%" height="100%"><RPie><Pie data={donut} dataKey="value" innerRadius="66%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>{donut.map((x, i) => <Cell key={x.name} fill={COLORS[i % COLORS.length]} />)}</Pie></RPie></ResponsiveContainer> : <div className="h-full w-full rounded-full border-[14px] border-slate-100" />}
              <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-24 font-bold leading-none tabular-nums text-slate-900">{score ?? '—'}</div><div className="text-11 text-slate-500">SXO score</div></div></div>
            </div>
            <ul className="min-w-[190px] flex-1 space-y-2">{dims.map(([l, v, hint, Ic], i) => (
              <li key={l} title={hint} className="flex items-center gap-2 text-13"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: v == null ? '#cbd5e1' : COLORS[donut.findIndex(x => x.name === l) % COLORS.length] }} /><span className="min-w-0 flex-1 truncate text-slate-700">{l}</span><b className={`tabular-nums ${tone(v)}`}>{v == null ? '—' : `${v}%`}</b></li>))}</ul>
          </div>
        </Card>

        <Card title="Core Web Vitals" subtitle="Real visitors, mobile (Chrome data)">
          {vitals ? (
            <ul className="divide-y divide-slate-100">{[['LCP', 'Loading', vitals.lcp, (v) => `${(v / 1000).toFixed(1)} s`], ['INP', 'Responsiveness', vitals.inp, (v) => `${Math.round(v)} ms`], ['CLS', 'Stability', vitals.cls, (v) => (v >= 1 ? (v / 100).toFixed(2) : Number(v).toFixed(2))]].map(([k, n, m, f]) => {
              const [tn, lb] = word(m?.rating);
              return <li key={k} className="flex items-center gap-3 py-3"><span className="w-10 text-14 font-bold text-slate-900">{k}</span><span className="min-w-0 flex-1 text-12 text-slate-500">{n}</span><b className="tabular-nums text-slate-900">{m?.p75 != null ? f(m.p75) : '—'}</b><Badge tone={tn}>{lb}</Badge></li>;
            })}</ul>
          ) : lab ? (
            <ul className="divide-y divide-slate-100">{[['LCP', 'Loading', lab.lcp?.display, lab.lcp?.rating], ['TBT', 'Blocking time', lab.tbt?.display, lab.tbt?.rating], ['CLS', 'Stability', lab.cls?.display, lab.cls?.rating]].map(([k, n, v, r]) => { const [tn, lb] = word(r); return <li key={k} className="flex items-center gap-3 py-3"><span className="w-10 text-14 font-bold text-slate-900">{k}</span><span className="min-w-0 flex-1 text-12 text-slate-500">{n}</span><b className="tabular-nums text-slate-900">{v || '—'}</b><Badge tone={tn}>{lb}</Badge></li>; })}<li className="pt-2 text-11.5 text-slate-400">Lab test: no real-visitor data yet.</li></ul>
          ) : <div className="py-8 text-center text-13 text-slate-500">{spd.data?.refreshing ? 'Measuring the site speed…' : sp?.message || 'Speed has not been measured yet.'}</div>}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="User behaviour overview" subtitle="What visitors do on the site">
          {gaOk ? <div className="grid grid-cols-2 gap-3">{[[Eye, 'Page views', fmt(t.page_views)], [Users, 'Users', fmt(t.users)], [FileText, 'Pages / session', t.pages_per_session || '—'], [MousePointerClick, 'Bounce rate', `${t.bounce_rate ?? Math.round((100 - t.engagement_rate) * 10) / 10}%`]].map(([Ic, l, v]) => (
            <div key={l} className="rounded-xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-100"><div className="flex items-center gap-1.5 text-12 text-slate-500"><Ic size={13} />{l}</div><div className="mt-1 text-22 font-bold tabular-nums text-slate-900">{v}</div></div>))}</div>
            : <Gate title="Needs Google Analytics">Visits, users and pages per session come from Analytics 4.</Gate>}
        </Card>

        <Card title="Content engagement" subtitle="How visitors respond to the pages">
          {gaOk ? <ul className="space-y-3.5">{[['Avg. time on site', dur(t.avg_engagement_seconds), Math.min(100, Math.round((t.avg_engagement_seconds / 180) * 100))], ['Scroll rate', scroll == null ? '—' : `${scroll}%`, scroll], ['Engaged sessions', `${t.engagement_rate}%`, t.engagement_rate], ['Conversion rate', calc.conv == null ? '—' : `${calc.conv}%`, calc.conv == null ? null : Math.min(100, calc.conv * 5)]].map(([l, v, w]) => (
            <li key={l}><div className="mb-1 flex justify-between text-13"><span className="text-slate-700">{l}</span><b className="tabular-nums text-slate-900">{v}</b></div><Meter value={w ?? 0} color="#6366f1" height={7} /></li>))}</ul>
            : <Gate title="Needs Google Analytics">Time, scrolling and engagement come from Analytics 4.</Gate>}
          {gaOk && <p className="mt-3 text-11.5 text-slate-400">Time bar: 3 minutes is full. Scroll rate: scroll events per visit.</p>}
        </Card>

        <Card title="Conversion funnel" subtitle="From visit to conversion">
          {gaOk ? (
            <div className="space-y-2">{stages.map(([l, v], i) => (
              <div key={l} className="flex items-center gap-3"><div className="flex-1"><div className="mx-auto flex h-9 items-center justify-center rounded-md text-13 font-bold text-white" style={{ width: `${Math.max(22, ((v || 0) / funnelMax) * 100)}%`, background: COLORS[(i + 1) % COLORS.length] }}>{fmt(v)}</div></div>
                <div className="w-28 shrink-0 text-right"><div className="text-12.5 font-semibold text-slate-800">{l}</div><div className="text-11.5 text-slate-500">{i === 0 ? '100%' : `${pct(v, stages[0][1]) ?? 0}% of visits`}</div></div></div>))}</div>
          ) : <Gate title="Needs Google Analytics">The funnel is built from visits, engaged sessions and key events.</Gate>}
          {gaOk && !t.key_events && <p className="mt-3 text-11.5 text-amber-700">No key events are marked in Analytics: mark form sends, calls and bookings as key events to see conversions.</p>}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,3fr)_minmax(0,4fr)]">
        <Card title="Top SXO landing pages" subtitle="Pages that bring Google visitors, and what they do next" pad={false} action={<Link to="/search-insights?tab=analytics" className="text-12.5 font-semibold text-indigo-600 hover:underline">All pages</Link>}>
          {landing.length ? (
            <div className="overflow-x-auto"><table className="w-full text-13"><thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr><th className="px-3 py-2 text-left font-semibold">#</th><th className="px-3 py-2 text-left font-semibold">Landing page</th><th className="px-3 py-2 text-right font-semibold">Visits</th><th className="px-3 py-2 text-right font-semibold">Engagement</th><th className="px-3 py-2 text-right font-semibold">Conv. rate</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{landing.slice(0, 5).map((r, i) => (
                <tr key={r.path}><td className="px-3 py-2 text-slate-400">{i + 1}</td><td className="max-w-[240px] px-3 py-2"><a href={`${(b.website || '').replace(/\/$/, '').replace(/^(?!https?:)/, 'https://')}${r.path}`} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1 truncate font-medium text-indigo-700 hover:underline">{r.path}<ExternalLink size={11} className="shrink-0" /></a></td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(r.sessions)}</td><td className="px-3 py-2 text-right tabular-nums">{dur(r.avg_engagement_seconds)}<span className="block text-11 text-slate-400">{r.engagement_rate}% engaged</span></td><td className="px-3 py-2 text-right tabular-nums">{r.conversion_rate}%</td></tr>))}</tbody></table></div>
          ) : <div className="px-5 py-8 text-center text-13 text-slate-500">{gaOk ? 'No organic landing page has enough visits yet.' : 'Connect Google Analytics to see landing pages.'}</div>}
        </Card>

        <Card title="SXO audit summary" subtitle="Experience problems on the website" action={<Link to="/website-audit" className="text-12.5 font-semibold text-indigo-600 hover:underline">Open audit</Link>}>
          {fixes.data ? (
            <div className="space-y-3">
              <ul className="space-y-2">{[['Critical or serious', cnt('critical') + cnt('serious'), '#f43f5e'], ['Warnings', cnt('warning'), '#f59e0b'], ['Notes', cnt('info'), '#94a3b8'], ['Fixed', SX.closed.length, '#10b981']].map(([l, v, c]) => (
                <li key={l} className="flex items-center gap-2 text-13"><span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} /><span className="flex-1 text-slate-700">{l}</span><b className="tabular-nums text-slate-900">{v}</b></li>))}</ul>
              <div><div className="mb-1 flex justify-between text-12 text-slate-500"><span>Fixed so far</span><span>{pct(SX.closed.length, SX.closed.length + SX.open.length) ?? 0}%</span></div><Meter value={pct(SX.closed.length, SX.closed.length + SX.open.length) ?? 0} color="#10b981" height={7} /></div>
              {!SX.open.length && !SX.closed.length && <p className="text-12 text-slate-500">No experience problems are recorded. Run the site audit to find them.</p>}
            </div>) : <SkList rows={3} avatar={false} />}
        </Card>

        <Card title="Top recommendations" subtitle="Biggest experience fixes first" action={<Link to="/plan/sxo" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">View all<ArrowRight size={12} /></Link>}>
          {top.length ? <ul className="divide-y divide-slate-100">{top.map(x => { const [tn, lb] = SEV[x.severity] || SEV.info; return (
            <li key={x.id ?? x.key} className="flex items-center gap-2 py-2"><AlertTriangle size={14} className={`shrink-0 ${tn === 'red' ? 'text-rose-500' : tn === 'amber' ? 'text-amber-500' : 'text-slate-400'}`} />{x.link ? <Link to={x.link} className="min-w-0 flex-1 truncate text-13 text-slate-800 hover:text-indigo-700" title={x.title}>{x.title}</Link> : <span className="min-w-0 flex-1 truncate text-13 text-slate-800" title={x.title}>{x.title}</span>}<Badge tone={tn}>{lb}</Badge></li>); })}</ul>
            : <div className="flex items-center gap-2 py-4 text-13 text-slate-600"><CheckCircle2 size={16} className="text-emerald-500" />{fixes.data ? 'No experience fixes are open.' : 'Loading…'}</div>}
        </Card>
      </div>
      <p className="text-11.5 text-slate-400">Analytics and Search Console cover the last {ga?.period?.days || sc?.period?.days || 90} days{ins.data.fetched_at ? ` · read ${new Date(ins.data.fetched_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}. “Previous half” compares the second half of that period with the first.</p>
    </div>
  );
}

export const SXO_TABS = [
  ['overview', 'Overview'], ['search', 'Search experience'], ['behavior', 'User behaviour'], ['content', 'Content engagement'], ['conversions', 'Conversion tracking'],
  ['ux', 'Page experience'], ['vitals', 'Core Web Vitals'], ['audit', 'SXO audit'], ['recommendations', 'Recommendations'],
];
const TITLES = { overview: ['SXO Dashboard', 'Search Experience Optimization: align search visibility with a great user experience to drive engagement and conversions'],
  search: ['Search Experience', 'Understand how users find, evaluate and experience your website from search'], behavior: ['User Behaviour', 'Analyse how users interact with your website and identify experience improvements'],
  content: ['Content Engagement', 'Measure how users engage with your content and identify what drives more value'], conversions: ['Conversion Tracking', 'Track key conversions, goals and the user actions that drive business results'],
  ux: ['Page Experience (UX)', 'Evaluate the overall user experience of your website, including usability and accessibility'], vitals: ['Core Web Vitals', "Monitor your website's real-world performance and loading experience"],
  audit: ['SXO Audit', 'Comprehensive SXO audit to identify search, experience and conversion gaps'], recommendations: ['SXO Recommendations', 'Actionable recommendations to improve search experience, engagement and conversions'] };

function Tab({ b, tab }) {
  const Page = tab === 'overview' ? Dashboard : TAB_PAGES[tab];
  return <Page b={b} />;
}

export default function SxoDashboardPage() {
  const { tab: raw } = useParams();
  const tab = TITLES[raw] ? raw : 'overview';
  return (
    <SeoShell title={TITLES[tab][0]} subtitle={TITLES[tab][1]}>
      {(b) => (
        <>
          <Tab key={`${b.id}-${tab}`} b={b} tab={tab} />
        </>
      )}
    </SeoShell>
  );
}
