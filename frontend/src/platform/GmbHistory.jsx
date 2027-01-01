import React, { useState } from 'react';
import { CheckCircle2, CircleAlert, CircleDot, Hourglass } from 'lucide-react';
import { Button, ErrorNote, Segmented, SkPage } from './SeoUi';
import OutcomesPanel from './OutcomesPanel';
import { card, clock, KIND } from './GmbLive';
import { fmtDateTime, useApi } from './seoApi';

const LOOK = { ok: [CheckCircle2, 'text-emerald-600', 'Done'], wait: [Hourglass, 'text-amber-700', 'Waits'], bad: [CircleAlert, 'text-rose-600', 'Problem'], info: [CircleDot, 'text-slate-500', 'Note'] };
const WHO = [{ id: 'all', label: 'Everything', icon: false }, { id: 'people', label: 'By people', icon: false }, { id: 'auto', label: 'By itself', icon: false }, { id: 'bad', label: 'Problems', icon: false }];
const PAGE = 40;
const dayOf = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const More = ({ left, onMore }) => left > 0 && <div className="border-t border-slate-100 px-4 py-3 text-center"><Button size="sm" onClick={onMore}>Show more</Button></div>;

/** What happened, in plain words, by day. */
function Activity({ b }) {
  const q = useApi(`/businesses/${b.id}/gmb-engine/feed`);
  const [who, setWho] = useState('all');
  const [n, setN] = useState(PAGE);
  if (!q.data) return q.error ? <ErrorNote>{q.error.message}</ErrorNote> : <SkPage header={false} />;
  const all = q.data.filter(r => who === 'all' || (who === 'bad' ? r.tone === 'bad' : who === 'people' ? r.by : !r.by));
  const days = [];
  all.slice(0, n).forEach(r => { const k = dayOf(r.at); if (days.at(-1)?.[0] !== k) days.push([k, []]); days.at(-1)[1].push(r); });
  return (
    <section aria-label="What happened" className={card}>
      <div className="px-4 py-3"><Segmented size="sm" label="Show" value={who} onChange={(v) => { setWho(v); setN(PAGE); }} options={WHO} /></div>
      {!all.length && <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">{who === 'all' ? 'Nothing has happened yet.' : who === 'bad' ? 'No problems.' : 'Nothing here yet.'}</p>}
      {days.map(([k, rows]) => (
        <div key={k}><h3 className="border-y border-slate-100 bg-slate-50 px-4 py-1.5 text-12.5 font-bold text-slate-700">{k}</h3>
          <ul className="divide-y divide-slate-100">{rows.map(r => {
            const [Icon, tone, word] = LOOK[r.tone] || LOOK.info;
            return (
              <li key={r.id} className="flex items-start gap-3 px-4 py-2.5"><Icon size={16} role="img" aria-label={word} className={`mt-0.5 shrink-0 ${tone}`} />
                <div className="min-w-0 flex-1"><p className="text-13.5 font-semibold text-slate-900">{r.title}{r.by && <span className="font-normal text-slate-600"> by {r.by}</span>}</p>{r.text && <p className="break-words text-13 text-slate-600">{r.text}</p>}</div>
                <time dateTime={r.at} className="shrink-0 text-12.5 tabular-nums text-slate-600">{clock(r.at)}</time></li>);
          })}</ul></div>))}
      <More left={all.length - n} onMore={() => setN(x => x + PAGE)} />
    </section>);
}

/** Who said yes to exactly what. */
function Approved({ b }) {
  const q = useApi(`/businesses/${b.id}/autopilot/approvals`);
  const [n, setN] = useState(PAGE);
  if (!q.data) return q.error ? <ErrorNote>{q.error.message}</ErrorNote> : <SkPage header={false} />;
  return (
    <section aria-label="Approvals" className={card}>
      {!q.data.length && <p className="px-4 py-3 text-13 text-slate-700">Nothing has been approved yet.</p>}
      <ul className="divide-y divide-slate-100">{q.data.slice(0, n).map(a => (
        <li key={a.id} className="px-4 py-3"><p className="text-13.5 font-semibold text-slate-900">{KIND[a.kind] || 'Item'} <span className="font-normal text-slate-600">by {a.approved_by}, {fmtDateTime(a.approved_at)}{a.publish_at ? `. Goes out ${fmtDateTime(a.publish_at)}` : ''}</span></p>
          {a.text && <p className="line-clamp-3 break-words text-13 text-slate-700">{a.text}</p>}</li>))}</ul>
      <More left={q.data.length - n} onMore={() => setN(x => x + PAGE)} />
    </section>);
}

/** The past of the automation: what happened, who approved it, and what it changed. */
export default function GmbHistory({ b, view, onView }) {
  return (
    <div className="min-w-0 space-y-4">
      <Segmented label="History" value={view} onChange={onView} options={[{ id: 'activity', label: 'What happened', icon: false }, { id: 'approvals', label: 'Who approved what', icon: false }, { id: 'results', label: 'What worked', icon: false }]} />
      {view === 'activity' ? <Activity b={b} /> : view === 'approvals' ? <Approved b={b} /> : <OutcomesPanel />}
    </div>);
}
