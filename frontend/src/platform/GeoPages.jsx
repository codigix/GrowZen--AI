import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, AreaChart, Area, LineChart, Line, PieChart as RPie, Pie, Cell, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from 'recharts';
import { Eye, Megaphone, Link2, Layers, Users, Trophy, Target, Globe, FileText, ShieldCheck, CheckCircle2, XCircle, CircleDashed, Plus, Trash2, ArrowRight, Building2, MapPin, Phone, Wrench, Tag, Globe2, Hash } from 'lucide-react';
import { Card, Badge, Button, Meter, inputCls } from './SeoUi';
import { useApi } from './seoApi';
import DataTable from './DataTable';
import { Kpi, Actions, COLORS, hostOf, when } from './GeoViews';

const AX = { fontSize: 11, fill: '#64748b' };
const Grid = ({ n = 4, children }) => <div className={`grid grid-cols-2 gap-3 ${n === 6 ? 'lg:grid-cols-3 2xl:grid-cols-6' : n === 5 ? 'lg:grid-cols-5' : n === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-4'}`}>{children}</div>;
const Empty = ({ children }) => <div className="py-10 text-center text-13 text-slate-500">{children}</div>;
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/** A donut with its legend: one slice per row. */
function Donut({ rows, centre, sub }) {
  const total = rows.reduce((n, r) => n + r.value, 0);
  if (!total) return <Empty>Nothing to show yet.</Empty>;
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="relative h-40 w-40 shrink-0">
        <ResponsiveContainer width="100%" height="100%"><RPie><Pie data={rows} dataKey="value" nameKey="name" innerRadius="66%" outerRadius="100%" stroke="#fff" strokeWidth={2} isAnimationActive={false}>{rows.map((r, i) => <Cell key={r.name} fill={COLORS[i % COLORS.length]} />)}</Pie></RPie></ResponsiveContainer>
        <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-24 font-bold leading-none tabular-nums text-slate-900">{centre}</div><div className="text-11 text-slate-500">{sub}</div></div></div>
      </div>
      <ul className="min-w-[160px] flex-1 space-y-1.5">{rows.map((r, i) => <li key={r.name} className="flex items-center gap-2 text-13"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COLORS[i % COLORS.length] }} /><span className="min-w-0 flex-1 truncate text-slate-700">{r.name}</span><b className="tabular-nums text-slate-900">{r.value}</b><span className="w-12 text-right text-12 text-slate-500">{pct(r.value, total)}%</span></li>)}</ul>
    </div>
  );
}

function Trend({ data, keys, unit = '', area }) {
  if (data.length < 2) return <Empty>The line draws after a second week of checks.</Empty>;
  const Chart = area ? AreaChart : LineChart;
  return (
    <div className="h-60"><ResponsiveContainer width="100%" height="100%"><Chart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} /><XAxis dataKey="at" tick={AX} axisLine={false} tickLine={false} /><YAxis unit={unit} tick={AX} axisLine={false} tickLine={false} width={44} allowDecimals={false} />
      <Tooltip formatter={(v, n) => [`${v}${unit}`, n]} />{keys.length > 1 && <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />}
      {keys.map((k, i) => (area ? <Area key={k} type="monotone" dataKey={k} stroke={COLORS[(i + 1) % COLORS.length]} fill={COLORS[(i + 1) % COLORS.length]} fillOpacity={0.12} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} /> : <Line key={k} type="monotone" dataKey={k} stroke={COLORS[i % COLORS.length]} strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} connectNulls />))}
    </Chart></ResponsiveContainer></div>
  );
}
const weeks = (f) => f.hist.map(h => ({ ...h, at: when(h.week), ...h.per_engine }));
const chg = (arr, k) => (arr.length > 1 && arr[arr.length - 2][k] ? Math.round(((arr[arr.length - 1][k] - arr[arr.length - 2][k]) / arr[arr.length - 2][k]) * 100) : null);

