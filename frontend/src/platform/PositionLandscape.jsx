import { KeywordActs } from './TableBits';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, AreaChart, Area, BarChart, Bar, ScatterChart, Scatter, PieChart, Pie, Cell, XAxis, YAxis, ZAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { ArrowUp, ArrowDown, RefreshCw, ExternalLink, AlertTriangle, Search, Inbox, Info } from 'lucide-react';
import { Card, Badge, Button, ErrorNote, useAction, useToast, useModulePath, SkPage, Segmented } from './SeoUi';
import { api, useApi, fmt } from './seoApi';
import { TrackingHeader, ExportButtons, DevicesLocations, TabBar, CsvButton } from './PositionExtras';
import PositionOverview from './PositionOverview';
import CurrentPositions from './CurrentPositions';
import PositionCompetitors from './PositionCompetitors';
import { Distribution, PagesTab, Cannibalization, Snippets } from './PositionTabs';
import { AXIS, PALETTE, Th, path, sign, Chg, Spark, Empty } from './PositionUi';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';
import Select from '../components/Select';

/**
 * Position Tracking "Landscape": visibility, estimated traffic, average position, distribution, movers, tags, competitors,
 * SERP features, pages and cannibalization of the tracked keywords. Every figure is computed on the server from the saved
 * Google rank checks (GET /businesses/{id}/seo/position-landscape, services/landscape.py).
 */

const BUCKETS = [['top3', '1-3', '#f59e0b'], ['p4_10', '4-10', '#4338ca'], ['p11_20', '11-20', '#818cf8'], ['out', 'Page 3+ or none', '#e2e8f0']];
const RANGES = [[30, 'Last 30 days'], [60, 'Last 60 days'], [90, 'Last 90 days']];


function Metric({ label, hint, value, unit = '', change, better, series, d = 2 }) {
  return (
    <div className="px-5 py-4 border-b border-slate-100 last:border-0" title={hint}>
      <div className="text-12.5 font-semibold text-slate-500 flex items-center gap-1">{label}<Info size={11} className="text-slate-300" /></div>
      <div className="flex items-baseline gap-2"><span className="text-26 font-bold tabular-nums text-indigo-700">{value == null ? '—' : `${value}${unit}`}</span><Chg v={change} better={better} d={d} /></div>
      <Spark values={series} />
    </div>
  );
}

function Gauge({ improved, declined }) {
  const data = [{ n: 'Improved', v: improved, c: '#10b981' }, { n: 'Declined', v: declined, c: '#ef4444' }];
  const none = !improved && !declined;
  return (
    <div className="flex items-center gap-3">
      <span className="text-18 font-bold text-emerald-600 tabular-nums w-8 text-right">{improved}</span>
      <div className="w-24 h-14">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart><Pie data={none ? [{ n: '', v: 1, c: '#e2e8f0' }] : data} dataKey="v" startAngle={180} endAngle={0} cy="100%" innerRadius={30} outerRadius={46} stroke="none" isAnimationActive={false}>{(none ? [{ c: '#e2e8f0' }] : data).map((x, i) => <Cell key={i} fill={x.c} />)}</Pie></PieChart>
        </ResponsiveContainer>
      </div>
      <span className="text-18 font-bold text-red-500 tabular-nums w-8">{declined}</span>
    </div>
  );
}

