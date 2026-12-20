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
        <b className="text-14 text-indigo-900">The agent is working now</b><span className="text-13 text-indigo-800">{cur ? <>Step {finished + 1} of {active.length}: <b>{cur.label}</b></> : 'Starting'}</span><span className="flex-1" /><span className="text-12.5 text-indigo-700">started {ago(lv.started)}</span></div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-indigo-100"><div className="h-full rounded-full bg-indigo-600 transition-all" style={{ width: `${Math.round(100 * finished / Math.max(1, active.length))}%` }} /></div>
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
          <li key={x.action} className={`flex items-start gap-3 rounded-lg px-2 py-1.5 text-13 ${x.status === 'running' ? 'bg-indigo-50' : ''}`}>
            <Icon size={16} className={`mt-0.5 shrink-0 ${cls}`} />
            <span className="w-6 text-slate-400">{i + 1}</span>
            <span className={`w-64 font-medium ${x.status === 'waiting' || x.status === 'off' ? 'text-slate-400' : 'text-slate-900'}`}>{x.label}</span>
            <span className="min-w-0 flex-1 text-slate-600">{x.status === 'running' ? 'Working on it…' : x.status === 'off' ? 'Switched off' : x.status === 'waiting' ? 'Waiting' : linkify(x.note)}</span>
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
    <li className="py-3 flex flex-wrap items-start gap-3">
      <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-12 font-bold text-slate-600">{n}</span>
      <div className="min-w-0 flex-1 basis-72">
        <div className="text-14 font-semibold text-slate-900 flex flex-wrap items-center gap-2">{s.label}{!s.live && <Badge tone="amber">Coming</Badge>}</div>
        <div className="text-13 text-indigo-800 mt-0.5"><b>This week:</b> {s.will}</div>
        {s.last_note && <div className="text-12.5 text-slate-600 mt-0.5 flex items-start gap-1.5"><Icon size={14} className={`mt-0.5 shrink-0 ${TONE[tone]}`} /><span><b>{lab}:</b> {linkify(s.last_note)}</span></div>}
        <details className="mt-1"><summary className="cursor-pointer text-12 text-slate-500">What this step does</summary><p className="mt-1 text-12.5 text-slate-600">{s.why}</p></details>
      </div>
      <Button size="sm" icon={FlaskConical} disabled={running || s.mode === 'never'} title="Run only this step now and watch it" onClick={() => test(s.key)}>Test</Button>
      <Select value={s.mode} disabled={busy === s.key} onChange={e => save({ policy: { [s.key]: e.target.value } }, s.key)} aria-label={s.label} className="h-9 w-40 rounded-lg border border-slate-300 bg-white px-2.5 text-13">
        {s.modes.map(m => <option key={m} value={m}>{MODE[m]}</option>)}
      </Select>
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
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-1 basis-80 items-center gap-3"><div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.round(100 * j.done / Math.max(1, j.total))}%` }} /></div><span className="text-12.5 text-slate-600">{j.stage}: {j.done} of {j.total} journey steps done · {auto} steps run on their own · {waiting} item{waiting === 1 ? '' : 's'} wait for you</span></div>
        <Button size="sm" icon={Zap} busy={busy === 'full'} title="Switch on and set every action to Automatic" onClick={() => { if (window.confirm('Set every action to Automatic? It will then change the website and post on its own, without asking.')) save({ preset: 'full' }, 'full'); }}>Full automation</Button>
        <Button size="sm" icon={Power} busy={busy === 'enabled'} onClick={() => save({ enabled: !d.enabled }, 'enabled')}>{d.enabled ? 'Turn off' : 'Turn on'}</Button>
        <Button size="sm" variant="primary" icon={live?.running ? Loader2 : Play} disabled={!!live?.running} onClick={runNow}>{live?.running ? 'Running…' : 'Run it now'}</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>

      <Tabs label="SEO autopilot" className="!mb-0" value={view} onChange={setView} tabs={[{ id: 'live', label: 'Live activity' }, { id: 'plan', label: 'This week’s plan' }, { id: 'growth', label: 'Growth' }, { id: 'site', label: 'Website changes', count: ov.waiting.website_changes || undefined }, { id: 'reach', label: 'Content and social' }, { id: 'history', label: 'History and settings' }]} />

      {view === 'live' && <><LiveSteps live={live?.steps ? live : null} last={last} /><Attention ov={ov} /><LinkDrafts b={b} ov={ov} reload={() => ovr.reload(true)} /><Activity ov={ov} /></>}

      {view === 'plan' && <>
        <Attention ov={ov} />
        <LinkDrafts b={b} ov={ov} reload={() => ovr.reload(true)} />
        {ov.phases.map(p => (
          <Card key={p.id} title={p.title} subtitle={p.subtitle}>
            <ul className="divide-y divide-slate-100">{p.steps.map(s => <Step key={s.key} n={++n} s={s} busy={busy} save={save} test={startRun} running={!!live?.running} />)}</ul>
          </Card>))}
      </>}

      {view === 'growth' && <><Growth g={ov.growth} /><Attention ov={ov} /></>}
      {view === 'site' && <SiteChangesPanel b={b} />}
      {view === 'reach' && <><Plans ov={ov} /><SocialPanel b={b} /></>}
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
