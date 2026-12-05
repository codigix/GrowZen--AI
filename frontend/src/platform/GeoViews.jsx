import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { Eye, Megaphone, Link2, PieChart, Layers, Users, ArrowRight, CheckCircle2, XCircle, TrendingUp, TrendingDown, Sparkles } from 'lucide-react';
import { Card, Badge, Meter } from './SeoUi';
import { useApi } from './seoApi';
import DataTable from './DataTable';

export const COLORS = ['#10b981', '#6366f1', '#f59e0b', '#0ea5e9', '#ec4899', '#8b5cf6'];
export const hostOf = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0].toLowerCase();
export const when = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const SEV = { critical: ['red', 'High'], serious: ['red', 'High'], warning: ['amber', 'Medium'], info: ['gray', 'Low'] };

/** Everything the GEO pages show, worked out once from the stored AI-engine answers: nothing here is estimated. */
export function useGeoFacts(b, d) {
  return useMemo(() => {
    const results = d?.results || [];
    const engines = [...new Set(results.map(r => r.engine))];
    const own = hostOf(b.website);
    const named = results.filter(r => r.mentioned);
    const compCount = {};
    results.forEach(r => (r.competitors || []).forEach(x => { compCount[x] = (compCount[x] || 0) + 1; }));
    const competitors = Object.entries(compCount).sort((a, z) => z[1] - a[1]);
    const compMentions = competitors.reduce((n, [, c]) => n + c, 0);
    const ownCites = own ? results.reduce((n, r) => n + (r.cited_urls || []).filter(u => hostOf(u) === own || hostOf(u).endsWith(`.${own}`)).length, 0) : 0;
    const perEngine = engines.map(e => {
      const rs = results.filter(r => r.engine === e);
      return { engine: e, share: d.share_of_voice.per_engine[e] ?? 0, mentions: rs.filter(r => r.mentioned).length, answers: rs.length };
    });
    const hist = d?.history || [];
    const delta = hist.length > 1 ? hist[hist.length - 1].share - hist[hist.length - 2].share : null;
    const sov = named.length + compMentions ? Math.round((named.length / (named.length + compMentions)) * 100) : null;
    const byPrompt = {};
    results.forEach(r => { (byPrompt[r.prompt_id] = byPrompt[r.prompt_id] || []).push(r); });
    return { results, engines, own, named, competitors, compMentions, ownCites, perEngine, hist, delta, sov, byPrompt, score: d.share_of_voice.overall, ran: results.length > 0 };
  }, [b.website, d]);
}

const Delta = ({ v, unit = '%' }) => (v == null ? null : (
  <span className={`inline-flex items-center gap-0.5 text-12 font-semibold ${v > 0 ? 'text-emerald-600' : v < 0 ? 'text-rose-600' : 'text-slate-400'}`}>{v > 0 ? <TrendingUp size={12} /> : v < 0 ? <TrendingDown size={12} /> : null}{v > 0 ? '+' : ''}{v}{unit} <span className="font-normal text-slate-400">vs last week</span></span>
));

export function Kpi({ icon: Icon, tone, label, value, sub, extra }) {
  return (
    <div className="min-w-0 rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <div className="flex items-center gap-2.5"><span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={17} /></span><span className="truncate text-12.5 font-semibold text-slate-500">{label}</span></div>
      <div className="mt-2 text-26 font-bold leading-none tabular-nums text-slate-900">{value}</div>
      <div className="mt-1.5 min-h-[18px] text-12 text-slate-500">{extra || sub}</div>
    </div>
  );
}

