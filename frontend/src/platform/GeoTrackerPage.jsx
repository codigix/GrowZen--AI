import React, { useEffect, useMemo, useState } from 'react';
import { Play, Info, Copy } from 'lucide-react';
import { SeoShell, Card, Tabs, Button, SourceTag, ErrorNote, useToast, useAction, useDoubleConfirm, SkStats, SkTable, SkCard, useUrlTab } from './SeoUi';
import { api, usePoll } from './seoApi';
import GeoGuide from './GeoGuide';
import { GeoDashboard, RecommendationsTab, useGeoFacts, useGeoFixes } from './GeoViews';
import { VisibilityPage, PromptsPage, MentionsPage, CitationsPage, CompetitorsPage, ContentPage, EntityPage, AuditPage } from './GeoPages';
import { useGeoData } from './projectData';

function Geo({ b, tab, setTab, bare }) {
  const geo = useGeoData(b);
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
  useEffect(() => { // a run that stores nothing (no engine answered) must not leave the page "Checking…" for ever
    if (waiting === null) return undefined;
    const id = setTimeout(() => { setWaiting(null); toast('No new answers arrived. Check the AI engine keys in Data Sources, then run again.'); }, 5 * 60 * 1000);
    return () => clearTimeout(id);
  }, [waiting, toast]);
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

  if (!d) return geo.error ? <ErrorNote>{geo.error.message}</ErrorNote> : <div className="space-y-4"><SkStats cols="grid-cols-2 lg:grid-cols-5" labels={["AI share of voice", "Gemini", "Groq", "NVIDIA", "Claude"]} /><SkCard title="Prompts" subtitle="Questions real customers ask. Aim for 30–100."><SkTable headers={["Prompt", "Gemini", "Groq", "NVIDIA", "Claude"]} rows={6} bare /></SkCard></div>;
  const sov = d.share_of_voice;
  return (
    <>
      {confirmNode}
      <div className="mb-4 flex flex-wrap items-center gap-2 p-3 bg-blue-50/60 border border-blue-100 rounded text-12 text-gray-700">
        <Info size={14} className="text-blue-600 shrink-0" />
        <span className="flex-1">Each prompt is asked to every connected AI engine (Gemini, Groq, NVIDIA, Claude). API answers can differ from logged-in apps: read as a trend.</span>
        <SourceTag source={sov.data_source} />
        <Button variant="primary" icon={Play} busy={busy === 'run' || waiting !== null} onClick={runNow}>{waiting !== null ? 'Checking…' : 'Run now'}</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {tab === 'overview' && <GeoDashboard b={b} d={d} f={f} fix={fix} go={setTab} />}
      {tab === 'visibility' && <VisibilityPage d={d} f={f} />}
      {tab === 'prompts' && <PromptsPage b={b} d={d} f={f} add={add} del={del} busy={busy} prompt={prompt} setPrompt={setPrompt} checking={waiting !== null} />}
      {tab === 'mentions' && <MentionsPage d={d} f={f} />}
      {tab === 'sources' && <CitationsPage b={b} d={d} f={f} />}
      {tab === 'competitors' && <CompetitorsPage b={b} f={f} />}
      {tab === 'content' && <ContentPage b={b} />}
      {tab === 'entity' && <EntityPage b={b} f={f} />}
      {tab === 'audit' && <AuditPage b={b} d={d} f={f} fix={fix} />}
      {tab === 'recommendations' && <RecommendationsTab fix={fix} />}

      {!bare && !['files', 'recommendations'].includes(tab) && <div className="mt-4"><GeoGuide tab={tab} b={b} d={d} f={f} /></div>}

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

/** One AI-area page: the same saved AI answers as the GEO dashboard, but only the one view, under its own title (no GEO dashboard around it). */
export function AiView({ view, title, subtitle }) {
  return <SeoShell step="ai" title={title} subtitle={subtitle}>{(b) => <Geo key={b.id} b={b} tab={view} setTab={() => {}} bare />}</SeoShell>;
}

export default function GeoTrackerPage() {
  const [tab, setTab] = useUrlTab('overview', ['overview', 'visibility', 'prompts', 'mentions', 'sources', 'competitors', 'content', 'entity', 'audit', 'recommendations', 'files']);
  return (
    <SeoShell step="ai" title="GEO Dashboard" subtitle="Generative Engine Optimization: track your brand visibility, mentions and citations across AI platforms">
      {(b) => (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'visibility', label: 'AI visibility' }, { id: 'prompts', label: 'Prompt tracking' }, { id: 'mentions', label: 'Brand mentions' }, { id: 'sources', label: 'AI citations' }, { id: 'competitors', label: 'Competitors' }, { id: 'content', label: 'AI content' }, { id: 'entity', label: 'Entities' }, { id: 'audit', label: 'GEO audit' }, { id: 'recommendations', label: 'Recommendations' }, { id: 'files', label: 'llms.txt' }]} />
          <Geo key={b.id} b={b} tab={tab} setTab={setTab} />
        </>
      )}
    </SeoShell>
  );
}
