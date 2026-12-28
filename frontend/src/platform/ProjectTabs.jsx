import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowRight, Globe, Link2, Sparkles, MessagesSquare, Layers, Gauge, Search, BarChart3 } from 'lucide-react';
import { useApi } from './seoApi';
import { AreaCard, summarize } from './ProjectAreas';
import GrowthProgress from './GrowthProgress';

/**
 * The tabs of the project dashboard show how an area is doing (its numbers and how they moved) and nothing else.
 * Every list of problems, fixes and details lives on its own page; each tab ends with the links to those pages.
 */
const TABS = {
  seo: { ids: ['seo'], chart: { only: ['seo', 'audit', 'security'], panes: ['moved', 'cats', 'weeks'] }, title: 'Website SEO',
    links: [['Full website audit', '/website-audit', 'Every error and warning, page by page'], ['SEO fixes and growth plan', '/plan/seo', 'What to change, step by step'], ['Tracked keywords', '/keyword-management/tracked', 'Positions of each keyword'], ['Page indexing', '/page-indexing', 'Which pages Google has indexed']] },
  backlinks: { ids: ['backlinks'], trend: 'backlinks', title: 'Backlinks',
    links: [['Every backlink', '/backlinks/links', 'The full list with the linking site'], ['Link opportunities', '/backlinks/opportunities', 'Sites worth asking for a link'], ['Backlink overview', '/backlinks/overview', 'Authority, new and lost links']] },
  ai: { ids: ['geo', 'aeo', 'aio'], chart: { only: ['geo', 'aeo'], panes: ['moved', 'weeks'] }, title: 'AI search',
    links: [['AI search tracker', '/geo-optimization', 'The prompts and the answers read from each engine'], ['AI search plan', '/plan/ai', 'GEO and AEO fixes and tasks'], ['Position tracking', '/rank-tracking/landscape', 'Where AI Overviews show for your keywords']] },
  sxo: { ids: ['sxo'], chart: { only: ['sxo'], panes: ['moved', 'weeks'] }, title: 'Search experience (SXO)',
    links: [['SXO dashboard', '/sxo', 'Speed, vitals and usability in detail'], ['SXO plan', '/plan/sxo', 'What to improve and what it is worth']] },
  traffic: { ids: ['search', 'traffic'], title: 'Search and traffic',
    links: [['Search and visitor insights', '/search-insights', 'Queries, pages and countries from Google'], ['Website traffic', '/traffic', 'Visits and where they come from']] }
};

const AREA_META = {
  seo: { id: 'seo', title: 'SEO', sub: 'Website health and rankings' }, backlinks: { id: 'backlinks', title: 'Backlinks', sub: 'Who links to the site' },
  geo: { id: 'geo', title: 'GEO · AI search', sub: 'Named in ChatGPT, Gemini and others' }, aeo: { id: 'aeo', title: 'AEO · answer engines', sub: 'Pages ready to be quoted as answers' },
  aio: { id: 'aio', title: 'AIO · AI Overviews', sub: 'Google’s AI answer box' }, sxo: { id: 'sxo', title: 'SXO · experience', sub: 'Speed, vitals and usability' },
  search: { id: 'search', title: 'Google Search', sub: 'Search Console, last 28 days' }, traffic: { id: 'traffic', title: 'Website traffic', sub: 'Analytics 4, last 28 days' }
};

/** New backlinks found, week by week (from the project's own saved history). */
function BacklinkTrend({ bid }) {
  const r = useApi(`/businesses/${bid}/dashboard?range=all`);
  const rows = useMemo(() => { const d = r.data; return d ? d.labels.map((label, i) => ({ label, backlinks: d.series?.backlinks?.[i] || 0 })) : []; }, [r.data]);
  if (r.error) return null;
  const any = rows.some(x => x.backlinks);
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <h3 className="text-15 font-semibold text-slate-900">New backlinks found</h3>
      <p className="text-12 text-slate-500 mb-3">Links the crawler found for the first time, by period.</p>
      {!r.data ? <div className="h-48 animate-pulse rounded-lg bg-slate-100" /> : any ? (
        <div className="h-[240px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#e7e7e7" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#666' }} axisLine={{ stroke: '#c2c2c2' }} tickLine={false} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#666' }} axisLine={false} tickLine={false} width={36} />
              <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={{ borderRadius: 10, border: '1px solid #e7e7e7', fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12, color: '#666' }} iconType="square" />
              <Bar dataKey="backlinks" name="New backlinks" fill="#257de0" maxBarSize={36} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-13 text-slate-500">No new backlink has been recorded yet. The line starts when the crawler finds one.</div>}
    </section>
  );
}

const weekOf = (d) => { const t = new Date(`${d}T00:00:00`); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const dayLabel = (d) => new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const weekly = (series, key) => { const m = new Map(); (series || []).forEach(r => { if (r.date) m.set(weekOf(r.date), (m.get(weekOf(r.date)) || 0) + (r[key] || 0)); }); return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, value]) => ({ day, value })); };
const TIPS = { borderRadius: 10, border: '1px solid #e7e7e7', fontSize: 12 };

