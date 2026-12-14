import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Sparkles, ArrowUp, ArrowDown, Plus, Download, LayoutDashboard } from 'lucide-react';
import { encodeProjectId } from './projectUrl';
import { JourneyButton } from './JourneyBar';
import { Card, ErrorNote, useModulePath, useSeoBusiness, SkTable } from './SeoUi';
import { useApi } from './seoApi';
import SiteAuditOverview from './SiteAuditOverview';
import { usePager, Pager, downloadCsv } from './DataTable';

/**
 * Site Audit overview: one row per project with its site health broken into the parameters an SEO tool
 * reports, and the change since the audit before. Data: GET /businesses/site-audit (services/site_health.py).
 * A "—" is a figure the stored audit cannot support yet (it fills in after the next audit), never a guess.
 */

const COLUMNS = [
  { key: 'site_health', label: 'Site health', tip: 'Average of the Lighthouse SEO score and the on-page crawl score' },
  { key: 'ai_search', label: 'AI search health', icon: Sparkles, tip: 'Share of AI answers (ChatGPT, Gemini…) that name the business' },
  { key: 'errors', label: 'Errors', count: true, tip: 'Critical and serious issues' },
  { key: 'warnings', label: 'Warnings', count: true, tip: 'Warning-level issues' },
  { key: 'crawlability', label: 'Crawlability', tip: 'Pages that load, can be indexed and show content, less a missing sitemap; 0 if robots.txt blocks all' },
  { key: 'https', label: 'HTTPS', tip: 'Crawled pages served over HTTPS' },
  { key: 'int_seo', label: 'Int. SEO', tip: 'Pages that declare their language (html lang)' },
  { key: 'performance', label: 'Site performance', tip: 'Lighthouse performance score' },
  { key: 'internal_linking', label: 'Internal linking', tip: 'Inner pages that other pages link to (not orphans) and that link onward' },
  { key: 'markups', label: 'Markups', tip: 'Pages with structured data (schema.org)' },
  { key: 'core_web_vitals', label: 'Core Web Vitals', tip: 'Lab LCP, CLS and TBT that pass Google’s “good” limits' }
];

// Where a click on each figure leads: the Overview, or the Issues tab filtered to what that figure measures
const GO = {
  site_health: { tab: 'overview' }, ai_search: { tab: 'overview' }, performance: { tab: 'overview' }, core_web_vitals: { tab: 'overview' },
  errors: { tab: 'issues', severity: 'error' }, warnings: { tab: 'issues', severity: 'warning' }, crawlability: { tab: 'issues', category: 'Crawlability' },
  https: { tab: 'issues', category: 'HTTPS' }, int_seo: { tab: 'issues', category: 'Meta tags' }, internal_linking: { tab: 'issues', category: 'Links' }, markups: { tab: 'issues', category: 'Markup' },
  pages_crawled: { tab: 'pages' }, last_update: { tab: 'progress' }, name: { tab: 'overview' }
};

const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 60) return `${m || 1}m ago`;
  if (m < 60 * 24) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
};
const tone = (v) => (v == null ? 'text-slate-400' : v >= 90 ? 'text-emerald-600' : v >= 50 ? 'text-amber-600' : 'text-red-500');

/** The figure with its change underneath: green when it improved, red when it got worse. */
function Metric({ m, count }) {
  if (!m || m.value == null) return <span className="text-slate-300">—</span>;
  const d = m.delta;
  const good = d == null || d === 0 ? null : count ? d < 0 : d > 0;
  return (
    <div className="text-right leading-tight">
      <div className={`text-14 font-semibold tabular-nums ${count ? (m.value ? 'text-slate-900' : 'text-emerald-600') : tone(m.value)}`}>{m.value}{count ? '' : '%'}</div>
      <div className={`text-12 tabular-nums ${good == null ? 'text-slate-400' : good ? 'text-emerald-600' : 'text-red-500'}`}>{d == null ? '' : d > 0 ? `+${d}` : d}{d == null ? '' : count ? '' : '%'}</div>
    </div>
  );
}

