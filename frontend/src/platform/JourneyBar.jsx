import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ChevronRight, Circle, Lock, Map as MapIcon } from 'lucide-react';
import { Drawer } from './SeoUi';
import { useApi } from './seoApi';

const arr = (v) => (Array.isArray(v) ? v : []);
const Icon = ({ s }) => (s === 'done' ? <span className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-700 inline-flex items-center justify-center shrink-0"><Check size={13} /></span>
  : s === 'blocked' ? <span className="w-6 h-6 rounded-full bg-slate-100 text-slate-400 inline-flex items-center justify-center shrink-0"><Lock size={12} /></span>
    : <span className="w-6 h-6 rounded-full bg-indigo-50 text-indigo-600 inline-flex items-center justify-center shrink-0"><Circle size={10} fill="currentColor" /></span>);

export function useFlow(bid) { return useApi(bid ? `/businesses/${bid}/flow` : null); }

// SEO and GMB are separate: the journey a page shows holds only the steps of its own side, so "Next:" never leads into the other one.
const GMB_STEPS = new Set(['google', 'publish', 'reviews']);
const gmbLink = (l) => /^\/(gmb|google-posts|media-management|reviews|plan\/gmb|rank-tracking\/geo)/.test(l || '');
export const sideOf = (key) => (GMB_STEPS.has(key) ? 'gmb' : 'seo');
function scope(d, side) {
  if (!d || !side) return d;
  const steps = arr(d.steps).filter(x => sideOf(x.key) === side).map((x, i) => ({ ...x, order: i + 1 }));
  const done = steps.filter(x => x.status === 'done').length;
  const n = steps.find(x => x.status === 'todo') || steps.find(x => x.status === 'blocked');
  return { ...d, steps, done, total: steps.length, percent: steps.length ? Math.round((done / steps.length) * 100) : 0,
    next: n ? { key: n.key, title: n.title, link: n.link, detail: n.detail, order: n.order, blocked_by: n.waiting_for } : null, rhythm: arr(d.rhythm).filter(r => gmbLink(r.link) === (side === 'gmb')) };
}

const STATE = { done: ['Done', 'bg-emerald-50 text-emerald-700'], blocked: ['Waiting on an earlier step', 'bg-amber-50 text-amber-800'], todo: ['To do', 'bg-indigo-50 text-indigo-700'] };