/** The home of the GEO area: how visible the brand is inside AI answers, by engine, over time, against competitors. */
export function GeoDashboard({ b, d, f, fix, go }) {
  const tiles = [
    [Eye, 'bg-violet-50 text-violet-600', 'AI visibility score', f.ran ? `${f.score}%` : '—', 'of prompts name you', f.delta != null && <Delta v={f.delta} unit=" pts" />],
    [Megaphone, 'bg-sky-50 text-sky-600', 'AI brand mentions', f.named.length, `in ${f.results.length} latest answers`],
    [Link2, 'bg-emerald-50 text-emerald-600', 'AI citations', f.ownCites, f.own ? `links to ${f.own}` : 'add the website to count'],
    [PieChart, 'bg-amber-50 text-amber-600', 'Share of voice', f.sov == null ? '—' : `${f.sov}%`, 'you vs named competitors'],
    [Layers, 'bg-indigo-50 text-indigo-600', 'Prompts tracked', d.prompts.length, `across ${f.engines.length || 0} AI engine${f.engines.length === 1 ? '' : 's'}`],
    [Users, 'bg-rose-50 text-rose-600', 'Competitor mentions', f.compMentions, `${f.competitors.length} brands named`],
  ];
  const promptRows = d.prompts.slice(0, 5).map(p => {
    const rs = f.byPrompt[p.id] || [];
    return { id: p.id, prompt: p.prompt, state: !rs.length ? 'none' : rs.some(r => r.mentioned) ? 'yes' : 'no' };
  });
  const you = { name: b.name, share: f.ran ? f.score : null, mentions: f.named.length, you: true };
  const total = Math.max(1, f.results.length);
  const compRows = [you, ...f.competitors.slice(0, 4).map(([name, c]) => ({ name, share: Math.round((c / total) * 100), mentions: c }))];
  const promptsNamed = d.prompts.length ? Math.round((d.prompts.filter(p => (f.byPrompt[p.id] || []).some(r => r.mentioned)).length / d.prompts.length) * 100) : 0;
  const answersCiting = f.ran ? Math.round((f.results.filter(r => (r.cited_urls || []).length).length / f.results.length) * 100) : 0;
  const health = [
    ['Prompt coverage', promptsNamed, 'prompts where at least one engine names you'],
    ['Brand mentions', f.ran ? Math.round((f.named.length / f.results.length) * 100) : 0, 'of all answers name you'],
    ['Citation presence', answersCiting, 'of answers cite a source'],
    ['Share of voice', f.sov ?? 0, 'against named competitors'],
    ['Engine coverage', (d.engines || []).length ? Math.round(((d.engines || []).filter(e => e.connected).length / d.engines.length) * 100) : 0, 'AI engines connected'],
  ];
  const col = (v) => (v >= 70 ? '#10b981' : v >= 40 ? '#f59e0b' : '#f43f5e');
  const actions = fix.slice(0, 3);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 2xl:grid-cols-6">{tiles.map(([Ic, tone, l, v, sub, extra]) => <Kpi key={l} icon={Ic} tone={tone} label={l} value={v} sub={sub} extra={extra} />)}</div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="AI platform performance" subtitle="Share of prompts that name you, per AI engine">
          {!f.perEngine.length ? <div className="py-8 text-center text-13 text-slate-500">Not checked yet. Press “Run now” to ask the AI engines.</div> : (
            <ul className="divide-y divide-slate-100">{f.perEngine.map((e, i) => (
              <li key={e.engine} className="flex items-center gap-3 py-2.5">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} />
                <span className="w-28 shrink-0 truncate text-13.5 font-semibold text-slate-800">{e.engine}</span>
                <div className="min-w-0 flex-1"><Meter value={e.share} color={COLORS[i % COLORS.length]} height={8} /></div>
                <span className="w-12 text-right text-14 font-bold tabular-nums text-slate-900">{e.share}%</span>
                <span className="hidden w-24 text-right text-12 text-slate-500 sm:block">{e.mentions} of {e.answers}</span>
              </li>))}</ul>)}
        </Card>

        <Card title="AI visibility trend" subtitle="Share of AI answers that name you, week by week">
          {f.hist.length > 1 ? (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={f.hist.map(h => ({ ...h, at: when(h.week) }))} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs><linearGradient id="geo-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity={0.28} /><stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} /></linearGradient></defs>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="at" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={42} />
                  <Tooltip formatter={(v, n, p) => [`${v}% (${p.payload.checks} answers)`, 'Visibility']} />
                  <Area type="monotone" dataKey="share" stroke="#6366f1" strokeWidth={2} fill="url(#geo-g)" dot={{ r: 3 }} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : <div className="py-10 text-center text-13 text-slate-500">{f.hist.length ? 'The trend line draws after a second week of checks.' : 'No checks yet. Press “Run now”.'}</div>}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card title="Prompt tracking" subtitle="Are you the answer?" action={<button type="button" onClick={() => go('prompts')} className="cursor-pointer text-12.5 font-semibold text-indigo-600 hover:underline">View all</button>}>
          {!promptRows.length ? <div className="py-6 text-center text-13 text-slate-500">No prompts yet. Defaults are created on the first run.</div> : (
            <ul className="divide-y divide-slate-100">{promptRows.map(p => (
              <li key={p.id} className="flex items-center gap-2 py-2"><span className="min-w-0 flex-1 truncate text-13 text-slate-800" title={p.prompt}>{p.prompt}</span>
                {p.state === 'yes' ? <Badge tone="green"><CheckCircle2 size={11} /> Mentioned</Badge> : p.state === 'no' ? <Badge tone="red"><XCircle size={11} /> Not mentioned</Badge> : <Badge tone="gray">Not checked</Badge>}</li>))}</ul>)}
        </Card>

        <Card title="Competitor comparison" subtitle="Brands the AI names alongside you" action={<button type="button" onClick={() => go('competitors')} className="cursor-pointer text-12.5 font-semibold text-indigo-600 hover:underline">View all</button>}>
          <table className="w-full text-13"><thead className="text-12 text-slate-500"><tr><th className="py-1.5 text-left font-semibold">Brand</th><th className="py-1.5 text-right font-semibold">AI visibility</th><th className="py-1.5 text-right font-semibold">Mentions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{compRows.map(r => (
              <tr key={r.name} className={r.you ? 'bg-indigo-50/50' : ''}><td className="max-w-[160px] truncate py-2 pr-2 font-medium text-slate-800">{r.name}{r.you && <span className="ml-1.5 rounded bg-white px-1.5 py-0.5 text-11 text-slate-500 ring-1 ring-slate-200">You</span>}</td><td className="py-2 text-right tabular-nums">{r.share == null ? '—' : `${r.share}%`}</td><td className="py-2 text-right tabular-nums">{r.mentions}</td></tr>))}</tbody></table>
          {!f.competitors.length && <p className="mt-2 text-12 text-slate-500">No competitor has been named in an answer yet.</p>}
        </Card>

        <Card title="GEO optimization health" subtitle="Worked out from the AI answers on file">
          <ul className="space-y-2.5">{health.map(([l, v, hint]) => (
            <li key={l} title={hint}><div className="mb-1 flex justify-between text-12.5"><span className="font-medium text-slate-700">{l}</span><span className="font-bold tabular-nums text-slate-900">{v}%</span></div><Meter value={v} color={col(v)} height={7} /></li>))}</ul>
        </Card>
      </div>

      <Card title="Recommended actions" subtitle="The most valuable GEO fixes right now" action={<button type="button" onClick={() => go('recommendations')} className="inline-flex cursor-pointer items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">All recommendations<ArrowRight size={12} /></button>}>
        <Actions items={actions} />
      </Card>
    </div>
  );
}

