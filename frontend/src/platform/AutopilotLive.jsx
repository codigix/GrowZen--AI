import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from './seoApi';
import { BarChart3, ListChecks, FileText, Bot, CheckCircle2, AlertTriangle, MinusCircle, Loader2, CircleDashed, Zap, Power, Play, Rocket, Terminal, Wrench, Sparkles, ChevronRight, Square, RotateCcw, SkipForward } from 'lucide-react';

/**
 * The look of "an AI doing the work for you": a hero with the agent and what it is doing right now, a pipeline that lights up step by step,
 * a console that writes the agent's own log lines as they arrive, and a feed of every change it made. All figures and lines are the run's real data.
 */

const CSS = `
@keyframes ap-orbit { to { transform: rotate(360deg); } }
@keyframes ap-orbit-rev { to { transform: rotate(-360deg); } }
@keyframes ap-glow { 0%,100% { box-shadow: 0 0 0 0 rgba(99,102,241,.55), 0 0 18px 2px rgba(99,102,241,.25); } 50% { box-shadow: 0 0 0 7px rgba(99,102,241,0), 0 0 30px 6px rgba(99,102,241,.45); } }
@keyframes ap-float { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(18px,-14px) scale(1.08); } }
@keyframes ap-shimmer { 0% { background-position: -200% 0; } 100% { background-position: 200% 0; } }
@keyframes ap-flow { to { background-position: 40px 0; } }
@keyframes ap-pop { 0% { transform: scale(.4); opacity: 0; } 60% { transform: scale(1.25); opacity: 1; } 100% { transform: scale(1); } }
@keyframes ap-slide { from { transform: translateY(-10px); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes ap-blink { 50% { opacity: 0; } }
@keyframes ap-dots { 0% { content: ''; } 25% { content: '.'; } 50% { content: '..'; } 75% { content: '...'; } }
@keyframes ap-scan { 0% { transform: translateY(-100%); } 100% { transform: translateY(100%); } }
@keyframes ap-burst { 0% { transform: scale(.2); opacity: .9; } 100% { transform: scale(2.4); opacity: 0; } }
.ap-orbit { animation: ap-orbit 9s linear infinite; }
.ap-orbit-2 { animation: ap-orbit-rev 6s linear infinite; }
.ap-glow { animation: ap-glow 2s ease-in-out infinite; }
.ap-float { animation: ap-float 9s ease-in-out infinite; }
.ap-shimmer { background-image: linear-gradient(90deg, transparent, rgba(255,255,255,.55), transparent); background-size: 200% 100%; animation: ap-shimmer 1.6s linear infinite; }
.ap-flow { background-image: repeating-linear-gradient(90deg, rgba(99,102,241,.85) 0 10px, transparent 10px 20px); animation: ap-flow .8s linear infinite; }
.ap-pop { animation: ap-pop .45s ease-out both; }
.ap-slide { animation: ap-slide .4s ease-out both; }
.ap-cursor { animation: ap-blink 1s steps(1) infinite; }
.ap-dots::after { content: ''; animation: ap-dots 1.4s steps(1) infinite; }
.ap-scan::after { content: ''; position: absolute; inset: 0; background: linear-gradient(transparent, rgba(129,140,248,.10), transparent); animation: ap-scan 3.2s linear infinite; pointer-events: none; }
.ap-burst { animation: ap-burst 1.2s ease-out infinite; }
@media (prefers-reduced-motion: reduce) { .ap-orbit,.ap-orbit-2,.ap-glow,.ap-float,.ap-shimmer,.ap-flow,.ap-pop,.ap-slide,.ap-cursor,.ap-dots::after,.ap-scan::after,.ap-burst { animation: none !important; } }
`;

export const AutopilotStyles = () => <style>{CSS}</style>;

const hhmmss = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); };
const clock = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); };
const rel = (iso) => { const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000); if (Number.isNaN(m)) return ''; if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; if (m < 1440) return `${Math.round(m / 60)} h ago`; return `${Math.round(m / 1440)} d ago`; };

