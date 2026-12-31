import React, { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, CalendarCheck, Eye, Globe, MapPinned, Minus, MousePointerClick, Navigation, Phone, Search } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, Segmented, SkStats } from './SeoUi';
import { useApi } from './seoApi';

/** The Performance page: pick a number at the top to see it day by day; below, where people found the profile and what they did. */

const LOOK = {
  views: [Eye, '#4f46e5'], interactions: [MousePointerClick, '#0284c7'], views_search: [Search, '#6366f1'], views_maps: [MapPinned, '#059669'],
  website_clicks: [Globe, '#0284c7'], calls: [Phone, '#d97706'], directions: [Navigation, '#7c3aed'], bookings: [CalendarCheck, '#db2777']
};
const HEADLINE = ['views', 'interactions', 'calls', 'directions', 'website_clicks']; // the ones that can be picked for the graph
const num = (v) => Number(v || 0).toLocaleString('en-IN');
const day = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Change({ m, has }) {
  if (!has) return <span className="text-11.5 text-slate-400">no earlier data</span>;
  const pct = m.change_pct;
  if (pct == null || pct === 0) return <span className="inline-flex items-center gap-1 text-11.5 font-semibold text-slate-500"><Minus size={12} />no change</span>;
  const up = pct > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-12 font-semibold tabular-nums ${up ? 'text-emerald-600' : 'text-rose-600'}`}>
      {up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(pct).toLocaleString('en-IN', { maximumFractionDigits: 1 })}%<span className="ml-1 font-normal text-slate-400">was {num(m.previous)}</span>
    </span>
  );
}

/** Parts of one total as labelled bars. */
function Split({ title, total, parts }) {
  return (
    <Card title={title}>
      <ul className="space-y-3">
        {parts.map((m) => {
          const [Icon, tone] = LOOK[m.key];
          const share = total ? Math.round((m.total / total) * 100) : 0;
          return (
            <li key={m.key}>
              <div className="flex items-center gap-2 text-13">
                <Icon size={14} style={{ color: tone }} />
                <span className="text-slate-700">{m.label}</span>
                <span className="ml-auto font-bold tabular-nums text-slate-900">{num(m.total)}</span>
                <span className="w-10 text-right text-11.5 tabular-nums text-slate-400">{share}%</span>
              </div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${share}%`, background: tone }} /></div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export default function GbpPerformance({ b, children, keywords }) {
  const [days, setDays] = useState(28);
  const [pick, setPick] = useState('views');
  const perf = useApi(`/businesses/${b.id}/gbp/performance?days=${days}`);
  const p = perf.data;
  const by = Object.fromEntries((p?.metrics || []).map((m) => [m.key, m]));
  const chosen = by[pick] || by.views;
  const [, tone] = LOOK[chosen?.key] || LOOK.views;
  const points = chosen && p.days_dates ? p.days_dates.map((d, i) => ({ date: day(d), value: chosen.series[i] ?? 0 })) : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented size="md" label="Period" value={days} onChange={setDays} options={[[7, 'Last 7 days'], [28, 'Last 28 days']]} />
        {p?.has_data && <span className="text-12.5 text-slate-500">{day(p.start)} to {day(p.end)}{p.has_previous ? ` · compared with the ${days} days before` : ''}</span>}
      </div>

      {perf.error && <Card><p role="alert" className="py-6 text-center text-13 text-rose-700">{perf.error.message}</p></Card>}
      {!p ? (!perf.error && <SkStats cols="grid-cols-2 lg:grid-cols-5" labels={['Profile views', 'Customer actions', 'Calls', 'Directions', 'Website clicks']} />)
        : !p.has_data ? (
          <Card><p className="py-8 text-center text-13 text-slate-500">No daily numbers from Google have been read for this profile yet. Press <b>Sync</b> on the Google profile above to read them (Google reports each day two days late).</p></Card>
        ) : (
          <>
            <section className="overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200">
              <div role="tablist" aria-label="Number shown in the graph" className="grid grid-cols-2 border-b border-slate-100 md:grid-cols-5">
                {HEADLINE.map((k) => by[k] && (() => {
                  const m = by[k];
                  const [Icon, color] = LOOK[k];
                  const on = chosen.key === k;
                  return (
                    <button key={k} type="button" role="tab" aria-selected={on} onClick={() => setPick(k)} title={m.hint}
                      className={`cursor-pointer border-b-[3px] px-4 py-3 text-left transition ${on ? 'bg-slate-50' : 'border-transparent hover:bg-slate-50'}`} style={on ? { borderColor: color } : undefined}>
                      <span className="flex items-center gap-1.5 text-12 font-semibold text-slate-500"><Icon size={13} style={{ color }} />{m.label}</span>
                      <span className="mt-1 block text-24 font-bold leading-tight tabular-nums text-slate-900">{num(m.total)}</span>
                      <Change m={m} has={p.has_previous} />
                    </button>
                  );
                })())}
              </div>
              <div className="px-4 pb-3 pt-4">
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-13 font-bold text-slate-900">{chosen.label}, day by day</h3>
                  <span className="text-12 text-slate-500">{chosen.best_day ? <>Best day {day(chosen.best_day.day)}: <b className="tabular-nums text-slate-700">{num(chosen.best_day.value)}</b></> : 'Nothing in this period'}</span>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={points} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <defs><linearGradient id="perfFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={tone} stopOpacity={0.22} /><stop offset="100%" stopColor={tone} stopOpacity={0} /></linearGradient></defs>
                      <CartesianGrid stroke="#eef2f7" vertical={false} />
                      <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={{ stroke: '#e2e8f0' }} minTickGap={24} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
                      <Tooltip formatter={(v) => [num(v), chosen.label]} />
                      <Area type="monotone" dataKey="value" stroke={tone} strokeWidth={2} fill="url(#perfFill)" isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>

            <div className="grid items-start gap-4 lg:grid-cols-2">
              <Split title="Where people found you" total={by.views?.total || 0} parts={[by.views_search, by.views_maps].filter(Boolean)} />
              <Split title="What they did" total={by.interactions?.total || 0} parts={[by.website_clicks, by.calls, by.directions, by.bookings].filter(Boolean)} />
            </div>
            <p className="text-12 text-slate-500">Google reports the newest days late, so the period ends on {day(p.end)}. Booking interactions appear only where the category has a Book button.</p>
          </>
        )}

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="min-w-0 xl:col-span-2">{children}</div>
        <Card title="Searches that showed you" subtitle="Monthly impressions; low values are rounded to “< n”" pad={false}>{keywords}</Card>
      </div>
    </div>
  );
}