/* ---------- AI Visibility ---------- */
export function VisibilityPage({ d, f }) {
  const topPrompts = d.prompts.map(p => { const rs = f.byPrompt[p.id] || []; return { id: p.id, prompt: p.prompt, hit: rs.filter(r => r.mentioned).length, of: rs.length }; }).filter(p => p.of);
  const best = [...topPrompts].sort((a, z) => z.hit / z.of - a.hit / a.of).slice(0, 5);
  const gaps = topPrompts.filter(p => !p.hit).slice(0, 5);
  return (
    <div className="space-y-4">
      <Grid n={5}>
        <Kpi icon={Eye} tone="bg-violet-50 text-violet-600" label="Overall visibility" value={f.ran ? `${f.score}%` : '—'} sub="of prompts name you" />
        {f.perEngine.slice(0, 4).map((e, i) => <Kpi key={e.engine} icon={Globe} tone="bg-slate-100 text-slate-600" label={e.engine} value={`${e.share}%`} sub={`${e.mentions} of ${e.answers} answers`} />)}
      </Grid>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Visibility trend by platform" subtitle="Weekly share of answers that name you"><Trend data={weeks(f)} keys={f.engines} unit="%" /></Card>
        <Card title="Visibility share" subtitle="Which engines name you most"><Donut rows={f.perEngine.map(e => ({ name: e.engine, value: e.mentions }))} centre={f.ran ? `${f.score}%` : '—'} sub="overall" /></Card>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="Top performing prompts" subtitle="Named by the most engines">{best.length ? <ul className="divide-y divide-slate-100">{best.map(p => <li key={p.id} className="flex items-center gap-3 py-2"><span className="min-w-0 flex-1 truncate text-13 text-slate-800" title={p.prompt}>{p.prompt}</span><span className="w-28"><Meter value={pct(p.hit, p.of)} color="#10b981" height={6} /></span><b className="w-10 text-right text-13 tabular-nums">{pct(p.hit, p.of)}%</b></li>)}</ul> : <Empty>No prompt has been checked yet.</Empty>}</Card>
        <Card title="Prompts to win" subtitle="No engine names you for these yet">{gaps.length ? <ul className="divide-y divide-slate-100">{gaps.map(p => <li key={p.id} className="flex items-center gap-2 py-2"><XCircle size={14} className="shrink-0 text-rose-400" /><span className="min-w-0 flex-1 truncate text-13 text-slate-800" title={p.prompt}>{p.prompt}</span></li>)}</ul> : <Empty>{topPrompts.length ? 'Every checked prompt names you.' : 'No prompt has been checked yet.'}</Empty>}</Card>
      </div>
    </div>
  );
}

