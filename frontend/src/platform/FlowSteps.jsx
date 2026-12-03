import React from 'react';
import { Check } from 'lucide-react';

/** The steps of a job in order, each with what is done so far; the first step that is not finished is the one to do now. steps: [{ title, detail, done, to? }] */
export default function FlowSteps({ steps }) {
  const now = steps.findIndex(s => !s.done);
  return (
    <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label="Steps">
      {steps.map((s, i) => {
        const cur = i === now;
        return (
          <li key={s.title} className={`flex items-start gap-3 rounded-xl p-3 ring-1 ring-inset ${s.done ? 'bg-emerald-50/50 ring-emerald-200' : cur ? 'bg-indigo-50/60 ring-indigo-300' : 'bg-white ring-slate-200'}`} aria-current={cur ? 'step' : undefined}>
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-12 font-bold ${s.done ? 'bg-emerald-500 text-white' : cur ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{s.done ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
            <span className="min-w-0">
              <span className={`block text-13 font-semibold ${cur ? 'text-indigo-900' : 'text-slate-900'}`}>{s.title}{cur && <span className="ml-1.5 rounded bg-indigo-600 px-1.5 py-0.5 text-10 font-semibold uppercase tracking-wide text-white">Next</span>}</span>
              <span className="mt-0.5 block text-12 leading-snug text-slate-600">{s.detail}</span>
            </span>
          </li>);
      })}
    </ol>
  );
}
