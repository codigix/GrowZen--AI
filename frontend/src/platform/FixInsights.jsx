import React, { useMemo, useState } from 'react';
import { useFixPlan } from './projectData';
import { Bar, BarChart, CartesianGrid, Cell, Legend, LabelList, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertOctagon, CheckCircle2, Clock, ListChecks, Target, TrendingUp } from 'lucide-react';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const INK = '#191919', MUTED = '#666666', GRID = '#e7e7e7', AXIS = '#c2c2c2';
const TIP = { borderRadius: 10, border: '1px solid #e7e7e7', fontSize: 12, boxShadow: '0 6px 18px rgba(0,0,0,.08)' };
const BLUE = '#257de0', BLUE_LIGHT = '#b6d5f8', GREEN = '#008a17', VIOLET = '#6a4ce2';
// the same colour for the same area on every chart (the validated categorical order)
const AREA_COLORS = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
// priorities use the fixed status colours; the label always sits beside the bar
const SEV = [['critical', 'Critical', '#dc3c3d'], ['serious', 'Serious', '#f18a59'], ['warning', 'Warning', '#fbb315'], ['info', 'Notice', '#9c9c9c']];
const fmtDay = (d) => { const t = new Date(d); return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const clip = (s, n) => { const t = String(s || ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const hours = (m) => (m >= 90 ? `${(m / 60).toFixed(m >= 600 ? 0 : 1)} h` : `${m} min`);

const iso = (t) => `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
const mondayOf = (d) => { const t = new Date(d); t.setHours(0, 0, 0, 0); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return iso(t); };

function Panel({ title, sub, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-4 sm:p-5 min-w-0 h-full ${className}`}>
      <h3 className="text-14.5 font-semibold text-slate-900">{title}</h3>
      {sub && <p className="text-12 text-slate-500 mt-0.5 mb-3">{sub}</p>}
      {children}
    </section>
  );
}
const Empty = ({ children }) => <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-13 text-slate-500">{children}</div>;

function Kpi({ icon: Icon, label, value, sub, tone = 'text-slate-900' }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 min-w-0">
      <div className="flex items-center gap-1.5 text-12 font-medium text-slate-500"><Icon size={14} aria-hidden="true" />{label}</div>
      <div className={`mt-1 text-26 font-bold leading-none tabular-nums ${tone}`}>{value}</div>
      <div className="mt-1 text-12 text-slate-500 truncate" title={sub}>{sub}</div>
    </div>
  );
}