/** A visibility share with its change since the last check, for the tracking columns. */
function Vis({ m }) {
  if (!m || m.visibility == null) return <span className="text-slate-300">—</span>;
  const d = m.diff;
  return (
    <div className="text-right leading-tight">
      <span className={`inline-flex rounded-full px-2 py-0.5 text-13 font-semibold tabular-nums ${m.visibility >= 50 ? 'bg-emerald-50 text-emerald-700' : m.visibility >= 20 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-700'}`}>{m.visibility}%</span>
      {d != null && d !== 0 && <div className={`mt-0.5 text-12 font-semibold tabular-nums ${d > 0 ? 'text-emerald-600' : 'text-red-500'}`}>{d > 0 ? '↑' : '↓'} {Math.abs(d)}</div>}
    </div>
  );
}

// `tracking`: the same table also carries each project's Google and AI visibility and its next step, so the dashboard has one table per project, not two.
export default function SiteAuditTable({ onNew, onOverview, projectId, tracking = false }) { // projectId: show only that project's row
  const data = useApi('/businesses/site-audit');
  const track = useApi(tracking ? '/businesses/rank-tracking' : null);
  const journeys = useApi(tracking ? '/flow/projects' : null).data?.projects || {};
  const trackOf = useMemo(() => Object.fromEntries((track.data || []).map(r => [r.id, r])), [track.data]);
  const [, choose] = useSeoBusiness();
  const navigate = useNavigate();
  const path = useModulePath();
  const [q, setQ] = useState('');
  const [sort, setSort] = useState({ key: 'last_update', dir: -1 });

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (data.data || []).filter(r => (projectId == null || r.id === projectId) && (!term || `${r.name} ${r.domain || ''}`.toLowerCase().includes(term)));
    const val = (r) => (sort.key === 'last_update' ? r.last_update || '' : sort.key === 'pages_crawled' ? r.pages_crawled : sort.key === 'name' ? r.name.toLowerCase() : r.metrics[sort.key]?.value ?? -1);
    return [...list].sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sort.dir);
  }, [data.data, q, sort, projectId]);
  const pager = usePager(rows, { size: 10, resetKey: `${q}|${sort.key}|${sort.dir}|${projectId ?? ''}` });
  const shown = pager.rows;
  const exportCsv = () => downloadCsv('site-audit-projects', ['Project', 'Domain', 'Last update', 'Pages crawled', ...COLUMNS.flatMap(c => [`${c.label}${c.count ? '' : ' (%)'}`, `${c.label}: change`])],
    rows.map(r => [r.name, r.domain || '', r.last_update || '', r.pages_crawled ?? '', ...COLUMNS.flatMap(c => [r.metrics[c.key]?.value ?? '', r.metrics[c.key]?.delta ?? ''])]));
  const dash = (id) => { choose(id).then(ok => ok && navigate(`/projects/${encodeProjectId(id)}`)); }; // that project's own dashboard
  const open = (id) => { choose(id).then(ok => ok && navigate(`${path('website-audit')}?tab=report`)); };
  const [overviewOf, setOverviewOf] = useState(null); // {id, initial}: that project's audit Overview replaces the table until closed
  const go = (id, key) => { const initial = GO[key]; choose(id).then(ok => { if (!ok) return; if (onOverview) onOverview(id, initial); else setOverviewOf({ id, initial }); }); };
  const th = (key, label, extra = {}) => (
    <th key={key} className={`px-4 py-3 font-semibold whitespace-nowrap ${extra.right ? 'text-right' : 'text-left'}`} title={extra.tip}>
      <button type="button" onClick={() => { setSort(s => ({ key, dir: s.key === key ? -s.dir : -1 })); }} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900">
        {extra.icon && <extra.icon size={13} className="text-violet-500" />}{label}{sort.key === key && (sort.dir < 0 ? <ArrowDown size={11} /> : <ArrowUp size={11} />)}
      </button>
    </th>
  );

  if (overviewOf) return <SiteAuditOverview key={`${overviewOf.id}-${overviewOf.initial?.tab}-${overviewOf.initial?.category || overviewOf.initial?.severity || ''}`} projectId={overviewOf.id} initial={overviewOf.initial} onBack={() => setOverviewOf(null)} />;
  return (
    <Card pad={false}>
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <label className="relative w-full max-w-sm">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={e => { setQ(e.target.value); }} placeholder="Project name or domain" aria-label="Search projects" className="w-full h-9 pl-9 pr-3 text-13 rounded bg-white border border-slate-200 focus:border-indigo-400 outline-none" />
        </label>
        <div className="flex items-center gap-2 ml-auto">
          {projectId == null && <button type="button" onClick={exportCsv} disabled={!rows.length} className="h-9 px-3.5 rounded inline-flex items-center gap-1.5 text-13 font-semibold bg-white ring-1 ring-inset ring-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer disabled:opacity-50" title="Download every project row as a CSV file"><Download size={14} /> Export CSV</button>}
          {onNew && <button type="button" onClick={onNew} className="h-9 px-3.5 rounded inline-flex items-center gap-1.5 text-13 font-semibold bg-slate-900 text-white hover:bg-slate-800 cursor-pointer"><Plus size={14} /> Create project</button>}
        </div>
      </div>
      <ErrorNote>{data.error?.message}</ErrorNote>
      {!data.data && !data.error ? <SkTable cols={['w-1/3', 'w-20', 'w-16', 'w-16', 'w-16', 'w-16']} headers={['Project', 'Last update', 'Pages crawled', ...COLUMNS.slice(0, 3).map(c => c.label)]} rows={6} /> : tracking ? (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className="w-full min-w-[1000px] text-13">
            <thead className="bg-slate-50 text-12 text-slate-500">
              <tr>
                {th('name', 'Project')}
                {th('site_health', 'Site health', { right: true, tip: COLUMNS[0].tip })}
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="Share of tracked Google keywords where the site shows up, and the change">Google</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="Share of AI answers that name the business, and the change">AI answers</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="How strong the project's own website is, 0 to 100 (Domain Authority, from Moz)">Domain rating</th>
                {th('errors', 'Issues', { right: true, tip: 'Critical and serious issues (errors) and warnings from the last audit' })}
                {th('last_update', 'Updated')}
                <th className="px-4 py-3 text-left font-semibold whitespace-nowrap">Next step</th>
                <th className="px-4 py-3 text-right font-semibold whitespace-nowrap"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map(r => {
                const tr = trackOf[r.id], er = r.metrics.errors, wn = r.metrics.warnings;
                return (
                  <tr key={r.id} className="hover:bg-slate-50/70 align-middle">
                    <td className="px-4 py-3 min-w-[220px] max-w-[320px]">
                      <button type="button" onClick={() => dash(r.id)} className="block max-w-full text-left cursor-pointer group">
                        <span className="block truncate font-semibold text-indigo-600 group-hover:underline" title={r.name}>{r.name}</span>
                        <span className="block truncate text-12 text-slate-500">{r.domain || 'No website'}{r.market && <span className="ml-1.5 text-slate-400">· {r.market.scope}</span>}</span>
                      </button>
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{r.metrics.site_health?.value != null ? <button type="button" onClick={() => go(r.id, 'site_health')} title="Open the audit overview" className="block w-full cursor-pointer rounded hover:bg-indigo-50"><Metric m={r.metrics.site_health} /></button> : <Metric m={r.metrics.site_health} />}</td>
                    <td className="px-4 py-3 whitespace-nowrap"><Vis m={tr?.seo} /></td>
                    <td className="px-4 py-3 whitespace-nowrap"><Vis m={tr?.ai} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums" title={r.domain_rating ? `${r.domain_rating.rd ?? '—'} referring domains · spam score ${r.domain_rating.spam ?? '—'}` : 'Not read yet: open Backlinks for this project to read it'}>{r.domain_rating ? <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-13 font-semibold text-amber-700">{r.domain_rating.da}</span> : <span className="text-slate-300">—</span>}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                      {er?.value == null && wn?.value == null ? <span className="text-slate-300">—</span> : (
                        <button type="button" onClick={() => go(r.id, 'errors')} title="Open the issues" className="cursor-pointer rounded px-1 hover:bg-indigo-50">
                          <span className={er?.value ? 'font-semibold text-red-600' : 'text-emerald-600'}>{er?.value ?? 0}</span><span className="text-slate-300"> · </span><span className={wn?.value ? 'text-amber-600' : 'text-slate-400'}>{wn?.value ?? 0}</span>
                        </button>)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-slate-600">{r.last_update ? ago(r.last_update) : <span className="text-slate-300">never</span>}</td>
                    <td className="px-4 py-3 whitespace-nowrap"><JourneyButton bid={r.id} name={r.name} stage={journeys[r.id]} /></td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button type="button" onClick={() => dash(r.id)} title={`Open the dashboard of ${r.name}`} className="inline-flex h-8 items-center gap-1.5 rounded bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-800 cursor-pointer"><LayoutDashboard size={13} />Dashboard</button>
                    </td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={9} className="px-5 py-12 text-center text-13 text-slate-500">{q ? 'No project matches.' : 'No projects yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto border-t border-slate-100">
          <table className={`w-full ${tracking ? 'min-w-[1780px]' : 'min-w-[1280px]'} text-13`}>
            <thead className="bg-slate-50 text-12 text-slate-500">
              <tr>
                {th('name', 'Project')}
                {th('last_update', 'Last update')}
                {tracking && <><th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="Share of tracked Google keywords where the site shows up, and the change">Google visibility</th><th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="Share of AI answers that name the business, and the change">AI visibility</th><th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="Keywords tracked on Google">Keywords</th></>}
                {tracking && <th className="px-4 py-3 text-right font-semibold whitespace-nowrap" title="How strong the project's own website is, 0 to 100 (Domain Authority, from Moz)">Domain rating</th>}
                {th('pages_crawled', 'Pages crawled', { right: true })}
                {COLUMNS.map(c => th(c.key, c.label, { right: true, tip: c.tip, icon: c.icon }))}
                {tracking && <th className="px-4 py-3 text-right font-semibold whitespace-nowrap">Next step</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shown.map(r => (
                <tr key={r.id} className="hover:bg-slate-50/70 align-top">
                  <td className="px-4 py-3 min-w-[100px]">
                    <button type="button" onClick={() => (r.last_update ? go(r.id, 'name') : open(r.id))} className="text-left cursor-pointer group">
                      <span className="block font-semibold text-indigo-600 group-hover:underline">{r.name}</span>
                      <span className="block text-12 text-slate-500">{r.domain || 'No website'}{r.market && <span className="ml-1.5 text-slate-400">· {r.market.scope}</span>}</span>
                    </button>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-slate-700">{r.last_update ? <button type="button" onClick={() => go(r.id, 'last_update')} title="See how the audits progressed" className="cursor-pointer hover:text-indigo-600 hover:underline">{ago(r.last_update)}</button> : ago(r.last_update)}</td>
                  {tracking && <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums" title={r.domain_rating ? `${r.domain_rating.rd ?? '—'} referring domains · spam score ${r.domain_rating.spam ?? '—'}` : 'Not read yet: open Backlinks for this project to read it'}>{r.domain_rating ? <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-13 font-semibold text-amber-700">{r.domain_rating.da}</span> : <span className="text-slate-300">—</span>}</td>}
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{r.pages_crawled ? <button type="button" onClick={() => go(r.id, 'pages_crawled')} title="Open the crawled pages" className="cursor-pointer rounded px-1 hover:bg-indigo-50 hover:underline"><span className="text-14 font-semibold text-slate-900">{r.pages_crawled}</span><span className="text-slate-400"> pages</span></button> : <span className="text-slate-300">—</span>}</td>
                  {tracking && <><td className="px-4 py-3 whitespace-nowrap"><Vis m={trackOf[r.id]?.seo} /></td><td className="px-4 py-3 whitespace-nowrap"><Vis m={trackOf[r.id]?.ai} /></td><td className="px-4 py-3 text-right tabular-nums">{trackOf[r.id]?.seo?.keywords ?? <span className="text-slate-300">—</span>}</td></>}
                  {COLUMNS.map(c => <td key={c.key} className="px-4 py-3 whitespace-nowrap">{r.metrics[c.key]?.value != null
                    ? <button type="button" onClick={() => go(r.id, c.key)} title={`Open ${c.label.toLowerCase()} details`} className="block w-full cursor-pointer rounded hover:bg-indigo-50"><Metric m={r.metrics[c.key]} count={c.count} /></button>
                    : <Metric m={r.metrics[c.key]} count={c.count} />}</td>)}
                  {tracking && <td className="px-4 py-3 text-right whitespace-nowrap"><JourneyButton bid={r.id} name={r.name} stage={journeys[r.id]} /></td>}
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={COLUMNS.length + 3 + (tracking ? 5 : 0)} className="px-5 py-12 text-center text-13 text-slate-500">{q ? 'No project matches.' : 'No projects yet.'}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <Pager p={pager} label="projects" />
      <div className="px-5 py-2.5 border-t border-slate-100 text-11.5 text-slate-400">— = not measured yet; it fills in after the next audit</div>
    </Card>
  );
}

