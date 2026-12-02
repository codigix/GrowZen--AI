import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Download, ExternalLink, HelpCircle, Link2, Loader2, RefreshCw, Search, Trash2, XCircle } from 'lucide-react';
import { SeoShell, Button } from './SeoUi';
import { Act, OpenAct } from './TableBits';
import Select from '../components/Select';
import { api } from './seoApi';
import LinkDetail from './BacklinkLinkDetail';
import Tiles from './BacklinkTiles';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';

const arr = (v) => (Array.isArray(v) ? v : []);
const when = (iso) => { if (!iso) return '—'; const t = new Date(iso); return Number.isNaN(t.getTime()) ? '—' : t.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); };
const Card = ({ children, className = '' }) => <section className={`bg-white rounded-xl border border-slate-200 shadow-sm min-w-0 ${className}`}>{children}</section>;
const Chip = ({ children, cls = 'bg-slate-100 text-slate-700', title }) => <span title={title} className={`inline-flex items-center gap-1 text-12 rounded-full px-2.5 py-1 leading-none font-medium whitespace-nowrap ${cls}`}>{children}</span>;
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

const numOf = (v) => (v == null || v === '' ? null : Number(v));
const SPAM_RANK = { clean: 0, check: 1, risky: 2 };
const checkValue = (r, k) => ({
  page: host(r.source_url), status: r.lost ? 'Link lost' : r.state, follow: r.follow, anchor: r.link?.anchor, category: r.category?.label,
  indexable: r.page_noindex == null ? null : r.page_noindex ? 0 : 1, google: r.google == null ? null : r.google.indexed ? 1 : 0, rank: numOf(r.domain_rank),
  sitelinks: numOf(r.site?.links), linkedby: numOf(r.site?.linked_by), spamreport: r.spam_report ? (SPAM_RANK[r.spam_report.level] ?? null) : null,
  da: numOf(r.moz?.da ?? r.scores?.da), pa: numOf(r.moz?.pa ?? r.scores?.pa), spam: numOf(r.moz?.spam ?? r.scores?.spam), refdomains: numOf(r.moz?.ref_domains),
  checked: r.checked_at ? Date.parse(r.checked_at) : null
})[k];
const HEAD_KEY = { 'Linking page': 'page', Status: 'status', 'Link type': 'follow', 'Anchor text': 'anchor', 'Kind of site': 'category', Indexable: 'indexable', 'In Google': 'google', 'Domain rank': 'rank', 'Links from site': 'sitelinks', 'Linked by': 'linkedby', 'Spam report': 'spamreport', DA: 'da', PA: 'pa', Spam: 'spam', 'Ref. domains': 'refdomains', Checked: 'checked' };
const DESC_FIRST = new Set(['rank', 'sitelinks', 'linkedby', 'da', 'pa', 'refdomains', 'checked']);

function State({ r }) {
  if (r.lost) return <Chip cls="bg-red-50 text-red-700" title="It worked at the check before and is gone now"><XCircle size={12} />Link lost</Chip>;
  if (r.state === 'working') return <Chip cls="bg-emerald-50 text-emerald-700"><CheckCircle2 size={12} />Working</Chip>;
  if (r.state === 'link_missing') return <Chip cls="bg-amber-50 text-amber-800" title="The page opens but has no link to your site"><XCircle size={12} />Link missing</Chip>;
  if (r.state === 'unconfirmed') return <Chip cls="bg-violet-50 text-violet-700" title={r.error}><HelpCircle size={12} />Cannot confirm</Chip>;
  return <Chip cls="bg-red-50 text-red-700" title={r.error}><AlertTriangle size={12} />Page error{r.http_status ? ` ${r.http_status}` : ''}</Chip>;
}

const FOLLOW = { dofollow: ['Follow', 'bg-emerald-50 text-emerald-700'], nofollow: ['Nofollow', 'bg-slate-100 text-slate-700'], sponsored: ['Sponsored', 'bg-slate-100 text-slate-700'], ugc: ['UGC', 'bg-slate-100 text-slate-700'] };
const Moz = ({ v, on }) => (v == null ? <span className="text-slate-300" title={on ? 'No figure yet: press “Get DA, PA and Spam” above the table, or DataForSEO has no data for this page' : 'Needs a Moz or DataForSEO key'}>—</span> : <span className="tabular-nums text-slate-800">{v}</span>);

