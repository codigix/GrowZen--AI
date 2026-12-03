import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { resolveRange, setFilter, useReportFilter } from './reportFilter';

/**
 * A date range picker laid out like Google Analytics': a list of ready ranges on the left, start and end dates and a calendar on the right,
 * Cancel and Apply at the bottom. The choice is the page-wide report period (see reportFilter.js), so every page follows it.
 */
export const RANGES = [
  ['custom', 'Custom'], ['today', 'Today'], ['yesterday', 'Yesterday'], ['this_week', 'This week (Sun - Today)'], ['7d', 'Last 7 days'], ['last_week', 'Last week (Sun - Sat)'],
  ['28d', 'Last 28 days'], ['30d', 'Last 30 days'], ['this_month', 'This month'], ['last_month', 'Last month'], ['90d', 'Last 90 days'], ['180d', 'Last 6 months'],
  ['365d', 'Last 12 months'], ['this_year', 'This year (Jan - Today)'], ['last_year', 'Last year'], ['all', 'All time'],
];
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parse = (s) => (s ? new Date(`${s}T00:00:00`) : null);
const nice = (s, withYear = true) => (s ? parse(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) }) : '');
const MONTHS = (y, m) => new Date(y, m, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

function Month({ y, m, from, to, hover, onPick, onHover, max }) {
  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const cells = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => iso(new Date(y, m, i + 1)))];
  const end = to || hover; // while only the start is chosen, the range follows the pointer
  const lo = from && end ? (from <= end ? from : end) : from;
  const hi = from && end ? (from <= end ? end : from) : from;
  return (
    <div>
      <div className="mb-1.5 px-1 text-13 font-semibold uppercase tracking-wide text-slate-500">{MONTHS(y, m)}</div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-13">
        {cells.map((d, i) => {
          if (!d) return <span key={`e${i}`} />;
          const future = d > max;
          const inRange = lo && hi && d >= lo && d <= hi;
          const edge = d === lo || d === hi;
          return (
            <button key={d} type="button" disabled={future} onClick={() => onPick(d)} onMouseEnter={() => onHover(d)} aria-label={nice(d)} aria-pressed={edge}
              className={`h-8 cursor-pointer text-13 tabular-nums transition-colors disabled:cursor-default disabled:text-slate-300 ${edge ? 'rounded-full bg-indigo-600 font-semibold text-white' : inRange ? 'bg-indigo-50 text-slate-800' : 'rounded-full text-slate-700 hover:bg-slate-100'} ${inRange && d === lo && !edge ? 'rounded-l-full' : ''}`}>
              {Number(d.slice(8))}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export default function DateRangePicker({ className = '' }) {
  const f = useReportFilter();
  const today = iso(new Date());
  const current = useMemo(() => {
    const preset = f.preset === 'default' ? '28d' : f.preset;
    const r = resolveRange({ ...f, preset }) || resolveRange({ preset: '28d' });
    return { preset: RANGES.some(x => x[0] === preset) ? preset : 'custom', from: r.from, to: r.to };
  }, [f]);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(current);
  const [pending, setPending] = useState(false); // the start is picked, the end is not
  const [hover, setHover] = useState(null);
  const [view, setView] = useState(() => { const d = parse(current.from); return { y: d.getFullYear(), m: d.getMonth() }; });
  const box = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const out = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', out); document.removeEventListener('keydown', esc); };
  }, [open]);

  const openIt = () => { setDraft(current); setPending(false); setHover(null); const d = parse(current.from); setView({ y: d.getFullYear(), m: d.getMonth() }); setOpen(true); };
  const choose = (k) => {
    if (k === 'custom') { setDraft(d => ({ ...d, preset: 'custom' })); return; }
    const r = resolveRange({ preset: k });
    setDraft({ preset: k, from: r.from, to: r.to }); setPending(false);
    const d = parse(r.from); setView({ y: d.getFullYear(), m: d.getMonth() });
  };
  const pick = (d) => {
    if (!pending) { setDraft({ preset: 'custom', from: d, to: d }); setPending(true); return; }
    const [a, b] = d < draft.from ? [d, draft.from] : [draft.from, d];
    setDraft({ preset: 'custom', from: a, to: b }); setPending(false); setHover(null);
  };
  const typed = (key, v) => {
    if (!v) return;
    setPending(false);
    setDraft(d => { const n = { ...d, preset: 'custom', [key]: v }; if (n.from > n.to) { if (key === 'from') n.to = v; else n.from = v; } return n; });
  };
  const apply = () => {
    if (draft.preset === 'custom') setFilter({ preset: 'custom', from: draft.from, to: draft.to });
    else setFilter({ preset: draft.preset, from: '', to: '' });
    setOpen(false);
  };
  const shift = (n) => setView(v => { const d = new Date(v.y, v.m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const next = new Date(view.y, view.m + 1, 1);
  const label = (RANGES.find(x => x[0] === current.preset) || RANGES[0])[1].replace(/ \(.*\)$/, '');
  const field = 'h-10 w-[150px] rounded-md border border-slate-300 bg-white px-2.5 text-13 text-slate-900 outline-none focus:border-indigo-500';

  return (
    <div className={`relative ${className}`} ref={box}>
      <span className="mb-1 block text-12 font-semibold text-slate-600">Period</span>
      <button type="button" onClick={() => (open ? setOpen(false) : openIt())} aria-haspopup="dialog" aria-expanded={open}
        className="flex h-9 min-w-[270px] cursor-pointer items-center gap-2 rounded bg-white px-3 text-13 text-slate-900 ring-1 ring-inset ring-slate-300 hover:ring-slate-400">
        <Calendar size={14} className="text-slate-500" />
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-11 font-semibold text-slate-600">{label}</span>
        <span className="tabular-nums">{nice(current.from, false)}{current.from !== current.to ? ` - ${nice(current.to)}` : `, ${parse(current.from).getFullYear()}`}</span>
        <ChevronDown size={14} className="ml-auto text-slate-500" />
      </button>
      {open && (
        <div role="dialog" aria-label="Choose the period" className="absolute right-0 top-full z-50 mt-2 w-[680px] max-w-[92vw] overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-slate-200">
          <div className="flex">
            <ul className="max-h-[440px] w-56 shrink-0 overflow-y-auto border-r border-slate-200 py-1" role="listbox" aria-label="Ready ranges">
              {RANGES.map(([k, l], i) => (
                <li key={k} role="option" aria-selected={draft.preset === k}>
                  <button type="button" onClick={() => choose(k)} className={`block w-full cursor-pointer px-4 py-2.5 text-left text-14 ${draft.preset === k ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-slate-800 hover:bg-slate-50'} ${i === 0 ? 'border-b border-slate-200' : ''}`}>{l}</button>
                </li>))}
            </ul>
            <div className="min-w-0 flex-1 p-4">
              <div className="flex items-end gap-2">
                <label className="block"><span className="mb-1 block text-12 text-slate-500">Start date</span><input type="date" className={field} value={draft.from} max={draft.to || today} onChange={e => typed('from', e.target.value)} aria-label="Start date" /></label>
                <span className="pb-2.5 text-slate-400">–</span>
                <label className="block"><span className="mb-1 block text-12 text-slate-500">End date</span><input type="date" className={field} value={draft.to} min={draft.from} max={today} onChange={e => typed('to', e.target.value)} aria-label="End date" /></label>
              </div>
              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2 text-12 text-slate-500">
                <button type="button" onClick={() => shift(-1)} aria-label="Earlier months" className="cursor-pointer rounded p-1 hover:bg-slate-100"><ChevronLeft size={16} /></button>
                <span>{pending ? 'Now choose the end date' : 'Choose a start and an end date'}</span>
                <button type="button" onClick={() => shift(1)} aria-label="Later months" disabled={iso(next) > today} className="cursor-pointer rounded p-1 hover:bg-slate-100 disabled:opacity-30"><ChevronRight size={16} /></button>
              </div>
              <div className="mt-2 grid grid-cols-7 text-center text-12 font-semibold text-slate-500">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <span key={i}>{d}</span>)}</div>
              <div className="mt-2 max-h-[300px] space-y-4 overflow-y-auto pr-1" onMouseLeave={() => setHover(null)}>
                <Month y={view.y} m={view.m} from={draft.from} to={pending ? null : draft.to} hover={pending ? hover : null} onPick={pick} onHover={setHover} max={today} />
                <Month y={next.getFullYear()} m={next.getMonth()} from={draft.from} to={pending ? null : draft.to} hover={pending ? hover : null} onPick={pick} onHover={setHover} max={today} />
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 border-t border-slate-200 px-4 py-3">
            <button type="button" onClick={() => setOpen(false)} className="cursor-pointer rounded px-4 py-2 text-14 font-semibold text-indigo-700 hover:bg-indigo-50">Cancel</button>
            <button type="button" onClick={apply} className="cursor-pointer rounded bg-indigo-600 px-4 py-2 text-14 font-semibold text-white hover:bg-indigo-700">Apply</button>
          </div>
        </div>
      )}
    </div>
  );
}
