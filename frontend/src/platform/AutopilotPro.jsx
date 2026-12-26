import React, { useEffect, useState } from 'react';
import { Square, SkipForward, Play, RotateCcw } from 'lucide-react';
import { ModeSwitch } from './AutopilotLive';
import { CheckCircle2, AlertTriangle, MinusCircle, Loader2, Circle, Bot, ShieldCheck, Search, Pencil, Link2, FileText, TrendingUp, ChevronRight } from 'lucide-react';

const PHI = { foundation: ShieldCheck, research: Search, optimise: Pencil, authority: Link2, content: FileText, review: TrendingUp };

/**
 * The automatic routine as one calm, professional panel: six phases as a stepper with their progress, and under it the steps of the chosen phase
 * as a table (what it does, whether it runs on its own, its state and the last thing it reported). The newest lines the agent wrote sit on the right.
 * Every name, state and line comes from the run and the project's settings; nothing is made up.
 */
const MODE = { auto: ['Automatic', 'bg-emerald-50 text-emerald-700 ring-emerald-200'], ask: ['Ask me first', 'bg-amber-50 text-amber-700 ring-amber-200'], never: ['Off', 'bg-slate-100 text-slate-500 ring-slate-200'] };
const STATE = {
  running: ['Working now', 'text-indigo-700', Loader2, 'animate-spin'],
  done: ['Done', 'text-emerald-700', CheckCircle2, ''],
  failed: ['Failed', 'text-red-700', AlertTriangle, ''],
  skipped: ['Nothing to do', 'text-slate-500', MinusCircle, ''],
  waiting: ['Waiting', 'text-slate-400', Circle, ''],
  off: ['Off', 'text-slate-400', MinusCircle, ''],
};
const COL = {
  foundation: { chip: 'bg-sky-100 text-sky-600', dark: 'bg-sky-400/15 text-sky-300', solid: 'bg-sky-500', bar: 'bg-sky-500', ring: 'border-sky-300', top: 'bg-sky-500', soft: 'bg-sky-50' },
  research: { chip: 'bg-amber-100 text-amber-600', dark: 'bg-amber-400/15 text-amber-300', solid: 'bg-amber-500', bar: 'bg-amber-500', ring: 'border-amber-300', top: 'bg-amber-500', soft: 'bg-amber-50' },
  optimise: { chip: 'bg-emerald-100 text-emerald-600', dark: 'bg-emerald-400/15 text-emerald-300', solid: 'bg-emerald-500', bar: 'bg-emerald-500', ring: 'border-emerald-300', top: 'bg-emerald-500', soft: 'bg-emerald-50' },
  authority: { chip: 'bg-rose-100 text-rose-600', dark: 'bg-rose-400/15 text-rose-300', solid: 'bg-rose-500', bar: 'bg-rose-500', ring: 'border-rose-300', top: 'bg-rose-500', soft: 'bg-rose-50' },
  content: { chip: 'bg-orange-100 text-orange-600', dark: 'bg-orange-400/15 text-orange-300', solid: 'bg-orange-500', bar: 'bg-orange-500', ring: 'border-orange-300', top: 'bg-orange-500', soft: 'bg-orange-50' },
  review: { chip: 'bg-teal-100 text-teal-600', dark: 'bg-teal-400/15 text-teal-300', solid: 'bg-teal-500', bar: 'bg-teal-500', ring: 'border-teal-300', top: 'bg-teal-500', soft: 'bg-teal-50' },
};
const FLOW_CSS = '@keyframes apflow{to{background-position:16px 0}}.ap-flow{background-image:repeating-linear-gradient(90deg,#22d3ee 0 6px,transparent 6px 12px);background-size:16px 2px;background-repeat:repeat-x;animation:apflow .5s linear infinite}';
const DOT = { done: 'bg-emerald-400', failed: 'bg-red-400', running: 'bg-cyan-300 animate-pulse', skipped: 'bg-slate-500', waiting: 'bg-slate-600', off: 'bg-slate-700' };
const ago = (iso) => { if (!iso) return ''; const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`; };

function Clamp({ text, lines = 3, cls = '' }) {
  const [open, setOpen] = useState(false);
  const s = String(text || '');
  const long = s.length > (lines === 2 ? 110 : 150);
  return (
    <div className={cls}>
      <div className={open || !long ? '' : lines === 2 ? 'line-clamp-2' : 'line-clamp-3'}>{s}</div>
      {long && <button type="button" onClick={() => setOpen(!open)} className="mt-0.5 cursor-pointer text-12 font-semibold text-indigo-700 hover:underline">{open ? 'Show less' : 'Show more'}</button>}
    </div>
  );
}

export function RoutinePanel({ ov, live, last, short, PH, busy, onStop, onSkip, onRun, save }) {
  const steps = {};
  (live?.steps?.length ? live.steps : (last?.steps || [])).forEach(x => { steps[x.action] = x; });
  const running = !!live?.running;
  const sOf = (st) => steps[st.key] || { status: st.mode === 'never' ? 'off' : ['done', 'failed', 'skipped'].includes(st.last_status) ? st.last_status : 'waiting' };
  const phases = ov.phases.map(ph => {
    const sts = ph.steps.map(st => ({ st, x: sOf(st) }));
    const fin = sts.filter(({ x }) => ['done', 'skipped', 'off'].includes(x.status)).length;
    return { ph, sts, fin, all: sts.length, act: sts.some(({ x }) => x.status === 'running'), bad: sts.some(({ x }) => x.status === 'failed') };
  });
  const actIdx = phases.findIndex(p => p.act);
  const [pick, setPick] = useState(null);
  useEffect(() => { setPick(null); }, [actIdx, running]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!running) return undefined; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [running]);
  const idx = pick != null ? pick : actIdx >= 0 ? actIdx : Math.max(0, phases.findIndex(p => p.sts.some(({ x }) => x.status === 'waiting') || p.bad));
  const P = phases[idx] || phases[0];
  const lines = [];
  phases.forEach(p => p.sts.forEach(({ st, x }) => {
    (x.log || []).forEach(l => lines.push({ at: l.at, tag: short[st.key] || st.label, text: l.text }));
    if (['done', 'failed'].includes(x.status) && x.note && !(x.log || []).length) lines.push({ at: x.finished_at || last?.at, tag: short[st.key] || st.label, text: x.note, bad: x.status === 'failed' });
  }));
  lines.sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0));
  const curStep = phases.flatMap(p => p.sts).find(({ x }) => x.status === 'running');
  return (
    <section id="ap-routine" className="scroll-mt-4 rounded-xl border border-slate-200 bg-white shadow-sm">
      <style>{FLOW_CSS}</style>
      <div className="flex flex-wrap items-center gap-3 rounded-t-xl bg-slate-900 px-5 py-3.5 border-b border-white/10">
        <span className={`relative grid h-9 w-9 place-items-center rounded-xl ${running ? 'bg-cyan-400 text-slate-900' : 'bg-slate-700 text-slate-200'}`}><Bot size={18} />{running && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400 ring-2 ring-slate-900" />}</span>
        <div className="min-w-0 flex-1">
          <div className="text-14 font-semibold text-white">{running ? (curStep ? `Working on: ${short[curStep.st.key] || curStep.st.label}` : 'Agent is working') : 'Agent is idle'}</div>
          <div className="truncate text-12.5 text-slate-300">{running ? (curStep?.x.log?.length ? curStep.x.log[curStep.x.log.length - 1].text : 'Starting the next step') : (lines[0] ? `Last: ${lines[0].tag}. ${lines[0].text}` : 'Its work appears here as it runs.')}</div>
        </div>
        <span className="text-12 tabular-nums text-slate-400">{phases.reduce((a, p) => a + p.fin, 0)} of {phases.reduce((a, p) => a + p.all, 0)} steps complete{running && curStep?.x.started ? ` · ${Math.floor(Math.max(0, now - new Date(curStep.x.started).getTime()) / 60000)}:${String(Math.floor(Math.max(0, now - new Date(curStep.x.started).getTime()) / 1000) % 60).padStart(2, '0')} on this step` : ''}</span>
        {running && onStop && <button type="button" onClick={onStop} disabled={busy === 'stop' || live?.stopping} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-red-600 px-3 text-12.5 font-semibold text-white hover:bg-red-700 disabled:opacity-60"><Square size={12} />{live?.stopping ? 'Stopping' : 'Stop'}</button>}
      </div>
      <ol className="grid grid-cols-2 gap-3 bg-slate-900 px-5 pb-6 pt-4 sm:grid-cols-3 xl:grid-cols-6">
        {phases.map((p, i) => {
          const pct = Math.round(100 * p.fin / Math.max(1, p.all));
          const sel = i === idx; const Icon = PHI[p.ph.id] || Bot; const full = p.fin === p.all; const C = COL[p.ph.id] || COL.foundation;
          return (
            <React.Fragment key={p.ph.id}>
              <li className="relative">
                {i > 0 && <span aria-hidden className={`absolute -left-3 top-1/2 z-10 hidden h-0.5 w-3 xl:block ${running && (p.act || phases[i - 1].act) ? 'ap-flow' : phases[i - 1].fin === phases[i - 1].all ? 'bg-emerald-400' : 'bg-slate-600'}`} />}
                <button type="button" onClick={() => setPick(i)} className={`relative h-full w-full cursor-pointer overflow-hidden rounded-xl border bg-slate-800/80 p-3.5 text-left transition hover:bg-slate-800 ${p.act ? `${C.ring} ring-4 ring-cyan-400/20` : sel ? `${C.ring} ring-2 ring-white/10` : 'border-slate-700'}`}>
                  <span className={`absolute inset-x-3 top-0 h-1 rounded-b ${C.top}`} />
                  <div className="flex items-center justify-between">
                    <span className={`grid h-8 w-8 place-items-center rounded-lg ${p.act ? `${C.solid} text-white` : p.bad ? 'bg-red-500/20 text-red-300' : C.dark}`}>{p.act ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}</span>
                    {full ? <CheckCircle2 size={15} className="text-emerald-500" /> : p.bad ? <AlertTriangle size={15} className="text-red-500" /> : <span className="text-11.5 tabular-nums text-slate-400">{pct}%</span>}
                  </div>
                  <div className="mt-2.5 truncate text-14 font-semibold text-white">{(PH[p.ph.id] || [])[1] || p.ph.title}</div>
                  <div className="mt-1 flex items-center gap-1">{p.sts.map(({ st, x }) => <span key={st.key} title={`${short[st.key] || st.label}: ${(STATE[x.status] || STATE.waiting)[0]}`} className={`h-1.5 flex-1 rounded-full ${DOT[x.status] || DOT.waiting}`} />)}</div>
                  <div className="mt-1.5 flex items-center justify-between text-11.5 text-slate-400"><span className="tabular-nums">{p.fin} of {p.all} steps</span><span className={p.act ? 'font-semibold text-cyan-300' : p.bad ? 'font-semibold text-red-300' : full ? 'text-emerald-300' : ''}>{p.act ? 'Working' : p.bad ? 'Failed' : full ? 'Done' : 'Waiting'}</span></div>
                </button>
                {sel && <span aria-hidden className="absolute -bottom-[31px] left-1/2 h-3.5 w-3.5 -translate-x-1/2 rotate-45 bg-white" />}
              </li>
            </React.Fragment>);
        })}
      </ol>
      <div>
        <div className="min-w-0 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pb-1 pt-4">
            <h3 className="text-15 font-semibold text-slate-900">{P.ph.title}</h3>
            {P.ph.subtitle && <span className="text-12.5 text-slate-500">{P.ph.subtitle}</span>}
            <span className="ml-auto flex flex-wrap gap-1.5 text-11.5 font-medium">
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{P.sts.filter(({ x }) => x.status === 'done').length} done</span>
              {P.sts.some(({ x }) => x.status === 'failed') && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">{P.sts.filter(({ x }) => x.status === 'failed').length} failed</span>}
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{P.sts.filter(({ x }) => x.status === 'waiting').length} waiting</span>
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-700">{P.sts.filter(({ st }) => st.mode === 'ask').length} ask first</span>
            </span>
          </div>
          <div className="overflow-x-auto"><table className="w-full min-w-[920px] table-fixed text-13">
            <thead><tr className="text-left text-11.5 uppercase tracking-wide text-slate-400"><th className="w-[22%] px-5 py-2 font-medium">Step</th><th className="w-[196px] py-2 font-medium">Rule</th><th className="w-[104px] py-2 font-medium">Status</th><th className="px-5 py-2 font-medium">Last result</th><th className="hidden w-[22%] py-2 pr-5 font-medium 2xl:table-cell">Plans next</th><th className="w-[128px] py-2 pr-5 text-right font-medium">Action</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {P.sts.map(({ st, x }) => {
                const [lbl, tone, Icon, spin] = STATE[x.status] || STATE.waiting;
                const [ml, mc] = MODE[st.mode] || MODE.auto;
                const finished = ['done', 'failed', 'skipped'].includes(x.status) && x.note;
                const note = finished ? x.note : x.log?.length ? x.log[x.log.length - 1].text : (x.note || st.last_note);
                const link = (String(note || '').match(/https?:\/\/github\.com\/[^\s)]+/) || [])[0];
                return (
                  <tr key={st.key} className={x.status === 'running' ? 'bg-indigo-50/40' : ''}>
                    <td className="px-5 py-3.5 align-top"><div className="font-medium text-slate-900">{short[st.key] || st.label}</div>{st.why && <div className="mt-0.5 line-clamp-2 text-12 font-normal leading-snug text-slate-500" title={st.why}>{st.why}</div>}</td>
                    <td className="py-3 pr-3 align-top">{save ? <ModeSwitch value={st.mode} modes={st.modes} labels={{ auto: 'Auto', ask: 'Ask me', never: 'Off' }} disabled={busy === st.key} onChange={m => save({ policy: { [st.key]: m } }, st.key)} /> : <span className={`rounded-md px-2 py-0.5 text-11.5 font-medium ring-1 ${mc}`}>{ml}</span>}</td>
                    <td className="py-3 align-top"><span className={`inline-flex items-center gap-1.5 ${tone}`}><Icon size={14} className={spin} />{lbl}</span></td>
                    <td className="px-5 py-3 align-top leading-snug text-slate-700">{note ? <Clamp text={note} /> : <span className="text-slate-400">Not run yet</span>}{link && <a href={link} target="_blank" rel="noreferrer" className="mt-1 inline-flex font-semibold text-indigo-700 hover:underline">{/\/pull\//.test(link) ? 'Open the pull request to approve' : 'Open on GitHub to approve'}</a>}</td>
                    <td className="hidden py-3 pr-5 align-top text-12.5 leading-snug text-slate-500 2xl:table-cell">{st.will ? <Clamp text={st.will} lines={2} /> : <span className="text-slate-300">–</span>}</td>
                    <td className="pr-5 text-right align-top"><div className="flex flex-col items-end">{onRun && (() => {
                      const off = st.mode === 'never' || running;
                      const again = x.status === 'done' || x.status === 'skipped' || (x.status === 'waiting' && st.last_status === 'done');
                      return <button type="button" disabled={off} onClick={() => onRun(st.key)} title={running ? 'A run is going now. Stop it or wait for it to finish, then run this step on its own.' : off ? 'This step is switched off: set its rule to Auto or Ask me first' : again ? 'Run only this step again, now' : 'Run only this step now'} className={`mt-2.5 inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-12 font-semibold ${off ? 'cursor-not-allowed bg-slate-100 text-slate-400' : again ? 'cursor-pointer bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50' : 'cursor-pointer bg-emerald-600 text-white hover:bg-emerald-700'}`}>{again ? <RotateCcw size={12} /> : <Play size={12} />}{again ? 'Run again' : x.status === 'failed' ? 'Retry' : 'Run step'}</button>;
                    })()}{running && onSkip && ['waiting', 'running'].includes(x.status) && <button type="button" onClick={() => onSkip(st.key)} className="mt-1 inline-flex cursor-pointer items-center gap-1 py-1 text-12 font-semibold text-slate-400 hover:text-red-600"><SkipForward size={12} />Skip this step</button>}</div></td>
                  </tr>);
              })}
            </tbody>
          </table></div>
        </div>
        {running && lines.length > 0 && (
          <div className="border-t border-slate-100 bg-slate-50/70 px-5 py-3">
            <div className="mb-1.5 text-11.5 font-semibold uppercase tracking-wide text-slate-500">Live log</div>
            <ul className="space-y-1 font-mono text-12 leading-snug text-slate-600">
              {lines.slice(0, 5).map((l, i) => <li key={i} className="flex gap-2"><span className="shrink-0 text-slate-400">{ago(l.at)}</span><span className="shrink-0 text-indigo-700">{l.tag}</span><span className={l.bad ? 'text-red-700' : ''}>{l.text}</span></li>)}
            </ul>
          </div>)}
      </div>
    </section>
  );
}

/** A second row of tabs inside one tab, so a long tab shows one section at a time instead of a long scroll. */
export function SubTabs({ value, onChange, items }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-slate-200">
      {items.map(it => { const on = it.id === value; return (
        <button key={it.id} role="tab" aria-selected={on} type="button" onClick={() => onChange(it.id)}
          className={`-mb-px inline-flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-4 py-2.5 text-13.5 font-semibold transition ${on ? 'border-slate-900 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
          {it.label}{it.count != null && <span className={`rounded-full px-1.5 text-11.5 font-bold tabular-nums ${on ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600'}`}>{it.count}</span>}
        </button>); })}
    </div>
  );
}

