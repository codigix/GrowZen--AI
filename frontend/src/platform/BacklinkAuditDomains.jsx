import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Ban, Download, ExternalLink, Search, Send, ShieldCheck, Undo2, X } from 'lucide-react';
import Select from './../components/Select';
import Tip from './Tip';
import { api } from './seoApi';
import { useToast } from './SeoUi';
import { usePager, Pager, downloadCsv } from './DataTable';

const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
const PILL = { toxic: 'bg-red-100 text-red-700 ring-red-200', potential: 'bg-orange-100 text-orange-700 ring-orange-200', clean: 'bg-emerald-50 text-emerald-700 ring-emerald-200', unknown: 'bg-slate-100 text-slate-500 ring-slate-200' };
const BAND_NAME = { toxic: 'Toxic', potential: 'Potentially toxic', clean: 'Non-toxic', unknown: 'Not judged' };
const STRIPE = { toxic: 'shadow-[inset_3px_0_0_#dc2626]', potential: 'shadow-[inset_3px_0_0_#f97316]', clean: '', unknown: '' };
const GROUPS = { review: ['To review', 'bg-slate-100 text-slate-600'], whitelist: ['Whitelisted', 'bg-emerald-50 text-emerald-700'], remove: ['In Remove', 'bg-sky-50 text-sky-700'], disavow: ['To disavow', 'bg-violet-50 text-violet-700'] };
const sel = 'h-8 text-13 min-w-[130px]';

const followShare = (x) => (x.follow + x.nofollow ? Math.round((100 * x.follow) / (x.follow + x.nofollow)) : 0);
const VALUE = {
  domain: (x) => x.domain, category: (x) => x.category || '', links: (x) => x.links, follow: followShare, authority: (x) => x.authority ?? -1, toxicity: (x) => x.toxicity ?? -1,
  first_seen: (x) => Date.parse(x.first_seen || '') || 0, last_seen: (x) => Date.parse(x.last_seen || '') || 0,
};

