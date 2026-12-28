import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Circle, Loader2 } from 'lucide-react';
import { summarize } from './ProjectAreas';
import { fmt } from './seoApi';

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

const CHIP = {
  done: ['bg-emerald-50 text-emerald-800', 'Done', CheckCircle2],
  progress: ['bg-sky-50 text-sky-800', 'In progress', Loader2],
  none: ['bg-slate-100 text-slate-600', 'Not started', Circle]
};

function Step({ n, title, status, value, unit, sub, bar, to, onTab, tab }) {
  const [cls, word, Icon] = CHIP[status];
  const body = (
    <>
      <div className="flex items-center gap-2">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-12 font-bold text-white">{n}</span>
        <span className="text-14 font-semibold text-slate-900">{title}</span>
        <span className={`ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-11.5 font-semibold ${cls}`}><Icon size={11} />{word}</span>
      </div>
      <div className="mt-3 flex items-baseline gap-1.5"><span className="text-26 font-bold leading-none tabular-nums text-slate-900">{value}</span>{unit && <span className="text-12.5 text-slate-500">{unit}</span>}</div>
      <div className="mt-1 min-h-[18px] truncate text-12.5 text-slate-500" title={sub}>{sub}</div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">{isNum(bar) && <div className="h-full rounded-full bg-slate-900" style={{ width: `${Math.max(3, Math.min(100, bar))}%` }} />}</div>
    </>
  );
  const cls2 = 'block rounded-xl border border-slate-200 bg-white p-4 min-w-0 hover:border-slate-300 hover:shadow-sm transition';
  return to ? <Link to={to} className={cls2}>{body}</Link> : <button type="button" onClick={() => onTab(tab)} className={`${cls2} w-full text-left cursor-pointer`}>{body}</button>;
}