/** Real GEO findings from the fix plan, or the obvious next step when nothing has been measured. */
export function Actions({ items }) {
  if (!items.length) return <div className="flex items-center gap-2 py-4 text-13 text-slate-600"><Sparkles size={16} className="text-indigo-500" />No GEO fixes are open. Keep adding prompts and credible content to hold your place.</div>;
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">{items.map(x => {
      const [tone, label] = SEV[x.severity] || SEV.info;
      return (
        <li key={x.id ?? x.key} className={`flex flex-col rounded-xl p-4 ring-1 ring-inset ${tone === 'red' ? 'bg-rose-50/60 ring-rose-200' : tone === 'amber' ? 'bg-amber-50/60 ring-amber-200' : 'bg-slate-50 ring-slate-200'}`}>
          <div className="flex items-start justify-between gap-2"><div className="text-14 font-semibold text-slate-900">{x.title}</div><Badge tone={tone}>{label}</Badge></div>
          {x.why && <p className="mt-1.5 line-clamp-3 flex-1 text-12.5 leading-relaxed text-slate-600">{x.why}</p>}
          {x.link && <Link to={x.link} className="mt-2 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">Fix this<ArrowRight size={12} /></Link>}
        </li>);
    })}</ul>
  );
}

/** Per-engine table + the trend: the "AI Visibility" page. */
export function VisibilityTab({ f }) {
  const cols = [
    { id: 'engine', header: 'AI engine', value: r => r.engine, cell: r => <span className="font-semibold text-slate-900">{r.engine}</span>, className: 'px-3 py-2.5' },
    { id: 'share', header: 'Visibility', right: true, first: 'desc', value: r => r.share, cell: r => <span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-20 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full bg-indigo-500" style={{ width: `${r.share}%` }} /></span><b className="tabular-nums">{r.share}%</b></span>, className: 'px-3 py-2.5' },
    { id: 'mentions', header: 'Named in', right: true, value: r => r.mentions, cell: r => <span className="tabular-nums">{r.mentions} of {r.answers}</span>, className: 'px-3 py-2.5' },
  ];
  return (
    <div className="space-y-4">
      <Card title="Visibility by AI engine" subtitle="How often each engine names you when customers ask" pad={false}>
        {f.perEngine.length ? <DataTable bare rows={f.perEngine} rowKey={r => r.engine} columns={cols} pageSize={10} sizes={[10]} columnsMenu={false} serial={false} minWidth={420} label="engines" /> : <div className="p-8 text-center text-13 text-slate-500">Not checked yet. Press “Run now”.</div>}
      </Card>
      <Card title="Visibility over time" subtitle="Weekly share of answers that name you">
        {f.hist.length > 1 ? (
          <div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={f.hist.map(h => ({ ...h, at: when(h.week) }))} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} /><XAxis dataKey="at" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} /><YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={42} />
            <Tooltip formatter={(v, n, p) => [`${v}% (${p.payload.checks} answers)`, 'Visibility']} /><Area type="monotone" dataKey="share" stroke="#6366f1" strokeWidth={2} fill="#6366f1" fillOpacity={0.12} dot={{ r: 3 }} isAnimationActive={false} /></AreaChart></ResponsiveContainer></div>
        ) : <div className="py-8 text-center text-13 text-slate-500">The line draws after a second week of checks.</div>}
      </Card>
    </div>
  );
}

