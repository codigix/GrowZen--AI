import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, Download, Flame, Search, Settings2, X } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip, CartesianGrid } from 'recharts';
import { Card } from './SeoUi';
import Select from '../components/Select';
import Tip from './Tip';
import { usePager, Pager, downloadCsv } from './DataTable';
import BacklinkWorkTable from './BacklinkWorkTable';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const box = 'h-4 w-4 rounded border-slate-300 cursor-pointer';
const GROUP_TITLE = { 'Link networks': 'Potential link networks', 'Harmful environment': 'Harmful environment', 'Manipulative links': 'Manipulative links', 'Spam in communities': 'Spam in communities', 'Irrelevant source domain': 'Irrelevant source domains', Complementary: 'Other signs worth a look' };
const ORDER = ['Link networks', 'Harmful environment', 'Spam in communities', 'Irrelevant source domain', 'Manipulative links', 'Complementary'];

function useInfo(rep) {
  const d = rep.data;
  return useMemo(() => {
    const m = new Map();
    [...d.domains, ...d.lost_domain_rows].forEach(x => m.set(x.domain, x));
    return (domain) => m.get(domain);
  }, [d]);
}

// ------------------------------------------------------------------------------------------------------------------------ Audit
/** One group of toxic markers as a compact tile: the title, its backlinks and the markers as chips that open the links. */
function InsightTile({ title, items, onReview }) {
  const links = items.reduce((n, m) => n + m.links, 0);
  return (
    <div className="flex flex-col rounded-lg bg-white px-3.5 py-2.5 ring-1 ring-slate-200">
      <div className="flex items-center gap-2"><Flame size={13} className="shrink-0 text-orange-500" /><span className="min-w-0 flex-1 truncate text-13.5 font-semibold text-slate-900" title={title}>{title}</span>
        <button type="button" onClick={() => onReview(items[0].key)} title="Review all these backlinks" className="shrink-0 text-12.5 font-semibold tabular-nums text-sky-600 hover:underline cursor-pointer">{fmt(links)}</button></div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">{items.map(m => <button key={m.key} type="button" onClick={() => onReview(m.key)} title={m.why} className="inline-flex items-center gap-1 rounded-full bg-slate-50 px-2 py-0.5 text-12 text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-orange-50 hover:ring-orange-200 cursor-pointer"><b className="tabular-nums text-slate-900">{fmt(m.links)}</b>{m.label}</button>)}</div>
    </div>
  );
}

