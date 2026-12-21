import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Play, Zap, Power, CheckCircle2, AlertTriangle, MinusCircle, Clock, Loader2, ArrowUp, ArrowDown, Minus, FlaskConical, CircleDashed } from 'lucide-react';
import { SeoShell, Card, Button, Badge, ErrorNote, useToast, SkList, Tabs } from './SeoUi';
import { api, useApi } from './seoApi';
import Select from '../components/Select';
import SiteChangesPanel from './SiteChangesPanel';
import SocialPanel from './SocialPanel';

const MODE = { auto: 'Automatic', ask: 'Ask me first', never: 'Never' };
const STATUS = {
  done: ['Done', 'green', CheckCircle2], skipped: ['Nothing to do', 'gray', MinusCircle], failed: ['Failed', 'red', AlertTriangle],
  off: ['Switched off', 'gray', MinusCircle], coming: ['Not available yet', 'amber', Clock],
};
const linkify = (t) => String(t || '').split(/(https?:\/\/\S+?)(?=[:,;]?\s|$)/).map((x, i) => (/^https?:/.test(x) ? <a key={i} href={x} target="_blank" rel="noreferrer" className="font-semibold text-indigo-700 underline">open it on GitHub</a> : x));
const TONE = { green: 'text-emerald-600', red: 'text-red-600', amber: 'text-amber-600', gray: 'text-slate-400' };
const Stat = ({ k, v, sub, tone = 'text-slate-900' }) => <div className="rounded-xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/70"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{k}</div><div className={`mt-0.5 text-22 font-bold tabular-nums ${tone}`}>{v}</div>{sub && <div className="text-12 text-slate-500">{sub}</div>}</div>;
const Pos = ({ v }) => v == null ? <span className="text-slate-400">Not shown yet</span> : <span className={`inline-flex min-w-[2.5rem] justify-center rounded-md px-2 py-0.5 text-12.5 font-bold tabular-nums ${v <= 10 ? 'bg-emerald-50 text-emerald-700' : v <= 30 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700'}`}>{v}</span>;
const TH = 'text-left text-11.5 font-semibold uppercase tracking-wide text-slate-500 border-b border-slate-200';
const when = (iso) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };
const KPI = [['tracked_keywords', 'Keywords tracked', false], ['top10', 'Keywords in the top 10', false], ['avg_position', 'Average position', true], ['backlinks', 'Backlinks', false], ['referring_domains', 'Referring domains', false], ['indexed_pages', 'Pages indexed', false], ['organic_clicks_28d', 'Search clicks (28 days)', false]];


const ago = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); if (Number.isNaN(m)) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; if (m < 1440) return `${Math.round(m / 60)} h ago`; return `${Math.round(m / 1440)} days ago`; };
const SICON = { waiting: [CircleDashed, 'text-slate-300'], running: [Loader2, 'text-indigo-600 animate-spin'], done: [CheckCircle2, 'text-emerald-600'], skipped: [MinusCircle, 'text-slate-400'], failed: [AlertTriangle, 'text-red-600'], off: [MinusCircle, 'text-slate-300'] };

