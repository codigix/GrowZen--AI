import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, ExternalLink, Search, X } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip as RTooltip, Cell, CartesianGrid, PieChart, Pie } from 'recharts';
import Tip from './Tip';
import { usePager, Pager } from './DataTable';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const pctN = (n, of) => (of ? Math.round((1000 * n) / of) / 10 : 0);
const pct = (n, of) => `${pctN(n, of)}%`;
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const link = 'font-semibold text-sky-600 hover:underline cursor-pointer tabular-nums';
const ghost = 'inline-flex items-center rounded-lg px-4 py-2 text-13 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer';
const Hint = ({ text }) => <Tip text={text} wide><span className="ml-1 cursor-help text-12 text-slate-400">ⓘ</span></Tip>;

const ANCHOR_LABEL = { money: 'Money', compound: 'Compound', branded: 'Branded', organic: 'Organic', other: 'Other', naked: 'Naked', empty: 'Empty' };
const ANCHOR_HINT = { money: 'Keyword or commercial phrases. Overused, they look bought or asked for.', compound: 'Your brand name together with other words.', branded: 'Your brand name.', organic: 'A single plain word.', other: 'Any other text.', naked: 'A plain web address.', empty: 'A link with no text (an image or an icon).' };
const ANCHOR_COLOR = { money: '#ef4444', compound: '#f97316', branded: '#10b981', organic: '#38bdf8', other: '#94a3b8', naked: '#a78bfa', empty: '#fbbf24' };
const AUTH_COLOR = ['#10b981', '#38bdf8', '#facc15', '#fb923c', '#ef4444'];
const AUTH_RANGE = [[81, 100, '81-100'], [61, 80, '61-80'], [41, 60, '41-60'], [21, 40, '21-40'], [0, 20, '0-20']];
const PILL = { toxic: 'bg-red-100 text-red-700', potential: 'bg-orange-100 text-orange-700' };