const TC = 'px-4 py-2.5 whitespace-nowrap';
const numOf = (v) => (v == null || v === '' ? null : Number(v));
const kwValue = (r, k) => ({ keyword: r.keyword, pos: numOf(r.rank), change: numOf(r.change), volume: numOf(r.volume), visibility: numOf(r.visibility), tag: r.tag })[k];
const tagValue = (t, k) => ({ tag: t.tag, keywords: numOf(t.keywords), visibility: numOf(t.visibility), traffic: numOf(t.traffic), pos: numOf(t.avg_position), volume: numOf(t.volume) })[k];
function KeywordTable({ rows: all, empty = 'No keywords.', resetKey = '', name = 'tracked-keywords' }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const kept = useMemo(() => (needle ? all.filter(r => `${r.keyword} ${r.tag || ''}`.toLowerCase().includes(needle)) : all), [all, needle]);
  const { sorted, sort, onSort } = useSorted(kept, kwValue);
  const pg = usePager(sorted, { size: 25, resetKey: `${resetKey}|${needle}` });
  const rows = pg.rows;
  return (
    <>
      {all.length > 0 && <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">{all.length > 10 && <label className="relative inline-block"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search keywords" aria-label="Search keywords" className="h-8 w-56 pl-8 pr-3 text-13 rounded border border-slate-200 bg-white focus:border-indigo-400 outline-none" /></label>}
        <CsvButton className="ml-auto" onClick={() => downloadCsv(name, ['Keyword', 'Position', 'Change in position', 'Searches per month', 'Visibility (%)', 'Tag', 'Ranking page'], sorted.map(r => [r.keyword, r.rank ?? '', r.change ?? '', r.volume ?? '', r.visibility ?? '', r.tag || '', r.url || '']))} /></div>}
      <div className="overflow-auto max-h-[420px]">
        <table className="w-full text-13">
          <thead className="sticky top-0 bg-slate-50 text-11.5 text-slate-500"><tr><SortTh id="keyword" sort={sort} onSort={onSort} className={TC}>Keyword</SortTh><SortTh id="pos" sort={sort} onSort={onSort} right className={TC}>Pos.</SortTh><SortTh id="change" sort={sort} onSort={onSort} right first="desc" className={TC}>Change</SortTh><SortTh id="volume" sort={sort} onSort={onSort} right first="desc" className={TC}>Volume</SortTh><SortTh id="visibility" sort={sort} onSort={onSort} right first="desc" className={TC}>Visibility</SortTh><SortTh id="tag" sort={sort} onSort={onSort} className={TC}>Tag</SortTh><Th c="text-right">Actions</Th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(r => (
              <tr key={r.keyword} className="hover:bg-slate-50">
                <td className="px-4 py-2.5 font-medium text-indigo-700 max-w-[280px] truncate" title={r.keyword}>{r.keyword}</td>
                <td className="px-4 py-2.5  tabular-nums">{r.rank ?? <span className="text-slate-400">&gt;10</span>}</td>
                <td className="px-4 py-2.5 text-right"><Chg v={r.change} d={0} /></td>
                <td className="px-4 py-2.5  tabular-nums">{r.volume != null ? fmt(r.volume) : '—'}</td>
                <td className="px-4 py-2.5  tabular-nums">{r.visibility}%</td>
                <td className="px-4 py-2.5 text-slate-500">{r.tag || '—'}</td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap"><KeywordActs keyword={r.keyword} url={r.url} /></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={7} className="px-5 py-8 text-center text-slate-500">{all.length ? 'No keyword matches the search.' : empty}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="keywords" />
    </>
  );
}

function Impact({ title, tone, block, onAll, allLabel }) {
  return (
    <Card title={title} action={<span className={`text-13 font-bold ${tone === 'pos' ? 'text-emerald-600' : 'text-red-500'}`}>{block.count ? `${sign(block.total)}%` : ''}</span>} pad={false}>
      {block.rows.length ? (
        <table className="w-full text-13">
          <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th>Keyword</Th><Th c="text-right">{tone === 'pos' ? 'Visibility gain' : 'Visibility loss'}</Th></tr></thead>
          <tbody className="divide-y divide-slate-100">{block.rows.map(r => <tr key={r.keyword}><td className="px-4 py-2.5 text-indigo-700 max-w-[200px] truncate" title={r.keyword}>{r.keyword}</td><td className={`px-4 py-2.5  tabular-nums font-semibold ${tone === 'pos' ? 'text-emerald-600' : 'text-red-500'}`}>{sign(r.gain)}%</td></tr>)}</tbody>
        </table>
      ) : <Empty>{tone === 'pos' ? 'No keyword gained visibility in this period.' : 'No keyword lost visibility in this period.'}</Empty>}
      <div className="p-4"><Button size="sm" onClick={onAll} disabled={!block.count}>{allLabel}</Button></div>
    </Card>
  );
}

/** One figure with its change and a small trend line. */
function Kpi({ label, hint, value, unit = '', change, better, series, d = 2, sub }) {
  return (
    <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200" title={hint}>
      <div className="flex items-center gap-1 text-12.5 font-semibold text-slate-500">{label}<Info size={11} className="text-slate-300" /></div>
      <div className="mt-0.5 flex items-baseline gap-2"><span className="text-28 font-bold leading-tight tabular-nums text-indigo-700">{value == null ? '—' : `${value}${unit}`}</span><Chg v={change} better={better} d={d} /></div>
      {sub && <div className="text-11.5 text-slate-500">{sub}</div>}
      <div className="mt-1"><Spark values={series} h={38} /></div>
    </div>
  );
}

/** Where the tracked keywords stand now: a ring split by position band, with the total in the middle. */
function BandRing({ parts, total }) {
  return (
    <div className="flex items-center gap-4">
      <div className="relative h-32 w-32 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart><Pie data={total ? parts : [{ name: 'none', value: 1, c: '#e2e8f0' }]} dataKey="value" innerRadius={40} outerRadius={60} paddingAngle={total ? 2 : 0} stroke="none" isAnimationActive={false}>{(total ? parts : [{ c: '#e2e8f0' }]).map((x, i) => <Cell key={i} fill={x.c} />)}</Pie></PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="text-24 font-bold leading-none tabular-nums text-slate-900">{total}</div><div className="text-11 text-slate-500">keywords</div></div></div>
      </div>
      <ul className="min-w-0 flex-1 space-y-1.5 text-12.5">
        {parts.map(x => <li key={x.name} className="flex items-center gap-2"><span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: x.c }} /><span className="flex-1 text-slate-700">{x.name}</span><b className="tabular-nums text-slate-900">{x.value}</b><span className="w-9 text-right text-11.5 tabular-nums text-slate-400">{total ? Math.round((x.value / total) * 100) : 0}%</span></li>)}
      </ul>
    </div>
  );
}

