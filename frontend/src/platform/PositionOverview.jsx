import { KeywordActs } from './TableBits';
import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { ExternalLink, X, Plus, Download, Settings2, Sparkles, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Card, Button, useModulePath, useAction, Segmented } from './SeoUi';
import { api, fmt } from './seoApi';
import { AXIS, PALETTE, Th, Chg, Empty, Filter, path } from './PositionUi';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';
import Select from '../components/Select';

const METRICS = [['visibility', 'Visibility', '%', false], ['traffic', 'Est. Traffic', '', false], ['avg_position', 'Avg. Position', '', true]];
const INTENT = { informational: ['I', 'bg-indigo-100 text-indigo-700'], navigational: ['N', 'bg-violet-100 text-violet-700'], commercial: ['C', 'bg-amber-100 text-amber-700'], transactional: ['T', 'bg-emerald-100 text-emerald-700'], local: ['L', 'bg-sky-100 text-sky-700'] };
const TABS = [['positions', 'Positions'], ['traffic', 'Est. Traffic'], ['visibility', 'Visibility'], ['all', 'All']];
const sel = 'h-9 px-2.5 text-13 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer';
const overviewValue = (r, k) => {
  if (k === 'keyword') return r.keyword;
  if (k === 'intent') return r.intent || null;
  if (k === 'sf') return r.sf ?? null;
  if (k === 'kd') return r.kd ?? null;
  if (k === 'was') return r.was ?? null;
  if (k === 'rank') return r.rank ?? null;
  if (k === 'change') return r.change ?? null;
  if (k === 'visibility') return r.visibility ?? null;
  if (k === 'vdiff') return r.visibility_was != null && r.visibility != null ? r.visibility - r.visibility_was : null;
  if (k === 'traffic') return r.traffic ?? null;
  if (k === 'tdiff') return r.traffic != null && r.traffic_was != null ? r.traffic - r.traffic_was : null;
  if (k === 'volume') return r.volume ?? null;
  if (k === 'cpc') return r.cpc ?? null;
  if (k === 'url') return r.url || null;
  return null;
};
const dash = <span className="text-slate-300">—</span>;
const kdColor = (v) => (v == null ? '#cbd5e1' : v < 30 ? '#10b981' : v < 60 ? '#f59e0b' : '#ef4444');
const short = (d) => String(d).slice(5);
const longDate = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: '2-digit', year: 'numeric' });

