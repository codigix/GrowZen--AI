import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, ComposedChart, Area, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, PieChart, Pie, Cell } from 'recharts';
import { Eye, Phone, Navigation, MousePointerClick, Star, ChevronDown, ChevronUp, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { useApi } from './seoApi';
import { Card, Segmented, Button, SkList } from './SeoUi';
import DataTable from './DataTable';
import { Spark } from './StatBits';

// GMB analytics for the project dashboard: a Google-Analytics style panel. One filter bar (period, metrics,
// chart type, compare), KPI cards that also pick the metric, one chart, and the month table folded away.
// Every number is the monthly result already stored for this profile; nothing is estimated.

const METRICS = [
  { k: 'views', label: 'Profile views', color: '#6366f1', Icon: Eye },
  { k: 'calls', label: 'Calls', color: '#10b981', Icon: Phone },
  { k: 'directions', label: 'Directions', color: '#f59e0b', Icon: Navigation },
  { k: 'website_clicks', label: 'Website clicks', color: '#0ea5e9', Icon: MousePointerClick },
  { k: 'new_reviews', label: 'New reviews', color: '#ec4899', Icon: Star },
];
const PERIODS = [['3', '3M'], ['6', '6M'], ['12', '12M'], ['24', '24M'], ['all', 'All']];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const label = (m) => { const [y, n] = String(m).split('-'); return `${MONTHS[(Number(n) || 1) - 1]} ${String(y).slice(2)}`; };
const fullName = (m) => { const [y, n] = String(m).split('-').map(Number); return new Date(y, n - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }); };
const longName = (m) => { const [y, n] = String(m).split('-'); return `${MONTHS[(Number(n) || 1) - 1]} ${y}`; };
const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const sum = (rows, k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
const change = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 1000) / 10 : null);