const ChartTip = ({ active, payload, label }) => (active && payload?.length ? (
  <div className="rounded-lg bg-white px-3 py-2 text-12 shadow-lg ring-1 ring-slate-200"><div className="mb-1 font-semibold text-slate-800">{label}</div>{[...payload].reverse().map(p => <div key={p.dataKey} className="flex items-center gap-2"><span className="h-2 w-2 rounded-sm" style={{ background: p.fill || p.stroke }} /><span className="text-slate-600">{p.name}</span><b className="ml-auto tabular-nums text-slate-900">{p.value}</b></div>)}</div>) : null);

function MoverList({ title, tone, block, onAll, all }) {
  const pos = tone === 'pos';
  return (
    <div className="min-w-0">
      <div className="mb-1.5 flex items-center justify-between gap-2"><span className={`text-12.5 font-semibold ${pos ? 'text-emerald-700' : 'text-red-600'}`}>{pos ? '▲' : '▼'} {title}{block.count ? <span className="ml-1.5 tabular-nums">{sign(block.total)}%</span> : null}</span>{block.count > 0 && <button type="button" onClick={onAll} className="cursor-pointer text-12 font-semibold text-indigo-700 hover:underline">{all}</button>}</div>
      {block.rows.length ? <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-inset ring-slate-200">{block.rows.map(r => <li key={r.keyword} className="flex items-center gap-2 px-3 py-2 text-13"><span className="min-w-0 flex-1 truncate text-slate-800" title={r.keyword}>{r.keyword}</span><b className={`tabular-nums ${pos ? 'text-emerald-600' : 'text-red-500'}`}>{sign(r.gain)}%</b></li>)}</ul>
        : <div className="rounded-lg bg-slate-50 px-3 py-4 text-center text-12.5 text-slate-500 ring-1 ring-inset ring-slate-100">{pos ? 'No keyword gained visibility in this period.' : 'No keyword lost visibility in this period.'}</div>}
    </div>
  );
}