/** The tag under a keyword: its name, or a small "add tag" box that saves the cluster. */
function TagPill({ r, b, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(r.tag || '');
  const [busy, error, run] = useAction();
  const save = () => run('tag', async () => { await api(`/businesses/${b.id}/keywords/${r.id}`, { method: 'PATCH', body: { keyword: r.keyword, cluster: text.trim() || null }, repeat: true }); setEditing(false); onChanged?.(); });
  if (!r.id) return r.tag ? <span className="mt-1 inline-block px-2 py-0.5 rounded-full border border-slate-200 text-11.5 text-slate-600">{r.tag}</span> : null;
  if (editing) {
    return (
      <span className="mt-1 inline-flex items-center gap-1">
        <input autoFocus value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') save(); if (e.key === 'Escape') setEditing(false); }} placeholder="Tag name" aria-label="Tag name" className="h-7 w-32 px-2 text-12 rounded border border-slate-300" />
        <Button size="sm" variant="primary" busy={busy === 'tag'} onClick={save}>Save</Button>{error && <span className="text-11 text-rose-600">{error}</span>}
      </span>
    );
  }
  return (
    <button type="button" onClick={() => setEditing(true)} className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-slate-200 text-11.5 text-slate-600 hover:bg-slate-100 cursor-pointer">
      {r.tag ? r.tag : <><Plus size={11} />add tag</>}
    </button>
  );
}

/** The expanded row: this keyword's position over time for your domain and the domains picked above. */
function PositionChart({ r, domains, colorOf, me }) {
  const [smart, setSmart] = useState(true);
  const [hidden, setHidden] = useState(() => new Set());
  const dates = r.history || [];
  const shown = domains.filter(x => !hidden.has(x));
  const data = dates.map(h => ({ date: short(h.date), ...Object.fromEntries(domains.map(x => [x, h.ranks[x] ?? null])) }));
  const lastDate = dates.length ? dates[dates.length - 1].date : null;
  return (
    <div className="px-6 py-4">
      <div className="flex items-start justify-between gap-3">
        <div className="text-15 font-bold text-slate-900">Positions <span className="text-slate-500 font-normal">{lastDate ? longDate(lastDate) : ''}</span></div>
        <label className="inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer"><input type="checkbox" checked={smart} onChange={e => setSmart(e.target.checked)} />Smart zoom</label>
      </div>
      <div className="h-56 mt-2">
        {dates.length ? (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 16, left: -6, bottom: 0 }}>
              <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
              <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
              <YAxis tick={AXIS} tickLine={false} axisLine={false} width={40} reversed domain={smart ? [(min) => Math.max(1, Math.floor(min) - 1), (max) => Math.ceil(max) + 1] : [1, 20]} allowDecimals />
              <Tooltip formatter={(v, n) => [v == null ? 'no impressions' : v, n]} />
              {shown.map(x => <Line key={x} type="monotone" dataKey={x} stroke={colorOf(x)} strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />)}
            </LineChart>
          </ResponsiveContainer>
        ) : <p className="text-13 text-slate-500 py-8 text-center">No check is saved for this keyword in the period.</p>}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-1.5 mt-1">
        {domains.map(x => {
          const ps = dates.map(h => h.ranks[x]).filter(v => v != null);
          return (
            <label key={x} className="inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer">
              <input type="checkbox" checked={!hidden.has(x)} style={{ accentColor: colorOf(x) }} onChange={() => setHidden(s => { const n = new Set(s); n.has(x) ? n.delete(x) : n.add(x); return n; })} />{x}
              <span className="text-slate-500 tabular-nums">{ps.length ? <>{ps[0]} <span className="mx-0.5">→</span> <b className="text-slate-800">{ps[ps.length - 1]}</b></> : 'not in top 20'}</span>
            </label>);
        })}
      </div>
    </div>
  );
}

function download(name, rows) {
  const head = ['Keyword', 'Intent', 'Keyword difficulty (%)', 'Position at the start', 'Position now', 'Change in position', 'Visibility (%)', 'Estimated traffic', 'Searches per month', 'Cost per click', 'Ranking page'];
  const body = rows.map(r => [r.keyword, r.intent || '', r.kd ?? '', r.was ?? '', r.rank ?? '', r.change ?? '', r.visibility ?? '', r.traffic ?? '', r.volume ?? '', r.cpc ?? '', r.url || '']);
  downloadCsv(name, head, body);
}

