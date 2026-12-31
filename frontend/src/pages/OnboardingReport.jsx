import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown, ClipboardList, Loader2, Search } from 'lucide-react';
import { api } from '../platform/seoApi';

/** The business's Google Business Profile analysis and its plan of action, read from the latest audits and the work plan. */

const card = 'rounded-2xl border border-slate-200 bg-white shadow-sm';
const KINDS = [['gbp', 'Google profile'], ['rankings', 'Google Maps ranking'], ['citations', 'Business listings']];
const LEVEL = { critical: ['Critical', 'bg-rose-50 text-rose-700'], serious: ['Important', 'bg-amber-50 text-amber-800'], warning: ['Improve', 'bg-slate-100 text-slate-600'], info: ['Note', 'bg-slate-100 text-slate-500'] };
const ORDER = ['critical', 'serious', 'warning', 'info'];
const AREAS = ['gmb', 'reviews', 'rankings'];
const FIRST = 6; // lines shown before "Show all"

const Badge = ({ tone, children }) => <span className={`shrink-0 rounded-full px-2 py-0.5 text-11 font-semibold ${tone}`}>{children}</span>;
const Head = ({ icon: Icon, title, children }) => (
  <h3 className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3.5 text-13 font-bold text-slate-900"><Icon size={15} className="text-violet-600" />{title}<span className="ml-auto">{children}</span></h3>
);

function More({ items, render }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="divide-y divide-slate-100">{(all ? items : items.slice(0, FIRST)).map(render)}</ul>
      {items.length > FIRST && <button type="button" className="px-5 py-2.5 text-12 font-semibold text-violet-700 hover:underline cursor-pointer" onClick={() => setAll((v) => !v)}>{all ? 'Show less' : `Show all ${items.length}`}</button>}
    </>
  );
}

function Score({ name, audit }) {
  const done = audit?.status === 'done';
  const sample = audit?.data_source === 'sample';
  const tone = !done || sample ? 'text-slate-400' : audit.score >= 75 ? 'text-emerald-600' : audit.score >= 45 ? 'text-amber-600' : 'text-rose-600';
  return (
    <div className="rounded-xl border border-slate-200 px-4 py-3">
      <div className="text-12 font-semibold text-slate-600">{name}</div>
      <div className={`text-2xl font-extrabold ${tone}`}>{done ? audit.score : '–'}{done && <span className="text-12 font-semibold text-slate-400"> / 100</span>}</div>
      <div className="text-11 text-slate-500">{!audit ? 'Not run yet' : audit.status === 'running' ? 'Running now' : !done ? `Could not run: ${audit.error || 'unknown problem'}` : sample ? 'Sample data, not a real check' : `Checked ${new Date(audit.finished_at).toLocaleDateString()}`}</div>
    </div>
  );
}

function Task({ item }) {
  const [open, setOpen] = useState(false);
  const done = item.status === 'done';
  const { how, why } = item.detail || {};
  return (
    <li className="px-5 py-3">
      <button type="button" className="flex w-full items-start gap-3 text-left cursor-pointer" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ${done ? 'bg-emerald-500 text-white' : 'border-2 border-slate-300'}`}>{done && <Check size={12} />}</span>
        <span className="min-w-0 flex-1">
          <span className={`block text-13 font-semibold ${done ? 'text-slate-400 line-through' : 'text-slate-900'}`}>{item.title}</span>
          {item.due_date && !done && <span className="block text-11 text-slate-500">Due {new Date(item.due_date).toLocaleDateString()}</span>}
        </span>
        {!done && item.impact && <Badge tone={item.impact === 'High' ? 'bg-rose-50 text-rose-700' : item.impact === 'Medium' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}>{item.impact} impact</Badge>}
        <ChevronDown size={14} className={`mt-0.5 shrink-0 text-slate-400 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="ml-8 mt-2 space-y-1 text-12 text-slate-600">
          {why && <p><b className="text-slate-700">Why:</b> {why}</p>}
          <p><b className="text-slate-700">What to do:</b> {how || 'Open the growth plan for the details.'}</p>
        </div>
      )}
    </li>
  );
}

