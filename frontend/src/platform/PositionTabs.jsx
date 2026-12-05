import React, { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, Legend, AreaChart, Area, PieChart, Pie, Cell, ScatterChart, Scatter, XAxis, YAxis, ZAxis, CartesianGrid, Tooltip } from 'recharts';
import { ExternalLink, Plus, Check, Info, RefreshCw, ChevronRight } from 'lucide-react';
import { Card, Badge, Button, useAction, SkList } from './SeoUi';
import { api, useApi, usePoll, fmt, fmtDate } from './seoApi';
import { KeywordActs, OpenAct } from './TableBits';
import { AllPages } from './TopPagesReport';
import { AXIS, PALETTE, Th, Chg, Empty, Filter, Segmented, path } from './PositionUi';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';
import { CsvButton } from './PositionExtras';

const host = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/.*$/, '');
const Bar = ({ v, max, color = '#6658dd' }) => <div className="h-2 w-24 rounded-full bg-slate-100 overflow-hidden"><div className="h-full" style={{ width: `${max ? Math.min(100, (v / max) * 100) : 0}%`, background: color }} /></div>;
/** The competitors to show: businesses only, or with the directories and social sites that also rank. */
function PlatformToggle({ d, on, set }) {
  if (!d.platform_total) return null;
  return <label className="inline-flex items-center gap-1.5 text-12.5 text-slate-600 cursor-pointer"><input type="checkbox" checked={on} onChange={e => set(e.target.checked)} />Include directories &amp; social sites ({d.platform_total})</label>;
}
const withPlatforms = (d, on) => (on ? [...(d.competitors_all || []), ...(d.platforms || []).map(p => ({ ...p, platform: true }))] : (d.competitors_all || []));
const TC = 'px-2.5 py-2.5 whitespace-nowrap';
const numOf = (v) => (v == null || v === '' ? null : Number(v));
const statusRank = (x, ranked) => (x.competing ? 0 : ranked ? 1 : 2);
const pageValue = (p, k) => ({ page: p.url, status: statusRank(p, p.ranking), affected: numOf(p.affected), pos: numOf(p.avg_position), diff: numOf(p.avg_position_change), traffic: numOf(p.traffic), tdiff: numOf(p.traffic_change), volume: numOf(p.volume) })[k];
const kwValue = (r, k) => ({ keyword: r.keyword, status: statusRank(r, r.rank), best: numOf(r.rank), pages: (r.pages || []).length, volume: numOf(r.volume) })[k];
const snipValue = (s, k) => ({ keyword: s.keyword, feature: s.feature, volume: numOf(s.volume), potential: numOf(s.potential), you: s.yours ? 0 : numOf(s.rank) })[k];
const Dash = <span className="text-slate-300">—</span>;
const Url = ({ u }) => u ? <a href={u} target="_blank" rel="noreferrer" title={u} className="text-indigo-700 hover:underline inline-flex items-center gap-1 max-w-[360px] truncate">{path(u)}<ExternalLink size={10} /></a> : Dash;

