import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ResponsiveContainer, LineChart, Line, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell } from 'recharts';
import { Sparkles, Bot, ShieldCheck, CalendarClock, Briefcase, Activity, AlertTriangle, ClipboardCheck, Layers, Target, Search, CheckCircle2, ArrowUp, ArrowDown, ArrowRight, Phone, Navigation, MousePointerClick, Settings2, ScanSearch, Globe, Store, Star, Send, User, ChevronRight, FileText, HeartPulse, BarChart3, Plus, Link2, Workflow, MessageSquare, Settings, Plug, Wrench, PenLine, TrendingUp, MapPin, Lightbulb, Radar, Swords } from 'lucide-react';
import { SeoShell, Card, ChartTooltip, ErrorNote, SERIES, scoreLevel, scoreWord, useModulePath, useSeoBusiness, Drawer, Tabs, Sk, SkStats, SkTable, SkChart, SkList, SkCard } from './SeoUi';
import { useApi, usePoll, fmtDate, fmtDateTime } from './seoApi';
import { ReportsModal } from './CopilotPanel';
const STATUS_META = {
  active: { label: 'Active', tone: 'green', color: '#1abc9c' },
  needs_approval: { label: 'Needs approval', tone: 'amber', color: '#f7b84b' },
  paused: { label: 'Paused', tone: 'gray', color: '#94a3b8' }
};
const EVERY = { daily: 'Daily', weekly: 'Weekly', fortnightly: 'Fortnightly', monthly: 'Monthly' };
const LEVEL_DOT = { critical: 'bg-red-500', serious: 'bg-orange-500', warning: 'bg-amber-400', info: 'bg-slate-300' };
const PLAN_ORDER = { Starter: 0, Growth: 1, Pro: 2, Agency: 3, 'No plan': 4 };
const AGENT_ICON = { audit: Globe, gbp: Store, review: Star, outreach: Send };
const scoreText = (s) => (s == null ? 'text-slate-400' : s >= 80 ? 'text-emerald-700' : s >= 60 ? 'text-amber-700' : 'text-red-600');
const scoreBar = (s) => (s >= 80 ? 'bg-emerald-500' : s >= 60 ? 'bg-amber-400' : s >= 40 ? 'bg-orange-500' : 'bg-red-500');
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const relDay = (iso) => {
  if (!iso) return '—';
  const days = Math.round((new Date(iso) - new Date()) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
};
const dayGroup = (iso) => {
  const d = new Date(iso); const t = new Date();
  const diff = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 86400000);
  return diff <= 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
};
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
function SectionHeader({ icon: Icon, title, subtitle, right }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 mb-3">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-white ring-1 ring-inset ring-slate-200 shadow-sm flex items-center justify-center text-indigo-600"><Icon size={16} /></span>
        <div>
          <h2 className="text-15 font-semibold text-slate-900 leading-tight">{title}</h2>
          {subtitle && <p className="text-12 text-slate-500">{subtitle}</p>}
        </div>
      </div>
      {right}
    </div>
  );
}

/* ── Projects ────────────────────────────────────────────────────────────── */

/* ── AI operations ───────────────────────────────────────────────────────── */

