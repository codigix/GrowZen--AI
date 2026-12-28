import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, LabelList, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Loader2, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import { api } from './seoApi';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const fmtDay = (d) => { const t = new Date(`${String(d).slice(0, 10)}T00:00:00`); return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const fmtLong = (d) => { const t = new Date(`${String(d).slice(0, 10)}T00:00:00`); return Number.isNaN(t.getTime()) ? String(d) : t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); };
const iso = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
const mondayOf = (d) => { const t = new Date(`${String(d).slice(0, 10)}T00:00:00`); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return iso(t); };
const addDays = (d, n) => { const t = new Date(`${d}T00:00:00`); t.setDate(t.getDate() + n); return iso(t); };

// One colour per series, kept the same on the tiles, the lines and the tooltip. Overall presence is the ink colour; the rest follow the validated categorical order.
const INK = '#191919', MUTED = '#666666', GRID = '#e7e7e7', AXIS = '#c2c2c2';
const COLORS = { presence: INK, seo: '#257de0', geo: '#f47230', aeo: '#00b894', sxo: '#f2a600', audit: '#ee7fac', gmb: '#008a17', local: '#6a4ce2', chatgpt: '#ec4647', security: '#8b8b8b' };
const DEFAULT_ON = ['presence', 'seo', 'geo', 'aeo', 'sxo', 'audit'];
const TILES = ['presence', 'seo', 'geo', 'aeo', 'sxo', 'audit'];
const EXTRA = ['gmb', 'local', 'chatgpt', 'security'];
const MAX_LINES = 8;
const RANGES = [[30, '30 days'], [90, '90 days'], [180, '6 months']];
const UP = '#257de0', DOWN = '#ec4647', BAR = '#338ced';
const TIP = { borderRadius: 10, border: '1px solid #e7e7e7', fontSize: 12, boxShadow: '0 6px 18px rgba(0,0,0,.08)' };

/** Group the daily rows into Monday-to-Sunday weeks: each line keeps the last measurement of the week, the changes are added up. */
function toWeeks(rows, keys) {
  const map = new Map();
  [...rows].sort((a, b) => (a.day < b.day ? -1 : 1)).forEach(r => {
    const w = mondayOf(r.day);
    const cur = map.get(w) || { day: w, end: addDays(w, 6), manual: 0, automation: 0 };
    keys.forEach(k => { if (isNum(r[k])) cur[k] = r[k]; });
    cur.manual += r.manual || 0; cur.automation += r.automation || 0;
    map.set(w, cur);
  });
  return [...map.values()];
}

function Delta({ v, unit = 'points' }) {
  if (!isNum(v)) return <span className="text-12 text-slate-400">nothing to compare yet</span>;
  if (v === 0) return <span className="inline-flex items-center gap-1 text-12.5 font-semibold text-slate-600"><Minus size={13} />No change</span>;
  const up = v > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return <span className={`inline-flex items-center gap-1 text-12.5 font-semibold ${up ? 'text-[#006c10]' : 'text-red-700'}`}><Icon size={13} />{up ? 'Up ' : 'Down '}{Math.abs(v)} {unit}</span>;
}

function Chip({ s, color, active, onClick }) {
  const none = !s || !isNum(s.end);
  const dl = s?.delta;
  return (
    <button type="button" onClick={onClick} aria-pressed={active} title={none ? 'Not measured yet' : active ? 'Click to hide this line' : 'Click to show this line'} className={`h-9 pl-2.5 pr-3 rounded-full border inline-flex items-center gap-2 text-13 cursor-pointer transition ${active ? 'border-slate-300 bg-white shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-500'} ${none ? 'opacity-60' : ''}`}>
      <span className="w-3 h-3 rounded-full shrink-0" style={{ background: active ? color : 'transparent', border: `2px solid ${color}` }} />
      <span className="font-medium text-slate-800">{(s?.label || '').replace(/ \(.*\)/, '')}</span>
      <b className="tabular-nums text-slate-900">{none ? '—' : s.end}</b>
      {isNum(dl) && dl !== 0 && <span className={`text-12 font-semibold inline-flex items-center ${dl > 0 ? 'text-[#006c10]' : 'text-red-700'}`}>{dl > 0 ? <TrendingUp size={12} className="mr-0.5" /> : <TrendingDown size={12} className="mr-0.5" />}{dl > 0 ? '+' : ''}{dl}</span>}
    </button>
  );
}

