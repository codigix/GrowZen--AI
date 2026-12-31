import React from 'react';

/** Where a prepared item stands and how much care it needs, in the same words on every page. */
const STATUS = {
  pending: ['Waiting for approval', 'bg-amber-50 text-amber-800'],
  scheduled: ['Scheduled', 'bg-indigo-50 text-indigo-700'],
  approved: ['Being sent', 'bg-indigo-50 text-indigo-700'],
  unknown: ['Checking with Google', 'bg-amber-50 text-amber-800'],
  applied: ['Done', 'bg-emerald-50 text-emerald-800'],
  failed: ['Not sent', 'bg-rose-50 text-rose-700'],
  rejected: ['Rejected', 'bg-slate-100 text-slate-700'],
  handoff: ['To do by hand', 'bg-slate-100 text-slate-700']
};
const RISK = { low: ['Low risk', 'bg-emerald-50 text-emerald-800'], high: ['High risk', 'bg-rose-50 text-rose-700'] };
const box = 'inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-11.5 font-semibold leading-tight';

export function StatusBadge({ status }) {
  const s = STATUS[status];
  return s ? <span className={`${box} ${s[1]}`}>{s[0]}</span> : null;
}

export function RiskBadge({ risk, why }) {
  const r = RISK[risk];
  return r ? <span className={`${box} ${r[1]}`} title={why || undefined}>{r[0]}</span> : null;
}

/** The code and time of a failure, to look up or quote. */
export const failureNote = (result, fmt) => [result?.code && `Code ${result.code}`, result?.at && fmt(result.at)].filter(Boolean).join(', ');