function AgentStatus({ d, ov, live }) {
  const lv = live; const steps = lv?.steps || [];
  const active = steps.filter(x => x.status !== 'off'); const finished = active.filter(x => ['done', 'skipped', 'failed'].includes(x.status)).length;
  const cur = steps.find(x => x.status === 'running');
  const last = d.last_run; const sum = (st) => last ? last.steps.filter(x => x.status === st).length : 0;
  if (lv?.running) return (
    <div className="rounded-xl bg-indigo-50 ring-1 ring-indigo-200 px-4 py-3">
      <div className="flex flex-wrap items-center gap-3"><span className="relative flex h-3 w-3"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-75" /><span className="relative inline-flex h-3 w-3 rounded-full bg-indigo-600" /></span>
        <b className="text-14 text-indigo-900">The agent is working now</b><span className="text-13 text-indigo-800">{cur ? <>Step {finished + 1} of {active.length}: <b>{cur.label}</b></> : (() => { const nx = steps.find(x => x.status === 'waiting'); return nx ? <>Step {finished + 1} of {active.length}: getting ready for <b>{nx.label}</b></> : 'Finishing up'; })()}</span><span className="flex-1" /><span className="text-12.5 text-indigo-700">started {ago(lv.started)}</span></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.round(100 * finished / Math.max(1, active.length))}%` }} /></div>
    </div>);
  const cut = lv?.stale ? (steps.find(x => x.status === 'running') || steps.filter(x => x.status === 'failed').pop() || steps.find(x => x.status === 'waiting')) : null;
  if (cut) return (
    <div className="rounded-xl bg-amber-50 ring-1 ring-amber-200 px-4 py-3 text-13 text-amber-900">
      <b>The last run was interrupted</b> at “{cut.label}” {ago(lv.updated)}: the server it ran on was restarted or stopped (a deploy or a restart does this). The steps before it finished and are kept; the rest did not run. Press <b>Run it now</b> to run again; work that is already up to date is skipped.
    </div>);
  return (
    <div className="rounded-xl bg-white ring-1 ring-slate-200 px-4 py-3 flex flex-wrap items-center gap-3">
      <span className={`h-3 w-3 rounded-full ${d.enabled ? 'bg-emerald-500' : 'bg-slate-300'}`} />
      <b className="text-14 text-slate-900">{d.enabled ? 'The agent is on and waiting for its next run' : 'The agent is off: nothing runs on its own'}</b>
      <span className="text-13 text-slate-600">{last ? <>Last run {ago(last.at)}: {sum('done')} steps did something, {sum('skipped')} had nothing to do{sum('failed') ? <>, <b className="text-red-600">{sum('failed')} failed</b></> : null}.</> : 'It has not run yet.'}{d.enabled && ov.next_run_at ? <> Next run {when(ov.next_run_at)}.</> : null}</span>
    </div>);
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
  if (!ov.activity?.length) return <Card title="Activity"><p className="text-13 text-slate-500">Nothing has happened yet. Press “Run it now” to see the agent work.</p></Card>;
  return (
    <Card title="Activity" subtitle="Everything the agent did, newest first: steps, website changes and outreach.">
      <ul className="divide-y divide-slate-100">{ov.activity.map((e, i) => (
        <li key={i} className="py-2 flex flex-wrap items-start gap-3 text-13">
          <span className="w-28 shrink-0 text-12.5 text-slate-500">{when(e.at)}</span>
          <Badge tone={e.status === 'failed' ? 'red' : e.status === 'done' ? 'green' : 'gray'}>{e.what}</Badge>
          <span className="min-w-0 flex-1 basis-60 text-slate-700">{linkify(e.note)}</span>
        </li>))}</ul>
    </Card>
  );
}

function Delta({ v, lower }) {
  if (v == null) return <span className="text-11.5 text-slate-400">no earlier figure yet</span>;
  if (v === 0) return <span className="inline-flex items-center gap-0.5 text-11.5 text-slate-500"><Minus size={12} />no change</span>;
  const good = lower ? v < 0 : v > 0;
  return <span className={`inline-flex items-center gap-0.5 text-11.5 font-semibold ${good ? 'text-emerald-600' : 'text-red-600'}`}>{v > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(v)} since last week</span>;
}

function Growth({ g }) {
  const a = g.audit;
  return (
    <Card title="Growth" subtitle={g.compared_with ? `Compared with ${when(g.compared_with)}` : 'The first weekly figures are being kept: changes show from next week.'}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {a && <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Site audit score</div><div className="text-24 font-bold text-slate-900">{a.score ?? 'not measured'}</div><div className="text-12 text-red-600 font-semibold">{a.critical} critical · {a.serious} serious</div></div>}
        {KPI.map(([k, lab, lower]) => (
          <div key={k} className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200">
            <div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{lab}</div>
            <div className="text-24 font-bold text-slate-900">{g.now[k] ?? <span className="text-14 font-medium text-slate-400">not measured</span>}</div>
            <Delta v={g.moved?.[k]} lower={lower} />
          </div>))}
      </div>
      <p className="mt-3 text-12.5 text-slate-600">This week: <b>{g.week.website_changes_confirmed}</b> website changes confirmed live · <b>{g.week.social_posts_published}</b> social posts published.</p>
      {g.snapshots.length > 1 && <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-12.5"><thead className="text-slate-500"><tr><th className="py-1 pr-4 font-semibold">Week of</th>{KPI.map(([k, lab]) => <th key={k} className="py-1 pr-4 font-semibold">{lab}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{g.snapshots.map(s => <tr key={s.at}><td className="py-1 pr-4">{when(s.at)}</td>{KPI.map(([k]) => <td key={k} className="py-1 pr-4">{s.v[k] ?? '–'}</td>)}</tr>)}</tbody></table></div>}
    </Card>
  );
}

function Step({ n, s, busy, save, test, running }) {
  const [lab, tone, Icon] = STATUS[s.last_status] || ['Not run yet', 'gray', Clock];
  return (
    <li className="grid grid-cols-[28px_minmax(0,1fr)] gap-x-3 gap-y-2 py-3.5 lg:grid-cols-[28px_minmax(0,1fr)_auto]">
      <span className="mt-0.5 flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-12 font-bold text-slate-600 tabular-nums">{n}</span>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2 text-14 font-semibold text-slate-900">{s.label}{!s.live && <Badge tone="amber">Coming</Badge>}{s.last_note && <Badge tone={tone}>{lab}</Badge>}</div>
        <div className="mt-1 text-13 text-slate-700"><span className="font-semibold text-indigo-700">This week · </span>{s.will}</div>
        {s.last_note && <div className="mt-1 flex items-start gap-1.5 text-12.5 text-slate-600"><Icon size={14} className={`mt-0.5 shrink-0 ${TONE[tone]}`} /><span className="min-w-0 break-words">{linkify(s.last_note)}</span></div>}
        <details className="mt-1"><summary className="cursor-pointer text-12 text-slate-500 hover:text-slate-700">What this step does</summary><p className="mt-1 max-w-3xl text-12.5 text-slate-600">{s.why}</p></details>
      </div>
      <div className="col-start-2 flex items-center gap-2 lg:col-start-3 lg:self-start">
        <Button size="sm" icon={FlaskConical} disabled={running || s.mode === 'never'} title="Run only this step now and watch it" onClick={() => test(s.key)}>Test</Button>
        <Select value={s.mode} disabled={busy === s.key} onChange={e => save({ policy: { [s.key]: e.target.value } }, s.key)} aria-label={s.label} className="h-9 w-40 rounded-lg border border-slate-300 bg-white px-2.5 text-13">
          {s.modes.map(m => <option key={m} value={m}>{MODE[m]}</option>)}
        </Select>
      </div>
    </li>
  );
}

function Attention({ ov }) {
  const w = ov.waiting; const items = [
    ['keywords', 'keyword suggestions', '/keyword-management'], ['website_changes', 'website changes to apply', null], ['social_posts', 'social posts to approve', null]].filter(([k]) => w[k] > 0);
  if (!items.length && !ov.critical.length && !ov.problems.length) return null;
  return (
    <Card title="Needs attention" subtitle="Only what the agent cannot or should not decide alone.">
      <div className="space-y-3">
        {items.length > 0 && <div className="flex flex-wrap gap-2">{items.map(([k, lab, to]) => <Badge key={k} tone="amber">{w[k]} {lab}</Badge>)}</div>}
        {ov.critical.length > 0 && <div><div className="text-13 font-semibold text-slate-900">Critical problems found by the audit <Link to="/fix-plan/seo" className="ml-2 text-12.5 font-normal text-indigo-700 hover:underline">Open the Fix Plan</Link></div>
          <ul className="mt-1 space-y-1 text-13 text-slate-700">{ov.critical.map((c, i) => <li key={i} className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-red-600" /><span><b>{c.title}</b>{c.area ? <span className="text-slate-500"> · {c.area}</span> : null}</span></li>)}</ul></div>}
        {ov.problems.filter(p => !/autopilot is off/i.test(p.what)).length > 0 && <ul className="space-y-1 text-13 text-red-700">{ov.problems.filter(p => !/autopilot is off/i.test(p.what)).map((p, i) => <li key={i}>{p.what}{p.why ? `: ${String(p.why).slice(0, 160)}` : ''}</li>)}</ul>}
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

function GrowthWeb({ ov }) {
  const g = ov.growth_web || [];
  if (!g.length) return null;
  const mine = g.filter(x => x.who === 'agent').length;
  return (
    <Card title="Growth Plan: website tasks" subtitle={`${mine} of ${g.length} open tasks are done by the agent. The rest need a person, and the how-to is in the Growth Plan task.`}>
      <ul className="divide-y divide-slate-100">{g.map(x => (
        <li key={x.id} className="py-2 flex flex-wrap items-start gap-3 text-13">
          <Badge tone={x.who === 'agent' ? 'green' : x.who === 'both' ? 'blue' : 'amber'}>{x.who === 'agent' ? 'Agent' : x.who === 'both' ? 'Agent + you' : 'A person'}</Badge>
          <span className="min-w-0 flex-1 basis-60"><b className="text-slate-900">{x.title}</b><span className="block text-12.5 text-slate-500">{x.how}</span></span>
        </li>))}</ul>
    </Card>
  );
}

function AgentList({ ov }) {
  const mine = (ov.code_issues || []).filter(i => i.can_fix);
  if (!mine.length) return null;
  return (
    <Card title="Audit problems the agent fixes" subtitle={`${mine.length} problems from the website audit are fixed by the agent itself, in the site's code or through the page SEO plans.`}>
      <ul className="divide-y divide-slate-100">{mine.map(i => (
        <li key={i.code} className="py-2 flex flex-wrap items-start gap-3 text-13">
          <Badge tone={i.done ? 'green' : 'blue'}>{i.done ? 'Done' : 'Agent'}</Badge>
          <span className="min-w-0 flex-1 basis-60"><b className="text-slate-900">{i.title}</b><span className="block text-12.5 text-slate-500">{i.what}</span></span>
        </li>))}</ul>
    </Card>
  );
}