/**
 * Where "Ask me first" is answered: everything that is waiting for a person, with the place to approve it, and the pull requests the agent
 * opened for code and text changes (they go live when merged on GitHub). Counts, links and notes come from the project's own data.
 */
const PR_RE = /https?:\/\/github\.com\/[^\s)]+\/(?:pull\/\d+|compare\/[^\s)]+)/;
export function ApprovalsPanel({ ov, last, short, go }) {
  const w = ov.waiting || {};
  const asks = ov.phases.flatMap(p => p.steps).filter(s => s.mode === 'ask');
  const prs = (last?.steps || []).map(x => ({ x, url: (String(x.note || '').match(PR_RE) || [])[0] })).filter(o => o.url);
  const rows = [
    [w.website_changes, 'website changes to apply', () => go('fixes', 'changes'), 'Review'],
    [w.social_posts, 'social posts to approve', () => go('content', 'social'), 'Review'],
    [w.keywords, 'keyword suggestions', () => go(null, null, '/keyword-management'), 'Open'],
    [w.backlink_toxic, 'toxic linking sites to review', () => go(null, null, '/backlink-audit'), 'Open'],
  ].filter(r => r[0]);
  const total = rows.reduce((a, r) => a + Number(r[0] || 0), 0) + prs.length;
  if (!asks.length && !total) return null;
  const items = [
    ...prs.map(({ x, url }) => ({ k: x.action, lab: `${short[x.action] || x.label}: change waiting on GitHub`, btn: 'Open pull request', href: url })),
    ...rows.map(([n, lab, fn, btn]) => ({ k: lab, lab: `${n} ${lab}`, btn, fn })),
  ];
  const act = 'shrink-0 cursor-pointer rounded-md bg-slate-900 px-2.5 py-1 text-12 font-semibold text-white hover:bg-slate-700';
  return (
    <section className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-white px-4 py-2.5 shadow-sm ${total ? 'border-amber-300' : 'border-slate-200'}`}>
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${total ? 'bg-amber-100 text-amber-600' : 'bg-emerald-100 text-emerald-600'}`}><CheckCircle2 size={15} /></span>
      <div className="text-13 font-semibold text-slate-900">{total ? `${total} waiting for your approval` : 'Nothing waiting for your approval'}</div>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        {items.map(it => (
          <span key={it.k} className="inline-flex max-w-full items-center gap-2 rounded-lg bg-amber-50 py-0.5 pl-2.5 pr-0.5 text-12.5 text-slate-700 ring-1 ring-amber-200">
            <span className="truncate">{it.lab}</span>
            {it.href ? <a href={it.href} target="_blank" rel="noreferrer" className={act}>{it.btn}</a> : <button type="button" onClick={it.fn} className={act}>{it.btn}</button>}
          </span>))}
      </div>
      <button type="button" onClick={() => go('plan')} title={asks.length ? `Set to “Ask me first”: ${asks.map(s => short[s.key] || s.label).join(', ')}` : 'No step is set to “Ask me first”'} className="shrink-0 cursor-pointer text-12.5 font-medium text-indigo-700 hover:underline">Change rules</button>
    </section>
  );
}