/** The project from its start to its progress, in four steps: set up the connections, audit the site, fix what the audit found, then grow. Every number is read from the project's own data. */
export function Journey({ P, onTab, last }) {
  const S = summarize(P);
  const conns = (P.conn.data?.connections || []).filter(x => x.key !== 'gbp');
  const on = conns.filter(x => x.connected).length;
  const c = P.dash.data?.counts || {};
  const seo = S.seo;
  const fixTotal = c.fixes_total || 0, fixDone = c.fixes_done || 0;
  const tracked = c.keywords_tracked || 0;
  const num = (x) => (x == null ? '—' : x);
  // The audit itself lives in memory; what the project kept of the last one fills the step when it is gone.
  const when = last?.at ? new Date(last.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  const kept = seo.state !== 'ok' && last && last.score != null;
  const keptSub = kept ? [last.critical != null || last.serious != null ? `${(last.critical || 0) + (last.serious || 0)} errors` : last.failed_checks != null ? `${last.failed_checks} failed checks` : null,
    last.warnings != null ? `${last.warnings} warnings` : null, last.pages ? `${last.pages} pages` : null, when ? `last audit ${when}` : null].filter(Boolean).join(' · ') : '';
  return (
    <section aria-label="Project journey" className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
      <Step n={1} title="Set up" status={!conns.length ? 'none' : on === conns.length ? 'done' : on ? 'progress' : 'none'} value={conns.length ? `${on} of ${conns.length}` : '—'} unit="connections"
        sub={conns.length ? (on === conns.length ? 'Everything is connected' : `${conns.length - on} still to connect`) : 'Checking…'} bar={conns.length ? (100 * on) / conns.length : null} onTab={onTab} tab="setup" />
      <Step n={2} title="Audit" status={seo.state === 'ok' || kept ? 'done' : 'none'} value={seo.state === 'ok' ? seo.value : kept ? `${last.score}` : '—'} unit={seo.state === 'ok' || kept ? 'site health' : ''}
        sub={seo.state === 'ok' ? `${num(seo.facts?.[1]?.[1])} errors · ${num(seo.facts?.[2]?.[1])} warnings · ${num(seo.facts?.[3]?.[1])} pages` : kept ? keptSub : 'The website has not been audited yet'} bar={seo.state === 'ok' ? parseInt(seo.value, 10) : kept ? last.score : null} onTab={onTab} tab="seo" />
      <Step n={3} title="Fix" status={!fixTotal ? 'none' : fixDone >= fixTotal ? 'done' : fixDone ? 'progress' : 'none'} value={fixTotal ? `${fixDone} of ${fixTotal}` : '—'} unit="fixes confirmed"
        sub={fixTotal ? `${fixTotal - fixDone} still to do` : 'No fixes found yet'} bar={fixTotal ? (100 * fixDone) / fixTotal : null} to="/plan/seo" />
      <Step n={4} title="Grow" status={tracked ? 'progress' : 'none'} value={tracked ? `${c.ranking_top10 ?? 0} of ${fmt(tracked)}` : '—'} unit={tracked ? 'keywords in the top 10' : ''}
        sub={tracked ? `${fmt(c.backlinks ?? 0)} backlinks · ${c.ranking_top3 ?? 0} in the top 3` : 'No keywords are tracked yet'} bar={tracked ? (100 * (c.ranking_top10 ?? 0)) / tracked : null} onTab={onTab} tab="progress" />
    </section>
  );
}

const ROWS = [
  ['seo', 'SEO', 'Website health and rankings', 'seo'], ['backlinks', 'Backlinks', 'Who links to the site', 'backlinks'],
  ['geo', 'GEO · AI search', 'Named in ChatGPT, Gemini and others', 'ai'], ['aeo', 'AEO · answer engines', 'Pages ready to be quoted as answers', 'ai'],
  ['aio', 'AIO · AI Overviews', 'Google’s AI answer box', 'ai'], ['sxo', 'SXO · experience', 'Speed, vitals and usability', 'sxo'],
  ['search', 'Google Search', 'Clicks from Google', 'traffic'], ['traffic', 'Website traffic', 'Sessions on the site', 'traffic'],
  ['content', 'Content', 'Blog articles', null]
];

const STATE = { ok: ['bg-emerald-50 text-emerald-800', 'Live data'], empty: ['bg-amber-50 text-amber-800', 'Not measured yet'], off: ['bg-slate-100 text-slate-600', 'Not connected'], loading: ['bg-slate-100 text-slate-500', 'Reading…'] };

/** One line per area: where it stands now, how it moved, and where to open it. The full cards live on each area's own tab. */
export function Scoreboard({ P, onTab }) {
  const S = summarize(P);
  return (
    <section aria-label="Every area" className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-4"><h3 className="text-15 font-semibold text-slate-900">Every area at a glance</h3><span className="text-12 text-slate-500">Each line reads its own source. A missing figure says why.</span></div>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[640px] text-13.5">
          <thead><tr className="border-y border-slate-100 bg-slate-50 text-left text-12 text-slate-500"><th className="px-5 py-2 font-medium">Area</th><th className="px-3 py-2 font-medium">Now</th><th className="px-3 py-2 font-medium">Change</th><th className="px-3 py-2 font-medium">Status</th><th className="px-3 py-2" /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {ROWS.map(([id, title, sub, tab]) => {
              const s = S[id] || { state: 'empty' };
              const [chip, word] = STATE[s.state] || STATE.empty;
              const ch = s.change;
              return (
                <tr key={id} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5"><div className="font-semibold text-slate-900">{title}</div><div className="text-12 text-slate-500">{s.sub || sub}</div></td>
                  <td className="px-3 py-2.5">{s.state === 'ok' ? <><span className={`text-18 font-bold tabular-nums ${s.tone || 'text-slate-900'}`}>{s.value}</span> <span className="text-12 text-slate-500">{s.label}</span></> : <span className="block max-w-[320px] truncate text-12.5 text-slate-500" title={s.reason}>{s.reason || '—'}</span>}</td>
                  <td className="px-3 py-2.5 tabular-nums">{isNum(ch) && ch !== 0 ? <span className={`text-13 font-semibold ${ch > 0 ? 'text-[#006c10]' : 'text-red-700'}`}>{ch > 0 ? '+' : ''}{ch}{s.changePct ? '%' : ''}</span> : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 py-2.5"><span className={`inline-flex rounded-full px-2 py-0.5 text-11.5 font-semibold ${chip}`}>{word}</span></td>
                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                    {tab ? <button type="button" onClick={() => onTab(tab)} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">Open <ArrowRight size={13} /></button>
                      : <Link to="/ai-content-generation/blog" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">Open <ArrowRight size={13} /></Link>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