export default function AnalysisReport({ business, onRun }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const [plan, ...lists] = await Promise.all([api(`/businesses/${business.id}/workplan`), ...KINDS.map(([kind]) => api(`/businesses/${business.id}/audits?kind=${kind}&limit=1`))]);
      setData({ plan, audits: Object.fromEntries(KINDS.map(([kind], i) => [kind, lists[i][0]])) });
      setError('');
    } catch (e) { setError(e.message); }
  }, [business.id]);
  useEffect(() => { setData(null); load(); }, [load]);

  if (error) return <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-12 text-rose-700">{error} <button type="button" className="font-bold underline cursor-pointer" onClick={load}>Try again</button></p>;
  if (!data) return <p className="flex justify-center py-6"><Loader2 className="animate-spin text-violet-600" /></p>;

  const { plan, audits } = data;
  const real = (kind) => (audits[kind]?.status === 'done' && audits[kind].data_source !== 'sample' ? audits[kind] : null); // sample data is never shown as a finding
  const issues = [...(real('gbp')?.issues || [])].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  const scans = real('rankings')?.result?.scans || [];
  const directories = real('citations')?.result?.directories || [];
  const tasks = [...plan.items, ...plan.backlog_elsewhere].filter((i) => (AREAS.includes(i.area) || KINDS.some(([k]) => k === i.detail?.audit_kind)) && !['skipped', 'carried'].includes(i.status));
  const week = tasks.filter((i) => i.week_start === plan.current_week && i.status !== 'backlog');
  const later = tasks.filter((i) => !week.includes(i) && i.status !== 'done');
  const missing = KINDS.some(([kind]) => !audits[kind]);

  return (
    <>
      <section className={card}>
        <Head icon={Search} title="Analysis">{missing && <button type="button" className="text-12 font-semibold text-violet-700 hover:underline cursor-pointer" onClick={onRun}>Run the missing checks</button>}</Head>
        <div className="grid gap-3 px-5 py-4 sm:grid-cols-3">{KINDS.map(([kind, name]) => <Score key={kind} name={name} audit={audits[kind]} />)}</div>
        {real('gbp') && (
          <div className="border-t border-slate-100">
            <h4 className="px-5 pt-3 text-12 font-bold uppercase tracking-wide text-slate-500">What the profile needs</h4>
            {issues.length ? <More items={issues} render={(i) => (
              <li key={i.key || i.title} className="flex items-start gap-3 px-5 py-2.5">
                <Badge tone={(LEVEL[i.level] || LEVEL.info)[1]}>{(LEVEL[i.level] || LEVEL.info)[0]}</Badge>
                <div className="min-w-0"><div className="text-13 font-semibold text-slate-900">{i.title}</div>{i.fix && <div className="text-12 text-slate-500">{i.fix}</div>}</div>
              </li>
            )} /> : <p className="px-5 py-3 text-13 text-emerald-700">No problems found on the profile.</p>}
          </div>
        )}
        {scans.length > 0 && (
          <div className="border-t border-slate-100">
            <h4 className="px-5 pt-3 text-12 font-bold uppercase tracking-wide text-slate-500">Where you show on Google Maps</h4>
            <ul className="divide-y divide-slate-100">{scans.map((s) => (
              <li key={s.keyword} className="flex flex-wrap justify-between gap-2 px-5 py-2.5 text-13">
                <span className="font-semibold text-slate-900">{s.keyword}</span>
                <span className="text-slate-600">{s.found ? `Average position ${s.avg_rank} · top 3 at ${s.top3} point${s.top3 === 1 ? '' : 's'}` : 'Not found around your location'}</span>
              </li>
            ))}</ul>
          </div>
        )}
        {directories.length > 0 && (
          <div className="border-t border-slate-100">
            <h4 className="px-5 pt-3 text-12 font-bold uppercase tracking-wide text-slate-500">Listing sites</h4>
            <More items={directories} render={(d) => (
              <li key={d.directory} className="flex justify-between gap-3 px-5 py-2 text-13">
                <span className="text-slate-700">{d.directory}</span>
                <Badge tone={d.status === 'listed' ? 'bg-emerald-50 text-emerald-700' : d.status === 'inconsistent' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}>{d.status === 'listed' ? 'Listed' : d.status === 'inconsistent' ? 'Details differ' : 'Not found'}</Badge>
              </li>
            )} />
          </div>
        )}
      </section>

      <section className={card}>
        <Head icon={ClipboardList} title="Plan of action"><Link to="/growth" className="inline-flex items-center gap-1 text-12 font-semibold text-violet-700 hover:underline">Open growth plan <ArrowRight size={12} /></Link></Head>
        {!tasks.length && <p className="px-5 py-5 text-13 text-slate-500">No plan yet. It is built once the checks have run.</p>}
        {[['This week', week], ['Coming up', later]].map(([title, list]) => list.length > 0 && (
          <div key={title} className="border-b border-slate-100 last:border-b-0">
            <h4 className="px-5 pt-3 text-12 font-bold uppercase tracking-wide text-slate-500">{title} · {list.length}</h4>
            <More items={list} render={(i) => <Task key={i.id} item={i} />} />
          </div>
        ))}
      </section>
    </>
  );
}
