import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, Play, Power, Square } from 'lucide-react';
import { Button, ErrorNote, PageTools, SkPage } from './SeoUi';
import { Areas, Fixes, MonthDays, MonthPlan, Stand, useMonth, YourPart } from './GmbMonth';
import { Approvals, card, Feed, Flow, link, LiveStatus, useLive } from './GmbLive';
import { api, useApi } from './seoApi';

/** Something that stops the work or has lost something, until a person sees to it. */
const Warning = ({ n }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200">
    <CircleAlert size={17} aria-hidden="true" className="shrink-0 text-amber-700" />
    <p className="min-w-0 flex-1 basis-48 text-13 text-amber-900"><b className="font-semibold">{n.title}.</b> {n.why}</p>
    <Link to={n.to} aria-label={`${n.do}: ${n.title}`} className={link}>{n.do}</Link>
  </div>);

/** The first tab of GMB Automation. On top how it stands now, with the daily steps one press away. Under it two columns on a wide screen: on the left the month (its goals, day by day, the numbers),
 * on the right what needs a person (approvals, their part), the areas and what just happened. On a narrower screen one column, with what needs a person first. */
export default function GmbPlan({ b, inbox, onChanged }) {
  const plan = useApi(`/businesses/${b.id}/gmb-engine`);
  const month = useMonth(b.id);
  const live = useLive(b.id);
  const [busy, setBusy] = useState(null);
  const [problem, setProblem] = useState(null);
  const [message, setMessage] = useState(null);
  const [steps, setSteps] = useState(null); // open or closed by a person; until then open while a run goes on
  const d = plan.data;
  const L = live.data;
  const run = L?.run;
  const going = run?.state === 'running';

  // Whatever changed (a step ended, something was written, approved or sent) is read again at once, by whoever and wherever it was done.
  const mark = L && JSON.stringify([run?.id, run?.state, Object.keys(run?.results || {}).length, L.counts, L.enabled, L.paused, L.next_run, L.feed[0]?.id]);
  const before = useRef(null);
  useEffect(() => {
    if (!mark) return;
    if (before.current && before.current !== mark) { plan.reload(true); if (!going) month.reload(true); onChanged?.(); } // the month once a run is over, not after each of its steps
    before.current = mark;
  }, [mark]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (label, path, body, method = 'POST') => {
    setBusy(label); setProblem(null); setMessage(null);
    try { await api(`/businesses/${b.id}/${path}`, { method, body }); } catch (e) { setProblem(e.message); }
    await live.reload();
    setBusy(null);
  };
  if (!d || !L) return plan.error ? <ErrorNote>{plan.error.message}</ErrorNote> : live.lost ? <ErrorNote>The live state could not be read. Trying again.</ErrorNote> : <SkPage header={false} />;
  const showSteps = steps ?? going;
  const M = month.data;
  const failed = !going && Object.values(run?.results || {}).find(r => r.status === 'failed');
  const waiting = (inbox?.length > 0 || message) && <Approvals bid={b.id} items={inbox} message={message} onDone={(m) => { setMessage(m); live.reload(); onChanged?.(); }} />;
  return (
    <div className="min-w-0 space-y-4">
      <PageTools>{going ? <Button size="sm" icon={Square} busy={busy === 'stop'} disabled={run.stopping} title="Ends the run after the step it is at" onClick={() => act('stop', 'gmb-engine/stop', {})}>{run.stopping ? 'Stopping' : 'Stop'}</Button>
        : L.linked && !L.enabled ? <Button size="sm" variant="primary" icon={Power} busy={busy === 'on'} onClick={() => act('on', 'autopilot/settings', { enabled: true }, 'PUT')}>Switch on</Button>
          : <>{L.paused && <Button size="sm" icon={Play} busy={busy === 'resume'} onClick={() => act('resume', 'autopilot/settings', { paused: false }, 'PUT')}>Resume sending</Button>}
            <Button size="sm" variant="primary" icon={Play} busy={busy === 'run'} disabled={!L.linked} title="Runs the steps that are due, one after another" onClick={() => act('run', 'gmb-engine/start', {})}>Run now</Button></>}</PageTools>
      <LiveStatus live={live} steps={d.steps} open={showSteps} onOpen={() => setSteps(!showSteps)} />
      {showSteps && <Flow live={live} plan={d} busy={Boolean(busy)} onRun={(step) => act(step, 'gmb-engine/start', { step })} />}
      {d.needs.filter(n => n.urgent).map(n => <Warning key={n.title} n={n} />)}
      <ErrorNote>{problem || failed?.note}</ErrorNote>
      <ErrorNote>{month.error?.message}</ErrorNote>
      {!M && waiting}
      {M ? (
        /* Two columns from 1360px. Below that the two wrappers fall away and the cards stand in one column, in the order of their numbers. */
        <div className="flex flex-col gap-4 min-[1360px]:grid min-[1360px]:grid-cols-[minmax(0,1fr)_340px] min-[1360px]:items-start min-[1600px]:grid-cols-[minmax(0,1fr)_380px]">
          <div className="contents min-[1360px]:block min-[1360px]:min-w-0 min-[1360px]:space-y-4">
            <div className="order-1 min-w-0"><MonthPlan m={month} /></div>
            <div className="order-4 min-w-0"><MonthDays b={b} m={month} onChanged={() => { live.reload(); onChanged?.(); }} /></div>
            <div className="order-6 min-w-0"><Stand b={b} s={M.stand} linked={L.linked} /></div>
          </div>
          <div className="contents min-[1360px]:block min-[1360px]:min-w-0 min-[1360px]:space-y-4">
            {waiting && <div className="order-2 min-w-0">{waiting}</div>}
            {M.kind === 'current' && M.plan && <div className="order-3 min-w-0"><YourPart needs={d.needs} fixes={M.plan.improvements} /></div>}
            {M.kind === 'past' && M.plan?.improvements.length > 0 && <div className="order-5 min-w-0"><Fixes items={M.plan.improvements} /></div>}
            {M.plan && <div className="order-5 min-w-0"><Areas areas={M.plan.areas} past={M.kind === 'past'} /></div>}
            <div className="order-7 min-w-0"><Feed live={live} /></div>
          </div>
        </div>
      ) : !month.error && <p role="status" className={`${card} px-4 py-3 text-13 text-slate-600`}>Reading this month's plan</p>}
    </div>);
}