function BacklinkChecker({ b }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('all');
  const [follow, setFollow] = useState('all');
  const [q, setQ] = useState('');
  const [openId, setOpenId] = useState(null);
  const load = useCallback(async () => {
    try { const r = await api(`/businesses/${b.id}/backlink-check`); setD(r); setTarget(t => t || r.default_target || ''); setError(''); } catch (e) { setError(e.message || 'Could not load the saved checks.'); }
  }, [b.id]);
  useEffect(() => { setD(null); load(); }, [load]);

  const run = async (sources) => {
    const list = [...new Set(sources.map(s => s.trim()).filter(Boolean))];
    if (!list.length) { setNote('Add at least one page address to check.'); return; }
    setBusy(true); setNote('');
    try {
      const r = await api(`/businesses/${b.id}/backlink-check`, { method: 'POST', body: { target: target.trim() || null, sources: list.slice(0, d?.limit || 25) }, timeout: 170000 });
      setNote(r.note || '');
      await load();
    } catch (e) { setNote(e.message || 'The check did not finish.'); } finally { setBusy(false); }
  };
  const fromCrawler = async () => {
    setBusy(true); setNote('');
    try { const r = await api(`/businesses/${b.id}/backlink-check/candidates`); if (r.urls?.length) setText(r.urls.slice(0, d?.limit || 25).join('\n')); setNote(r.note || `${r.urls.length} pages found by the crawler were added to the list: press Check links.`); } catch (e) { setNote(e.message); } finally { setBusy(false); }
  };
  const fillScores = async () => {
    setBusy(true); setNote('');
    try {
      const r = await api(`/businesses/${b.id}/backlink-check/scores`, { method: 'POST', timeout: 60000 });
      if (r.running === undefined) { setNote(r.note || `DA, PA and Spam found for ${r.filled} of ${r.tried} pages.`); await load(); return; }  // a Moz / DataForSEO answer comes back whole
      let st = r;
      while (st.running) {  // each site's figures are saved and shown as soon as its lookup ends
        setNote(`Reading DA, PA and Spam: ${st.done} of ${st.sites} sites done…`);
        await new Promise(res => setTimeout(res, 2500));
        st = await api(`/businesses/${b.id}/backlink-check/scores/status`);
        await load();
      }
      await load();
      setNote(st.error || (st.failed.length ? `Could not read ${st.failed.length} site(s): ${st.failed.slice(0, 3).join('; ')}.` : '') || `DA, PA and Spam found for ${st.filled} pages.${st.left ? ` ${st.left} more are waiting: press the button again.` : ''}`);
    } catch (e) { setNote(e.message || 'Could not get the figures.'); } finally { setBusy(false); }
  };
  const remove = async (id) => { try { await api(`/businesses/${b.id}/backlink-check/${id}`, { method: 'DELETE' }); await load(); } catch (e) { setNote(e.message); } };

  const rows = useMemo(() => arr(d?.rows).filter(r => (status === 'all' || (status === 'lost' ? r.lost : r.state === status)) && (follow === 'all' || (follow === 'nofollow' ? ['nofollow', 'sponsored', 'ugc'].includes(r.follow) : r.follow === follow)) && (!q.trim() || `${r.source_url} ${r.title || ''} ${r.link?.anchor || ''} ${r.category?.label || ''}`.toLowerCase().includes(q.trim().toLowerCase()))), [d, status, follow, q]);
  const { sorted, sort, onSort } = useSorted(rows, checkValue);
  const pg = usePager(sorted, { size: 25, resetKey: `${status}|${follow}|${q}` });
  const csv = () => {
    const withMoz = d.moz || d.dfs || d.apify;
    const head = ['Source page', 'Page title', 'Status', 'HTTP status', 'Link type', 'Anchor text', 'Kind of site', 'Placement', 'Page indexable', 'Domain rank (0-10)', 'Links from this site', 'Linked by (sites)', ...(withMoz ? ['DA', 'PA', 'Spam score'] : []), ...(d.moz ? ['Referring domains'] : []), 'Target', 'Last checked', 'Times checked'];
    const body = sorted.map(r => [r.source_url, r.title || '', r.lost ? 'Link lost' : { working: 'Working', link_missing: 'Link missing', unconfirmed: 'Cannot confirm', page_error: 'Page error' }[r.state] || r.state, numOf(r.http_status), r.follow ? (FOLLOW[r.follow] || FOLLOW.nofollow)[0] : '', r.link?.anchor || '', r.category?.label || '', r.link?.placement || '', r.page_noindex == null ? '' : r.page_noindex ? 'No (noindex)' : 'Yes',
    numOf(r.domain_rank), numOf(r.site?.links), numOf(r.site?.linked_by), ...(withMoz ? [numOf(r.moz?.da ?? r.scores?.da), numOf(r.moz?.pa ?? r.scores?.pa), numOf(r.moz?.spam ?? r.scores?.spam)] : []), ...(d.moz ? [numOf(r.moz?.ref_domains)] : []), r.target || '', r.checked_at || '', numOf(r.checks)]);
    downloadCsv(`backlink-check-${String(d.default_target || b.website || b.name || 'site').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/[^a-z0-9.-]+/gi, '-')}`, head, body);
  };

  if (error && !d) return <Card className="p-6 text-13 text-red-700">{error} <button type="button" className="font-semibold underline cursor-pointer" onClick={load}>Try again</button></Card>;
  if (!d) return <div className="space-y-4" role="status" aria-busy="true"><div className="h-40 rounded-xl bg-slate-100 animate-pulse" /><div className="h-64 rounded-xl bg-slate-100 animate-pulse" /></div>;
  const s = d.summary || {};
  const listed = new Set(text.split(/\s+/).map(x => x.trim()).filter(Boolean)).size;
  const tiles = [['Working', s.working, 'text-emerald-700'], ['Link missing', s.missing, 'text-amber-700'], ['Cannot confirm', s.unconfirmed, 'text-violet-700'], ['Page errors', s.errors, 'text-red-700'], ['Follow', s.dofollow, 'text-slate-900'], ['Nofollow', s.nofollow, 'text-slate-900'], ['Noindex pages', s.noindex, 'text-slate-900']];
  return (
    <div className="space-y-5 min-w-0">
      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h3 className="flex items-center gap-2 text-15 font-semibold text-slate-900"><Link2 size={16} className="text-indigo-600" />Check your backlinks</h3>
            <p className="mt-1 max-w-2xl text-12.5 text-slate-500">Paste the pages that should link to you. Each one is opened live: is the link there, follow or nofollow, its anchor text, and what kind of site it is.</p></div>
          <div className="flex flex-wrap gap-2 text-12"><Chip cls="bg-slate-100 text-slate-700" title="Pages you can check at once">Up to {d.limit} pages per check</Chip><Chip cls="bg-slate-100 text-slate-700" title="Pages saved from earlier checks">{d.rows.length} saved</Chip></div>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <div><label className="mb-1 block text-12 font-semibold text-slate-700" htmlFor="bc-target">Links must point to</label>
            <input id="bc-target" value={target} onChange={e => setTarget(e.target.value)} placeholder="yoursite.com or yoursite.com/page" className="h-10 w-full rounded-lg border border-slate-300 px-3 text-14 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
            <p className="mt-1 text-12 text-slate-500">A website, or one page of it. Only links to this address count as working.</p></div>
          <div><div className="mb-1 flex items-baseline justify-between"><label className="text-12 font-semibold text-slate-700" htmlFor="bc-urls">Pages that link to you <span className="font-normal text-slate-500">(one per line)</span></label>
            <span className={`text-12 tabular-nums ${listed > d.limit ? 'font-semibold text-red-600' : 'text-slate-500'}`}>{listed} / {d.limit}</span></div>
            <textarea id="bc-urls" rows={4} value={text} onChange={e => setText(e.target.value)} placeholder={'https://blog.example.com/best-salons\nhttps://directory.example/listing/yours'} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-13 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
            {listed > d.limit && <p className="mt-1 text-12 text-red-600">Only the first {d.limit} pages are checked each time.</p>}</div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" icon={busy ? Loader2 : Search} disabled={busy} onClick={() => run(text.split(/\s+/))}>{busy ? 'Checking pages…' : `Check ${listed || ''} link${listed === 1 ? '' : 's'}`.replace('Check  ', 'Check ')}</Button>
          <Button icon={RefreshCw} disabled={busy || !d.rows.length} onClick={() => run(d.rows.slice(0, d.limit).map(r => r.source_url))} title="Open the saved pages again">Re-check saved pages</Button>
          <Button disabled={busy} onClick={fromCrawler} title="Fill the list with pages our crawler found that link to you">Use pages found by our crawler</Button>
          {text.trim() && <button type="button" onClick={() => setText('')} className="text-13 font-semibold text-slate-500 hover:text-slate-800 cursor-pointer">Clear the list</button>}
        </div>
        {note && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-13 text-slate-700" role="status">{note}</p>}
      </Card>

      {d.rows.length > 0 && (
        <>
          {(() => {
            const n = d.rows.length, lostN = d.rows.filter(r => r.lost).length;
            const pc = (v) => (n ? Math.round(100 * (v || 0) / n) : 0);
            const tog = (k) => setStatus(status === k ? 'all' : k);
            return (
              <>
                <Tiles cols="lg:grid-cols-5" items={[
                  { label: 'Working', value: s.working || 0, sub: `${pc(s.working)}% of the pages`, tone: 'text-emerald-700', bar: pc(s.working), barColor: '#10b981', onClick: () => tog('working'), active: status === 'working', hint: 'The link is on the page' },
                  { label: 'Link missing', value: s.missing || 0, sub: 'The page opens, no link to you', tone: 'text-amber-700', bar: pc(s.missing), barColor: '#f59e0b', onClick: () => tog('link_missing'), active: status === 'link_missing' },
                  { label: 'Cannot confirm', value: s.unconfirmed || 0, sub: 'The page did not let us read it', tone: 'text-violet-700', bar: pc(s.unconfirmed), barColor: '#8b5cf6', onClick: () => tog('unconfirmed'), active: status === 'unconfirmed' },
                  { label: 'Page errors', value: s.errors || 0, sub: 'The page does not load', tone: 'text-red-700', bar: pc(s.errors), barColor: '#ef4444', onClick: () => tog('page_error'), active: status === 'page_error' },
                  { label: 'Lost since last check', value: lostN, sub: lostN ? 'It worked before, gone now' : 'No link lost', tone: 'text-rose-700', onClick: () => tog('lost'), active: status === 'lost' },
                ]} />
                <div className="flex flex-wrap items-center gap-2 text-12.5 text-slate-600"><span>Link type:</span>
                  {[['dofollow', 'Follow', s.dofollow], ['nofollow', 'Nofollow', s.nofollow]].map(([k, l, v]) => <button key={k} type="button" aria-pressed={follow === k} onClick={() => setFollow(follow === k ? 'all' : k)} className={`rounded-full px-2.5 py-1 cursor-pointer ring-1 ring-inset ${follow === k ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <b className="tabular-nums">{v || 0}</b></button>)}
                  <Chip cls="bg-slate-100 text-slate-700" title="Pages that tell Google not to index them: a link there passes no value">Noindex pages <b className="tabular-nums">{s.noindex || 0}</b></Chip></div>
              </>);
          })()}
          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
              <span className="text-14 font-semibold text-slate-900">{rows.length} of {d.rows.length} pages</span>
              {status !== 'all' && <button type="button" onClick={() => setStatus('all')} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 cursor-pointer">{{ working: 'Working', link_missing: 'Link missing', unconfirmed: 'Cannot confirm', page_error: 'Page error', lost: 'Lost since last check' }[status]} &times;</button>}
              <Select className="h-9 w-40 rounded-lg border border-slate-300 bg-white px-3 text-13" aria-label="Follow" value={follow} onChange={e => setFollow(e.target.value)}>
                <option value="all">Follow and nofollow</option><option value="dofollow">Follow only</option><option value="nofollow">Nofollow only</option></Select>
              <label className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search pages" aria-label="Search pages" className="h-9 w-44 pl-8 pr-3 text-13 rounded-lg border border-slate-300 bg-white" /></label><span className="flex-1" />{(d.dfs || d.apify) && d.missing_scores > 0 && <Button size="sm" variant="primary" busy={busy} onClick={fillScores}>Get DA, PA and Spam for {d.missing_scores} pages</Button>}<Button size="sm" icon={Download} onClick={csv} title={`Download all ${sorted.length} pages in this list (with the filters applied) as a CSV file`}>Export CSV</Button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-13.5 min-w-[1100px]">
                <thead><tr className="text-12 text-slate-500 bg-slate-50 border-b border-slate-200">
                  {['Linking page', 'Status', 'Link type', 'Anchor text', 'Kind of site', 'Indexable', 'In Google', 'Domain rank', 'Links from site', 'Linked by', 'Spam report', 'DA', 'PA', 'Spam', 'Ref. domains', 'Checked', 'Actions'].filter(h => ((d.moz || d.dfs || d.apify) && ['DA', 'PA', 'Spam'].includes(h) || d.moz && h === 'Ref. domains' || !['DA', 'PA', 'Spam', 'Ref. domains'].includes(h)) && (d.opr || h !== 'Domain rank') && (d.google || h !== 'In Google')).map((h) => { const right = ['DA', 'PA', 'Spam', 'Ref. domains', 'Links from site', 'Linked by', 'Domain rank'].includes(h); return HEAD_KEY[h] ? <SortTh key={h} id={HEAD_KEY[h]} sort={sort} onSort={onSort} right={right} first={DESC_FIRST.has(HEAD_KEY[h]) ? 'desc' : 'asc'} className="px-3 py-2.5 whitespace-nowrap">{h}</SortTh> : <th key={h} className={`px-3 py-2.5 font-medium whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>{h}</th>; })}</tr></thead>
                <tbody>{pg.rows.map(r => (
                  <React.Fragment key={r.id}>
                    <tr className="border-b border-slate-100 align-top hover:bg-slate-50 cursor-pointer" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                      <td className="px-3 py-3 max-w-[300px]"><div className="font-medium text-slate-900 truncate">{host(r.source_url)}</div><div className="text-12 text-slate-500 truncate" title={r.source_url}>{r.title || r.source_url}</div></td>
                      <td className="px-3 py-3"><State r={r} /></td>
                      <td className="px-3 py-3">{r.follow ? <Chip cls={(FOLLOW[r.follow] || FOLLOW.nofollow)[1]}>{(FOLLOW[r.follow] || FOLLOW.nofollow)[0]}</Chip> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-3 max-w-[200px] truncate" title={r.link?.anchor || ''}>{r.link ? (r.link.anchor || <span className="text-slate-400">({r.link.type} link)</span>) : <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">{r.category?.label || '—'}</td>
                      <td className="px-3 py-3">{r.page_noindex == null ? <span className="text-slate-300">—</span> : r.page_noindex ? <Chip cls="bg-red-50 text-red-700">Noindex</Chip> : <span className="text-slate-600">Yes</span>}</td>
                      {d.google && <td className="px-3 py-3 max-w-[240px]" title={r.google?.snippet || ''}>{r.google == null ? <span className="text-slate-300">—</span> : r.google.indexed ? <><Chip cls="bg-emerald-50 text-emerald-700">Indexed</Chip><span className="block text-11.5 text-slate-500 truncate">{r.google.title}</span></> : <Chip cls="bg-amber-50 text-amber-700">Not found on Google</Chip>}</td>}
                      {d.opr && <td className="px-3 py-3  tabular-nums" title="Open PageRank: 0 to 10, from the Common Crawl link graph. Not Moz DA.">{r.domain_rank != null ? <b className="text-slate-900">{Number(r.domain_rank).toFixed(1)}<span className="text-11.5 font-normal text-slate-400"> /10</span></b> : <span className="text-slate-300">—</span>}</td>}
                      <td className="px-3 py-3  tabular-nums" title="Live links this site gives the sites you track (our crawler)">{r.site ? <>{r.site.links}<span className="block text-11.5 text-slate-400">{r.site.pages} pages</span></> : <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-3  tabular-nums" title="Different sites our crawler has seen linking to this site">{r.site ? r.site.linked_by : <span className="text-slate-300">—</span>}</td>
                      <td className="px-3 py-3" title={(r.spam_report?.flags || []).join('; ') || 'No warning signs found'}>{r.spam_report ? <><Chip cls={{ clean: 'bg-emerald-50 text-emerald-700', check: 'bg-amber-50 text-amber-700', risky: 'bg-red-50 text-red-700' }[r.spam_report.level]}>{{ clean: 'Clean', check: 'Check', risky: 'Risky' }[r.spam_report.level]}{r.spam_report.count ? ` · ${r.spam_report.count}` : ''}</Chip>{r.spam_report.flags[0] && <span className="block text-11.5 text-slate-500 max-w-[190px] truncate">{r.spam_report.flags[0]}</span>}</> : <span className="text-slate-300">—</span>}</td>
                      {(d.moz || d.dfs || d.apify) && <>
                        <td className="px-3 py-3" title={r.moz?.da != null ? 'Moz Domain Authority' : r.scores?.source === 'Apify' ? 'Domain Authority (Moz figure through Apify): the site figure, shared by all its pages.' : r.scores?.site_level ? 'The site figure, shared by all its pages (taken from another page of the same site).' : 'DataForSEO domain rank scaled to 0-100. Not Moz DA. A 0 means DataForSEO has almost no link data for this site (small or new), not that it is penalised.'}><Moz v={r.moz?.da ?? r.scores?.da} on={d.moz || d.dfs || d.apify} /></td>
                        <td className="px-3 py-3" title={r.moz?.pa != null ? 'Moz Page Authority' : r.scores?.source === 'Apify' ? 'Page Authority of the site home page (Moz figure through Apify), not of this page.' : (r.scores?.site_level || r.moz?.site_level) ? 'Not known for this page: only the site figure is available now. Press Get DA, PA and Spam when a service has quota.' : 'DataForSEO page rank scaled to 0-100. Not Moz PA.'}><Moz v={r.moz?.pa ?? r.scores?.pa} on={d.moz || d.dfs || d.apify} /></td>
                        <td className="px-3 py-3" title={r.moz?.spam != null ? 'Moz Spam Score' : r.scores?.source === 'Apify' ? 'Spam Score (Moz figure through Apify).' : 'DataForSEO backlink spam score, 0-100.'}><Moz v={(r.moz?.spam ?? r.scores?.spam) != null ? `${r.moz?.spam ?? r.scores?.spam}%` : null} on={d.moz || d.dfs || d.apify} /></td>
                        {d.moz && <td className="px-3 py-3"><Moz v={r.moz?.ref_domains} on={d.moz} /></td>}</>}
                      <td className="px-3 py-3 text-12 text-slate-500 whitespace-nowrap">{when(r.checked_at)}<div>{r.checks}× checked</div></td>
                      <td className="px-3 py-3 whitespace-nowrap" onClick={e => e.stopPropagation()}><span className="inline-flex gap-1.5"><OpenAct url={r.source_url} tip="Open: show the linking page in a new tab." /><Act icon={Trash2} tone="rose" tip="Remove: take this link off your list." onClick={() => remove(r.id)} /></span></td>
                    </tr>
                    {openId === r.id && (
                      <tr className="bg-slate-50/70"><td colSpan={11 + (d.google ? 1 : 0) + (d.opr ? 1 : 0) + (d.moz ? 4 : (d.dfs || d.apify) ? 3 : 0)} className="px-5 py-4 text-13">
                        <div className="sticky left-0 w-[min(88vw,1040px)]"><LinkDetail r={r} /></div>
                      </td></tr>
                    )}
                  </React.Fragment>))}
                </tbody>
              </table>
            </div>
            <Pager p={pg} label="pages" />
          </Card>
        </>
      )}
      {d.rows.length === 0 && <Card className="p-8 text-center text-13 text-slate-500">No page has been checked yet. Paste the pages that should link to you above and press Check links.</Card>}
    </div>
  );
}

export default function BacklinkCheckerPage() {
  return (
    <SeoShell step="links" title="Backlink Checker" subtitle="Which of your backlinks really work: live status, follow or nofollow, anchor text and kind of site. Authority scores appear with a Moz key.">
      {(b) => <BacklinkChecker key={b.id} b={b} />}
    </SeoShell>
  );
}