/** Earlier runs as a list you can open: when, how it went (done, nothing to do, failed), what it actually did, and each step's own note inside. */
export function RunHistory({ runs, when, short }) {
  const [open, setOpen] = useState(null);
  const [all, setAll] = useState(false);
  const list = all ? runs : runs.slice(0, 6);
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3.5">
        <h3 className="text-14 font-semibold text-slate-900">Earlier runs</h3>
        <p className="text-12.5 text-slate-500">{runs.length} recorded. Open a run to see what each step did.</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {list.map(r => {
          const st = r.steps || [];
          const did = st.filter(s => s.status === 'done');
          const bad = st.filter(s => s.status === 'failed');
          const idle = st.filter(s => s.status === 'skipped').length;
          const isOpen = open === r.at;
          return (
            <li key={r.at}>
              <button type="button" onClick={() => setOpen(isOpen ? null : r.at)} aria-expanded={isOpen} className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-left hover:bg-slate-50">
                <ChevronRight size={14} className={`shrink-0 text-slate-400 transition ${isOpen ? 'rotate-90' : ''}`} />
                <span className="w-40 shrink-0 text-13 font-semibold text-slate-900">{when(r.at)}</span>
                <span className="flex shrink-0 gap-1.5 text-11.5 font-semibold">
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">{did.length} done</span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{idle} nothing to do</span>
                  {bad.length > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-red-700">{bad.length} failed</span>}
                </span>
                <span className="min-w-0 flex-1 truncate text-12.5 text-slate-500">{did.slice(0, 3).map(s => short[s.action] || s.label).join(' · ')}{did.length > 3 ? ` · +${did.length - 3} more` : ''}</span>
              </button>
              {isOpen && (
                <ul className="space-y-2 bg-slate-50/70 px-5 py-3 pl-12">
                  {st.map(s => { const [lbl, tone, Icon] = STATE[s.status] || STATE.waiting; return (
                    <li key={s.action} className="grid grid-cols-[minmax(0,15rem)_6.5rem_minmax(0,1fr)] items-start gap-3 text-13">
                      <span className="font-medium text-slate-800">{short[s.action] || s.label}</span>
                      <span className={`inline-flex items-center gap-1.5 ${tone}`}><Icon size={13} />{lbl}</span>
                      <span className="leading-snug text-slate-600">{s.note || <span className="text-slate-400">–</span>}</span>
                    </li>); })}
                </ul>)}
            </li>);
        })}
      </ul>
      {runs.length > 6 && <div className="border-t border-slate-100 px-5 py-2.5"><button type="button" onClick={() => setAll(v => !v)} className="cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">{all ? 'Show fewer' : `Show all ${runs.length}`}</button></div>}
    </section>
  );
}