/** A number that counts up to its new value. */
export function CountUp({ value }) {
  const [shown, setShown] = useState(typeof value === 'number' ? 0 : value);
  const from = useRef(0);
  useEffect(() => {
    if (typeof value !== 'number') { setShown(value); return undefined; }
    const start = performance.now(), a = from.current, dur = 800;
    let raf;
    const step = (t) => { const k = Math.min(1, (t - start) / dur); setShown(Math.round(a + (value - a) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); else from.current = value; };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{shown}</>;
}

/** Text that is written letter by letter, then stays. */
function Typed({ text, speed = 14, className = '' }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    const t = String(text || '');
    if (!t) return undefined;
    const id = setInterval(() => setN(x => { if (x >= t.length) { clearInterval(id); return x; } return x + Math.max(1, Math.round(t.length / 90)); }), speed);
    return () => clearInterval(id);
  }, [text, speed]);
  const t = String(text || '');
  return <span className={className}>{t.slice(0, n)}{n < t.length && <span className="ap-cursor">▌</span>}</span>;
}

const STEP_ICON = { waiting: [CircleDashed, 'text-slate-500'], running: [Loader2, 'text-indigo-300 animate-spin'], done: [CheckCircle2, 'text-emerald-400'], skipped: [MinusCircle, 'text-slate-500'], failed: [AlertTriangle, 'text-red-400'], stopped: [Square, 'text-amber-400'], off: [MinusCircle, 'text-slate-600'] };
const DID = ['code_fixes', 'website_changes', 'page_copy', 'blog_publish'];

/** The agent: avatar with rings, what it works on right now (typed), a moving progress line and four live counters. */
export function AgentHero({ b, d, ov, live, last, busy, onFull, onToggle, onRun, onStop, onResume, paused, short }) {
  const steps = live?.steps || [];
  const active = steps.filter(x => x.status !== 'off');
  const finished = active.filter(x => ['done', 'skipped', 'failed'].includes(x.status)).length;
  const running = !!live?.running;
  const cur = steps.find(x => x.status === 'running');
  const next = steps.find(x => x.status === 'waiting');
  const line = cur?.log?.length ? cur.log[cur.log.length - 1].text : (cur ? 'Working on it' : next ? `Getting ready for ${short[next.action] || next.label}` : '');
  const pct = running ? Math.round(100 * finished / Math.max(1, active.length)) : 100;
  const runSteps = running ? steps : (last?.steps || []);
  const shipped = runSteps.filter(x => DID.includes(x.action) && x.status === 'done').reduce((n, x) => n + (Number(x.count) || 1), 0);
  const doneSteps = runSteps.filter(x => x.status === 'done').length;
  const fixed = (ov.growth_fixed?.fixed || []).length;
  const indexed = ov.growth?.now?.indexed_pages;
  const mood = !d.enabled ? 'off' : running ? 'run' : 'idle';
  const j = d.journey;
  return (
    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-5 text-white shadow-lg ring-1 ring-white/10 sm:p-6">
      <div className="pointer-events-none absolute -left-10 -top-16 h-56 w-56 rounded-full bg-indigo-500/30 blur-3xl ap-float" />
      <div className="pointer-events-none absolute -bottom-20 right-10 h-64 w-64 rounded-full bg-fuchsia-500/20 blur-3xl ap-float" style={{ animationDelay: '-4s' }} />
      <div className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '32px 32px' }} />
      <div className="relative flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="relative flex h-20 w-20 shrink-0 items-center justify-center">
          {mood === 'run' && <span className="absolute inset-0 rounded-full bg-indigo-400/40 ap-burst" />}
          <span className={`absolute inset-0 rounded-full border border-dashed ${mood === 'off' ? 'border-slate-600' : 'border-indigo-300/70 ap-orbit'}`} />
          <span className={`absolute inset-2.5 rounded-full border ${mood === 'off' ? 'border-slate-700' : 'border-fuchsia-300/60 ap-orbit-2'}`} />
          {mood !== 'off' && <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-indigo-300 shadow-[0_0_10px_#a5b4fc] ap-orbit" style={{ transformOrigin: '50% 40px' }} />}
          <span className={`relative flex h-12 w-12 items-center justify-center rounded-full ${mood === 'off' ? 'bg-slate-700' : 'bg-gradient-to-br from-indigo-500 to-fuchsia-500'} ${mood === 'run' ? 'ap-glow' : ''}`}><Bot size={24} /></span>
        </div>
        <div className="min-w-0 flex-1 basis-72">
          <div className="flex flex-wrap items-center gap-2 text-12 font-semibold uppercase tracking-widest text-indigo-200/90">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 ${mood === 'run' ? 'bg-emerald-400/15 text-emerald-300' : mood === 'idle' ? 'bg-indigo-400/15 text-indigo-200' : 'bg-slate-600/40 text-slate-300'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${mood === 'run' ? 'bg-emerald-400 animate-pulse' : mood === 'idle' ? 'bg-indigo-300' : 'bg-slate-400'}`} />{mood === 'run' ? (live?.stopping ? 'Stopping' : 'Working now') : paused ? 'Stopped' : mood === 'idle' ? 'Standing by' : 'Switched off'}
            </span>
            <span className="normal-case tracking-normal text-indigo-200/70">for {b.name}</span>
          </div>
          <h2 className="mt-1.5 text-22 font-bold leading-tight sm:text-24">
            {mood === 'run' ? <>{cur ? (short[cur.action] || cur.label) : (next ? `Next: ${short[next.action] || next.label}` : 'Finishing up')}<span className="ap-dots" /></> : mood === 'idle' ? 'Watching the site and ready for the next run' : 'The agent is off: nothing runs on its own'}
          </h2>
          <p className="mt-1 min-h-[1.5rem] text-14 text-indigo-100/85">
            {mood === 'run' ? <Typed text={line} /> : mood === 'idle' ? (ov.next_run_at ? <>Next run <b className="text-white">{clock(ov.next_run_at)}</b>{last?.at ? <> · last run {rel(last.at)}</> : null}</> : 'No run is scheduled.') : 'Turn it on and it works every day on its own.'}
          </p>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
            <div className="relative h-full rounded-full bg-gradient-to-r from-indigo-400 via-fuchsia-400 to-indigo-400 transition-all duration-700" style={{ width: `${pct}%` }}>{running && <span className="absolute inset-0 ap-shimmer" />}</div>
          </div>
          <div className="mt-1 flex justify-between text-12 text-indigo-200/70"><span>{running ? `Step ${Math.min(finished + 1, active.length)} of ${active.length}` : `${j.stage}`}</span><span>{running ? `${pct}%` : `${j.done} of ${j.total} journey steps`}</span></div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onFull} disabled={busy === 'full'} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-13 font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/20 disabled:opacity-60"><Zap size={15} />Full automation</button>
          <button type="button" onClick={onToggle} disabled={busy === 'enabled'} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white/10 px-3 text-13 font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/20 disabled:opacity-60"><Power size={15} />{d.enabled ? 'Turn off' : 'Turn on'}</button>
          {running && <button type="button" onClick={onStop} disabled={busy === 'stop'} title="Stop every step now. What is already done stays; you can restart from the same place." className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-red-500 px-4 text-13 font-bold text-white shadow-lg shadow-red-900/40 transition hover:bg-red-400 disabled:opacity-70">{live?.stopping ? <Loader2 size={15} className="animate-spin" /> : <Square size={15} />}{live?.stopping ? 'Stopping…' : 'Stop automation'}</button>}
          {!running && paused && <button type="button" onClick={onResume} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-500 px-4 text-13 font-bold text-white shadow-lg shadow-emerald-900/40 transition hover:bg-emerald-400"><RotateCcw size={15} />Restart from {paused.label}</button>}
          <button type="button" onClick={onRun} disabled={running} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-indigo-500 to-fuchsia-500 px-4 text-13 font-bold text-white shadow-lg shadow-indigo-900/40 transition hover:brightness-110 disabled:opacity-70">{running ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}{running ? 'Running' : paused ? 'Start over' : 'Run it now'}</button>
        </div>
      </div>
      {!running && paused && (
        <div className="relative mt-4 rounded-xl bg-amber-400/10 px-4 py-3 text-13 text-amber-100 ring-1 ring-amber-300/30">
          <div className="flex flex-wrap items-center gap-2"><Square size={14} className="text-amber-300" /><b className="text-white">Stopped at step {paused.number} of {paused.total}: {paused.label}</b><span className="text-amber-200/80">{paused.by ? `by ${paused.by}` : 'by the server'} · {rel(paused.at)}</span></div>
          <p className="mt-1 text-amber-100/85">{paused.why} {paused.done.length} step{paused.done.length === 1 ? '' : 's'} done before it, {paused.left.length} not finished. Restart goes on from “{paused.label}” and does not repeat the finished steps; “Start over” runs everything again. Nothing that was already changed is undone.</p>
        </div>)}
      <div className="relative mt-5 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[['Steps done', doneSteps, running ? 'in this run' : 'in the last run', Sparkles], ['Changes shipped', shipped, 'to the live site', Rocket], ['Problems fixed', fixed, 'in 14 days, verified live', Wrench], ['Pages in Google', typeof indexed === 'number' ? indexed : '–', 'indexed now', Terminal]].map(([k, v, sub, Icon]) => (
          <div key={k} className="group rounded-xl bg-white/[0.06] px-3.5 py-3 ring-1 ring-white/10 backdrop-blur transition hover:bg-white/[0.1]">
            <div className="flex items-center justify-between text-11.5 font-semibold uppercase tracking-wide text-indigo-200/80">{k}<Icon size={14} className="text-indigo-300/70 transition group-hover:rotate-12" /></div>
            <div className="mt-0.5 text-28 font-bold tabular-nums"><CountUp value={v} /></div>
            <div className="text-12 text-indigo-200/60">{sub}</div>
          </div>))}
      </div>
    </div>
  );
}

/** The six phases as a lane: a moving line joins them, the working phase glows, each step pops when it finishes. */
const ISSUE_STATE = {
  solving: ['Solving now', 'bg-indigo-600 text-white'],
  queued: ['Next in line for the agent', 'bg-sky-100 text-sky-800'],
  you: ['Needs you', 'bg-amber-100 text-amber-800'],
  fixed: ['Fixed', 'bg-emerald-100 text-emerald-800'],
};

/** The monitor: every critical and serious problem of the site and where it stands (being solved now, next in line for the agent, waiting for you, fixed). Refreshes by itself. */
export function IssueBoard({ b, running }) {
  const r = useApi(`/businesses/${b.id}/seo-autopilot/work`);
  const [all, setAll] = useState(false);
  useEffect(() => { const t = setInterval(() => r.reload(true), running ? 6000 : 20000); return () => clearInterval(t); }, [running, b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = r.data;
  if (r.error) return null;
  if (!d) return <div className="h-24 animate-pulse rounded-2xl bg-slate-100" />;
  if (!d.items.length) return null;
  const list = all ? d.items : d.items.slice(0, 10);
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-14 text-slate-900">Issue board: {d.counts.fixed || 0} of {d.items.length} solved, {d.items.length - (d.counts.fixed || 0)} remaining</b>
        {Object.entries(ISSUE_STATE).map(([k, [label, cls]]) => <span key={k} className={`rounded-full px-2 py-0.5 text-12 font-semibold ${cls}`}>{d.counts[k] || 0} {label.toLowerCase()}</span>)}
        {d.next_turn && !d.running && <span className="ml-auto text-12.5 text-slate-500">Its next turn: {clock(d.next_turn)}</span>}
      </div>
      <p className="mt-1 text-12.5 text-slate-500">The agent works through these by itself, all day and night, and keeps going one run after another until every problem it can fix is solved. “Remaining” includes {d.counts.you || 0} that only you can fix (hosting, content, settings).</p>
      <ul className="mt-2 divide-y divide-slate-100">
        {list.map(x => { const [label, cls] = ISSUE_STATE[x.state]; return (
          <li key={x.code} className="flex flex-wrap items-center gap-2 py-1.5 text-13">
            <span className={`shrink-0 rounded px-1.5 py-0.5 text-11 font-bold uppercase ${cls}`}>{x.state === 'solving' ? <><Loader2 size={11} className="mr-1 inline animate-spin" />{label}</> : label}</span>
            <span className={`min-w-0 flex-1 ${x.state === 'fixed' ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{x.title}{x.pages ? <span className="text-slate-400"> · {x.pages} pages</span> : null}</span>
            <span className={`shrink-0 text-11 font-semibold uppercase ${x.level === 'critical' ? 'text-red-600' : 'text-amber-600'}`}>{x.level}</span>
            {x.state === 'you' && x.why_not && <span className="w-full pl-1 text-12 text-slate-500">{String(x.why_not).slice(0, 180)}</span>}
            {x.state !== 'you' && x.what && <span className="w-full pl-1 text-12 text-slate-500">{x.what}</span>}
          </li>); })}
      </ul>
      {d.items.length > 10 && <button type="button" onClick={() => setAll(v => !v)} className="mt-1 cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">{all ? 'Show fewer' : `Show all ${d.items.length}`}</button>}
    </div>);
}