function Delta({ pct }) {
  if (pct == null) return <span className="text-11.5 text-slate-400">no earlier period</span>;
  if (pct === 0) return <span className="inline-flex items-center gap-0.5 text-12 font-semibold text-slate-500"><Minus size={12} />0%</span>;
  const up = pct > 0;
  return <span className={`inline-flex items-center gap-0.5 text-12 font-semibold ${up ? 'text-emerald-600' : 'text-rose-600'}`}>{up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{up ? '+' : ''}{pct}%</span>;
}

export default function GbpAnalytics({ b, go }) {
  const g = useApi(`/businesses/${b.id}/gbp/reports/growth?months=60`);
  const [period, setPeriod] = useState('12');
  const [on, setOn] = useState(['views', 'calls', 'directions', 'website_clicks']);
  const [primary, setPrimary] = useState('views');
  const [type, setType] = useState('area');
  const [compare, setCompare] = useState(false);
  const [table, setTable] = useState(true);

  const all = g.data?.months || [];
  const n = period === 'all' ? all.length : Math.min(Number(period), all.length);
  const rows = all.slice(all.length - n);
  const before = period === 'all' ? [] : all.slice(Math.max(0, all.length - 2 * n), all.length - n);
  const canCompare = before.length === rows.length && rows.length > 0;

  const data = useMemo(() => rows.map((r, i) => {
    const row = { ...r, name: label(r.month) };
    if (compare && canCompare) METRICS.forEach(m => { row[`prev_${m.k}`] = before[i]?.[m.k] ?? null; });
    return row;
  }), [rows, before, compare, canCompare]);

  const mix = [['calls', 'Calls'], ['directions', 'Directions'], ['website_clicks', 'Website clicks']].map(([k, name]) => ({ k, name, value: sum(rows, k), color: METRICS.find(m => m.k === k).color }));
  const mixTotal = mix.reduce((a, x) => a + x.value, 0);
  const best = [...rows].sort((a, c) => (c[primary] || 0) - (a[primary] || 0)).slice(0, 3).filter(r => (r[primary] || 0) > 0);
  const pm = METRICS.find(m => m.k === primary);

  const toggle = (k) => setOn(cur => (cur.includes(k) ? (cur.length > 1 ? cur.filter(x => x !== k) : cur) : [...cur, k]));
  const shown = METRICS.filter(m => on.includes(m.k));
  const Series = ({ m }) => {
    const common = { dataKey: m.k, name: m.label, stroke: m.color, fill: m.color };
    if (type === 'bar') return <Bar {...common} radius={[3, 3, 0, 0]} />;
    if (type === 'line') return <Line type="monotone" {...common} fill="none" strokeWidth={2} dot={{ r: 2.5 }} />;
    return <Area type="monotone" {...common} strokeWidth={2} fillOpacity={0.12} />;
  };

  return (
    <Card title="Performance analytics" subtitle="How customers found and contacted the profile, month by month"
      action={<Button size="sm" onClick={() => go('reports')}>Reports and client link</Button>}>
      {!g.data ? <SkList rows={4} avatar={false} /> : all.length === 0 ? <p className="py-6 text-center text-13 text-slate-500">No monthly results yet. They appear once Google data has synced.</p> : (
        <div className="space-y-3">
          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2">
            <Segmented size="sm" label="Period" value={period} onChange={setPeriod} options={PERIODS.filter(([k]) => k === 'all' || Number(k) <= all.length || k === '3').map(([id, l]) => ({ id, label: l }))} />
            <Segmented size="sm" label="Chart type" value={type} onChange={setType} options={[{ id: 'area', label: 'Area' }, { id: 'line', label: 'Line' }, { id: 'bar', label: 'Bars' }]} />
            <label className={`ml-auto inline-flex items-center gap-1.5 text-12.5 ${canCompare ? 'cursor-pointer text-slate-700' : 'text-slate-300'}`} title={canCompare ? '' : 'Needs an earlier period of the same length'}>
              <input type="checkbox" checked={compare && canCompare} disabled={!canCompare} onChange={e => setCompare(e.target.checked)} /> Compare with previous period
            </label>
          </div>

          {/* KPI cards: the total for the period and the change against the period before; a click picks the main metric */}
          <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-5">
            {METRICS.map(m => {
              const total = sum(rows, m.k), prev = canCompare ? sum(before, m.k) : null;
              const sel = primary === m.k;
              return (
                <button key={m.k} type="button" onClick={() => { setPrimary(m.k); if (!on.includes(m.k)) toggle(m.k); }} className={`min-w-0 cursor-pointer rounded-xl p-3 text-left ring-1 transition ${sel ? 'bg-white ring-2' : 'bg-slate-50 ring-slate-200 hover:bg-white'}`} style={sel ? { '--tw-ring-color': m.color } : undefined}>
                  <div className="flex items-center gap-1.5 text-11.5 font-semibold text-slate-500"><m.Icon size={13} style={{ color: m.color }} />{m.label}</div>
                  <div className="mt-1 flex items-end justify-between gap-2">
                    <div><div className="text-22 font-bold leading-none tabular-nums text-slate-900">{fmt(total)}</div><div className="mt-1"><Delta pct={prev == null ? null : change(total, prev)} /></div></div>
                    <Spark values={rows.map(r => r[m.k] || 0)} tone={m.color} width={64} height={30} />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Metric chips + the chart */}
          <div className="rounded-xl ring-1 ring-slate-200 p-3">
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-12 font-semibold text-slate-500">Show</span>
              {METRICS.map(m => <button key={m.k} type="button" onClick={() => toggle(m.k)} aria-pressed={on.includes(m.k)} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2.5 py-1 text-12 font-medium ring-1 ${on.includes(m.k) ? 'bg-white text-slate-900 ring-slate-300' : 'bg-slate-50 text-slate-400 ring-slate-200'}`}><span className="h-2 w-2 rounded-full" style={{ background: on.includes(m.k) ? m.color : '#cbd5e1' }} />{m.label}</button>)}
            </div>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip cursor={{ fill: 'rgba(99,102,241,0.06)' }} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {shown.map(m => <Series key={m.k} m={m} />)}
                  {compare && canCompare && <Line type="monotone" dataKey={`prev_${primary}`} name={`${pm.label} (previous period)`} stroke={pm.color} strokeDasharray="5 4" strokeWidth={2} dot={false} />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Breakdown row */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl ring-1 ring-slate-200 p-3">
              <div className="text-13 font-semibold text-slate-800">What customers did</div>
              <div className="text-11.5 text-slate-500">Share of calls, directions and website clicks in this period</div>
              {mixTotal === 0 ? <p className="py-6 text-center text-13 text-slate-500">No customer actions in this period.</p> : (
                <div className="flex items-center gap-3">
                  <div className="h-36 w-36 shrink-0">
                    <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={mix} dataKey="value" nameKey="name" innerRadius={38} outerRadius={62} paddingAngle={2}>{mix.map(x => <Cell key={x.k} fill={x.color} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
                  </div>
                  <ul className="flex-1 space-y-1.5 text-13">{mix.map(x => <li key={x.k} className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{ background: x.color }} /><span className="flex-1 text-slate-700">{x.name}</span><b className="tabular-nums text-slate-900">{fmt(x.value)}</b><span className="w-10 text-right text-11.5 text-slate-400">{Math.round((x.value / mixTotal) * 100)}%</span></li>)}</ul>
                </div>
              )}
            </div>
            <div className="rounded-xl ring-1 ring-slate-200 p-3">
              <div className="text-13 font-semibold text-slate-800">Best months for {pm.label.toLowerCase()}</div>
              <div className="text-11.5 text-slate-500">Highest months in the selected period</div>
              {best.length === 0 ? <p className="py-6 text-center text-13 text-slate-500">Nothing recorded in this period.</p> : (
                <ul className="mt-2 space-y-2">{best.map((r, i) => { const top = best[0][primary] || 1; return (
                  <li key={r.month}><div className="flex justify-between text-13"><span className="text-slate-700">{i + 1}. {longName(r.month)}</span><b className="tabular-nums text-slate-900">{fmt(r[primary])}</b></div><div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full" style={{ width: `${Math.round(((r[primary] || 0) / top) * 100)}%`, background: pm.color }} /></div></li>); })}</ul>
              )}
            </div>
          </div>

          {/* The month table stays folded: it is the long part of the page */}
          <div>
            <button type="button" onClick={() => setTable(v => !v)} className="inline-flex cursor-pointer items-center gap-1.5 text-13 font-semibold text-indigo-600 hover:underline">{table ? <ChevronUp size={15} /> : <ChevronDown size={15} />}{table ? 'Hide the month-by-month table' : 'Show the month-by-month table'}</button>
            {table && (
              <div className="mt-2 overflow-hidden bg-white ring-1 ring-slate-200">
                <div className="px-4 pt-3 pb-1"><h3 className="text-14 font-semibold text-slate-900">Month by month</h3><p className="text-12 text-slate-500">The change is against the month before.</p></div>
                <DataTable bare rows={[...rows].reverse()} rowKey={r => r.month} pageSize={12} sizes={[12, 24, 60]} search={false} columnsMenu={false} exportName="monthly-results" label="months" headClass="bg-slate-100 text-slate-700" serial={false}
                  rowClass={r => (r.month === g.data?.month ? 'bg-indigo-50/60' : '')}
                  columns={[
                    { id: 'month', header: 'Month', value: r => r.month, className: 'px-3 py-2 whitespace-nowrap font-medium text-slate-900', cell: r => fullName(r.month) },
                    ...[['views', 'Profile views'], ['calls', 'Calls'], ['directions', 'Directions'], ['website_clicks', 'Website clicks'], ['actions', 'All actions']].map(([k, text]) => ({
                      id: k, header: text, right: true, value: r => r[k], className: 'px-3 py-2 tabular-nums', cell: r => (
                        <span>{fmt(r[k])}{r.change && <span className={`ml-1.5 text-11.5 font-semibold ${r.change[k] > 0 ? 'text-emerald-600' : r.change[k] < 0 ? 'text-rose-600' : 'text-slate-400'}`}>{r.change[k] > 0 ? '▲' : r.change[k] < 0 ? '▼' : '–'} {r.change[k] == null ? '' : `${Math.abs(r.change[k])}%`}</span>}</span>) })),
                    { id: 'new_reviews', header: 'New reviews', right: true, value: r => r.new_reviews, className: 'px-3 py-2 tabular-nums', cell: r => r.new_reviews },
                    { id: 'rating', header: 'Rating', right: true, value: r => r.rating ?? null, className: 'px-3 py-2 tabular-nums', cell: r => (r.rating ? `${r.rating} ★` : '—') },
                    { id: 'posts', header: 'Posts', right: true, value: r => r.posts, className: 'px-3 py-2 tabular-nums', cell: r => r.posts },
                  ]} />
              </div>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