/** Overview: one figure over time for your domain and up to four others from the results, and the Rankings Overview table. */
export default function PositionOverview({ d, b, onChanged }) {
  const path_ = useModulePath();
  const me = d.domain;
  const [metric, setMetric] = useState('visibility');
  const [extra, setExtra] = useState(['', '', '', '']);
  const [hidden, setHidden] = useState(() => new Set());
  const [smart, setSmart] = useState(true);
  const [q, setQ] = useState('');
  const [filters, setFilters] = useState({ intent: '', band: '', tag: '' });
  const [showFilter, setShowFilter] = useState(false);
  const [tab, setTab] = useState('all');
  const [cols, setCols] = useState(() => new Set(['intent', 'kd', 'vol', 'cpc', 'url']));
  const [showCols, setShowCols] = useState(false);
  const [open, setOpen] = useState(() => new Set());
  const toggleRow = (k) => setOpen(o => { const n = new Set(o); n.has(k) ? n.delete(k) : n.add(k); return n; });

  const series = d.domain_series || {};
  const chosen = [me, ...extra.filter(Boolean)];
  const pickable = Object.keys(series).filter(x => x !== me);
  const m = METRICS.find(x => x[0] === metric);
  const colorOf = (dom) => PALETTE[chosen.indexOf(dom) % PALETTE.length];
  const dates = (series[me] || []).map(x => x.date);
  const data = dates.map((date, i) => ({ date: short(date), ...Object.fromEntries(chosen.map(dom => [dom, series[dom]?.[i]?.[metric] ?? null])) }));
  const shown = chosen.filter(x => !hidden.has(x));
  const lastOf = (dom) => { const v = series[dom]?.map(x => x[metric]).filter(x => x != null); return v?.length ? v[v.length - 1] : null; };
  const firstOf = (dom) => { const v = series[dom]?.map(x => x[metric]).filter(x => x != null); return v?.length ? v[0] : null; };
  const big = lastOf(me);
  const change = big != null && firstOf(me) != null && dates.length > 1 ? Math.round((big - firstOf(me)) * 100) / 100 : null;

  const tags = [...new Set(d.all_keywords.map(r => r.tag).filter(Boolean))];
  const intents = [...new Set(d.all_keywords.map(r => r.intent).filter(Boolean))];
  const rows = useMemo(() => {
    const f = d.all_keywords.filter(r => (!q || r.keyword.toLowerCase().includes(q.toLowerCase())) && (!filters.intent || r.intent === filters.intent) && (!filters.tag || r.tag === filters.tag)
      && (!filters.band || (filters.band === 'top3' ? r.rank && r.rank <= 3 : filters.band === 'top10' ? r.rank && r.rank <= 10 : filters.band === 'out' ? !r.rank : r.rank > 10)));
    return f;
  }, [d.all_keywords, q, filters]);
  const { sorted, sort, onSort } = useSorted(rows, overviewValue, { key: 'rank', dir: 'asc' });
  const pager = usePager(sorted, { size: 10, resetKey: `${q}|${JSON.stringify(filters)}|${tab}` });
  const active = Object.values(filters).filter(Boolean).length;
  const th = (key, label, right = true, first = right ? 'desc' : 'asc', pad = 'px-3 py-2.5 whitespace-nowrap') => <SortTh id={key} sort={sort} onSort={onSort} right={right} first={first} className={pad}>{label}</SortTh>;
  const th4 = (key, label, right = false) => th(key, label, right, right ? 'desc' : 'asc', 'px-4 py-2.5 whitespace-nowrap');
  const first = d.period.start.slice(5), last = d.period.end.slice(5);
  const show = (group) => tab === 'all' || tab === group;
  const toggleCol = (c) => setCols(s => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; });

  return (
    <div className="space-y-4">
      <div className="space-y-2.5 rounded-xl bg-white p-3 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-9 items-center gap-2 rounded border border-indigo-300 bg-indigo-50 pl-3 pr-3 text-13 font-semibold text-slate-800"><span className="h-2.5 w-2.5 rounded-full" style={{ background: colorOf(me) }} />{me}</span>
          {pickable.length > 0 && <span className="text-12 text-slate-500">compare with</span>}
          {pickable.length > 0 && extra.map((v, i) => (
            <Select key={i} className={sel} value={v} aria-label={`Add domain ${i + 1}`} onChange={e => setExtra(x => x.map((y, j) => (j === i ? e.target.value : y)))}>
              <option value="">Add domain</option>
              {pickable.filter(x => x === v || !extra.includes(x)).map(x => <option key={x} value={x}>{x}</option>)}
            </Select>))}
          <span className="ml-auto text-12.5 text-slate-500">{d.period.start} → {d.period.end}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Filter value={q} onChange={setQ} placeholder="Filter by keyword" />
          <Segmented size="sm" label="Positions" value={filters.band || 'all'} onChange={(v) => setFilters(f => ({ ...f, band: v === 'all' ? '' : v }))} options={[['all', 'All'], ['top3', 'Top 3'], ['top10', 'Top 10'], ['11-20', '11 to 20'], ['out', 'Not ranking']]} />
          {intents.length > 0 && <Select className={sel} value={filters.intent} onChange={e => setFilters(f => ({ ...f, intent: e.target.value }))} aria-label="Intent"><option value="">Any intent</option>{intents.map(i => <option key={i}>{i}</option>)}</Select>}
          {tags.length > 0 && <Select className={sel} value={filters.tag} onChange={e => setFilters(f => ({ ...f, tag: e.target.value }))} aria-label="Tag"><option value="">Any tag</option>{tags.map(t => <option key={t}>{t}</option>)}</Select>}
          {active > 0 && <button type="button" onClick={() => setFilters({ intent: '', band: '', tag: '' })} className="cursor-pointer text-13 font-semibold text-indigo-600 hover:underline">Clear filters</button>}
        </div>
      </div>

      <Card pad={false}>
        <div className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 md:grid-cols-3">
          {METRICS.map(([id, label, unit, lowerBetter]) => {
            const vals = (series[me] || []).map(x => x[id]).filter(x => x != null);
            const now = vals.length ? vals[vals.length - 1] : null, was = vals.length ? vals[0] : null;
            const ch = now != null && was != null && vals.length > 1 ? Math.round((now - was) * 100) / 100 : null;
            return (
              <button key={id} type="button" onClick={() => setMetric(id)} aria-pressed={metric === id} className={`cursor-pointer rounded-xl p-3.5 text-left ring-1 ring-inset transition ${metric === id ? 'bg-indigo-50 ring-indigo-300' : 'bg-white ring-slate-200 hover:ring-slate-300'}`}>
                <div className="text-12.5 font-semibold text-slate-500">{label}</div>
                <div className="mt-0.5 flex items-baseline gap-2"><span className={`text-26 font-bold tabular-nums ${metric === id ? 'text-indigo-700' : 'text-slate-900'}`}>{now == null ? '—' : `${id === 'traffic' ? fmt(Math.round(now)) : now}${unit}`}</span>{ch != null && <Chg v={ch} better={lowerBetter ? 'down' : 'up'} />}</div>
                <div className="text-11.5 text-slate-500">{lowerBetter ? 'lower is better' : id === 'traffic' ? 'visits a month, modelled' : 'share of possible clicks'}</div>
              </button>);
          })}
        </div>
        <div className="px-5 py-4">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {chosen.map(dom => (
              <label key={dom} className="inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer">
                <input type="checkbox" checked={!hidden.has(dom)} style={{ accentColor: colorOf(dom) }} onChange={() => setHidden(s => { const n = new Set(s); n.has(dom) ? n.delete(dom) : n.add(dom); return n; })} />{dom}
                {dom !== me && lastOf(dom) != null && <span className="text-slate-400 tabular-nums">{metric === 'traffic' ? fmt(Math.round(lastOf(dom))) : lastOf(dom)}{m[2]}</span>}
              </label>))}
            <label className="ml-auto inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer"><input type="checkbox" checked={smart} onChange={e => setSmart(e.target.checked)} />Smart zoom</label>
          </div>
          <div className="h-60 mt-2">
            {dates.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data} margin={{ top: 8, right: 16, left: -6, bottom: 0 }}>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="date" tick={AXIS} tickLine={false} axisLine={false} minTickGap={24} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} width={44} reversed={m[3]} domain={m[3] ? [1, 'dataMax + 2'] : smart ? ['auto', 'auto'] : [0, 'auto']} />
                  <Tooltip formatter={(v, n) => [v == null ? 'no data' : `${v}${m[2]}`, n]} />
                  {shown.map(dom => <Line key={dom} type="monotone" dataKey={dom} stroke={colorOf(dom)} strokeWidth={2} dot={{ r: 4 }} connectNulls isAnimationActive={false} />)}
                </LineChart>
              </ResponsiveContainer>
            ) : <Empty>No position has been checked in this period yet.</Empty>}
          </div>
          {dates.length === 1 && <p className="text-12 text-slate-400">One check so far: the lines draw as more checks are saved.</p>}
        </div>
      </Card>

      <Card title={<span>Rankings Overview <span className="text-slate-500 font-normal">{rows.length ? `${pager.from + 1}-${pager.to}` : '0'} ({rows.length})</span></span>} pad={false}
        action={<div className="relative">
          <Button size="sm" icon={Settings2} onClick={() => setShowCols(o => !o)}>Table settings</Button>
          {showCols && (
            <div className="absolute right-0 top-full mt-1 z-20 w-48 rounded bg-white shadow-lg ring-1 ring-slate-200 p-2 text-13">
              {[['intent', 'Intent'], ['kd', 'KD %'], ['vol', 'Volume'], ['cpc', 'CPC'], ['url', 'URL']].map(([c, l]) => <label key={c} className="flex items-center gap-2 px-2 py-1.5 cursor-pointer hover:bg-slate-50 rounded"><input type="checkbox" checked={cols.has(c)} onChange={() => toggleCol(c)} />{l}</label>)}
            </div>)}
        </div>}>
        <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
          <Link to={path_('keyword-management')} className="h-9 px-3 rounded inline-flex items-center text-13 font-semibold bg-indigo-600 text-white hover:bg-indigo-700">Add keywords</Link>
          <Button size="sm" icon={Download} onClick={() => download(`keyword-rankings-${me}`, sorted)} title="Download every keyword (all pages, with the search and filters applied) as a CSV file">Export CSV</Button>
          <Segmented size="sm" label="Columns to show" className="ml-1" value={tab} onChange={setTab} options={TABS.map(([id, l]) => ({ id, label: id === 'all' ? 'All columns' : l }))} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-13 min-w-[1180px]">
            <thead className="bg-slate-50 text-11.5 text-slate-500">
              <tr>
                <Th> </Th>{th('keyword', 'Keyword', false)}
                {cols.has('intent') && th4('intent', 'Intent')}{cols.has('sf') && th4('sf', 'SF', true)}{cols.has('kd') && th4('kd', 'KD %', true)}
                {show('positions') && <>{th4('was', `Pos. ${first}`, true)}{th('rank', `Pos. ${last}`, true, 'asc')}{th4('change', 'Diff', true)}</>}
                {show('visibility') && <>{th('visibility', 'Visibility')}{th4('vdiff', 'Diff', true)}</>}
                {show('traffic') && <>{th('traffic', 'Est. Traffic')}{th4('tdiff', 'Diff', true)}</>}
                {cols.has('vol') && th('volume', 'Vol.')}{cols.has('cpc') && th4('cpc', 'CPC', true)}{cols.has('url') && th4('url', 'URL')}<Th c="text-right">Actions</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pager.rows.map(r => {
                const vd = r.visibility_was != null ? Math.round((r.visibility - r.visibility_was) * 1000) / 1000 : null;
                const td = r.traffic != null && r.traffic_was != null ? Math.round((r.traffic - r.traffic_was) * 100) / 100 : null;
                return (
                  <React.Fragment key={r.keyword}>
                    <tr className={open.has(r.keyword) ? 'bg-slate-50' : 'hover:bg-slate-50'}>
                      <td className="pl-3 pt-3 w-8 align-top"><button type="button" aria-label={open.has(r.keyword) ? 'Hide the position chart' : 'Show the position chart'} onClick={() => toggleRow(r.keyword)} className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"><ChevronRight size={15} className={`transition-transform ${open.has(r.keyword) ? 'rotate-90' : ''}`} /></button></td>
                      <td className="min-w-[240px] max-w-[320px] px-3 py-3 align-top"><button type="button" onClick={() => toggleRow(r.keyword)} className="cursor-pointer text-left font-medium text-indigo-700 hover:underline">{r.keyword}</button><div className="[&_*]:whitespace-nowrap"><TagPill r={r} b={b} onChanged={onChanged} /></div></td>
                      {cols.has('intent') && <td className="px-3 py-3">{r.intent && INTENT[r.intent] ? <span title={r.intent} className={`inline-flex w-5 h-5 rounded text-[11px] font-bold items-center justify-center ${INTENT[r.intent][1]}`}>{INTENT[r.intent][0]}</span> : <span className="text-slate-400">n/a</span>}</td>}
                      {cols.has('sf') && <td className="px-3 py-3  tabular-nums">{r.sf ? <span className="inline-flex items-center gap-1" title="SERP features on this results page"><Sparkles size={12} className="text-slate-400" />{r.sf}</span> : dash}</td>}
                      {cols.has('kd') && <td className="px-3 py-3  tabular-nums">{r.kd != null ? <span className="inline-flex items-center gap-1.5">{r.kd}<span className="w-2.5 h-2.5 rounded-full" style={{ background: kdColor(r.kd) }} /></span> : dash}</td>}
                      {show('positions') && <>
                        <td className="px-3 py-3  tabular-nums">{r.was ?? dash}</td>
                        <td className="px-3 py-3 tabular-nums">{r.rank == null ? dash : <span className={`inline-block min-w-[2rem] rounded-md px-1.5 py-0.5 text-center font-bold ${r.rank <= 3 ? 'bg-emerald-50 text-emerald-700' : r.rank <= 10 ? 'bg-sky-50 text-sky-700' : r.rank <= 20 ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{r.rank}</span>}</td>
                        <td className="px-3 py-3 text-right">{r.change == null ? dash : r.change ? <Chg v={r.change} d={0} /> : <span className="text-slate-500">0</span>}</td></>}
                      {show('visibility') && <>
                        <td className="px-3 py-3 tabular-nums"><span className="inline-flex items-center gap-2"><span className="hidden h-1.5 w-12 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full bg-indigo-400" style={{ width: `${Math.max(r.visibility ? 3 : 0, Math.min(100, (Number(r.visibility) || 0) * 4))}%` }} /></span>{r.visibility}%</span></td>
                        <td className="px-3 py-3 tabular-nums">{vd == null ? dash : vd ? <Chg v={vd} d={2} /> : <span className="text-slate-500">0</span>}</td></>}
                      {show('traffic') && <>
                        <td className="px-3 py-3 tabular-nums">{r.traffic != null ? fmt(Math.round(r.traffic)) : dash}</td>
                        <td className="px-3 py-3  tabular-nums">{td == null ? dash : td ? <Chg v={td} /> : <span className="text-slate-500">0</span>}</td></>}
                      {cols.has('vol') && <td className="px-3 py-3  tabular-nums">{r.volume != null ? fmt(r.volume) : dash}</td>}
                      {cols.has('cpc') && <td className="px-3 py-3 tabular-nums">{r.cpc != null ? `₹${Number(r.cpc).toFixed(2)}` : dash}</td>}
                      {cols.has('url') && <td className="px-3 py-3 max-w-[260px] truncate">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" title={r.url} className="text-indigo-700 hover:underline inline-flex items-center gap-1">{path(r.url)}<ExternalLink size={10} className="shrink-0" /></a> : dash}</td>}
                      <td className="px-3 py-3 text-right whitespace-nowrap align-top"><KeywordActs keyword={r.keyword} url={r.url} /></td>
                    </tr>
                    {open.has(r.keyword) && <tr><td colSpan={17} className="p-0 border-y-2 border-indigo-200 bg-white"><PositionChart r={r} domains={chosen} colorOf={colorOf} me={me} /></td></tr>}
                  </React.Fragment>);
              })}
              {!pager.rows.length && <tr><td colSpan={17} className="px-5 py-10 text-center text-slate-500">No keyword matches these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager p={pager} label="keywords" />
      </Card>
      <p className="text-11.5 text-slate-400">Positions are Google Search Console's average positions from your saved checks. Visibility and traffic are modelled with a standard click-through curve and the keyword volumes you track.</p>
    </div>
  );
}