export function Landscape({ d, onTab, b }) {
  const path_ = useModulePath();
  const [kwView, setKwView] = useState(null);
  const [showOut, setShowOut] = useState(false);
  const [pagesTab, setPagesTab] = useState('top');
  const k = d.keywords;
  const allRows = d.all_keywords;
  const shownRows = kwView === 'improved' ? allRows.filter(r => r.change > 0) : kwView === 'declined' ? allRows.filter(r => r.change < 0) : allRows;
  const dist = d.distribution.map(x => ({ ...x, label: x.date.slice(5) }));
  const last = dist[dist.length - 1] || {};
  const parts = BUCKETS.map(([key, l, c]) => ({ name: l, key, value: Number(last[key]) || 0, c: key === 'out' ? '#cbd5e1' : c }));
  const total = parts.reduce((a, x) => a + x.value, 0);
  const maxVis = Math.max(1, ...d.top.map(r => Number(r.visibility) || 0));
  const maxTagVis = Math.max(1, ...d.tags.map(t => Number(t.visibility) || 0));

  return (
    <div className="space-y-4">
      {/* the three headline figures, then the summary */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <Kpi label="Visibility" hint="Share of the clicks your tracked keywords could win: expected click-through rate at each position, over keywords × the click rate of position 1." value={d.cards.visibility.value} unit="%" change={d.cards.visibility.change} better="up" series={d.cards.visibility.series} sub={`${k.top3.count} in the top 3 · ${k.top10.count} in the top 10`} />
        <Kpi label="Estimated traffic" hint={d.has_volume ? 'Search volume × expected click-through rate at the position, summed over tracked keywords.' : 'No tracked keyword has a search volume yet.'} value={d.cards.traffic.value != null ? fmt(Math.round(d.cards.traffic.value)) : null} change={d.cards.traffic.change} better="up" series={d.cards.traffic.series} sub="visits a month, modelled" />
        <Kpi label="Average position" hint="Average of the Search Console positions of the keywords shown on Google. Lower is better." value={d.cards.avg_position.value} change={d.cards.avg_position.change} better="down" series={d.cards.avg_position.series} sub="lower is better" />
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" title="Rankings distribution" subtitle="How many tracked keywords sit in each position band, check by check"
          action={<label className="inline-flex cursor-pointer items-center gap-1.5 text-12 text-slate-600"><input type="checkbox" checked={showOut} onChange={e => setShowOut(e.target.checked)} className="accent-indigo-600" />Show page 3+ or none</label>}>
          <div className="mb-1 flex flex-wrap items-center gap-3 text-12">
            {BUCKETS.filter(([key]) => key !== 'out' || showOut).map(([key, l, c]) => <span key={key} className="inline-flex items-center gap-1.5 text-slate-700"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: c }} />{l}</span>)}
          </div>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dist} margin={{ top: 8, right: 8, left: -14, bottom: 0 }} barCategoryGap="30%">
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
                <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} minTickGap={20} />
                <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} width={36} />
                <Tooltip content={<ChartTip />} cursor={{ fill: '#f1f5f9' }} />
                {[...BUCKETS].reverse().filter(([key]) => key !== 'out' || showOut).map(([key, l, c], i, arr) => <Bar key={key} dataKey={key} name={l} stackId="d" fill={key === 'out' ? '#cbd5e1' : c} radius={i === arr.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Where they stand now" subtitle={last.label ? `Latest check, ${last.label}` : 'Latest check'}>
          <BandRing parts={parts} total={total} />
          <div className="mt-4 border-t border-slate-100 pt-3">
            <div className="mb-1 text-12 text-slate-500">Improved against declined</div>
            <Gauge improved={d.movers.improved} declined={d.movers.declined} />
          </div>
        </Card>
      </div>

      <Card title="Summary" subtitle={`${d.domain} · ${d.period.start} → ${d.period.end} · ${d.period.checks} check${d.period.checks !== 1 ? 's' : ''}`}>
        <ul className="grid grid-cols-1 gap-x-8 gap-y-2 text-13 text-slate-700 md:grid-cols-2">{d.summary.map(x => <li key={x} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-400" />{x}</li>)}</ul>
        {!d.comparable && <p className="mt-3 text-12 text-slate-400">Only one check so far: changes appear after the next check.</p>}
      </Card>

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Card title="Top keywords" subtitle="Best positions first" pad={false} action={<Button size="sm" onClick={() => setKwView('all')}>View all {d.tracked}</Button>}>
          <table className="w-full text-13">
            <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th>Keyword</Th><Th c="text-right">Pos.</Th><Th c="text-right">Visibility</Th></tr></thead>
            <tbody className="divide-y divide-slate-100">{d.top.map(r => <tr key={r.keyword} className="hover:bg-slate-50"><td className="max-w-[220px] truncate px-4 py-2.5 font-medium text-slate-800" title={r.keyword}>{r.keyword}</td><td className="px-4 py-2.5 text-right tabular-nums"><span className={`inline-block min-w-[2rem] rounded-md px-1.5 py-0.5 text-center font-semibold ${r.rank == null ? 'bg-slate-100 text-slate-500' : r.rank <= 3 ? 'bg-emerald-50 text-emerald-700' : r.rank <= 10 ? 'bg-sky-50 text-sky-700' : 'bg-amber-50 text-amber-700'}`}>{r.rank ?? '—'}</span> <Chg v={r.change} d={0} /></td><td className="px-4 py-2.5 text-right tabular-nums"><span className="inline-flex items-center justify-end gap-2"><span className="hidden h-1.5 w-14 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full bg-indigo-400" style={{ width: `${Math.max(2, ((Number(r.visibility) || 0) / maxVis) * 100)}%` }} /></span>{r.visibility}%</span></td></tr>)}</tbody>
          </table>
        </Card>
        <Card title="What moved" subtitle="Visibility gained and lost since the first check in this period">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <MoverList title="Gaining" tone="pos" block={d.positive} onAll={() => setKwView('improved')} all={`all ${d.movers.improved}`} />
            <MoverList title="Losing" tone="neg" block={d.negative} onAll={() => setKwView('declined')} all={`all ${d.movers.declined}`} />
          </div>
        </Card>
      </div>

      {kwView && (
        <Card title={kwView === 'all' ? `All keywords (${shownRows.length})` : kwView === 'improved' ? `Improved keywords (${shownRows.length})` : `Declined keywords (${shownRows.length})`} pad={false}
          action={<Button size="sm" onClick={() => setKwView(null)}>Close</Button>}>
          <KeywordTable rows={shownRows} empty="No keywords in this view." resetKey={kwView} name={`${kwView}-keywords-${d.domain}`} />
        </Card>
      )}

      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <Card title="Tags" subtitle="Keywords grouped by their cluster" pad={false}
          action={d.tags.length > 0 && <Button size="sm" onClick={() => onTab?.('tags')}>View all {d.tags.length}</Button>}>
          {d.tags.length ? (
            <table className="w-full text-13">
              <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th>Tag</Th><Th c="text-right">Keywords</Th><Th c="text-right">Visibility</Th><Th c="text-right">Avg. pos.</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">{d.tags.slice(0, 5).map(t => (
                <tr key={t.tag} className="hover:bg-slate-50"><td className="max-w-[200px] truncate px-4 py-2.5"><span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-12 text-slate-700">{t.tag}</span></td>
                  <td className="px-4 py-2.5 text-right tabular-nums text-indigo-700">{t.keywords}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums"><span className="inline-flex items-center justify-end gap-2"><span className="hidden h-1.5 w-12 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full bg-indigo-400" style={{ width: `${Math.max(2, ((Number(t.visibility) || 0) / maxTagVis) * 100)}%` }} /></span>{t.visibility}% <Chg v={t.visibility_change} /></span></td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{t.avg_position ?? '—'}</td></tr>))}</tbody>
            </table>
          ) : (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <div className="text-15 font-semibold text-slate-900">Add your first tag</div>
              <p className="max-w-sm text-13 text-slate-500">Tags help you track the performance of any keyword group.</p>
              <Link to={path_('keyword-management')} className="mt-1 inline-flex h-9 items-center rounded bg-indigo-600 px-4 text-13 font-semibold text-white hover:bg-indigo-700">Tag keywords</Link>
            </div>
          )}
        </Card>

        <Card title="Pages" subtitle="Your pages that rank for the tracked keywords" pad={false}
          action={<Segmented size="sm" label="Pages" value={pagesTab} onChange={setPagesTab} options={[['top', 'Top'], ['improved', 'Improved'], ['declined', 'Declined']]} />}>
          {d.pages[pagesTab].length ? (
            <table className="w-full text-13">
              <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th>URL</Th><Th c="text-right">Keywords</Th><Th c="text-right">Avg. position</Th><Th c="text-right">Est. traffic</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">{d.pages[pagesTab].slice(0, 5).map(p => (
                <tr key={p.url} className="hover:bg-slate-50">
                  <td className="max-w-[240px] truncate px-4 py-2.5"><a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-700 hover:underline" title={p.url}>{path(p.url)}<ExternalLink size={10} /></a></td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{p.keywords}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{p.avg_position} <Chg v={p.avg_position_change} better="down" /></td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{d.has_volume ? <>{p.traffic} <Chg v={p.traffic_change} /></> : '—'}</td>
                </tr>))}</tbody>
            </table>
          ) : <Empty>{pagesTab === 'top' ? 'No page of this site is shown on Google for a tracked keyword yet.' : `No ${pagesTab} pages in this period.`}</Empty>}
          <div className="border-t border-slate-100 p-3"><Button size="sm" onClick={() => onTab?.('pages')}>View all {d.pages.total || 'landing'} {d.pages.total === 1 ? 'landing page' : 'landing pages'}</Button></div>
        </Card>
      </div>

      <div className="grid grid-cols-1 items-stretch gap-4 xl:grid-cols-2">
        <Card title="Visibility by location" subtitle="Where and on which device positions are read">
          <div className="grid grid-cols-3 gap-2.5">
            {[['Location', `${d.location || 'Google'}${d.country ? ` · ${d.country}` : ''}`, 'text-slate-900'], ['Device', 'Desktop', 'text-slate-900'], ['Visibility', `${d.cards.visibility.value}%`, 'text-indigo-700']].map(([l, v, c]) => <div key={l} className="min-w-0 rounded-lg bg-slate-50 p-3 ring-1 ring-inset ring-slate-100"><div className="text-11.5 text-slate-500">{l}</div><div className={`truncate text-14 font-semibold ${c}`} title={v}>{v}</div></div>)}
          </div>
          <p className="mt-2.5 text-12 text-slate-500">Positions are read for one location and the desktop device. Other locations and mobile are not tracked yet.</p>
          <div className="mt-3"><Button size="sm" onClick={() => onTab?.('devices')}>View devices &amp; locations</Button></div>
        </Card>
        <Card title="Cannibalization health" subtitle="Keywords where more than one page of your site shows in the results">
          <div className="flex flex-wrap items-center gap-5">
            <div className="text-center"><div className="text-28 font-bold leading-none tabular-nums" style={{ color: d.cannibal.health >= 80 ? '#10b981' : d.cannibal.health >= 60 ? '#f59e0b' : '#ef4444' }}>{d.cannibal.health}%</div><div className="mt-0.5 text-11.5 text-slate-500">healthy <Chg v={d.cannibal.health_change} d={0} /></div></div>
            <div><div className="text-12 text-slate-500">Affected keywords</div><div className="text-20 font-bold tabular-nums">{d.cannibal.affected} <span className="text-13 font-normal text-slate-400">/ {d.cannibal.keywords}</span></div></div>
            <div><div className="text-12 text-slate-500">Cannibal pages</div><div className="text-20 font-bold tabular-nums">{d.cannibal.pages}</div></div>
            <div className="h-14 min-w-[120px] flex-1"><Spark values={d.cannibal.series.map(x => x.health)} h={56} color="#6658dd" /></div>
          </div>
          {d.cannibal.affected > 0 && <div className="mt-2.5 text-12.5 text-slate-600">Merge or differentiate the competing pages so one page owns each keyword. Open the affected keywords in <b>All keywords</b> to see which URLs rank.</div>}
          <div className="mt-3"><Button size="sm" onClick={() => onTab?.('cannibal')}>View Cannibalization report</Button></div>
        </Card>
      </div>
      <p className="flex items-start gap-1.5 text-11.5 text-slate-400"><Info size={12} className="mt-0.5 shrink-0" />Visibility and estimated traffic are modelled from your saved Google Search Console positions with a standard click-through curve and the keyword volumes you track. They will not match another tool exactly.</p>
    </div>
  );
}

