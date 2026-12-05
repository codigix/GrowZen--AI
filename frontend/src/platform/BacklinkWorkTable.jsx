import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, ChevronDown, ChevronRight, ChevronUp, Copy, Download, ExternalLink, MessageSquare, Search, Send, ShieldCheck, SlidersHorizontal, Undo2, X } from 'lucide-react';
import { Card, useAction } from './SeoUi';
import Select from '../components/Select';
import Tip from './Tip';
import { usePager, Pager, downloadCsv } from './DataTable';
import { api } from './seoApi';

// The advanced filter row (toxic markers, attribute, score, anchors, category, authority, link type) is switched off; set to true to bring it back.
const SHOW_ADVANCED_FILTERS = false;
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const date = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const NEW_DAYS = 30;
const isNewLink = (l) => l.live && l.first_seen && Date.now() - Date.parse(l.first_seen) < NEW_DAYS * 86400000;
const BAND_TEXT = { toxic: 'text-red-600', potential: 'text-orange-500', clean: 'text-emerald-600', unknown: 'text-slate-400' };
const BAND_PILL = { toxic: 'bg-red-100 text-red-700 ring-red-200', potential: 'bg-orange-100 text-orange-700 ring-orange-200', clean: 'bg-emerald-50 text-emerald-700 ring-emerald-200', unknown: 'bg-slate-100 text-slate-500 ring-slate-200' };
const BAND_NAME = { toxic: 'Toxic', potential: 'Potentially toxic', clean: 'Non-toxic', unknown: 'Not judged' };
const ANCHOR_TYPES = { money: 'Money', compound: 'Compound', branded: 'Branded', organic: 'Organic', other: 'Other', naked: 'Naked', empty: 'Empty' };
const AUTH = [['', 'All'], ['81-100', '81 to 100'], ['61-80', '61 to 80'], ['41-60', '41 to 60'], ['21-40', '21 to 40'], ['0-20', '0 to 20']];
const SCOPES = [['all', 'Everywhere'], ['url', 'URL'], ['target', 'Target URL'], ['title', 'Page Title'], ['anchor', 'Anchor Text'], ['note', 'Comment']];
const RANGES = [['30', 'Last 30 days'], ['60', 'Last 60 days'], ['90', 'Last 90 days'], ['0', 'All time']];
const sel = 'h-8 text-13 min-w-[110px]';
const box = 'h-4 w-4 rounded border-slate-300 cursor-pointer';
const host = (u) => { try { return new URL(u).host; } catch (e) { return ''; } };
const trimUrl = (u) => String(u || '').replace(/^(https?:\/\/)/, '$1');

/** A URL written like Semrush does it: the site in bold, the rest plain, with an open and a copy icon. */
function UrlLine({ label, url, onCopied }) {
  if (!url) return null;
  const h = host(url);
  const rest = url.slice(url.indexOf(h) + h.length);
  const start = url.slice(0, url.indexOf(h));
  return (
    <div className="flex items-center gap-1.5 text-12.5 text-slate-600 min-w-0">
      <span className="shrink-0">{label}:</span>
      <span className="truncate" title={url}>{start}<b className="font-semibold text-slate-900">{h}</b>{rest}</span>
      <a href={url} target="_blank" rel="noreferrer" aria-label={`Open ${url}`} className="shrink-0 text-slate-400 hover:text-sky-600"><ExternalLink size={12} /></a>
      <button type="button" aria-label={`Copy ${url}`} title="Copy" onClick={() => { navigator.clipboard?.writeText(url); onCopied?.(); }} className="shrink-0 text-slate-400 hover:text-sky-600 cursor-pointer"><Copy size={12} /></button>
    </div>
  );
}