/** Charts and numbers for the fix plan, all from the plan's own rows (scores, scan history, open and confirmed fixes). `area` narrows everything to one area. */
export default function FixInsights({ d, area }) {
  const areas = arr(d.areas);
  const pick = area === 'all' ? areas : areas.filter(a => a.key === area);
  const open = arr(d.open).filter(x => area === 'all' || x.area === area);
  const closed = arr(d.closed).filter(x => area === 'all' || x.area === area);
  const colorOf = (key) => AREA_COLORS[Math.max(0, areas.findIndex(a => a.key === key)) % AREA_COLORS.length];

  const m = useMemo(() => {
    const pts = open.reduce((s, x) => s + (isNum(x.points) ? x.points : 0), 0);
    const mins = open.reduce((s, x) => s + (isNum(x.est_minutes) ? x.est_minutes : 0), 0);
    const bySev = SEV.map(([k, label, color]) => ({ key: k, label, color, value: open.filter(x => x.severity === k).length })).filter(r => r.value > 0);
    const byMode = Object.entries(open.reduce((acc, x) => { const k = x.fix_mode_label || 'Not set'; acc[k] = (acc[k] || 0) + 1; return acc; }, {})).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    const wins = open.filter(x => isNum(x.points) && x.points > 0).map(x => ({ label: clip(x.title, 46), full: x.title, points: x.points, minutes: x.est_minutes, perMin: x.est_minutes ? x.points / x.est_minutes : null })).sort((a, b) => b.points - a.points).slice(0, 8);
    const weeks = new Map();
    closed.forEach(x => { if (x.verified_at) { const w = mondayOf(x.verified_at); weeks.set(w, (weeks.get(w) || 0) + 1); } });
    const done = [...weeks.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).slice(-8).map(([w, n]) => ({ day: w, name: fmtDay(w), n }));
    return { pts: Math.round(pts * 10) / 10, mins, bySev, byMode, wins, done, overdue: open.filter(x => x.overdue).length, urgent: open.filter(x => x.severity === 'critical' || x.severity === 'serious').length };
  }, [open, closed]);

  const scored = pick.filter(a => a.score);
  const scoreBars = scored.map(a => ({ label: clip(a.label, 26), now: a.score.now, gain: Math.max(0, (a.score.potential || a.score.now) - a.score.now), potential: a.score.potential || a.score.now, passed: a.score.checks_passed, total: a.score.checks_total }));
  const progress = pick.map(a => ({ label: clip(a.label, 26), confirmed: a.closed_total || 0, todo: a.open_total || 0 })).filter(r => r.confirmed + r.todo > 0);
  const histAreas = scored.filter(a => arr(a.history).length > 1);
  const histDays = useMemo(() => {
    const keys = new Map();
    histAreas.forEach(a => arr(a.history).forEach(h => { if (h.at) keys.set(h.at.slice(0, 10), true); }));
    return [...keys.keys()].sort().map(day => { const row = { day }; histAreas.forEach(a => { const hs = arr(a.history).filter(h => h.at && h.at.slice(0, 10) === day); if (hs.length) row[a.key] = hs[hs.length - 1].score; }); return row; });
  }, [histAreas]);
  const checkRatio = scored.length === 1 && scored[0].score.checks_total ? Math.round(100 * scored[0].score.checks_passed / scored[0].score.checks_total) : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi icon={ListChecks} label="Changes to make" value={open.length} sub={`${closed.length} confirmed so far`} />
        <Kpi icon={AlertOctagon} label="Critical and serious" value={m.urgent} sub={m.urgent ? 'fix these first' : 'none open'} tone={m.urgent ? 'text-red-700' : 'text-slate-900'} />
        <Kpi icon={Target} label="Points to gain" value={m.pts ? `+${m.pts}` : '—'} sub={m.pts ? 'score if all are fixed' : 'no page score to measure against'} tone={m.pts ? 'text-[#006c10]' : 'text-slate-300'} />
        <Kpi icon={Clock} label="Time to fix all" value={m.mins ? hours(m.mins) : '—'} sub={m.mins ? 'estimated work' : 'no time estimate'} />
        <Kpi icon={CheckCircle2} label="Confirmed" value={closed.length} sub="checked on the live site" tone={closed.length ? 'text-[#006c10]' : 'text-slate-900'} />
        <Kpi icon={TrendingUp} label="Overdue" value={m.overdue} sub={m.overdue ? 'past their due date' : 'nothing is late'} tone={m.overdue ? 'text-red-700' : 'text-slate-900'} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        <Panel title="Score now and what is possible" sub={checkRatio != null ? `${scored[0].score.checks_passed} of ${scored[0].score.checks_total} checks pass today (${checkRatio}%). The light part is what the open fixes would add.` : 'The dark part is today’s score. The light part is what the open fixes would add.'}>
          {scoreBars.length ? (
            <div style={{ height: scoreBars.length * 46 + 30 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={scoreBars} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v, n) => [v, n]} />
                  <Legend wrapperStyle={{ fontSize: 12, color: MUTED }} iconType="square" />
                  <Bar dataKey="now" name="Score now" stackId="s" fill={BLUE} stroke="#fff" strokeWidth={2} barSize={20} isAnimationActive={false}><LabelList dataKey="now" position="insideLeft" style={{ fontSize: 12, fill: '#fff', fontWeight: 700 }} /></Bar>
                  <Bar dataKey="gain" name="Gain if all fixed" stackId="s" fill={BLUE_LIGHT} stroke="#fff" strokeWidth={2} barSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false}><LabelList dataKey="potential" position="right" formatter={(v) => `up to ${v}`} style={{ fontSize: 12, fill: INK, fontWeight: 600 }} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>This area has no page score. Press “Check my fixes” to scan the homepage.</Empty>}
        </Panel>
        <Panel title="Open changes by priority" sub="How urgent the work that is left is.">
          {m.bySev.length ? (
            <div style={{ height: m.bySev.length * 40 + 20 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={m.bySev} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="label" width={80} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v) => [v, 'Changes']} />
                  <Bar dataKey="value" barSize={20} radius={[0, 4, 4, 0]} background={{ fill: '#f3f3f3', radius: 4 }} isAnimationActive={false}>
                    {m.bySev.map(r => <Cell key={r.key} fill={r.color} />)}
                    <LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: INK, fontWeight: 700 }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>Nothing is open here.</Empty>}
        </Panel>
        <Panel title="Biggest wins first" sub="The open changes that add the most points. Time shows in the tooltip.">
          {m.wins.length ? (
            <div style={{ height: m.wins.length * 34 + 20 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={m.wins} layout="vertical" margin={{ top: 0, right: 40, left: 0, bottom: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="label" width={230} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} interval={0} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v, n, p) => [`+${v} points${p.payload.minutes ? `, about ${p.payload.minutes} min` : ''}`, p.payload.full]} />
                  <Bar dataKey="points" fill={GREEN} barSize={16} radius={[0, 4, 4, 0]} background={{ fill: '#f3f3f3', radius: 4 }} isAnimationActive={false}><LabelList dataKey="points" position="right" formatter={(v) => `+${v}`} style={{ fontSize: 12, fill: INK, fontWeight: 700 }} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>No open change has a point value yet (only homepage checks are scored).</Empty>}
        </Panel>
        <Panel title="Who does the work" sub="How the open changes get done.">
          {m.byMode.length ? (
            <div style={{ height: m.byMode.length * 38 + 20 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={m.byMode} layout="vertical" margin={{ top: 0, right: 36, left: 0, bottom: 0 }}>
                  <XAxis type="number" hide />
                  <YAxis type="category" dataKey="label" width={190} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} interval={0} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v) => [v, 'Changes']} />
                  <Bar dataKey="value" fill={VIOLET} barSize={18} radius={[0, 4, 4, 0]} background={{ fill: '#f3f3f3', radius: 4 }} isAnimationActive={false}><LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: INK, fontWeight: 700 }} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>Nothing is open here.</Empty>}
        </Panel>
        <Panel title="Done and still to do" sub={progress.length === 1 ? 'Confirmed fixes against fixes still open.' : 'Confirmed fixes against fixes still open, for each area.'}>
          {progress.length === 1 ? (
            <div className="flex items-center gap-6">
              <div className="relative h-[170px] w-[170px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={[{ name: 'Confirmed', value: progress[0].confirmed }, { name: 'To do', value: progress[0].todo }]} dataKey="value" innerRadius={52} outerRadius={78} stroke="#fff" strokeWidth={2} isAnimationActive={false}>
                      <Cell fill={GREEN} /><Cell fill={BLUE} />
                    </Pie>
                    <Tooltip contentStyle={TIP} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"><span className="text-24 font-bold text-slate-900 tabular-nums">{Math.round(100 * progress[0].confirmed / Math.max(1, progress[0].confirmed + progress[0].todo))}%</span><span className="text-11 text-slate-500">confirmed</span></div>
              </div>
              <ul className="space-y-2 text-13">
                <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: GREEN }} /><b className="tabular-nums text-slate-900">{progress[0].confirmed}</b><span className="text-slate-600">confirmed on the live site</span></li>
                <li className="flex items-center gap-2"><span className="h-3 w-3 rounded-sm" style={{ background: BLUE }} /><b className="tabular-nums text-slate-900">{progress[0].todo}</b><span className="text-slate-600">still to do</span></li>
              </ul>
            </div>
          ) : progress.length ? (
            <div style={{ height: progress.length * 42 + 40 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={progress} layout="vertical" margin={{ top: 0, right: 20, left: 0, bottom: 0 }}>
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="label" width={150} tick={{ fontSize: 12, fill: INK }} axisLine={false} tickLine={false} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} />
                  <Legend wrapperStyle={{ fontSize: 12, color: MUTED }} iconType="square" />
                  <Bar dataKey="confirmed" name="Confirmed" stackId="p" fill={GREEN} stroke="#fff" strokeWidth={2} barSize={20} isAnimationActive={false} />
                  <Bar dataKey="todo" name="To do" stackId="p" fill={BLUE} stroke="#fff" strokeWidth={2} barSize={20} radius={[0, 4, 4, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>No fixes in this area yet.</Empty>}
        </Panel>
        <Panel title="Fixes confirmed each week" sub="Fixes a live check has confirmed, by the Monday of the week.">
          {m.done.length ? (
            <div className="h-[200px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={m.done} margin={{ top: 14, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: AXIS }} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={30} />
                  <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIP} formatter={(v) => [v, 'Confirmed']} labelFormatter={(l) => `Week of ${l}`} />
                  <Bar dataKey="n" fill={GREEN} maxBarSize={38} radius={[4, 4, 0, 0]} isAnimationActive={false}><LabelList dataKey="n" position="top" style={{ fontSize: 12, fill: INK, fontWeight: 700 }} /></Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <Empty>Nothing is confirmed yet. A fix counts only when a check of the live site passes.</Empty>}
        </Panel>
        {histDays.length > 1 && <Panel title="Score over time" sub="One point for each saved scan of the site.">
          {histDays.length > 1 ? (
            <div className="h-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={histDays} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="day" tickFormatter={fmtDay} tick={{ fontSize: 11, fill: MUTED }} axisLine={{ stroke: AXIS }} tickLine={false} minTickGap={24} />
                  <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={34} />
                  <Tooltip contentStyle={TIP} labelFormatter={(l) => fmtDay(l)} cursor={{ stroke: AXIS }} />
                  {histAreas.length > 1 && <Legend wrapperStyle={{ fontSize: 12, color: MUTED }} iconType="plainline" />}
                  {histAreas.map(a => <Line key={a.key} type="monotone" dataKey={a.key} name={a.label} stroke={colorOf(a.key)} strokeWidth={2} dot={{ r: 4, stroke: '#fff', strokeWidth: 2, fill: colorOf(a.key) }} activeDot={{ r: 6 }} connectNulls isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : null}
        </Panel>}
      </div>
    </div>
  );
}

/** The fix plan in numbers and charts for one project: pick an area, or all of them. */
export function FixStats({ b, start = 'all' }) {
  const r = useFixPlan(b);
  const [area, setArea] = useState(start);
  const d = r.data;
  if (r.error) return null;
  if (!d) return <div className="h-40 rounded-xl bg-slate-100 animate-pulse" aria-hidden="true" />;
  const pill = (on) => `h-8 px-3 rounded-full text-12.5 font-semibold cursor-pointer ring-1 ring-inset ${on ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`;
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-16 font-semibold text-slate-900 mr-2">Where the fixes stand</h3>
        <button type="button" aria-pressed={area === 'all'} onClick={() => setArea('all')} className={pill(area === 'all')}>All areas</button>
        {d.areas.map(a => <button key={a.key} type="button" aria-pressed={area === a.key} onClick={() => setArea(a.key)} className={pill(area === a.key)}>{a.label}</button>)}
      </div>
      <FixInsights d={d} area={area} />
    </section>
  );
}
