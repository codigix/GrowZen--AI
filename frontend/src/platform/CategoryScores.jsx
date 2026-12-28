import React, { useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, ChevronDown, ExternalLink } from 'lucide-react';

/**
 * The audit scored by category (twenty: Core SEO, Technical SEO, Performance, Links, Images, Security, Crawlability, Structured Data, Accessibility, Content, Social, E-E-A-T, URL Structure, Mobile, Internationalization, Legal, JavaScript Rendering, Redirects, HTML Validation, AI/GEO Readiness).
 * Each category opens to the checks behind its score: how many of the pages read fail it, and which pages. `categories` comes from the audit's result.
 */
const tone = (n) => (n == null ? ['text-slate-400', 'bg-slate-300'] : n >= 90 ? ['text-emerald-600', 'bg-emerald-500'] : n >= 70 ? ['text-amber-600', 'bg-amber-500'] : ['text-red-600', 'bg-red-500']);
const pathOf = (u) => { try { const x = new URL(u); return `${x.pathname}${x.search}` || '/'; } catch { return u; } };
const ICON = { ok: [CheckCircle2, 'text-emerald-600'], warn: [AlertTriangle, 'text-amber-600'], fail: [XCircle, 'text-red-600'] };

export default function CategoryScores({ categories, pages }) {
  const [open, setOpen] = useState('');
  if (!categories?.length) return null;
  const cur = categories.find(c => c.key === open);
  return (
    <section className="rounded-xl bg-white ring-1 ring-slate-200 p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-15 font-semibold text-slate-900">Score by category</h2>
        <span className="text-12 text-slate-500">{pages ? `Checked on all ${pages} pages read` : 'Checked on every page read'}. Select a category to see what is behind its score.</span>
      </div>
      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
        {categories.map(c => {
          const [fg, bar] = tone(c.score);
          const on = open === c.key;
          return (
            <button key={c.key} type="button" onClick={() => setOpen(on ? '' : c.key)} aria-expanded={on}
              className={`text-left rounded-lg px-3 py-2.5 ring-1 ring-inset cursor-pointer transition-colors ${on ? 'ring-indigo-400 bg-indigo-50' : 'ring-slate-200 bg-slate-50 hover:bg-white'}`}>
              <div className="flex items-center justify-between gap-2"><span className="text-12.5 font-medium text-slate-700 truncate">{c.label}</span><span className={`text-17 font-bold tabular-nums ${fg}`}>{c.score ?? '–'}</span></div>
              <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 overflow-hidden"><div className={`h-full ${bar}`} style={{ width: `${c.score ?? 0}%` }} /></div>
              {c.counts && <div className="mt-1 text-11 text-slate-500 tabular-nums"><span className={c.counts.fail ? 'text-red-600' : ''}>{c.counts.fail} fail</span> · <span className={c.counts.warn ? 'text-amber-600' : ''}>{c.counts.warn} warn</span> · {c.counts.ok} pass{c.counts.na ? ` · ${c.counts.na} not measured` : ''}</div>}
            </button>
          );
        })}
      </div>
      {cur && (
        <div className="mt-3 rounded-lg ring-1 ring-slate-200 overflow-hidden">
          <div className="px-4 py-2 bg-slate-50 text-13 font-semibold text-slate-800 flex items-center gap-2">{cur.label}
            {cur.lighthouse != null && <span className="text-12 font-normal text-slate-500">half from Google Lighthouse ({cur.lighthouse}), half from the checks below ({cur.crawl_score ?? '–'})</span>}
          </div>
          <ul className="divide-y divide-slate-100">
            {cur.checks.filter(c => c.total).sort((a, b) => b.share * b.weight - a.share * a.weight).map(c => {
              const [I, col] = ICON[c.status] || ICON.ok;
              return (
                <li key={c.id} className="px-4 py-2 text-13">
                  <div className="flex items-start gap-2"><I size={15} className={`${col} mt-0.5 shrink-0`} />
                    <div className="min-w-0 flex-1">
                      <span className="text-slate-800">{c.total === 1 && c.failing ? c.label : c.failing ? `${c.failing} of ${c.total} pages ${c.label}` : c.name || c.label}</span>{c.failing > 0 && c.gain > 0 && <span className="ml-2 text-11 text-emerald-700">+{c.gain} points if fixed</span>}
                      {c.failing > 0 && c.pages?.length > 0 && c.total > 1 && (
                        <details className="mt-1"><summary className="text-12 text-indigo-700 cursor-pointer inline-flex items-center gap-1">Show pages <ChevronDown size={11} /></summary>
                          <ul className="mt-1 space-y-0.5">{c.pages.map(u => <li key={u}><a href={u} target="_blank" rel="noreferrer noopener" className="text-12 text-slate-600 hover:text-indigo-700 inline-flex items-center gap-1 break-all">{pathOf(u)}<ExternalLink size={10} /></a></li>)}{c.failing > c.pages.length && <li className="text-12 text-slate-400">and {c.failing - c.pages.length} more</li>}</ul>
                        </details>)}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          {cur.not_measured?.length > 0 && (
            <div className="px-4 py-2 border-t border-slate-100 bg-slate-50/60 text-12 text-slate-500">
              <span className="font-medium text-slate-600">Not measured ({cur.not_measured.length}):</span> {cur.not_measured.map(n => `${n.name} (${n.reason})`).join(', ')}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