/** What the agent does right now, in plain words, with the controls: skip the step that is running or one that is coming, or stop everything. */
export function LiveControl({ live, last, short, busy, onStop, onSkip, enabled, nextRun, paused }) {
  const [now, setNow] = useState(Date.now());
  const running = !!live?.running;
  useEffect(() => { if (!running) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [running]);
  const steps = live?.steps || [];
  const asked = new Set(live?.skip_asked || []);
  const cur = steps.find(x => x.status === 'running');
  const next = steps.filter(x => x.status === 'waiting');
  const done = steps.filter(x => ['done', 'skipped', 'failed'].includes(x.status));
  const secs = cur?.started ? Math.max(0, Math.round((now - new Date(cur.started).getTime()) / 1000)) : 0;
  const mmss = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  const name = (x) => short[x.action] || x.label;
  if (!running) return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex items-center gap-2 text-14 font-semibold text-slate-900"><span className={`h-2 w-2 rounded-full ${enabled && !paused ? 'bg-emerald-400' : 'bg-slate-300'}`} />{!enabled ? 'Automation is switched off: the agent will not start by itself' : paused ? 'The agent was stopped: it will not start by itself until you restart it' : 'Waiting for its next run: nothing is being changed on your website right now'}</div>
      <p className="mt-1 text-13 text-slate-600">{last?.at ? `Its last run finished ${rel(last.at)}.` : 'It has not run yet.'}{' '}
        {enabled && !paused ? <>It starts by itself, you do not have to press anything: {nextRun ? <b>its next turn is {clock(nextRun)}</b> : 'its next turn is scheduled'}. While problems remain that it can fix, it runs again straight away and keeps going until they are solved (if a run solves nothing, it waits 30 minutes before trying again). When nothing is left it looks again every 3 hours. Blog posts follow the posting calendar: each is written the day before and published on its day. A new critical problem found by an audit starts a run at once. “Run it now” is only for you to check the project’s status sooner; the agent does not need it. The Issue board below shows how many are solved and how many remain.</> : 'Press “Run it now” or “Restart” above to start it.'} While a run is going, this box shows each task and lets you skip one or stop everything.</p>
    </div>);
  return (
    <div className="rounded-2xl bg-white p-4 ring-2 ring-indigo-200">
      <div className="flex flex-wrap items-center gap-2">
        <span className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" /></span>
        <b className="text-14 text-slate-900">{live?.stopping ? 'Stopping…' : 'The agent is working now'}</b>
        <span className="text-12.5 text-slate-500">{done.length} of {steps.filter(x => x.status !== 'off').length} tasks finished in this run</span>
        <button type="button" onClick={onStop} disabled={busy === 'stop'} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-12.5 font-bold text-white hover:bg-red-500 disabled:opacity-60"><Square size={13} />Stop everything</button>
      </div>
      {cur && (
        <div className="mt-3 rounded-xl bg-indigo-50 p-3 ring-1 ring-indigo-100">
          <div className="flex flex-wrap items-center gap-2">
            <Loader2 size={15} className="animate-spin text-indigo-600" />
            <b className="text-14 text-indigo-950">Doing now: {cur.label}</b>
            <span className="rounded bg-white px-1.5 py-0.5 text-12 tabular-nums text-indigo-700 ring-1 ring-indigo-100">{mmss}</span>
            {asked.has(cur.action)
              ? <span className="ml-auto text-12.5 font-semibold text-amber-700">Skipping… it ends at its next safe point</span>
              : <button type="button" onClick={() => onSkip(cur.action)} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-12.5 font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50"><SkipForward size={13} />Skip this task</button>}
          </div>
          <ul className="mt-2 space-y-0.5 text-13 text-indigo-900">
            {(cur.log?.length ? cur.log.slice(-4) : [{ text: 'Starting…' }]).map((l, i, a) => <li key={i} className={i === a.length - 1 ? 'font-semibold' : 'text-indigo-800/70'}>{l.at ? <span className="mr-1.5 text-indigo-400">{new Date(l.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}</span> : null}{l.text}</li>)}
          </ul>
          <p className="mt-2 text-12 text-indigo-800/70">A skipped or stopped task keeps whatever it already did. Changes on the website can be undone from the Website changes list.</p>
        </div>)}
      {next.length > 0 && (
        <div className="mt-3">
          <div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Coming next</div>
          <ul className="mt-1 divide-y divide-slate-100">
            {next.slice(0, 6).map(x => (
              <li key={x.action} className="flex items-center gap-2 py-1.5 text-13">
                <CircleDashed size={14} className="shrink-0 text-slate-400" />
                <span className={asked.has(x.action) ? 'text-slate-400 line-through' : 'text-slate-800'}>{name(x)}</span>
                {asked.has(x.action)
                  ? <span className="ml-auto text-12 font-semibold text-amber-700">Will be skipped</span>
                  : <button type="button" onClick={() => onSkip(x.action)} className="ml-auto text-12.5 font-semibold text-slate-500 hover:text-red-600">Skip</button>}
              </li>))}
          </ul>
          {next.length > 6 && <div className="pt-1 text-12 text-slate-500">and {next.length - 6} more after those.</div>}
        </div>)}
      {done.length > 0 && (
        <details className="mt-3 text-13">
          <summary className="cursor-pointer text-12.5 font-semibold text-slate-600">Done in this run ({done.length})</summary>
          <ul className="mt-1 space-y-1">{done.map(x => <li key={x.action} className="text-slate-600"><b className="font-medium text-slate-800">{name(x)}</b>: {String(x.note || x.status).slice(0, 200)}</li>)}</ul>
        </details>)}
    </div>);
}

export function AgentLane({ ov, live, last, short, PH }) {
  const cur = {};
  (live?.steps?.length ? live.steps : (last?.steps || [])).forEach(x => { cur[x.action] = x; });
  const state = (st) => { const x = cur[st.key]; const k = x?.status || (st.last_status === 'done' ? 'done' : st.last_status === 'skipped' ? 'skipped' : st.last_status === 'failed' ? 'failed' : 'waiting'); return { k, x }; };
  return (
    <div className="rounded-2xl bg-slate-950 p-4 ring-1 ring-white/10 sm:p-5">
      <div className="mb-3 flex items-center justify-between"><div className="text-14 font-semibold text-white">The routine, step by step</div><div className="text-12 text-slate-400">{live?.running ? 'The glowing step is running now' : 'Runs by itself every day'}</div></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6">
        {ov.phases.map((ph, pi) => {
          const [n, name] = PH[ph.id] || ['', ph.title];
          const sts = ph.steps.map(state);
          const done = sts.filter(x => ['done', 'skipped'].includes(x.k)).length;
          const act = sts.some(x => x.k === 'running');
          const all = ph.steps.length;
          const R = 15, C = 2 * Math.PI * R;
          return (
            <div key={ph.id} className="relative">
              {pi < ov.phases.length - 1 && <span className="pointer-events-none absolute -right-3 top-6 z-10 hidden h-0.5 w-3 2xl:block"><span className={`block h-full w-full ${act ? 'ap-flow' : 'bg-white/10'}`} /></span>}
              <div className={`h-full rounded-xl p-3 ring-1 transition ${act ? 'bg-indigo-500/10 ring-indigo-400/60 ap-glow' : done === all ? 'bg-emerald-500/[0.06] ring-emerald-400/20' : 'bg-white/[0.04] ring-white/10'}`}>
                <div className="mb-2 flex items-center gap-2.5">
                  <svg width="38" height="38" viewBox="0 0 38 38" className="shrink-0 -rotate-90"><circle cx="19" cy="19" r={R} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth="3.5" /><circle cx="19" cy="19" r={R} fill="none" stroke={act ? '#818cf8' : '#34d399'} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - done / Math.max(1, all))} style={{ transition: 'stroke-dashoffset .8s ease' }} /><text x="19" y="19" textAnchor="middle" dominantBaseline="central" transform="rotate(90 19 19)" fontSize="11" fontWeight="700" fill="#fff">{n}</text></svg>
                  <div className="min-w-0"><div className="truncate text-13 font-semibold text-white">{name}</div><div className="text-11.5 tabular-nums text-slate-400">{done} of {all} done</div></div>
                </div>
                <ul className="space-y-0.5">
                  {ph.steps.map((st, i) => {
                    const { k, x } = sts[i]; const [Icon, cls] = STEP_ICON[k] || STEP_ICON.waiting;
                    const text = x?.log?.length ? x.log[x.log.length - 1].text : x?.note;
                    return (
                      <li key={st.key} title={String(text || st.will || '')} className={`flex items-center gap-1.5 rounded-md px-1.5 py-1 text-12.5 transition ${k === 'running' ? 'bg-indigo-500/25 font-semibold text-white' : k === 'failed' ? 'bg-red-500/15 text-red-200' : k === 'waiting' ? 'text-slate-500' : 'text-slate-200'}`}>
                        <Icon size={13} className={`shrink-0 ${cls} ${k === 'done' ? 'ap-pop' : ''}`} />
                        <span className="min-w-0 flex-1 truncate">{short[st.key] || st.label}</span>
                        {k === 'running' && <span className="shrink-0 rounded bg-indigo-500 px-1.5 py-0.5 text-10.5 font-bold uppercase text-white">Now</span>}
                      </li>);
                  })}
                </ul>
              </div>
            </div>);
        })}
      </div>
    </div>
  );
}

