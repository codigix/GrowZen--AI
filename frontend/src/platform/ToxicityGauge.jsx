import React from 'react';

const TICKS = 21;
const MAX = 30; // the share of toxic backlinks at the end of the dial: far past the 10% that is already High

/**
 * A dial of the share of backlinks that come from toxic sites: a half ring of bars that fill up to the reading, coloured by the risk.
 * Low below 3%, Medium 3 to 10%, High above 10% (the same bands as the score beside it).
 */
export default function ToxicityGauge({ share, risk, color, toxic, total, domains }) {
  const W = 320, H = 180, cx = W / 2, cy = 150, r1 = 84, r2 = 112;
  const pct = share == null ? 0 : Math.max(0, Math.min(1, share / MAX));
  const lit = Math.round(pct * TICKS);
  const ticks = Array.from({ length: TICKS }, (_, i) => {
    const a = Math.PI - (i / (TICKS - 1)) * Math.PI; // from the left, over the top, to the right
    const on = i < lit || (i === 0 && share != null && share > 0);
    const tone = i / (TICKS - 1) * MAX < 3 ? '#10b981' : i / (TICKS - 1) * MAX < 10 ? '#f97316' : '#ef4444';
    return <line key={i} x1={cx + r1 * Math.cos(a)} y1={cy - r1 * Math.sin(a)} x2={cx + r2 * Math.cos(a)} y2={cy - r2 * Math.sin(a)} stroke={on ? (color || tone) : '#eef0f4'} strokeWidth="9" strokeLinecap="round" />;
  });
  const label = (v, txt) => {
    const a = Math.PI - (v / MAX) * Math.PI;
    return <text key={v} x={cx + (r2 + 16) * Math.cos(a)} y={cy - (r2 + 16) * Math.sin(a) + 4} textAnchor={v === 0 ? 'end' : v === MAX ? 'start' : 'middle'} className="fill-slate-500" style={{ fontSize: 11 }}>{txt}</text>;
  };
  return (
    <div className="h-full rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <div className="text-15 font-semibold text-slate-900">Toxicity indicator</div>
      <p className="mt-0.5 text-13 text-slate-500">Share of your backlinks that come from toxic sites</p>
      <div className="mx-auto mt-2 max-w-[340px]">
        <svg viewBox={`-30 0 ${W + 60} ${H}`} className="w-full" role="img" aria-label={share == null ? 'No reading yet' : `${share}% of backlinks are toxic: ${risk} risk`}>
          {ticks}
          {[[0, '0'], [10, '10%'], [20, '20%'], [30, '30%+']].map(([v, t]) => label(v, t))}
          <text x={cx} y={cy - 6} textAnchor="middle" className="fill-slate-900" style={{ fontSize: 30, fontWeight: 700 }}>{share == null ? '—' : `${share}%`}</text>
        </svg>
      </div>
      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-24 font-bold" style={{ color: color || '#64748b' }}>{risk || 'No reading'}</span>
        <span className="text-13 text-slate-500">risk{toxic != null && total ? ` · ${toxic.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} backlinks` : ''}{domains != null ? ` · ${domains} toxic domain${domains === 1 ? '' : 's'}` : ''}</span>
      </div>
      <div className="mt-3 flex gap-3 text-11.5 text-slate-500"><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />Low under 3%</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-orange-500" />Medium 3 to 10%</span><span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-red-500" />High over 10%</span></div>
    </div>
  );
}
