import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ListChecks, BarChart3, Wrench, FileText, Bot, Play, Zap, Power, CheckCircle2, AlertTriangle, MinusCircle, Clock, Loader2, ArrowUp, ArrowDown, Minus, FlaskConical, CircleDashed } from 'lucide-react';
import { SeoShell, Button, Badge, ErrorNote, useToast, SkList } from './SeoUi';
import { api, useApi } from './seoApi';
import Select from '../components/Select';
import SiteChangesPanel from './SiteChangesPanel';
import SocialPanel from './SocialPanel';
import { AutopilotStyles, AgentHero, AgentStage, LiveControl, IssueBoard, AgentLane, AgentConsole, ChangeFeed, Workbench, TabBanner, WeekPlan, BlogPace, BlogPaceBar, FlowTimeline, DailyPlan, Panel as Card, TabPills, ModeSwitch, CountUp } from './AutopilotLive';
import { RoutinePanel, SubTabs, ApprovalsPanel, RunHistory, ManualFix } from './AutopilotPro';
import SiteGapsPanel from './SiteGapsPanel';
import SiteLayoutPanel from './SiteLayoutPanel';

const MODE = { auto: 'Automatic', ask: 'Ask me first', never: 'Never' };
const STATUS = {
  done: ['Done', 'green', CheckCircle2], skipped: ['Nothing to do', 'gray', MinusCircle], failed: ['Failed', 'red', AlertTriangle],
  off: ['Switched off', 'gray', MinusCircle], coming: ['Not available yet', 'amber', Clock],
};
const linkify = (t) => String(t || '').split(/(https?:\/\/\S+?)(?=[:,;]?\s|$)/).map((x, i) => (/^https?:/.test(x) ? <a key={i} href={x} target="_blank" rel="noreferrer" className="font-semibold text-indigo-700 underline">open it on GitHub</a> : x));
const TONE = { green: 'text-emerald-600', red: 'text-red-600', amber: 'text-amber-600', gray: 'text-slate-400' };
/** A figure box that opens the page where that figure comes from. */
const Tile = ({ to, className, children }) => to
  ? <Link to={to} title="Open the details" className={`block ${className} transition hover:bg-white hover:ring-indigo-300 hover:shadow-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-500`}>{children}</Link>
  : <div className={className}>{children}</div>;
const KPI_TO = { tracked_keywords: '/organic-rankings', top10: '/organic-rankings', avg_position: '/organic-rankings', backlinks: '/backlink-audit', referring_domains: '/backlink-audit', indexed_pages: '/page-indexing', organic_clicks_28d: '/search-insights' };
const Stat = ({ k, v, sub, tone = 'text-slate-900', to }) => <Tile to={to} className="rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/70"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{k}</div><div className={`mt-0.5 text-22 font-bold tabular-nums ${tone}`}>{v}</div>{sub && <div className="text-12 text-slate-500">{sub}</div>}</Tile>;
const Pos = ({ v }) => v == null ? <span className="text-slate-400">Not shown yet</span> : <span className={`inline-flex min-w-[2.5rem] justify-center rounded-md px-2 py-0.5 text-12.5 font-bold tabular-nums ${v <= 10 ? 'bg-emerald-50 text-emerald-700' : v <= 30 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700'}`}>{v}</span>;
const TH = 'text-left text-11.5 font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200';
const when = (iso) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const KPI = [['tracked_keywords', 'Keywords tracked', false], ['top10', 'Keywords in the top 10', false], ['avg_position', 'Average position', true], ['backlinks', 'Backlinks', false], ['referring_domains', 'Referring domains', false], ['indexed_pages', 'Pages indexed', false], ['organic_clicks_28d', 'Search clicks (28 days)', false]];


const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); if (Number.isNaN(m)) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; if (m < 1440) return `${Math.round(m / 60)} h ago`; return `${Math.round(m / 1440)} days ago`; };
const SICON = { waiting: [CircleDashed, 'text-slate-300'], running: [Loader2, 'text-indigo-600 animate-spin'], done: [CheckCircle2, 'text-emerald-600'], skipped: [MinusCircle, 'text-slate-400'], failed: [AlertTriangle, 'text-red-600'], stopped: [MinusCircle, 'text-amber-500'], off: [MinusCircle, 'text-slate-300'] };