function TagsTab({ d }) {
  const { sorted, sort, onSort } = useSorted(d.tags, tagValue);
  const pg = usePager(sorted, { size: 10 });
  const maxKw = Math.max(1, ...d.tags.map(t => t.keywords || 0));
  const topTag = [...d.tags].sort((a, z) => (z.visibility || 0) - (a.visibility || 0))[0];
  const tagged = d.tags.reduce((n, t) => n + (t.keywords || 0), 0);
  return (
    <div className="space-y-3">
    {d.tags.length > 0 && <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[['Tags', d.tags.length, 'keyword clusters'], ['Tagged keywords', tagged, `of ${d.tracked} tracked`], ['Best tag', topTag?.tag || '—', topTag ? `${topTag.visibility}% visibility` : ''], ['Total est. traffic', d.has_volume ? fmt(Math.round(d.tags.reduce((n, t) => n + (t.traffic || 0), 0))) : '—', 'visits a month, modelled']].map(([l, v, sub]) => <div key={l} className="min-w-0 rounded-xl bg-white p-3.5 ring-1 ring-slate-200"><div className="text-12 font-semibold text-slate-500">{l}</div><div className="mt-0.5 truncate text-20 font-bold tabular-nums text-slate-900" title={String(v)}>{v}</div><div className="text-11.5 text-slate-500">{sub}</div></div>)}</div>}
    <Card title={`Tags (${d.tags.length})`} subtitle="Keywords grouped by their cluster" pad={false}>
      {d.tags.length ? (
        <table className="w-full text-13">
          <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><SortTh id="tag" sort={sort} onSort={onSort} className={TC}>Tag</SortTh><SortTh id="keywords" sort={sort} onSort={onSort} right first="desc" className={TC}>Keywords</SortTh><SortTh id="visibility" sort={sort} onSort={onSort} right first="desc" className={TC}>Visibility</SortTh><SortTh id="traffic" sort={sort} onSort={onSort} right first="desc" className={TC}>Est. traffic</SortTh><SortTh id="pos" sort={sort} onSort={onSort} right className={TC}>Avg. pos.</SortTh><SortTh id="volume" sort={sort} onSort={onSort} right first="desc" className={TC}>Volume</SortTh></tr></thead>
          <tbody className="divide-y divide-slate-100">{pg.rows.map(t => (
            <tr key={t.tag} className="hover:bg-slate-50">
              <td className="px-4 py-2.5"><span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-12 font-medium text-slate-700">{t.tag}</span></td>
              <td className="px-4 py-2.5 tabular-nums"><span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-14 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full bg-indigo-400" style={{ width: `${((t.keywords || 0) / maxKw) * 100}%` }} /></span><b className="text-indigo-700">{t.keywords}</b></span></td>
              <td className="px-4 py-2.5  tabular-nums">{t.visibility}% <Chg v={t.visibility_change} /></td>
              <td className="px-4 py-2.5  tabular-nums">{d.has_volume ? <>{t.traffic} <Chg v={t.traffic_change} /></> : '—'}</td>
              <td className="px-4 py-2.5  tabular-nums">{t.avg_position ?? '—'} <Chg v={t.avg_position_change} better="down" d={1} /></td>
              <td className="px-4 py-2.5  tabular-nums">{t.volume != null ? fmt(t.volume) : '—'}</td>
            </tr>))}</tbody>
        </table>
      ) : <Empty>No keyword has a tag yet. Group keywords into clusters in Keyword Strategy Builder and they show up here.</Empty>}
      {d.tags.length > 0 && <div className="px-4 py-3 border-t border-slate-100"><CsvButton onClick={() => downloadCsv(`keyword-tags-${d.domain}`, ['Tag', 'Keywords', 'Visibility (%)', 'Estimated traffic', 'Average position', 'Searches per month'], sorted.map(t => [t.tag, t.keywords, t.visibility ?? '', d.has_volume ? (t.traffic ?? '') : '', t.avg_position ?? '', t.volume ?? '']))} /></div>}
      {d.tags.length > 0 && <Pager p={pg} label="tags" />}
    </Card>
    </div>
  );
}

