import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CircleAlert, Play, Power, Square } from 'lucide-react';
import { Button, ErrorNote, PageTools, SkPage } from './SeoUi';
import { MonthDays, MonthGoals, MonthWork, Stand, useMonth } from './GmbMonth';
import { Approvals, card, Feed, Flow, link, LiveStatus, useLive } from './GmbLive';
import { api, useApi } from './seoApi';

/** Something that stops the work or has lost something, until a person sees to it. */
const Warning = ({ n }) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200">
    <CircleAlert size={17} aria-hidden="true" className="shrink-0 text-amber-700" />
    <p className="min-w-0 flex-1 basis-48 text-13 text-amber-900"><b className="font-semibold">{n.title}.</b> {n.why}</p>
    <Link to={n.to} aria-label={`${n.do}: ${n.title}`} className={link}>{n.do}</Link>
  </div>);

/** The first tab of GMB Automation. On top how it stands now, with the daily steps one press away; then what waits for a yes and the month day by day; beside them the month's goals, the numbers and what just happened. */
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
      <div className="grid items-start gap-4 min-[1360px]:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Approvals bid={b.id} items={inbox} message={message} onDone={(m) => { setMessage(m); live.reload(); onChanged?.(); }} />
          <ErrorNote>{month.error?.message}</ErrorNote>
          {M ? <><MonthDays b={b} m={month} onChanged={() => { live.reload(); onChanged?.(); }} /><MonthWork d={M} /></> : !month.error && <p role="status" className={`${card} px-4 py-3 text-13 text-slate-600`}>Reading this month's plan</p>}
        </div>
        <div className="min-w-0 space-y-4">
          {M && <><MonthGoals d={M} ask={d.needs.find(n => n.to === '?tab=reviews')} /><Stand b={b} s={M.stand} linked={L.linked} /></>}
          <Feed live={live} />
        </div>
      </div>
    </div>);
}