function Agents({ ai }) {
  return (
    <Card className="h-full" title="AI agents" subtitle="Proposed and applied in the last 30 days">
      <ul className="space-y-3.5">
        {Object.entries(ai.agents).map(([key, a]) => {
          const Icon = AGENT_ICON[key] || Bot;
          const total = Math.max(1, a.applied_30 + a.pending + a.rejected_30);
          return (
            <li key={key} className="flex items-start gap-3">
              <span className="w-9 h-9 rounded bg-violet-50 ring-1 ring-inset ring-violet-100 text-violet-600 flex items-center justify-center shrink-0"><Icon size={16} /></span>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2"><span className="text-13 font-semibold text-slate-900">{a.label}</span><span className="text-11 text-slate-500 tabular-nums">{a.proposed_30} proposed</span></div>
                <div className="text-11 text-slate-500 truncate">{a.does}</div>
                <div className="mt-1.5 flex h-1.5 rounded-full overflow-hidden bg-slate-100">
                  <div className="bg-emerald-500" style={{ width: `${(a.applied_30 / total) * 100}%` }} />
                  <div className="bg-amber-400" style={{ width: `${(a.pending / total) * 100}%` }} />
                  <div className="bg-slate-300" style={{ width: `${(a.rejected_30 / total) * 100}%` }} />
                </div>
                <div className="mt-1 flex gap-3 text-11 text-slate-500"><span><b className="text-emerald-700">{a.applied_30}</b> applied</span><span><b className="text-amber-700">{a.pending}</b> waiting</span><span><b className="text-slate-700">{a.rejected_30}</b> rejected</span></div>
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function AgentSchedule({ upcoming }) {
  const path = useModulePath();
  const groups = upcoming.slice(0, 10).reduce((g, u) => { const k = dayGroup(u.at); (g[k] = g[k] || []).push(u); return g; }, {});
  return (
    <Card className="h-full" title="Agent schedule" subtitle="Upcoming automatic work"
      action={<Link to={path('seo-automation')} className="inline-flex items-center gap-1 text-12 font-semibold text-indigo-700 hover:underline whitespace-nowrap"><Settings2 size={12} /> Manage</Link>}>
      {upcoming.length ? (
        <div className="space-y-4">
          {Object.entries(groups).map(([day, items]) => (
            <div key={day}>
              <div className="text-11 font-semibold   text-slate-500 mb-1.5">{day}</div>
              <ol className="relative border-l border-slate-200 ml-1.5 space-y-2.5">
                {items.map((u, i) => (
                  <li key={i} className="pl-4 relative">
                    <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full bg-indigo-500 ring-2 ring-white" />
                    <div className="text-13 font-medium text-slate-800">{u.label}</div>
                    <div className="text-11 text-slate-500">{u.project} · {EVERY[u.every] || u.every}</div>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      ) : <div className="py-6 text-center text-13 text-slate-500"><CalendarClock size={22} className="mx-auto text-slate-300 mb-1" />Nothing scheduled. Set up services in Automation Pipeline.</div>}
    </Card>
  );
}

/* ── Performance & health ────────────────────────────────────────────────── */

function Delta({ now, before }) {
  if (!before) return <span className="text-11 text-slate-400">no earlier data</span>;
  const pct = Math.round(((now - before) / before) * 100);
  if (!pct) return <span className="text-11 text-slate-500">same as before</span>;
  return <span className={`inline-flex items-center gap-0.5 text-11 font-semibold ${pct > 0 ? 'text-emerald-700' : 'text-red-600'}`}>{pct > 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{Math.abs(pct)}% vs previous 30 days</span>;
}

function CustomerActions({ insights }) {
  const now = insights.last_30;
  const before = insights.previous_30;
  const daily = insights.daily.map(x => ({ day: fmtDate(x.day).slice(0, 6), calls: x.calls, directions: x.directions, clicks: x.website_clicks }));
  return (
    <Card className="xl:col-span-2 h-full" title="Customer actions from Google" subtitle="All projects · last 30 days">
      <div className="grid grid-cols-3 gap-3">
        {[[Phone, 'Calls', now.calls, before.calls, SERIES[0]], [Navigation, 'Directions', now.directions, before.directions, SERIES[1]], [MousePointerClick, 'Website clicks', now.website_clicks, before.website_clicks, SERIES[2]]].map(([I, label, n, p, c]) => (
          <div key={label} className="rounded bg-slate-50 ring-1 ring-inset ring-slate-200 p-3">
            <div className="flex items-center gap-1.5 text-12 text-slate-500"><span className="w-2 h-2 rounded-full" style={{ background: c }} /><I size={13} /> {label}</div>
            <div className="text-xl font-bold text-slate-900 tabular-nums">{n.toLocaleString()}</div>
            <Delta now={n} before={p} />
          </div>
        ))}
      </div>
      {daily.length > 1 ? (
        <div className="h-52 mt-4">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={daily} margin={{ top: 5, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} minTickGap={24} />
              <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip content={<ChartTooltip />} />
              <Line type="monotone" dataKey="calls" name="Calls" stroke={SERIES[0]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="directions" name="Directions" stroke={SERIES[1]} strokeWidth={2} dot={false} isAnimationActive={false} />
              <Line type="monotone" dataKey="clicks" name="Website clicks" stroke={SERIES[2]} strokeWidth={2} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : <div className="mt-4 rounded border border-dashed border-slate-200 py-10 text-center text-13 text-slate-500">Daily calls, directions and clicks appear once projects have their Google profile linked and synced.</div>}
    </Card>
  );
}

function Portfolio({ projects, totals }) {
  const data = Object.entries(totals.by_status).filter(([, n]) => n).map(([s, n]) => ({ name: STATUS_META[s]?.label || s, value: n, color: STATUS_META[s]?.color || '#94a3b8' }));
  const plans = Object.entries(projects.reduce((m, p) => ({ ...m, [p.plan || 'No plan']: (m[p.plan || 'No plan'] || 0) + 1 }), {})).sort(([a], [b]) => (PLAN_ORDER[a] ?? 9) - (PLAN_ORDER[b] ?? 9));
  return (
    <Card className="h-full" title="Portfolio" subtitle={plural(totals.projects, 'project')}>
      <div className="flex items-center gap-4">
        <div className="relative w-28 h-28 shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={38} outerRadius={54} paddingAngle={data.length > 1 ? 3 : 0} stroke="none" isAnimationActive={false}>{data.map(d => <Cell key={d.name} fill={d.color} />)}</Pie></PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"><span className="text-xl font-bold text-slate-900">{totals.projects}</span><span className="text-9   text-slate-500">projects</span></div>
        </div>
        <ul className="flex-1 space-y-1.5 text-13">
          {Object.entries(STATUS_META).map(([s, m]) => <li key={s} className="flex items-center justify-between gap-2"><span className="flex items-center gap-2 text-slate-700"><span className="w-2.5 h-2.5 rounded-full" style={{ background: m.color }} />{m.label}</span><b className="tabular-nums text-slate-900">{totals.by_status[s] || 0}</b></li>)}
        </ul>
      </div>
      <div className="mt-4 pt-3 border-t border-slate-100">
        <div className="text-11 font-semibold   text-slate-500 mb-2">Plans</div>
        <div className="flex flex-wrap gap-1.5">{plans.map(([plan, n]) => <span key={plan} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-violet-50 ring-1 ring-inset ring-violet-200 text-12 font-medium text-violet-800">{plan}<span className="text-violet-500 tabular-nums">{n}</span></span>)}</div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 text-12">
        <div className="rounded-lg bg-slate-50 px-2.5 py-2"><div className="text-slate-500">Google linked</div><div className="font-semibold text-slate-900">{totals.gbp_linked} of {totals.projects}</div></div>
        <div className="rounded-lg bg-slate-50 px-2.5 py-2"><div className="text-slate-500">With a website</div><div className="font-semibold text-slate-900">{projects.filter(p => p.website).length} of {totals.projects}</div></div>
      </div>
    </Card>
  );
}

function AreaHealth({ areas, total }) {
  const labels = { gbp: 'Google profile', rankings: 'Rankings', technical: 'Technical', onpage: 'On-page', backlinks: 'Backlinks', citations: 'Citations' };
  return (
    <Card className="h-full" title="SEO health by area" subtitle="Average across projects">
      <ul className="space-y-3">
        {Object.entries(labels).map(([k, label]) => {
          const a = areas[k] || {};
          return (
            <li key={k}>
              <div className="flex items-center justify-between gap-2 text-13">
                <span className="font-medium text-slate-800">{label}</span>
                <span className="text-12 text-slate-500"><b className={`tabular-nums ${scoreText(a.avg)}`}>{a.avg ?? '—'}</b><span className="ml-2">{a.audited}/{total} audited{a.failed ? <span className="text-red-600"> · {a.failed} failed</span> : ''}</span></span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden">{a.avg != null && <div className={`h-full rounded-full ${scoreBar(a.avg)}`} style={{ width: `${a.avg}%` }} />}</div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function Coverage({ coverage, total }) {
  return (
    <Card className="h-full" title="Service coverage" subtitle="Projects each SEO service runs for">
      <ul className="space-y-3">
        {Object.entries(coverage).map(([job, c]) => (
          <li key={job}>
            <div className="flex items-center justify-between text-13"><span className="font-medium text-slate-800">{c.label}</span><span className="text-12 text-slate-500"><b className="text-slate-900 tabular-nums">{c.projects}</b> of {total}</span></div>
            <div className="mt-1 h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${total ? (c.projects / total) * 100 : 0}%` }} /></div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ActivityLog({ projects }) {
  const act = useApi('/activity?limit=8');
  const names = Object.fromEntries(projects.map(p => [p.id, p.name]));
  const isAgent = (actor) => /agent|scheduler|autopilot|\bai\b/i.test(actor || '');
  return (
    <Card className="h-full" title="Activity" subtitle="AI agents and the team">
      {act.error ? <ErrorNote>{act.error.message}</ErrorNote> : (act.data || []).length ? (
        <ol className="space-y-3">
          {act.data.map(a => {
            const agent = isAgent(a.actor);
            return (
              <li key={a.id} className="flex items-start gap-2.5">
                <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${agent ? 'bg-violet-50 text-violet-600 ring-1 ring-inset ring-violet-100' : 'bg-slate-100 text-slate-500'}`}>{agent ? <Bot size={14} /> : <User size={14} />}</span>
                <div className="min-w-0 flex-1">
                  <div className="text-13 text-slate-800">{String(a.action || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())}</div>
                  <div className="text-11 text-slate-500 truncate">{[names[a.business_id], a.actor, fmtDateTime(a.created_at)].filter(Boolean).join(' · ')}</div>
                </div>
              </li>
            );
          })}
        </ol>
      ) : act.data && <div className="py-6 text-center text-13 text-slate-500">No activity yet.</div>}
    </Card>
  );
}

/** Equal-height cards in a row; the column count follows how many cards are present. */
const PANELS = {
  performance: { label: 'Performance', icon: BarChart3, hint: 'Calls, directions and website clicks; projects by status' },
  health: { label: 'Project health', icon: HeartPulse, hint: 'Scores by area and which services run where' },
  agents: { label: 'AI agents & schedule', icon: Bot, hint: "What each agent did and what's scheduled next" },
  activity: { label: 'Activity log', icon: Activity, hint: 'Everything the team and the agents did' }
};

/* ── Control panel ───────────────────────────────────────────────────────── */

/** The top band: the state of the whole portfolio in one sentence, and the things done most often. */
function StatusBand({ t, onReports }) {
  const path = useModulePath();
  const bad = t.needs_attention > 0 || t.pending_tasks > 0;
  const line = t.projects === 0 ? 'No projects yet. Add the first one to start.'
    : !bad ? `All ${plural(t.projects, 'project')} on track.`
    : [t.needs_attention > 0 && `${plural(t.needs_attention, 'project')} need${t.needs_attention === 1 ? 's' : ''} attention`, t.pending_tasks > 0 && `${plural(t.pending_tasks, 'AI change')} waiting for approval`].filter(Boolean).join(' · ');
  const btn = 'h-9 px-3 rounded ring-1 ring-inset inline-flex items-center gap-1.5 text-12.5 font-semibold cursor-pointer';
  return (
    <div className="ai-glass-card rounded px-5 py-4 flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <span className="relative flex h-3 w-3 shrink-0"><span className={`absolute inline-flex h-full w-full rounded-full opacity-60 ${bad ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'}`} /><span className={`relative inline-flex h-3 w-3 rounded-full ${bad ? 'bg-amber-500' : 'bg-emerald-500'}`} /></span>
        <div className="min-w-0">
          <div className="text-16 font-semibold text-slate-900 leading-tight">{greeting()}</div>
          <div className="text-13 text-slate-600 truncate">{line}</div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {t.pending_tasks > 0 && <Link to={path('automation')} className={`${btn} bg-amber-50 ring-amber-200 text-amber-900 hover:bg-amber-100`}><ClipboardCheck size={14} />Approve {t.pending_tasks}</Link>}
        <button type="button" onClick={onReports} className={`${btn} bg-white ring-slate-200 text-slate-700 hover:bg-slate-50`}><FileText size={14} className="text-indigo-500" />Reports</button>
        <Link to={path('onboarding')} className={`${btn} bg-slate-900 ring-slate-900 text-white hover:bg-slate-800`}><Plus size={14} />Add project</Link>
      </div>
    </div>
  );
}

/** A figure that is also the way in: click it to open the screen it comes from. */
function KpiLink({ icon: Icon, label, value, hint, tone, to }) {
  const path = useModulePath();
  const tones = { indigo: 'bg-indigo-50 text-indigo-600', emerald: 'bg-emerald-50 text-emerald-600', red: 'bg-red-50 text-red-600', amber: 'bg-amber-50 text-amber-600', sky: 'bg-sky-50 text-sky-600', violet: 'bg-violet-50 text-violet-600', slate: 'bg-slate-100 text-slate-500' };
  return (
    <Link to={path(to)} title={hint} className="group ai-glass-card rounded p-3.5 flex items-center gap-3 min-w-0 transition-transform hover:-translate-y-0.5 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
      <span className={`w-10 h-10 rounded-lg ${tones[tone] || tones.slate} flex items-center justify-center shrink-0`}><Icon size={18} /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-12 font-medium text-slate-500 truncate">{label}</span>
        <span className="block text-20 leading-tight font-bold text-slate-900 tabular-nums">{value}</span>
        {hint && <span className="block text-11.5 text-slate-500 truncate">{hint}</span>}
      </span>
      <ChevronRight size={14} className="shrink-0 text-slate-300 group-hover:text-indigo-500" />
    </Link>
  );
}

const dotFor = (s) => (s == null ? 'bg-slate-300' : s >= 80 ? 'bg-emerald-500' : s >= 60 ? 'bg-amber-400' : 'bg-red-500');

function ModuleRow({ icon: Icon, label, value, note, to, score }) {
  const path = useModulePath();
  return (
    <Link to={path(to)} title={note} className="group flex items-center gap-2.5 rounded px-2 py-1.5 hover:bg-slate-50 outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
      <Icon size={15} className="shrink-0 text-slate-400 group-hover:text-indigo-500" />
      <span className="min-w-0 flex-1 truncate text-13 text-slate-700">{label}</span>
      {score !== undefined && <span className={`h-2 w-2 shrink-0 rounded-full ${dotFor(score)}`} />}
      <span className="shrink-0 text-12.5 font-semibold tabular-nums text-slate-900">{value}</span>
    </Link>
  );
}

/** The whole job in six steps, each with the live count of how far the projects have got. */
function HowItWorks({ pf }) {
  const { totals: t, projects, coverage = {}, ai, areas = {} } = pf;
  const n = t.projects;
  const waiting = Object.values(ai?.agents || {}).reduce((s, a) => s + a.pending, 0);
  const applied = Object.values(ai?.agents || {}).reduce((s, a) => s + a.applied_30, 0);
  const steps = [
    { icon: Plug, title: 'Connect', text: 'Add the website and link the Google profile.', figure: `${projects.filter(p => p.website).length}/${n}`, caption: 'have a website', to: 'onboarding' },
    { icon: ScanSearch, title: 'Audit', text: 'Crawl the site, the profile and the links; score each part.', figure: `${projects.filter(p => p.health != null).length}/${n}`, caption: 'audited', to: 'website-audit' },
    { icon: Wrench, title: 'Fix', text: 'The AI proposes fixes; you approve, or let it apply them.', figure: waiting, caption: `waiting · ${applied} applied in 30d`, to: 'fix-plan' },
    { icon: PenLine, title: 'Publish', text: 'Blog posts, Google posts and replies, written for you.', figure: coverage.posts?.projects ?? 0, caption: 'projects with posts', to: 'ai-content-generation' },
    { icon: Navigation, title: 'Track', text: 'Rankings, visitors, AI answers and customer actions.', figure: areas.rankings?.audited ?? 0, caption: 'projects with rankings', to: 'rank-tracking' },
    { icon: FileText, title: 'Report', text: 'Monthly results sent to the client.', figure: coverage.report?.projects ?? 0, caption: 'reports scheduled', to: 'reports' }
  ];
  return (
    <section>
      <SectionHeader icon={Workflow} title="How bevisibe works" subtitle="We run search visibility for a business: find what is wrong, fix it, publish content, then measure and report." />
      <ol className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
        {steps.map((s, i) => <HowStep key={s.title} step={s} index={i + 1} last={i === steps.length - 1} />)}
      </ol>
    </section>
  );
}

function HowStep({ step: s, index, last }) {
  const path = useModulePath();
  return (
    <li className="relative">
      <Link to={path(s.to)} className="ai-glass-card rounded p-3.5 h-full flex flex-col gap-2 hover:-translate-y-0.5 transition-transform outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
        <div className="flex items-center gap-2">
          <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-12 font-bold flex items-center justify-center">{index}</span>
          <s.icon size={15} className="text-slate-500" />
          <span className="text-14 font-semibold text-slate-900">{s.title}</span>
        </div>
        <p className="text-12 text-slate-500 leading-snug flex-1">{s.text}</p>
        <div><span className="text-20 font-bold text-slate-900 tabular-nums">{s.figure}</span> <span className="text-11.5 text-slate-500">{s.caption}</span></div>
      </Link>
      {!last && <ArrowRight size={14} className="hidden xl:block absolute -right-2.5 top-1/2 -translate-y-1/2 text-slate-300 z-10" />}
    </li>
  );
}

/** Every part of the software, in the order of the sidebar: what it is for, its numbers, a link in. */
function Modules({ pf }) {
  const { totals: t, areas = {}, coverage = {}, ai, projects } = pf;
  const avg = (...keys) => { const v = keys.map(k => areas[k]?.avg).filter(x => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const score = (n) => (n == null ? 'Not audited' : `${n}/100`);
  const waiting = Object.values(ai?.agents || {}).reduce((n, a) => n + a.pending, 0);
  const unreplied = projects.reduce((n, p) => n + (p.unreplied_reviews || 0), 0);
  const site = avg('technical', 'onpage'), gbp = areas.gbp?.avg ?? null, rk = areas.rankings?.avg ?? null, cit = areas.citations?.avg ?? null, bl = areas.backlinks?.avg ?? null;
  const groups = [
    { title: 'SEO', icon: TrendingUp, tone: 'text-sky-600 bg-sky-50', what: 'Make the website easy for Google to find, read and rank.', rows: [
      { icon: Workflow, label: 'SEO Autopilot', value: 'Open', to: 'seo-autopilot', note: 'Daily audit, fixes and blog posts, run for you' },
      { icon: Globe, label: 'Website audit', value: score(site), score: site, to: 'website-audit', note: 'Technical and on-page health' },
      { icon: Target, label: 'Competitors', value: 'Compare', to: 'competitor-finder', note: 'Who ranks above you' },
      { icon: Search, label: 'Keywords', value: 'Research', to: 'keyword-management', note: 'Find, map and track keywords' },
      { icon: Navigation, label: 'Position tracking', value: score(rk), score: rk, to: 'rank-tracking', note: 'Where you rank, by place' },
      { icon: Link2, label: 'Backlinks', value: score(bl), score: bl, to: 'backlinks/overview', note: 'Links to your site: audit and outreach' }] },
    { title: 'GMB · Google profile', icon: MapPin, tone: 'text-emerald-600 bg-emerald-50', what: 'Run the Google Business Profile: details, posts, photos, reviews.', rows: [
      { icon: Store, label: 'Profile manager', value: score(gbp), score: gbp, to: 'gmb-profile', note: `${t.gbp_linked} of ${t.projects} linked` },
      { icon: Star, label: 'Reviews', value: `${unreplied} unreplied`, score: unreplied ? 50 : 90, to: 'reviews', note: 'Reviews waiting for a reply' },
      { icon: ShieldCheck, label: 'Citations & NAP', value: score(cit), score: cit, to: 'off-page-seo/citations', note: 'Name, address and phone on other sites' },
      { icon: Bot, label: 'GMB automation', value: `${waiting} waiting`, score: waiting ? 50 : 90, to: 'gmb-automation', note: 'Changes waiting for approval' },
      { icon: Phone, label: 'Leads', value: `${t.leads_30} in 30d`, to: 'leads', note: 'Calls, forms and bookings' }] },
    { title: 'Blogs & content', icon: FileText, tone: 'text-amber-600 bg-amber-50', what: 'Find topics, write articles, publish them to the website.', rows: [
      { icon: Lightbulb, label: 'Topic finder', value: 'Open', to: 'ai-content-generation/trends', note: 'What people search for' },
      { icon: Sparkles, label: 'AI article writer', value: `${coverage.posts?.projects ?? 0} projects`, to: 'ai-content-generation/blog', note: 'Drafts written from your keywords' },
      { icon: CalendarClock, label: 'Content calendar', value: 'Open', to: 'ai-content-generation/calendar', note: 'What is posted and when' },
      { icon: Settings2, label: 'Publishing setup', value: 'Open', to: 'ai-content-generation/publishing', note: 'How posts reach the website' }] },
    { title: 'AI search (GEO)', icon: Sparkles, tone: 'text-violet-600 bg-violet-50', what: 'Be named in ChatGPT, Gemini and Google AI answers.', rows: [
      { icon: Radar, label: 'AI visibility', value: `${coverage.geo?.projects ?? 0} projects`, to: 'geo-optimization', note: 'Tracked in AI answers' },
      { icon: ShieldCheck, label: 'AI readiness', value: 'Open', to: 'ai-readiness', note: 'Can AI tools read the site' },
      { icon: MessageSquare, label: 'ChatGPT business', value: 'Open', to: 'chatgpt-business/claim', note: 'Claim and profile in ChatGPT' },
      { icon: MousePointerClick, label: 'Search experience (SXO)', value: 'Open', to: 'sxo', note: 'How visitors use your pages' }] },
    { title: 'Traffic & market', icon: BarChart3, tone: 'text-sky-600 bg-sky-50', what: 'See visitors, search performance and competitor movement.', rows: [
      { icon: Activity, label: 'Website traffic', value: 'Open', to: 'traffic', note: 'Visitors and where they come from' },
      { icon: Search, label: 'Search & visitor insights', value: 'Open', to: 'search-insights', note: 'Google Search Console and Analytics together' },
      { icon: Globe, label: 'Search performance', value: 'Open', to: 'domain-overview', note: 'Your domain overview and top pages' },
      { icon: Swords, label: 'Competitor watch', value: 'Open', to: 'competitor-watch', note: 'Changes on competitor sites' }] },
    { title: 'Reports & settings', icon: BarChart3, tone: 'text-slate-600 bg-slate-100', what: 'Show the client the results; connect the data and the website.', rows: [
      { icon: FileText, label: 'Client reports', value: `${coverage.report?.projects ?? 0} scheduled`, to: 'reports', note: 'Monthly results emails' },
      { icon: Layers, label: 'Data sources', value: 'Open', to: 'data-sources', note: 'Where every value comes from' },
      { icon: Settings, label: 'Project settings', value: 'Open', to: 'project-settings', note: 'Website connection, blogs and automation' },
      { icon: Briefcase, label: 'All projects', value: `${t.projects}`, to: 'projects', note: 'Every client in one list' }] }
  ];
  return (
    <section>
      <SectionHeader icon={Layers} title="Everything in the software" subtitle="Each area, what it is for, and its numbers. Click a row to open it. Ads, AI PR and Social are still being built." />
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {groups.map(g => (
          <div key={g.title} className="ai-glass-card rounded p-3">
            <div className="flex items-center gap-2 px-1"><span className={`flex h-7 w-7 items-center justify-center rounded ${g.tone}`}><g.icon size={14} /></span><h3 className="text-14 font-semibold text-slate-900">{g.title}</h3></div>
            <p className="px-1 mt-1 mb-1.5 text-12 text-slate-500">{g.what}</p>
            <div>{g.rows.map(r => <ModuleRow key={r.label} {...r} />)}</div>
          </div>))}
      </div>
    </section>
  );
}


/** One split of the portfolio (by status, by health, by plan): a stacked bar and the count and share of each part. */
function Split({ title, subtitle, items, total }) {
  const shown = items.filter(i => i.n > 0);
  return (
    <Card className="h-full" title={title} subtitle={subtitle}>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
        {shown.map(i => <div key={i.label} title={`${i.label}: ${i.n}`} style={{ width: `${total ? (i.n / total) * 100 : 0}%`, background: i.color }} />)}
      </div>
      <ul className="mt-3 space-y-1.5">
        {items.map(i => (
          <li key={i.label} className="flex items-center gap-2 text-13">
            <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: i.color }} />
            <span className="flex-1 truncate text-slate-700">{i.label}</span>
            <b className="tabular-nums text-slate-900">{i.n}</b>
            <span className="w-10 text-right text-12 tabular-nums text-slate-400">{total ? Math.round((i.n / total) * 100) : 0}%</span>
          </li>))}
      </ul>
    </Card>
  );
}

/** How far each project is set up: the four things every project needs before the AI can work on it. */
function SetupCoverage({ projects }) {
  const n = projects.length;
  const rows = [
    ['Website added', projects.filter(p => p.website).length],
    ['Google profile linked', projects.filter(p => p.gbp_linked).length],
    ['Audited at least once', projects.filter(p => p.health != null).length],
    ['Services scheduled', projects.filter(p => p.services_configured).length]
  ];
  return (
    <Card className="h-full" title="Setup progress" subtitle="Projects that have each step done">
      <ul className="space-y-3">
        {rows.map(([label, c]) => (
          <li key={label}>
            <div className="flex items-center justify-between text-13"><span className="text-slate-700">{label}</span><span className="text-12 text-slate-500"><b className="tabular-nums text-slate-900">{c}</b> of {n}</span></div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${c === n && n ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${n ? (c / n) * 100 : 0}%` }} /></div>
          </li>))}
      </ul>
    </Card>
  );
}

const PLAN_COLORS = ['#6658dd', '#4a81d4', '#1abc9c', '#f7b84b', '#94a3b8'];

/* ── Growth analytics (real data, weekly, one chart at a time) ───────────── */

const weekLabel = (iso, size = 'week') => {
  const d = new Date(`${iso}T00:00:00`);
  if (size === 'year') return String(d.getFullYear());
  if (size === 'month') return d.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
const RANGES = [['day', 'Day', '30 days', 'day'], ['week', 'Week', '12 weeks', 'week'], ['month', 'Month', '12 months', 'month'], ['year', 'Year', '5 years', 'year'], ['custom', 'Custom', '', 'period']];
const todayIso = () => new Date().toISOString().slice(0, 10);

// Each tab: what it plots, which way is good, and the weekly series (keys come from GET /businesses/analytics).
const METRICS = [
  { id: 'health', label: 'SEO health', icon: Activity, hint: 'Average audit score across projects', better: 'up', domain: [0, 100], series: [{ key: 'health', name: 'Health', color: '#1abc9c' }], headline: 'health', empty: 'Fills in as audits run each week.' },
  { id: 'rank', label: 'Rankings', icon: Navigation, hint: 'Average local position (lower is better)', better: 'down', reversed: true, domain: [1, 'auto'], series: [{ key: 'avg_rank', name: 'Avg position', color: '#6658dd' }], headline: 'avg_rank', empty: 'Appears once rank scans have completed.' },
  { id: 'customers', label: 'Customers', icon: Phone, hint: 'Google calls, directions and website clicks', better: 'up', series: [{ key: 'calls', name: 'Calls', color: '#6658dd' }, { key: 'directions', name: 'Directions', color: '#4a81d4' }, { key: 'website_clicks', name: 'Website clicks', color: '#1abc9c' }], headline: 'calls', empty: 'Appears once Google profiles are linked and synced.' },
  { id: 'leads', label: 'Leads', icon: Target, hint: 'New leads per week', better: 'up', series: [{ key: 'leads', name: 'Leads', color: '#f7b84b' }], headline: 'leads', empty: 'No leads recorded yet.' },
  { id: 'ai', label: 'AI work', icon: Bot, hint: 'Changes the agents proposed and applied', better: 'up', series: [{ key: 'proposed', name: 'Proposed', color: '#6658dd' }, { key: 'applied', name: 'Applied', color: '#1abc9c' }], headline: 'applied', empty: 'No agent activity yet.' },
  { id: 'projects', label: 'Portfolio', icon: Briefcase, hint: 'Projects under management', better: 'up', series: [{ key: 'projects', name: 'Projects', color: '#4a81d4' }], headline: 'projects', empty: 'No projects yet.' }
];

function GrowthTooltip({ active, payload, label, size = 'week' }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded bg-white/95 backdrop-blur ring-1 ring-slate-200 shadow-xl px-3 py-2 text-12">
      <div className="text-slate-500 font-medium mb-1">{size === 'week' ? 'Week of ' : ''}{label}</div>
      {payload.filter(p => p.value != null).map(p => (
        <div key={p.dataKey} className="flex items-center gap-2 py-0.5"><span className="w-2 h-2 rounded-full" style={{ background: p.color }} /><span className="text-slate-600">{p.name}</span><span className="ml-auto pl-4 font-bold text-slate-900 tabular-nums">{p.value}</span></div>
      ))}
    </div>
  );
}

function GrowthAnalytics() {
  const [range, setRange] = useState('week');
  const [from, setFrom] = useState(() => new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(todayIso);
  const customOk = range !== 'custom' || (from && to && from <= to);
  const a = useApi(range === 'week' ? '/businesses/analytics?weeks=12' : range === 'custom' ? (customOk ? `/businesses/analytics?granularity=custom&from=${from}&to=${to}` : null) : `/businesses/analytics?granularity=${range}`);
  const [tab, setTab] = useState('health');
  if (a.error) return null;
  if (!a.data) return <GrowthSkeleton />;
  const m = METRICS.find(x => x.id === tab);
  const size = a.data.granularity || 'week';
  const unit = size === 'day' ? 'day' : size;
  const rows = a.data.series.map(p => ({ ...p, label: weekLabel(p.week, size) }));
  const values = rows.map(p => p[m.headline]).filter(v => v != null);
  const latest = values.length ? values[values.length - 1] : null;
  const change = a.data.change[m.headline] ?? (values.length >= 2 ? Math.round((values[values.length - 1] - values[values.length - 2]) * 10) / 10 : null);
  const good = change == null || change === 0 ? null : (change > 0) === (m.better === 'up');
  const hasData = m.series.some(s => rows.some(p => p[s.key] != null && p[s.key] !== 0)) || (m.id === 'projects' && rows.some(p => p.projects));
  const total = m.id === 'leads' || m.id === 'ai' ? rows.reduce((n, p) => n + (p[m.headline] || 0), 0) : null;
  const axis = { tick: { fontSize: 11, fill: '#64748b' }, tickLine: false };

  return (
    <div className="ai-glass-card rounded p-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-0.5 p-0.5 rounded bg-slate-100 overflow-x-auto max-w-full">
          {METRICS.map(x => (
            <button key={x.id} type="button" onClick={() => setTab(x.id)} className={`h-8 px-3 rounded-lg text-12 font-semibold whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-colors ${tab === x.id ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'}`}>
              <x.icon size={13} />{x.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-0.5 p-0.5 rounded bg-slate-100" role="tablist" aria-label="Time range">
            {RANGES.map(([id, name]) => (
              <button key={id} type="button" role="tab" aria-selected={range === id} onClick={() => setRange(id)} className={`h-7 px-2.5 rounded-lg text-12 font-semibold cursor-pointer transition-colors ${range === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{name}</button>
            ))}
          </div>
          {range === 'custom' && (
            <div className="flex items-center gap-1.5 text-12 text-slate-600">
              <input type="date" value={from} max={to || todayIso()} onChange={e => setFrom(e.target.value)} aria-label="From" className="h-7 rounded border border-slate-200 px-1.5 text-12" />
              <span>to</span>
              <input type="date" value={to} min={from} max={todayIso()} onChange={e => setTo(e.target.value)} aria-label="To" className="h-7 rounded border border-slate-200 px-1.5 text-12" />
            </div>)}
          <span className="text-11 text-slate-500">{range === 'custom' ? `${weekLabel(a.data.from, 'day')} to ${weekLabel(a.data.to, 'day')}` : `Last ${RANGES.find(r => r[0] === range)[2]}`} · all projects</span>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-end gap-x-6 gap-y-1">
        <div>
          <div className="text-12 text-slate-500">{m.hint}</div>
          <div className="flex items-baseline gap-2">
            <span className="text-32 leading-none font-bold text-slate-900 tabular-nums">{latest ?? '—'}</span>
            {total != null && <span className="text-12 text-slate-500">{total} in this period</span>}
            {change != null && change !== 0 && <span className={`inline-flex items-center gap-0.5 text-12 font-semibold ${good ? 'text-emerald-700' : 'text-red-600'}`}>{change > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(change)} vs previous {unit}</span>}
          </div>
        </div>
        {m.series.length > 1 && <div className="ml-auto flex gap-3 text-12 text-slate-600">{m.series.map(s => <span key={s.key} className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: s.color }} />{s.name}</span>)}</div>}
      </div>

      <div className="h-[250px] mt-3">
        {!hasData ? <div className="h-full rounded border border-dashed border-slate-200 flex items-center justify-center text-13 text-slate-500 text-center px-6">{m.empty}</div> : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={rows} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
              <defs>{m.series.map(s => <linearGradient key={s.key} id={`gz-g-${m.id}-${s.key}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={s.color} stopOpacity={0.28} /><stop offset="100%" stopColor={s.color} stopOpacity={0.02} /></linearGradient>)}</defs>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="label" {...axis} axisLine={false} minTickGap={22} />
              <YAxis {...axis} axisLine={false} width={38} allowDecimals={false} domain={m.domain} reversed={m.reversed} />
              <Tooltip content={<GrowthTooltip size={size} />} cursor={{ stroke: '#94a3b8', strokeDasharray: '4 4' }} />
              {m.series.map(s => (
                <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} strokeWidth={2.75} strokeLinecap="round" fill={`url(#gz-g-${m.id}-${s.key})`}
                  connectNulls dot={{ r: 3.5, strokeWidth: 2, fill: '#fff', stroke: s.color }} activeDot={{ r: 6, strokeWidth: 2, fill: '#fff', stroke: s.color }} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
      {a.data.notes.sample_audits > 0 && tab === 'health' && <div className="mt-2 text-11 text-amber-700">{a.data.notes.sample_audits} of these audits ran without live data sources (sample data).</div>}
    </div>
  );
}

/* ── Page ────────────────────────────────────────────────────────────────── */

function Dashboard() {
  const pf = useApi('/businesses/portfolio');
  const me = useApi('/me');
  const [, choose] = useSeoBusiness();
  const navigate = useNavigate();
  const path = useModulePath();
  const [panel, setPanel] = useState(null); // side panel: performance | health | agents | activity
  const [reports, setReports] = useState(false);
  const projects = pf.data?.projects || [];
  const t = pf.data?.totals;
  usePoll(() => pf.reload(true), projects.some(p => p.audit_running), 5000);

  // Open a project: make it the selected business everywhere, then go to the right screen.
  const openProject = (id, screen = 'gmb-profile') => { choose(id).then(ok => ok && navigate(path(screen))); };

  if (pf.error) return <Card><ErrorNote>{pf.error.message}</ErrorNote></Card>;
  if (!t) return <DashboardSkeleton />;
  const { insights, areas, coverage, upcoming, ai } = pf.data;
  const outdated = !insights || !areas || !coverage || !upcoming || !ai;
  const rated = projects.filter(p => p.rating != null);
  const reviews = projects.reduce((n, p) => n + (p.review_count || 0), 0);
  const unreplied = projects.reduce((n, p) => n + (p.unreplied_reviews || 0), 0);
  const sum3 = (x) => (x ? (x.calls || 0) + (x.directions || 0) + (x.website_clicks || 0) : 0);
  const actions30 = sum3(insights?.last_30), actionsPrev = sum3(insights?.previous_30);
  const plans = Object.entries(projects.reduce((m, p) => ({ ...m, [p.plan || 'No plan']: (m[p.plan || 'No plan'] || 0) + 1 }), {})).sort(([x], [y]) => (PLAN_ORDER[x] ?? 9) - (PLAN_ORDER[y] ?? 9));

  return (
    <div className="space-y-6">
      {outdated && (
        <div className="rounded bg-amber-50 ring-1 ring-inset ring-amber-200 px-4 py-3 text-13 text-amber-900 flex items-start gap-2">
          <AlertTriangle size={16} className="shrink-0 mt-0.5" />
          <span>Some sections are hidden because the backend is running an older version. Restart it (<code className=" text-12">python -m uvicorn app.main:app --port 8000</code> in <code className=" text-12">backend</code>) and reload.</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.entries(PANELS).map(([id, x]) => <button key={id} type="button" onClick={() => setPanel(id)} title={x.hint} className="h-9 px-3 rounded ring-1 ring-inset ring-slate-200 bg-white hover:bg-slate-50 text-12 font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"><x.icon size={13} className="text-indigo-500" />{x.label.split(' & ')[0]}</button>)}
          <button type="button" onClick={() => setReports(true)} className="h-9 px-3 rounded ring-1 ring-inset ring-slate-200 bg-white hover:bg-slate-50 text-12 font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"><FileText size={13} className="text-indigo-500" />Reports</button>
        </div>
      </div>

      {(
        <>
          <StatusBand t={t} onReports={() => setReports(true)} />

          <HowItWorks pf={pf.data} />

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <KpiLink icon={Briefcase} tone="indigo" label="Total projects" value={t.projects} hint={`${t.by_status.active} active · ${t.by_status.needs_approval} to approve · ${t.by_status.paused} paused`} to="projects" />
            <KpiLink icon={Activity} tone={t.avg_health == null ? 'slate' : scoreLevel(t.avg_health) === 'good' ? 'emerald' : 'amber'} label="Average SEO health" value={t.avg_health == null ? '—' : `${t.avg_health}/100`} hint={t.avg_health == null ? 'No audits yet' : `${scoreWord(t.avg_health)} · ${projects.filter(p => p.health != null).length} audited`} to="website-audit" />
            <KpiLink icon={AlertTriangle} tone={t.needs_attention ? 'red' : 'emerald'} label="Need attention" value={t.needs_attention} hint={t.needs_attention ? 'Critical or serious problems' : 'Everything is on track'} to="fix-plan" />
            <KpiLink icon={ShieldCheck} tone={t.critical_issues ? 'red' : 'emerald'} label="Critical issues" value={t.critical_issues} hint="Across all projects" to="fix-plan" />
            <KpiLink icon={Store} tone="emerald" label="Google profiles" value={`${t.gbp_linked}/${t.projects}`} hint="Projects linked" to="gmb-profile" />
            <KpiLink icon={Star} tone="amber" label="Average rating" value={rated.length ? (rated.reduce((s, p) => s + p.rating, 0) / rated.length).toFixed(1) : '—'} hint={`${reviews.toLocaleString()} reviews · ${unreplied} unreplied`} to="reviews" />
            <KpiLink icon={Target} tone="violet" label="Leads · 30 days" value={t.leads_30} hint="All projects" to="leads" />
            <KpiLink icon={Phone} tone="sky" label="Customer actions · 30 days" value={actions30.toLocaleString()} hint={actionsPrev ? `${actions30 >= actionsPrev ? '+' : ''}${Math.round(((actions30 - actionsPrev) / actionsPrev) * 100)}% vs previous 30 days` : 'Calls, directions, website clicks'} to="gmb-profile" />
          </div>

          <GrowthAnalytics />

          <Modules pf={pf.data} />

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-stretch">
            <Split title="By status" subtitle="Where every project stands" total={t.projects} items={Object.entries(STATUS_META).map(([k, m]) => ({ label: m.label, color: m.color, n: t.by_status[k] || 0 }))} />
            <Split title="By SEO health" subtitle="Latest audit score" total={t.projects} items={[
              { label: 'Healthy · 80 and up', color: '#1abc9c', n: projects.filter(p => p.health != null && p.health >= 80).length },
              { label: 'Fair · 60 to 79', color: '#f7b84b', n: projects.filter(p => p.health != null && p.health >= 60 && p.health < 80).length },
              { label: 'Poor · under 60', color: '#f1556c', n: projects.filter(p => p.health != null && p.health < 60).length },
              { label: 'Not audited', color: '#cbd5e1', n: projects.filter(p => p.health == null).length }]} />
            <Split title="By plan" subtitle="What each project is on" total={t.projects} items={plans.map(([label, n], i) => ({ label, n, color: PLAN_COLORS[i % PLAN_COLORS.length] }))} />
            <SetupCoverage projects={projects} />
          </div>

          {(ai || upcoming || areas) && (
            <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
              {areas && <AreaHealth areas={areas} total={t.projects} />}
              {ai && <Agents ai={ai} />}
              {upcoming && <AgentSchedule upcoming={upcoming} />}
            </div>)}
        </>
      )}

      <Drawer open={Boolean(panel)} onClose={() => setPanel(null)} title={PANELS[panel]?.label} subtitle={PANELS[panel]?.hint}>
        <Tabs value={panel} onChange={setPanel} tabs={Object.entries(PANELS).map(([id, p]) => ({ id, label: p.label }))} />
        <div className="mt-4 space-y-4">
          {panel === 'performance' && <>{insights && <CustomerActions insights={insights} />}<Portfolio projects={projects} totals={t} /></>}
          {panel === 'health' && <>{areas && <AreaHealth areas={areas} total={t.projects} />}{coverage && <Coverage coverage={coverage} total={t.projects} />}</>}
          {panel === 'agents' && <>{ai && <Agents ai={ai} />}{upcoming && <AgentSchedule upcoming={upcoming} />}</>}
          {panel === 'activity' && <ActivityLog projects={projects} />}
        </div>
      </Drawer>
      <ReportsModal open={reports} onClose={() => setReports(false)} />
    </div>
  );
}

/** What shows while the briefing loads: the page's real headings, tabs, tile names and column titles, with only the data as skeleton. */
function DashboardSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-busy="true" aria-label="Loading the dashboard">
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {Object.values(PANELS).map(x => <span key={x.label} className="h-9 px-3 rounded ring-1 ring-inset ring-slate-200 bg-white text-12 font-semibold text-slate-700 inline-flex items-center gap-1.5"><x.icon size={13} className="text-indigo-500" />{x.label.split(' & ')[0]}</span>)}
          <span className="h-9 px-3 rounded ring-1 ring-inset ring-slate-200 bg-white text-12 font-semibold text-slate-700 inline-flex items-center gap-1.5"><FileText size={13} className="text-indigo-500" />Reports</span>
        </div>
      </div>

      <SkStats labels={['Projects', 'Average health', 'Need attention', 'Leads · 30 days']} cols="grid-cols-2 xl:grid-cols-4" />

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-stretch">
        <div className="xl:col-span-2 min-w-0"><GrowthSkeleton /></div>
        <SkCard className="h-full" title="Needs your attention" subtitle="Fix these first"><SkList rows={5} boxed trail={false} /></SkCard>
      </div>

      <section>
        <SectionHeader icon={ScanSearch} title="Site audit" subtitle="Every project's site health, broken down, with the change since the previous audit" />
        <div className="ai-glass-card rounded overflow-hidden"><SkTable cols={['w-1/3', 'w-20', 'w-16', 'w-16', 'w-16', 'w-16']} headers={['Project', 'Last update', 'Pages crawled', 'Site health', 'AI search health', 'Errors']} rows={5} bare /></div>
      </section>

      <section>
        <SectionHeader icon={Star} title="Featured projects" subtitle="Healthiest clients right now" />
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {[0, 1, 2].map(i => (
            <div key={i} className="ai-glass-card rounded p-5 space-y-3">
              <div className="flex items-center gap-3"><Sk w="w-11" h="h-11" className="!rounded-full shrink-0" delay={i * 80} /><div className="flex-1 space-y-2"><Sk w="w-2/3" h="h-3.5" delay={i * 80} /><Sk w="w-1/2" h="h-2.5" delay={i * 80} /></div><Sk w="w-12" h="h-12" className="!rounded-full" delay={i * 80} /></div>
              <div className="grid grid-cols-3 gap-2">{[0, 1, 2].map(j => <Sk key={j} h="h-10" delay={i * 80 + j * 40} />)}</div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <SectionHeader icon={Layers} title="Services" subtitle="One number per part of the software. Click to open." />
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">{[0, 1, 2, 3].map(i => <div key={i} className="ai-glass-card rounded px-3 py-2.5 flex items-center gap-2.5"><Sk w="w-8" h="h-8" className="!rounded shrink-0" delay={i * 70} /><div className="flex-1 space-y-1.5"><Sk w="w-2/3" h="h-3" delay={i * 70} /><Sk w="w-1/3" h="h-2.5" delay={i * 70} /></div></div>)}</div>
      </section>
    </div>
  );
}

/** The growth chart card while its numbers load: real metric tabs and caption, skeleton chart. */
function GrowthSkeleton() {
  return (
    <div className="ai-glass-card rounded p-5 min-w-0 h-full" role="status" aria-busy="true" aria-label="Loading growth analytics">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-0.5 p-0.5 rounded bg-slate-100 overflow-x-auto max-w-full">
          {METRICS.map((x, i) => <span key={x.id} className={`h-8 px-3 rounded-lg text-12 font-semibold whitespace-nowrap inline-flex items-center gap-1.5 ${i === 0 ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-500'}`}><x.icon size={13} />{x.label}</span>)}
        </div>
        <span className="text-11 text-slate-500">Last 12 weeks · all projects</span>
      </div>
      <div className="mt-4 space-y-2"><Sk w="w-48" h="h-3" /><Sk w="w-24" h="h-8" /></div>
      <div className="mt-4"><SkChart h="h-56" bars={36} /></div>
    </div>
  );
}

export default function SeoOverviewPage() {
  return (
    <SeoShell title="Command Center" subtitle="Your AI-run SEO portfolio at a glance" hideSwitcher portfolio>
      {() => <Dashboard />}
    </SeoShell>
  );
}