function AgentStatus({ d, ov, live }) {
  const lv = live; const steps = lv?.steps || [];
  const active = steps.filter(x => x.status !== 'off'); const finished = active.filter(x => ['done', 'skipped', 'failed'].includes(x.status)).length;
  const cur = steps.find(x => x.status === 'running');
  const last = d.last_run; const sum = (st) => last ? last.steps.filter(x => x.status === st).length : 0;
  if (lv?.running) return (
    <div className="rounded-xl bg-indigo-50 ring-1 ring-indigo-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3"><span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full bg-indigo-600" /></span>
        <b className="text-14 text-indigo-900">The agent is working now</b><span className="text-13 text-indigo-800">{cur ? <>Step {finished + 1} of {active.length}: <b>{cur.label}</b></> : (() => { const nx = steps.find(x => x.status === 'waiting'); return nx ? <>Step {finished + 1} of {active.length}: getting ready for <b>{nx.label}</b></> : 'Finishing up'; })()}</span><span className="flex-1" /><span className="text-12.5 text-indigo-700">started {ago(lv.started)}</span></div>
      {cur?.log?.length > 0 && <div className="mt-1.5 text-13 text-indigo-900">{cur.log[cur.log.length - 1].text}…</div>}
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.round(100 * finished / Math.max(1, active.length))}%` }} /></div>
    </div>);
  const cut = lv?.stale ? (steps.find(x => x.status === 'running') || steps.filter(x => x.status === 'failed').pop() || steps.find(x => x.status === 'waiting')) : null;
  if (cut) return (
    <div className="rounded-xl bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-13 text-amber-900">
      <b>The last run was interrupted</b> at “{cut.label}” {ago(lv.updated)}: the server it ran on was restarted or stopped (a deploy or a restart does this). The steps before it finished and are kept; the rest did not run. Press <b>Run it now</b> to run again; work that is already up to date is skipped.
    </div>);
  const didNow = (last?.steps || []).filter(x => x.status === 'done');
  const failed = (last?.steps || []).filter(x => x.status === 'failed');
  return (
    <div className="rounded-xl bg-white ring-1 ring-slate-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className={`h-3 w-3 rounded-full ${d.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`} />
        <b className="text-14 text-slate-900">{d.enabled ? 'No task in progress' : 'The agent is off: nothing runs on its own'}</b>
        <span className="flex-1" />
        {d.enabled && ov.next_run_at && <span className="text-13 text-slate-600">Next run: <b>{when(ov.next_run_at)}</b></span>}
      </div>
    </div>);
}

function Limited({ items, n = 8, children }) {
  const [all, setAll] = useState(false);
  const list = all ? items : items.slice(0, n);
  return (<>
    {children(list)}
    {items.length > n && <button type="button" onClick={() => setAll(!all)} className="mt-2 text-13 font-medium text-indigo-700 hover:underline">{all ? 'Show fewer' : `Show all ${items.length}`}</button>}
  </>);
}

const PH = { foundation: ['1', 'Check the site and fix it'], research: ['2', 'Find keywords'], optimise: ['3', 'Improve the pages'], authority: ['4', 'Get backlinks'], content: ['5', 'Publish content'], review: ['6', 'Track results'] };
const SHORT = { page_copy: 'Improve the page text', ai_pages: 'Answers for AI search', post_check: 'Check the live pages', ai_visibility: 'AI search and answers', audit: 'Audit the website', site_gaps: 'Find what is missing', site_layout: 'Learn the look and layout', fix_critical: 'Plan the urgent fixes', code_fixes: 'Fix the website code', services: 'Find what you sell', competitors: 'Study competitors', keywords: 'Pick keywords', mapping: 'Match keywords to pages', page_push: 'Push page-2 keywords up', page_plans: 'Plan titles and text', website_changes: 'Put changes on the site', indexing: 'Tell Google about new pages', backlinks: 'Check backlinks', link_building: 'Prepare outreach emails', content_research: 'Choose blog topics', blog_publish: 'Write and publish a blog', social: 'Post on social media', rank_tracking: 'Record Google positions', weekly_plan: 'Save the plan and report' };

function FlowBoard({ ov, live, last }) {
  const cur = {};
  (live?.steps?.length ? live.steps : (last?.steps || [])).forEach(x => { cur[x.action] = x; });
  const state = (st) => { const x = cur[st.key]; const k = x?.status || (st.last_status === 'done' ? 'done' : st.last_status === 'skipped' ? 'skipped' : st.last_status === 'failed' ? 'failed' : 'waiting'); return { k, x }; };
  const running = !!live?.running;
  return (
    <Card title={running ? 'What the agent is doing now' : 'The automatic routine'} subtitle={running ? 'The step with the blue pulse is running right now.' : 'Runs by itself every day. Green = done, grey = nothing needed, red = failed. Hover a step for what it did.'}>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {ov.phases.map(ph => { const [n, name] = PH[ph.id] || ['', ph.title]; const sts = ph.steps.map(state); const done = sts.filter(x => ['done', 'skipped'].includes(x.k)).length; const act = sts.some(x => x.k === 'running');
          return (
            <div key={ph.id} className={`rounded-lg p-2.5 ring-1 ${act ? 'bg-indigo-50/60 ring-indigo-300' : 'bg-white ring-slate-200'}`}>
              <div className="mb-1.5 flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-1.5"><span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-11 font-bold text-white">{n}</span><b className="truncate text-13 text-slate-900">{name}</b></div><span className="shrink-0 text-11.5 tabular-nums text-slate-500">{done}/{ph.steps.length}</span></div>
              <div className="mb-1.5 h-1 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${act ? 'bg-indigo-500' : 'bg-emerald-500'}`} style={{ width: `${Math.round(100 * done / Math.max(1, ph.steps.length))}%` }} /></div>
              <ul className="space-y-0.5">{ph.steps.map((st, i) => { const { k, x } = sts[i]; const [Icon, cls] = SICON[k] || SICON.waiting; const line = x?.log?.length ? x.log[x.log.length - 1].text : x?.note;
                return (
                  <li key={st.key} title={String(line || st.will || '')} className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 text-12.5 ${k === 'running' ? 'bg-indigo-100 font-semibold text-indigo-900' : k === 'failed' ? 'bg-red-50 text-red-800' : k === 'waiting' ? 'text-slate-500' : 'text-slate-800'}`}>
                    <Icon size={13} className={`shrink-0 ${cls}`} /><span className="min-w-0 flex-1 truncate">{SHORT[st.key] || st.label}</span>
                    {k === 'running' && <span className="shrink-0 rounded bg-indigo-600 px-1.5 py-0.5 text-10.5 font-bold uppercase tracking-wide text-white">Now</span>}
                  </li>); })}</ul>
            </div>); })}
      </div>
    </Card>
  );
}

function LiveSteps({ live, last }) {
  const steps = live?.steps?.length ? live.steps : (last?.steps || []).filter(x => x.status !== 'coming').map(x => ({ action: x.action, label: x.label, status: x.status, note: x.note }));
  if (!steps.length) return null;
  return (
    <Card title={live?.running ? 'Working now' : 'What the agent did in its last run'} subtitle={live?.running ? 'This updates by itself every 2 seconds.' : (live?.finished ? `Finished ${ago(live.finished)}${live.only ? ' (a single-step test)' : ''}` : '')}>
      <ol className="space-y-1">
        {steps.map((x, i) => { const [Icon, cls] = SICON[x.status] || SICON.waiting; return (
          <li key={x.action} className={`grid grid-cols-[16px_20px_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 rounded-lg px-2.5 py-2 text-13 md:grid-cols-[16px_20px_240px_minmax(0,1fr)] ${x.status === 'running' ? 'bg-indigo-50' : i % 2 ? 'bg-slate-50/60' : ''}`}>
            <Icon size={16} className={`mt-0.5 shrink-0 ${cls}`} />
            <span className="text-slate-400 tabular-nums">{i + 1}</span>
            <span className={`font-medium ${x.status === 'waiting' || x.status === 'off' ? 'text-slate-400' : 'text-slate-900'}`}>{x.label}</span>
            <span className="col-start-3 min-w-0 text-slate-600 md:col-start-4">{x.status === 'running' ? (x.log?.length ? <b className="font-medium text-indigo-700">{x.log[x.log.length - 1].text}…</b> : 'Working on it…') : x.status === 'off' ? 'Switched off' : x.status === 'waiting' ? 'Waiting' : linkify(x.note)}
              {x.log?.length > 0 && (x.status === 'running' || x.status === 'failed' || x.status === 'done') && (
                <ul className="mt-1 space-y-0.5 border-l-2 border-indigo-100 pl-3 text-12.5 text-slate-500">
                  {x.log.map((l, j) => <li key={j}><span className="text-slate-400">{new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span> {l.text}</li>)}
                </ul>)}
            </span>
          </li>); })}
      </ol>
    </Card>
  );
}

function Activity({ ov }) {
  const [more, setMore] = useState(false);
  const [open, setOpen] = useState({});
  const ev = [...(ov.activity || [])].filter(e => e.at).sort((x, y) => new Date(y.at) - new Date(x.at));
  if (!ev.length) return <Card title="Activity"><p className="text-13 text-slate-500">Nothing has happened yet. Press “Run it now” to see the agent work.</p></Card>;
  const groups = [];
  ev.forEach(e => { const g = groups[groups.length - 1]; if (g && (new Date(g.last) - new Date(e.at)) < 10 * 60000) { g.items.push(e); g.last = e.at; } else groups.push({ at: e.at, last: e.at, items: [e] }); });
  const shown = more ? groups : groups.slice(0, 4);
  return (
    <Card title="Activity" subtitle="Each block is one run (or one action). Open a block to see what happened.">
      <ul className="space-y-2">{shown.map((g, gi) => {
        const act = g.items.filter(e => e.status !== 'skipped' && !/^Nothing/i.test(e.note || ''));
        const quiet = g.items.filter(e => !act.includes(e));
        const failed = g.items.filter(e => e.status === 'failed').length;
        const isOpen = open[g.at] ?? gi === 0;
        return (
          <li key={g.at} className="rounded-xl ring-1 ring-slate-200">
            <button type="button" onClick={() => setOpen({ ...open, [g.at]: !isOpen })} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2.5 text-left">
              <span className="w-28 shrink-0 text-13 font-semibold text-slate-900 tabular-nums">{when(g.at)}</span>
              <Badge tone="green">{act.length} did something</Badge>
              {quiet.length > 0 && <Badge tone="gray">{quiet.length} nothing to do</Badge>}
              {failed > 0 && <Badge tone="red">{failed} failed</Badge>}
              <span className="flex-1" /><span className="text-12 text-slate-500">{isOpen ? 'Hide' : 'Show'}</span>
            </button>
            {isOpen && <div className="border-t border-slate-100 px-3.5 py-2">
              <ul className="divide-y divide-slate-100">{act.map((e, i) => (
                <li key={i} className="grid gap-x-3 py-2 text-13 md:grid-cols-[14rem_minmax(0,1fr)]">
                  <span className="font-medium text-slate-900">{SHORT[e.action] || e.what}</span>
                  <span className="min-w-0 break-words text-slate-600">{linkify(String(e.note || '').length > 260 ? String(e.note).slice(0, 260) + '…' : e.note)}</span>
                </li>))}</ul>
              {quiet.length > 0 && <p className="border-t border-slate-100 pt-2 text-12.5 text-slate-500">Nothing to do: {quiet.map(e => e.what).join(', ')}.</p>}
            </div>}
          </li>); })}</ul>
      {groups.length > 4 && <button type="button" onClick={() => setMore(!more)} className="mt-3 text-13 font-medium text-indigo-700 hover:underline">{more ? 'Show fewer' : `Show ${groups.length - 4} older`}</button>}
    </Card>
  );
}

function Delta({ v, lower }) {
  if (v == null) return <span className="text-11.5 text-slate-400">no earlier figure yet</span>;
  if (v === 0) return <span className="inline-flex items-center gap-0.5 text-11.5 text-slate-500"><Minus size={12} />no change</span>;
  const good = lower ? v < 0 : v > 0;
  return <span className={`inline-flex items-center gap-0.5 text-11.5 font-semibold ${good ? 'text-emerald-600' : 'text-red-600'}`}>{v > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(v)} since last week</span>;
}

function Growth({ g, bid }) {
  const a = g.audit;
  return (
    <Card title="Growth" subtitle={g.compared_with ? `Compared with ${when(g.compared_with)}` : 'The first weekly figures are being kept: changes show from next week.'}>
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 2xl:grid-cols-8">
        {a && <div className="rounded-xl bg-white p-3.5 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md"><Link to="/website-audit" title="Open the full audit" className="block hover:text-indigo-700"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Site audit score</div><div className="text-28 font-bold text-indigo-700">{typeof a.score === 'number' ? <CountUp value={a.score} /> : 'not measured'}</div></Link>
          <div className="text-12 font-semibold"><Link to={`/growth?project=${bid}&sev=critical#issues`} title="Open only the critical problems" className={`${a.critical ? 'text-red-600' : 'text-slate-500'} hover:underline`}>{a.critical} critical</Link> <span className="text-slate-400">·</span> <Link to={`/growth?project=${bid}&sev=serious#issues`} title="Open only the serious problems" className={`${a.serious ? 'text-orange-600' : 'text-slate-500'} hover:underline`}>{a.serious} serious</Link></div></div>}
        {KPI.map(([k, lab, lower]) => (
          <Tile key={k} to={KPI_TO[k]} className="rounded-xl bg-white p-3.5 ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md">
            <div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{lab}</div>
            <div className="text-28 font-bold text-slate-900">{typeof g.now[k] === 'number' ? <CountUp value={g.now[k]} /> : (g.now[k] ?? <span className="text-14 font-medium text-slate-400">not measured</span>)}</div>
            <Delta v={g.moved?.[k]} lower={lower} />
          </Tile>))}
      </div>
      <p className="mt-3 text-12.5 text-slate-600">This week: <b>{g.week.website_changes_confirmed}</b> website changes confirmed live · <b>{g.week.social_posts_published}</b> social posts published.</p>
      {g.snapshots.length > 1 && <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-12.5"><thead className="text-slate-500"><tr><th className="py-1 pr-4 font-semibold">Week of</th>{KPI.map(([k, lab]) => <th key={k} className="py-1 pr-4 font-semibold">{lab}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{g.snapshots.map(s => <tr key={s.at}><td className="py-1 pr-4">{when(s.at)}</td>{KPI.map(([k]) => <td key={k} className="py-1 pr-4">{s.v[k] ?? '–'}</td>)}</tr>)}</tbody></table></div>}
    </Card>
  );
}

function Step({ n, s, busy, save, test, running }) {
  const [lab, tone, Icon] = STATUS[s.last_status] || ['Not run yet', 'gray', Clock];
  const ring = { green: 'bg-emerald-500', red: 'bg-red-500', amber: 'bg-amber-500', gray: 'bg-slate-300' }[tone];
  return (
    <li className="group/step relative my-2 grid grid-cols-[36px_minmax(0,1fr)] gap-x-3 gap-y-2 rounded-xl bg-slate-50/70 p-3.5 ring-1 ring-slate-200/70 transition hover:bg-white hover:shadow-md hover:ring-indigo-200 lg:grid-cols-[36px_minmax(0,1fr)_auto]">
      <span className="relative mt-0.5 flex h-9 w-9 items-center justify-center rounded-xl bg-white text-13 font-bold tabular-nums text-slate-700 ring-1 ring-slate-200"><span>{n}</span><span className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white ${ring}`} /></span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-14.5 font-bold text-slate-900">{s.label}{!s.live && <Badge tone="amber">Coming</Badge>}{s.last_note && <Badge tone={tone}>{lab}</Badge>}</div>
        <div className="mt-1 rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-13 text-slate-700"><span className="font-bold text-indigo-700">Today </span>{s.will}</div>
        {s.last_note && <div className="mt-1.5 flex items-start gap-1.5 text-12.5 text-slate-600"><Icon size={14} className={`mt-0.5 shrink-0 ${TONE[tone]}`} /><span className="min-w-0 break-words">{linkify(s.last_note)}</span></div>}
        {s.head_changes && <div className="mt-1.5 flex flex-wrap items-center gap-2 text-12.5 text-slate-700"><span className="font-semibold">Canonical, share tags and structured data:</span><ModeSwitch value={s.head_changes} modes={['ask', 'auto']} labels={{ auto: 'Auto', ask: 'Ask me' }} disabled={busy === s.key} onChange={m => save({ head_changes: m }, s.key)} /></div>}
        <details className="mt-1"><summary className="cursor-pointer text-12 text-slate-500 hover:text-slate-700">What this step does</summary><p className="mt-1 max-w-3xl text-12.5 text-slate-600">{s.why}</p></details>
      </div>
      <div className="col-start-2 flex flex-wrap items-center gap-2 lg:col-start-3 lg:self-start">
        <ModeSwitch value={s.mode} modes={s.modes} labels={{ auto: 'Auto', ask: 'Ask me', never: 'Never' }} disabled={busy === s.key} onChange={m => save({ policy: { [s.key]: m } }, s.key)} />
        <Button size="sm" icon={FlaskConical} disabled={running || s.mode === 'never'} title="Run only this step now and watch it" onClick={() => test(s.key)}>Test</Button>
      </div>
    </li>
  );
}

const PR_TONE = { critical: 'red', high: 'amber', medium: 'gray', low: 'gray', serious: 'amber', warning: 'gray' };
function PriorityList({ ov }) {
  const rows = ov.priorities || [];
  if (!rows.length) return null;
  return (
    <Card title="Priority list" subtitle="What is wrong, most serious first. Each run audits the site, lists these (the audit findings, backlinks, queue), then works in this order: the steps with critical or high problems go right after the audit. Items marked needs a person are not something the agent can change itself.">
      <ol className="space-y-2">{rows.map((r, i) => (
        <li key={i} className="flex gap-2 text-13">
          <span className="w-4 shrink-0 text-slate-400">{i + 1}.</span>
          <span><b className="text-slate-900">{r.title}</b> {r.count != null && <span className="text-slate-500">({r.count})</span>} <Badge tone={PR_TONE[r.severity] || 'gray'}>{r.severity}</Badge> {r.owner === 'you' && <Badge tone="gray">needs a person</Badge>}<span className="block text-slate-600">{r.why}</span></span>
        </li>))}</ol>
    </Card>
  );
}

const PB_STATE = { needs_connection: ['amber', 'Connect the website'], queued: ['amber', 'Queued'], waiting: ['gray', 'Waiting for the deploy'], retrying: ['amber', 'Fixing again'], stalled: ['red', 'Stalled'], needs_person: ['red', 'Needs a person'], solved: ['green', 'Solved'] };
/** Every audit problem from first sight until a later audit stops finding it. The audit, not the fix, decides when it is solved. */
function ProblemLedger({ ov }) {
  const p = ov.problems; const rows = p?.rows || [];
  if (!rows.length) return null;
  const c = p.counts || {};
  return (
    <Card title="Problem tracker" subtitle="Each audit problem, from the day it was first found until a later audit no longer finds it. A fix the audit does not confirm is run again (3 tries), then handed to a person with the reason.">
      {p.deploy?.state === 'failure' && (
        <div className="mb-3 rounded-lg bg-red-50 px-3 py-2.5 text-13 text-red-900 ring-1 ring-inset ring-red-200">
          <b>The site's deploy failed</b>, so applied changes are not on the live pages: <a href={p.deploy.url} target="_blank" rel="noreferrer" className="font-semibold underline">{p.deploy.name}</a> ({new Date(p.deploy.at).toLocaleDateString()}). Re-run: {p.deploy.rerun || 'not tried'}.
        </div>)}
      {p.deploy?.state === 'running' && <div className="mb-3 rounded-lg bg-slate-50 px-3 py-2 text-13 text-slate-700 ring-1 ring-inset ring-slate-200">The site's deploy is running now. Applied changes are confirmed when it finishes.</div>}
      {c.needs_connection > 0 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-amber-50 px-3 py-2.5 text-13 text-amber-900 ring-1 ring-inset ring-amber-200">
          <span><b>{c.needs_connection} problem{c.needs_connection === 1 ? '' : 's'}</b> can be fixed by the agent once it can reach the site's code. Connect the website (GitHub is the recommended way; GitLab, Netlify, FTP, SFTP and WordPress also work). The steps are shown one by one.</span>
          <Link to="/project-settings?connect=1" className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700">Connect the website</Link>
        </div>)}
      <div className="mb-3 flex flex-wrap gap-2 text-12">{Object.entries(PB_STATE).map(([k, [tone, label]]) => c[k] ? <Badge key={k} tone={tone}>{c[k]} {label.toLowerCase()}</Badge> : null)}</div>
      <ul className="divide-y divide-slate-100">{rows.map(r => (
        <li key={r.code} className="py-2.5 text-13">
          <div className="flex flex-wrap items-center gap-2">
            <b className="text-slate-900">{r.title}</b>{r.count > 1 && <span className="text-slate-500">({r.count})</span>}
            <Badge tone={PR_TONE[r.level] || 'gray'}>{r.level}</Badge><Badge tone={(PB_STATE[r.state] || ['gray'])[0]}>{(PB_STATE[r.state] || [0, r.state])[1]}</Badge>
            <span className="text-12 text-slate-500">open {r.days_open} audit{r.days_open === 1 ? '' : 's'}{r.tries ? ` · fixed ${r.tries}×` : ''}</span>
          </div>
          <div className="mt-0.5 text-slate-600">{r.reason}</div>
        </li>))}</ul>
    </Card>
  );
}

const KG_TONE = { open: 'amber', improving: 'green', reached: 'green', stalled: 'gray', dropped: 'gray' };
function KeywordScorecard({ ov }) {
  const rows = (ov.keyword_scorecard || []).filter(r => ['open', 'improving', 'reached', 'stalled', 'dropped'].includes(r.status));
  if (!rows.length) return null;
  return (
    <Card title="Keyword improvement" subtitle="Keywords close to page one: what was done for each and whether it moved. A step is tried only while the keyword has not moved up 2 places in 14 days.">
      <ul className="divide-y divide-slate-100">{rows.map(r => {
        const last = r.actions?.[r.actions.length - 1];
        return (
          <li key={r.keyword} className="py-2.5 text-13">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-slate-900">{r.keyword}</b>
              <Badge tone={KG_TONE[r.status] || 'gray'}>{r.status}</Badge>
              <span className="text-slate-500">position {r.position != null ? Math.round(r.position) : 'not measured'}</span>
              {r.since_last_action != null && <span className={r.since_last_action > 0 ? 'text-green-700' : r.since_last_action < 0 ? 'text-red-600' : 'text-slate-500'}>{r.since_last_action > 0 ? `up ${r.since_last_action}` : r.since_last_action < 0 ? `down ${Math.abs(r.since_last_action)}` : 'no change'} since the last step</span>}
            </div>
            {last && <div className="mt-0.5 text-slate-600">{new Date(last.at).toLocaleDateString()}: {last.detail}</div>}
            {r.links?.length > 0 && <div className="mt-0.5 break-all text-12 text-slate-500">Add a link from {r.links.map(l => l.from.replace(/^https?:\/\/[^/]+/, '') || '/').join(', ')} using the words &ldquo;{r.links[0].anchor}&rdquo;</div>}
          </li>);
      })}</ul>
    </Card>
  );
}

function Attention({ ov }) {
  const w = ov.waiting; const items = [
    ['keywords', 'keyword suggestions', '/keyword-management'], ['website_changes', 'website changes to apply', null], ['social_posts', 'social posts to approve', null], ['backlink_toxic', 'toxic linking sites to review (Backlink Audit)', '/backlink-audit'], ['backlink_rising', 'alert: toxic links are rising, open the Backlink Audit', '/backlink-audit']].filter(([k]) => w[k] > 0);
  const rp = ov.removed_pages;
  const shownProblems = ov.problems.filter(p => !/autopilot is off/i.test(p.what));
  const bl = ov.blockers || [];
  const cr = ov.copy_results || [];
  if (!items.length && !ov.critical.length && !shownProblems.length && !rp?.items?.length && !bl.length && !cr.length) return null;
  return (
    <Card title="Needs attention" subtitle="Only what the agent cannot or should not decide alone.">
      <div className="space-y-3">
        {bl.length > 0 && <div><div className="text-13 font-semibold text-slate-900">Holding the automation back <span className="font-normal text-slate-500">({bl.length}): what it is waiting for, and who can clear it</span></div>
          <ul className="mt-1 space-y-1.5 text-13 text-slate-700">{bl.map(x => <li key={x.key} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" /><span><b>{x.title}</b> <Badge tone="gray">{x.who}</Badge><span className="block text-slate-600">{x.why}</span>{x.examples?.length > 0 && <span className="block break-all text-12 text-slate-500">e.g. {x.examples.join(', ')}</span>}</span></li>)}</ul></div>}
        {cr.length > 0 && <div><div className="text-13 font-semibold text-slate-900">Did the page-text changes help? <span className="font-normal text-slate-500">measured 14 days after each change, from Search Console</span></div>
          <ul className="mt-1 space-y-1 text-13 text-slate-700">{cr.map((r, i) => <li key={i} className="flex flex-wrap items-center gap-2"><span>{new Date(r.at).toLocaleDateString()}</span><Badge tone={r.status === 'helped' ? 'green' : r.status === 'hurt' ? 'red' : 'gray'}>{r.status.startsWith('too early') ? 'too early' : r.status}</Badge><span className="text-slate-500">{r.pr ? <a className="text-indigo-700 underline" href={r.pr} target="_blank" rel="noreferrer">pull request</a> : r.status.startsWith('too early') ? r.status.replace('too early: ', '') : (r.pages || []).map(p => `${p.page} ${p.verdict}`).join(' · ')}</span></li>)}</ul></div>}
        {items.length > 0 && <div className="flex flex-wrap gap-2">{items.map(([k, lab, to]) => <Badge key={k} tone="amber">{w[k]} {lab}</Badge>)}</div>}
        {ov.critical.length > 0 && <div><div className="text-13 font-semibold text-slate-900">Critical problems found by the audit <Link to="/fix-plan/seo" className="ml-2 text-12.5 font-normal text-indigo-700 hover:underline">Open the Fix Plan</Link></div>
          <ul className="mt-1 space-y-1 text-13 text-slate-700">{ov.critical.map((c, i) => <li key={i} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-red-600" /><span><b>{c.title}</b>{c.area ? <span className="text-slate-500"> · {c.area}</span> : null}</span></li>)}</ul></div>}
        {ov.problems.filter(p => !/autopilot is off/i.test(p.what)).length > 0 && <ul className="space-y-1 text-13 text-red-700">{ov.problems.filter(p => !/autopilot is off/i.test(p.what)).map((p, i) => <li key={i}>{p.what}{p.why ? `: ${String(p.why).slice(0, 160)}` : ''}</li>)}</ul>}
        {rp?.items?.length > 0 && <div>
          <div className="text-13 font-semibold text-slate-900">Pages removed from the website <span className="font-normal text-slate-500">({rp.items.length}): taken off the plan, the sitemap and the keyword targets</span></div>
          <ul className="mt-1 space-y-1 text-13 text-slate-700">{rp.items.slice(0, 8).map((x) => <li key={x.url} className="flex flex-wrap items-center gap-2">
            <span className="break-all">{x.url.replace(/^https?:\/\/[^/]+/, '') || '/'}</span>
            {x.indexnow && <Badge tone="slate">Bing &amp; others told</Badge>}
            <Badge tone={x.google === 'done' ? 'green' : 'amber'}>{x.google === 'done' ? 'Google dropped it' : 'Google: removal to request'}</Badge>
          </li>)}</ul>
          {rp.to_request?.length > 0 && <div className="mt-2 text-13 text-slate-600">Google has no way for software to request a removal. Open <a className="font-medium text-indigo-600 underline" href={rp.request_link} target="_blank" rel="noreferrer">Search Console &rarr; Removals</a>, press New request, and paste each address ({rp.to_request.length} waiting). The agent checks every day and ticks it off when Google no longer shows the page.</div>}
        </div>}
      </div>
    </Card>
  );
}

function LinkDrafts({ b, ov, reload }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  if (!ov.link_drafts?.length) return null;
  const act = async (domain, what) => {
    if (what === 'send' && !window.confirm(`Send this email to ${domain} from the connected Google account?`)) return;
    setBusy(domain + what); setErr('');
    try { await api(`/businesses/${b.id}/seo-autopilot/link-drafts`, { method: 'POST', body: { domain, what } }); await reload(); } catch (e) { setErr(e.message); } finally { setBusy(''); }
  };
  return (
    <Card title="Backlink outreach waiting for you" subtitle="Sites that link to your competitors but not to you. Each address was published by the site itself. Read it, then send or skip.">
      <ul className="divide-y divide-slate-100">{ov.link_drafts.map(d => (
        <li key={d.domain} className="py-3 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2"><b className="text-14 text-slate-900">{d.domain}</b><Badge tone="gray">{d.kind.replace('_', ' ')}</Badge><span className="text-12.5 text-slate-500">to {d.to}</span><span className="flex-1" />
            <Button size="sm" variant="primary" busy={busy === d.domain + 'send'} onClick={() => act(d.domain, 'send')}>Send</Button>
            <Button size="sm" busy={busy === d.domain + 'skip'} onClick={() => act(d.domain, 'skip')}>Skip</Button></div>
          <div className="text-12.5 text-slate-500">{d.why}</div>
          <details><summary className="cursor-pointer text-13 font-medium text-indigo-700">{d.subject}</summary><pre className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-13 text-slate-700 ring-1 ring-slate-200">{d.body}</pre></details>
          {d.error && <p className="text-12.5 text-red-600">{d.error}</p>}
        </li>))}</ul>
      <ErrorNote>{err}</ErrorNote>
    </Card>
  );
}

const SEV_TONE = { critical: 'red', serious: 'amber', warning: 'amber', info: 'gray' };
/** The Growth Plan's website problems, here: how many are fixed and how many wait, what closed since the autopilot's last run ("fixed now"), and what closed this fortnight. Links open the Growth Plan list. */
function GrowthFixed({ ov, bid, site }) {
  const [sev, setSev] = useState('all');
  const [more, setMore] = useState(false);
  const gf = ov.growth_fixed || { fixed: [], now: 0 };
  const open = (ov.growth_web || []);
  const mine = open.filter(x => x.who === 'agent' || x.who === 'both').length;
  if (!gf.fixed.length && !open.length) return null;
  const fresh = gf.fixed.filter(x => x.now);
  const count = (k) => gf.fixed.filter(x => x.severity === k).length;
  const rows = gf.fixed.filter(x => sev === 'all' || x.severity === sev).sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  const list = more ? rows : rows.slice(0, 10);
  const SEVB = { critical: 'bg-red-50 text-red-700', serious: 'bg-amber-50 text-amber-700', warning: 'bg-slate-100 text-slate-600', info: 'bg-slate-100 text-slate-600' };
  return (
    <Card title="Growth Plan: fixes" subtitle="A task closes only when the live site passes its check." action={<Link to={`/growth?project=${bid}#issues`} className="text-13 font-medium text-indigo-700 hover:underline">Open the full list</Link>}>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-slate-200 sm:grid-cols-4">
        {[['Fixed in 14 days', gf.fixed.length, 'text-emerald-600'], ['Fixed since last run', fresh.length, fresh.length ? 'text-emerald-600' : 'text-slate-900'], ['Still pending', open.length, open.length ? 'text-amber-600' : 'text-slate-900'], ['The agent does itself', mine, 'text-slate-900']].map(([k, v, cls]) => (
          <div key={k} className="bg-white px-4 py-3"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{k}</div><div className={`mt-1 text-24 font-bold tabular-nums ${cls}`}>{v}</div></div>))}
      </div>
      {gf.fixed.length > 0 ? (<>
        <div className="mt-4 flex flex-wrap gap-1.5">
          {[['all', 'All', gf.fixed.length], ['critical', 'Critical', count('critical')], ['serious', 'Serious', count('serious')], ['warning', 'Warning', count('warning')]].filter(([k, , n]) => k === 'all' || n > 0).map(([k, l, n]) => (
            <button key={k} type="button" onClick={() => { setSev(k); setMore(false); }} className={`cursor-pointer rounded-full px-3 py-1 text-12.5 font-semibold ${sev === k ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{l} <span className="tabular-nums opacity-70">{n}</span></button>))}
        </div>
        <table className="mt-2 w-full table-fixed text-13">
          <thead><tr className="text-left text-11.5 uppercase tracking-wide text-slate-400"><th className="py-2 font-medium">Problem closed</th><th className="w-[100px] py-2 font-medium">Severity</th><th className="hidden w-[80px] py-2 font-medium sm:table-cell">Area</th><th className="w-[130px] py-2 text-right font-medium">Closed</th><th className="hidden w-[120px] py-2 text-right font-medium md:table-cell" aria-label="Action" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {list.map(x => (
              <tr key={x.id} className={x.now ? 'bg-emerald-50/50' : ''}>
                <td className="py-2.5 pr-3 align-top"><span className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" /><span className="leading-snug text-slate-900"><LinkedTitle text={x.title} site={site} /></span></span></td>
                <td className="py-2.5 align-top"><span className={`rounded-full px-2 py-0.5 text-11.5 font-semibold capitalize ${SEVB[x.severity] || SEVB.info}`}>{x.severity}</span></td>
                <td className="hidden py-2.5 align-top text-12.5 uppercase text-slate-500 sm:table-cell">{x.area}</td>
                <td className="py-2.5 text-right align-top text-12.5 tabular-nums text-slate-500">{when(x.at)}</td>
                <td className="hidden py-2 pl-3 text-right align-top md:table-cell"><Link to={`/growth?project=${bid}#issues`} className="inline-block whitespace-nowrap rounded-md px-3 py-1.5 text-12.5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">View task</Link></td>
              </tr>))}
          </tbody>
        </table>
        {rows.length > 10 && <button type="button" onClick={() => setMore(v => !v)} className="mt-2 cursor-pointer text-13 font-medium text-indigo-700 hover:underline">{more ? 'Show fewer' : `Show all ${rows.length}`}</button>}
      </>) : <p className="mt-3 text-13 text-slate-500">Nothing has closed in the last 14 days yet.</p>}
    </Card>
  );
}

const PILL = { green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', blue: 'bg-sky-50 text-sky-700 ring-sky-200', amber: 'bg-amber-50 text-amber-700 ring-amber-200', red: 'bg-red-50 text-red-700 ring-red-200', gray: 'bg-slate-100 text-slate-600 ring-slate-200' };

/** One table for every list of problems: who handles it, the problem, and what happens or why not. */
const siteUrl = (site, p) => { try { return new URL(p, /^https?:/.test(site || '') ? site : `https://${site}`).href; } catch { return null; } };
/** Page paths inside a title become links to the live page. */
function LinkedTitle({ text, site }) {
  const parts = String(text || '').split(/(\/[\w\-./%]*[\w\-/]\/?)/g);
  return <>{parts.map((p, i) => { const u = i % 2 && site ? siteUrl(site, p) : null; return u ? <a key={i} href={u} target="_blank" rel="noreferrer" title="Open the page" className="text-indigo-700 hover:underline">{p}</a> : <span key={i}>{p}</span>; })}</>;
}

const fixStep = (text) => (/page SEO plans|website changes|meta description|title/i.test(String(text || '')) ? 'website_changes' : 'code_fixes');

function ProblemTable({ rows, who = 'Who', what = 'What happens', bid, site, onFix, running }) {
  return (
    <Limited items={rows} n={8}>{(list) => (
      <table className="w-full table-fixed text-13">
        <thead><tr className="text-left text-11.5 uppercase tracking-wide text-slate-400"><th className="w-[120px] py-2 font-medium">{who}</th><th className="py-2 font-medium">Problem</th><th className="hidden w-[34%] py-2 font-medium md:table-cell">{what}</th><th className="hidden w-[120px] py-2 text-right font-medium md:table-cell" aria-label="Action" /></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {list.map(r => (
            <tr key={r.key}>
              <td className="py-3 pr-3 align-top"><span className={`inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-11.5 font-semibold ring-1 ${PILL[r.tone] || PILL.gray}`}>{r.tag}</span></td>
              <td className="py-3 pr-4 align-top leading-snug"><span className="font-medium text-slate-900"><LinkedTitle text={r.title} site={site} /></span>{r.level && <span className={`ml-2 rounded-full px-2 py-0.5 text-11 font-semibold ${r.level === 'critical' ? 'bg-red-50 text-red-700' : r.level === 'serious' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{r.level}</span>}
                {r.detail?.length > 0 && <ul className="mt-1 space-y-0.5 break-all text-12 text-slate-500">{r.detail.slice(0, 3).map((x, k) => { const m = String(x).match(/https?:\/\/[^\s)]+/); return <li key={k}>{m ? <><a href={m[0]} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">{m[0]}</a>{String(x).replace(m[0], '')}</> : x}</li>; })}</ul>}
                <div className="mt-1 text-12.5 text-slate-500 md:hidden">{r.text}</div>
                <div className="mt-1 flex flex-wrap items-center gap-3"><span className="md:hidden">{r.fix && onFix && <button type="button" disabled={running} onClick={() => onFix(r.fix)} title={running ? 'A run is already going' : `The agent runs “${r.fix === 'website_changes' ? 'Put changes on the site' : 'Fix the website code'}” now. If that step is set to Ask me first, it prepares the change for you to approve.`} className="cursor-pointer rounded-md bg-slate-900 px-2.5 py-1 text-12 font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50">Fix it now</button>}{r.manual && <ManualFix item={r.manual} site={site} bid={bid} Link={Link} />}</span><Link to={`/growth?project=${bid}#issues`} className="text-12 font-medium text-slate-400 hover:text-indigo-700 hover:underline">Open in Growth Plan ›</Link></div></td>
              <td className="hidden py-3 pr-3 align-top text-12.5 leading-snug text-slate-600 md:table-cell">{r.text}</td>
              <td className="hidden py-3 text-right align-top md:table-cell">{r.fix && onFix && <button type="button" disabled={running} onClick={() => onFix(r.fix)} title={running ? 'A run is already going' : `The agent runs “${r.fix === 'website_changes' ? 'Put changes on the site' : 'Fix the website code'}” now. If that step is set to Ask me first, it prepares the change for you to approve.`} className="cursor-pointer whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-12.5 font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50">Fix it now</button>}{r.manual && <ManualFix item={r.manual} site={site} bid={bid} Link={Link} />}</td>
            </tr>))}
        </tbody>
      </table>)}</Limited>
  );
}

function GrowthWeb({ ov, bid, site, onFix, running }) {
  const g = ov.growth_web || [];
  if (!g.length) return null;
  const mine = g.filter(x => x.who === 'agent').length;
  return (
    <Card title="Open website tasks" subtitle={`${mine} of ${g.length} are done by the agent. The rest need a person, and the how-to is in the Growth Plan task.`}>
      <ProblemTable bid={bid} site={site} onFix={onFix} running={running} who="Handled by" what="How" rows={g.map(x => ({ key: x.id, fix: x.who === 'agent' || x.who === 'both' ? fixStep(x.how) : null, tag: x.who === 'agent' ? 'Agent' : x.who === 'both' ? 'Agent + you' : 'A person', tone: x.who === 'agent' ? 'green' : x.who === 'both' ? 'blue' : 'amber', title: x.title, text: x.how, manual: x.who === 'agent' ? null : { title: x.title, how: x.how } }))} />
    </Card>
  );
}

function AgentList({ ov, bid, site, onFix, running }) {
  const mine = (ov.code_issues || []).filter(i => i.can_fix);
  if (!mine.length) return null;
  return (
    <Card title="Audit problems the agent fixes" subtitle={`${mine.length} problems from the website audit are fixed by the agent itself, in the site's code or through the page SEO plans.`}>
      <ProblemTable bid={bid} site={site} onFix={onFix} running={running} who="Status" rows={mine.map(i => ({ key: i.code, fix: i.done ? null : fixStep(i.what), tag: i.done ? 'Done' : 'Agent next', tone: i.done ? 'green' : 'blue', title: i.title, text: i.what }))} />
    </Card>
  );
}

function CodeIssues({ ov, part, bid, site, onFix, running }) {
  const items = (ov.code_issues || []).filter(i => !i.can_fix && i.code !== 'javascript_only');
  if (!items.length && !(ov.growth_web || []).length && !(ov.code_issues || []).some(i => i.can_fix)) return null;
  return (
    <>
    {(!part || part === 'agent') && <AgentList ov={ov} bid={bid} site={site} onFix={onFix} running={running} />}
    {(!part || part === 'todo') && <GrowthWeb ov={ov} bid={bid} site={site} onFix={onFix} running={running} />}
    {(!part || part === 'cannot') && items.length > 0 && <Card title="Problems the agent cannot fix by itself" subtitle="Each one says why, and the exact files or addresses behind it, so whoever fixes it knows where to look.">
      <ProblemTable bid={bid} site={site} who="Needs" what="Why the agent cannot" rows={items.map(i => ({ key: i.code, tag: 'A person', tone: 'amber', title: i.title, level: i.level, text: i.why_not, detail: i.detail, manual: { title: i.title, level: i.level, why: i.why_not, detail: i.detail } }))} />
    </Card>}
    </>
  );
}

function Spark({ line }) {
  const pts = (line || []).map((p, i) => ({ i, v: p.v })).filter(p => p.v != null);
  if (pts.length < 1) return <span className="text-11.5 text-slate-400">no data</span>;
  const n = (line || []).length - 1 || 1, vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs, lo + 1);
  const x = i => 2 + (i / n) * 96, y = v => 3 + ((v - lo) / (hi - lo)) * 20;  // a better (lower) position is drawn higher
  const d = pts.map((p, k) => `${k && pts[k - 1].i === p.i - 1 ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  return <svg width="100" height="26" viewBox="0 0 100 26" role="img" aria-label="Position over the last days (higher is better)"><path d={d} fill="none" stroke="#0f172a" strokeWidth="1.6" />{pts.map(p => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r="1.8" fill="#0f172a" />)}</svg>;
}

const Chg = ({ v }) => v == null ? <span className="text-slate-400">–</span> : v === 0 ? <span className="text-slate-500">no change</span> : <span className={`inline-flex items-center gap-0.5 font-semibold ${v > 0 ? 'text-emerald-600' : 'text-red-600'}`}>{v > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(v)}</span>;

function Rankings({ b }) {
  const r = useApi(`/businesses/${b.id}/seo-autopilot/rankings?days=30`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [tab, setTab] = useState('kw');
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('all');
  const refresh = async () => { setBusy(true); setMsg(''); try { const x = await api(`/businesses/${b.id}/seo-autopilot/rankings/refresh`, { method: 'POST' }); setMsg(`Read ${x.keyword_days} keyword days and ${x.page_days} page days, newest ${x.newest || 'none'}.`); r.reload(true); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const d = r.data;
  if (!d) return <Card title="Rankings"><SkList rows={4} avatar={false} /></Card>;
  const seen = d.keywords.filter(k => k.position != null).length;
  const top10 = d.keywords.filter(k => k.position != null && k.position <= 10).length;
  const kwAll = [...d.keywords].sort((x, y) => (x.position ?? 1e9) - (y.position ?? 1e9) || (y.impressions || 0) - (x.impressions || 0));
  const ql = q.trim().toLowerCase();
  const kws = kwAll.filter(k => (flt === 'all' || (flt === 'seen' ? k.position != null : k.position == null)) && (!ql || `${k.keyword} ${k.url || ''}`.toLowerCase().includes(ql)));
  const pgs = [...d.pages].sort((x, y) => (y.impressions || 0) - (x.impressions || 0)).filter(p => !ql || `${p.path} ${p.url}`.toLowerCase().includes(ql));
  const avg = seen ? Math.round(10 * d.keywords.filter(k => k.position != null).reduce((a, k) => a + k.position, 0) / seen) / 10 : null;
  return (
    <div className="space-y-4">
      <Card title="Position tracking, day by day" subtitle={d.note}
        action={<div className="flex items-center gap-2">{msg && <span className="text-12 text-slate-500">{msg}</span>}<Button size="sm" busy={busy} onClick={refresh}>Read Search Console now</Button></div>}>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-slate-200 sm:grid-cols-3 xl:grid-cols-5">
          {[['Keywords tracked', d.keywords.length, '/organic-rankings', 'text-slate-900'], ['With a position', seen, '/organic-rankings', seen ? 'text-emerald-600' : 'text-amber-600'], ['In the top 10', top10, '/organic-rankings', top10 ? 'text-emerald-600' : 'text-slate-900'], ['Average position', avg ?? 'not measured', null, 'text-slate-900'], ['Pages in Google', d.pages.length, '/search-insights?tab=pages', 'text-slate-900']].map(([lab, v, to, cls]) => {
            const inner = <><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{lab}</div><div className={`mt-1 text-24 font-bold tabular-nums ${cls}`}>{typeof v === 'number' ? v : <span className="text-14 font-medium text-slate-400">{v}</span>}</div></>;
            return to ? <Link key={lab} to={to} className="bg-white px-4 py-3 hover:bg-slate-50">{inner}</Link> : <div key={lab} className="bg-white px-4 py-3">{inner}</div>;
          })}
        </div>
        <p className="mt-2 text-12.5 text-slate-500">Newest day read: {d.newest || 'none yet'}.</p>
        <p className="text-12.5 text-slate-500">The agent reads Search Console every day by itself.</p>
      </Card>
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5">{[['kw', `Keywords ${d.keywords.length}`], ['pg', `Pages ${d.pages.length}`]].map(([k, l]) => <button key={k} type="button" onClick={() => setTab(k)} className={`cursor-pointer rounded-md px-3.5 py-1.5 text-13 font-semibold transition ${tab === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-white'}`}>{l}</button>)}</div>
        {tab === 'kw' && <div className="inline-flex gap-1">{[['all', 'All'], ['seen', `Ranking ${seen}`], ['none', `Not shown yet ${d.keywords.length - seen}`]].map(([k, l]) => <button key={k} type="button" onClick={() => setFlt(k)} className={`cursor-pointer rounded-full px-3 py-1 text-12.5 font-semibold ${flt === k ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'text-slate-500 hover:bg-slate-100'}`}>{l}</button>)}</div>}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder={tab === 'kw' ? 'Search a keyword or page' : 'Search a page'} aria-label="Search" className="ml-auto h-9 w-full max-w-xs rounded-lg border border-slate-200 px-3 text-13 outline-none focus:border-slate-400 sm:w-64" />
      </div>
      {tab === 'kw' && <Card title="Keywords" subtitle="Each tracked keyword and the page it is aimed at. “Not shown yet” means Google has not shown the site for that search, so there is no position to report.">
        <Limited items={kws} n={10}>{(kws) => <div className="overflow-x-auto"><table className="w-full text-13 min-w-[760px]">
          <thead><tr className={TH}><th className="py-2 pr-3">Keyword</th><th className="pr-3">Page</th><th className="pr-3">Position</th><th className="pr-3">Change</th><th className="pr-3">Best</th><th className="pr-3">Impr. (28d)</th><th>Last 30 days</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{kws.map(k => (
            <tr key={k.keyword} className="hover:bg-slate-50"><td className="py-1.5 pr-3 font-medium"><Link to="/organic-rankings" className="text-slate-900 hover:text-indigo-700 hover:underline">{k.keyword}</Link></td><td className="pr-3 text-12.5 break-all">{k.url ? <a href={k.url} target="_blank" rel="noreferrer" title="Open the page" className="text-slate-600 hover:text-indigo-700 hover:underline">{new URL(k.url).pathname + new URL(k.url).search}</a> : <Link to="/page-seo" className="text-amber-700 hover:underline">not assigned</Link>}</td>
              <td className="pr-3 tabular-nums"><Pos v={k.position} /></td><td className="pr-3"><Chg v={k.change} /></td><td className="pr-3 tabular-nums">{k.best ?? '–'}</td><td className="pr-3 tabular-nums">{k.impressions || 0}</td><td><Spark line={k.line} /></td></tr>))}</tbody>
        </table></div>}</Limited>
      </Card>}
      {tab === 'pg' && <Card title="Pages" subtitle="How each page did in Google: its average position over all searches it appeared for, and the search that showed it most.">
        <Limited items={pgs} n={10}>{(pgs) => <div className="overflow-x-auto"><table className="w-full text-13 min-w-[820px]">
          <thead><tr className={TH}><th className="py-2 pr-3">Page</th><th className="pr-3">Position</th><th className="pr-3">Change</th><th className="pr-3">Clicks</th><th className="pr-3">Impr. (28d)</th><th className="pr-3">Top search</th><th className="pr-3">Keywords</th><th>Last 30 days</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{pgs.map(p => (
            <tr key={p.url} className="hover:bg-slate-50"><td className="py-1.5 pr-3 font-medium break-all"><a href={p.url} target="_blank" rel="noreferrer" title="Open the page" className="text-slate-900 hover:text-indigo-700 hover:underline">{p.path}</a></td><td className="pr-3"><Pos v={p.position} /></td><td className="pr-3"><Chg v={p.change} /></td><td className="pr-3 tabular-nums">{p.clicks}</td><td className="pr-3 tabular-nums">{p.impressions}</td><td className="pr-3 text-12.5"><Link to="/search-insights" className="text-slate-600 hover:text-indigo-700 hover:underline">{p.top_query}</Link></td><td className="pr-3 tabular-nums">{p.keywords}</td><td><Spark line={p.line} /></td></tr>))}</tbody>
        </table></div>}</Limited>
        {!d.pages.length && <p className="text-13 text-slate-500">No page has been shown in Google yet.</p>}
      </Card>}
    </div>
  );
}

function AgentTab({ b, reload }) {
  const r = useApi(`/businesses/${b.id}/seo-autopilot/agent`);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [ask, setAsk] = useState(false);
  const act = async (path) => { setBusy(path); setMsg(''); setAsk(false); try { const x = await api(`/businesses/${b.id}/seo-autopilot/agent/${path}`, { method: 'POST', body: path === 'setup' ? { allow: true } : undefined, timeout: 180000 }); setMsg(path === 'setup' ? (x.website_connected ? 'The agent is trained and switched to full automation.' : 'The agent is trained and switched on. Work on the website itself waits for your approval until the website is connected.') : 'The agent has learned the project again.'); r.reload(true); reload?.(); } catch (e) { setMsg(e.message); } finally { setBusy(''); } };
  const a = r.data?.agent, p = a?.profile;
  if (!r.data) return <Card title="The agent for this project"><SkList rows={4} avatar={false} /></Card>;
  return (
    <div className="space-y-4">
      <Card title="The agent for this project" subtitle={a ? `Trained ${ago(a.trained_at)} (version ${a.version}). It learns the project again every week and every time you press Train.` : 'It has not learned this project yet.'}
        action={<div className="flex flex-wrap items-center gap-2">{msg && <span className="text-12 text-slate-600 max-w-xs">{msg}</span>}<Button size="sm" busy={busy === 'train'} onClick={() => act('train')}>Train the agent</Button><Button size="sm" variant="primary" busy={busy === 'setup'} onClick={() => setAsk(true)}>Allow full automation…</Button></div>}>
        {ask && <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-13 text-amber-900">
          <b>Allow the agent to work by itself on {b.name}?</b>
          <p className="mt-1">From now on it runs every week and acts without asking: it can commit fixes to the website’s code, change page titles and descriptions, send link-building emails, publish blog posts and post to connected social accounts. {p?.site?.can_apply ? '' : 'The website is not connected, so work on the website itself stays on “Ask” until it is.'} Nothing starts for any other project, and you can switch it off at any time.</p>
          <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" busy={busy === 'setup'} onClick={() => act('setup')}>Yes, allow it for this project</Button><Button size="sm" onClick={() => setAsk(false)}>Cancel</Button></div>
        </div>}
        {a?.goals_draft?.length > 0 && <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-13 text-indigo-900">
          <span>Goals are not set for this project. Suggested from its profile: <b>{a.goals_draft.join(', ')}</b>.</span><span className="flex-1" />
          <Button size="sm" variant="primary" busy={busy === 'goals'} onClick={async () => { setBusy('goals'); try { await api(`/businesses/${b.id}/seo-autopilot/agent/goals`, { method: 'POST', body: { goals: a.goals_draft } }); setMsg('Goals saved.'); r.reload(true); reload?.(); } catch (e) { setMsg(e.message); } finally { setBusy(''); } }}>Use these goals</Button>
        </div>}
        {r.data?.enabled ? <p className="mb-2 text-12.5 text-emerald-700">Automation is ON for this project{r.data.allowed ? `: allowed by ${r.data.allowed.by} ${ago(r.data.allowed.at)}` : ''}.</p> : <p className="mb-2 text-12.5 text-slate-600">Automation is OFF for this project. Nothing runs by itself until you allow it.</p>}
        {!a ? <p className="text-13 text-slate-500">Press “Train the agent”: it reads the business profile, the website connection, the shop’s categories, the keywords and what you accepted or undid before.</p> : (
          <dl className="grid sm:grid-cols-2 gap-x-8 gap-y-2 text-13">
            <div><dt className="text-12 text-slate-500">Business</dt><dd className="font-medium text-slate-900">{p.name}{p.place ? `, ${p.place}` : ''}</dd></div>
            <div><dt className="text-12 text-slate-500">Website</dt><dd className="font-medium text-slate-900">{p.site?.kind}{p.site?.can_apply ? ' (the agent can change it)' : ''}</dd></div>
            <div className="sm:col-span-2"><dt className="text-12 text-slate-500">What it knows about the business</dt><dd className="text-slate-700">{p.about || 'No description yet.'}</dd></div>
            {p.voice && <div className="sm:col-span-2"><dt className="text-12 text-slate-500">Voice it writes in</dt><dd className="text-slate-700">{p.voice}</dd></div>}
            {p.catalogue?.length > 0 && <div className="sm:col-span-2"><dt className="text-12 text-slate-500">What the shop offers (from the website’s own categories)</dt><dd className="text-slate-700">{p.catalogue.join(', ')}</dd></div>}
            <div><dt className="text-12 text-slate-500">Keywords tracked</dt><dd className="font-medium text-slate-900">{p.keywords_tracked}</dd></div>
            <div><dt className="text-12 text-slate-500">Social accounts</dt><dd className="font-medium text-slate-900">{p.social?.length ? p.social.join(', ') : 'none connected'}</dd></div>
          </dl>)}
      </Card>
      <div className="grid items-start gap-4 lg:grid-cols-2">
      {a && <Card title="Rules this agent follows for this project" subtitle="Added to every AI request it makes for this project. Your undone or rejected changes become rules here.">
        <ul className="list-disc pl-5 space-y-1 text-13 text-slate-700">{a.rules.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </Card>}
      {a && <Card title={`Ready for full automation? ${(r.data.ready || a.readiness).filter(x => x.ok).length} of ${(r.data.ready || a.readiness).length} ready`} subtitle="What the agent needs to work without you. Items marked optional are not required.">
        <ul className="divide-y divide-slate-100 text-13">{(r.data.ready || a.readiness).map(x => (
          <li key={x.item} className="py-2 flex flex-wrap items-start gap-3"><Badge tone={x.ok ? 'green' : /optional/i.test(x.why) ? 'gray' : 'amber'}>{x.ok ? 'Ready' : /optional/i.test(x.why) ? 'Optional' : 'Needed'}</Badge><span className="min-w-0 flex-1 basis-60"><b className="text-slate-900">{x.item}</b>{!x.ok && x.why && <span className="block text-12.5 text-slate-500">{x.why}</span>}</span></li>))}</ul>
      </Card>}
      </div>
    </div>
  );
}

function PageSeo({ ov }) {
  const rows = ov.page_seo || [];
  if (!rows.length) return null;
  return (
    <Card title="Page SEO: each page's keyword and title" subtitle="Written by the agent from the shop's real categories and the project's profile. “On the page” means the title and description were put on the live page.">
      <Limited items={rows} n={10}>{(list) => <ul className="divide-y divide-slate-100 text-13">{list.map(r => (
        <li key={r.path} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
          <span className="col-span-2 w-fit max-w-full truncate rounded-md bg-slate-100 px-2 py-0.5 font-mono text-12 text-slate-700 sm:col-span-1">{r.path}</span>
          <span className="min-w-0"><b className="block text-slate-800">{r.title || 'No title yet'}</b><span className="block text-12.5 text-slate-500">Main keyword: {r.keyword || 'not set'}</span></span>
          <Badge tone={['applied', 'verified'].includes(r.on_site) ? 'green' : r.on_site === 'failed' ? 'red' : 'gray'}>{['applied', 'verified'].includes(r.on_site) ? 'On the page' : r.on_site === 'failed' ? 'Failed' : 'Planned'}</Badge>
        </li>))}</ul>}</Limited>
      <Link to="/page-seo" className="mt-2 inline-block text-13 text-indigo-700 hover:underline">Open Page SEO</Link>
    </Card>
  );
}

function Plans({ ov }) {
  const sv = ov.services; const cp = ov.content_plan;
  if (!sv && !cp) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {sv && <Card title="Services found on the site" subtitle="What the agent will make the site visible for.">
        <ul className="divide-y divide-slate-100 text-13">{sv.rows.map(r => <li key={r.service} className="py-1.5 flex items-center gap-2"><span className="flex-1 font-medium text-slate-900">{r.service}</span>{r.page ? <Badge tone="green">has a page</Badge> : <Badge tone="amber">no page of its own</Badge>}</li>)}</ul>
        {sv.search_terms?.length > 0 && <p className="mt-2 text-12.5 text-slate-600">Customers search: {sv.search_terms.slice(0, 6).join(', ')}.</p>}
      </Card>}
      {cp && <Card title="Content plan (AI research)" subtitle={`Built ${when(cp.at)} from your keywords and services.`}>
        <ul className="divide-y divide-slate-100 text-13">{cp.topics.map((t, i) => <li key={i} className="py-1.5"><div className="font-medium text-slate-900">{t.title}</div><div className="text-12.5 text-slate-500">{t.keyword} · {t.intent}{t.why ? ` · ${t.why}` : ''}</div></li>)}</ul>
      </Card>}
    </div>
  );
}

function Body({ b }) {
  const o = useApi(`/businesses/${b.id}/seo-autopilot`);
  const ovr = useApi(`/businesses/${b.id}/seo-autopilot/overview`);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [view, setView] = useState('live');
  const [sub, setSubs] = useState({});
  const sv = (tab, def) => sub[tab] || def;
  const navigate = useNavigate();
  const go = (tab, s, to) => { if (to) { navigate(`${to}?project=${b.id}`); return; } if (s) setSubs(x => ({ ...x, [tab]: s })); setView(tab); };
  const setSv = (tab) => (v) => setSubs(s => ({ ...s, [tab]: v }));
  // a tile in the header opens the place that explains its number, and scrolls there
  const openKpi = (t) => {
    const at = { routine: ['live', null, 'ap-routine'], changes: ['fixes', 'changes', 'ap-view'], fixed: ['fixes', 'fixed', 'ap-view'], todo: ['fixes', 'todo', 'ap-view'], indexed: ['results', 'growth', 'ap-view'] }[t];
    if (!at) return;
    go(at[0], at[1]);
    setTimeout(() => document.getElementById(at[2])?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  };
  const [toast, toastNode] = useToast();
  const d = o.data; const ov = ovr.data;
  const [live, setLive] = useState(null);
  const [paused, setPaused] = useState(undefined); // where the agent was stopped; undefined until the live answer comes
  const poll = useRef(null);
  useEffect(() => { if (ov && live === null) setLive(ov.live || { none: true }); }, [ov]); // eslint-disable-line react-hooks/exhaustive-deps
  const wasRunning = useRef(false);
  useEffect(() => { wasRunning.current = !!live?.running; }, [live?.running]);
  useEffect(() => { // the page follows the run all the time: every 2 s while one is going, every 8 s otherwise, so a run started elsewhere (the schedule, another tab, a restart) shows up without a reload
    const tick = async () => {
      try {
        const r = await api(`/businesses/${b.id}/seo-autopilot/live`);
        const now = !!r.live?.running;
        setLive(r.live || { none: true }); setPaused(r.paused || null);
        if (now !== wasRunning.current) { wasRunning.current = now; o.reload(true); ovr.reload(true); }
      } catch { /* the next tick tries again */ }
    };
    poll.current = setInterval(tick, live?.running ? 2000 : 8000);
    return () => clearInterval(poll.current);
  }, [live?.running, b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live?.running) return undefined;
    const t = setInterval(() => { if (!document.hidden) ovr.reload(true); }, 6000);
    return () => clearInterval(t);
  }, [live?.running]); // eslint-disable-line react-hooks/exhaustive-deps
  if (o.error || ovr.error) return <Card><ErrorNote>{(o.error || ovr.error).message}</ErrorNote></Card>;
  if (!d || !ov) return <SkList rows={5} />;
  const save = async (body, key) => {
    setBusy(key); setError('');
    try { o.setData(await api(`/businesses/${b.id}/seo-autopilot`, { method: 'PUT', body })); await ovr.reload(true); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const startRun = async (only, resume) => {
    setError('');
    try {
      const r = await api(`/businesses/${b.id}/seo-autopilot/run${only ? `?only=${only}` : resume ? '?resume=true' : ''}`, { method: 'POST' });
      if (r.started) setPaused(null);
      if (!r.started) { toast(r.message || 'A run is already in progress'); }
      const l = await api(`/businesses/${b.id}/seo-autopilot/live`);
      setLive(l.live || { none: true }); setView('live');
    } catch (e) { setError(e.message); }
  };
  const runNow = () => startRun();
  const stopRun = async () => {
    if (!window.confirm('Stop the automation now?\n\nThe step that is running ends at its next safe point and the rest is not started. Nothing already done is undone. The page will show where it stopped, and you can restart from there.')) return;
    setBusy('stop'); setError('');
    try { await api(`/businesses/${b.id}/seo-autopilot/stop`, { method: 'POST' }); toast('Stopped. Restart it from the same place when you are ready.'); const l = await api(`/businesses/${b.id}/seo-autopilot/live`); setLive(l.live || { none: true }); setPaused(l.paused || null); ovr.reload(true); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const skipStep = async (key) => {
    setError('');
    try { const r = await api(`/businesses/${b.id}/seo-autopilot/skip?step=${encodeURIComponent(key)}`, { method: 'POST' }); if (!r.ok) toast(r.message || 'Could not skip that.'); const l = await api(`/businesses/${b.id}/seo-autopilot/live`); setLive(l.live || { none: true }); } catch (e) { setError(e.message); }
  };
  const pz = paused !== undefined ? paused : ov?.paused;
  const fullAuto = async () => {
    if (!window.confirm(`Allow the agent to work by itself on ${b.name}?\n\nIt will learn the project, set every action to Automatic and run every day: it can commit fixes to the website's code, change page titles and descriptions, publish blogs and send link-building emails. It applies to this project only, and you can turn it off at any time.`)) return;
    setBusy('full'); setError('');
    try {
      const x = await api(`/businesses/${b.id}/seo-autopilot/agent/setup`, { method: 'POST', body: { allow: true }, timeout: 180000 });
      toast(x.website_connected ? 'Full automation is on for this project.' : 'Full automation is on. Work on the website itself waits for your approval until the website is connected.');
      await Promise.all([o.reload(true), ovr.reload(true)]);
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const j = d.journey; const last = d.last_run;
  const auto = ov.phases.flatMap(p => p.steps).filter(s => s.mode === 'auto').length;
  const waiting = (ov.waiting.keywords || 0) + (ov.waiting.website_changes || 0) + (ov.waiting.social_posts || 0) + (ov.waiting.backlink_toxic || 0) + (ov.waiting.backlink_rising || 0);
  let n = 0;
  return (
    <div className="space-y-4">
      <AutopilotStyles />
      <AgentHero b={b} d={d} ov={ov} live={live?.steps ? live : null} last={last} busy={busy} short={SHORT} extra={[['Run on their own', auto, 'steps need no approval', 'routine'], ['Waiting for you', waiting, waiting === 1 ? 'item needs a person' : 'items need a person', 'todo']]} onKpi={openKpi} onFull={fullAuto} onToggle={() => save({ enabled: !d.enabled }, 'enabled')} onRun={runNow} onStop={stopRun} onResume={() => startRun(undefined, true)} paused={pz} />
      <ErrorNote>{error}</ErrorNote>
      {view !== 'live' && <Workbench ov={ov} live={live?.steps ? live : null} short={SHORT} />}

      <div id="ap-view" className="scroll-mt-4" />
      <TabPills value={view} onChange={setView} tabs={[{ id: 'live', label: 'Live', icon: Zap, live: !!live?.running }, { id: 'plan', label: 'Daily plan', icon: ListChecks }, { id: 'results', label: 'Results', icon: BarChart3 }, { id: 'fixes', label: 'Fixes & website', icon: Wrench, count: (ov.growth_web || []).filter(x => x.who !== 'agent').length + (ov.code_issues || []).filter(i => !i.can_fix && i.code !== 'javascript_only').length + (ov.waiting.website_changes || 0) || undefined }, { id: 'content', label: 'Content & social', icon: FileText }, { id: 'agent', label: 'Agent & history', icon: Bot }]} />

      {view === 'live' && (
        <div className="space-y-4">
          <ApprovalsPanel ov={ov} last={last} short={SHORT} go={go} />
          <RoutinePanel ov={ov} live={live?.steps ? live : null} last={last} short={SHORT} PH={PH} busy={busy} onStop={stopRun} onSkip={skipStep} onRun={(k) => startRun(k)} save={save} />
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
            <div className="min-w-0 space-y-4">
              {false && <LiveControl live={live?.steps ? live : null} last={last} short={SHORT} busy={busy} onStop={stopRun} onSkip={skipStep} enabled={d.enabled} nextRun={ov.next_run_at} paused={pz} />}
              <ChangeFeed ov={ov} short={SHORT} bid={b.id} limit={4} onSeeFixed={() => setView('fixes')} />
              <IssueBoard b={b} running={!!live?.running} />
            </div>
            <div className="min-w-0 space-y-4">
              <PriorityList ov={ov} /><ProblemLedger ov={ov} /><Attention ov={ov} /><KeywordScorecard ov={ov} /><LinkDrafts b={b} ov={ov} reload={() => ovr.reload(true)} />
            </div>
          </div>
        </div>)}

      {view === 'plan' && <>
        <BlogPaceBar ov={ov} save={save} busy={busy} />
        <DailyPlan ov={ov} d={d} live={live?.steps ? live : null} last={last} short={SHORT} PH={PH} busy={busy} save={save} test={startRun} running={!!live?.running} />
        <Attention ov={ov} />
      </>}

      {view === 'results' && <><TabBanner icon={BarChart3} title="Results" text="What the work achieved: scores, keywords, rankings and indexing." stat={ov.growth?.now?.indexed_pages ?? null} statLabel="pages in Google" /><SubTabs value={sv('results', 'growth')} onChange={setSv('results')} items={[{ id: 'growth', label: 'Growth' }, { id: 'rank', label: 'Rankings' }]} />{sv('results', 'growth') === 'growth' ? <Growth g={ov.growth} bid={b.id} /> : <Rankings b={b} />}</>}
      {view === 'fixes' && <><TabBanner icon={Wrench} title="Fixes & website" text="Problems the agent closed, changes on your pages, and what still needs a person." stat={(ov.growth_fixed?.fixed || []).length} statLabel="fixed in 14 days" /><SubTabs value={sv('fixes', 'fixed')} onChange={setSv('fixes')} items={[{ id: 'fixed', label: 'Fixed', count: (ov.growth_fixed?.fixed || []).length }, { id: 'changes', label: 'Website changes' }, { id: 'agent', label: 'Agent fixes', count: (ov.code_issues || []).filter(i => i.can_fix).length }, { id: 'todo', label: 'Needs a person', count: (ov.growth_web || []).length }, { id: 'gaps', label: 'What is missing', count: ov.site_gaps ? ov.site_gaps.pages_with_gaps + (ov.site_gaps.site_gaps || []).length : undefined }, { id: 'layout', label: 'Look & layout' }, { id: 'cannot', label: 'Cannot fix by itself' }]} />{sv('fixes', 'fixed') === 'gaps' && <SiteGapsPanel gaps={ov.site_gaps} />}{sv('fixes', 'fixed') === 'layout' && <SiteLayoutPanel layout={ov.site_layout} />}{sv('fixes', 'fixed') === 'fixed' && <GrowthFixed ov={ov} bid={b.id} site={b.website} />}{sv('fixes', 'fixed') === 'changes' && <SiteChangesPanel b={b} />}{['agent', 'todo', 'cannot'].includes(sv('fixes', 'fixed')) && <CodeIssues ov={ov} part={sv('fixes', 'fixed')} bid={b.id} site={b.website} onFix={(k) => startRun(k)} running={!!live?.running} />}</>}
      {view === 'content' && <><TabBanner icon={FileText} title="Content & social" text="Page SEO plans, the content plan and social posts." stat={(ov.page_seo || []).length} statLabel="pages tracked" /><SubTabs value={sv('content', 'pages')} onChange={setSv('content')} items={[{ id: 'pages', label: 'Page SEO', count: (ov.page_seo || []).length }, { id: 'plans', label: 'Content plan' }, { id: 'social', label: 'Social posts' }]} />{sv('content', 'pages') === 'pages' && <PageSeo ov={ov} />}{sv('content', 'pages') === 'plans' && <Plans ov={ov} />}{sv('content', 'pages') === 'social' && <SocialPanel b={b} />}</>}
      {view === 'agent' && <>
        <TabBanner icon={Bot} title="Agent & history" text="What the agent knows about this project, its goals and every past run." stat={(d.runs || []).length || null} statLabel="runs recorded" />
        <SubTabs value={sv('agent', 'profile')} onChange={setSv('agent')} items={[{ id: 'profile', label: 'What the agent knows' }, { id: 'last', label: 'Last run' }, { id: 'history', label: 'Earlier runs & email', count: Math.max(0, (d.runs || []).length - 1) || null }]} />
        {sv('agent', 'profile') === 'profile' && <AgentTab b={b} reload={() => ovr.reload(true)} />}
        {sv('agent', 'profile') === 'last' && <Card title="Last run" subtitle={last ? `${when(last.at)} · ${last.stage || ''}` : 'It has not run yet.'}>
          {!last ? <p className="text-13 text-slate-500">Press “Run it now”, or turn it on to run every day.</p> : (
            <ul className="divide-y divide-slate-100">
              {last.steps.map(s => { const [l, tone, Icon] = STATUS[s.status] || STATUS.skipped; return (
                <li key={s.action} className="py-2.5 flex flex-wrap items-start gap-3 text-13">
                  <Icon size={16} className={`mt-0.5 shrink-0 ${TONE[tone]}`} />
                  <span className="w-56 font-medium text-slate-900">{s.label}</span>
                  <Badge tone={tone}>{l}</Badge>
                  <span className="min-w-0 flex-1 basis-60 text-slate-600">{s.note}</span>
                </li>); })}
            </ul>)}
        </Card>}
        {sv('agent', 'profile') === 'history' && <>
        {d.runs.length > 1 && <RunHistory runs={d.runs.slice(1)} when={when} short={SHORT} />}
        <Card title="Weekly review email" subtitle="Every week the software emails the review of this project (what was done, what waits, what failed, what moved) to these addresses.">
          <div className="flex flex-wrap items-center gap-2">
            <input defaultValue={(d.digest_to || []).join(', ')} onBlur={e => save({ digest_to: e.target.value.split(/[,\s]+/).filter(Boolean) }, 'digest')} placeholder="operator@example.com, owner@example.com" aria-label="Weekly review recipients" className="h-9 w-96 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-13" />
            <span className="text-12 text-slate-500">Saved when you leave the box. See all projects on <Link className="text-indigo-700 hover:underline" to="/weekly-review">Weekly Review</Link>.</span>
          </div>
        </Card>
        </>}
      </>}
      {toastNode}
    </div>
  );
}

export default function SeoAutopilotPage() {
  return <SeoShell title="SEO Autopilot" subtitle="Every day the agent audits the site, fixes what is critical, researches, updates the pages and reports. Here is the plan, what it did and how the site is growing.">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
