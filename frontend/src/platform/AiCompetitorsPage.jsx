import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, Layers, Trophy, Users } from 'lucide-react';
import { SeoShell, Card, Tabs, Button, Empty } from './SeoUi';
import { useGeoFacts, Kpi } from './GeoViews';
import DataTable from './DataTable';
import { useGeoData } from './projectData';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

// Which brands each AI platform names instead of you, from the saved AI answers (AI Search Visibility). One tab per platform plus a side-by-side view.
function Body({ b }) {
  const geo = useGeoData(b);
  const d = geo.data;
  const f = useGeoFacts(b, d || { results: [], prompts: [], history: [], engines: [], share_of_voice: { per_engine: {}, overall: 0, top_sources: [] } });
  const [tab, setTab] = useState('all');
  const prompts = useMemo(() => Object.fromEntries((d?.prompts || []).map(p => [p.id, p.prompt])), [d]);
  if (geo.loading && !d) return null;
  if (!f.ran) {
    return <div className="space-y-4"><Card><Empty><span>No AI answers saved yet. Add prompts and run them in AI Search Visibility first: this page reads those answers.</span><Link to="/geo-optimization/prompts"><Button variant="primary">Open Prompt Tracking</Button></Link></Empty></Card></div>;
  }
  const rs = tab === 'all' ? f.results : f.results.filter(r => r.engine === tab);
  const total = Math.max(1, rs.length);
  const count = {};
  rs.forEach(r => (r.competitors || []).forEach(x => { count[x] = (count[x] || 0) + 1; }));
  const mine = rs.filter(r => r.mentioned).length;
  const brands = [{ name: b.name, mentions: mine, you: true }, ...Object.entries(count).map(([name, mentions]) => ({ name, mentions }))].map(r => ({ ...r, share: pct(r.mentions, total) }));
  const top = brands.filter(r => !r.you).sort((a, z) => z.mentions - a.mentions)[0];
  const lost = rs.filter(r => !r.mentioned && (r.competitors || []).length).map(r => ({ id: `${r.engine}-${r.prompt_id}`, prompt: prompts[r.prompt_id] || `Prompt ${r.prompt_id}`, engine: r.engine, who: r.competitors }));
  const matrix = Object.entries(Object.fromEntries(f.competitors)).map(([name, all]) => ({ name, all, ...Object.fromEntries(f.engines.map(e => [e, f.results.filter(r => r.engine === e && (r.competitors || []).includes(name)).length])) })).slice(0, 25);
  const bc = [
    { id: 'name', header: 'Brand', value: r => r.name, cell: r => <span className="font-semibold text-slate-900">{r.name}{r.you && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-11 text-indigo-700">You</span>}</span>, className: 'px-3 py-2.5' },
    { id: 'share', header: 'Share of answers', right: true, first: 'desc', value: r => r.share, cell: r => <b className="tabular-nums">{r.share}%</b>, className: 'px-3 py-2.5' },
    { id: 'm', header: 'Mentions', right: true, value: r => r.mentions, cell: r => <span className="tabular-nums">{r.mentions}</span>, className: 'px-3 py-2.5' }
  ];
  const lc = [
    { id: 'p', header: 'Prompt', value: r => r.prompt, cell: r => <span className="text-slate-900">{r.prompt}</span>, className: 'px-3 py-2.5' },
    { id: 'e', header: 'Platform', value: r => r.engine, cell: r => r.engine, className: 'px-3 py-2.5' },
    { id: 'w', header: 'Named instead of you', value: r => r.who.length, cell: r => r.who.join(', '), className: 'px-3 py-2.5' }
  ];
  const mc = [{ id: 'n', header: 'Brand', value: r => r.name, cell: r => <span className="font-semibold text-slate-900">{r.name}</span>, className: 'px-3 py-2.5' },
    ...f.engines.map(e => ({ id: e, header: e, right: true, value: r => r[e], cell: r => <span className="tabular-nums">{r[e]}</span>, className: 'px-3 py-2.5' })),
    { id: 'all', header: 'Total', right: true, first: 'desc', value: r => r.all, cell: r => <b className="tabular-nums">{r.all}</b>, className: 'px-3 py-2.5' }];
  return (
    <div className="space-y-4">
      <Tabs label="AI platform" value={tab} onChange={setTab} tabs={[['all', 'All platforms'], ...f.engines.map(e => [e, e])]} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi icon={Eye} tone="bg-violet-50 text-violet-600" label="Your visibility" value={`${pct(mine, total)}%`} sub={`named in ${mine} of ${rs.length} answers`} />
        <Kpi icon={Trophy} tone="bg-amber-50 text-amber-600" label="Top competitor" value={top ? `${top.share}%` : '—'} sub={top ? top.name : 'none named'} />
        <Kpi icon={Users} tone="bg-rose-50 text-rose-600" label="Competitors named" value={Object.keys(count).length} sub={tab === 'all' ? 'across all platforms' : `by ${tab}`} />
        <Kpi icon={Layers} tone="bg-indigo-50 text-indigo-600" label="Prompts lost" value={lost.length} sub="a competitor named, you not" />
      </div>
      <Card title={tab === 'all' ? 'Brands across all platforms' : `Brands ${tab} names`} pad={false}><DataTable bare rows={brands} rowKey={r => r.name} columns={bc} initialSort={{ key: 'share', dir: 'desc' }} pageSize={10} sizes={[10, 25]} columnsMenu={false} serial={false} minWidth={420} label="brands" exportName="ai-competitors" /></Card>
      {tab === 'all' && matrix.length > 0 && <Card title="Competitors by platform" subtitle="Answers naming each brand, per AI platform" pad={false}><DataTable bare rows={matrix} rowKey={r => r.name} columns={mc} initialSort={{ key: 'all', dir: 'desc' }} pageSize={10} sizes={[10, 25]} columnsMenu={false} serial={false} minWidth={480} label="brands" /></Card>}
      <Card title="Prompts where a competitor is named instead of you" subtitle="Write or improve content for these" pad={false}>{lost.length ? <DataTable bare rows={lost} rowKey={r => r.id} columns={lc} pageSize={10} sizes={[10, 25]} columnsMenu={false} serial={false} minWidth={480} label="prompts" /> : <Empty>No competitor is named where you are missing.</Empty>}</Card>
    </div>
  );
}

export default function AiCompetitorsPage() {
  return <SeoShell title="AI Competitor Research" subtitle="Which brands each AI platform recommends instead of you, from your saved AI answers">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