function CodeIssues({ ov }) {
  const items = (ov.code_issues || []).filter(i => !i.can_fix && i.code !== 'javascript_only');
  if (!items.length && !(ov.growth_web || []).length && !(ov.code_issues || []).some(i => i.can_fix)) return null;
  return (
    <>
    <AgentList ov={ov} />
    <GrowthWeb ov={ov} />
    {items.length > 0 && <Card title="Problems the agent cannot fix by itself" subtitle="Each one says why, and the exact files or addresses behind it, so whoever fixes it knows where to look.">
      <ul className="divide-y divide-slate-100">{items.map(i => (
        <li key={i.code} className="py-2.5">
          <div className="flex flex-wrap items-center gap-2 text-13.5 font-semibold text-slate-900">{i.title}<Badge tone={i.level === 'critical' ? 'red' : 'amber'}>{i.level}</Badge></div>
          <div className="text-12.5 text-slate-600 mt-0.5">{i.why_not}</div>
          {i.detail?.length > 0 && <ul className="mt-1 list-disc pl-5 text-12 text-slate-500 break-all">{i.detail.slice(0, 4).map((x, k) => <li key={k}>{x}</li>)}</ul>}
        </li>))}</ul>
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
  return <svg width="100" height="26" viewBox="0 0 100 26" role="img" aria-label="Position over the last days (higher is better)"><path d={d} fill="none" stroke="#4f46e5" strokeWidth="1.6" />{pts.map(p => <circle key={p.i} cx={x(p.i)} cy={y(p.v)} r="1.8" fill="#4f46e5" />)}</svg>;
}

const Chg = ({ v }) => v == null ? <span className="text-slate-400">–</span> : v === 0 ? <span className="text-slate-500">no change</span> : <span className={`inline-flex items-center gap-0.5 font-semibold ${v > 0 ? 'text-emerald-600' : 'text-red-600'}`}>{v > 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(v)}</span>;

function Rankings({ b }) {
  const r = useApi(`/businesses/${b.id}/seo-autopilot/rankings?days=30`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const refresh = async () => { setBusy(true); setMsg(''); try { const x = await api(`/businesses/${b.id}/seo-autopilot/rankings/refresh`, { method: 'POST' }); setMsg(`Read ${x.keyword_days} keyword days and ${x.page_days} page days, newest ${x.newest || 'none'}.`); r.reload(true); } catch (e) { setMsg(e.message); } finally { setBusy(false); } };
  const d = r.data;
  if (!d) return <Card title="Rankings"><SkList rows={4} avatar={false} /></Card>;
  const seen = d.keywords.filter(k => k.position != null).length;
  const top10 = d.keywords.filter(k => k.position != null && k.position <= 10).length;
  const avg = seen ? Math.round(10 * d.keywords.filter(k => k.position != null).reduce((a, k) => a + k.position, 0) / seen) / 10 : null;
  return (
    <div className="space-y-4">
      <Card title="Position tracking, day by day" subtitle={d.note}
        action={<div className="flex items-center gap-2">{msg && <span className="text-12 text-slate-500">{msg}</span>}<Button size="sm" busy={busy} onClick={refresh}>Read Search Console now</Button></div>}>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <Stat k="Keywords tracked" v={d.keywords.length} />
          <Stat k="With a position" v={seen} sub={seen ? null : 'none shown in Google yet'} tone={seen ? 'text-emerald-600' : 'text-slate-900'} />
          <Stat k="In the top 10" v={top10} />
          <Stat k="Average position" v={avg ?? 'not measured'} />
          <Stat k="Pages in Google" v={d.pages.length} sub={`newest day ${d.newest || 'none yet'}`} />
        </div>
        <p className="mt-3 text-12.5 text-slate-500">The agent reads Search Console every day by itself.</p>
      </Card>
      <Card title="Keywords" subtitle="Each tracked keyword and the page it is aimed at. “Not shown yet” means Google has not shown the site for that search, so there is no position to report.">
        <div className="overflow-x-auto"><table className="w-full text-13 min-w-[760px]">
          <thead><tr className={TH}><th className="py-2 pr-3">Keyword</th><th className="pr-3">Page</th><th className="pr-3">Position</th><th className="pr-3">Change</th><th className="pr-3">Best</th><th className="pr-3">Impr. (28d)</th><th>Last 30 days</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{d.keywords.map(k => (
            <tr key={k.keyword} className="hover:bg-slate-50"><td className="py-2.5 pr-3 font-medium text-slate-900">{k.keyword}</td><td className="pr-3 text-12.5 text-slate-600 break-all">{k.url ? new URL(k.url).pathname + new URL(k.url).search : 'not assigned'}</td>
              <td className="pr-3 tabular-nums"><Pos v={k.position} /></td><td className="pr-3"><Chg v={k.change} /></td><td className="pr-3 tabular-nums">{k.best ?? '–'}</td><td className="pr-3 tabular-nums">{k.impressions || 0}</td><td><Spark line={k.line} /></td></tr>))}</tbody>
        </table></div>
      </Card>
      <Card title="Pages" subtitle="How each page did in Google: its average position over all searches it appeared for, and the search that showed it most.">
        <div className="overflow-x-auto"><table className="w-full text-13 min-w-[820px]">
          <thead><tr className={TH}><th className="py-2 pr-3">Page</th><th className="pr-3">Position</th><th className="pr-3">Change</th><th className="pr-3">Clicks</th><th className="pr-3">Impr. (28d)</th><th className="pr-3">Top search</th><th className="pr-3">Keywords</th><th>Last 30 days</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{d.pages.map(p => (
            <tr key={p.url} className="hover:bg-slate-50"><td className="py-2.5 pr-3 font-medium text-slate-900 break-all">{p.path}</td><td className="pr-3"><Pos v={p.position} /></td><td className="pr-3"><Chg v={p.change} /></td><td className="pr-3 tabular-nums">{p.clicks}</td><td className="pr-3 tabular-nums">{p.impressions}</td><td className="pr-3 text-12.5 text-slate-600">{p.top_query}</td><td className="pr-3 tabular-nums">{p.keywords}</td><td><Spark line={p.line} /></td></tr>))}</tbody>
        </table></div>
        {!d.pages.length && <p className="text-13 text-slate-500">No page has been shown in Google yet.</p>}
      </Card>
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
      <ul className="divide-y divide-slate-100 text-13">{rows.map(r => (
        <li key={r.path} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)_auto]">
          <span className="col-span-2 w-fit max-w-full truncate rounded-md bg-slate-100 px-2 py-0.5 font-mono text-12 text-slate-700 sm:col-span-1">{r.path}</span>
          <span className="min-w-0"><b className="block text-slate-800">{r.title || 'No title yet'}</b><span className="block text-12.5 text-slate-500">Main keyword: {r.keyword || 'not set'}</span></span>
          <Badge tone={['applied', 'verified'].includes(r.on_site) ? 'green' : r.on_site === 'failed' ? 'red' : 'gray'}>{['applied', 'verified'].includes(r.on_site) ? 'On the page' : r.on_site === 'failed' ? 'Failed' : 'Planned'}</Badge>
        </li>))}</ul>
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
  const [toast, toastNode] = useToast();
  const d = o.data; const ov = ovr.data;
  const [live, setLive] = useState(null);
  const poll = useRef(null);
  useEffect(() => { if (ov && live === null) setLive(ov.live || { none: true }); }, [ov]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!live?.running) return undefined;
    poll.current = setInterval(async () => {
      try {
        const r = await api(`/businesses/${b.id}/seo-autopilot/live`);
        setLive(r.live || { none: true });
        if (!r.live?.running) { clearInterval(poll.current); o.reload(true); ovr.reload(true); }
      } catch { /* the next tick tries again */ }
    }, 2000);
    return () => clearInterval(poll.current);
  }, [live?.running]); // eslint-disable-line react-hooks/exhaustive-deps
  if (o.error || ovr.error) return <Card><ErrorNote>{(o.error || ovr.error).message}</ErrorNote></Card>;
  if (!d || !ov) return <SkList rows={5} />;
  const save = async (body, key) => {
    setBusy(key); setError('');
    try { o.setData(await api(`/businesses/${b.id}/seo-autopilot`, { method: 'PUT', body })); await ovr.reload(true); } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const startRun = async (only) => {
    setError('');
    try {
      const r = await api(`/businesses/${b.id}/seo-autopilot/run${only ? `?only=${only}` : ''}`, { method: 'POST' });
      if (!r.started) { toast(r.message || 'A run is already in progress'); }
      const l = await api(`/businesses/${b.id}/seo-autopilot/live`);
      setLive(l.live || { none: true }); setView('live');
    } catch (e) { setError(e.message); }
  };
  const runNow = () => startRun();
  const j = d.journey; const last = d.last_run;
  const auto = ov.phases.flatMap(p => p.steps).filter(s => s.mode === 'auto').length;
  const waiting = (ov.waiting.keywords || 0) + (ov.waiting.website_changes || 0) + (ov.waiting.social_posts || 0);
  let n = 0;
  return (
    <div className="space-y-4">
      <AgentStatus d={d} ov={ov} live={live} />
      <div className="rounded-xl bg-white ring-1 ring-slate-200 p-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex items-baseline justify-between gap-3"><span className="text-13 font-semibold text-slate-900">{j.stage}</span><span className="text-12.5 text-slate-500 tabular-nums">{j.done} of {j.total} journey steps</span></div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${Math.round(100 * j.done / Math.max(1, j.total))}%` }} /></div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" icon={Zap} busy={busy === 'full'} title="Switch on and set every action to Automatic" onClick={() => { if (window.confirm('Set every action to Automatic? It will then change the website and post on its own, without asking.')) save({ preset: 'full' }, 'full'); }}>Full automation</Button>
            <Button size="sm" icon={Power} busy={busy === 'enabled'} onClick={() => save({ enabled: !d.enabled }, 'enabled')}>{d.enabled ? 'Turn off' : 'Turn on'}</Button>
            <Button size="sm" variant="primary" icon={live?.running ? Loader2 : Play} disabled={!!live?.running} onClick={runNow}>{live?.running ? 'Running…' : 'Run it now'}</Button>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[['Automation', d.enabled ? 'On' : 'Off', d.enabled ? 'text-emerald-600' : 'text-slate-500'], ['Run on their own', `${auto} steps`, 'text-slate-900'], ['Waiting for you', `${waiting} item${waiting === 1 ? '' : 's'}`, waiting ? 'text-amber-600' : 'text-slate-900'], ['Next run', ov.next_run_at && d.enabled ? when(ov.next_run_at) : 'not scheduled', 'text-slate-900']].map(([k, v, c]) => (
            <div key={k} className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{k}</div><div className={`truncate text-14 font-semibold ${c}`}>{v}</div></div>))}
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>

      <Tabs label="SEO autopilot" className="!mb-0 overflow-x-auto whitespace-nowrap" value={view} onChange={setView} tabs={[{ id: 'live', label: 'Live' }, { id: 'plan', label: 'Weekly plan' }, { id: 'agent', label: 'The agent' }, { id: 'growth', label: 'Growth' }, { id: 'rank', label: 'Rankings' }, { id: 'fixes', label: 'Manual fixes', count: (ov.growth_web || []).filter(x => x.who !== 'agent').length + (ov.code_issues || []).filter(i => !i.can_fix && i.code !== 'javascript_only').length || undefined }, { id: 'site', label: 'Website changes', count: ov.waiting.website_changes || undefined }, { id: 'reach', label: 'Content & social' }, { id: 'history', label: 'History' }]} />

      {view === 'live' && <><LiveSteps live={live?.steps ? live : null} last={last} /><Attention ov={ov} /><LinkDrafts b={b} ov={ov} reload={() => ovr.reload(true)} /><Activity ov={ov} /></>}

      {view === 'plan' && <>
        <Attention ov={ov} />
        <LinkDrafts b={b} ov={ov} reload={() => ovr.reload(true)} />
        {ov.phases.map(p => (
          <Card key={p.id} title={p.title} subtitle={`${p.subtitle} · ${p.steps.filter(x => x.last_status === 'done').length} of ${p.steps.length} done in the last run`}>
            <ul className="divide-y divide-slate-100">{p.steps.map(s => <Step key={s.key} n={++n} s={s} busy={busy} save={save} test={startRun} running={!!live?.running} />)}</ul>
          </Card>))}
      </>}

      {view === 'agent' && <AgentTab b={b} reload={() => ovr.reload(true)} />}
      {view === 'rank' && <Rankings b={b} />}
      {view === 'growth' && <><Growth g={ov.growth} /><Attention ov={ov} /></>}
      {view === 'fixes' && <CodeIssues ov={ov} />}
      {view === 'site' && <SiteChangesPanel b={b} />}
      {view === 'reach' && <><PageSeo ov={ov} /><Plans ov={ov} /><SocialPanel b={b} /></>}
      {view === 'history' && <>
        <Card title="Last run" subtitle={last ? `${when(last.at)} · ${last.stage || ''}` : 'It has not run yet.'}>
          {!last ? <p className="text-13 text-slate-500">Press “Run it now”, or turn it on to run every week.</p> : (
            <ul className="divide-y divide-slate-100">
              {last.steps.map(s => { const [l, tone, Icon] = STATUS[s.status] || STATUS.skipped; return (
                <li key={s.action} className="py-2.5 flex flex-wrap items-start gap-3 text-13">
                  <Icon size={16} className={`mt-0.5 shrink-0 ${TONE[tone]}`} />
                  <span className="w-56 font-medium text-slate-900">{s.label}</span>
                  <Badge tone={tone}>{l}</Badge>
                  <span className="min-w-0 flex-1 basis-60 text-slate-600">{s.note}</span>
                </li>); })}
            </ul>)}
        </Card>
        {d.runs.length > 1 && <Card title="Earlier runs">
          <ul className="space-y-1 text-13 text-slate-600">{d.runs.slice(1).map(r => <li key={r.at}>{when(r.at)}: {r.steps.filter(s => s.status === 'done').map(s => s.label).join(', ') || 'nothing needed doing'}{r.steps.some(s => s.status === 'failed') ? ' · something failed' : ''}</li>)}</ul>
        </Card>}
        <Card title="Weekly review email" subtitle="Every week the software emails the review of this project (what was done, what waits, what failed, what moved) to these addresses.">
          <div className="flex flex-wrap items-center gap-2">
            <input defaultValue={(d.digest_to || []).join(', ')} onBlur={e => save({ digest_to: e.target.value.split(/[,\s]+/).filter(Boolean) }, 'digest')} placeholder="operator@example.com, owner@example.com" aria-label="Weekly review recipients" className="h-9 w-96 max-w-full rounded-lg border border-slate-300 bg-white px-3 text-13" />
            <span className="text-12 text-slate-500">Saved when you leave the box. See all projects on <Link className="text-indigo-700 hover:underline" to="/weekly-review">Weekly Review</Link>.</span>
          </div>
        </Card>
      </>}
      {toastNode}
    </div>
  );
}

export default function SeoAutopilotPage() {
  return <SeoShell title="SEO Autopilot" subtitle="Every week the agent audits the site, fixes what is critical, researches, updates the pages and reports. Here is the plan, what it did and how the site is growing.">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