/** Rankings distribution: visibility, and how many keywords each domain has in the top 3 / 10 / 20, with what changed. */
export function Distribution({ d }) {
  const [scope, setScope] = useState('all');
  const [plat, setPlat] = useState(false);
  const everyone = withPlatforms(d, plat);
  const mine = everyone.find(c => c.you);
  const top = everyone.filter(c => !c.you).slice(0, 9);
  const list = scope === 'me' ? (mine ? [mine] : []) : [...top, ...(mine ? [mine] : [])].sort((a, b) => (b.visibility || 0) - (a.visibility || 0));
  const link = (c) => <a href={`https://${c.domain}`} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1">{c.domain}<ExternalLink size={10} />{c.you && <span className="ml-1 text-11 text-slate-500 bg-slate-100 rounded px-1.5 py-0.5">You</span>}</a>;
  const maxVis = Math.max(1, ...list.map(c => c.visibility || 0));
  const num = (v, better = 'up') => v == null ? Dash : <Chg v={v} better={better} d={0} />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4"><Segmented value={scope} onChange={setScope} options={[['all', 'All competitors'], ['me', 'My domain only']]} /><PlatformToggle d={d} on={plat} set={setPlat} /></div>
      <Card title="Rankings overview" pad={false} action={<CsvButton disabled={!list.length} title="Download the domains shown with their visibility and how many keywords each has in the top 3, 10 and 20, as a CSV file" onClick={() => downloadCsv(`rankings-overview-${d.domain}`, ['Domain', 'Your domain', 'Visibility (%)', 'Change in visibility', 'Estimated traffic', 'Change in traffic', 'Keywords in top 3', 'New in top 3', 'Lost from top 3', 'Keywords in top 10', 'New in top 10', 'Lost from top 10', 'Keywords in top 20', 'New in top 20', 'Lost from top 20', 'Improved keywords', 'Declined keywords'], list.map(c => [c.domain, c.you ? 'Yes' : 'No', c.visibility ?? '', c.change ?? '', d.has_volume ? (c.traffic ?? '') : '', d.has_volume ? (c.traffic_change ?? '') : '', c.top3.count, c.top3.new ?? '', c.top3.lost ?? '', c.top10.count, c.top10.new ?? '', c.top10.lost ?? '', c.top20.count, c.top20.new ?? '', c.top20.lost ?? '', c.improved ?? '', c.declined ?? '']))} />}>
        <table className="w-full text-13">
          <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th>Domain</Th><Th c="text-right">Visibility</Th><Th> </Th><Th c="text-right">Diff</Th><Th c="text-right">Est. traffic</Th><Th c="text-right">Diff</Th><Th c="text-right">Top 3</Th><Th c="text-right">Top 10</Th><Th c="text-right">Top 20</Th></tr></thead>
          <tbody className="divide-y divide-slate-100">{list.map(c => (
            <tr key={c.domain} className={c.you ? 'bg-indigo-50/40' : ''}>
              <td className="px-4 py-2.5">{link(c)}</td>
              <td className="px-4 py-2.5  tabular-nums">{c.visibility}%</td><td className="px-2"><Bar v={c.visibility || 0} max={maxVis} /></td>
              <td className="px-4 py-2.5 text-right">{num(c.change)}</td>
              <td className="px-4 py-2.5  tabular-nums">{d.has_volume ? c.traffic : Dash}</td>
              <td className="px-4 py-2.5 text-right">{d.has_volume ? num(c.traffic_change) : Dash}</td>
              <td className="px-4 py-2.5  tabular-nums">{c.top3.count}</td><td className="px-4 py-2.5  tabular-nums">{c.top10.count}</td><td className="px-4 py-2.5  tabular-nums">{c.top20.count}</td>
            </tr>))}</tbody>
        </table>
      </Card>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {[[3, 'top3', '#10b981'], [10, 'top10', '#6366f1'], [20, 'top20', '#f59e0b']].map(([n, key, color]) => {
          const rows = [...list].sort((a, b) => b[key].count - a[key].count);
          const max = Math.max(1, ...rows.map(c => c[key].count));
          return (
            <Card key={key} title={`In the top ${n}`} subtitle={`Keywords in Google's first ${n} results`} pad={false}>
              <ul className="divide-y divide-slate-100">{rows.map(c => (
                <li key={c.domain} className={`px-4 py-3 ${c.you ? 'bg-indigo-50/40' : ''}`}>
                  <div className="flex items-center justify-between gap-2"><span className="min-w-0 truncate text-13 font-medium text-slate-800">{c.domain}{c.you && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-11 text-slate-500">You</span>}</span><span className="flex items-center gap-1.5 text-18 font-bold tabular-nums text-slate-900">{c[key].count}{c[key].diff != null && <Chg v={c[key].diff} better="up" d={0} />}</span></div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.max(c[key].count ? 4 : 0, (c[key].count / max) * 100)}%`, background: color }} /></div>
                  <div className="mt-1.5 flex flex-wrap gap-x-3 text-11.5 text-slate-500"><span>New <b className="text-slate-700">{c[key].new ?? '—'}</b></span><span>Lost <b className="text-slate-700">{c[key].lost ?? '—'}</b></span><span>Improved <b className="text-slate-700">{c.improved ?? '—'}</b></span><span>Declined <b className="text-slate-700">{c.declined ?? '—'}</b></span></div>
                </li>))}</ul>
            </Card>
          );
        })}
      </div>
      {mine?.not_ranking && <p className="text-12.5 text-amber-700 bg-amber-50 rounded px-3 py-2">{d.domain} is not in Google's top 20 for any of the {d.tracked} tracked keyword{d.tracked !== 1 ? 's' : ''} yet, so its figures are 0. The Page positions tab lists what to change to get ranking.</p>}
      {!d.comparable && <p className="text-11.5 text-slate-400">New, Improved, Lost and Declined appear after a second position check.</p>}
    </div>
  );
}

/** Pages: every page of the site (from the crawl) with where it ranks, what it carries and what is wrong with it. */
export function PagesTab({ b }) {
  const data = useApi(`/businesses/${b.id}/seo/top-pages-report?days=30`);
  const [busy, error, run] = useAction();
  const d = data.data;
  const crawling = Boolean(d?.crawling);
  usePoll(() => data.reload(true), crawling, 5000);  // follows the crawl until it ends; pauses on a hidden tab and never stacks requests
  const crawl = () => run('crawl', async () => { await api(`/businesses/${b.id}/seo/crawl-pages?pages=150`, { method: 'POST' }); data.reload(true); });
  if (data.error) return <Card><p className="text-13 text-rose-600">{data.error.message}</p></Card>;
  if (!d) return <SkList rows={6} />;
  const foreign = d.rows.some(r => !r.key.startsWith(d.domain.replace(/^www\./, '')));
  return (
    <div className="space-y-4">
      <Card title="Pages of your website" subtitle={d.audited_at ? `Crawled ${fmtDate(d.audited_at)} · ${d.total} page${d.total !== 1 ? 's' : ''} found` : 'The site has not been crawled yet'}
        action={<Button size="sm" variant="primary" icon={RefreshCw} busy={busy === 'crawl' || crawling} onClick={crawl}>{crawling ? 'Crawling…' : d.total ? 'Re-crawl all pages' : 'Crawl all pages'}</Button>}>
        <p className="text-13 text-slate-600">The crawl follows the sitemap and the links on every page (up to 150 pages), then adds each page's Google position, keywords, words, schema and issues.{(d.total <= 5 || foreign) && !crawling ? ' Only a few pages are known, or an older crawl used the wrong address: press Crawl all pages to list the whole site.' : ''}</p>
        {error && <p className="text-12 text-rose-600 mt-2">{error}</p>}
      </Card>
      {d.total ? <AllPages d={d} /> : <Card><Empty>{crawling ? 'Crawling the website: pages appear here as soon as it finishes.' : 'No page is known yet. Press Crawl all pages.'}</Empty></Card>}
    </div>
  );
}

/** Position of a page's affected keywords over time (lower is better). */
function KeywordTrend({ keywords }) {
  const [smart, setSmart] = useState(true);
  const [hidden, setHidden] = useState(() => new Set());
  const top = keywords.slice(0, 5);
  const dates = [...new Set(top.flatMap(k => (k.history || []).map(h => h.date)))].sort();
  if (!dates.length) return <p className="text-12 text-slate-500 mb-3">No check is saved for these keywords in the period.</p>;
  const data = dates.map(dt => Object.fromEntries([['date', dt.slice(5)], ...top.map(k => [k.keyword, (k.history || []).find(h => h.date === dt)?.position ?? null])]));
  const last = new Date(`${dates[dates.length - 1]}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });
  return (
    <div className="mb-4 rounded border border-slate-200 bg-white px-5 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="text-16 font-bold text-slate-900">Top Affected Keywords <span className="text-slate-500 font-normal">{last}</span></div>
        <label className="inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer"><input type="checkbox" checked={smart} onChange={e => setSmart(e.target.checked)} />Smart zoom</label>
      </div>
      <div className="h-52 mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 16, left: -6, bottom: 0 }}>
            <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
            <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
            <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} reversed domain={smart ? [(min) => Math.max(1, Math.floor(min) - 1), (max) => Math.ceil(max) + 1] : [1, 20]} />
            <Tooltip formatter={(v, n) => [v == null ? 'not in top 20' : v, n]} />
            {top.filter(k => !hidden.has(k.keyword)).map(k => <Line key={k.keyword} type="monotone" dataKey={k.keyword} stroke={PALETTE[top.indexOf(k) % PALETTE.length]} strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1.5 mt-1">
        {top.map((k, i) => (
          <label key={k.keyword} className="inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer">
            <input type="checkbox" checked={!hidden.has(k.keyword)} style={{ accentColor: PALETTE[i % PALETTE.length] }} onChange={() => setHidden(h => { const n = new Set(h); n.has(k.keyword) ? n.delete(k.keyword) : n.add(k.keyword); return n; })} />{k.keyword}
            <span className="text-slate-500 tabular-nums">{k.position ? `pos. ${k.position}` : ''}</span>
          </label>))}
      </div>
    </div>
  );
}

/** Cannibalization: keywords where more than one page of the site competes in Google, by page and by keyword, as in Semrush. */
export function Cannibalization({ d, b }) {
  const c = d.cannibal;
  const site = useApi(`/businesses/${b.id}/seo/top-pages-report?days=30`);
  const [only, setOnly] = useState(false);
  const [view, setView] = useState('pages');
  const [kq, setKq] = useState('');
  const [uq, setUq] = useState('');
  const [open, setOpen] = useState(() => new Set());
  const toggle = (key) => setOpen(o => { const n = new Set(o); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const col = c.health >= 80 ? '#10b981' : c.health >= 60 ? '#f59e0b' : '#ef4444';
  // Every page of the site (crawl + Google), the competing ones carrying their keyword detail.
  const allPages = useMemo(() => {
    const byKey = new Map();
    (c.page_rows || []).forEach(p => byKey.set(host(p.url) + path(p.url).replace(/\/$/, ''), { ...p, competing: true }));
    (site.data?.rows || []).filter(r => r.status !== 'lost').forEach(r => {
      const k = host(r.url) + path(r.url).replace(/\/$/, '');
      if (!byKey.has(k)) byKey.set(k, { url: r.url, affected: 0, avg_position: r.avg_position, avg_position_change: r.position_change ? -r.position_change : null, traffic: r.traffic, traffic_change: null, volume: null, keywords: [], competing: false, ranking: r.avg_position != null });
    });
    return [...byKey.values()].sort((a, z) => z.affected - a.affected || (a.avg_position ?? 999) - (z.avg_position ?? 999) || a.url.localeCompare(z.url));
  }, [c.page_rows, site.data]);
  const allKeywords = useMemo(() => {
    const comp = new Map((c.rows || []).map(r => [r.keyword, r]));
    return d.all_keywords.map(k => comp.get(k.keyword) || { keyword: k.keyword, rank: k.rank, volume: k.volume, pages: k.url ? [{ url: k.url, position: k.rank, traffic: k.traffic }] : [], competing: false }).map(r => ({ ...r, competing: comp.has(r.keyword) }));
  }, [c.rows, d.all_keywords]);
  const kwPages = useMemo(() => new Map(allKeywords.map(r => [r.keyword, r.pages || []])), [allKeywords]);
  const pageRows = allPages.filter(p => (!only || p.competing) && (!uq || p.url.toLowerCase().includes(uq.toLowerCase())) && (!kq || p.keywords.some(k => k.keyword.toLowerCase().includes(kq.toLowerCase()))));
  const kwRows = allKeywords.filter(r => (!only || r.competing) && (!kq || r.keyword.toLowerCase().includes(kq.toLowerCase())) && (!uq || r.pages.some(p => p.url.toLowerCase().includes(uq.toLowerCase()))));
  const ps = useSorted(pageRows, pageValue);
  const ks = useSorted(kwRows, kwValue);
  const list = view === 'pages' ? ps.sorted : ks.sorted;
  const pg = usePager(list, { size: 10, resetKey: `${view}|${only}|${kq}|${uq}` });
  const slice = pg.rows;
  const gauge = [{ v: c.health, c: col }, { v: 100 - c.health, c: '#e2e8f0' }];
  const series = c.series.filter(x => x.health != null).map(x => ({ date: x.date.slice(5), health: x.health, affected: x.affected }));
  const caret = (key) => <button type="button" onClick={() => toggle(key)} aria-label="Show details" className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"><ChevronRight size={14} className={`transition-transform ${open.has(key) ? 'rotate-90' : ''}`} /></button>;
  return (
    <div className="space-y-4">
      <Card title="Cannibalization health" subtitle="Two of your pages competing for the same keyword split the clicks. 100% means none do.">
        <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-[200px_170px_1fr]">
          <div><div className="relative h-24">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart><Pie data={gauge} dataKey="v" startAngle={180} endAngle={0} cy="92%" innerRadius="68%" outerRadius="100%" stroke="none" isAnimationActive={false}>{gauge.map((x, i) => <Cell key={i} fill={x.c} />)}</Pie></PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-x-0 bottom-0 text-center leading-none"><span className="text-24 font-bold tabular-nums" style={{ color: col }}>{c.health}%</span></div>
          </div>
            <div className="mt-1 text-center text-12 text-slate-500">{c.rate} rate{c.health_change != null && <span className="ml-1.5 font-semibold"><Chg v={c.health_change} d={0} unit="%" /></span>}</div></div>
          <div className="space-y-2">
            <div className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-12 text-slate-500">Affected keywords</div><div className="text-20 font-bold tabular-nums text-slate-900">{c.affected} <span className="text-13 font-normal text-slate-400">of {c.keywords}</span></div></div>
            <div className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-12 text-slate-500">Cannibal pages</div><div className="text-20 font-bold tabular-nums text-slate-900">{c.pages} <span className="text-13 font-normal text-slate-400">of {c.pages_total}</span></div></div>
          </div>
          {series.length > 1 ? (
            <div className="h-36">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
                  <defs><linearGradient id="cn-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6658dd" stopOpacity={0.25} /><stop offset="100%" stopColor="#6658dd" stopOpacity={0.03} /></linearGradient></defs>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} domain={[0, 100]} unit="%" />
                  <Tooltip formatter={(v, n) => [n === 'health' ? `${v}%` : v, n === 'health' ? 'Healthy keywords' : 'Affected keywords']} />
                  <Area type="monotone" dataKey="health" stroke="#6658dd" strokeWidth={2} fill="url(#cn-g)" dot={{ r: 3 }} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : <div className="rounded-lg border border-dashed border-slate-200 p-4 text-13 text-slate-500">The health line draws after the second position check.</div>}
        </div>
      </Card>

      <Card title={`Cannibalization (${list.length})`} pad={false}
        action={<div className="flex flex-wrap gap-2 items-center"><Filter value={kq} onChange={setKq} placeholder="Filter by keyword" /><Filter value={uq} onChange={setUq} placeholder="Filter by URL" />
          <CsvButton disabled={!list.length} onClick={() => (view === 'pages'
            ? downloadCsv(`cannibalization-pages-${d.domain}`, ['Page address', 'Status', 'Competing keywords', 'Average position', 'Change in position', 'Estimated traffic', 'Change in traffic', 'Searches per month', 'Keywords it competes for'], ps.sorted.map(p => [p.url, p.competing ? 'Competing' : p.ranking ? 'OK' : 'Not ranking', p.affected, p.avg_position ?? '', p.avg_position_change ?? '', d.has_volume ? (p.traffic ?? '') : '', d.has_volume ? (p.traffic_change ?? '') : '', p.volume ?? '', (p.keywords || []).map(k => k.keyword).join('; ')]))
            : downloadCsv(`cannibalization-keywords-${d.domain}`, ['Keyword', 'Status', 'Best position', 'Your pages in the results', 'Searches per month', 'Pages and positions'], ks.sorted.map(r => [r.keyword, r.competing ? 'Competing' : r.rank ? 'OK' : 'Not ranking', r.rank ?? '', (r.pages || []).length, r.volume ?? '', (r.pages || []).map(p => `${p.url} (position ${p.position || 'none'})`).join('; ')])))} /></div>}>
        <div className="px-5 pt-3 pb-3"><Segmented value={view} onChange={setView} options={[['pages', 'Pages', allPages.length], ['keywords', 'Keywords', allKeywords.length]]} />
          <label className="ml-4 inline-flex items-center gap-1.5 text-12.5 text-slate-600 cursor-pointer align-middle"><input type="checkbox" checked={only} onChange={e => setOnly(e.target.checked)} />Competing only ({c.page_rows?.length || 0} pages)</label></div>
        {slice.length ? (view === 'pages' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-13 min-w-[800px]">
              <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th> </Th><SortTh id="page" sort={ps.sort} onSort={ps.onSort} className={TC}>Page</SortTh><SortTh id="status" sort={ps.sort} onSort={ps.onSort} className={TC}>Status</SortTh><SortTh id="affected" sort={ps.sort} onSort={ps.onSort} right first="desc" className={TC}>Affected keywords</SortTh><SortTh id="pos" sort={ps.sort} onSort={ps.onSort} right className={TC}>Avg. pos.</SortTh><SortTh id="diff" sort={ps.sort} onSort={ps.onSort} right className={TC}>Diff</SortTh><SortTh id="traffic" sort={ps.sort} onSort={ps.onSort} right first="desc" className={TC}>Total est. traffic</SortTh><SortTh id="tdiff" sort={ps.sort} onSort={ps.onSort} right first="desc" className={TC}>Diff</SortTh><SortTh id="volume" sort={ps.sort} onSort={ps.onSort} right first="desc" className={TC}>Total volume</SortTh><Th c="text-right">Actions</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">{slice.map(p => (
                <React.Fragment key={p.url}>
                  <tr className="hover:bg-slate-50">
                    <td className="pl-3 w-8">{caret(p.url)}</td>
                    <td className="px-2.5 py-2.5"><Url u={p.url} /></td>
                    <td className="px-2.5 py-2.5">{p.competing ? <Badge tone="amber">Competing</Badge> : p.ranking ? <Badge tone="green">OK</Badge> : <Badge>Not ranking</Badge>}</td>
                    <td className="px-2.5 py-2.5  tabular-nums font-semibold">{p.affected}</td>
                    <td className="px-2.5 py-2.5  tabular-nums">{p.avg_position ?? Dash}</td>
                    <td className="px-2.5 py-2.5 text-right"><Chg v={p.avg_position_change} better="down" d={1} />{p.avg_position_change == null && Dash}</td>
                    <td className="px-2.5 py-2.5  tabular-nums">{d.has_volume ? p.traffic : Dash}</td>
                    <td className="px-2.5 py-2.5 text-right">{d.has_volume && p.traffic_change != null ? <Chg v={p.traffic_change} /> : Dash}</td>
                    <td className="px-2.5 py-2.5  tabular-nums">{p.volume != null ? fmt(p.volume) : Dash}</td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap pr-3"><OpenAct url={p.url} tip="Open: show this page in a new tab." /></td>
                  </tr>
                  {open.has(p.url) && (
                    <tr className="bg-slate-50/60"><td /><td colSpan={9} className="px-4 py-3">
                      <div className="text-11.5 font-semibold text-slate-500 mb-1.5">Keywords this page competes for, and every page of yours that Google shows for each</div>
                      {!p.keywords.length && <p className="text-13 text-slate-500">{p.ranking ? 'This page is the only one of yours in the results for its keywords.' : "This page does not rank in Google's top 20 for a tracked keyword yet."}</p>}
                      <KeywordTrend keywords={p.keywords} />
                      <div className="space-y-3">{p.keywords.map(k => {
                        const serp = kwPages.get(k.keyword) || [];
                        return (
                          <div key={k.keyword} className="rounded border border-slate-200 bg-white">
                            <div className="flex gap-3 text-13 px-3 py-2 border-b border-slate-100"><span className="text-indigo-700 font-medium flex-1">{k.keyword}</span><span className="tabular-nums text-slate-400">{k.volume != null ? `${fmt(k.volume)} /mo` : ''}</span></div>
                            <ul className="divide-y divide-slate-100">{serp.map(x => <li key={x.url} className={`flex gap-3 text-13 items-center px-3 py-1.5 ${x.url === p.url ? 'bg-indigo-50/50' : ''}`}><span className="flex-1 min-w-0"><Url u={x.url} />{x.url === p.url && <span className="ml-2 text-11 text-slate-500">this page</span>}</span><span className="tabular-nums text-slate-600 w-16 text-right">pos. {x.position || '—'}</span></li>)}</ul>
                            {!serp.length && <p className="px-3 py-2 text-12 text-slate-500">No page of yours in the saved results.</p>}
                          </div>);
                      })}</div>
                    </td></tr>
                  )}
                </React.Fragment>))}</tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-13 min-w-[640px]">
              <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><Th> </Th><SortTh id="keyword" sort={ks.sort} onSort={ks.onSort} className={TC}>Keyword</SortTh><SortTh id="status" sort={ks.sort} onSort={ks.onSort} className={TC}>Status</SortTh><SortTh id="best" sort={ks.sort} onSort={ks.onSort} right className={TC}>Best pos.</SortTh><SortTh id="pages" sort={ks.sort} onSort={ks.onSort} right first="desc" className={TC}>Pages in results</SortTh><SortTh id="volume" sort={ks.sort} onSort={ks.onSort} right first="desc" className={TC}>Volume</SortTh><Th c="text-right">Actions</Th></tr></thead>
              <tbody className="divide-y divide-slate-100">{slice.map(r => (
                <React.Fragment key={r.keyword}>
                  <tr className="hover:bg-slate-50">
                    <td className="pl-3 w-8">{caret(r.keyword)}</td>
                    <td className="px-2.5 py-2.5 font-medium text-indigo-700">{r.keyword}</td>
                    <td className="px-2.5 py-2.5">{r.competing ? <Badge tone="amber">Competing</Badge> : r.rank ? <Badge tone="green">OK</Badge> : <Badge>Not ranking</Badge>}</td>
                    <td className="px-2.5 py-2.5  tabular-nums">{r.rank ?? Dash}</td>
                    <td className="px-2.5 py-2.5  tabular-nums">{r.pages.length}</td>
                    <td className="px-2.5 py-2.5  tabular-nums">{r.volume != null ? fmt(r.volume) : Dash}</td>
                    <td className="px-2.5 py-2.5 text-right whitespace-nowrap"><KeywordActs keyword={r.keyword} /></td>
                  </tr>
                  {open.has(r.keyword) && (
                    <tr className="bg-slate-50/60"><td /><td colSpan={6} className="px-4 py-3">
                      <ul className="space-y-1">{r.pages.map(p => <li key={p.url} className="flex gap-3 text-13 items-center"><span className="flex-1"><Url u={p.url} /></span><span className="tabular-nums text-slate-600">pos. {p.position || '—'}</span>{d.has_volume && <span className="tabular-nums text-slate-400 w-24 text-right">{p.traffic} traffic</span>}</li>)}</ul>
                      {!r.pages.length && <p className="text-13 text-slate-500">None of your pages is in Google's top 20 for this keyword yet.</p>}
                      {r.competing && <p className="text-12 text-slate-500 mt-2">Keep the page with the best position, then merge or redirect the others into it.</p>}
                    </td></tr>
                  )}
                </React.Fragment>))}</tbody>
            </table>
          </div>
        )) : <Empty>{c.affected ? 'Nothing matches these filters.' : 'No keyword has two of your pages competing in Google. Nothing to merge.'}</Empty>}
        <Pager p={pg} label={view === 'pages' ? 'pages' : 'keywords'} />
      </Card>
    </div>
  );
}

/** Featured snippets: where Google shows an answer box, and which of them you hold. */
export function Snippets({ d }) {
  const [view, setView] = useState('opp');
  const all = d.snippets || [];
  const has = all.filter(s => s.yours);
  const opp = all.filter(s => !s.yours);
  const fresh = all.filter(s => !s.was);
  const rows = view === 'has' ? has : view === 'new' ? fresh : opp;
  const pct = (n) => all.length ? Math.round(n / all.length * 100) : 0;
  const { sorted, sort, onSort } = useSorted(rows, snipValue);
  const pg = usePager(sorted, { size: 25, resetKey: view });
  const slice = pg.rows;
  return (
    <div className="space-y-4">
      <Card title={`${all.length} keyword${all.length !== 1 ? 's' : ''} with featured snippets on the results page`}>
        <div className="grid sm:grid-cols-2 gap-4 max-w-2xl">
          {[['Already featured', has.length, '#10b981'], ['Opportunities', opp.length, '#6658dd']].map(([l, n, c]) => (
            <div key={l}><div className="flex justify-between text-13"><span className="font-semibold text-slate-700">{l}</span><span className="tabular-nums"><b style={{ color: c }}>{n}</b> <span className="text-slate-400">{pct(n)}%</span></span></div><div className="h-2 mt-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full" style={{ width: `${pct(n)}%`, background: c }} /></div></div>
          ))}
        </div>
      </Card>
      <Card title="Featured snippets" subtitle="Answer boxes, featured snippets and People-also-ask seen on the latest check" pad={false}
        action={<div className="flex flex-wrap items-center gap-2"><Segmented value={view} onChange={setView} options={[['opp', 'Opportunities', opp.length], ['has', 'Already featured', has.length], ['new', 'New on SERP', fresh.length]]} />
          <CsvButton disabled={!sorted.length} onClick={() => downloadCsv(`featured-snippets-${view}-${d.domain}`, ['Keyword', 'Feature', 'Searches per month', 'Potential', 'Your position', 'Yours'], sorted.map(s => [s.keyword, s.feature, s.volume ?? '', s.potential ?? '', s.rank ?? '', s.yours ? 'Yes' : 'No']))} /></div>}>
        {slice.length ? (
          <table className="w-full text-13">
            <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><SortTh id="keyword" sort={sort} onSort={onSort} className={TC}>Keyword</SortTh><SortTh id="feature" sort={sort} onSort={onSort} className={TC}>Feature</SortTh><SortTh id="volume" sort={sort} onSort={onSort} right first="desc" className={TC}>Volume</SortTh><SortTh id="potential" sort={sort} onSort={onSort} right first="desc" className={TC}>Est. traffic potential</SortTh><SortTh id="you" sort={sort} onSort={onSort} right className={TC}>You</SortTh><Th c="text-right">Actions</Th></tr></thead>
            <tbody className="divide-y divide-slate-100">{slice.map(s => (
              <tr key={s.keyword}><td className="px-4 py-2.5 font-medium text-indigo-700">{s.keyword}</td><td className="px-4 py-2.5 text-slate-600">{s.feature}</td>
                <td className="px-4 py-2.5  tabular-nums">{s.volume != null ? fmt(s.volume) : Dash}</td><td className="px-4 py-2.5  tabular-nums">{s.potential ?? Dash}</td>
                <td className="px-4 py-2.5 text-right">{s.yours ? <Badge tone="green"><Check size={11} /> Yours</Badge> : s.rank ? <span className="tabular-nums">#{s.rank}</span> : Dash}</td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap"><KeywordActs keyword={s.keyword} /></td></tr>))}</tbody>
          </table>
        ) : <Empty>{all.length ? 'Nothing in this view. Try another tab above the table.' : 'No snippet or answer box was seen on the latest checks.'}</Empty>}
        <Pager p={pg} label="keywords" />
        {opp.length > 0 && <p className="px-4 py-3 text-12 text-slate-500 border-t border-slate-100 flex gap-1.5"><Info size={12} className="mt-0.5 shrink-0" />To win one: add a 40-60 word direct answer under a question heading, plus FAQ schema, on the page that ranks.</p>}
      </Card>
    </div>
  );
}