function LineTip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload || {};
  const day = row.day;
  const lines = payload.filter(p => isNum(p.value));
  return (
    <div style={TIP} className="bg-white px-3 py-2.5 max-w-[320px]">
      <div className="font-semibold text-slate-900 mb-1">{row.end ? `Week of ${fmtLong(day)}` : fmtLong(day)}</div>
      {lines.map(p => <div key={p.dataKey} className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5 text-slate-600"><span className="w-2 h-2 rounded-full" style={{ background: p.color }} />{p.name}</span><b className="tabular-nums text-slate-900">{p.value}</b></div>)}
      {!lines.length && <div className="text-slate-500">Nothing was measured here.</div>}
    </div>
  );
}

const Panel = ({ title, sub, children, right }) => (
  <section className="bg-white rounded-xl border border-slate-200 shadow-sm p-5 sm:p-6 min-w-0">
    <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
      <div className="min-w-0"><h3 className="text-16 font-semibold text-slate-900">{title}</h3>{sub && <p className="text-12.5 text-slate-500 mt-0.5 max-w-3xl">{sub}</p>}</div>
      {right}
    </div>
    {children}
  </section>
);

const Seg = ({ value, onChange, options, label }) => (
  <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden" role="group" aria-label={label}>
    {options.map(([k, text]) => <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k} className={`h-8 px-3 text-12.5 font-medium cursor-pointer ${value === k ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{text}</button>)}
  </div>
);

function WeekTable({ weeks, series, keys }) {
  const cols = (keys || TILES).map(k => series.find(s => s.key === k)).filter(Boolean);
  const rows = weeks.map((w, i) => ({ ...w, prev: weeks.slice(0, i).reverse() })).reverse();
  return (
    <div className="rounded-xl border border-slate-200 overflow-x-auto">
      <table className="w-full text-14">
        <thead><tr className="text-12 text-slate-500 bg-slate-50 border-b border-slate-200 text-left"><th className="px-4 py-2.5 font-medium whitespace-nowrap">Week</th>{cols.map(c => <th key={c.key} className="px-4 py-2.5 font-medium text-right">{c.label.replace(/ \(.*\)/, '')}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(w => (
            <tr key={w.day}>
              <td className="px-4 py-2.5 whitespace-nowrap text-slate-800">{fmtDay(w.day)} to {fmtDay(w.end)}</td>
              {cols.map(c => {
                const v = w[c.key];
                const before = w.prev.find(p => isNum(p[c.key]));
                const dl = isNum(v) && before ? v - before[c.key] : null;
                return <td key={c.key} className="px-4 py-2.5 text-right tabular-nums">{isNum(v) ? <><b className="text-slate-900">{v}</b>{isNum(dl) && dl !== 0 && <span className={`ml-1.5 text-12 font-semibold ${dl > 0 ? 'text-[#006c10]' : 'text-red-700'}`}>{dl > 0 ? '+' : ''}{dl}</span>}</> : <span className="text-slate-300">—</span>}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function GrowthProgress({ bid, compact = false, panesOnly = false, only = null, panes = null, title = 'Score history' }) {
  const [days, setDays] = useState(90);
  const [state, setState] = useState({ loading: true, data: null, error: '' });
  const [on, setOn] = useState(only || DEFAULT_ON);
  const [view, setView] = useState('week');
  const [pane, setPane] = useState((panes && panes[0]) || 'moved');
  const touched = useRef(false);
  const pickView = (v) => { touched.current = true; setView(v); };

  useEffect(() => {
    let live = true;
    setState(s => ({ ...s, loading: true, error: '' }));
    api(`/businesses/${bid}/growth/progress?days=${days}`).then(d => { if (live) { setState({ loading: false, data: d, error: '' }); if (!touched.current) setView((d.totals?.measured_days || 0) >= 14 ? 'week' : 'day'); } })
      .catch(e => { if (live) setState({ loading: false, data: null, error: e.message || 'Could not load the progress.' }); });
    return () => { live = false; };
  }, [bid, days]);

  const d = state.data;
  const series = arr(d?.series);
  const keys = useMemo(() => series.map(s => s.key), [series]);
  const sum = useMemo(() => Object.fromEntries(arr(d?.summary).map(s => [s.key, s])), [d]);
  const weeks = useMemo(() => toWeeks(arr(d?.data), keys), [d, keys]);
  const toggle = (k) => setOn(cur => (cur.includes(k) ? cur.filter(x => x !== k) : cur.length >= MAX_LINES + 1 ? cur : [...cur, k]));

  if (state.loading && !d) return <div className="rounded-xl bg-slate-100 animate-pulse h-96" role="status" aria-busy="true" aria-label="Loading the progress" />;
  if (state.error && !d) return <p className="text-13 text-red-700 bg-red-50 rounded-lg px-3 py-2">{state.error}</p>;
  if (!d) return null;

  const chartData = view === 'week' ? weeks : arr(d.data);
  const sorter = (a, b) => (a.day < b.day ? -1 : 1);
  const plotted = [...chartData].sort(sorter);
  const lines = series.filter(s => on.includes(s.key));
  const hasLines = plotted.filter(r => lines.some(s => isNum(r[s.key]))).length > 1;
  const movers = ['presence', 'seo', 'geo', 'aeo', 'sxo', 'audit', 'gmb', 'local', 'chatgpt', 'security'].filter(k => !only || only.includes(k)).map(k => sum[k]).filter(s => s && isNum(s.delta)).map(s => ({ label: s.label.replace(/ \(.*\)/, ''), delta: s.delta })).sort((a, b) => b.delta - a.delta);
  const cats = arr(d.summary).filter(s => s.group === 'category' && isNum(s.end)).sort((a, b) => b.end - a.end).map(s => ({ label: s.label, value: s.end, delta: s.delta }));
  const lim = Math.max(5, Math.ceil(Math.max(0, ...movers.map(m => Math.abs(m.delta))) / 5) * 5);
  const unit = view === 'week' ? 'week' : 'day';
  const xAxis = <XAxis dataKey="day" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: AXIS }} tickLine={false} minTickGap={28} />;

  const t = d.totals || {};
  const PANES = [['moved', 'What moved'], ['cats', 'Audit categories'], ['weeks', 'Week by week']].filter(p => !panes || panes.includes(p[0]));

  return (
    <div className="space-y-4">
      {panesOnly && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0"><h3 className="text-15 font-semibold text-slate-900">{title}</h3><p className="text-12 text-slate-500">Real measurements only. A {unit} nobody measured is left empty.</p></div>
          <div className="flex flex-wrap gap-2"><Seg value={view} onChange={pickView} label="Group by" options={[['week', 'Weekly'], ['day', 'Daily']]} /><Seg value={days} onChange={setDays} label="Period" options={RANGES} /></div>
        </div>
      )}
      {!panesOnly && (
      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0"><h3 className="text-15 font-semibold text-slate-900">{title}</h3><p className="text-12 text-slate-500">Each line is a real measurement, 0 to 100. Click a name below to show or hide it.</p></div>
          <div className="flex flex-wrap gap-2"><Seg value={view} onChange={pickView} label="Group by" options={[['week', 'Weekly'], ['day', 'Daily']]} /><Seg value={days} onChange={setDays} label="Period" options={RANGES} /></div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(only ? TILES.filter(k => only.includes(k)) : TILES).map(k => <Chip key={k} s={sum[k]} color={COLORS[k]} active={on.includes(k)} onClick={() => toggle(k)} />)}
          <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />
          {(only ? [] : EXTRA).map(k => { const x = sum[k] || series.find(y => y.key === k); return x && <Chip key={k} s={{ ...x, label: series.find(y => y.key === k)?.label }} color={COLORS[k]} active={on.includes(k)} onClick={() => isNum(sum[k]?.end) && toggle(k)} />; })}
        </div>
        <div className="mt-3 h-[min(380px,calc(100vh-520px))] min-h-[260px] xl:h-[340px]" aria-label="Score lines">
          {hasLines ? (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={plotted} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                {xAxis}
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={36} />
                <Tooltip content={<LineTip />} cursor={{ stroke: AXIS }} />
                {lines.map(s => <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={COLORS[s.key]} strokeWidth={s.key === 'presence' ? 3 : 2} dot={{ r: 4, stroke: '#fff', strokeWidth: 2, fill: COLORS[s.key] }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false} />)}
              </LineChart>
            </ResponsiveContainer>
          ) : <div className="h-full rounded-xl bg-slate-50 border border-dashed border-slate-200 flex items-center justify-center text-13 text-slate-500 text-center px-6">The lines start with the second measurement. Refresh the plan today and again tomorrow, or let the SEO autopilot run its audit.</div>}
        </div>
        <p className="mt-2 text-12 text-slate-500">{t.measured_days || 0} day{t.measured_days === 1 ? '' : 's'} measured. Click a name to show or hide its line. A {unit} nobody measured is left empty. {view === 'week' ? 'Weekly: each point is the last measurement of that Monday-to-Sunday week. ' : ''}SXO is the average of the audit's Performance, Mobile, Accessibility and JavaScript scores.</p>
      </section>

      )}
      {!compact && (
      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 px-3" role="tablist" aria-label="More detail">
          {PANES.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={pane === id} onClick={() => setPane(id)} className={`h-11 px-3 text-13.5 font-medium cursor-pointer border-b-2 -mb-px ${pane === id ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{label}</button>)}
        </div>
        <div className="p-5">
          {pane === 'moved' && (movers.length ? (
            <div style={{ height: Math.max(170, movers.length * 38 + 30) }}>
              <p className="text-12.5 text-slate-500 mb-2">Change in points from the first to the last measurement in this period. <span className="inline-block w-2.5 h-2.5 rounded-sm align-middle mx-1" style={{ background: UP }} />Up <span className="inline-block w-2.5 h-2.5 rounded-sm align-middle mx-1 ml-2" style={{ background: DOWN }} />Down</p>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={movers} layout="vertical" margin={{ top: 4, right: 36, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} horizontal={false} />
                  <XAxis type="number" tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} allowDecimals={false} domain={[-lim, lim]} ticks={[-lim, 0, lim]} />
                  <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v) => [`${v > 0 ? '+' : ''}${v} points`, 'Change']} />
                  <ReferenceLine x={0} stroke={AXIS} />
                  <Bar dataKey="delta" barSize={18} radius={[4, 4, 4, 4]} isAnimationActive={false}>
                    {movers.map((m, i) => <Cell key={i} fill={m.delta >= 0 ? UP : DOWN} />)}
                    <LabelList dataKey="delta" content={({ x, y, width, height, value }) => <text x={value < 0 ? x - 6 : x + width + 6} y={y + height / 2} dy="0.35em" textAnchor={value < 0 ? 'end' : 'start'} fontSize="12" fontWeight="600" fill={value === 0 ? MUTED : INK}>{value > 0 ? `+${value}` : value === 0 ? 'no change' : value}</text>} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-13 text-slate-500 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">Needs two measurements of the same line to show a change.</p>)}

          {pane === 'cats' && (cats.length ? (
            <div style={{ height: cats.length * 26 + 20 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={cats} layout="vertical" margin={{ top: 0, right: 34, left: 0, bottom: 0 }}>
                  <XAxis type="number" domain={[0, 100]} hide />
                  <YAxis type="category" dataKey="label" width={160} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} interval={0} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v, n, p) => [`${v}${isNum(p.payload.delta) && p.payload.delta !== 0 ? ` (${p.payload.delta > 0 ? '+' : ''}${p.payload.delta} in this period)` : ''}`, 'Score']} />
                  <Bar dataKey="value" fill={BAR} barSize={14} radius={[0, 4, 4, 0]} background={{ fill: '#f3f3f3', radius: 4 }} isAnimationActive={false}>
                    <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: INK, fontWeight: 600 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-13 text-slate-500 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center">Not measured yet. The category scores appear after the next website audit.</p>)}

          {pane === 'weeks' && <WeekTable weeks={weeks} series={series} keys={only} />}
        </div>
      </section>
      )}
      {state.loading && <div className="fixed bottom-4 right-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 text-white text-12.5 px-3 py-2 shadow-lg"><Loader2 size={14} className="animate-spin" />Loading</div>}
    </div>
  );
}