/** One step inside the side panel: a row that opens to what it is, why it matters, what it needs first, and the button to do it. */
function StepRow({ s, total, open, onToggle, onClose }) {
  return (
    <li className="rounded-lg border border-slate-200 bg-white">
      <button type="button" onClick={onToggle} aria-expanded={open} className="w-full flex items-center gap-3 text-left px-3 py-2.5 cursor-pointer hover:bg-slate-50 rounded-lg">
        <Icon s={s.status} />
        <span className="min-w-0 flex-1"><span className={`block text-14 font-medium ${s.status === 'done' ? 'text-slate-500' : 'text-slate-900'}`}>{s.order}. {s.title}</span><span className="block text-12 text-slate-500 truncate">{s.detail}</span></span>
        <ChevronRight size={15} className={`text-slate-400 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && <div className="px-3 pb-3"><StepDetail s={s} onClose={onClose} /></div>}
    </li>
  );
}

function StepDetail({ s, onClose }) {
  const [label, cls] = STATE[s.status] || STATE.todo;
  const first = s.status === 'blocked' && s.waiting_for?.[0];
  return (
        <div className="grid gap-3 text-13 text-slate-700">
          <span className={`inline-flex w-fit items-center rounded-full px-2.5 py-0.5 text-12 font-semibold ${cls}`}>{label}</span>
          <p><span className="font-semibold text-slate-900">Where you are: </span>{s.detail}</p>
          <p><span className="font-semibold text-slate-900">Why it matters: </span>{s.why}</p>
          {s.requires.length > 0 && (
            <ul className="grid gap-1.5"><li className="text-12 font-semibold uppercase tracking-wide text-slate-500">Needs first</li>{s.requires.map(r => (
              <li key={r.key} className={`flex items-center gap-2 ${r.done ? 'text-emerald-700' : 'text-amber-800 font-medium'}`}>{r.done ? <Check size={13} /> : <Lock size={12} />}{r.title}{r.done || !r.link ? null : <Link to={r.link} onClick={onClose} className="ml-auto text-12.5 font-semibold text-indigo-600 hover:underline">Open</Link>}</li>))}</ul>
          )}
          <Link to={first ? first.link : s.link} onClick={onClose} className="w-fit">
            <span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 text-white text-13 font-semibold hover:bg-indigo-700">{first ? `Do this first: ${first.title}` : s.status === 'done' ? 'Open' : 'Do this step'}<ArrowRight size={14} /></span>
          </Link>
        </div>
  );
}

/** Where every project stands: { [businessId]: { done, total, percent, next: { order, title } } } (one request for all of them). */
export function useJourneys() { return useApi('/flow/projects').data?.projects || {}; }

/** One project's journey in a panel on the right: progress, the next step, and all ten steps (each opens to its detail). */
export function JourneyDrawer({ bid, name, open, onClose, side = null }) {
  const f = useFlow(open ? bid : null);
  const [cur, setCur] = useState(null);
  const d = scope(f.data, side);
  const close = () => { setCur(null); onClose(); };
  const show = cur === null ? d?.next?.key : cur;
  return (
    <Drawer open={open} onClose={close} width="max-w-md" title={name ? `${name}: journey` : 'Project journey'} subtitle={d ? `${d.done} of ${d.total} steps done` : ''}>
      {!d ? <div className="h-40 rounded-xl bg-slate-100 animate-pulse" role="status" aria-busy="true" /> : (
        <div className="grid gap-3">
          <div className="rounded-lg bg-white border border-slate-200 p-3">
            <div className="h-2 rounded-full bg-slate-100 overflow-hidden"><div className="h-full bg-emerald-500 rounded-full" style={{ width: `${d.percent}%` }} /></div>
            {d.next && <Link to={d.next.link} onClick={close} className="mt-3 inline-flex"><span className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-indigo-600 text-white text-13 font-semibold hover:bg-indigo-700">Next: {d.next.title}<ArrowRight size={14} /></span></Link>}
          </div>
          {d.approvals_waiting > 0 && <p className="text-12.5 text-violet-800 bg-violet-50 border border-violet-100 rounded-lg px-3 py-2">{d.approvals_waiting} prepared item{d.approvals_waiting === 1 ? '' : 's'} wait for your approval. Nothing is published until you approve it.</p>}
          {d.stage && <p className="text-13 text-slate-700"><span className="font-semibold text-slate-900">Where this profile is: </span>{d.stage}.</p>}
          <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">{d.steps.map(st => <StepRow key={st.key} s={st} total={d.total} open={show === st.key} onToggle={() => setCur(show === st.key ? '' : st.key)} onClose={close} />)}</ol>
          {d.rhythm?.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-white p-3">
              <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">The rhythm: what to repeat, and when</div>
              <ul className="mt-2 divide-y divide-slate-100">{d.rhythm.map(r => (
                <li key={r.key} className="flex items-center gap-2 py-1.5 text-13">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${!r.unlocked ? 'bg-slate-300' : r.due ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                  <span className="min-w-0 flex-1"><span className="block text-slate-900">{r.title}</span><span className="block text-12 text-slate-500">Every {r.every_days} days · {r.last_days_ago == null ? 'never done' : r.last_days_ago === 0 ? 'done today' : `last ${r.last_days_ago} days ago`}</span></span>
                  {r.unlocked ? <Link to={r.link} onClick={close} className={`shrink-0 text-12.5 font-semibold hover:underline ${r.due ? 'text-amber-700' : 'text-indigo-700'}`}>{r.due ? 'Due now' : 'Open'}</Link> : <span className="shrink-0 text-12 text-slate-400">After its step</span>}
                </li>
              ))}</ul>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}

/** A button showing a project's current stage ("Step 4 · Choose keywords"). It opens that project's journey on the right. */
export function JourneyButton({ bid, name, stage, link = false }) {
  const [open, setOpen] = useState(false);
  const label = !stage ? 'Journey' : stage.next ? `Step ${stage.next.order} · ${stage.next.title}` : 'Journey done';
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOpen(true); }} aria-haspopup="dialog" title={stage ? `${stage.done} of ${stage.total} steps done` : 'Open the project journey'}
        className={link ? 'font-semibold text-indigo-700 hover:underline cursor-pointer text-left' : 'h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-13 font-medium text-emerald-800 ring-1 ring-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 cursor-pointer whitespace-nowrap'}>
        {!link && <MapIcon size={13} />}{label}
      </button>
      {open && <JourneyDrawer bid={bid} name={name} open onClose={() => setOpen(false)} />}
    </>
  );
}

/** A slim bar at the top of a page: which step this page belongs to, what it needs first, and what comes next. */
export function StepBar({ bid, step }) {
  const f = useFlow(bid);
  const [panel, setPanel] = useState(false);
  const keys = String(step || '').split('|'); // "connect|track": the page serves the first of them that is not done yet
  const side = sideOf(keys[0]);
  const d = scope(f.data, side);
  const here = d && (keys.map(k => arr(d.steps).find(x => x.key === k)).find(x => x && x.status !== 'done') || arr(d.steps).find(x => x.key === keys[keys.length - 1]));
  step = here?.key || keys[0];
  const s = d && arr(d.steps).find(x => x.key === step);
  if (!s) return null;
  const upNext = d.next && d.next.key !== step ? d.next : null;
  const tone = s.status === 'done' ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : s.status === 'blocked' ? 'border-amber-200 bg-amber-50 text-amber-900 hover:bg-amber-100' : 'border-indigo-200 bg-indigo-50 text-indigo-800 hover:bg-indigo-100';
  return (
    <>
      <button type="button" onClick={() => setPanel(true)} aria-haspopup="dialog" title={`${s.detail || ''} Open this project's journey and status.`}
        className={`h-8 px-3 rounded-lg border inline-flex items-center gap-1.5 text-12.5 font-semibold cursor-pointer ${tone}`}>
        <MapIcon size={13} />Step {s.order} of {d.total}: {s.title}
      </button>
      {upNext && <Link to={upNext.link} title={upNext.detail} className="h-8 px-3 rounded-lg inline-flex items-center gap-1.5 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 bg-white hover:bg-indigo-50">Next: {upNext.title}<ArrowRight size={13} /></Link>}
      {panel && <JourneyDrawer bid={bid} open onClose={() => setPanel(false)} side={side} />}
    </>
  );
}
