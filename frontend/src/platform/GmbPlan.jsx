import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Play, Power, Square } from 'lucide-react';
import { Button, ErrorNote, PageTools, Segmented, SkPage } from './SeoUi';
import { Spark } from './StatBits';
import { Approvals, Bar, card, clock, day, Feed, Flow, Head, link, LiveStatus, useLive } from './GmbLive';
import { api, fmt, fmtDate, useApi } from './seoApi';

const TILES = [['views', 'Profile views'], ['calls', 'Calls'], ['directions', 'Directions'], ['website_clicks', 'Website clicks']];

function Results({ b, score }) {
  const perf = useApi(`/businesses/${b.id}/gbp/performance?days=28`);
  const d = perf.data;
  return (
    <section aria-label="Results on Google" className={card}>
      <Head title="Results on Google" note={d?.has_data ? `${fmtDate(d.start)} to ${fmtDate(d.end)}, against the 28 days before. Google reports these about 2 days late.` : null}><Link to="/gmb-profile/performance" className={link}>All figures</Link></Head>
      {perf.error && <div className="px-4 pb-3"><ErrorNote>{perf.error.message}</ErrorNote></div>}
      <dl className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 lg:grid-cols-5">
        <div className="col-span-2 bg-white px-4 py-3 lg:col-span-1"><dt className="text-12.5 text-slate-600">Local SEO score</dt>
          <dd className="mt-0.5 text-22 font-bold tabular-nums text-slate-900">{score ?? '—'}<span className="text-13 font-semibold text-slate-600"> of 100</span></dd>
          <dd className="mt-2"><span className="block h-1.5 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${score || 0}%` }} /></span></dd></div>
        {TILES.map(([k, name]) => {
          const m = (d?.metrics || []).find(x => x.key === k);
          const diff = !m || m.previous == null ? null : m.total - m.previous;
          return (
            <div key={k} className="flex items-end justify-between gap-2 bg-white px-4 py-3"><div className="min-w-0"><dt className="text-12.5 text-slate-600">{name}</dt>
              <dd className="mt-0.5 text-22 font-bold tabular-nums text-slate-900">{m ? fmt(m.total) : '—'}</dd>
              <dd className={`text-12.5 font-semibold ${diff > 0 ? 'text-emerald-700' : diff < 0 ? 'text-rose-700' : 'text-slate-600'}`}>{!d ? '' : !m ? 'No figures yet' : diff == null ? 'Nothing to compare yet' : diff === 0 ? 'Same as before' : `${fmt(Math.abs(diff))} ${diff > 0 ? 'more' : 'fewer'}`}</dd></div>
              {m && m.total > 0 && <span className="hidden sm:block"><Spark values={m.series} tone="#6658dd" width={72} height={32} /></span>}</div>);
        })}</dl>
    </section>);
}

const STATE = { approved: ['Approved', 'bg-emerald-50 text-emerald-700'], waiting: ['Waits for you', 'bg-amber-50 text-amber-800'], planned: ['Planned', 'bg-slate-100 text-slate-700'] };