export function AuditTab({ b, rep, markers, filterPreset, toast }) {
  const d = rep.data;
  const infoOf = useInfo(rep);
  const [group, setGroup] = useState('review');
  const [preset, setPreset] = useState(filterPreset || null);
  const [hide, setHide] = useState(false);
  const [howOpen, setHowOpen] = useState(false);
  const liveLinks = useMemo(() => d.links.filter(l => l.live), [d.links]);
  const countOf = (g) => liveLinks.filter(l => g === 'all' || infoOf(l.source_domain)?.group === g).length;
  const links = useMemo(() => liveLinks.filter(l => group === 'all' || infoOf(l.source_domain)?.group === group), [liveLinks, group, infoOf]);
  const byGroup = useMemo(() => {
    const g = {};
    Object.values(markers).filter(m => m.domains > 0).forEach(m => { (g[m.group] ||= []).push(m); });
    Object.values(g).forEach(arr => arr.sort((x, y) => y.links - x.links));
    return ORDER.filter(k => g[k]).map(k => [k, g[k]]);
  }, [markers]);
  const review = (marker) => { setGroup('review'); setPreset({ marker }); window.scrollTo?.({ top: 0 }); };
  const chip = (g, l) => <button key={g} type="button" onClick={() => { setGroup(g); setPreset(null); }} aria-pressed={group === g} className={`rounded-md px-2.5 py-1 text-13 cursor-pointer ring-1 ${group === g ? 'bg-sky-50 font-semibold text-sky-700 ring-sky-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className={group === g ? 'text-sky-600' : 'text-slate-400'}>{fmt(countOf(g))}</span></button>;
  const header = (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-18 font-bold text-slate-900">Audit</h3>
        <div className="flex flex-wrap items-center gap-1.5">{[['review', 'For review'], ['whitelist', 'Whitelist'], ['all', 'All links']].map(([g, l]) => chip(g, l))}</div>
        <div className="ml-auto flex items-center gap-4 text-13 text-slate-600">
          <button type="button" onClick={() => setHowOpen(v => !v)} aria-expanded={howOpen} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"><Settings2 size={14} className="text-sky-500" /><span className="border-b border-dotted border-slate-500">How to fix</span></button>
          {byGroup.length > 0 && <button type="button" onClick={() => setHide(v => !v)} className="inline-flex items-center gap-1 cursor-pointer hover:text-slate-900"><Flame size={14} className="text-orange-500" /><span className="border-b border-dotted border-slate-500">{hide ? 'Show insights' : 'Hide insights'}</span></button>}
        </div>
      </div>
      {howOpen && (
        <div className="grid gap-x-8 gap-y-2 rounded-lg bg-slate-50 px-4 py-3 text-13 text-slate-700 ring-1 ring-slate-200 md:grid-cols-2">
          <ol className="list-decimal space-y-1 pl-5"><li>Open a domain and check the quality of its links and how close they are to your business.</li><li>Whitelist what you trust. It leaves the For review list.</li><li>Press Remove for sites that may take the link down, then write to them from the Remove tab.</li><li>Press Disavow for the rest, export the file in the Disavow tab and upload it to <a href="https://search.google.com/search-console/disavow-links" target="_blank" rel="noreferrer" className="text-sky-600 hover:underline">Google's disavow tool</a>.</li></ol>
          <p className="self-center text-slate-600">Each box below is a group of warning signs. The number is how many backlinks show a sign of the group; click a sign to see only those links.</p>
        </div>)}
      {!hide && byGroup.length > 0 && <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">{byGroup.map(([g, items]) => <InsightTile key={g} title={GROUP_TITLE[g] || g} items={items} onReview={review} />)}</div>}
    </div>
  );
  return <BacklinkWorkTable key={`${group}|${JSON.stringify(preset)}`} b={b} rep={rep} markers={markers} toast={toast} links={links} infoOf={infoOf} header={header} preset={preset} defaultSortKey="date" />;
}

// ------------------------------------------------------------------------------------------------------------------------ Lost & Found
const SUBS = [['new', 'New'], ['broken', 'Broken'], ['lost', 'Lost']];
const RANGES = [['30', 'Last 30 days'], ['60', 'Last 60 days'], ['90', 'Last 90 days'], ['0', 'All time']];

export function LostFoundTab({ b, rep, markers, toast, filterPreset }) {
  const d = rep.data, t = d.summary;
  const infoOf = useInfo(rep);
  const [sub, setSub] = useState(filterPreset?.sub || 'new');
  const [days, setDays] = useState('90');
  const [chartDays, setChartDays] = useState(90);
  const [show, setShow] = useState({ new: true, broken: true, lost: true });
  const cut = days === '0' ? '' : new Date(Date.now() - Number(days) * 86400000).toISOString();
  const links = useMemo(() => d.links.filter(l => {
    if (sub === 'new') return l.live && l.first_seen && (!cut || l.first_seen >= cut);
    if (sub === 'broken') return l.live && l.state === 'BROKEN_TARGET';
    return !l.live && (!cut || (l.last_seen || '') >= cut);
  }), [d.links, sub, cut]);
  const data = d.daily.slice(-chartDays).map(x => ({ ...x, label: new Date(`${x.date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) }));
  const sum = (k) => data.reduce((n, x) => n + (x[k] || 0), 0);
  const colors = { new: '#818cf8', broken: '#ef4444', lost: '#f59e0b' };
  const TILES = [
    ['new', 'New', t.domains_new, t.links_new, 'Found by our crawler in the last 30 days.'],
    ['broken', 'Broken', t.domains_broken, t.links_broken, 'Links that point to a page of yours that does not load. Fix the page or redirect it.'],
    ['lost', 'Lost', t.domains_lost, t.links_lost, 'Links our crawler found before and cannot find now.'],
  ];
  const header = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-18 font-bold text-slate-900">Lost &amp; Found</h3>
        <div className="flex items-center gap-2 text-13 text-slate-600"><span>Show links of</span><Select value={days} onChange={e => setDays(e.target.value)} className="h-8 text-13 min-w-[150px]" aria-label="Period">{RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div></div>

      <div className="grid gap-3 sm:grid-cols-3" role="tablist" aria-label="Lost and found">
        {TILES.map(([k, l, dom, lin, hint]) => (
          <button key={k} type="button" role="tab" aria-selected={sub === k} aria-label={l} onClick={() => setSub(k)} title={hint}
            className={`relative overflow-hidden rounded-xl bg-white p-4 text-left ring-1 cursor-pointer transition ${sub === k ? 'ring-2' : 'ring-slate-200 hover:ring-slate-300'}`} style={sub === k ? { '--tw-ring-color': colors[k] } : undefined}>
            <span className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: colors[k] }} />
            <div className="flex items-baseline justify-between"><span className="text-14 font-semibold text-slate-900">{l}</span><span className="text-12 text-slate-500">{sub === k ? 'Showing below' : 'Show below'}</span></div>
            <div className="mt-1 flex items-baseline gap-5">
              <span><span className={`text-28 font-bold tabular-nums leading-none ${dom ? 'text-slate-900' : 'text-slate-300'}`}>{fmt(dom)}</span><span className="ml-1.5 text-12.5 text-slate-500">domain{dom === 1 ? '' : 's'}</span></span>
              <span><span className={`text-20 font-semibold tabular-nums leading-none ${lin ? 'text-slate-700' : 'text-slate-300'}`}>{fmt(lin)}</span><span className="ml-1.5 text-12.5 text-slate-500">backlink{lin === 1 ? '' : 's'}</span></span></div>
            <div className="mt-1.5 truncate text-12 text-slate-500">{hint}</div>
          </button>))}
      </div>

      <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2"><span className="text-14 font-semibold text-slate-900">New, Broken and Lost Domains</span>
            {[['new', 'New'], ['broken', 'Broken'], ['lost', 'Lost']].map(([k, l]) => <button key={k} type="button" aria-pressed={show[k]} onClick={() => setShow(p => ({ ...p, [k]: !p[k] }))} title={`${show[k] ? 'Hide' : 'Show'} ${l.toLowerCase()} domains`} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-12.5 ring-1 ring-inset cursor-pointer ${show[k] ? 'bg-white text-slate-800 ring-slate-300' : 'bg-slate-50 text-slate-400 ring-slate-200 line-through'}`}><span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: show[k] ? colors[k] : '#cbd5e1' }} />{l}<b className="tabular-nums">{sum(k)}</b></button>)}</div>
          <span className="inline-flex rounded-lg bg-slate-100 p-0.5 text-13">{[30, 60, 90].map(n => <button key={n} type="button" aria-pressed={chartDays === n} onClick={() => setChartDays(n)} className={`rounded-md px-3 py-1 cursor-pointer ${chartDays === n ? 'bg-white font-semibold text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}>{n} days</button>)}</span>
        </div>
        <div className="mt-2 h-44">{!data.length || !(sum('new') + sum('broken') + sum('lost')) ? <div className="grid h-full place-items-center text-13 text-slate-500">Nothing new, broken or lost in the last {chartDays} days.</div> : (
          <ResponsiveContainer width="100%" height="100%"><BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }} barGap={1}><CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748b' }} interval="preserveStartEnd" minTickGap={28} tickLine={false} axisLine={{ stroke: '#cbd5e1' }} /><YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
            <RTooltip cursor={{ fill: 'rgba(148,163,184,.14)' }} labelFormatter={(l, p) => new Date(`${p?.[0]?.payload?.date}T00:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} />
            {show.new && <Bar dataKey="new" name="New domains" fill={colors.new} radius={[3, 3, 0, 0]} maxBarSize={14} />}{show.broken && <Bar dataKey="broken" name="Broken domains" fill={colors.broken} radius={[3, 3, 0, 0]} maxBarSize={14} />}{show.lost && <Bar dataKey="lost" name="Lost domains" fill={colors.lost} radius={[3, 3, 0, 0]} maxBarSize={14} />}</BarChart></ResponsiveContainer>)}</div>
        <p className="text-11.5 text-slate-400">A domain counts as new on the day our crawler first found it, and as lost or broken on the day we last saw it.</p>
      </div>
    </div>
  );
  return <BacklinkWorkTable key={`${sub}|${days}`} b={b} rep={rep} markers={markers} toast={toast} links={links} infoOf={infoOf} header={header} defaultGroup="domain" preset={filterPreset} defaultSortKey="date" dateField={sub === 'new' ? 'first_seen' : 'last_seen'} />;
}

// ------------------------------------------------------------------------------------------------------------------------ Target Pages
export function TargetPagesTab({ rep, go }) {
  const all = rep.data.target_pages;
  const [q, setQ] = useState('');
  const [metric, setMetric] = useState('domains');
  const [onlyNew, setOnlyNew] = useState(false);
  const [onlyErr, setOnlyErr] = useState(false);
  const [sort, setSort] = useState({ key: 'active', dir: 'desc' });
  const m = metric === 'domains' ? { active: 'domains', new: 'domains_new', broken: 'domains_broken', lost: 'domains_lost' } : { active: 'links', new: 'links_new', broken: 'links_broken', lost: 'links_lost' };
  const val = { url: p => p.url, active: p => p[m.active], new: p => p[m.new], broken: p => p[m.broken], lost: p => p[m.lost], follow: p => (p.links ? p.follow / p.links : 0), toxic: p => p.toxic || 0, first: p => Date.parse(p.first || '') || 0 };
  const shown = useMemo(() => all.filter(p => (!q.trim() || p.url.toLowerCase().includes(q.trim().toLowerCase())) && (!onlyNew || p.is_new) && (!onlyErr || p.error))
    .sort((x, y) => { const a = val[sort.key](x), c = val[sort.key](y); const r = typeof a === 'string' ? a.localeCompare(c) : a - c; return sort.dir === 'asc' ? r : -r; }), [all, q, onlyNew, onlyErr, sort, metric]);
  const pg = usePager(shown, { size: 25, resetKey: `${q}|${metric}|${onlyNew}|${onlyErr}|${sort.key}|${sort.dir}` });
  const totalLinks = all.reduce((n, p) => n + p.links, 0);
  const errs = all.filter(p => p.error).length, news = all.filter(p => p.is_new).length;
  const top = all.slice().sort((x, y) => y.links - x.links)[0];
  const maxActive = Math.max(1, ...all.map(p => p[m.active]));
  const csv = () => downloadCsv(`target-pages-${rep.data.domain}`, ['Target page URL', 'Referring domains active', 'new', 'broken', 'lost', 'Backlinks active', 'new', 'broken', 'lost', 'Follow %', 'Links from toxic sites', 'First seen'], shown.map(p => [p.url, p.domains, p.domains_new, p.domains_broken, p.domains_lost, p.links, p.links_new, p.links_broken, p.links_lost, p.links ? Math.round(100 * p.follow / p.links) : '', p.toxic || 0, p.first || '']));
  const cell = (p, k, kind) => (p[k] ? <button type="button" onClick={() => go(kind === 'active' ? 'audit' : 'lost', { q: p.url, scope: 'target', sub: kind === 'active' ? undefined : kind })} className="font-semibold text-sky-600 hover:underline cursor-pointer tabular-nums">{fmt(p[k])}</button> : <span className="tabular-nums text-slate-300">0</span>);
  const Th = ({ k, children, right, tip }) => (
    <th aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2.5 font-semibold ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" title={tip || `Sort by ${String(children).toLowerCase()}`} onClick={() => setSort(p => (p.key === k ? { key: k, dir: p.dir === 'desc' ? 'asc' : 'desc' } : { key: k, dir: k === 'url' ? 'asc' : 'desc' }))} className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${sort.key === k ? 'text-slate-900' : ''}`}>{children}{sort.key === k ? (sort.dir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={12} className="text-slate-300" />}</button></th>);
  const tiles = [['Target pages', fmt(all.length), 'Pages of your site that have a link', null], ['With an error', fmt(errs), 'Links point to a page that does not load', errs ? () => setOnlyErr(true) : null, errs ? 'text-red-600' : 'text-slate-900'], ['New pages', fmt(news), 'First linked in the last 30 days', news ? () => setOnlyNew(true) : null], ['Most linked', top ? `${Math.round(100 * top.links / Math.max(1, totalLinks))}%` : '—', top ? `${top.url.replace(/^https?:\/\/[^/]+/, '') || '/'} gets the most links` : '', null]];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3"><h3 className="text-18 font-bold text-slate-900">Target Pages</h3><span className="text-13 text-slate-500">The pages of your site that other sites link to</span></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{tiles.map(([l, v, h, fn, tone]) => { const Tag = fn ? 'button' : 'div'; return <Tag key={l} type={fn ? 'button' : undefined} onClick={fn || undefined} title={h} className={`rounded-xl bg-white px-4 py-3 text-left ring-1 ring-slate-200 ${fn ? 'cursor-pointer hover:ring-slate-300' : ''}`}><div className="text-12.5 text-slate-600">{l}</div><div className={`text-24 font-bold tabular-nums leading-tight ${tone || 'text-slate-900'}`}>{v}</div><div className="truncate text-12 text-slate-500">{h}</div></Tag>; })}</div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
        <label className="relative min-w-[220px] flex-1 sm:max-w-sm"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search for URL" aria-label="Search for URL" className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-8 text-13 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100" />{q && <button type="button" onClick={() => setQ('')} aria-label="Clear the search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"><X size={13} /></button>}</label>
        <span className="inline-flex h-9 overflow-hidden rounded-lg ring-1 ring-slate-300" role="group" aria-label="Count">{[['domains', 'Ref. Domains'], ['links', 'Backlinks']].map(([k, l], i) => <button key={k} type="button" aria-pressed={metric === k} onClick={() => setMetric(k)} className={`px-3.5 text-13 cursor-pointer ${i ? 'border-l border-slate-300' : ''} ${metric === k ? 'bg-sky-50 font-semibold text-sky-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{l}</button>)}</span>
        {[['New pages', onlyNew, setOnlyNew], ['Target URL error', onlyErr, setOnlyErr]].map(([l, on, set]) => <label key={l} className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-13 cursor-pointer ring-1 ring-inset ${on ? 'bg-sky-50 font-semibold text-sky-700 ring-sky-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}><input type="checkbox" className={box} checked={on} onChange={e => set(e.target.checked)} />{l}</label>)}
        <button type="button" onClick={csv} disabled={!shown.length} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-13 text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Download size={14} />Export to CSV</button>
      </div>

      <Card pad={false}>
        <div className="overflow-x-auto"><table className="w-full min-w-[940px] text-13">
          <thead className="bg-slate-50 text-12 text-slate-700">
            <tr className="border-b border-slate-200"><Th k="url">Target Page URL</Th><Th k="active" right tip={`Active ${metric === 'domains' ? 'referring domains' : 'backlinks'}`}>Active</Th><Th k="new" right>New</Th><Th k="broken" right>Broken</Th><Th k="lost" right>Lost</Th><Th k="follow" right tip="Share of the backlinks that are follow links">Follow</Th><Th k="toxic" right tip="Links from toxic sites">Toxic</Th><Th k="first">First link</Th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!pg.rows.length && <tr><td colSpan={8} className="px-5 py-10 text-center text-slate-500">{all.length ? 'No page matches these filters.' : 'No backlinks yet.'}{(q || onlyNew || onlyErr) && <> <button type="button" onClick={() => { setQ(''); setOnlyNew(false); setOnlyErr(false); }} className="font-semibold text-sky-600 hover:underline cursor-pointer">Clear filters</button></>}</td></tr>}
            {pg.rows.map(p => {
              const host = (p.url.match(/^https?:\/\/[^/]+/) || [''])[0]; const path = p.url.slice(host.length) || '/';
              return (
                <tr key={p.url} className={`align-middle hover:bg-slate-50 ${p.error ? 'bg-orange-50/40' : ''}`}>
                  <td className="max-w-[420px] px-3 py-2.5"><span className="flex items-center gap-2"><button type="button" onClick={() => go('audit', { q: p.url, scope: 'target' })} title={`${p.url}. Open the links to this page`} className="min-w-0 truncate text-left hover:underline cursor-pointer"><span className="text-slate-400">{host.replace(/^https?:\/\//, '')}</span><b className="font-semibold text-slate-900">{path}</b></button>
                    <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.url}`} className="shrink-0 text-slate-400 hover:text-sky-600"><ExternalLink size={12} /></a>{p.error && <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-11.5 font-semibold text-red-700">Error</span>}{p.is_new && <span className="shrink-0 rounded bg-emerald-100 px-1.5 text-11.5 font-semibold text-emerald-700">New</span>}</span></td>
                  <td className="px-3 py-2.5 text-right"><div className="flex items-center justify-end gap-2"><span className="hidden h-1.5 w-16 rounded-full bg-slate-100 sm:block"><span className="block h-full rounded-full bg-sky-400" style={{ width: `${Math.max(p[m.active] ? 6 : 0, 100 * p[m.active] / maxActive)}%` }} /></span>{cell(p, m.active, 'active')}</div></td>
                  <td className="px-3 py-2.5 text-right">{cell(p, m.new, 'new')}</td><td className="px-3 py-2.5 text-right">{cell(p, m.broken, 'broken')}</td><td className="px-3 py-2.5 text-right">{cell(p, m.lost, 'lost')}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{p.links ? `${Math.round(100 * p.follow / p.links)}%` : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{p.toxic ? <span className="font-semibold text-red-600">{p.toxic}</span> : <span className="text-slate-300">0</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{p.first ? new Date(p.first).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</td></tr>);
            })}
          </tbody></table></div>
        <Pager p={pg} label="pages" />
      </Card>
      <p className="text-11.5 text-slate-400">Referral traffic per page is not shown: it needs an Analytics referral report. “Error” means a link points to this page and it does not load.</p>
    </div>
  );
}