/** Every linking site of the report in one table: search, filters, sorting, paging, the decision and the three actions. */
export default function AuditDomains({ b, rep, go, title = 'Referring Domains' }) {
  const d = rep.data;
  const [toast, toastNode] = useToast();
  const [q, setQ] = useState('');
  const [band, setBand] = useState('');
  const [decision, setDecision] = useState('');
  const [cat, setCat] = useState('');
  const [sort, setSort] = useState({ key: 'first_seen', dir: 'desc' });
  const [busy, setBusy] = useState('');
  const cats = useMemo(() => [...new Set(d.domains.map(x => x.category).filter(Boolean))].sort(), [d.domains]);
  const kept = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const get = VALUE[sort.key];
    return d.domains.filter(x => (!needle || x.domain.toLowerCase().includes(needle) || (x.anchor || '').toLowerCase().includes(needle) || (x.title || '').toLowerCase().includes(needle))
      && (!band || (x.band || 'unknown') === band) && (!decision || x.group === decision) && (!cat || x.category === cat))
      .sort((a, c) => { const va = get(a), vc = get(c); const r = typeof va === 'string' ? va.localeCompare(vc) : va - vc; return (sort.dir === 'asc' ? r : -r) || c.links - a.links; });
  }, [d.domains, q, band, decision, cat, sort]);
  const pg = usePager(kept, { size: 10, resetKey: `${q}|${band}|${decision}|${cat}|${sort.key}|${sort.dir}` });
  const active = [q, band, decision, cat].filter(Boolean).length;
  const clear = () => { setQ(''); setBand(''); setDecision(''); setCat(''); };
  const sortBy = (key) => setSort(p => (p.key === key ? { key, dir: p.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'domain' || key === 'category' ? 'asc' : 'desc' }));
  const count = (f) => d.domains.filter(f).length;

  const decide = async (domain, status, say) => {
    setBusy(domain);
    try { await api(`/businesses/${b.id}/backlink-intel/reviews`, { method: 'PUT', body: { domain: d.domain, source_domains: [domain], status } }); toast(say); rep.reload(true); } catch (e) { toast(e.message || 'Could not save the decision.'); } finally { setBusy(''); }
  };
  const csv = () => downloadCsv(`referring-domains-${d.domain}`, ['Domain', 'Category', 'Backlinks', 'Follow %', 'Authority Score', 'Toxicity Score', 'Toxicity', 'Status', 'First seen', 'Last seen', 'Top anchor'],
    kept.map(x => [x.domain, x.category, x.links, followShare(x), x.authority ?? '', x.toxicity ?? '', BAND_NAME[x.band || 'unknown'], (GROUPS[x.group] || GROUPS.review)[0], day(x.first_seen), day(x.last_seen), x.anchor || '']));

  const Th = ({ k, children, right, tip }) => (
    <th aria-sort={sort.key === k ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`px-3 py-2.5 font-semibold ${right ? 'text-right' : 'text-left'}`}>
      <button type="button" onClick={() => sortBy(k)} title={tip || `Sort by ${String(children).toLowerCase()}`} className={`inline-flex items-center gap-1 cursor-pointer hover:text-slate-900 ${sort.key === k ? 'text-slate-900' : ''}`}>{children}
        {sort.key === k ? (sort.dir === 'asc' ? <ArrowUp size={13} /> : <ArrowDown size={13} />) : <ArrowUpDown size={12} className="text-slate-300" />}</button></th>);

  return (
    <div className="rounded-xl bg-white ring-1 ring-slate-200 shadow-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-5 py-3">
        <span className="text-16 font-semibold text-slate-900">{title} <span className="font-normal text-slate-500">({fmt(kept.length)}{active ? ` of ${fmt(d.domains.length)}` : ''})</span></span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search domain, title or anchor" aria-label="Search the referring domains" className="h-8 w-56 rounded-md border border-slate-300 bg-white pl-8 pr-7 text-13 outline-none focus:border-sky-500" />
            {q && <button type="button" onClick={() => setQ('')} aria-label="Clear the search" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"><X size={13} /></button>}</label>
          <Select value={band} onChange={e => setBand(e.target.value)} className={sel} aria-label="Toxicity">
            <option value="">All toxicity</option><option value="toxic">Toxic ({count(x => x.band === 'toxic')})</option><option value="potential">Potentially toxic ({count(x => x.band === 'potential')})</option><option value="clean">Non-toxic ({count(x => x.band === 'clean')})</option><option value="unknown">Not judged ({count(x => !x.band || x.band === 'unknown')})</option></Select>
          <Select value={decision} onChange={e => setDecision(e.target.value)} className={sel} aria-label="Status">
            <option value="">All statuses</option>{Object.entries(GROUPS).map(([k, [l]]) => <option key={k} value={k}>{l} ({count(x => x.group === k)})</option>)}</Select>
          <Select value={cat} onChange={e => setCat(e.target.value)} className={sel} aria-label="Category"><option value="">All categories</option>{cats.map(c => <option key={c} value={c}>{c}</option>)}</Select>
          {active > 0 && <button type="button" onClick={clear} className="text-13 font-semibold text-sky-600 hover:underline cursor-pointer">Clear filters</button>}
          <button type="button" onClick={csv} disabled={!kept.length} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-13 text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Download size={14} />Export to CSV</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-13.5">
          <thead className="bg-slate-50 text-12.5 text-slate-600">
            <tr className="border-b border-slate-200">
              <Th k="domain">Domain</Th><Th k="category">Category</Th><Th k="links" right>Backlinks</Th>
              <Th k="follow" right tip="Share of the backlinks from this site that are follow links">Follow</Th>
              <Th k="authority" right tip="Authority Score of the linking site, 0 to 100 (ours)">AS</Th>
              <Th k="toxicity" right tip="Toxicity Score, 0 to 100: higher is more harmful">TS</Th>
              <Th k="first_seen">First seen</Th><Th k="last_seen">Last seen</Th>
              <th className="px-3 py-2.5 text-left font-semibold">Status</th><th className="px-3 py-2.5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!pg.rows.length && <tr><td colSpan={10} className="px-5 py-10 text-center text-slate-500">{d.domains.length ? 'No referring domain matches these filters.' : 'No referring domains yet.'}{active > 0 && <> <button type="button" onClick={clear} className="font-semibold text-sky-600 hover:underline cursor-pointer">Clear filters</button></>}</td></tr>}
            {pg.rows.map(x => {
              const [glabel, gtone] = GROUPS[x.group] || GROUPS.review;
              const label = x.group === 'disavow' && x.review === 'disavowed' ? 'Disavowed' : glabel;
              const dim = busy === x.domain;
              return (
                <tr key={x.domain} data-row={x.domain} className={`align-middle hover:bg-slate-50/70 ${STRIPE[x.band || 'unknown']} ${x.band === 'toxic' ? 'bg-red-50/30' : ''} ${dim ? 'opacity-60' : ''}`}>
                  <td className="px-3 py-2.5"><div className="flex items-center gap-1.5"><button type="button" onClick={() => go('audit', { q: x.domain })} title="Open this site's links in the Audit tab" className="max-w-[16rem] truncate font-medium text-sky-700 hover:underline cursor-pointer">{x.domain}</button>
                    <a href={`https://${x.domain}`} target="_blank" rel="noreferrer" aria-label={`Open ${x.domain}`} className="shrink-0 text-slate-400 hover:text-sky-600"><ExternalLink size={12} /></a>
                    {x.is_new && <span className="rounded bg-emerald-100 px-1.5 text-11 font-semibold text-emerald-700">New</span>}{x.target_error && <span className="rounded bg-orange-100 px-1.5 text-11 font-semibold text-red-700" title="A link points to a page that does not load">Broken</span>}</div>
                    {x.anchor && <div className="mt-0.5 max-w-[20rem] truncate text-12 text-slate-500" title={x.anchors?.join(' · ')}>“{x.anchor}”</div>}</td>
                  <td className="px-3 py-2.5 text-slate-700"><button type="button" onClick={() => setCat(x.category)} title={`Show only ${x.category}`} className="hover:underline cursor-pointer text-left">{x.category}</button></td>
                  <td className="px-3 py-2.5 text-right tabular-nums"><button type="button" onClick={() => go('audit', { q: x.domain })} className="font-semibold text-sky-600 hover:underline cursor-pointer">{fmt(x.links)}</button>{x.pages > 1 && <div className="text-11.5 text-slate-400">{x.pages} pages</div>}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{followShare(x)}%</td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-slate-800">{x.authority ?? '—'}</td>
                  <td className="px-3 py-2.5 text-right">{x.toxicity == null ? <span className="text-slate-400" title="Not judged yet">n/a</span> : <button type="button" onClick={() => go('audit', { band: x.band, q: x.domain })} title={`${BAND_NAME[x.band]}. ${x.reason || ''}`} className={`inline-flex rounded-full px-2 py-0.5 text-12 font-bold tabular-nums ring-1 ring-inset cursor-pointer ${PILL[x.band || 'unknown']}`}>{x.toxicity}</button>}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{day(x.first_seen)}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{day(x.last_seen)}</td>
                  <td className="px-3 py-2.5"><button type="button" onClick={() => setDecision(x.group)} title={`Show only: ${label}`} className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-12 font-semibold cursor-pointer ${gtone}`}>{label}</button></td>
                  <td className="px-3 py-2.5">
                    <div className="flex justify-end gap-1.5">
                      {x.group === 'review' ? (<>
                        <button type="button" disabled={dim} title="Whitelist: keep this site" aria-label={`Whitelist ${x.domain}`} onClick={() => decide(x.domain, 'whitelisted', `${x.domain} whitelisted.`)} className="grid h-7 w-7 place-items-center rounded-md bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer"><ShieldCheck size={14} /></button>
                        <button type="button" disabled={dim} title="Remove: ask the site to take the link down" aria-label={`Add ${x.domain} to Remove`} onClick={() => decide(x.domain, 'to_contact', `${x.domain} added to Remove.`)} className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-white hover:bg-slate-700 cursor-pointer"><Send size={14} /></button>
                        <button type="button" disabled={dim} title="Disavow: ask Google to ignore this site" aria-label={`Disavow ${x.domain}`} onClick={() => decide(x.domain, 'disavow', `${x.domain} added to the disavow list.`)} className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-white hover:bg-slate-700 cursor-pointer"><Ban size={14} /></button></>)
                        : <button type="button" disabled={dim} title="Back to review" aria-label={`Move ${x.domain} back to review`} onClick={() => decide(x.domain, null, 'Moved back to review.')} className="grid h-7 w-7 place-items-center rounded-md text-slate-500 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer"><Undo2 size={14} /></button>}
                    </div></td>
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="domains" sizes={[10, 25, 50, 100]} />
      {toastNode}
    </div>
  );
}
