import React from 'react';
import { createPortal } from 'react-dom';

/**
 * The card that opens over a figure when the pointer rests on it: what the figure is, its current and previous value, and the difference.
 * `tip` = { desc?, rows: [[label, value], ...], diff?: { abs, pct }, note? }. A drop is red, a rise green.
 */
export default function StatTip({ tip, pos }) {
  if (!tip || !pos) return null;
  const d = tip.diff;
  const up = d && d.abs > 0, down = d && d.abs < 0;
  const fmt = (n) => Number(Math.abs(n)).toLocaleString('en-US');
  return createPortal(
    <div role="tooltip" style={{ position: 'fixed', zIndex: 80, left: pos.left, ...(pos.top != null ? { top: pos.top } : { bottom: pos.bottom }), width: 290 }} className="pointer-events-none rounded-lg bg-white p-3.5 text-13 text-slate-800 shadow-xl ring-1 ring-slate-200">
      {tip.desc && <p className="mb-2 border-b border-slate-100 pb-2 text-12.5 leading-snug text-slate-600">{tip.desc}</p>}
      {tip.rows.map(([label, value]) => <div key={label} className="flex items-baseline justify-between gap-4"><span>{label}</span><b className="tabular-nums text-slate-900">{value}</b></div>)}
      {d && (
        <div className="mt-2 flex items-baseline justify-between gap-4 border-t border-slate-200 pt-2"><span>Difference</span>
          <b className={`tabular-nums ${up ? 'text-emerald-600' : down ? 'text-red-600' : 'text-slate-700'}`}>{down ? '\u2212' : up ? '+' : ''}{fmt(d.abs)} ({d.pct == null ? 'n/a' : `${d.pct}%`})</b></div>)}
      {tip.note && <p className="mt-2 text-12 text-slate-500">{tip.note}</p>}
    </div>,
    document.body
  );
}