/** "Fix it manually": a brief for the person who fixes the problem by hand (the problem, why the agent cannot, where, what to do), with a copy button for a developer. */
export function ManualFix({ item, site, bid, Link }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const urls = (item.detail || []).map(x => (String(x).match(/https?:\/\/[^\s)]+/) || [])[0]).filter(Boolean);
  const brief = [`Problem: ${item.title}${item.level ? ` (${item.level})` : ''}`, site ? `Site: ${site}` : '', item.why ? `Why the agent could not fix it: ${item.why}` : '', item.how ? `What to do: ${item.how}` : '', (item.detail || []).length ? `Where:\n${item.detail.map(x => `- ${x}`).join('\n')}` : ''].filter(Boolean).join('\n');
  const copy = async () => { try { await navigator.clipboard.writeText(brief); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* the text is shown below to copy by hand */ } };
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="cursor-pointer whitespace-nowrap rounded-md bg-white px-3 py-1.5 text-12.5 font-semibold text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50">Fix it manually</button>
      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4" onClick={() => setOpen(false)} role="presentation">
          <div role="dialog" aria-modal="true" aria-label="Fix it manually" onClick={e => e.stopPropagation()} className="max-h-[90vh] w-full max-w-xl overflow-auto rounded-xl bg-white text-left shadow-xl">
            <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0 flex-1"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Fix it manually</div><h3 className="mt-0.5 text-15 font-semibold leading-snug text-slate-900">{item.title}</h3></div>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="cursor-pointer rounded-md px-2 py-1 text-18 leading-none text-slate-400 hover:bg-slate-100">×</button>
            </div>
            <div className="space-y-4 px-5 py-4 text-13">
              {item.why && <div><div className="mb-0.5 text-12 font-semibold uppercase tracking-wide text-slate-500">Why the agent cannot do it</div><p className="text-slate-700">{item.why}</p></div>}
              {item.how && <div><div className="mb-0.5 text-12 font-semibold uppercase tracking-wide text-slate-500">What to do</div><p className="text-slate-700">{item.how}</p></div>}
              {(item.detail || []).length > 0 && <div><div className="mb-0.5 text-12 font-semibold uppercase tracking-wide text-slate-500">Where</div><ul className="space-y-0.5 break-all text-slate-700">{item.detail.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
              <div><div className="mb-1 text-12 font-semibold uppercase tracking-wide text-slate-500">Brief for the developer</div><pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-12 text-slate-700 ring-1 ring-slate-200">{brief}</pre></div>
            </div>
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-5 py-3">
              <button type="button" onClick={copy} className="cursor-pointer rounded-md bg-slate-900 px-3 py-1.5 text-12.5 font-semibold text-white hover:bg-slate-700">{copied ? 'Copied' : 'Copy the brief'}</button>
              {urls[0] && <a href={urls[0]} target="_blank" rel="noreferrer" className="rounded-md px-3 py-1.5 text-12.5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Open the file</a>}
              <Link to={`/growth?project=${bid}#issues`} className="ml-auto text-12.5 font-medium text-indigo-700 hover:underline">Open in Growth Plan ›</Link>
            </div>
          </div>
        </div>)}
    </>
  );
}