/** Every stored answer that named the brand. */
export function MentionsTab({ f, prompts }) {
  const name = useMemo(() => Object.fromEntries(prompts.map(p => [p.id, p.prompt])), [prompts]);
  const rows = f.named.map(r => ({ ...r, text: name[r.prompt_id] || '' }));
  const cols = [
    { id: 'prompt', header: 'Prompt', value: r => r.text, cell: r => <div className="min-w-[220px] max-w-[360px] font-medium text-slate-900">{r.text}</div>, className: 'px-3 py-2.5' },
    { id: 'engine', header: 'Engine', value: r => r.engine, cell: r => r.engine, className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'pos', header: 'Position', right: true, value: r => r.position ?? 99, cell: r => (r.position ? `#${r.position}` : '—'), className: 'px-3 py-2.5 tabular-nums' },
    { id: 'sent', header: 'Tone', value: r => r.sentiment || '', cell: r => (r.sentiment ? <Badge tone={r.sentiment === 'positive' ? 'green' : r.sentiment === 'negative' ? 'red' : 'gray'}>{r.sentiment}</Badge> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5' },
    { id: 'ex', header: 'What the AI said', value: r => r.answer_excerpt || '', cell: r => <div className="line-clamp-2 min-w-[240px] max-w-[420px] text-12.5 text-slate-600">{r.answer_excerpt || '—'}</div>, className: 'px-3 py-2.5' },
    { id: 'at', header: 'Checked', value: r => r.created_at || '', cell: r => when(r.created_at), className: 'px-3 py-2.5 whitespace-nowrap' },
  ];
  return (
    <Card title={`Brand mentions (${rows.length})`} subtitle="Answers where an AI engine named your business" pad={false}>
      {rows.length ? <DataTable bare rows={rows} rowKey={r => r.id} columns={cols} pageSize={10} sizes={[10, 25, 50]} search searchPlaceholder="Search mentions" columnsMenu={false} serial={false} exportName="ai-brand-mentions" label="mentions" minWidth={760} /> : <div className="p-8 text-center text-13 text-slate-500">No AI engine has named the business yet. Press “Run now”, then work through the recommendations.</div>}
    </Card>
  );
}

/** Competitors the AI names, how often. */
export function CompetitorsTab({ b, f }) {
  const total = Math.max(1, f.results.length);
  const rows = [{ name: b.name, mentions: f.named.length, you: true }, ...f.competitors.map(([name, c]) => ({ name, mentions: c }))].map(r => ({ ...r, share: Math.round((r.mentions / total) * 100) }));
  const cols = [
    { id: 'name', header: 'Brand', value: r => r.name, cell: r => <span className="font-semibold text-slate-900">{r.name}{r.you && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-11 text-indigo-700">You</span>}</span>, className: 'px-3 py-2.5' },
    { id: 'share', header: 'Named in answers', right: true, first: 'desc', value: r => r.share, cell: r => <span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-24 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full" style={{ width: `${r.share}%`, background: r.you ? '#6366f1' : '#94a3b8' }} /></span><b className="tabular-nums">{r.share}%</b></span>, className: 'px-3 py-2.5' },
    { id: 'm', header: 'Mentions', right: true, value: r => r.mentions, cell: r => <span className="tabular-nums">{r.mentions}</span>, className: 'px-3 py-2.5' },
  ];
  return (
    <Card title="Competitor analysis" subtitle={`How often each brand is named across the ${f.results.length} latest AI answers`} pad={false}>
      <DataTable bare rows={rows} rowKey={r => r.name} columns={cols} initialSort={{ key: 'share', dir: 'desc' }} pageSize={10} sizes={[10, 25]} search={rows.length > 10} columnsMenu={false} serial={false} exportName="ai-competitors" label="brands" minWidth={460} />
    </Card>
  );
}

/** The open GEO fixes. */
export function RecommendationsTab({ fix }) {
  return (
    <Card title="GEO recommendations" subtitle="Every open GEO fix, most serious first. Each one is also a task in the growth plan.">
      <Actions items={fix} />
    </Card>
  );
}

/** GEO fixes from the fix plan (real findings), most serious first. */
export function useGeoFixes(b) {
  const r = useApi(`/businesses/${b.id}/fix-plan`);
  const order = ['critical', 'serious', 'warning', 'info'];
  return useMemo(() => (r.data?.open || []).filter(x => x.area === 'geo').sort((a, z) => order.indexOf(a.severity) - order.indexOf(z.severity)), [r.data]); // eslint-disable-line react-hooks/exhaustive-deps
}
