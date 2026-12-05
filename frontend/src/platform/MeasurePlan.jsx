import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, CircleDashed, Info } from 'lucide-react';
import { Card, SkList, ErrorNote } from './SeoUi';
import { useApi } from './seoApi';

const TONE = { met: ['bg-emerald-500', 'text-emerald-700', 'bg-emerald-50 ring-emerald-200', 'Met'], open: ['bg-amber-400', 'text-amber-800', 'bg-amber-50 ring-amber-200', 'To do'], blocked: ['bg-slate-300', 'text-slate-600', 'bg-slate-50 ring-slate-200', 'Cannot measure yet'] };
const fmt = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US', { maximumFractionDigits: 1 }));

/** The growth plan of a sector that has its own real measurements (Blogs, Traffic, SXO, AI PR, ChatGPT): each measure against its target, and the tasks that follow from the ones not met. */
export default function MeasurePlan({ b, sector, name }) {
  const r = useApi(`/businesses/${b.id}/sector-plan/${sector}`);
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!r.data) return <SkList rows={3} />;
  const d = r.data;
  if (!d.available) {
    return (
      <Card title={`${name} growth plan`} subtitle="Targets and tasks for this sector alone">
        <div className="flex items-start gap-3 text-13 text-slate-600"><Info size={16} className="mt-0.5 shrink-0 text-slate-400" /><p>{d.note} Once it is connected, its targets and tasks will appear here, separate from every other sector.</p></div>
      </Card>);
  }
  return (
    <div className="space-y-4">
      <Card title={`${name} growth plan`} subtitle={`${d.met} of ${d.total} targets met. Figures come from this project's own stored data, nothing is estimated.`}
        action={<button type="button" onClick={() => r.reload(true)} className="cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">Refresh</button>}>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {d.measures.map(m => {
            const t = TONE[m.status] || TONE.open;
            return (
              <div key={m.key} className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
                <div className="flex items-start justify-between gap-2"><div className="text-13 font-semibold text-slate-900">{m.label}</div><span className={`shrink-0 rounded-full px-2 py-0.5 text-11 font-semibold ring-1 ring-inset ${t[2]} ${t[1]}`}>{t[3]}</span></div>
                <div className="mt-2 flex items-baseline gap-1.5"><span className="text-24 font-bold tabular-nums text-slate-900">{fmt(m.current)}</span><span className="text-13 text-slate-500">{m.lower ? 'aim at most' : 'of'} {fmt(m.target)} {m.unit}</span></div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={m.progress} aria-valuemin={0} aria-valuemax={100} aria-label={m.label}><div className={`h-full rounded-full ${t[0]}`} style={{ width: `${Math.max(m.current == null ? 0 : 4, m.progress)}%` }} /></div>
                <p className="mt-2 text-12 leading-snug text-slate-500">{m.note || m.why}</p>
              </div>);
          })}
        </div>
      </Card>
      <Card title="Tasks" subtitle="Each one disappears when a real reading shows its target is met.">
        {d.tasks.length === 0 ? <div className="flex items-center gap-2 text-13 text-emerald-700"><CheckCircle2 size={16} />Every target is met. Nothing to do here right now.</div> : (
          <ul className="divide-y divide-slate-100">{d.tasks.map(t => (
            <li key={t.title} className="flex flex-wrap items-center gap-3 py-2.5">
              <CircleDashed size={16} className="shrink-0 text-amber-500" />
              <div className="min-w-[240px] flex-1"><div className="text-13.5 font-semibold text-slate-900">{t.title}</div><div className="text-12.5 text-slate-600">{t.why}</div></div>
              <Link to={t.link} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Open<ArrowRight size={13} /></Link>
            </li>))}</ul>)}
      </Card>
    </div>
  );
}