function Calendar({ d }) {
  const [view, setView] = useState('coming');
  const [all, setAll] = useState(false);
  const rows = view === 'coming' ? d.coming : d.done;
  return (
    <section aria-label="Calendar" className={card}>
      <Head title={view === 'coming' ? 'Next 30 days' : 'Done in the last 30 days'}><Segmented size="sm" label="Show" value={view} onChange={(v) => { setView(v); setAll(false); }} options={[{ id: 'coming', label: 'Coming', icon: false, count: d.coming.length }, { id: 'done', label: 'Done', icon: false, count: d.counts.done }]} /></Head>
      {!rows.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">{view === 'coming' ? 'Nothing is planned. Switch automation on to fill this.' : 'Nothing has gone to Google in the last 30 days.'}</p> : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">{(all ? rows : rows.slice(0, 5)).map((x, i) => (
          <li key={i} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-13">
            <time dateTime={x.at} className="w-28 shrink-0 text-12.5 tabular-nums text-slate-600">{day(x.at)}, {clock(x.at)}</time>
            <span className="w-16 shrink-0 text-12.5 font-semibold text-slate-700">{x.kind}</span>
            <span className="min-w-0 flex-1 basis-32 break-words text-slate-900">{x.title}</span>
            {view === 'coming' ? <span className={`shrink-0 rounded px-1.5 py-0.5 text-12 font-semibold ${STATE[x.state][1]}`}>{STATE[x.state][0]}</span> : x.by && <span className="shrink-0 text-12.5 text-slate-500">{x.by}</span>}
          </li>))}</ul>)}
      {rows.length > 5 && <button type="button" onClick={() => setAll(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </section>);
}

function Todo({ needs, improve }) {
  const mine = needs.filter(n => !n.title.startsWith('Approve ')); // those have a card of their own
  const [view, setView] = useState(mine.length ? 'needs' : 'improve');
  const rows = view === 'needs' ? mine : improve;
  return (
    <section aria-label="To do" className={card}>
      <Head title={view === 'needs' ? 'Only you can do these' : 'What to improve'}><Segmented size="sm" label="Show" value={view} onChange={setView} options={[{ id: 'needs', label: 'Needs you', icon: false, count: mine.length }, { id: 'improve', label: 'Improve', icon: false, count: improve.length }]} /></Head>
      {!rows.length ? <p className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-13 text-slate-700"><CheckCircle2 size={15} className="text-emerald-600" aria-hidden="true" />{view === 'needs' ? 'Nothing needs you right now.' : 'Nothing important is missing.'}</p> : (
        <ul className="divide-y divide-slate-100 border-t border-slate-100">{rows.map(r => (
          <li key={r.title} className="flex items-start gap-3 px-4 py-2.5"><div className="min-w-0 flex-1"><p className="text-13.5 font-semibold text-slate-900">{r.title}</p><p className="text-12.5 text-slate-600">{r.why || r.fix}</p></div>
            <Link to={r.to || '/gmb-profile/local-seo'} aria-label={`${r.do || 'Open'}: ${r.title}`} className={link}>{r.do || 'Open'}</Link></li>))}</ul>)}
    </section>);
}

/** The strategy in one look: the goal, the area worked on, and how far each thing that counts is. The Strategy tab has the rest. */
function Strategy({ s }) {
  const now = !s.of ? 'Add the areas you want customers from.' : !s.read ? 'Your areas have not been read yet.' : s.focus ? `Next area to win: ${s.focus.name}.` : 'Every area is won.';
  return (
    <section aria-label="Strategy" className={card}>
      <Head title="Strategy: the first 3 on Google Maps in your areas" note={now}><Link to="?tab=strategy" className={link}>Open the strategy</Link></Head>
      <dl className="grid gap-px border-t border-slate-100 bg-slate-100 sm:grid-cols-2 xl:grid-cols-4">
        <div className="bg-white px-4 py-3"><dt className="text-12.5 text-slate-600">In the first 3</dt><dd className="mt-0.5 text-18 font-bold tabular-nums text-slate-900">{s.read ? `${s.first3} of ${s.cells}` : '—'}<span className="ml-2 text-12.5 font-normal text-slate-600">{s.read ? `${s.won} of ${s.of} areas won` : ''}</span></dd></div>
        {s.moves.map(m => <div key={m.key} className="bg-white px-4 py-3"><dt className="text-13 font-semibold text-slate-900">{m.title}</dt><dd className="mt-1.5 flex items-center gap-3"><Bar value={(m.done / m.of) * 100} tone={m.state === 'done' ? 'bg-emerald-500' : 'bg-indigo-500'} /><span className="shrink-0 text-12.5 tabular-nums text-slate-600">{m.done} of {m.of}</span></dd></div>)}
      </dl>
    </section>);
}

/** The first tab of GMB Automation, live: the state of this moment, the flow step by step, what waits for a yes, what just happened, the results, the calendar and the strategy in short. */
export default function GmbPlan({ b, inbox, onChanged }) {
  const plan = useApi(`/businesses/${b.id}/gmb-engine`);
  const live = useLive(b.id);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [message, setMessage] = useState(null);
  const d = plan.data;
  const L = live.data;
  const run = L?.run;
  const going = run?.state === 'running';

  // Whatever changed (a step ended, something was written, approved or sent) is read again at once, by whoever and wherever it was done.
  const mark = L && JSON.stringify([run?.id, run?.state, Object.keys(run?.results || {}).length, L.counts, L.enabled, L.paused, L.next_run, L.feed[0]?.id]);
  const before = useRef(null);
  useEffect(() => {
    if (!mark) return;
    if (before.current && before.current !== mark) { plan.reload(true); onChanged?.(); }
    before.current = mark;
  }, [mark]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (label, path, body, method = 'POST') => {
    setBusy(label); setProblem(null); setMessage(null);
    try { await api(`/businesses/${b.id}/${path}`, { method, body }); } catch (e) { setProblem(e.message); }
    await live.reload();
    setBusy(null);
  };
  if (!d || !L) return plan.error ? <ErrorNote>{plan.error.message}</ErrorNote> : live.lost ? <ErrorNote>The live state could not be read. Trying again.</ErrorNote> : <SkPage header={false} />;
  const failed = !going && Object.values(run?.results || {}).find(r => r.status === 'failed');
  return (
    <div className="min-w-0 space-y-4">
      <PageTools>{going ? <Button size="sm" icon={Square} busy={busy === 'stop'} disabled={run.stopping} title="Ends the run after the step it is at" onClick={() => act('stop', 'gmb-engine/stop', {})}>{run.stopping ? 'Stopping' : 'Stop'}</Button>
        : L.linked && !L.enabled ? <Button size="sm" variant="primary" icon={Power} busy={busy === 'on'} onClick={() => act('on', 'autopilot/settings', { enabled: true }, 'PUT')}>Switch on</Button>
          : <>{L.paused && <Button size="sm" icon={Play} busy={busy === 'resume'} onClick={() => act('resume', 'autopilot/settings', { paused: false }, 'PUT')}>Resume sending</Button>}
            <Button size="sm" variant="primary" icon={Play} busy={busy === 'run'} disabled={!L.linked} title="Runs the steps that are due, one after another" onClick={() => act('run', 'gmb-engine/start', {})}>Run now</Button></>}</PageTools>
      <LiveStatus live={live} steps={d.steps} />
      <ErrorNote>{problem || failed?.note}</ErrorNote>
      <Flow live={live} plan={d} busy={Boolean(busy)} onRun={(step) => act(step, 'gmb-engine/start', { step })} />
      <div className="grid items-start gap-4 lg:grid-cols-5">
        <div className="min-w-0 space-y-4 lg:col-span-3"><Approvals bid={b.id} items={inbox} message={message} onDone={(m) => { setMessage(m); live.reload(); onChanged?.(); }} /><Calendar d={d} /></div>
        <div className="min-w-0 space-y-4 lg:col-span-2"><Feed live={live} /><Todo needs={d.needs} improve={d.improve} /></div>
      </div>
      <Results b={b} score={d.score} />
      {d.strategy && <Strategy s={d.strategy} />}
    </div>);
}