/** One card: a title, one sentence that says what the figures mean, the content and a link on. */
function Section({ title, hint, insight, tone = 'slate', right, children, footer, className = '' }) {
  const tones = { slate: 'bg-slate-50 text-slate-700', good: 'bg-emerald-50 text-emerald-800', warn: 'bg-orange-50 text-orange-800', bad: 'bg-red-50 text-red-800' };
  return (
    <section className={`flex flex-col rounded-xl bg-white shadow-sm ring-1 ring-slate-200 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3"><h3 className="text-16 font-semibold text-slate-900">{title}{hint && <Hint text={hint} />}</h3>{right}</div>
      {insight && <p className={`mx-5 mt-4 rounded-lg px-3 py-2 text-13 ${tones[tone]}`}>{insight}</p>}
      <div className="flex-1 p-5">{children}</div>
      {footer && <div className="border-t border-slate-200 px-5 py-3">{footer}</div>}
    </section>
  );
}

/** A number with its share as a thin bar behind it. */
function Meter({ n, share, color = '#38bdf8', onClick, label }) {
  return (
    <div className="min-w-[96px]">
      <div className="flex items-baseline justify-end gap-2 tabular-nums"><span className="text-12 text-slate-500">{share}%</span>{onClick ? <button type="button" onClick={onClick} title={label} className={link}>{fmt(n)}</button> : <b className="text-sky-600">{fmt(n)}</b>}</div>
      <div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full" style={{ width: `${Math.max(n ? 3 : 0, Math.min(100, share))}%`, backgroundColor: color }} /></div>
    </div>
  );
}

function SortTh({ k, sort, setSort, children, right, tip }) {
  const on = sort.key === k;
  return (
    <th aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2.5 font-semibold ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" title={tip || `Sort by ${String(children).toLowerCase()}`} onClick={() => setSort(p => (p.key === k ? { key: k, dir: p.dir === 'desc' ? 'asc' : 'desc' } : { key: k, dir: ['text', 'url', 'type'].includes(k) ? 'asc' : 'desc' }))} className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${on ? 'text-slate-900' : ''}`}>{children}{on ? (sort.dir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={12} className="text-slate-300" />}</button></th>);
}
const sorter = (rows, sort, val) => rows.slice().sort((a, b) => { const x = val[sort.key](a), y = val[sort.key](b); const r = typeof x === 'string' ? x.localeCompare(y) : x - y; return sort.dir === 'asc' ? r : -r; });

export default function Breakdowns({ rep, go, anchorType, setAnchorType, onlyErr, setOnlyErr }) {
  const d = rep.data;
  const domains = d.domains;
  const total = domains.length;
  const totalLinks = d.totals.links;

  // ---- categories: what kind of sites link here, how strong and how risky they are
  const cats = useMemo(() => {
    const m = new Map();
    domains.forEach(x => { const c = m.get(x.category) || { label: x.category, domains: 0, links: 0, toxic: 0, potential: 0, as: [] }; c.domains += 1; c.links += x.links; if (x.band === 'toxic') c.toxic += 1; if (x.band === 'potential') c.potential += 1; if (x.authority != null) c.as.push(x.authority); m.set(x.category, c); });
    return [...m.values()].map(c => ({ ...c, avg: c.as.length ? Math.round(c.as.reduce((a, b) => a + b, 0) / c.as.length) : null })).sort((a, b) => b.domains - a.domains || b.links - a.links);
  }, [domains]);
  const [allCats, setAllCats] = useState(false);
  const topCat = cats[0];

  // ---- authority: five ranges, with what is in each
  const auth = useMemo(() => AUTH_RANGE.map(([lo, hi, label], i) => {
    const ds = domains.filter(x => x.authority != null && x.authority >= lo && x.authority <= hi);
    return { label, domains: ds.length, links: ds.reduce((n, x) => n + x.links, 0), toxic: ds.filter(x => x.band === 'toxic').length, color: AUTH_COLOR[i] };
  }), [domains]);
  const weak = auth[3].domains + auth[4].domains, rated = auth.reduce((n, a) => n + a.domains, 0);
  const strong = auth[0].domains + auth[1].domains;

  // ---- anchors
  const typeTotal = Object.values(d.anchor_types).reduce((a, b) => a + b, 0);
  const typeRows = Object.keys(ANCHOR_LABEL).map(k => {
    const as = d.anchors.filter(a => a.type === k);
    return { key: k, n: d.anchor_types[k] || 0, share: pctN(d.anchor_types[k] || 0, typeTotal), toxic: as.reduce((n, a) => n + (a.toxic || 0), 0), distinct: as.length };
  });
  const risky = typeRows.filter(r => ['money', 'compound'].includes(r.key)).reduce((n, r) => n + r.share, 0);
  const [aq, setAq] = useState('');
  const [aSort, setASort] = useState({ key: 'first_seen', dir: 'desc' });
  const aVal = { text: a => a.text || '', type: a => a.type, domains: a => a.domains, links: a => a.links, toxic: a => a.toxic || 0, follow: a => (a.links ? a.follow / a.links : 0), first_seen: a => Date.parse(a.first_seen || '') || 0 };
  const anchors = useMemo(() => sorter(d.anchors.filter(a => (!anchorType || a.type === anchorType) && (!aq.trim() || (a.text || 'empty anchor').toLowerCase().includes(aq.trim().toLowerCase()))), aSort, aVal), [d.anchors, anchorType, aq, aSort]);
  const apg = usePager(anchors, { size: 8, resetKey: `${anchorType}|${aq}|${aSort.key}|${aSort.dir}` });
  const maxAnchor = Math.max(1, ...d.anchors.map(a => a.links));

  // ---- target pages
  const errPages = d.target_pages.filter(p => p.broken);
  const [pSort, setPSort] = useState({ key: 'domains', dir: 'desc' });
  const pVal = { url: p => p.url, domains: p => p.domains, links: p => p.links, follow: p => (p.links ? p.follow / p.links : 0), toxic: p => p.toxic || 0, first: p => Date.parse(p.first || '') || 0 };
  const pages = useMemo(() => sorter(d.target_pages.filter(p => !onlyErr || p.broken), pSort, pVal), [d.target_pages, onlyErr, pSort]);
  const ppg = usePager(pages, { size: 5, resetKey: `${onlyErr}|${pSort.key}|${pSort.dir}` });
  const maxPageLinks = Math.max(1, ...d.target_pages.map(p => p.links));
  const topPage = d.target_pages[0];
  const homeShare = topPage ? pctN(topPage.links, totalLinks) : 0;

  // ---- attributes and link types
  const at = d.attributes;
  const attrTotal = at.follow + at.nofollow + at.sponsored + at.ugc;
  const attrRows = [['Follow', at.follow, '#10b981', 'Links that can pass ranking value.'], ['Nofollow', at.nofollow, '#38bdf8', 'Links marked rel="nofollow": they bring visitors and pass little value.'], ['Sponsored', at.sponsored, '#a78bfa', 'Links marked as paid or sponsored.'], ['UGC', at.ugc, '#fbbf24', 'Links marked as user-generated content (comments, forums).']];
  const lt = d.link_types;
  const ltTotal = (lt.Text || 0) + (lt.Image || 0);
  const ltRows = [['Text', '#38bdf8', 'Hyperlinks within text: the most common kind.', lt.Text], ['Image', '#10b981', 'Images that carry a hyperlink (a link with no text).', lt.Image], ['Frame', '#a78bfa', 'Links inside HTML frames. Our crawler cannot tell these apart.', null], ['Form', '#fbbf24', 'Links sent through a form or search bar. Our crawler cannot tell these apart.', null]];

  const toxicTotal = domains.filter(x => x.band === 'toxic').length;
  return (
    <div className="space-y-4">
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        {/* ---- categories */}
        <Section title="Top Referring Domain Categories" hint="The kinds of sites that link to you, how strong they are (average Authority Score) and how many look toxic. Click a category to open its sites."
          insight={topCat ? `${pct(topCat.domains, total)} of your referring sites are “${topCat.label}”. ${cats.length > 1 ? `${cats.length} kinds of sites link to you in all.` : 'Only one kind of site links to you: a wider mix looks more natural.'}` : null} tone={cats.length > 1 ? 'slate' : 'warn'}
          footer={<div className="flex flex-wrap items-center gap-3"><Link to="/backlinks/domains" className={ghost}>View full report</Link>{cats.length > 6 && <button type="button" onClick={() => setAllCats(v => !v)} className="text-13 font-semibold text-sky-600 hover:underline cursor-pointer">{allCats ? 'Show fewer' : `Show all ${cats.length}`}</button>}</div>}>
          <table className="w-full text-13.5">
            <thead><tr className="text-12 text-slate-500"><th className="pb-2 text-left font-semibold">Category</th><th className="pb-2 text-right font-semibold">Domains</th><th className="pb-2 pl-3 text-right font-semibold">Backlinks</th><th className="pb-2 pl-3 text-right font-semibold" title="Average Authority Score of the sites">Avg AS</th><th className="pb-2 pl-3 text-right font-semibold">Toxic</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {!cats.length && <tr><td colSpan={5} className="py-6 text-center text-slate-500">No referring domains yet.</td></tr>}
              {(allCats ? cats : cats.slice(0, 6)).map(c => (
                <tr key={c.label}><td className="py-2.5 pr-2"><button type="button" onClick={() => go('audit', null, null, c.label)} title={`Open the ${c.label} sites`} className="max-w-[12rem] truncate text-left font-medium text-slate-900 hover:text-sky-700 hover:underline cursor-pointer">{c.label}</button></td>
                  <td className="py-2.5"><Meter n={c.domains} share={pctN(c.domains, total)} onClick={() => go('audit', null, null, c.label)} label="Open these sites" /></td>
                  <td className="py-2.5 pl-3 text-right tabular-nums text-slate-700">{fmt(c.links)}</td>
                  <td className="py-2.5 pl-3 text-right tabular-nums text-slate-700">{c.avg ?? '—'}</td>
                  <td className="py-2.5 pl-3 text-right">{c.toxic ? <button type="button" onClick={() => go('audit', { band: 'toxic', category: c.label })} className={`rounded-full px-2 py-0.5 text-12 font-bold tabular-nums cursor-pointer ${PILL.toxic}`} title="Toxic sites of this category">{c.toxic}</button> : <span className="text-slate-400">0</span>}</td></tr>))}
            </tbody>
          </table>
        </Section>

        {/* ---- authority */}
        <Section title="Referring Domains by Authority Score" hint="Higher authority usually means a better link. The bars count sites, the table adds their links and how many are toxic."
          insight={rated ? `${strong} of ${rated} rated sites (${pct(strong, rated)}) have an Authority Score above 60; ${weak} (${pct(weak, rated)}) are below 41.${d.authority_unknown > 0 ? ` ${d.authority_unknown} not rated yet.` : ''}` : 'No Authority Score is known for these sites yet.'} tone={rated && weak / rated > 0.5 ? 'warn' : 'slate'}
          footer={<Link to="/backlinks/authority" className={ghost}>View full report</Link>}>
          <div className="h-40"><ResponsiveContainer width="100%" height="100%"><BarChart data={auth} margin={{ top: 14, right: 4, bottom: 0, left: -22 }}><CartesianGrid strokeDasharray="3 4" stroke="#e2e8f0" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} tickLine={false} axisLine={false} />
            <RTooltip cursor={{ fill: 'rgba(148,163,184,.12)' }} formatter={(v, n, p) => [`${v} domains · ${p.payload.links} backlinks`, 'Authority ' + p.payload.label]} separator=": " />
            <Bar dataKey="domains" radius={[6, 6, 0, 0]} maxBarSize={56} cursor="pointer" onClick={(e) => go('audit', null, null, null, e.label.replace('–', '-'))} label={{ position: 'top', fontSize: 12, fontWeight: 600, fill: '#334155' }}>{auth.map((a, i) => <Cell key={i} fill={a.color} />)}</Bar></BarChart></ResponsiveContainer></div>
          <table className="mt-3 w-full text-13.5"><thead><tr className="text-12 text-slate-500"><th className="pb-1.5 text-left font-semibold">Score</th><th className="pb-1.5 text-right font-semibold">Domains</th><th className="pb-1.5 text-right font-semibold">Backlinks</th><th className="pb-1.5 text-right font-semibold">Toxic</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{auth.map(a => (
              <tr key={a.label}><td className="py-1.5"><button type="button" onClick={() => go('audit', null, null, null, a.label)} className="inline-flex items-center gap-2 font-medium text-slate-800 hover:text-sky-700 hover:underline cursor-pointer"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: a.color }} />{a.label}</button></td>
                <td className="py-1.5 text-right tabular-nums">{a.domains ? <button type="button" onClick={() => go('audit', null, null, null, a.label)} className={link}>{a.domains}</button> : <span className="text-slate-400">0</span>} <span className="ml-1 text-12 text-slate-400">{pct(a.domains, rated)}</span></td>
                <td className="py-1.5 text-right tabular-nums text-slate-700">{fmt(a.links)}</td><td className="py-1.5 text-right tabular-nums">{a.toxic ? <span className="font-semibold text-red-600">{a.toxic}</span> : <span className="text-slate-400">0</span>}</td></tr>))}</tbody></table>
          {d.authority_unknown > 0 && <p className="mt-2 text-12 text-slate-500">{d.authority_unknown} site{d.authority_unknown === 1 ? ' has' : 's have'} no Authority Score yet.</p>}
        </Section>
      </div>

      <div className="grid items-stretch gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        {/* ---- anchor types */}
        <Section title="Backlinks by Anchor Type" hint="Money and compound anchors, when overused, are more likely to be toxic. Click a type to list its anchors."
          insight={typeTotal ? `Money and compound anchors are ${Math.round(risky * 10) / 10}% of your links. ${risky > 30 ? 'That is a lot: it can look like a link campaign.' : 'That is a natural level.'}` : null} tone={risky > 30 ? 'bad' : 'good'}
          footer={<Link to="/backlinks/anchors" className={ghost}>View full report</Link>}>
          <div className="flex h-3.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Backlinks by anchor type">{typeRows.map(r => r.n > 0 && <button key={r.key} type="button" title={`${ANCHOR_LABEL[r.key]}: ${r.n} (${r.share}%)`} onClick={() => setAnchorType(anchorType === r.key ? '' : r.key)} className="h-full cursor-pointer hover:brightness-95" style={{ width: `${r.share}%`, backgroundColor: ANCHOR_COLOR[r.key] }} />)}</div>
          <ul className="mt-4 space-y-1">
            {typeRows.map(r => (
              <li key={r.key}><button type="button" onClick={() => setAnchorType(anchorType === r.key ? '' : r.key)} aria-pressed={anchorType === r.key} className={`grid w-full grid-cols-[1fr_auto] items-center gap-3 rounded-lg px-2.5 py-2 text-left cursor-pointer hover:bg-slate-50 ${anchorType === r.key ? 'bg-sky-50 ring-1 ring-sky-200' : ''}`}>
                <span className="min-w-0"><span className="flex items-center gap-2 text-14 text-slate-900"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: ANCHOR_COLOR[r.key] }} />{ANCHOR_LABEL[r.key]}<Hint text={ANCHOR_HINT[r.key]} /></span>
                  <span className="ml-[18px] block text-12 text-slate-500">{r.distinct} different anchor{r.distinct === 1 ? '' : 's'}{r.toxic ? <> · <b className="text-red-600">{r.toxic}</b> from toxic sites</> : ''}</span></span>
                <span className="text-right tabular-nums"><b className="text-14 text-sky-600">{fmt(r.n)}</b><span className="block text-12 text-slate-500">{r.share}%</span></span></button></li>))}
          </ul>
        </Section>

        {/* ---- top anchors */}
        <Section title={`Top ${Math.min(100, d.anchors.length)} Anchors`} hint="The anchor texts our crawler has seen most. Look for signs of a past manipulated anchor campaign."
          right={<label className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={aq} onChange={e => setAq(e.target.value)} placeholder="Search anchors" aria-label="Search the anchors" className="h-8 w-44 rounded-md border border-slate-300 bg-white pl-8 pr-7 text-13 outline-none focus:border-sky-500" />{aq && <button type="button" onClick={() => setAq('')} aria-label="Clear the search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer"><X size={13} /></button>}</label>}>
          <div className="-mt-1 mb-3 flex flex-wrap gap-1.5" role="group" aria-label="Anchor type">
            {[['', 'All types', d.anchors.length], ...Object.keys(ANCHOR_LABEL).map(k => [k, ANCHOR_LABEL[k], d.anchors.filter(a => a.type === k).length])].map(([k, l, n]) => (
              <button key={k || 'all'} type="button" aria-pressed={anchorType === k} onClick={() => setAnchorType(k)} className={`rounded-full px-3 py-1 text-12.5 cursor-pointer ring-1 ring-inset ${anchorType === k ? 'bg-sky-50 font-semibold text-sky-700 ring-sky-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className="tabular-nums text-slate-400">{n}</span></button>))}
          </div>
          <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-13.5">
            <thead className="bg-slate-50 text-12 text-slate-600"><tr><SortTh k="text" sort={aSort} setSort={setASort}>Anchor text</SortTh><SortTh k="type" sort={aSort} setSort={setASort}>Type</SortTh><SortTh k="domains" sort={aSort} setSort={setASort} right>Domains</SortTh><SortTh k="links" sort={aSort} setSort={setASort} right>Backlinks</SortTh><SortTh k="toxic" sort={aSort} setSort={setASort} right tip="Links of this anchor from toxic sites">Toxic</SortTh><SortTh k="first_seen" sort={aSort} setSort={setASort}>First seen</SortTh></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {!apg.rows.length && <tr><td colSpan={6} className="py-8 text-center text-slate-500">{d.anchors.length ? 'No anchor matches.' : 'No anchors yet.'}</td></tr>}
              {apg.rows.map((a, i) => (
                <tr key={`${a.text}-${i}`} className="hover:bg-slate-50/70">
                  <td className="max-w-[240px] px-3 py-2.5"><button type="button" onClick={() => go('audit', null, a.text || '')} title={`${a.text || 'Empty anchor'}. Open its links${a.top_domain ? `. Most from ${a.top_domain}` : ''}`} className="block max-w-full truncate text-left text-slate-900 hover:text-sky-700 hover:underline cursor-pointer">{a.text || <i className="text-slate-500">Empty Anchor</i>}</button></td>
                  <td className="px-3 py-2.5"><button type="button" onClick={() => setAnchorType(a.type)} className="inline-flex items-center gap-1.5 text-12.5 text-slate-700 hover:underline cursor-pointer"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: ANCHOR_COLOR[a.type] }} />{ANCHOR_LABEL[a.type] || a.type}</button></td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{fmt(a.domains)}</td>
                  <td className="px-3 py-2.5"><Meter n={a.links} share={pctN(a.links, totalLinks)} onClick={() => go('audit', null, a.text || '')} label="Open its links" color="#38bdf8" /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{a.toxic ? <span className="font-semibold text-red-600">{a.toxic}</span> : <span className="text-slate-400">0</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{day(a.first_seen)}</td></tr>))}
            </tbody></table></div>
          <Pager p={apg} label="anchors" sizes={[8, 15, 30]} />
        </Section>
      </div>

      {/* ---- target pages */}
      <Section title={`Top ${Math.min(100, d.target_pages.length)} Target Pages`} hint="The pages of your site that receive the most links."
        insight={topPage ? `${homeShare}% of your links point to ${topPage.url.replace(/^https?:\/\/[^/]+/, '') || 'the home page'} (${topPage.domains} site${topPage.domains === 1 ? '' : 's'}). ${errPages.length ? `${errPages.length} target page${errPages.length === 1 ? '' : 's'} return an error: links to them are wasted.` : 'Every target page loads.'}` : null} tone={errPages.length ? 'bad' : 'slate'}
        right={<label className="inline-flex items-center gap-2 text-13.5 text-slate-700 cursor-pointer"><input type="checkbox" checked={onlyErr} onChange={e => setOnlyErr(e.target.checked)} className="h-4 w-4 cursor-pointer rounded border-slate-300" />Target URLs with error ({errPages.length})</label>}
        footer={<button type="button" onClick={() => go('pages')} className={ghost}>View full report</button>}>
        <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-13.5">
          <thead className="bg-slate-50 text-12 text-slate-600"><tr><SortTh k="url" sort={pSort} setSort={setPSort}>Target URL</SortTh><SortTh k="domains" sort={pSort} setSort={setPSort} right>Domains</SortTh><SortTh k="links" sort={pSort} setSort={setPSort} right>Backlinks</SortTh><SortTh k="follow" sort={pSort} setSort={setPSort} right tip="Share of the links that are follow links">Follow</SortTh><SortTh k="toxic" sort={pSort} setSort={setPSort} right tip="Links from toxic sites">Toxic</SortTh><SortTh k="first" sort={pSort} setSort={setPSort}>First link</SortTh></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!ppg.rows.length && <tr><td colSpan={6} className="py-8 text-center text-slate-500">{onlyErr ? 'No page has a target error.' : 'No backlinks yet.'}</td></tr>}
            {ppg.rows.map(p => {
              const host = (p.url.match(/^https?:\/\/[^/]+/) || [''])[0]; const path = p.url.slice(host.length) || '/';
              return (
                <tr key={p.url} className={`hover:bg-slate-50/70 ${p.broken ? 'bg-orange-50/40' : ''}`}>
                  <td className="max-w-[360px] px-3 py-2.5"><span className="flex items-center gap-2.5"><span className={`shrink-0 rounded-full px-2 py-0.5 text-11.5 font-semibold ${p.broken ? 'bg-orange-100 text-red-700' : 'bg-emerald-50 text-emerald-700'}`}>{p.broken ? 'Error' : 'OK'}</span>
                    <button type="button" onClick={() => go('audit', null, p.url)} title={`${p.url}. Open the links to this page`} className="min-w-0 truncate text-left hover:underline cursor-pointer"><span className="text-slate-400">{host.replace(/^https?:\/\//, '')}</span><b className="font-semibold text-slate-900">{path}</b></button>
                    <a href={p.url} target="_blank" rel="noreferrer" aria-label={`Open ${p.url}`} className="shrink-0 text-slate-400 hover:text-sky-600"><ExternalLink size={12} /></a>{p.is_new && <span className="shrink-0 rounded bg-emerald-100 px-1.5 text-11 font-semibold text-emerald-700">New</span>}</span></td>
                  <td className="px-3 py-2.5"><Meter n={p.domains} share={pctN(p.domains, total)} onClick={() => go('audit', null, p.url)} label="Open the links" color="#a78bfa" /></td>
                  <td className="px-3 py-2.5"><Meter n={p.links} share={pctN(p.links, totalLinks)} onClick={() => go('audit', null, p.url)} label="Open the links" /></td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{p.links ? pct(p.follow, p.links) : '—'}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{p.toxic ? <span className="font-semibold text-red-600">{p.toxic}</span> : <span className="text-slate-400">0</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">{day(p.first)}</td></tr>);
            })}
          </tbody></table></div>
        <Pager p={ppg} label="pages" sizes={[5, 10, 25]} />
      </Section>

      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        {/* ---- attributes */}
        <Section title="Backlinks by Link Attributes" hint="Follow links pass SEO value. A natural profile also has some nofollow links."
          insight={attrTotal ? `${pct(at.follow, attrTotal)} of your links are follow and ${pct(at.nofollow, attrTotal)} nofollow. ${at.follow / attrTotal > 0.95 ? 'Almost no nofollow links: a natural profile usually has more.' : 'A healthy mix.'}` : null} tone={attrTotal && at.follow / attrTotal > 0.95 ? 'warn' : 'good'}
          footer={<Link to="/backlinks/attributes" className={ghost}>View full report</Link>}>
          <div className="flex h-3.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Backlinks by link attribute">{attrRows.map(([l, n, c]) => n > 0 && <div key={l} title={`${l}: ${n}`} style={{ width: `${pctN(n, attrTotal)}%`, backgroundColor: c }} />)}</div>
          <ul className="mt-4 divide-y divide-slate-100">
            {attrRows.map(([l, n, c, h]) => (
              <li key={l} className="flex items-center gap-3 py-2.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c }} /><span className="min-w-0 flex-1"><span className="text-14 text-slate-900">{l}</span><span className="block text-12 text-slate-500">{h}</span></span>
                <span className="text-right tabular-nums"><b className="text-14 text-sky-600">{fmt(n)}</b><span className="block text-12 text-slate-500">{pct(n, attrTotal)}</span></span></li>))}
          </ul>
        </Section>

        {/* ---- link types */}
        <Section title="Backlinks by Link Type" hint="What the link is made of: text, or an image that carries a link."
          insight={ltTotal ? `${pct(lt.Text || 0, ltTotal)} of your links are text links and ${pct(lt.Image || 0, ltTotal)} are image links.` : null}
          footer={<Link to="/backlinks/types" className={ghost}>View full report</Link>}>
          <div className="flex flex-wrap items-center gap-6">
            <div className="relative h-40 w-40 shrink-0"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={[{ n: lt.Text || 0, c: '#38bdf8' }, { n: lt.Image || 0, c: '#10b981' }].filter(x => x.n)} dataKey="n" innerRadius={50} outerRadius={72} paddingAngle={2} stroke="none" isAnimationActive={false}>{[{ c: '#38bdf8', n: lt.Text }, { c: '#10b981', n: lt.Image }].filter(x => x.n).map((e, i) => <Cell key={i} fill={e.c} />)}</Pie></PieChart></ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="text-22 font-bold leading-none text-slate-900">{fmt(ltTotal)}</div><div className="text-11 text-slate-500">links</div></div></div></div>
            <ul className="min-w-[220px] flex-1 divide-y divide-slate-100">
              {ltRows.map(([l, c, h, n]) => (
                <li key={l} className="flex items-center gap-3 py-2"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: c }} /><span className="min-w-0 flex-1 text-14 text-slate-900">{l}<Hint text={h} /></span>
                  {n != null ? <span className="text-right tabular-nums"><b className="text-14 text-sky-600">{fmt(n)}</b><span className="ml-2 text-12 text-slate-500">{pct(n, ltTotal)}</span></span> : <span className="text-12 text-slate-400" title="Our crawler cannot tell these apart">not detected</span>}</li>))}
            </ul>
          </div>
        </Section>
      </div>
      {toxicTotal === 0 && null}
    </div>
  );
}