/** The Toxicity Score with its arrow: opens the toxic markers behind it. */
function ScoreCell({ info, markers }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', off);
    return () => document.removeEventListener('mousedown', off);
  }, [open]);
  if (info.toxicity == null) return <span className="text-slate-400" title="Not judged yet">n/a</span>;
  return (
    <span ref={ref} className="relative inline-flex flex-col items-center">
      <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-label={`Toxicity Score ${info.toxicity}: show why`} title={BAND_NAME[info.band]} className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-12 font-bold tabular-nums ring-1 ring-inset cursor-pointer ${BAND_PILL[info.band]}`}>{info.toxicity}{open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}</button>
      {open && (
        <div role="dialog" className="absolute right-0 top-6 z-30 w-72 rounded-lg bg-white p-3 text-left shadow-lg ring-1 ring-slate-200">
          <div className="text-13 font-semibold text-slate-900">Toxicity Score <span className={BAND_TEXT[info.band]}>{info.toxicity} · {BAND_NAME[info.band]}</span></div>
          {info.reason && <p className="mt-1 text-12 text-slate-600">{info.reason}</p>}
          <div className="mt-2 text-12 font-semibold text-slate-700">Toxic markers</div>
          {info.markers.length ? <ul className="mt-1 space-y-1">{info.markers.map(k => <li key={k} className="text-12 text-slate-600"><b className={markers[k]?.kind === 'serious' ? 'text-red-600' : 'text-slate-700'}>{markers[k]?.label || k}</b>: {markers[k]?.why}</li>)}</ul> : <p className="mt-1 text-12 text-slate-500">None of the markers we can check was triggered.</p>}
        </div>)}
    </span>
  );
}

/**
 * The working table of the audit: the Audit tab and the Lost & Found tab both use it.
 * `links` are the rows to work on, `info` holds what we know of each linking domain.
 */
export default function BacklinkWorkTable({ b, rep, markers, toast, links, infoOf, header, defaultGroup = 'domain', preset, extraFilters, defaultSortKey = 'ts', dateField = 'first_seen' }) {
  const [group, setGroup] = useState(defaultGroup);
  const [q, setQ] = useState(preset?.q || '');
  const [scope, setScope] = useState(preset?.scope || 'all');
  const [onlyNew, setOnlyNew] = useState(preset?.band === 'new');
  const [onlyErr, setOnlyErr] = useState(false);
  const [adv, setAdv] = useState(() => ['toxic', 'potential', 'clean'].includes(preset?.band) || !!(preset?.marker || preset?.category || preset?.auth));
  const [f, setF] = useState({ marker: preset?.marker || '', follow: '', band: ['toxic', 'potential', 'clean'].includes(preset?.band) ? preset.band : '', anchorType: '', category: preset?.category || '', auth: preset?.auth || '', kind: '' });
  const [sort, setSort] = useState({ key: ['toxic', 'potential'].includes(preset?.band) ? 'ts' : defaultSortKey, dir: 'desc' });
  const timeOf = (l) => Date.parse(l[dateField] || '') || 0; // the date a row is ordered by: when it was found, or when it was last seen (lost links)
  const [picked, setPicked] = useState(() => new Set());
  const [open, setOpen] = useState(() => new Set());
  const [noteFor, setNoteFor] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [busy, , run] = useAction();
  const set = (k) => (e) => setF(p => ({ ...p, [k]: e.target.value }));

  const cats = useMemo(() => [...new Set(links.map(l => infoOf(l.source_domain)?.category).filter(Boolean))].sort(), [links, infoOf]);
  const advCount = Object.values(f).filter(Boolean).length;

  // ---- the rows that pass every filter
  const kept = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const [lo, hi] = f.auth ? f.auth.split('-').map(Number) : [null, null];
    return links.filter(l => {
      const i = infoOf(l.source_domain) || {};
      if (needle) {
        const hay = scope === 'url' ? l.source_url : scope === 'target' ? l.target_url : scope === 'title' ? l.source_title : scope === 'anchor' ? l.anchor : scope === 'note' ? i.note
          : [l.source_url, l.target_url, l.source_title, l.anchor, l.source_domain, i.note].join(' ');
        if (!String(hay || '').toLowerCase().includes(needle)) return false;
      }
      if (onlyNew && !isNewLink(l)) return false;
      if (onlyErr && l.state !== 'BROKEN_TARGET') return false;
      if (f.marker && !(i.markers || []).includes(f.marker)) return false;
      if (f.follow && (f.follow === 'follow') !== (l.follow === 'dofollow')) return false;
      if (f.band && (i.band || 'unknown') !== f.band) return false;
      if (f.anchorType && l.anchor_type !== f.anchorType) return false;
      if (f.category && i.category !== f.category) return false;
      if (f.auth && (i.authority == null || i.authority < lo || i.authority > hi)) return false;
      if (f.kind && l.link_type !== f.kind) return false;
      return true;
    });
  }, [links, infoOf, q, scope, onlyNew, onlyErr, f]);

  const sortVal = (i, l) => (sort.key === 'date' ? (l ? timeOf(l) : 0) : sort.key === 'as' ? (i.authority ?? -1) : sort.key === 'domain' ? 0 : (i.toxicity ?? -1) * 1000 + (l ? (Date.parse(l.first_seen || 0) || 0) / 1e13 : 0));
  const groups = useMemo(() => {
    const m = new Map();
    kept.forEach(l => { if (!m.has(l.source_domain)) m.set(l.source_domain, []); m.get(l.source_domain).push(l); });
    const arr = [...m.entries()].map(([domain, ls]) => ({ domain, links: ls, info: infoOf(domain) || {}, newest: Math.max(...ls.map(timeOf)) }));
    arr.sort((x, y) => (sort.key === 'domain' ? x.domain.localeCompare(y.domain) : sort.key === 'date' ? x.newest - y.newest : sortVal(x.info) - sortVal(y.info)) * (sort.dir === 'asc' ? 1 : -1));
    return arr;
  }, [kept, infoOf, sort]);
  const urlRows = useMemo(() => kept.slice().sort((x, y) => (sort.key === 'domain' ? x.source_domain.localeCompare(y.source_domain) : sortVal(infoOf(x.source_domain) || {}, x) - sortVal(infoOf(y.source_domain) || {}, y)) * (sort.dir === 'asc' ? 1 : -1)), [kept, infoOf, sort]);
  const list = group === 'domain' ? groups : urlRows;
  const pg = usePager(list, { size: 50, resetKey: `${group}|${q}|${scope}|${onlyNew}|${onlyErr}|${JSON.stringify(f)}|${links.length}` });
  useEffect(() => { setPicked(new Set()); }, [group, q, scope, onlyNew, onlyErr, f]);

  const keyOf = (row) => (group === 'domain' ? row.domain : row.id);
  const domainOf = (row) => (group === 'domain' ? row.domain : row.source_domain);
  const pageKeys = pg.rows.map(keyOf);
  const allOn = pageKeys.length > 0 && pageKeys.every(k => picked.has(k));
  const toggle = (setter, k) => setter(prev => { const n = new Set(prev); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const pickedDomains = useMemo(() => {
    const s = new Set();
    list.forEach(row => { if (picked.has(keyOf(row))) s.add(domainOf(row)); });
    return [...s];
  }, [picked, list, group]);

  const decide = (domains, status, say) => run('decide', async () => {
    await api(`/businesses/${b.id}/backlink-intel/reviews`, { method: 'PUT', body: { domain: rep.data.domain, source_domains: domains, status } });
    toast(say);
    setPicked(new Set());
    rep.reload(true);
  });
  const saveNote = (domain) => run('note', async () => {
    await api(`/businesses/${b.id}/backlink-hub/audit/note`, { method: 'PUT', body: { domain, note: noteText } });
    toast(noteText.trim() ? 'Comment saved.' : 'Comment removed.');
    setNoteFor(null);
    rep.reload(true);
  });
  const bulk = (status, say) => decide(pickedDomains, status, say);

  const sortBy = (key) => setSort(p => (p.key === key ? { key, dir: p.dir === 'desc' ? 'asc' : 'desc' } : { key, dir: key === 'domain' ? 'asc' : 'desc' }));
  const arrow = (key) => (sort.key === key ? (sort.dir === 'desc' ? <ChevronDown size={13} /> : <ChevronUp size={13} />) : <ChevronDown size={13} className="text-slate-300" />);
  const csv = () => downloadCsv(`backlink-audit-${rep.data.domain}`, ['Source URL', 'Page title', 'Target URL', 'Anchor text', 'Link type', 'Anchor type', 'Attribute', 'Authority Score', 'Toxicity Score', 'Toxic markers', 'Status', 'First seen', 'Last seen', 'Comment'],
    kept.map(l => { const i = infoOf(l.source_domain) || {}; return [l.source_url, l.source_title || '', l.target_url, l.anchor || '', l.link_type, ANCHOR_TYPES[l.anchor_type] || l.anchor_type, l.follow === 'dofollow' ? 'Follow' : 'Nofollow', i.authority ?? '', i.toxicity ?? '', (i.markers || []).map(k => markers[k]?.label).join('; '), l.live ? (l.state === 'BROKEN_TARGET' ? 'Broken' : 'Active') : 'Lost', date(l.first_seen), date(l.last_seen), i.note || '']; }));
  const totalLinks = kept.length;
  const decisionLabel = (i) => (i.group === 'whitelist' ? 'Whitelisted' : i.group === 'disavow' ? (i.review === 'disavowed' ? 'Disavowed' : 'To disavow') : i.group === 'remove' ? 'In Remove' : null);

  const rowActions = (domain, i) => {
    const label = decisionLabel(i);
    return (
      <div className="flex flex-col items-end gap-1.5">
        {label ? (
          <span className="inline-flex items-center gap-2"><span className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-12 font-semibold text-slate-600">{label}</span>
            <button type="button" title="Back to review" aria-label={`Move ${domain} back to review`} disabled={busy === 'decide'} onClick={() => decide([domain], null, 'Moved back to review.')} className="text-slate-500 hover:text-slate-900 cursor-pointer"><Undo2 size={15} /></button></span>
        ) : (
          <span className="inline-flex gap-1.5">
            <button type="button" title="Whitelist: keep this site" aria-label={`Whitelist ${domain}`} disabled={busy === 'decide'} onClick={() => decide([domain], 'whitelisted', `${domain} whitelisted.`)} className="grid h-7 w-7 place-items-center rounded-md bg-white text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer"><ShieldCheck size={14} /></button>
            <button type="button" title="Remove: ask the site to take the link down" aria-label={`Add ${domain} to Remove`} disabled={busy === 'decide'} onClick={() => decide([domain], 'to_contact', `${domain} added to Remove.`)} className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-white hover:bg-slate-700 cursor-pointer"><Send size={14} /></button>
            <button type="button" title="Disavow: ask Google to ignore this site" aria-label={`Disavow ${domain}`} disabled={busy === 'decide'} onClick={() => decide([domain], 'disavow', `${domain} added to the disavow list.`)} className="grid h-7 w-7 place-items-center rounded-md bg-slate-900 text-white hover:bg-slate-700 cursor-pointer"><Ban size={14} /></button>
          </span>)}
        <button type="button" onClick={() => { setNoteFor(noteFor === domain ? null : domain); setNoteText(i.note || ''); }} className="inline-flex items-center gap-1 text-12 text-slate-600 underline decoration-dotted underline-offset-2 hover:text-slate-900 cursor-pointer"><MessageSquare size={12} />{i.note ? 'Edit comment' : 'Comment'}</button>
      </div>
    );
  };
  const noteRow = (domain, cols) => noteFor === domain && (
    <tr key={`n-${domain}`}><td colSpan={cols} className="bg-slate-50 px-5 py-3">
      <label className="block text-12 font-semibold text-slate-700" htmlFor={`note-${domain}`}>Comment on {domain}</label>
      <textarea id={`note-${domain}`} value={noteText} onChange={e => setNoteText(e.target.value)} maxLength={500} rows={2} className="mt-1 w-full max-w-xl rounded-lg border border-slate-300 bg-white p-2 text-13 outline-none focus:border-sky-500" placeholder="For example: checked, a real article, keep it." />
      <div className="mt-2 flex gap-2"><button type="button" disabled={busy === 'note'} onClick={() => saveNote(domain)} className="rounded-md bg-sky-500 px-3 py-1.5 text-13 font-semibold text-white hover:bg-sky-600 cursor-pointer">Save</button><button type="button" onClick={() => setNoteFor(null)} className="rounded-md px-3 py-1.5 text-13 font-semibold text-slate-600 ring-1 ring-slate-300 hover:bg-white cursor-pointer">Cancel</button></div>
    </td></tr>);

  const markerChips = (i, domain) => {
    const out = [];
    if (i.same_site_pages > 0) out.push(<button key="pages" type="button" onClick={() => toggle(setOpen, domain)} className="underline decoration-dotted underline-offset-2 hover:text-slate-900 cursor-pointer" title="Other pages of this site that link to you">Same site: +{i.same_site_pages}</button>);
    if (i.network_sites > 0) out.push(<button key="net" type="button" onClick={() => setF(p => ({ ...p, marker: 'network_ip' }))} className="underline decoration-dotted underline-offset-2 hover:text-slate-900 cursor-pointer" title="Other linking sites in the same address range">Same IP range: +{i.network_sites}</button>);
    const shown = (i.markers || []).filter(k => k !== 'network_ip').slice(0, 1);
    shown.forEach(k => out.push(<button key={k} type="button" onClick={() => setF(p => ({ ...p, marker: k }))} title={markers[k]?.why} className="underline decoration-dotted underline-offset-2 hover:text-slate-900 cursor-pointer">{markers[k]?.label}</button>));
    const more = (i.markers || []).filter(k => k !== 'network_ip').length - shown.length;
    if (more > 0) out.push(<Tip key="more" text={(i.markers || []).filter(k => k !== 'network_ip').slice(1).map(k => markers[k]?.label).join(', ')}><span className="text-sky-600">+{more} more</span></Tip>);
    return out.length ? <div className="mt-1 flex flex-wrap gap-x-3 text-12 text-slate-500">{out}</div> : null;
  };

  const anchorCell = (l, i) => (
    <div className="min-w-0">
      <div className="truncate text-13 text-slate-900" title={l.anchor || ''}>{l.anchor || <span className="italic text-slate-500">Empty Anchor</span>}</div>
      <div className="mt-1 flex flex-wrap gap-1.5"><span className="rounded border border-slate-300 px-1.5 text-11.5 text-slate-600">{l.link_type}</span><span className="rounded border border-slate-300 px-1.5 text-11.5 text-slate-600">{ANCHOR_TYPES[l.anchor_type] || l.anchor_type}</span><span className="rounded border border-slate-300 px-1.5 text-11.5 text-slate-600">{l.follow === 'dofollow' ? 'Follow' : 'Nofollow'}</span></div>
    </div>);
  const stateBadge = (l) => (l.live ? (l.state === 'BROKEN_TARGET' ? <span className="rounded bg-orange-100 px-1.5 text-11.5 font-semibold text-red-700">Broken page</span> : isNewLink(l) ? <span className="rounded bg-emerald-100 px-1.5 text-11.5 font-semibold text-emerald-700">New</span> : null) : <span className="rounded bg-rose-100 px-1.5 text-11.5 font-semibold text-rose-700">Lost</span>);

  const cols = 7;
  return (
    <div className="space-y-3">
      {header}
      {/* one toolbar: find on the left, act on the selection on the right */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-white px-3 py-2.5 ring-1 ring-slate-200">
        <div className="inline-flex h-9 items-center overflow-hidden rounded-lg ring-1 ring-slate-300" role="group" aria-label="Group by">
          <span className="bg-slate-50 px-3 text-12.5 text-slate-500 self-stretch inline-flex items-center border-r border-slate-300">Group by</span>
          {[['domain', 'Domain'], ['url', 'URL']].map(([k, l], i) => <button key={k} type="button" aria-pressed={group === k} onClick={() => { setGroup(k); setSort({ key: 'ts', dir: 'desc' }); }} className={`h-full px-3.5 text-13 cursor-pointer ${i ? 'border-l border-slate-200' : ''} ${group === k ? 'bg-sky-50 font-semibold text-sky-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{l}</button>)}
        </div>

        <div className="flex h-9 min-w-[240px] flex-1 items-center rounded-lg bg-white ring-1 ring-slate-300 focus-within:ring-2 focus-within:ring-sky-400 sm:max-w-lg">
          <Search size={15} className="ml-3 shrink-0 text-slate-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${scope === 'all' ? 'everywhere' : (SCOPES.find(x => x[0] === scope) || [])[1]?.toLowerCase()}`} aria-label="Search" className="h-full min-w-0 flex-1 bg-transparent px-2 text-13 outline-none placeholder:text-slate-400" />
          {q && <button type="button" onClick={() => setQ('')} aria-label="Clear the search" className="mr-1 grid h-6 w-6 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"><X size={13} /></button>}
          <select value={scope} onChange={e => setScope(e.target.value)} aria-label="Search in" className="h-full cursor-pointer rounded-r-lg border-l border-slate-200 bg-slate-50 px-2.5 text-13 text-slate-700 outline-none hover:bg-slate-100">{SCOPES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </div>

        {[['New', onlyNew, setOnlyNew], ['Target URL error', onlyErr, setOnlyErr]].map(([l, on, set]) => <label key={l} className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-13 cursor-pointer ring-1 ring-inset ${on ? 'bg-sky-50 font-semibold text-sky-700 ring-sky-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}><input type="checkbox" className={box} checked={on} onChange={e => set(e.target.checked)} />{l}</label>)}
        {SHOW_ADVANCED_FILTERS && <button type="button" onClick={() => setAdv(v => !v)} aria-expanded={adv} className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-13 ring-1 ring-inset cursor-pointer ${adv || advCount ? 'bg-sky-50 text-sky-700 ring-sky-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}><SlidersHorizontal size={14} />Advanced filters<span className={`grid h-4.5 min-w-[18px] place-items-center rounded-full px-1 text-11 font-semibold text-white ${advCount ? 'bg-sky-500' : 'bg-slate-400'}`}>{advCount}</span></button>}
        {extraFilters}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-1.5 ring-1 ring-inset ${pickedDomains.length ? 'bg-sky-50/60 ring-sky-200' : 'bg-slate-50 ring-slate-200'}`} role="group" aria-label="Actions for the selected backlinks">
            <span className={`px-2 text-12.5 tabular-nums ${pickedDomains.length ? 'font-semibold text-sky-800' : 'text-slate-500'}`}>{pickedDomains.length ? `${pickedDomains.length} selected` : 'None selected'}</span>
            {[['Whitelist', ShieldCheck, 'whitelisted', 'Whitelisted.', 'Keep the selected sites'], ['Remove', Send, 'to_contact', 'Added to Remove.', 'Ask the selected sites to remove the links'], ['Disavow', Ban, 'disavow', 'Added to the disavow list.', 'Add the selected sites to the disavow list']].map(([l, Icon, st, say, tip]) => {
              const off = !pickedDomains.length || busy === 'decide';
              return <button key={l} type="button" disabled={off} onClick={() => bulk(st, say)} title={pickedDomains.length ? tip : 'Select backlinks first'} className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-13 font-semibold cursor-pointer disabled:cursor-not-allowed ${off ? 'bg-transparent text-slate-400' : l === 'Whitelist' ? 'bg-white text-slate-800 ring-1 ring-slate-300 hover:bg-slate-50' : 'bg-slate-900 text-white hover:bg-slate-700'}`}><Icon size={13} />{l}</button>;
            })}
            {pickedDomains.length > 0 && <button type="button" onClick={() => setPicked(new Set())} aria-label="Clear the selection" title="Clear the selection" className="grid h-6 w-6 place-items-center rounded text-slate-500 hover:bg-white cursor-pointer"><X size={13} /></button>}
          </div>
          <button type="button" onClick={csv} disabled={!kept.length} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-13 text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Download size={14} />Export to CSV</button>
        </div>
      </div>

      {SHOW_ADVANCED_FILTERS && adv && (
        <div className="relative rounded-lg bg-white p-4 ring-1 ring-slate-200">
          <button type="button" onClick={() => setAdv(false)} aria-label="Close the filters" className="absolute right-3 top-3 text-sky-600 hover:text-sky-800 cursor-pointer"><X size={14} /></button>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-7 pr-6">
            {[['Toxic markers', <Select key="m" value={f.marker} onChange={set('marker')} className={sel} aria-label="Toxic markers"><option value="">Select</option>{Object.values(markers).map(m => <option key={m.key} value={m.key}>{m.label} ({m.domains})</option>)}</Select>],
              ['Link attribute', <Select key="a" value={f.follow} onChange={set('follow')} className={sel} aria-label="Link attribute"><option value="">All</option><option value="follow">Follow</option><option value="nofollow">Nofollow</option></Select>],
              ['Toxicity Score', <Select key="t" value={f.band} onChange={set('band')} className={sel} aria-label="Toxicity Score"><option value="">All</option><option value="toxic">60–100 Toxic</option><option value="potential">30–59 Potentially toxic</option><option value="clean">0–29 Non-toxic</option><option value="unknown">Not judged</option></Select>],
              ['Anchors', <Select key="n" value={f.anchorType} onChange={set('anchorType')} className={sel} aria-label="Anchors"><option value="">All</option>{Object.entries(ANCHOR_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>],
              ['Category', <Select key="c" value={f.category} onChange={set('category')} className={sel} aria-label="Category"><option value="">All</option>{cats.map(c => <option key={c} value={c}>{c}</option>)}</Select>],
              ['Authority Score', <Select key="u" value={f.auth} onChange={set('auth')} className={sel} aria-label="Authority Score">{AUTH.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>],
              ['Link type', <Select key="k" value={f.kind} onChange={set('kind')} className={sel} aria-label="Link type"><option value="">All</option><option value="Text">Text</option><option value="Image">Image</option></Select>]]
              .map(([label, node]) => <div key={label}><div className="mb-1 text-13 text-slate-800">{label}</div>{node}</div>)}
          </div>
          {advCount > 0 && <button type="button" onClick={() => setF({ marker: '', follow: '', band: '', anchorType: '', category: '', auth: '', kind: '' })} className="mt-3 text-13 font-semibold text-sky-600 hover:underline cursor-pointer">Clear filters</button>}
        </div>)}

      <Card pad={false}>
        <table className="w-full table-fixed text-13">
          <colgroup><col className="w-10" /><col /><col className="w-[170px]" /><col className="w-[70px]" /><col className="w-[84px]" /><col className="w-[120px]" /></colgroup>
          <thead className="bg-slate-50 text-12 text-slate-700">
            <tr className="border-b border-slate-200 align-middle">
              <th className="pl-4 py-2.5 text-left"><input type="checkbox" className={box} checked={allOn} onChange={() => setPicked(prev => { const n = new Set(prev); pageKeys.forEach(k => (allOn ? n.delete(k) : n.add(k))); return n; })} aria-label="Select every row on this page" /></th>
              <th className="px-3 py-2.5 text-left font-normal"><div className="flex flex-wrap items-center gap-3"><span className="font-semibold text-slate-800">Page Title | Source URL | Target URL</span><button type="button" onClick={() => sortBy('date')} title="Sort by date: the newest first" className="inline-flex items-center gap-0.5 font-semibold text-slate-700 cursor-pointer">Date {arrow('date')}</button></div>
                <div className="text-slate-600">{list.length ? `${pg.from + 1}-${pg.to} out of ${fmt(list.length)} ${group === 'domain' ? 'domains' : 'backlinks'} (total backlinks: ${fmt(totalLinks)})` : `0 ${group === 'domain' ? 'domains' : 'backlinks'}`}</div></th>
              <th className="px-2 py-2.5 text-left font-semibold">Anchor</th>
              <th className="px-2 py-2.5 text-left font-semibold"><button type="button" onClick={() => sortBy('as')} className="inline-flex items-center gap-0.5 cursor-pointer" title="Authority Score: sort">AS {arrow('as')}</button></th>
              <th className="px-2 py-2.5 text-left font-semibold"><button type="button" onClick={() => sortBy('ts')} className="inline-flex items-center gap-0.5 cursor-pointer" title="Toxicity Score: sort">TS {arrow('ts')}</button></th>
              <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!list.length && <tr><td colSpan={cols} className="px-5 py-12 text-center text-slate-500">{links.length ? 'No backlink matches these filters.' : 'Nothing to show here yet.'}</td></tr>}
            {pg.rows.map(row => {
              const domain = domainOf(row);
              const i = (group === 'domain' ? row.info : infoOf(domain)) || {};
              const l = group === 'domain' ? row.links.slice().sort((x, y) => (y.first_seen || '').localeCompare(x.first_seen || ''))[0] : row;
              const isOpen = group === 'domain' && open.has(domain);
              return (
                <React.Fragment key={keyOf(row)}>
                  <tr className={`align-top ${picked.has(keyOf(row)) ? 'bg-sky-50/40' : i.band === 'toxic' ? 'bg-red-50/40 shadow-[inset_3px_0_0_#dc2626]' : i.band === 'potential' ? 'shadow-[inset_3px_0_0_#f97316]' : ''}`}>
                    <td className="w-10 pl-4 pt-4"><input type="checkbox" className={box} checked={picked.has(keyOf(row))} onChange={() => toggle(setPicked, keyOf(row))} aria-label={`Select ${group === 'domain' ? domain : l.source_url}`} /></td>
                    <td className="max-w-0 px-3 py-3">
                      <div className="flex items-start gap-1.5">
                        {group === 'domain' && row.links.length > 1 && <button type="button" onClick={() => toggle(setOpen, domain)} aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} the ${row.links.length} links from ${domain}`} className="mt-0.5 shrink-0 text-slate-500 hover:text-slate-900 cursor-pointer">{isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}</button>}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-slate-900" title={l.source_title || domain}>{l.source_title || domain}</div>
                          <UrlLine label="Source" url={l.source_url} onCopied={() => toast('Copied.')} />
                          <UrlLine label="Target" url={l.target_url} onCopied={() => toast('Copied.')} />
                          <div className="mt-1 flex flex-wrap items-center gap-2">{stateBadge(l)}{group === 'domain' && row.links.length > 1 && <span className="text-12 text-slate-500">{row.links.length} backlinks</span>}</div>
                          {group === 'domain' && markerChips({ ...i, same_site_pages: i.same_site_pages }, domain)}
                          <div className="mt-1 text-12 text-slate-500">First seen {date(l.first_seen)} · Last seen <span className={l.live ? '' : 'font-medium text-red-600'}>{date(l.last_seen)}</span></div>
                          {i.note && <div className="mt-1 text-12 italic text-slate-500">“{i.note}”</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-2 py-3">{anchorCell(l, i)}</td>
                    <td className="px-2 py-3 text-slate-900 tabular-nums">{i.authority ?? <span className="text-slate-400">n/a</span>}</td>
                    <td className="px-2 py-3"><ScoreCell info={i} markers={markers} /></td>
                    <td className="px-3 py-3 text-right">{rowActions(domain, i)}</td>
                  </tr>
                  {noteRow(domain, cols)}
                  {isOpen && row.links.slice(0, 25).map((x, k) => (
                    <tr key={`${domain}-${x.id}`} className="bg-slate-50/60">
                      <td />
                      <td className="max-w-0 px-3 py-2 pl-9"><div className="text-12 text-slate-500">{k + 1}.</div><UrlLine label="Source" url={x.source_url} /><UrlLine label="Target" url={x.target_url} /></td>
                      <td className="px-2 py-2">{anchorCell(x, i)}</td><td colSpan={3} className="px-2 py-2">{stateBadge(x)}<span className="ml-2 text-12 text-slate-500">{date(x.first_seen)} – {date(x.last_seen)}</span></td>
                    </tr>))}
                  {isOpen && row.links.length > 25 && <tr className="bg-slate-50/60"><td /><td colSpan={5} className="px-3 py-2 pl-9"><button type="button" onClick={() => { setGroup('url'); setScope('all'); setQ(domain); }} className="text-13 font-semibold text-sky-600 hover:underline cursor-pointer">View all {row.links.length} linking URLs →</button></td></tr>}
                </React.Fragment>);
            })}
          </tbody>
        </table>
        <Pager p={pg} label={group === 'domain' ? 'domains' : 'backlinks'} sizes={[25, 50, 100]} />
      </Card>
    </div>
  );
}
