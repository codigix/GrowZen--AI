import React, { useState } from 'react';
import { CheckCircle2, ChevronRight, FileQuestion } from 'lucide-react';

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '');
const pathOf = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '') || '/';

/** What the site lacks and where it belongs, from the last crawl (the autopilot's "Find what is missing" step). Nothing here is changed on the site. */
export default function SiteGapsPanel({ gaps }) {
  const [open, setOpen] = useState('');
  const [all, setAll] = useState(false);
  if (!gaps) return <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200 text-13 text-slate-500">Nothing yet. The report is made by the “Find what is missing” step after the site audit: run the autopilot once.</div>;
  const labelOf = {}; Object.values(gaps.page_gaps || []).forEach(r => r.gaps.forEach(g => { labelOf[g.code] = g.what; }));
  const totals = Object.entries(gaps.totals || {}).sort((a, b) => b[1] - a[1]);
  const rows = all ? gaps.page_gaps : (gaps.page_gaps || []).slice(0, 20);
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h3 className="text-15 font-semibold text-slate-900">{gaps.pages_with_gaps} of {gaps.pages} pages lack something</h3>
          <span className="text-12 text-slate-500">Read from the crawl on {when(gaps.at)}. Nothing is changed on the site by this report.</span>
        </div>
        {totals.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{totals.map(([code, n]) => <span key={code} className="rounded-full bg-amber-50 px-2.5 py-1 text-12 font-semibold text-amber-800 ring-1 ring-amber-200">{labelOf[code] || code}: {n}</span>)}</div>}
      </div>

      <div className="rounded-xl bg-white ring-1 ring-slate-200">
        <div className="border-b border-slate-100 px-4 py-2.5 text-13 font-semibold text-slate-900">Standard pages the site does not have</div>
        {(gaps.site_gaps || []).length === 0
          ? <p className="flex items-center gap-2 px-4 py-3 text-13 text-emerald-700"><CheckCircle2 size={15} /> About, Contact, Services, Privacy, Terms, FAQ and Blog are all there, or linked from a page.</p>
          : <ul className="divide-y divide-slate-100">{gaps.site_gaps.map(s => (
            <li key={s.code} className="flex items-start gap-3 px-4 py-2.5 text-13"><FileQuestion size={16} className="mt-0.5 shrink-0 text-amber-600" /><div className="min-w-0"><div className="font-medium text-slate-900">{s.label}</div><div className="text-slate-600">{s.why}</div><div className="text-12 text-slate-500">{s.action}</div></div></li>))}</ul>}
      </div>

      <div className="rounded-xl bg-white ring-1 ring-slate-200">
        <div className="border-b border-slate-100 px-4 py-2.5 text-13 font-semibold text-slate-900">Pages and what each lacks <span className="font-normal text-slate-500">(most gaps first)</span></div>
        {rows.length === 0 ? <p className="flex items-center gap-2 px-4 py-3 text-13 text-emerald-700"><CheckCircle2 size={15} /> No crawled page lacks any of the checked parts.</p> : (
          <ul className="divide-y divide-slate-100">{rows.map(r => (
            <li key={r.url}>
              <button type="button" onClick={() => setOpen(open === r.url ? '' : r.url)} className="flex w-full cursor-pointer items-center gap-2 px-4 py-2.5 text-left hover:bg-slate-50">
                <ChevronRight size={14} className={`shrink-0 text-slate-400 transition-transform ${open === r.url ? 'rotate-90' : ''}`} />
                <span className="min-w-0 flex-1 truncate text-13 font-medium text-slate-900">{pathOf(r.url)}</span>
                <span className="shrink-0 rounded-full bg-amber-50 px-2 text-12 font-semibold text-amber-800">{r.gaps.length}</span>
              </button>
              {open === r.url && <ul className="space-y-1.5 bg-slate-50 px-10 py-3">{r.gaps.map(g => <li key={g.code} className="text-13"><b className="text-slate-900">{g.what}.</b> <span className="text-slate-600">{g.where}</span> <span className={`ml-1 rounded px-1.5 py-0.5 text-11 font-semibold ${g.handled_by && !g.handled_by.startsWith('A person') ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-200 text-slate-600'}`}>{g.handled_by || 'A person'}</span></li>)}</ul>}
            </li>))}</ul>)}
        {!all && (gaps.page_gaps || []).length > 20 && <button type="button" onClick={() => setAll(true)} className="w-full cursor-pointer border-t border-slate-100 px-4 py-2 text-13 font-semibold text-indigo-700 hover:bg-slate-50">Show all {gaps.page_gaps.length} pages</button>}
      </div>
    </div>
  );
}