function WeekBars({ title, sub, data, name, color }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5 min-w-0">
      <h3 className="text-15 font-semibold text-slate-900">{title}</h3>
      <p className="text-12 text-slate-500 mb-3">{sub}</p>
      {data.length ? (
        <div className="h-[220px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid stroke="#e7e7e7" vertical={false} />
              <XAxis dataKey="day" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: '#666' }} axisLine={{ stroke: '#c2c2c2' }} tickLine={false} minTickGap={24} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#666' }} axisLine={false} tickLine={false} width={40} />
              <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIPS} labelFormatter={(l) => `Week of ${dayLabel(l)}`} formatter={(v) => [v.toLocaleString('en-GB'), name]} />
              <Bar dataKey="value" name={name} fill={color} maxBarSize={30} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-13 text-slate-500">Nothing was recorded in this period.</div>}
    </section>
  );
}

/** The saved Search Console and Analytics history of the project, week by week, and where the visits came from. */
function TrafficCharts({ P }) {
  const pay = P.ins.data?.data;
  const sc = pay?.search_console?.overview, ga = pay?.analytics;
  if (!pay) return null;
  const channels = (ga?.by_channel || []).slice(0, 6).map(c => ({ label: c.channel, value: c.sessions || 0 }));
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {sc?.state === 'ok' && <WeekBars title="Google clicks" sub={`Visits from Google search, by week (${pay.search_console.period?.days || 90} days).`} data={weekly(sc.series, 'clicks')} name="Clicks" color="#257de0" />}
        {ga?.state === 'ok' && <WeekBars title="Website sessions" sub={`Visits to the site, by week (${ga.period?.days || 90} days).`} data={weekly(ga.series, 'sessions')} name="Sessions" color="#00b894" />}
      </div>
      {channels.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-15 font-semibold text-slate-900">Where the visits came from</h3>
          <p className="text-12 text-slate-500 mb-2">Sessions by channel in the same period.</p>
          <div style={{ height: channels.length * 34 + 20 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={channels} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }}>
                <XAxis type="number" hide />
                <YAxis type="category" dataKey="label" width={130} tick={{ fontSize: 12, fill: '#191919' }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: 'rgba(0,0,0,0.04)' }} contentStyle={TIPS} formatter={(v) => [v.toLocaleString('en-GB'), 'Sessions']} />
                <Bar dataKey="value" fill="#257de0" barSize={16} radius={[0, 4, 4, 0]} background={{ fill: '#f3f3f3', radius: 4 }} isAnimationActive={false}><LabelList dataKey="value" position="right" style={{ fontSize: 12, fill: '#191919', fontWeight: 600 }} /></Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}

function GoDeeper({ links }) {
  return (
    <section aria-label="Open the full pages">
      <h3 className="text-13 font-semibold uppercase tracking-wide text-slate-500 mb-2">Want the details?</h3>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        {links.map(([t, to, hint]) => (
          <Link key={to} to={to} className="group flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 hover:border-slate-300 hover:shadow-sm">
            <span className="min-w-0 flex-1"><span className="block text-13.5 font-semibold text-slate-900">{t}</span><span className="block text-12 text-slate-500">{hint}</span></span>
            <ArrowRight size={15} className="shrink-0 text-slate-300 group-hover:text-slate-600" />
          </Link>
        ))}
      </div>
    </section>
  );
}

export default function TabStats({ P, tab }) {
  const cfg = TABS[tab];
  const S = summarize(P);
  if (!cfg) return null;
  const cards = cfg.ids.map(id => AREA_META[id]);
  const cols = { 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-2 xl:grid-cols-3' }[Math.min(3, cards.length)];
  return (
    <div className="space-y-5">
      <div className={`grid grid-cols-1 gap-3 ${cols}`}>{cards.map(a => <AreaCard key={a.id} a={{ ...a, icon: AREA_ICON[a.id], tab: null }} s={S[a.id]} onTab={() => {}} />)}</div>
      {cfg.chart && <GrowthProgress key={tab} bid={P.b.id} only={cfg.chart.only} panes={cfg.chart.panes} title={`${cfg.title}: how it has moved`} />}
      {cfg.trend === 'backlinks' && <BacklinkTrend bid={P.b.id} />}
      {tab === 'traffic' && <TrafficCharts P={P} />}
      <GoDeeper links={cfg.links} />
    </div>
  );
}

// the icons the area cards use (the same ones as the Overview)
const AREA_ICON = { seo: Globe, backlinks: Link2, geo: Sparkles, aeo: MessagesSquare, aio: Layers, sxo: Gauge, search: Search, traffic: BarChart3 };