/** `tab` lets the page that hosts it own the tab row (Position Tracking lists these views among its own tabs); without it the component shows its own. */
export default function PositionLandscape({ b, tab: forced, onTab }) {
  const path_ = useModulePath();
  const [days, setDays] = useState(30);
  const [own, setTab] = useState('landscape');
  const tab = forced || own;
  const data = useApi(`/businesses/${b.id}/seo/position-landscape?days=${days}`);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [tick, setTick] = useState(0);
  const d = data.data;
  const check = () => run('check', async () => {
    const r = await api(`/businesses/${b.id}/seo/check-ranks`, { method: 'POST', body: {} });
    toast(r.message || `Read ${r.checked} keyword${r.checked !== 1 ? 's' : ''} from Google Search Console`);
    data.reload(true);
    setTick(t => t + 1); // the table of current positions reads the new check too
  });
  const sel = 'h-9 px-2.5 text-13 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer';
  return (
    <div className="space-y-4">
      <div className="ai-glass-card rounded px-5 py-3.5 flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-16 font-semibold text-slate-900 flex items-center gap-2 flex-wrap">{b.name}{d?.mock && <Badge tone="amber" title="RANK_LANDSCAPE_MOCK is on in backend/.env"><AlertTriangle size={11} />Sample data: not real</Badge>}</div>
          <div className="text-12 text-slate-500">{d?.domain ? <>Tracking <b>{d.domain}</b> · {d.tracked} keyword{d.tracked !== 1 ? 's' : ''}</> : 'Google organic positions of the tracked keywords'}</div>
        </div>
        <Select className={sel} value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Period">{RANGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <Button variant="primary" icon={RefreshCw} busy={busy === 'check'} disabled={d && !d.rank_ready} onClick={check} title={d && !d.rank_ready ? 'Link the Google account that owns this site (Search Console) first' : 'Read every tracked keyword from Google Search Console (last 28 days average)'}>Check positions now</Button>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {tab === 'landscape' && <CurrentPositions key={`${b.id}-${tick}`} b={b} onChecked={() => data.reload(true)} />}
      {!d ? (data.error ? <ErrorNote>{data.error.message}</ErrorNote> : <SkPage statLabels={["Visibility", "Estimated traffic", "Average position"]} chartTitle="Rankings distribution" tableTitle="Top keywords" tableHeaders={["Keyword", "Position", "Change", "Volume"]} />)
        : d.state === 'ok' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3"><TrackingHeader d={d} /><ExportButtons d={d} toast={toast} /></div>
            {!forced && <TabBar value={tab} onChange={setTab} />}
            {tab === 'landscape' && <Landscape d={d} b={b} onTab={onTab || setTab} />}
            {tab === 'overview' && <PositionOverview d={d} b={b} onChanged={() => data.reload(true)} />}
            {tab === 'distribution' && <Distribution d={d} />}
            {tab === 'tags' && <TagsTab d={d} />}
            {tab === 'pages' && <PagesTab b={b} />}
            {tab === 'cannibal' && <Cannibalization d={d} b={b} />}
            {tab === 'competitors' && <PositionCompetitors d={d} b={b} onChanged={() => data.reload(true)} />}
            {tab === 'devices' && <DevicesLocations d={d} b={b} />}
            {tab === 'snippets' && <Snippets d={d} />}
          </div>)
          : (
            <Card>
              <Empty icon={Search}>
                {d.state === 'no_website' && 'Add the business\'s website first: positions are matched by its domain.'}
                {d.state === 'no_keywords' && <>No keyword is tracked yet. Add keywords in <Link to={path_('organic-rankings')} className="text-indigo-600 font-semibold hover:underline">Organic Rankings</Link>, then check their positions.</>}
                {d.state === 'no_data' && (d.rank_ready ? 'No position has been checked in this period. Press “Check positions now”; the charts grow with every check (the scheduled job also runs one daily).' : 'No position has been checked yet. Link the Google account that owns this website to the project (Search Console), then press “Check positions now”.')}
              </Empty>
            </Card>
          )}
      {toastNode}
    </div>
  );
}
