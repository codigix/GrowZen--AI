import React, { useEffect, useMemo, useState } from 'react';
import { Play, Plus, Check, Minus, Trash2, Info, Copy } from 'lucide-react';
import { SeoShell, Card, Tabs, Stat, Badge, Button, inputCls, Meter, SourceTag, ErrorNote, SERIES, useToast, useAction, useDoubleConfirm, SkStats, SkTable, SkCard, useUrlTab } from './SeoUi';
import { api, useApi, usePoll, fmtDateTime } from './seoApi';
import { usePager, Pager, useSorted, SortTh } from './DataTable';
import GeoGuide from './GeoGuide';
import { GeoDashboard, RecommendationsTab, useGeoFacts, useGeoFixes } from './GeoViews';
import { VisibilityPage, PromptsPage, MentionsPage, CitationsPage, CompetitorsPage, ContentPage, EntityPage, AuditPage } from './GeoPages';

/** The prompts and, for each AI engine, whether the business was named: sortable by prompt or by how it ranked in an engine, searchable and paged. */
function PromptsTable({ prompts, engines, byPrompt, onDelete }) {
  const [q, setQ] = useState('');
  const kept = useMemo(() => { const n = q.trim().toLowerCase(); return n ? prompts.filter(p => String(p.prompt).toLowerCase().includes(n)) : prompts; }, [prompts, q]);
  const valueOf = useMemo(() => (p, key) => {
    if (key === 'prompt') return p.prompt;
    const r = byPrompt[p.id]?.[key.slice(2)];
    return r && r.mentioned ? (r.position ?? 0) : null;
  }, [byPrompt]);
  const { sorted, sort, onSort } = useSorted(kept, valueOf);
  const pager = usePager(sorted, { size: 25, resetKey: q });
  return (
    <>
      {prompts.length > 10 && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search prompts" aria-label="Search prompts" className="mb-3 h-8 w-full max-w-xs px-3 text-13 rounded-md border border-gray-200 bg-white focus:border-indigo-400 outline-none" />}
      <div className="overflow-x-auto">
        <table className="w-full text-13">
          <thead className="text-12 text-gray-500 border-b border-gray-200"><tr><SortTh id="prompt" sort={sort} onSort={onSort} className="p-2">Prompt</SortTh>{engines.map(e => <SortTh key={e} id={`e:${e}`} sort={sort} onSort={onSort} className="p-2 whitespace-nowrap text-center">{e}</SortTh>)}<th className="p-2" /></tr></thead>
          <tbody className="divide-y divide-gray-100">
            {pager.rows.map(p => (
              <tr key={p.id}>
                <td className="p-2 text-gray-900 min-w-[220px]">{p.prompt}</td>
                {engines.map(e => { const r = byPrompt[p.id]?.[e]; return <td key={e} className="p-2 text-center" title={r?.answer_excerpt || ''}>{!r ? <span className="text-gray-300 text-11">—</span> : r.mentioned ? <span className="inline-flex items-center gap-0.5 text-success"><Check size={14} /><span className="text-11">#{r.position}</span></span> : <Minus size={14} className="inline text-gray-300" aria-label="Not named" />}</td>; })}
                <td className="p-2 text-right"><button onClick={() => onDelete(p.id)} className="text-gray-400 hover:text-red-600 cursor-pointer" aria-label="Delete prompt"><Trash2 size={14} /></button></td>
              </tr>
            ))}
            {!pager.rows.length && <tr><td colSpan={engines.length + 2} className="p-6 text-center text-gray-500">No prompt matches.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pager} label="prompts" />
    </>
  );
}

function Geo({ b, tab, setTab }) {
  const geo = useApi(`/businesses/${b.id}/geo`);
  const fix = useGeoFixes(b);
  const [prompt, setPrompt] = useState('');
  const [waiting, setWaiting] = useState(null); // results count when a run started
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const d = geo.data;
  const f = useGeoFacts(b, d || { results: [], prompts: [], history: [], engines: [], share_of_voice: { per_engine: {}, overall: 0, top_sources: [] } });
  const results = useMemo(() => d?.results || [], [d]);
  usePoll(() => geo.reload(true), waiting !== null, 4000);
  useEffect(() => { if (waiting !== null && results.length && results.some(r => r.created_at > waiting)) { setWaiting(null); toast('AI engines checked'); } }, [waiting, results, toast]);
  const engines = useMemo(() => [...new Set(results.map(r => r.engine))], [results]);
  const byPrompt = useMemo(() => {
    const m = {};
    results.forEach(r => { (m[r.prompt_id] = m[r.prompt_id] || {})[r.engine] = r; });
    return m;
  }, [results]);
  const competitors = useMemo(() => {
    const c = {};
    results.forEach(r => (r.competitors || []).forEach(x => { c[x] = (c[x] || 0) + 1; }));
    return Object.entries(c).sort((a, x) => x[1] - a[1]).slice(0, 8);
  }, [results]);

  const add = () => run('add', async () => { await api(`/businesses/${b.id}/geo/prompts`, { method: 'POST', body: { prompt } }); setPrompt(''); geo.reload(true); });
  const [ask, confirmNode] = useDoubleConfirm();
  const del = (id) => ask({ what: 'this prompt', effect: 'It is no longer asked to the AI engines. Past answers for it stay in your history.', onConfirm: () => run(`d${id}`, async () => { await api(`/businesses/${b.id}/geo/prompts/${id}`, { method: 'DELETE' }); geo.reload(true); }) });
  const runNow = () => run('run', async () => { await api(`/businesses/${b.id}/geo/run`, { method: 'POST' }); setWaiting(new Date(Date.now() - 2000).toISOString()); toast('Asking the AI engines… this takes a minute'); });
  const llms = `# ${b.name}\n> ${b.primaryCategory || 'Business'} in ${[b.area, b.city].filter(Boolean).join(', ')}.\n\n## Services\n${(b.services || []).filter(s => s.name).map(s => `- ${s.name}${s.price ? `: ${s.price}` : ''}`).join('\n') || '- [add services]'}\n\n## Contact\n- Phone: ${b.phone || '[add]'}\n- Address: ${b.address || 'Service-area business'}\n- Website: ${b.website || '[add]'}`;

  if (!d) return geo.error ? <ErrorNote>{geo.error.message}</ErrorNote> : <div className="space-y-4"><SkStats cols="grid-cols-2 lg:grid-cols-6" labels={["AI share of voice", "OpenAI", "Gemini", "Perplexity", "Claude", "DeepSeek"]} /><SkCard title="Prompts" subtitle="Questions real customers ask. Aim for 30–100."><SkTable headers={["Prompt", "OpenAI", "Gemini", "Perplexity", "Claude"]} rows={6} bare /></SkCard></div>;
  const sov = d.share_of_voice;
  return (
    <>
      {confirmNode}
      <div className="mb-4 flex flex-wrap items-center gap-2 p-3 bg-blue-50/60 border border-blue-100 rounded text-12 text-gray-700">
        <Info size={14} className="text-blue-600 shrink-0" />
        <span className="flex-1">Each prompt is asked to every connected AI engine (OpenAI, Gemini, Perplexity, Claude, DeepSeek). API answers can differ from logged-in apps: read as a trend.</span>
        <SourceTag source={sov.data_source} />
        <Button variant="primary" icon={Play} busy={busy === 'run' || waiting !== null} onClick={runNow}>{waiting !== null ? 'Checking…' : 'Run now'}</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {tab === 'overview' && <GeoDashboard b={b} d={d} f={f} fix={fix} go={setTab} />}
      {tab === 'visibility' && <VisibilityPage d={d} f={f} />}
      {tab === 'prompts' && <PromptsPage b={b} d={d} f={f} add={add} del={del} busy={busy} prompt={prompt} setPrompt={setPrompt} />}
      {tab === 'mentions' && <MentionsPage d={d} f={f} />}
      {tab === 'sources' && <CitationsPage b={b} d={d} f={f} />}
      {tab === 'competitors' && <CompetitorsPage b={b} f={f} />}
      {tab === 'content' && <ContentPage b={b} />}
      {tab === 'entity' && <EntityPage b={b} f={f} />}
      {tab === 'audit' && <AuditPage b={b} d={d} f={f} fix={fix} />}
      {tab === 'recommendations' && <RecommendationsTab fix={fix} />}

      {!['files', 'recommendations'].includes(tab) && <div className="mt-4"><GeoGuide tab={tab} b={b} d={d} f={f} /></div>}

      {tab === 'files' && (
        <Card title="llms.txt" subtitle="Optional summary file for AI crawlers, built from the profile (cheap; adoption unproven)" action={<Button size="sm" icon={Copy} onClick={() => navigator.clipboard?.writeText(llms).then(() => toast('Copied'))}>Copy</Button>}>
          <pre className="text-11 bg-gray-900 text-gray-100 rounded p-3 overflow-auto">{llms}</pre>
          <p className="text-12 text-gray-600 mt-3">Also allow OAI-SearchBot, PerplexityBot and Google-Extended in robots.txt unless the owner opts out.</p>
        </Card>
      )}
      {toastNode}
    </>
  );
}

export default function GeoTrackerPage() {
  const [tab, setTab] = useUrlTab('overview', ['overview', 'visibility', 'prompts', 'mentions', 'sources', 'competitors', 'content', 'entity', 'audit', 'recommendations', 'files']);
  return (
    <SeoShell title="GEO Dashboard" subtitle="Generative Engine Optimization: track your brand visibility, mentions and citations across AI platforms">
      {(b) => (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'visibility', label: 'AI visibility' }, { id: 'prompts', label: 'Prompt tracking' }, { id: 'mentions', label: 'Brand mentions' }, { id: 'sources', label: 'AI citations' }, { id: 'competitors', label: 'Competitors' }, { id: 'content', label: 'AI content' }, { id: 'entity', label: 'Entities' }, { id: 'audit', label: 'GEO audit' }, { id: 'recommendations', label: 'Recommendations' }, { id: 'files', label: 'llms.txt' }]} />
          <Geo key={b.id} b={b} tab={tab} setTab={setTab} />
        </>
      )}
    </SeoShell>
  );
}