/** The agent's own words: every log line it writes, newest at the bottom, the latest typed out, scrolling by itself. */
export function AgentConsole({ live, last, ov, short }) {
  const lines = useMemo(() => {
    const out = [];
    const steps = live?.steps?.length ? live.steps : null;
    if (steps) {
      steps.forEach(s => {
        (s.log || []).forEach(l => out.push({ at: l.at, tag: short[s.action] || s.label, text: l.text, tone: 'info' }));
        if (['done', 'failed', 'skipped'].includes(s.status) && s.note) out.push({ at: s.finished_at || s.at || live.updated, tag: short[s.action] || s.label, text: s.note, tone: s.status });
      });
    } else if (last?.steps) {
      last.steps.filter(s => s.status !== 'coming').forEach(s => out.push({ at: last.at, tag: short[s.action] || s.label, text: s.note || s.status, tone: s.status }));
    }
    return out.slice(-80);
  }, [live, last, short]);
  const box = useRef(null);
  useEffect(() => { if (box.current) box.current.scrollTop = box.current.scrollHeight; }, [lines.length]);
  const running = !!live?.running;
  const tones = { info: 'text-indigo-200', done: 'text-emerald-300', failed: 'text-red-300', skipped: 'text-slate-500' };
  return (
    <div className="overflow-hidden rounded-2xl bg-slate-950 ring-1 ring-white/10">
      <div className="flex items-center gap-2 border-b border-white/10 bg-white/[0.03] px-4 py-2.5">
        <span className="flex gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-red-400/80" /><i className="h-2.5 w-2.5 rounded-full bg-amber-400/80" /><i className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" /></span>
        <Terminal size={14} className="ml-2 text-indigo-300" /><span className="text-13 font-semibold text-white">Agent console</span>
        <span className="flex-1" />
        <span className={`inline-flex items-center gap-1.5 text-12 ${running ? 'text-emerald-300' : 'text-slate-400'}`}><span className={`h-1.5 w-1.5 rounded-full ${running ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />{running ? 'live, updates every second or two' : 'last run'}</span>
      </div>
      <div ref={box} className={`ap-scan relative h-72 overflow-y-auto px-4 py-3 font-mono text-12.5 leading-relaxed`}>
        {!lines.length && <p className="text-slate-500">Nothing yet. Press “Run it now” and watch the agent work here.</p>}
        {lines.map((l, i) => {
          const latest = running && i === lines.length - 1;
          return (
            <div key={`${i}-${l.text.slice(0, 20)}`} className="ap-slide flex gap-2.5">
              <span className="shrink-0 text-slate-600">{l.at ? hhmmss(l.at) : '--:--:--'}</span>
              <span className="shrink-0 rounded bg-white/10 px-1.5 text-11.5 text-slate-300">{l.tag}</span>
              <span className={`min-w-0 break-words ${tones[l.tone] || 'text-slate-200'}`}>{latest ? <Typed text={l.text} speed={10} /> : String(l.text).length > 300 ? String(l.text).slice(0, 300) + '…' : l.text}</span>
            </div>);
        })}
        {running && <div className="mt-1 text-indigo-300"><span className="ap-cursor">▌</span></div>}
      </div>
    </div>
  );
}

/** Every change the agent made, newest first: a timeline whose new entries slide in, with the problems that closed since the last run on top. */
export function ChangeFeed({ ov, short, bid, onSeeFixed }) {
  const seen = useRef(null);
  const ev = [...(ov.activity || [])].filter(e => e.at && e.status !== 'skipped' && !/^Nothing/i.test(e.note || '')).sort((x, y) => new Date(y.at) - new Date(x.at));
  const keyOf = (e) => `${e.at}|${e.action}`;
  const fresh = new Set();
  if (seen.current) ev.forEach(e => { if (!seen.current.has(keyOf(e))) fresh.add(keyOf(e)); });
  useEffect(() => { seen.current = new Set(ev.map(keyOf)); }); // after each paint, what is shown counts as seen
  const [more, setMore] = useState(false);
  const shown = more ? ev : ev.slice(0, 8);
  const now = ov.growth_fixed?.now || 0;
  const fixedNow = (ov.growth_fixed?.fixed || []).filter(x => x.now);
  const dot = { done: 'bg-emerald-500', failed: 'bg-red-500', running: 'bg-indigo-500' };
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-5">
      <div className="mb-3 flex items-center justify-between"><div><div className="text-15 font-semibold text-slate-900">What the agent changed</div><div className="text-12.5 text-slate-500">Each entry is something it did for you. New ones slide in as they happen.</div></div>
        <Link to={`/growth?project=${bid}#issues`} className="inline-flex items-center gap-1 text-13 font-medium text-indigo-700 hover:underline">Growth Plan list<ChevronRight size={14} /></Link></div>
      {now > 0 && (
        <button type="button" onClick={onSeeFixed} className="ap-pop mb-3 flex w-full items-start gap-2.5 rounded-xl bg-gradient-to-r from-emerald-50 to-teal-50 px-3.5 py-3 text-left ring-1 ring-emerald-200 transition hover:brightness-95">
          <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center"><span className="absolute inset-0 rounded-full bg-emerald-400/50 ap-burst" /><CheckCircle2 size={18} className="relative text-emerald-600" /></span>
          <span className="min-w-0"><b className="block text-14 text-emerald-900">Fixed now: {now} {now === 1 ? 'problem' : 'problems'} closed since the last run began</b><span className="block truncate text-12.5 text-emerald-800">{fixedNow.slice(0, 3).map(x => x.title).join(' · ')}{fixedNow.length > 3 ? ` · and ${fixedNow.length - 3} more` : ''}</span></span>
        </button>)}
      {!ev.length ? <p className="text-13 text-slate-500">Nothing has been changed yet. Press “Run it now”.</p> : (
        <ol className="relative ml-2.5 border-l-2 border-slate-100 pl-5">
          {shown.map((e, i) => (
            <li key={keyOf(e) + i} className={`relative pb-4 last:pb-0 ${fresh.has(keyOf(e)) ? 'ap-slide' : ''}`}>
              <span className={`absolute -left-[27px] top-1.5 h-3 w-3 rounded-full ring-4 ring-white ${dot[e.status] || 'bg-slate-400'}`} />
              <div className="flex flex-wrap items-baseline gap-x-2"><b className="text-14 text-slate-900">{short[e.action] || e.what}</b><span className="text-12 text-slate-400">{clock(e.at)} · {rel(e.at)}</span>{fresh.has(keyOf(e)) && <span className="rounded bg-indigo-600 px-1.5 text-10.5 font-bold uppercase text-white">new</span>}</div>
              <p className="mt-0.5 break-words text-13 text-slate-600">{String(e.note || '').length > 240 ? String(e.note).slice(0, 240) + '…' : e.note}</p>
            </li>))}
        </ol>)}
      {ev.length > 8 && <button type="button" onClick={() => setMore(!more)} className="mt-3 text-13 font-medium text-indigo-700 hover:underline">{more ? 'Show fewer' : `Show ${ev.length - 8} older`}</button>}
    </div>
  );
}

const FIELD = { title: 'Title', description: 'Description', meta_description: 'Description', h1: 'Main heading', canonical: 'Canonical', robots: 'Robots' };
const CH_STEPS = ['Prepared', 'Applied to the page', 'Checked live'];
const chStage = (c) => (c.verified_at || c.status === 'verified') ? 3 : (c.applied_at || c.status === 'applied') ? 2 : 1;

/**
 * Shown on every tab. The page the agent is changing: which page, the field, the text before and the text it wrote, and how far along it is
 * (prepared, applied, checked live). While a run is going it also shows the step in progress and the agent's newest lines.
 */
const running0 = (l) => !!l?.running;
export function Workbench({ ov, live, short }) {
  const cur = (live?.steps || []).find(s => s.status === 'running');
  const logs = cur?.log?.slice(-3) || [];
  // Only what is happening now: changes not finished yet, plus the ones this run has just applied. Finished older changes are not listed.
  const since = live?.started ? new Date(live.started).getTime() : null;
  const inRun = (c) => since && [c.applied_at, c.verified_at].some(t => t && new Date(t).getTime() >= since - 1000);
  const list = (ov.changes || []).filter(c => !['undone', 'rejected', 'dismissed', 'failed'].includes(c.status) && (chStage(c) < 3 && !c.applied_at ? true : running0(live) && inRun(c)));
  const running = !!live?.running;
  if (!running && !list.length) return null;
  return (
    <div className="relative overflow-hidden rounded-2xl bg-slate-950 p-4 text-white ring-1 ring-white/10 sm:p-5">
      <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-indigo-500/25 blur-3xl ap-float" />
      <div className="relative mb-3 flex flex-wrap items-center gap-2">
        <span className={`inline-flex h-2 w-2 rounded-full ${running ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
        <b className="text-14">{running ? 'Changing now' : 'Waiting to be applied'}</b>
        {running && cur && <span className="rounded bg-indigo-500/30 px-2 py-0.5 text-12 text-indigo-100">{short[cur.action] || cur.label}</span>}
      </div>
      {running && logs.length > 0 && (
        <div className="relative mb-3 rounded-lg bg-white/[0.06] px-3 py-2 font-mono text-12.5 ring-1 ring-white/10">
          {logs.map((l, i) => <div key={i} className={`ap-slide ${i === logs.length - 1 ? 'text-white' : 'text-slate-400'}`}><span className="text-slate-500">{hhmmss(l.at)}</span> {i === logs.length - 1 ? <Typed text={l.text} speed={10} /> : l.text}</div>)}
        </div>)}
      <div className="relative grid gap-3 lg:grid-cols-2">
        {list.map(c => {
          const st = chStage(c); const failed = c.status === 'failed';
          const keys = Object.keys(c.fields || {}).filter(k => c.fields[k] != null);
          let path = c.url; try { path = new URL(c.url).pathname || '/'; } catch { /* keep as is */ }
          return (
            <div key={c.id} className="ap-slide rounded-xl bg-white/[0.05] p-3 ring-1 ring-white/10">
              <div className="mb-2 flex items-center justify-between gap-2"><a href={c.url} target="_blank" rel="noreferrer" className="truncate text-13 font-semibold text-indigo-200 hover:underline">{path}</a>
                <span className={`shrink-0 rounded px-1.5 py-0.5 text-11 font-bold uppercase ${failed ? 'bg-red-500/30 text-red-200' : st === 3 ? 'bg-emerald-500/25 text-emerald-200' : 'bg-amber-400/25 text-amber-100'}`}>{failed ? 'Failed' : CH_STEPS[st - 1]}</span></div>
              <div className="mb-2 flex gap-1">{CH_STEPS.map((_, i) => <span key={i} className={`h-1 flex-1 rounded-full ${failed ? 'bg-red-500/50' : i < st ? 'bg-emerald-400' : i === st && running ? 'bg-indigo-400 ap-shimmer' : 'bg-white/10'}`} />)}</div>
              {keys.filter(k => k === 'title' || k === 'description').map(k => (
                <div key={k} className="mb-1.5 text-12.5">
                  <div className="text-11 font-semibold uppercase tracking-wide text-slate-400">{FIELD[k] || k}</div>
                  {c.before?.[k] != null && String(c.before[k]).trim() === String(c.fields[k]).trim()
                    ? <div className="break-words rounded bg-white/5 px-2 py-1 text-slate-300">{String(c.fields[k]).slice(0, 200)} <span className="text-slate-500">(already like this, kept)</span></div>
                    : <>
                      {c.before?.[k] != null && <div className="break-words rounded bg-red-500/15 px-2 py-1 text-red-200 line-through decoration-red-300/50">{String(c.before[k]).slice(0, 160) || '(empty)'}</div>}
                      <div className="mt-0.5 break-words rounded bg-emerald-500/15 px-2 py-1 text-emerald-100">{String(c.fields[k]).slice(0, 200)}</div></>}
                </div>))}
              {keys.some(k => !['title', 'description', 'focus_keyword'].includes(k)) && <div className="mb-1 flex flex-wrap gap-1">{keys.filter(k => !['title', 'description', 'focus_keyword'].includes(k)).map(k => <span key={k} className="rounded bg-indigo-500/25 px-1.5 py-0.5 text-11 text-indigo-100">+ {FIELD[k] || k.replace(/_/g, ' ')}</span>)}</div>}
              {c.note && <div className="text-12 text-slate-400">{String(c.note).slice(0, 140)}</div>}
            </div>);
        })}
      </div>
    </div>
  );
}

/** Opens each tab: an animated icon, what the tab is, and one real figure. */
export function TabBanner({ icon: Icon, title, text, stat, statLabel }) {
  return (
    <div className="ap-slide relative flex flex-wrap items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-fuchsia-600 px-5 py-4 text-white">
      <span className="pointer-events-none absolute -right-6 -top-10 h-32 w-32 rounded-full bg-white/10 ap-float" />
      <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/30"><Icon size={22} className="ap-pop" /></span>
      <div className="relative min-w-0 flex-1 basis-64"><div className="text-16 font-bold">{title}</div><div className="text-13 text-indigo-100">{text}</div></div>
      {stat != null && <div className="relative text-right"><div className="text-28 font-bold tabular-nums leading-none"><CountUp value={stat} /></div><div className="text-12 text-indigo-100">{statLabel}</div></div>}
    </div>
  );
}

/** The section container used by every tab: an icon chip picked from the title, an accent line, and a gentle rise when it appears. */
const ICONS = [[/rank|position|growth|result|keyword/i, 'from-sky-500 to-indigo-500', BarChart3], [/fix|problem|cannot|attention|critical/i, 'from-amber-500 to-orange-500', Wrench], [/plan|step|routine|ready|rules/i, 'from-violet-500 to-indigo-500', ListChecks], [/page|site|service|content|social|blog/i, 'from-emerald-500 to-teal-500', FileText], [/agent|train|last run|activity|outreach|backlink/i, 'from-fuchsia-500 to-indigo-500', Bot]];
export function Panel({ title, subtitle, action, children, className = '' }) {
  const [, grad, Icon] = ICONS.find(([re]) => re.test(String(title))) || [0, 'from-indigo-500 to-violet-500', Sparkles];
  return (
    <section className={`ap-slide group relative overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:shadow-md ${className}`}>
      <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${grad}`} />
      {(title || action) && (
        <header className="flex flex-wrap items-start gap-3 px-5 pb-1 pt-5">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${grad} text-white shadow-sm transition group-hover:rotate-6`}><Icon size={18} /></span>
          <div className="min-w-0 flex-1 basis-60"><h3 className="text-15 font-bold text-slate-900">{title}</h3>{subtitle && <p className="mt-0.5 text-12.5 leading-snug text-slate-500">{subtitle}</p>}</div>
          {action && <div className="shrink-0">{action}</div>}
        </header>)}
      <div className="px-5 pb-5 pt-3">{children}</div>
    </section>
  );
}

/** Tab bar: pills with an icon each, a count badge, and a sliding highlight on the chosen one. */
export function TabPills({ value, onChange, tabs }) {
  return (
    <nav aria-label="SEO autopilot" className="flex gap-1.5 overflow-x-auto rounded-2xl bg-white p-1.5 ring-1 ring-slate-200">
      {tabs.map(t => { const on = t.id === value; const I = t.icon; return (
        <button key={t.id} type="button" onClick={() => onChange(t.id)} aria-current={on ? 'page' : undefined}
          className={`relative inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-13.5 font-semibold transition ${on ? 'bg-gradient-to-r from-indigo-600 to-fuchsia-600 text-white shadow-md shadow-indigo-200' : 'text-slate-600 hover:bg-slate-100'}`}>
          <I size={16} className={on ? 'ap-pop' : ''} />{t.label}
          {t.count ? <span className={`rounded-full px-1.5 text-11.5 font-bold ${on ? 'bg-white/25 text-white' : 'bg-amber-100 text-amber-800'}`}>{t.count}</span> : null}
          {t.live && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />}
        </button>); })}
    </nav>
  );
}

/** Three-way switch for a step's mode, replacing the dropdown. */
export function ModeSwitch({ value, modes, labels, onChange, disabled }) {
  return (
    <div role="radiogroup" className="inline-flex rounded-lg bg-slate-100 p-0.5">
      {modes.map(m => <button key={m} type="button" role="radio" aria-checked={value === m} disabled={disabled} onClick={() => value !== m && onChange(m)}
        className={`rounded-md px-2.5 py-1 text-12.5 font-semibold transition ${value === m ? (m === 'auto' ? 'bg-emerald-500 text-white shadow' : m === 'never' ? 'bg-slate-500 text-white shadow' : 'bg-amber-500 text-white shadow') : 'text-slate-600 hover:bg-white'} disabled:opacity-60`}>{labels[m]}</button>)}
    </div>
  );
}

const DAY = (iso) => { const d = new Date(iso + 'T12:00:00'); return { wd: d.toLocaleDateString('en-GB', { weekday: 'long' }), dm: d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) }; };
const KIND = { audit: ['bg-sky-100 text-sky-800', 'Audit'], competitors: ['bg-violet-100 text-violet-800', 'Competitors'], keywords: ['bg-amber-100 text-amber-800', 'Keywords'], blog_publish: ['bg-emerald-100 text-emerald-800', 'Blog'], backlinks: ['bg-rose-100 text-rose-800', 'Backlinks'], link_building: ['bg-rose-100 text-rose-800', 'Outreach'], ai_visibility: ['bg-fuchsia-100 text-fuchsia-800', 'AI search'], weekly_plan: ['bg-indigo-100 text-indigo-800', 'Report'], services: ['bg-teal-100 text-teal-800', 'Services'], content_research: ['bg-teal-100 text-teal-800', 'Topics'], rank_tracking: ['bg-slate-100 text-slate-700', 'Rankings'] };

/** The next seven days as an agenda: a row of day chips (weekday, date, what is due as coloured dots), and below it the chosen day in full: each task, what it works on, and the daily routine that runs besides. */
export function WeekPlan({ ov, short, enabled }) {
  const week = ov.week || [];
  const [sel, setSel] = useState(0);
  if (!week.length) return null;
  const noTopic = (x) => x.key === 'blog_publish' && /^No unused topic/.test(x.target || '');
  const special = (w) => w.steps.filter(x => (x.every > 1 || x.key === 'blog_publish') && !noTopic(x));
  const daily = (w) => w.steps.filter(x => x.every === 1 && x.key !== 'blog_publish');
  const blogWaits = week[0].steps.some(noTopic);
  const w = week[Math.min(sel, week.length - 1)];
  const { wd, dm } = DAY(w.date);
  const tasks = special(w);
  const runAt = ov.next_run_at ? new Date(ov.next_run_at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }) : null;
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-5">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div><div className="text-16 font-bold text-slate-900">This week</div><div className="text-12.5 text-slate-500">{enabled ? `One run each day${runAt ? ` at ${runAt}` : ''}. Pick a day to see what the agent does and what it works on.` : 'The agent is off: nothing below runs until it is turned on.'}</div></div>
      </div>
      <div className="grid grid-cols-7 gap-1.5">
        {week.map((d, i) => { const x = DAY(d.date); const sp = special(d); const on = i === sel; return (
          <button key={d.date} type="button" onClick={() => setSel(i)} aria-pressed={on}
            className={`rounded-xl px-1.5 py-2.5 text-center ring-1 transition sm:px-3 ${on ? 'bg-gradient-to-b from-indigo-600 to-indigo-700 text-white shadow-md shadow-indigo-200 ring-indigo-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>
            <div className={`text-11 font-semibold uppercase tracking-wide ${on ? 'text-indigo-200' : 'text-slate-400'}`}>{x.wd.slice(0, 3)}</div>
            <div className="text-18 font-bold tabular-nums leading-tight">{x.dm.split(' ')[0]}</div>
            <div className={`text-11 ${on ? 'text-indigo-200' : 'text-slate-400'}`}>{x.dm.split(' ')[1]}</div>
            <div className="mt-1.5 flex min-h-[8px] justify-center gap-1">{sp.slice(0, 5).map(t => <span key={t.key} className={`h-2 w-2 rounded-full ${on ? 'bg-white/80' : (DOT[t.key] || 'bg-slate-400')}`} />)}</div>
            <div className={`mt-1 text-10.5 font-semibold ${on ? 'text-white' : 'text-slate-500'}`}>{i === 0 ? (enabled ? 'Next run' : 'Today') : sp.length ? `${sp.length} task${sp.length !== 1 ? 's' : ''}` : 'Routine'}</div>
          </button>); })}
      </div>
      <div key={w.date} className="ap-slide mt-4 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/70">
        <div className="mb-3 flex flex-wrap items-baseline gap-x-3"><h3 className="text-18 font-bold text-slate-900">{wd}, {dm}</h3>{sel === 0 && runAt && enabled && <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-12 font-semibold text-indigo-700">Starts at {runAt}</span>}<span className="text-12.5 text-slate-500">{tasks.length ? `${tasks.length} task${tasks.length !== 1 ? 's' : ''} on top of the daily routine` : 'The daily routine only'}</span></div>
        {tasks.length > 0 && (
          <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">{tasks.map(t => { const [cls, tag] = KIND[t.key] || ['bg-slate-100 text-slate-700', 'Task']; return (
            <div key={t.key} className="rounded-xl bg-white p-3.5 ring-1 ring-slate-200 transition hover:shadow-md">
              <div className="flex items-center justify-between gap-2"><span className={`rounded px-2 py-0.5 text-11 font-bold uppercase ${cls}`}>{tag}</span>{t.mode === 'ask' && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-10.5 font-bold uppercase text-amber-800">asks you first</span>}</div>
              <div className="mt-2 text-14 font-bold text-slate-900">{short[t.key] || t.key}</div>
              {t.target ? <p className="mt-1 text-13 leading-snug text-slate-700">{t.target}</p> : <p className="mt-1 text-12.5 text-slate-500">{t.every > 1 ? `Repeats every ${t.every} days` : 'Works on what is due'}</p>}
              {t.every > 1 && t.target && <p className="mt-1.5 text-11.5 text-slate-400">Repeats every {t.every} days</p>}
            </div>); })}</div>)}
        <div className="mt-3 border-t border-slate-200 pt-3">
          <div className="mb-1.5 text-11.5 font-semibold uppercase tracking-wide text-slate-500">Daily routine, every run</div>
          <div className="flex flex-wrap gap-1.5">{daily(w).map(x => <span key={x.key} title={x.target || ''} className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-12 text-slate-700 ring-1 ring-slate-200"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{short[x.key] || x.key}{x.mode === 'ask' && <b className="text-amber-700">· asks you</b>}</span>)}</div>
          {daily(w).filter(x => x.target).map(x => <p key={x.key} className="mt-1.5 text-12 text-slate-600"><b className="text-slate-700">{short[x.key] || x.key}:</b> {x.target}</p>)}
        </div>
        {blogWaits && <div className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-900 ring-1 ring-amber-200"><span className="font-bold">Blog:</span><span>the content plan has no unused topic, so no post is written this week until new topics are researched (the “Choose blog topics” step).</span></div>}
      </div>
    </div>
  );
}

const DOT = { audit: 'bg-sky-500', competitors: 'bg-violet-500', keywords: 'bg-amber-500', blog_publish: 'bg-emerald-500', backlinks: 'bg-rose-500', link_building: 'bg-rose-500', ai_visibility: 'bg-fuchsia-500', weekly_plan: 'bg-indigo-500', services: 'bg-teal-500', content_research: 'bg-teal-500' };

const LAST = { done: ['bg-emerald-500', 'Done in the last run'], skipped: ['bg-slate-300', 'Nothing to do last run'], failed: ['bg-red-500', 'Failed in the last run'], off: ['bg-slate-300', 'Switched off'] };
const MODES = { auto: 'Auto', ask: 'Ask me', never: 'Never' };
const urlify = (t) => String(t || '').replace(/https?:\/\/\S+/g, 'the link');

/**
 * The automation flow as a timeline: each phase is a block on one vertical line; each step is a card that says when it next works, what it will do today,
 * what it did last time, and has its own switch. A filter on top shows only Auto, Ask me or Never steps.
 */
export function FlowTimeline({ ov, short, PH, busy, save, test, running }) {
  const [f, setF] = useState('all');
  const [open, setOpen] = useState({});
  const all = ov.phases.flatMap(p => p.steps);
  const count = (m) => all.filter(s => s.mode === m).length;
  const due = {};  // step -> the first day this week it works, and how often
  (ov.week || []).forEach((w, i) => w.steps.forEach(x => { if (!due[x.key]) due[x.key] = { date: w.date, i, every: x.every }; }));
  const when = (d) => { if (!d) return null; if (d.i === 0) return 'next run'; const t = new Date(d.date + 'T12:00:00'); return t.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
  let n = 0;
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="mr-1 text-15 font-bold text-slate-900">The automation flow</div>
        {[['all', 'All steps', all.length], ['auto', 'Automatic', count('auto')], ['ask', 'Ask me first', count('ask')], ['never', 'Never', count('never')]].map(([k, lab, c]) => (
          <button key={k} type="button" onClick={() => setF(k)} className={`rounded-full px-3 py-1 text-12.5 font-semibold ring-1 transition ${f === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>{lab} <span className={f === k ? 'text-slate-300' : 'text-slate-400'}>{c}</span></button>))}
      </div>
      <div className="relative">
        {ov.phases.map((ph, pi) => {
          const steps = ph.steps.filter(s => f === 'all' || s.mode === f);
          const [num, name] = PH[ph.id] || [String(pi + 1), ph.title];
          const done = ph.steps.filter(s => s.last_status === 'done').length;
          const base = ov.phases.slice(0, pi).reduce((a, p) => a + p.steps.length, 0);
          if (!steps.length) return null;
          return (
            <section key={ph.id} className="ap-slide relative pb-6 pl-14" style={{ animationDelay: `${pi * 60}ms` }}>
              {pi < ov.phases.length - 1 && <span className="absolute left-[19px] top-10 h-[calc(100%-1.5rem)] w-0.5 bg-gradient-to-b from-indigo-300 to-slate-200" />}
              <span className="absolute left-0 top-0 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-fuchsia-600 text-14 font-bold text-white shadow-md shadow-indigo-200">{num}</span>
              <div className="mb-3 flex flex-wrap items-baseline gap-x-3"><h3 className="text-16 font-bold text-slate-900">{name}</h3><span className="text-12.5 text-slate-500">{ph.subtitle}</span><span className="ml-auto text-12 tabular-nums text-slate-500">{done} of {ph.steps.length} done last run</span></div>
              <div className="grid gap-2.5 xl:grid-cols-2">
                {steps.map((s) => {
                  const idx = base + ph.steps.indexOf(s) + 1;
                  const [dot, lab] = LAST[s.last_status] || ['bg-slate-200', 'Not run yet'];
                  const d = due[s.key]; const isOpen = !!open[s.key];
                  return (
                    <article key={s.key} className={`group rounded-xl bg-white p-3.5 ring-1 transition hover:shadow-md ${s.mode === 'never' ? 'opacity-70 ring-slate-200' : 'ring-slate-200 hover:ring-indigo-200'}`}>
                      <div className="flex items-start gap-3">
                        <span className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-12.5 font-bold tabular-nums text-slate-700">{idx}<span title={lab} className={`absolute -right-1 -top-1 h-3 w-3 rounded-full ring-2 ring-white ${dot}`} /></span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><h4 className="text-14 font-bold text-slate-900">{s.label}</h4>
                            {!s.live && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-10.5 font-bold uppercase text-amber-800">Coming</span>}</div>
                          <div className="mt-1 flex flex-wrap gap-1.5 text-11.5">
                            {d && s.mode !== 'never' && <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700">{d.every === 1 ? 'Every day' : `Every ${d.every} days`}</span>}
                            {d && s.mode !== 'never' && when(d.date && d) && d.every > 1 && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">Next: {when(d)}</span>}
                            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{lab}</span>
                          </div>
                        </div>
                      </div>
                      <p className="mt-2.5 rounded-lg bg-indigo-50/70 px-2.5 py-1.5 text-12.5 text-slate-700"><b className="text-indigo-700">Today </b>{s.will}</p>
                      {s.last_note && <p className="mt-1.5 line-clamp-2 text-12 text-slate-600" title={urlify(s.last_note)}><b className="text-slate-700">Last time: </b>{urlify(s.last_note)}</p>}
                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <ModeSwitch value={s.mode} modes={s.modes} labels={MODES} disabled={busy === s.key} onChange={m => save({ policy: { [s.key]: m } }, s.key)} />
                        <button type="button" disabled={running || s.mode === 'never'} onClick={() => test(s.key)} title="Run only this step now and watch it" className="inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-50 disabled:opacity-40">Test now</button>
                        <button type="button" onClick={() => setOpen(o => ({ ...o, [s.key]: !isOpen }))} className="ml-auto text-12 text-slate-500 hover:text-slate-800">{isOpen ? 'Hide' : 'What it does'}</button>
                      </div>
                      {isOpen && <p className="ap-slide mt-2 border-t border-slate-100 pt-2 text-12.5 leading-relaxed text-slate-600">{s.why}</p>}
                    </article>);
                })}
              </div>
            </section>);
        })}
      </div>
    </div>
  );
}

/** The blog pace: the website's stage (worked out from its own figures, or chosen), how many posts a week that means, and where this week stands. */
export function BlogPace({ ov, save, busy }) {
  const p = ov.blog_pace;
  if (!p) return null;
  const next = p.next_at ? new Date(p.next_at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }) : null;
  const opts = [['auto', 'Work it out'], ['new', 'New website'], ['growing', 'Growing website'], ['established', 'Established website'], ['competitive', 'Highly competitive industry']];
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-5">
      <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <div className="text-12 font-semibold uppercase tracking-wide text-emerald-700">Blog pace</div>
          <div className="mt-0.5 text-18 font-bold text-slate-900">{p.label}: {p.week} posts a week</div>
          <p className="mt-0.5 text-12.5 text-slate-500">{p.month} posts a month is the range for this stage. The agent keeps to {p.per_week} a week, spread evenly, so it never publishes in a burst. {p.auto ? p.why : p.why}</p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[['This week', `${p.started_7d} of ${p.per_week}`, 'started'], ['Next post', next ? next.split(',')[0] : 'Today', next ? next.split(', ')[1] : 'when a topic is ready'], ['Stage', p.auto ? 'Auto' : 'Set by you', p.label.split(' ')[0]]].map(([k, v, sub]) => (
            <div key={k} className="rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70"><div className="text-11 font-semibold uppercase tracking-wide text-slate-500">{k}</div><div className="text-15 font-bold text-slate-900">{v}</div><div className="text-11.5 text-slate-500">{sub}</div></div>))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-12 text-slate-500">Website stage:</span>
        {opts.map(([k, lab]) => { const on = k === 'auto' ? p.auto : (!p.auto && p.key === k); return (
          <button key={k} type="button" disabled={busy === 'blog_stage'} onClick={() => !on && save({ blog_stage: k }, 'blog_stage')} aria-pressed={on}
            className={`rounded-full px-3 py-1 text-12.5 font-semibold ring-1 transition ${on ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'} disabled:opacity-60`}>{lab}</button>); })}
      </div>
    </div>
  );
}

/** One slim line for the blog pace; the stage buttons open when asked for. */
export function BlogPaceBar({ ov, save, busy }) {
  const p = ov.blog_pace; const [open, setOpen] = useState(false); const [cal, setCal] = useState(false);
  if (!p) return null;
  const sched = p.schedule || [];
  const fmt = (ymd) => new Date(ymd + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const upcoming = sched.find(x => x.state !== 'published');
  const next = upcoming ? fmt(upcoming.date) : 'when a topic is ready';
  const SS = { published: ['bg-emerald-100 text-emerald-800', 'Published'], ready: ['bg-sky-100 text-sky-800', 'Written, goes live on the day'], writing: ['bg-indigo-600 text-white', 'Being written'], failed: ['bg-red-100 text-red-800', 'Failed, retrying'], planned: ['bg-slate-100 text-slate-600', 'Planned'], no_topic: ['bg-amber-100 text-amber-800', 'Needs a topic'] };
  const weeks = []; sched.forEach(x => { const d = new Date(x.date + 'T00:00:00'); const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const k = mon.toISOString().slice(0, 10); (weeks[weeks.length - 1]?.k === k ? weeks[weeks.length - 1] : weeks[weeks.push({ k, rows: [] }) - 1]).rows.push(x); });
  const opts = [['auto', 'Work it out'], ['new', 'New website'], ['growing', 'Growing website'], ['established', 'Established website'], ['competitive', 'Highly competitive industry']];
  return (
    <div className="rounded-xl bg-emerald-50/70 px-4 py-2.5 ring-1 ring-emerald-200">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-13">
        <b className="text-emerald-800">Blog pace</b>
        <span className="text-slate-800">{p.label}: <b>{p.week} posts a week</b> <span className="text-slate-500">({p.month} a month)</span></span>
        <span className="text-slate-600">This week <b className="tabular-nums">{p.started_7d} of {p.per_week}</b></span>
        <span className="text-slate-600">Next post <b>{next}</b></span>
        <button type="button" onClick={() => setCal(!cal)} className="ml-auto text-12.5 font-semibold text-emerald-800 hover:underline">{cal ? 'Hide calendar' : 'Posting calendar'}</button>
        <button type="button" onClick={() => setOpen(!open)} className="text-12.5 font-semibold text-emerald-800 hover:underline">{open ? 'Close' : 'Change stage'}</button>
      </div>
      {cal && sched.length > 0 && (
        <div className="ap-slide mt-2 border-t border-emerald-200 pt-2">
          <p className="mb-2 text-12 text-slate-600">Each post is written the day before its date and goes live on the date. Dates follow the weekly pace; topics come from the content plan, in order.</p>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {weeks.map((w, i) => (
              <div key={w.k} className="rounded-lg bg-white p-2.5 ring-1 ring-emerald-100">
                <div className="mb-1.5 text-11.5 font-semibold uppercase tracking-wide text-slate-500">{i === 0 ? 'This week' : `Week of ${fmt(w.k)}`}</div>
                <ul className="space-y-2">{w.rows.map(x => { const st = SS[x.state] || SS.planned; return (
                  <li key={x.date} className="text-12.5">
                    <div className="flex items-center justify-between gap-2"><b className="text-slate-800">{fmt(x.date)}</b><span className={`rounded-full px-2 py-0.5 text-11 font-semibold ${st[0]}`}>{st[1]}</span></div>
                    <div className="mt-0.5 text-slate-700 line-clamp-2">{x.topic || 'The next research adds a topic for this day.'}</div>
                    {x.keyword && <div className="text-11.5 text-slate-500">Keyword: {x.keyword}</div>}
                  </li>); })}</ul>
              </div>))}
          </div>
        </div>)}
      {open && (
        <div className="ap-slide mt-2 border-t border-emerald-200 pt-2">
          <p className="mb-1.5 text-12 text-slate-600">{p.why}</p>
          <div className="flex flex-wrap gap-1.5">{opts.map(([k, lab]) => { const on = k === 'auto' ? p.auto : (!p.auto && p.key === k); return (
            <button key={k} type="button" disabled={busy === 'blog_stage'} onClick={() => !on && save({ blog_stage: k }, 'blog_stage')} aria-pressed={on} className={`rounded-full px-3 py-1 text-12.5 font-semibold ring-1 transition ${on ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>{lab}</button>); })}</div>
        </div>)}
    </div>
  );
}

const ST = {
  running: ['bg-indigo-600 text-white', 'Ongoing'], done: ['bg-emerald-100 text-emerald-800', 'Done'], skipped: ['bg-slate-100 text-slate-600', 'Nothing to do'], failed: ['bg-red-100 text-red-800', 'Failed'],
  waiting: ['bg-amber-100 text-amber-800', 'Queued'], due: ['bg-sky-100 text-sky-800', 'Due'], planned: ['bg-slate-100 text-slate-600', 'Planned'], off: ['bg-slate-100 text-slate-400', 'Off'],
};
const sameDay = (iso, ymd) => { const d = new Date(iso); return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === ymd; };
const firstSentence = (t) => { const x = String(t || '').split(/(?<=[.!?])\s/)[0]; return x.length > 150 ? x.slice(0, 147) + '…' : x; };

const DOTST = { running: 'bg-indigo-600 animate-pulse', done: 'bg-emerald-500', skipped: 'bg-slate-300', failed: 'bg-red-500', waiting: 'bg-sky-400', due: 'bg-sky-400', planned: 'bg-slate-300', off: 'bg-slate-200' };

/**
 * The Daily plan, built to be read without scrolling much: a week strip, four numbers for the chosen day, then two columns. Left: the day's steps grouped by phase (only the phase
 * that still has work is open; a step opens to show everything it will do). Right: the one-off tasks of the day and the next blog posts. "Week grid" and "Steps & settings" are
 * the same data, laid out to fit the screen with no sideways scrolling.
 */
export function DailyPlan({ ov, d, live, last, short, PH, busy, save, test, running }) {
  const [view, setView] = useState('day');
  const [sel, setSel] = useState(0);
  const [ex, setEx] = useState({});
  const [openPh, setOpenPh] = useState({});
  const week = ov.week || [];
  const steps = ov.phases.flatMap(p => p.steps.map(s => ({ ...s, phase: p.id })));
  const byKey = Object.fromEntries(steps.map(s => [s.key, s]));
  const order = steps.map(s => s.key);
  const liveBy = Object.fromEntries((live?.steps || []).map(x => [x.action, x]));
  const lastBy = Object.fromEntries((last?.steps || []).map(x => [x.action, x]));
  const runAt = ov.next_run_at ? new Date(ov.next_run_at) : null;
  const clock = runAt ? runAt.toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }) : null;
  const w = week[Math.min(sel, Math.max(0, week.length - 1))];
  const isRunning = !!live?.running;
  const lastToday = last?.at && week[0] && sameDay(last.at, week[0].date);
  const todayStat = (k) => {
    if (isRunning && liveBy[k]) return liveBy[k].status;
    if (lastToday && lastBy[k]) return lastBy[k].status;
    return 'due';
  };
  const statusOf = (r) => (sel === 0 ? (d.enabled || isRunning ? todayStat(r.key) : 'off') : 'planned');
  const dayRows = (w?.steps || []).slice().sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
  const finished = (r) => ['done', 'skipped', 'failed'].includes(statusOf(r));
  const doneToday = sel === 0 ? dayRows.filter(finished).length : 0;
  const special = dayRows.filter(r => (r.every > 1 || r.key === 'blog_publish') && r.target);
  const asks = dayRows.filter(r => r.mode === 'ask').length;
  const groups = ov.phases.map(ph => ({ ph, rows: dayRows.filter(r => byKey[r.key]?.phase === ph.id) })).filter(g => g.rows.length);
  const firstOpen = (groups.find(g => g.rows.some(r => !finished(r))) || groups[0])?.ph.id;
  const isOpenPh = (id) => (openPh[id] === undefined ? id === firstOpen : openPh[id]);
  const upcoming = (ov.blog_pace?.schedule || []).filter(x => x.state !== 'published').slice(0, 3);
  const fmt = (ymd) => new Date(ymd + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const tabs = [['day', 'Day by day'], ['grid', 'Week grid'], ['steps', 'Steps & settings']];
  const Row = ({ r }) => {
    const s = byKey[r.key] || {};
    const stKey = statusOf(r);
    const [cls, lab] = ST[stKey] || ST.planned;
    const lv = liveBy[r.key];
    const line = sel === 0 && stKey === 'running' && lv?.log?.length ? lv.log[lv.log.length - 1].text : null;
    const what = line ? `${line}…` : (r.target || (sel === 0 ? s.will : firstSentence(s.why)) || '');
    const on = !!ex[r.key];
    return (
      <li>
        <button type="button" onClick={() => setEx(p => ({ ...p, [r.key]: !p[r.key] }))} aria-expanded={on} className={`flex w-full items-start gap-3 px-3 py-2 text-left transition hover:bg-slate-50 ${stKey === 'running' ? 'bg-indigo-50' : ''}`}>
          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${DOTST[stKey] || 'bg-slate-300'}`} />
          <span className="min-w-0 flex-1">
            <span className="block text-13 font-semibold text-slate-900">{s.label || short[r.key] || r.key}{r.mode === 'ask' && <span className="ml-2 text-11.5 font-semibold text-amber-700">asks you first</span>}</span>
            <span className={`block text-12.5 text-slate-600 ${on ? '' : 'line-clamp-1'}`}>{what}</span>
          </span>
          <span className="shrink-0 text-right"><span className={`inline-block rounded-full px-2 py-0.5 text-11.5 font-semibold ${cls}`}>{lab}</span><span className="mt-0.5 block text-11 text-slate-400">{r.every === 1 ? 'Daily' : `Every ${r.every} days`}</span></span>
        </button>
      </li>);
  };
  return (
    <div className="rounded-2xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 pt-3">
        {tabs.map(([k, lab]) => <button key={k} type="button" onClick={() => setView(k)} className={`-mb-px border-b-2 px-3 py-2 text-13.5 font-semibold transition ${view === k ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{lab}</button>)}
        <span className="ml-auto pb-2 text-12 text-slate-500">{d.enabled ? `One run a day${clock ? `, starts about ${clock}` : ''}` : 'The agent is off: nothing runs until it is turned on'}</span>
      </div>

      {view === 'day' && w && (
        <div className="space-y-3 p-4">
          <div className="grid grid-cols-7 gap-1.5">
            {week.map((x, i) => { const dd = DAY(x.date); const on = i === sel; const live0 = i === 0 && isRunning; const n = x.steps.filter(s => (s.every > 1 || s.key === 'blog_publish') && s.target).length; return (
              <button key={x.date} type="button" onClick={() => setSel(i)} aria-pressed={on} className={`relative rounded-lg px-1 py-1.5 text-center ring-1 transition ${on ? 'bg-indigo-600 text-white ring-indigo-600 shadow' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>
                {live0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 animate-pulse rounded-full bg-emerald-400" />}
                <div className={`text-10.5 font-semibold uppercase ${on ? 'text-indigo-200' : 'text-slate-400'}`}>{dd.wd.slice(0, 3)} <span className="tabular-nums">{dd.dm.split(' ')[0]}</span></div>
                <div className={`text-11 ${on ? 'text-indigo-100' : 'text-slate-500'}`}>{live0 ? 'Running' : i === 0 ? 'Next run' : n ? `${n} special` : 'Routine'}</div>
              </button>); })}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-slate-50 px-3 py-2 ring-1 ring-slate-200/70">
            <h3 className="text-15 font-bold text-slate-900">{DAY(w.date).wd}, {DAY(w.date).dm}</h3>
            {sel === 0 && isRunning && <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-2.5 py-0.5 text-12 font-semibold text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />Running now</span>}
            {sel === 0 && !isRunning && lastToday && <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-12 font-semibold text-emerald-800">Run finished {new Date(last.at).toLocaleTimeString('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })}</span>}
            <span className="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-12.5 text-slate-600">
              <span><b className="tabular-nums text-slate-900">{dayRows.length}</b> steps</span>
              {sel === 0 && <span><b className="tabular-nums text-emerald-700">{doneToday}</b> finished</span>}
              <span><b className="tabular-nums text-sky-700">{special.length}</b> special</span>
              {asks > 0 && <span><b className="tabular-nums text-amber-700">{asks}</b> ask first</span>}
            </span>
          </div>

          <div className="grid gap-3 lg:grid-cols-5">
            <div className="space-y-2 lg:col-span-3">
              {groups.map(({ ph, rows }) => { const [num, name] = PH[ph.id] || ['', ph.title]; const open = isOpenPh(ph.id); const fin = sel === 0 ? rows.filter(finished).length : 0; return (
                <section key={ph.id} className="overflow-hidden rounded-xl ring-1 ring-slate-200">
                  <button type="button" onClick={() => setOpenPh(p => ({ ...p, [ph.id]: !open }))} aria-expanded={open} className="flex w-full items-center gap-2 bg-slate-50 px-3 py-2 text-left hover:bg-slate-100">
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-11.5 font-bold text-white">{num}</span>
                    <span className="text-13 font-bold text-slate-900">{name}</span>
                    <span className="ml-auto text-12 text-slate-500">{sel === 0 ? `${fin} of ${rows.length}` : `${rows.length} step${rows.length === 1 ? '' : 's'}`}</span>
                    <span className={`text-slate-400 transition ${open ? 'rotate-90' : ''}`} aria-hidden="true">›</span>
                  </button>
                  {open && <ul className="divide-y divide-slate-100">{rows.map(r => <Row key={r.key} r={r} />)}</ul>}
                </section>); })}
              {!groups.length && <p className="rounded-xl px-3 py-6 text-center text-13 text-slate-500 ring-1 ring-slate-200">Nothing is due this day.</p>}
            </div>

            <aside className="space-y-3 lg:col-span-2">
              <div className="rounded-xl ring-1 ring-slate-200">
                <div className="border-b border-slate-100 px-3 py-2 text-12 font-bold uppercase tracking-wide text-slate-500">Special work this day</div>
                {special.length ? <ul className="divide-y divide-slate-100">{special.map(t => { const [cls, tag] = KIND[t.key] || ['bg-slate-100 text-slate-700', 'Task']; return (
                  <li key={t.key} className="px-3 py-2"><span className={`rounded px-1.5 py-0.5 text-10.5 font-bold uppercase ${cls}`}>{tag}</span><span className="ml-2 text-13 font-semibold text-slate-900">{short[t.key] || t.key}</span><p className="mt-0.5 text-12.5 text-slate-600">{t.target}</p></li>); })}</ul>
                  : <p className="px-3 py-3 text-12.5 text-slate-500">Only the daily routine runs on this day.</p>}
              </div>
              {ov.keyword_plan && ov.keyword_plan.rows.length > 0 && (
                <div className="rounded-xl ring-1 ring-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2"><span className="text-12 font-bold uppercase tracking-wide text-slate-500">Keyword plan · wave {ov.keyword_plan.active} of {ov.keyword_plan.total}</span><span className="text-11.5 text-slate-500">{ov.keyword_plan.live}/{ov.keyword_plan.rows.length} pages live</span></div>
                  {ov.keyword_plan.maturity && <div className="border-b border-slate-100 px-3 py-1.5 text-12 text-slate-600"><b>{ov.keyword_plan.maturity.label}</b>: {ov.keyword_plan.size} primary keywords per wave{ov.keyword_plan.size_is_manual ? ' (set by you)' : ' (grows as the site matures)'}. {ov.keyword_plan.maturity.why}</div>}
                  <ul className="max-h-72 divide-y divide-slate-100 overflow-auto">{ov.keyword_plan.rows.map(f => (
                    <li key={f.keyword} className="px-3 py-2 text-13"><div className="flex items-center gap-2"><b className="text-slate-900">{f.keyword}</b>{(ov.focus || []).find(x => x.keyword === f.keyword)?.current && <span className="rounded bg-indigo-600 px-1.5 py-0.5 text-10.5 font-bold uppercase text-white">Now</span>}{f.live && <span className="text-11 font-semibold text-emerald-700">live {f.live_days}d</span>}<span className="ml-auto tabular-nums text-12 text-slate-500">{f.rank != null ? `#${f.rank}` : 'rank not measured'}</span></div>
                      <div className="truncate text-12 text-slate-500">{(() => { try { return new URL(f.url).pathname; } catch { return f.url; } })()}</div>
                      {f.secondary.length > 0 && <div className="mt-0.5 text-12 text-slate-600">+ {f.secondary.slice(0, 4).join(' · ')}{f.secondary.length > 4 ? ` · ${f.secondary.length - 4} more` : ''}</div>}</li>))}</ul>
                  <div className="border-t border-slate-100 px-3 py-2 text-12 text-slate-600">{ov.keyword_plan.why}
                    {ov.keyword_plan.active < ov.keyword_plan.total && <div className="mt-1.5 flex gap-2"><button type="button" disabled={!ov.keyword_plan.ready || busy === 'kwave'} onClick={() => save({ keyword_wave: 'next' }, 'kwave')} className="cursor-pointer rounded bg-indigo-600 px-2.5 py-1 text-12 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">Start the next wave</button>
                      {!ov.keyword_plan.ready && <button type="button" disabled={busy === 'kwave'} onClick={() => { if (window.confirm('The active wave has no results yet. Start the next wave anyway?')) save({ keyword_wave: 'force' }, 'kwave'); }} className="cursor-pointer rounded px-2 py-1 text-12 font-semibold text-slate-600 ring-1 ring-slate-300">Start anyway</button>}</div>}</div>
                </div>)}
              {ov.blog_pace && (
                <div className="rounded-xl ring-1 ring-slate-200">
                  <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2"><span className="text-12 font-bold uppercase tracking-wide text-slate-500">Next blog posts</span><span className="text-12 text-slate-500">{ov.blog_pace.week} a week</span></div>
                  {upcoming.length ? <ul className="divide-y divide-slate-100">{upcoming.map(x => <li key={x.date} className="px-3 py-2 text-12.5"><div className="flex items-center justify-between gap-2"><b className="text-slate-800">{fmt(x.date)}</b><span className="text-11.5 text-slate-500">{x.state === 'ready' ? 'Written' : x.state === 'writing' ? 'Being written' : x.state === 'failed' ? 'Failed' : 'Planned'}</span></div><div className="line-clamp-2 text-slate-600">{x.topic || 'The next research adds a topic for this day.'}</div></li>)}</ul>
                    : <p className="px-3 py-3 text-12.5 text-slate-500">No post is planned yet.</p>}
                </div>)}
            </aside>
          </div>
        </div>)}

      {view === 'grid' && (
        <div className="p-4">
          <table className="w-full table-fixed text-12.5">
            <thead><tr className="text-left text-11 font-semibold uppercase tracking-wide text-slate-500"><th className="w-[34%] py-2 pr-2">Step</th>{week.map((x, i) => { const dd = DAY(x.date); return <th key={x.date} className={`px-1 py-2 text-center ${i === 0 ? 'text-indigo-700' : ''}`}>{dd.wd.slice(0, 3)}<div className="font-normal normal-case">{dd.dm.split(' ')[0]}</div></th>; })}</tr></thead>
            <tbody>
              {ov.phases.map(ph => (
                <React.Fragment key={ph.id}>
                  <tr><td colSpan={8} className="bg-slate-50 px-2 py-1.5 text-12 font-bold text-slate-700">{(PH[ph.id] || ['', ph.title]).join('. ')}</td></tr>
                  {ph.steps.map(s => (
                    <tr key={s.key} className="border-b border-slate-100">
                      <td className="truncate py-1.5 pr-2 text-slate-800" title={s.label}>{s.label}{s.mode === 'never' && <span className="ml-1 text-11 text-slate-400">(off)</span>}</td>
                      {week.map((x, i) => { const hit = x.steps.find(t => t.key === s.key); return (
                        <td key={x.date} className={`px-1 py-1.5 text-center ${i === 0 ? 'bg-indigo-50/50' : ''}`}>{hit ? <span title={hit.target || (hit.every === 1 ? 'Every day' : `Every ${hit.every} days`)} className={`mx-auto inline-block h-3 w-3 rounded-full ${hit.every === 1 ? 'bg-emerald-300' : 'bg-indigo-600'}`} /> : <span className="text-slate-200">·</span>}</td>); })}
                    </tr>))}
                </React.Fragment>))}
            </tbody>
          </table>
          <p className="mt-2 text-12 text-slate-500"><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-emerald-300 align-middle" />every-day step <span className="ml-3 mr-1 inline-block h-2.5 w-2.5 rounded-full bg-indigo-600 align-middle" />a step that works on certain days only</p>
        </div>)}

      {view === 'steps' && (
        <div className="space-y-2 p-4">
          {ov.phases.map(ph => { const [num, name] = PH[ph.id] || ['', ph.title]; return (
            <details key={ph.id} className="group overflow-hidden rounded-xl ring-1 ring-slate-200" open={ph.id === ov.phases[0].id}>
              <summary className="flex cursor-pointer list-none items-center gap-2 bg-slate-50 px-3 py-2 hover:bg-slate-100"><span className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600 text-11.5 font-bold text-white">{num}</span><span className="text-13 font-bold text-slate-900">{name}</span><span className="hidden text-12 text-slate-500 sm:inline">{ph.subtitle}</span><span className="ml-auto text-12 text-slate-500">{ph.steps.length} steps</span></summary>
              <ul className="divide-y divide-slate-100">
                {ph.steps.map(s => { const [dot, lab] = LAST[s.last_status] || ['bg-slate-200', 'Not run yet']; const first = week.find(x => x.steps.some(t => t.key === s.key)); const hit = first?.steps.find(t => t.key === s.key); return (
                  <li key={s.key} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3 py-2">
                    <div className="min-w-0 flex-1 basis-56"><div className="text-13 font-semibold text-slate-900">{s.label}</div><div className="line-clamp-1 text-12 text-slate-500">{firstSentence(s.will)}</div></div>
                    <div className="w-28 text-12 text-slate-600">{hit ? (hit.every === 1 ? 'Every day' : `Every ${hit.every} days`) : '–'}{hit && hit.every > 1 && first ? <span className="block text-11 text-slate-400">next {DAY(first.date).dm}</span> : null}</div>
                    <div className="w-32 text-12 text-slate-600"><span className="inline-flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${dot}`} />{lab}</span></div>
                    <ModeSwitch value={s.mode} modes={s.modes} labels={MODES} disabled={busy === s.key} onChange={m => save({ policy: { [s.key]: m } }, s.key)} />
                    <button type="button" disabled={running || s.mode === 'never'} onClick={() => test(s.key)} className="rounded-md px-2.5 py-1 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50 disabled:opacity-40">Test</button>
                  </li>); })}
              </ul>
            </details>); })}
        </div>)}
    </div>
  );
}