/* ---------- Prompt tracking ---------- */
export function PromptsPage({ d, f, add, del, busy, prompt, setPrompt, b, checking = false }) {
  const [status, setStatus] = useState('all');
  const [openId, setOpenId] = useState(null); // the prompt whose answers are shown
  const rows = useMemo(() => d.prompts.map(p => {
    const rs = f.byPrompt[p.id] || [], hit = rs.filter(r => r.mentioned), pos = hit.map(r => r.position).filter(Boolean);
    return { id: p.id, prompt: p.prompt, rs, state: !rs.length ? 'none' : hit.length ? 'yes' : 'no', best: pos.length ? Math.min(...pos) : null, at: rs.map(r => r.created_at).sort().pop() || '' };
  }), [d.prompts, f.byPrompt]);
  const shown = status === 'all' ? rows : rows.filter(r => r.state === status);
  const openRow = rows.find(r => r.id === openId);
  const named = rows.filter(r => r.state === 'yes').length, not = rows.filter(r => r.state === 'no').length;
  const pos = rows.map(r => r.best).filter(Boolean), avg = pos.length ? (pos.reduce((a, z) => a + z, 0) / pos.length).toFixed(1) : '—';
  const cols = [
    { id: 'prompt', header: 'Search prompt', value: r => r.prompt, cell: r => <div className="min-w-[240px] max-w-[420px] font-medium text-slate-900">{r.prompt}</div>, className: 'px-3 py-2.5' },
    { id: 'eng', header: 'Platforms', value: r => r.rs.filter(x => x.mentioned).length, cell: r => (r.rs.length ? <span className="inline-flex flex-wrap gap-1">{r.rs.map(x => <span key={x.engine} title={`${x.engine}: ${x.mentioned ? `named${x.position ? ` at #${x.position}` : ''}` : 'not named'}`} className={`rounded px-1.5 py-0.5 text-11 font-semibold ring-1 ring-inset ${x.mentioned ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-50 text-slate-400 ring-slate-200'}`}>{x.engine}</span>)}</span> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5' },
    { id: 'res', header: 'AI result', value: r => r.state, cell: r => (checking ? <Badge tone="blue"><CircleDashed size={11} className="animate-spin" /> Checking…</Badge> : r.state === 'yes' ? <Badge tone="green"><CheckCircle2 size={11} /> Mentioned</Badge> : r.state === 'no' ? <Badge tone="red"><XCircle size={11} /> Not mentioned</Badge> : <Badge tone="gray">Not checked</Badge>), className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'pos', header: 'Position', right: true, value: r => r.best ?? 99, cell: r => (r.best ? `#${r.best}` : '—'), className: 'px-3 py-2.5 tabular-nums' },
    { id: 'at', header: 'Last checked', value: r => r.at, cell: r => (r.at ? when(r.at) : '—'), className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'ans', header: 'Answers', cell: r => (r.rs.length ? <button type="button" onClick={() => setOpenId(openId === r.id ? null : r.id)} aria-expanded={openId === r.id} className="cursor-pointer text-12.5 font-semibold text-indigo-600 hover:underline">{openId === r.id ? 'Hide' : 'View'}</button> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'x', header: '', cell: r => <button type="button" onClick={() => del(r.id)} className="cursor-pointer text-slate-400 hover:text-red-600" aria-label="Delete prompt"><Trash2 size={14} /></button>, className: 'px-3 py-2.5 text-right' },
  ];
  return (
    <div className="space-y-4">
      <Grid n={5}>
        <Kpi icon={Layers} tone="bg-indigo-50 text-indigo-600" label="Prompts tracked" value={rows.length} sub={`across ${f.engines.length} platforms`} />
        <Kpi icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600" label="Mentioned" value={named} sub={`${pct(named, rows.length)}% of prompts`} />
        <Kpi icon={XCircle} tone="bg-rose-50 text-rose-600" label="Not mentioned" value={not} sub={`${pct(not, rows.length)}% of prompts`} />
        <Kpi icon={Trophy} tone="bg-amber-50 text-amber-600" label="Avg. position" value={avg} sub="where the AI lists you" />
        <Kpi icon={Target} tone="bg-sky-50 text-sky-600" label="Coverage" value={`${pct(rows.filter(r => r.state !== 'none').length, rows.length)}%`} sub="prompts checked at least once" />
      </Grid>
      <Card title={`Prompts (${rows.length})`} subtitle="Questions real customers ask. Aim for 30 to 100. Defaults are created on the first run." pad={false}
        action={<div className="flex items-center gap-2">{[['all', 'All'], ['yes', 'Mentioned'], ['no', 'Not mentioned'], ['none', 'Not checked']].map(([k, l]) => <button key={k} type="button" onClick={() => setStatus(k)} className={`h-8 cursor-pointer rounded-md px-2.5 text-12.5 font-semibold ${status === k ? 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200' : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>)}</div>}>
        <div className="flex gap-2 border-b border-slate-100 p-3">
          <input className={inputCls} placeholder={`Add a prompt, e.g. best ${String(b.primaryCategory || b.primary_category || 'business').toLowerCase()} near ${b.area || 'me'}`} value={prompt} onChange={e => setPrompt(e.target.value)} onKeyDown={e => e.key === 'Enter' && prompt.trim().length > 2 && add()} />
          <Button icon={Plus} busy={busy === 'add'} disabled={prompt.trim().length < 3} onClick={add}>Add</Button>
        </div>
        {checking && <div role="status" className="border-b border-slate-100 bg-blue-50/60 px-4 py-2 text-12.5 text-blue-800">The AI engines are answering every prompt now. The table updates by itself when the answers arrive.</div>}
        {openRow && (
          <div className="border-b border-slate-100 bg-slate-50/70 p-4 space-y-3">
            <div className="flex items-start justify-between gap-3"><div className="text-13 font-semibold text-slate-900">{openRow.prompt}</div><button type="button" onClick={() => setOpenId(null)} className="cursor-pointer text-12 font-semibold text-slate-500 hover:text-slate-800">Close</button></div>
            <div className="grid gap-3 md:grid-cols-2">
              {[...openRow.rs].sort((a, z) => String(a.engine).localeCompare(String(z.engine))).map(x => (
                <div key={x.id || x.engine} className="rounded border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2"><b className="text-13 text-slate-900">{x.engine}</b>{x.mentioned ? <Badge tone="green">Named{x.position ? ` at #${x.position}` : ''}</Badge> : <Badge tone="red">Not named</Badge>}{x.sentiment && <Badge tone="gray">{x.sentiment}</Badge>}<span className="ml-auto text-11.5 text-slate-400">{x.created_at ? when(x.created_at) : ''}</span></div>
                  <p className="mt-2 whitespace-pre-line text-12.5 leading-relaxed text-slate-700">{x.answer_excerpt || 'No answer text was stored for this check.'}</p>
                  {(x.competitors || []).length > 0 && <div className="mt-2 text-12 text-slate-500">Also named: {x.competitors.join(', ')}</div>}
                  {(x.cited_urls || []).length > 0 && <div className="mt-1 text-12 text-slate-500 break-all">Sources: {x.cited_urls.slice(0, 4).join(' · ')}</div>}
                </div>))}
            </div>
          </div>)}
        <DataTable bare rows={shown} rowKey={r => r.id} columns={cols} pageSize={10} sizes={[10, 25, 50]} search searchPlaceholder="Search prompts" columnsMenu={false} serial={false} exportName="geo-prompts" label="prompts" minWidth={760} />
      </Card>
    </div>
  );
}

/* ---------- Brand mentions ---------- */
export function MentionsPage({ d, f }) {
  const name = useMemo(() => Object.fromEntries(d.prompts.map(p => [p.id, p.prompt])), [d.prompts]);
  const rows = f.named.map(r => ({ ...r, text: name[r.prompt_id] || '' }));
  const sent = (k) => rows.filter(r => r.sentiment === k).length;
  const w = weeks(f);
  const cols = [
    { id: 'eng', header: 'AI platform', value: r => r.engine, cell: r => <span className="font-semibold text-slate-900">{r.engine}</span>, className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'prompt', header: 'Prompt', value: r => r.text, cell: r => <div className="min-w-[200px] max-w-[320px] text-slate-800">{r.text}</div>, className: 'px-3 py-2.5' },
    { id: 'ex', header: 'Mention (snippet)', value: r => r.answer_excerpt || '', cell: r => <div className="line-clamp-2 min-w-[240px] max-w-[420px] text-12.5 text-slate-600">{r.answer_excerpt || '—'}</div>, className: 'px-3 py-2.5' },
    { id: 'pos', header: 'Position', right: true, value: r => r.position ?? 99, cell: r => (r.position ? `#${r.position}` : '—'), className: 'px-3 py-2.5 tabular-nums' },
    { id: 'sent', header: 'Sentiment', value: r => r.sentiment || '', cell: r => (r.sentiment ? <Badge tone={r.sentiment === 'positive' ? 'green' : r.sentiment === 'negative' ? 'red' : 'amber'}>{r.sentiment}</Badge> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5' },
    { id: 'at', header: 'Checked', value: r => r.created_at || '', cell: r => when(r.created_at), className: 'px-3 py-2.5 whitespace-nowrap' },
  ];
  return (
    <div className="space-y-4">
      <Grid n={6}>
        <Kpi icon={Megaphone} tone="bg-sky-50 text-sky-600" label="Total mentions" value={rows.length} sub={f.results.length ? `in ${f.results.length} answers` : ''} extra={chg(w, 'mentions') != null ? `${chg(w, 'mentions') > 0 ? '+' : ''}${chg(w, 'mentions')}% vs last week` : null} />
        <Kpi icon={Layers} tone="bg-indigo-50 text-indigo-600" label="Unique prompts" value={new Set(rows.map(r => r.prompt_id)).size} sub="that name you" />
        <Kpi icon={Globe} tone="bg-violet-50 text-violet-600" label="Across platforms" value={new Set(rows.map(r => r.engine)).size} sub={`of ${f.engines.length}`} />
        <Kpi icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600" label="Positive" value={`${pct(sent('positive'), rows.length)}%`} sub={`${sent('positive')} mentions`} />
        <Kpi icon={CircleDashed} tone="bg-amber-50 text-amber-600" label="Neutral" value={`${pct(sent('neutral'), rows.length)}%`} sub={`${sent('neutral')} mentions`} />
        <Kpi icon={XCircle} tone="bg-rose-50 text-rose-600" label="Negative" value={`${pct(sent('negative'), rows.length)}%`} sub={`${sent('negative')} mentions`} />
      </Grid>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Mentions trend" subtitle="Answers that named you, week by week"><Trend data={w} keys={['mentions']} area /></Card>
        <Card title="Mentions by platform"><Donut rows={f.perEngine.map(e => ({ name: e.engine, value: e.mentions }))} centre={rows.length} sub="mentions" /></Card>
      </div>
      <Card title="Recent brand mentions" subtitle="Answers where an AI engine named your business" pad={false}>
        {rows.length ? <DataTable bare rows={rows} rowKey={r => r.id} columns={cols} initialSort={{ key: 'at', dir: 'desc' }} pageSize={10} sizes={[10, 25, 50]} search searchPlaceholder="Search mentions" columnsMenu={false} serial={false} exportName="ai-brand-mentions" label="mentions" minWidth={820} /> : <Empty>No AI engine has named the business yet. Press “Run now”, then work through the recommendations.</Empty>}
      </Card>
    </div>
  );
}

/* ---------- AI citations ---------- */
export function CitationsPage({ b, d, f }) {
  const own = f.own;
  const pages = {}, domains = {}, byEngine = {};
  f.results.forEach(r => (r.cited_urls || []).forEach(u => {
    const h = hostOf(u), mine = own && (h === own || h.endsWith(`.${own}`));
    domains[h] = (domains[h] || 0) + 1;
    if (mine) { const k = u.replace(/^https?:\/\/(www\.)?[^/]+/, '') || '/'; (pages[k] = pages[k] || { n: 0, eng: new Set() }); pages[k].n += 1; pages[k].eng.add(r.engine); byEngine[r.engine] = (byEngine[r.engine] || 0) + 1; }
  }));
  const pageRows = Object.entries(pages).map(([page, v]) => ({ page, n: v.n, eng: [...v.eng] })).sort((a, z) => z.n - a.n);
  const domRows = Object.entries(domains).map(([host, n]) => ({ host, n, you: own && (host === own || host.endsWith(`.${own}`)) })).sort((a, z) => z.n - a.n);
  const w = weeks(f), g = chg(w, 'citations');
  const pc = [{ id: 'page', header: 'Page URL', value: r => r.page, cell: r => <span className="font-medium text-slate-900">{r.page}</span>, className: 'px-3 py-2.5' },
    { id: 'n', header: 'Citations', right: true, first: 'desc', value: r => r.n, cell: r => <b className="tabular-nums">{r.n}</b>, className: 'px-3 py-2.5' },
    { id: 'e', header: 'Platforms', value: r => r.eng.length, cell: r => r.eng.join(', '), className: 'px-3 py-2.5' }];
  const dc = [{ id: 'host', header: 'Domain', value: r => r.host, cell: r => <span className="font-medium text-slate-900">{r.host}{r.you && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-11 text-indigo-700">You</span>}</span>, className: 'px-3 py-2.5' },
    { id: 'n', header: 'Citations', right: true, first: 'desc', value: r => r.n, cell: r => <b className="tabular-nums">{r.n}</b>, className: 'px-3 py-2.5' }];
  return (
    <div className="space-y-4">
      <Grid n={4}>
        <Kpi icon={Link2} tone="bg-emerald-50 text-emerald-600" label="Total citations" value={f.ownCites} sub={own ? `links to ${own}` : 'add the website to count'} />
        <Kpi icon={Globe} tone="bg-violet-50 text-violet-600" label="Citing platforms" value={Object.keys(byEngine).length} sub={`of ${f.engines.length}`} />
        <Kpi icon={FileText} tone="bg-sky-50 text-sky-600" label="Unique pages" value={pageRows.length} sub="of your site cited" />
        <Kpi icon={Trophy} tone="bg-amber-50 text-amber-600" label="Citation growth" value={g == null ? '—' : `${g > 0 ? '+' : ''}${g}%`} sub="vs last week" />
      </Grid>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Citations trend" subtitle="Links to your site inside AI answers, week by week"><Trend data={w} keys={['citations']} area /></Card>
        <Card title="Citations by platform"><Donut rows={Object.entries(byEngine).map(([name, value]) => ({ name, value }))} centre={f.ownCites} sub="citations" /></Card>
      </div>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card title="Top cited pages" subtitle="Which of your pages the AI links to" pad={false}>{pageRows.length ? <DataTable bare rows={pageRows} rowKey={r => r.page} columns={pc} initialSort={{ key: 'n', dir: 'desc' }} pageSize={8} sizes={[8]} columnsMenu={false} serial={false} minWidth={420} label="pages" /> : <Empty>No AI answer links to your site yet. Engines with web search cite most.</Empty>}</Card>
        <Card title="Top cited sources" subtitle="Every site the AI engines cite: get listed on these" pad={false}>{domRows.length ? <DataTable bare rows={domRows} rowKey={r => r.host} columns={dc} initialSort={{ key: 'n', dir: 'desc' }} pageSize={8} sizes={[8, 25]} search={domRows.length > 8} columnsMenu={false} serial={false} minWidth={360} label="sources" exportName="ai-cited-sources" /> : <Empty>No cited sources yet.</Empty>}</Card>
      </div>
    </div>
  );
}

/* ---------- Competitor analysis ---------- */
export function CompetitorsPage({ b, f }) {
  const total = Math.max(1, f.results.length);
  const top = f.competitors[0];
  const topShare = top ? pct(top[1], total) : null;
  const mine = f.ran ? pct(f.named.length, total) : null;
  const rows = [{ name: b.name, mentions: f.named.length, you: true }, ...f.competitors.map(([name, c]) => ({ name, mentions: c }))].map(r => ({ ...r, share: pct(r.mentions, total) }));
  const cols = [
    { id: 'name', header: 'Brand', value: r => r.name, cell: r => <span className="font-semibold text-slate-900">{r.name}{r.you && <span className="ml-2 rounded bg-indigo-50 px-1.5 py-0.5 text-11 text-indigo-700">You</span>}</span>, className: 'px-3 py-2.5' },
    { id: 'share', header: 'AI visibility', right: true, first: 'desc', value: r => r.share, cell: r => <span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-24 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full" style={{ width: `${r.share}%`, background: r.you ? '#6366f1' : '#94a3b8' }} /></span><b className="tabular-nums">{r.share}%</b></span>, className: 'px-3 py-2.5' },
    { id: 'm', header: 'Mentions', right: true, value: r => r.mentions, cell: r => <span className="tabular-nums">{r.mentions}</span>, className: 'px-3 py-2.5' },
  ];
  return (
    <div className="space-y-4">
      <Grid n={5}>
        <Kpi icon={Eye} tone="bg-violet-50 text-violet-600" label="Your visibility" value={mine == null ? '—' : `${mine}%`} sub="of answers name you" />
        <Kpi icon={Trophy} tone="bg-amber-50 text-amber-600" label="Top competitor" value={topShare == null ? '—' : `${topShare}%`} sub={top ? top[0] : 'none named yet'} />
        <Kpi icon={Users} tone="bg-rose-50 text-rose-600" label="Competitors tracked" value={f.competitors.length} sub="named in AI answers" />
        <Kpi icon={Target} tone="bg-sky-50 text-sky-600" label="Share of voice" value={f.sov == null ? '—' : `${f.sov}%`} sub="you vs competitors" />
        <Kpi icon={Layers} tone="bg-indigo-50 text-indigo-600" label="Visibility gap" value={mine == null || topShare == null ? '—' : `${mine - topShare > 0 ? '+' : ''}${mine - topShare} pts`} sub="you minus the top competitor" />
      </Grid>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Competitor performance" subtitle={`How often each brand is named across the ${f.results.length} latest answers`} pad={false}>
          <DataTable bare rows={rows} rowKey={r => r.name} columns={cols} initialSort={{ key: 'share', dir: 'desc' }} pageSize={10} sizes={[10, 25]} search={rows.length > 10} columnsMenu={false} serial={false} exportName="ai-competitors" label="brands" minWidth={440} />
        </Card>
        <Card title="Share of voice" subtitle="Mentions split between you and competitors"><Donut rows={rows.slice(0, 6).map(r => ({ name: r.name, value: r.mentions }))} centre={f.sov == null ? '—' : `${f.sov}%`} sub="your share" /></Card>
      </div>
    </div>
  );
}

/* ---------- AI content analysis (from saved Page X-Rays) ---------- */
function useXrays(b) {
  const r = useApi(`/businesses/${b.id}/page-xray/history?limit=200`);
  return useMemo(() => {
    const latest = new Map();
    (Array.isArray(r.data) ? r.data : []).forEach(x => { if (!latest.has(x.url)) latest.set(x.url, x); });
    return { loading: !r.data && !r.error, pages: [...latest.values()] };
  }, [r.data, r.error]);
}
const avg = (a) => (a.length ? Math.round(a.reduce((n, x) => n + x, 0) / a.length) : null);
const tone = (v) => (v == null ? 'text-slate-400' : v >= 70 ? 'text-emerald-600' : v >= 40 ? 'text-amber-600' : 'text-rose-600');

export function ContentPage({ b }) {
  const x = useXrays(b);
  const geo = avg(x.pages.map(p => p.geo).filter(v => v != null)), aeo = avg(x.pages.map(p => p.aeo).filter(v => v != null));
  const words = avg(x.pages.map(p => p.word_count).filter(Boolean));
  const weak = x.pages.filter(p => p.geo != null && p.geo < 60);
  const cols = [
    { id: 'url', header: 'Page', value: p => p.url, cell: p => <span className="inline-block max-w-[360px] truncate font-medium text-slate-900" title={p.url}>{p.url.replace(/^https?:\/\/(www\.)?/, '')}</span>, className: 'px-3 py-2.5' },
    { id: 'geo', header: 'GEO', right: true, first: 'desc', value: p => p.geo ?? -1, cell: p => <b className={`tabular-nums ${tone(p.geo)}`}>{p.geo ?? '—'}</b>, className: 'px-3 py-2.5' },
    { id: 'aeo', header: 'AEO', right: true, value: p => p.aeo ?? -1, cell: p => <span className={`tabular-nums ${tone(p.aeo)}`}>{p.aeo ?? '—'}</span>, className: 'px-3 py-2.5' },
    { id: 'chk', header: 'GEO checks passed', right: true, value: p => (p.passed?.geo ? p.passed.geo[0] / (p.passed.geo[1] || 1) : -1), cell: p => (p.passed?.geo ? `${p.passed.geo[0]} of ${p.passed.geo[1]}` : '—'), className: 'px-3 py-2.5 tabular-nums' },
    { id: 'wc', header: 'Words', right: true, value: p => p.word_count ?? 0, cell: p => (p.word_count ? p.word_count.toLocaleString() : '—'), className: 'px-3 py-2.5 tabular-nums' },
    { id: 'at', header: 'Checked', value: p => p.created_at || '', cell: p => when(p.created_at), className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'go', header: '', cell: p => <Link to={`/page-xray?url=${encodeURIComponent(p.url)}`} className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Open</Link>, className: 'px-3 py-2.5 text-right' },
  ];
  return (
    <div className="space-y-4">
      <Grid n={5}>
        <Kpi icon={ShieldCheck} tone="bg-violet-50 text-violet-600" label="GEO readiness" value={geo ?? '—'} sub="average of checked pages" />
        <Kpi icon={FileText} tone="bg-sky-50 text-sky-600" label="AEO answer score" value={aeo ?? '—'} sub="average of checked pages" />
        <Kpi icon={Layers} tone="bg-indigo-50 text-indigo-600" label="Pages analysed" value={x.pages.length} sub="latest X-Ray of each page" />
        <Kpi icon={Hash} tone="bg-emerald-50 text-emerald-600" label="Avg. words" value={words ? words.toLocaleString() : '—'} sub="per page" />
        <Kpi icon={Target} tone="bg-rose-50 text-rose-600" label="Pages to improve" value={weak.length} sub="GEO score under 60" />
      </Grid>
      <Card title="Content analysis by page" subtitle="Every page you have run through Page X-Ray, with the checks AI engines care about" pad={false}>
        {x.loading ? <div className="h-40 animate-pulse bg-slate-50" /> : x.pages.length ? <DataTable bare rows={x.pages} rowKey={p => p.url} columns={cols} initialSort={{ key: 'geo', dir: 'asc' }} pageSize={10} sizes={[10, 25, 50]} search searchPlaceholder="Search pages" columnsMenu={false} serial={false} exportName="geo-content" label="pages" minWidth={760} />
          : <Empty>No page has been analysed yet. <Link to="/page-xray" className="font-semibold text-indigo-700 hover:underline">Run Page X-Ray</Link> on your key pages and their GEO scores appear here.</Empty>}
      </Card>
    </div>
  );
}

/* ---------- Entity analysis (profile entities vs what the AI says) ---------- */
export function EntityPage({ b, f }) {
  const cat = b.primaryCategory || b.primary_category;
  const services = (b.services || []).map(s => s?.name).filter(Boolean);
  const place = [b.area, b.city].filter(Boolean).join(', ');
  const said = (t) => t && f.results.some(r => String(r.answer_excerpt || '').toLowerCase().includes(String(t).toLowerCase()));
  const E = (Icon, type, name, inProfile) => ({ Icon, type, name: name || '—', inProfile: Boolean(name) && inProfile !== false, ai: Boolean(name) && said(name) });
  const ents = [E(Building2, 'Organisation', b.name), E(Tag, 'Category', cat), ...services.slice(0, 6).map(s => E(Wrench, 'Service', s)), E(MapPin, 'Location', place || b.address), E(Phone, 'Phone', b.phone), E(Globe2, 'Website', hostOf(b.website))].map(e => ({ ...e, state: e.ai ? 'ai' : e.inProfile ? 'profile' : 'missing' }));
  const ai = ents.filter(e => e.state === 'ai').length, prof = ents.filter(e => e.state === 'profile').length, miss = ents.filter(e => e.state === 'missing').length;
  const score = ents.length ? Math.round(((ai + prof * 0.5) / ents.length) * 100) : 0;
  const ST = { ai: ['green', 'Recognised by AI'], profile: ['amber', 'In profile, not seen in AI'], missing: ['red', 'Missing'] };
  const cols = [
    { id: 'name', header: 'Entity', value: e => e.name, cell: e => <span className="inline-flex items-center gap-2 font-medium text-slate-900"><e.Icon size={15} className="text-slate-400" />{e.name}</span>, className: 'px-3 py-2.5' },
    { id: 'type', header: 'Type', value: e => e.type, cell: e => e.type, className: 'px-3 py-2.5' },
    { id: 'st', header: 'Status', value: e => e.state, cell: e => <Badge tone={ST[e.state][0]}>{ST[e.state][1]}</Badge>, className: 'px-3 py-2.5 whitespace-nowrap' },
  ];
  return (
    <div className="space-y-4">
      <Grid n={4}>
        <Kpi icon={Target} tone="bg-violet-50 text-violet-600" label="Entity score" value={f.ran ? `${score}%` : '—'} sub={f.ran ? 'recognised or on file' : 'run the AI check first'} />
        <Kpi icon={Layers} tone="bg-indigo-50 text-indigo-600" label="Entities in profile" value={ents.length - miss} sub={`of ${ents.length} the AI looks for`} />
        <Kpi icon={CheckCircle2} tone="bg-emerald-50 text-emerald-600" label="Recognised by AI" value={ai} sub="seen in an AI answer" />
        <Kpi icon={XCircle} tone="bg-rose-50 text-rose-600" label="Missing" value={miss} sub="add to the profile" />
      </Grid>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Detected entities" subtitle="The people, services and places AI engines use to recognise your business" pad={false}>
          <DataTable bare rows={ents} rowKey={e => `${e.type}-${e.name}`} columns={cols} pageSize={10} sizes={[10]} columnsMenu={false} serial={false} minWidth={420} label="entities" />
        </Card>
        <Card title="Entity health"><Donut rows={[{ name: 'Recognised by AI', value: ai }, { name: 'In profile only', value: prof }, { name: 'Missing', value: miss }].filter(r => r.value)} centre={`${score}%`} sub="score" />
          {miss > 0 && <p className="mt-3 text-12.5 text-slate-600">Add the missing items to the business profile and the website so every engine reads the same facts. <Link to="/gmb-profile/profile" className="font-semibold text-indigo-700 hover:underline">Edit profile</Link></p>}</Card>
      </div>
    </div>
  );
}

/* ---------- GEO audit ---------- */
export function AuditPage({ b, d, f, fix }) {
  const x = useXrays(b);
  const geo = avg(x.pages.map(p => p.geo).filter(v => v != null));
  const named = d.prompts.length ? pct(d.prompts.filter(p => (f.byPrompt[p.id] || []).some(r => r.mentioned)).length, d.prompts.length) : null;
  const citing = f.ran ? pct(f.results.filter(r => (r.cited_urls || []).some(u => f.own && hostOf(u).endsWith(f.own))).length, f.results.length) : null;
  const services = (b.services || []).filter(s => s?.name).length;
  const facts = [b.name, b.primaryCategory || b.primary_category, b.phone, b.website, b.address || b.city, b.description, services ? 'x' : ''].filter(Boolean).length;
  const entity = pct(facts, 7);
  const dims = [
    ['Content', geo, 'GEO checks on your pages (Page X-Ray)', '/geo-optimization/content', 'Analyse pages'],
    ['AI visibility', f.ran ? f.score : null, 'prompts where AI names you', '/geo-optimization/visibility', 'See visibility'],
    ['Prompt coverage', named, 'prompts with at least one mention', '/geo-optimization/prompts', 'Open prompts'],
    ['Citations', citing, 'answers that link to your site', '/geo-optimization/sources', 'See citations'],
    ['Entities', entity, 'business facts on file for AI to read', '/geo-optimization/entity', 'Review entities'],
  ];
  const have = dims.map(x2 => x2[1]).filter(v => v != null);
  const overall = avg(have);
  const colr = overall == null ? '#cbd5e1' : overall >= 70 ? '#10b981' : overall >= 40 ? '#f59e0b' : '#f43f5e';
  const C = 2 * Math.PI * 70;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[300px_minmax(0,1fr)]">
        <Card title="Overall GEO score" subtitle={`${have.length} of ${dims.length} areas measured`}>
          <div className="flex flex-col items-center py-2">
            <div className="relative h-44 w-44"><svg viewBox="0 0 160 160" className="h-full w-full"><circle cx="80" cy="80" r="70" fill="none" stroke="#e2e8f0" strokeWidth="14" />{overall != null && <circle cx="80" cy="80" r="70" fill="none" stroke={colr} strokeWidth="14" strokeLinecap="round" strokeDasharray={`${(overall / 100) * C} ${C}`} transform="rotate(-90 80 80)" />}</svg>
              <div className="absolute inset-0 grid place-items-center text-center"><div><div className="text-34 font-bold leading-none tabular-nums text-slate-900">{overall ?? '—'}<span className="text-16 text-slate-400">/100</span></div><div className="mt-1 text-12 text-slate-500">GEO score</div></div></div></div>
          </div>
        </Card>
        <Card title="Audit summary" subtitle="Each area is measured from your real data" pad={false}>
          <ul className="divide-y divide-slate-100">{dims.map(([l, v, hint, to, label]) => (
            <li key={l} className="flex items-center gap-3 px-4 py-3">
              {v == null ? <CircleDashed size={18} className="shrink-0 text-slate-300" /> : v >= 70 ? <CheckCircle2 size={18} className="shrink-0 text-emerald-500" /> : <XCircle size={18} className={`shrink-0 ${v >= 40 ? 'text-amber-500' : 'text-rose-500'}`} />}
              <div className="min-w-0 flex-1"><div className="text-14 font-semibold text-slate-900">{l}</div><div className="text-12 text-slate-500">{v == null ? 'Not measured yet' : hint}</div></div>
              <div className="hidden w-32 sm:block"><Meter value={v ?? 0} color={v == null ? '#cbd5e1' : v >= 70 ? '#10b981' : v >= 40 ? '#f59e0b' : '#f43f5e'} height={7} /></div>
              <b className={`w-12 text-right text-15 tabular-nums ${tone(v)}`}>{v == null ? '—' : `${v}%`}</b>
              <Link to={to} className="inline-flex shrink-0 items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">{label}<ArrowRight size={12} /></Link>
            </li>))}</ul>
        </Card>
      </div>
      <Card title="Fix next" subtitle="The open GEO fixes from the fix plan">
        <Actions items={fix.slice(0, 3)} />
      </Card>
    </div>
  );
}
