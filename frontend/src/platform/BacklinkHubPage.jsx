import { createPortal } from 'react-dom';
import React, { useEffect, useMemo, useState } from 'react';
import Tiles from './BacklinkTiles';
import { ResponsiveContainer, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip, ReferenceLine } from 'recharts';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Mail, PenLine, Newspaper, ExternalLink, Search, RefreshCw, Download, ShieldAlert, CheckCircle2, Info, Sparkles, Link2, Plus, Trash2, Loader2, BookOpen, Send, ChevronRight, ChevronDown } from 'lucide-react';
import { SeoShell, Card, Button, Badge, Stat, ErrorNote, Modal, Field, inputCls, useAction, useToast, useDoubleConfirm, SkList, LinkTabs } from './SeoUi';
import Select from '../components/Select';
import { Act, Head, OpenAct } from './TableBits';
import { api, useApi, usePoll, fmtDate, fmtDateTime } from './seoApi';
import Tip from './Tip';
import BacklinkOverview, { GraphTab, AnchorsTab, PagesTab, OutboundTab } from './BacklinkOverview';
import BacklinksList from './BacklinksList';
import { AuthorityTab, CountriesTab, TypesTab, AttributesTab } from './BacklinkReports';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';

const VIEWS = {
  authority: ['Authority score', 'How reputable your website looks, what the score is made of and how it moved.'],
  countries: ['Referring domains by country', 'Where the websites that link to you are, by the ending of their address.'],
  types: ['Backlink types', 'What your links are made of: text, a web address, or no text.'],
  attributes: ['Link attributes', 'How your links are marked: follow, nofollow, sponsored or UGC.'],
  graph: ['Network graph', 'The websites that link to you, drawn around your site: bigger the more links they give, red when they look risky.'],
  anchors: ['Anchors', 'The words the links to your website use, how natural they look and which sites use them.'],
  pages: ['Indexed pages', 'The pages of your website that have links pointing to them, with how many sites and links each one has.'],
  outbound: ['Outbound domains', 'The websites your own pages link to, read now from your pages.'],
  overview: ['Backlinks', ''],
  links: ['Backlinks', 'Every link to your website that the crawler found: follow or nofollow, anchor text, kind of site, authority and whether it is worth having.'],
  domains: ['Referring domains', 'The websites that link to you, with how many links each gives, what kind of site it is and whether it helps or hurts.'],
  opportunities: ['Link opportunities', 'Websites that link to your competitors but not to you: the places worth asking for a link, best first.'],
  gap: ['Competitor gap', 'Pick a competitor to see the websites and pages that link to them but not to you: where they earned links and where you can ask for one.'],
  sites: ['Tracked sites and sync', 'The websites whose links are collected (yours and your competitors) and how often they are read from our backlink crawler.']
};
const USEFUL = { useful: ['Useful', 'green'], neutral: ['Neutral', 'gray'], risky: ['Risky', 'red'], unscored: ['Not judged', 'amber'] };
const FOLLOW = { dofollow: ['Follow', 'green'], nofollow: ['Nofollow', 'gray'], sponsored: ['Sponsored', 'amber'], ugc: ['UGC', 'gray'] };
const ANCHOR = { branded: 'Brand', naked: 'Web address', money: 'Keyword', generic: 'Generic', compound: 'Brand + words', organic: 'Natural', empty: 'No text', other: 'Other' };
const PRIORITY = { high: ['High', 'red'], medium: ['Medium', 'amber'], low: ['Low', 'gray'] };
const TH = 'px-3 py-2.5 font-semibold whitespace-nowrap text-left';
const TC = 'px-3 py-2.5 whitespace-nowrap';
const NONE = [];
const num = (v) => (v == null || v === '' ? null : Number(v));
const stamp = (iso) => (iso ? Date.parse(iso) : null);
const norm = (s) => String(s ?? '').toLowerCase();
/** A small search box for a list that can be long. */
function ListSearch({ q, setQ, placeholder = 'Search this list' }) {
  return <label className="relative inline-block mb-3"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-8 w-56 pl-8 pr-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none" /></label>;
}
/** Download every row of a list as a CSV: `rows()` gives the full sorted list as arrays, so the file is not limited to the page shown. */
function CsvButton({ name, head, rows, tip = 'Download every row of this table as a CSV file' }) {
  return <button type="button" onClick={() => downloadCsv(name, head, rows())} title={tip} className="h-8 px-3 inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white text-12.5 font-semibold text-slate-700 cursor-pointer hover:bg-slate-50"><Download size={13} />Export CSV</button>;
}
const CsvBar = ({ pad = 'px-5', ...p }) => <div className={`${pad} py-2 border-b border-slate-100 flex justify-end`}><CsvButton {...p} /></div>;
const siteName = (b) => String(b?.website || b?.name || 'site').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/[^a-z0-9.-]+/gi, '-');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const path = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return u; } };
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');

const Num = ({ v, tip, bad }) => (v == null
  ? <Tip text={tip || 'Not measured: needs a Moz key in the backend settings.'}><span className="text-slate-300">—</span></Tip>
  : <span className={`tabular-nums font-semibold ${bad ? 'text-red-600' : 'text-slate-800'}`}>{v}{bad ? '%' : ''}</span>);

const Verdict = ({ u, why }) => { const [l, t] = USEFUL[u] || USEFUL.unscored; return <Tip text={why} wide><Badge tone={t}>{l}</Badge></Tip>; };
const FollowBadge = ({ f }) => { const [l, t] = FOLLOW[f] || FOLLOW.dofollow; return <Tip text={f === 'dofollow' ? 'A normal link: it can pass ranking value.' : `rel="${f}": it brings visitors but passes little or no ranking value.`}><Badge tone={t}>{l}</Badge></Tip>; };

function Setup({ s }) {
  if (s.state === 'no_target') return <Card><p className="text-13 text-slate-600">This project has no website yet. Add it in the project settings: the crawler looks for links to that address.</p></Card>;
  const c = s.crawler;
  const note = !c.configured
    ? 'Your backlink crawler is not connected. Add CRAWLER_URL and CRAWLER_API_KEY to the backend settings; the links it finds then appear here.'
    : c.last_error ? `The last sync failed: ${c.last_error}` : !c.last_sync_at ? 'The crawler is connected but has not synced this project yet. Press “Find backlinks now”.' : null;
  if (!note) return null;
  const all = [note, false && 'Site strength comes from your own crawler: how many links and pages each site gives you. DA, PA and Spam Score need a Moz account and are optional.'].filter(Boolean);
  return (
    <div className="rounded-lg border border-amber-200 bg-amber-50/60 px-4 py-2 text-12.5 text-amber-900 flex items-center gap-2 min-w-0" title={all.join(' ')}>
      <Info size={14} className="shrink-0" /><span className="truncate">{all[0]}</span>{all.length > 1 && <span className="shrink-0 text-amber-700">+{all.length - 1} more note</span>}
    </div>
  );
  // eslint-disable-next-line no-unreachable
  return (
    <Card>
      <div className="grid gap-1.5 text-13">
        {note && <p className="flex gap-2 text-amber-800"><Info size={15} className="shrink-0 mt-0.5" />{note}</p>}
      </div>
    </Card>
  );
}

function Summary({ s, b, reload, compact = false, main = false }) {
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  if (s.state !== 'ok') return null;
  const t = s.totals;
  const sync = () => run('sync', async () => { await api(`/businesses/${b.id}/backlink-intel/bot/run`, { method: 'POST' }); toast('Looking for backlinks. This page updates when it is done.'); setTimeout(() => reload(true), 4000); });
  const score = () => run('score', async () => { const r = await api(`/businesses/${b.id}/backlink-intel/scores/run`, { method: 'POST', body: { domain: s.domain, limit: 15 } }); toast(`Judged ${r.scored.length} site${r.scored.length !== 1 ? 's' : ''}${r.remaining ? `, ${r.remaining} to go: press again` : ''}`); reload(true); });
  const moz = () => run('moz', async () => { const r = await api(`/businesses/${b.id}/backlink-hub/metrics/refresh`, { method: 'POST' }); toast(r.message); reload(true); });
  if (compact) {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-white px-5 py-3 text-13 text-slate-600">
        <span><b className="text-slate-900">{s.domain}</b>: {s.totals.live} live links from {s.totals.referring_domains} domains{s.crawler.last_sync_at ? `, synced ${day(s.crawler.last_sync_at)}` : ''}</span>
        {main && <span className="text-slate-500">{t.dofollow_share == null ? '' : `${t.dofollow_share}% follow · `}{t.new_30d} new · {t.lost_30d} lost (30 days) · {s.useful.useful || 0} useful{s.useful.risky ? `, ${s.useful.risky} risky` : ''}</span>}
        <span className="ml-auto flex items-center gap-3"><Link to="/backlinks/links" className="font-semibold text-indigo-600 hover:underline">All backlinks</Link><Button size="sm" icon={Link2} busy={busy === 'sync'} onClick={sync}>Find backlinks now</Button></span>
        {toastNode}
      </div>
    );
  }
  return (
    <Card title={`Backlinks to ${s.domain}`} subtitle={s.crawler.last_sync_at ? `Last crawler sync ${day(s.crawler.last_sync_at)}${s.crawler.running ? ' (running now)' : ''}` : 'Read from your backlink crawler'}
      action={<div className="flex flex-wrap gap-2">
        <Button size="sm" icon={Sparkles} busy={busy === 'score'} onClick={score}>Score the links</Button>
        {s.moz.configured && <Button size="sm" icon={RefreshCw} busy={busy === 'moz'} onClick={moz}>Get DA / PA / spam</Button>}
        <Button size="sm" variant="primary" icon={Link2} busy={busy === 'sync'} onClick={sync}>Find backlinks now</Button>
        <Link to="/backlinks/sites"><Button size="sm">Tracked sites</Button></Link>
      </div>}>
      <ErrorNote>{error}</ErrorNote>
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
        <Stat label="Live links" value={t.live} /><Stat label="Domains" value={t.referring_domains} /><Stat label="Follow" value={t.dofollow_share == null ? '—' : `${t.dofollow_share}%`} hint={`${t.dofollow} follow, ${t.nofollow} other`} />
        <Stat label="New (30 days)" value={t.new_30d} /><Stat label="Lost (30 days)" value={t.lost_30d} /><Stat label="Useful links" value={s.useful.useful || 0} hint={`${s.useful.risky || 0} risky, ${s.useful.unscored || 0} not judged`} /><Stat label="Average DA" value={t.avg_da ?? '—'} />
      </div>
      {toastNode}
    </Card>
  );
}

function Used({ s }) {
  if (s.state !== 'ok') return null;
  return (
    <Card title="Where this data is used" subtitle="Your backlink results are not kept on this page alone.">
      <ul className="grid gap-2 md:grid-cols-2">{s.used_in.map(u => <li key={u.where} className="text-13 text-slate-600"><Link to={u.to} className="font-semibold text-indigo-600 hover:underline">{u.where}</Link>: {u.what}</li>)}</ul>
    </Card>
  );
}

function Filters({ q, setQ, children }) {
  return (
    <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-slate-100">
      {children}
      <label className="relative ml-auto"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search" className="h-8 w-52 pl-8 pr-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none" /></label>
    </div>
  );
}
const sel = 'h-8 text-13 min-w-[140px]';
const Empty = ({ children }) => <tr><td colSpan={12} className="px-5 py-10 text-center text-slate-500">{children}</td></tr>;

function useList(b, view, params) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v != null)).toString();
  return useApi(`/businesses/${b.id}/backlink-hub/${view}${qs ? `?${qs}` : ''}`);
}
function useDebounced(v, ms = 300) { const [x, setX] = useState(v); useEffect(() => { const t = setTimeout(() => setX(v), ms); return () => clearTimeout(t); }, [v, ms]); return x; }

const hasMoz = (rows) => (rows || []).some(x => x.metrics && (x.metrics.da != null || x.metrics.spam != null));
/** What our own crawler knows about the site: how many links and pages it gives, and since when. No third-party score. */
function SiteCell({ m }) {
  const c = m?.crawler;
  if (!c || !c.links) return <span className="text-slate-300">—</span>;
  return <Tip text={`Our crawler found ${c.links} live link${c.links === 1 ? '' : 's'} from ${c.pages} page${c.pages === 1 ? '' : 's'} of this site${c.sites_linked > 1 ? `, to ${c.sites_linked} of the sites we track` : ''}.${c.linked_by ? ` ${c.linked_by} site${c.linked_by === 1 ? '' : 's'} we crawled link to it.` : ''}${c.sitewide ? ' So many links from one site count as about one link.' : ''}`}>
    <span className="tabular-nums">{c.links} link{c.links === 1 ? '' : 's'}{c.sitewide && <span className="ml-1 text-11.5 text-amber-600">sitewide</span>}</span></Tip>;
}

const ago = (iso) => { if (!iso) return '—'; const d = Math.floor((Date.now() - Date.parse(iso)) / 86400000); if (d < 1) return 'today'; if (d < 31) return `${d}d ago`; return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }); };
const isNew = (x) => x.is_live && x.first_seen && Date.now() - Date.parse(x.first_seen) < 30 * 86400000;
const linkValue = (x, k) => ({
  authority: num(x.authority), last: stamp(x.last_seen),
  page: x.source_domain, anchor: x.anchor, target: path(x.target_url), follow: x.follow, category: x.category?.label,
  da: num(x.metrics?.da), pa: num(x.metrics?.pa), spam: num(x.metrics?.spam), site: num(x.metrics?.crawler?.links), useful: x.useful, seen: stamp(x.first_seen)
})[k];
const domainValue = (x, k) => ({
  domain: x.domain, live: num(x.live), follow: num(x.dofollow), category: x.category?.label, as: num(x.metrics?.da), ip: x.ip, country: x.country, first: stamp(x.first_seen), seen: stamp(x.last_seen),
  da: num(x.metrics?.da), useful: x.useful, links: num(x.links), lostn: num(x.lost)
})[k];
const flagOf = (cc) => (cc && cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 127397 + c.charCodeAt(0))) : '');
const TLD_CC = { India: 'IN', 'United Kingdom': 'GB', 'United States': 'US', Germany: 'DE', France: 'FR', Australia: 'AU', Canada: 'CA', 'United Arab Emirates': 'AE', Singapore: 'SG', Netherlands: 'NL', Italy: 'IT', Spain: 'ES', Russia: 'RU', Brazil: 'BR', Japan: 'JP', China: 'CN', Poland: 'PL', Turkey: 'TR', Indonesia: 'ID' };

/** The pages of one linking site that link to you: read when the row is opened (language, mobile setup and link counts come from the page itself). */
function DomainPages({ b, site }) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/domain-pages?site=${encodeURIComponent(site)}`);
  const d = r.data;
  if (r.error) return <div className="px-5 py-4"><ErrorNote>{r.error.message}</ErrorNote></div>;
  if (!d) return <div className="px-5 py-6 text-13 text-slate-500 inline-flex items-center gap-2"><RefreshCw size={14} className="animate-spin" />Reading the pages of {site}…</div>;
  if (!d.pages?.length) return <div className="px-5 py-5 text-13 text-slate-500">No page of this site is stored.</div>;
  return (
    <div className="overflow-x-auto bg-white">
      <table className="w-full min-w-[980px] text-13">
        <thead className="text-12 text-slate-500"><tr className="border-b border-slate-100">
          <th className="px-3 py-2 text-right font-medium w-20">Page AS</th><th className="px-3 py-2 text-left font-medium">Source page Title and URL</th><th className="px-3 py-2 text-right font-medium">Ext. Links</th><th className="px-3 py-2 text-right font-medium">Int. Links</th>
          <th className="px-3 py-2 text-left font-medium">Anchor and Target URL</th><th className="px-3 py-2 text-left font-medium whitespace-nowrap">First Seen</th><th className="px-3 py-2 text-left font-medium whitespace-nowrap">Last Seen</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{d.pages.map(x => (
          <tr key={x.id} className="align-top hover:bg-slate-50">
            <td className="px-3 py-3 text-right tabular-nums">{x.authority ?? 0}</td>
            <td className="px-3 py-3 max-w-[420px]">
              <div className="text-slate-900 truncate" title={x.title || ''}>{x.title || <span className="text-slate-400">No title</span>}</div>
              <a href={x.source_url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline break-all inline-flex items-start gap-1">{x.source_url}<ExternalLink size={12} className="mt-1 shrink-0" /></a>
              <div className="mt-1.5 flex gap-1.5">{x.lang && <span className="rounded bg-slate-100 px-2 py-0.5 text-11.5 text-slate-600">{x.lang}</span>}{x.mobile != null && <span className="rounded bg-slate-100 px-2 py-0.5 text-11.5 text-slate-600">{x.mobile ? 'Mobile friendly' : 'Not mobile friendly'}</span>}{!x.is_live && <span className="rounded bg-rose-50 px-2 py-0.5 text-11.5 text-rose-700">Lost</span>}</div></td>
            <td className="px-3 py-3 text-right tabular-nums">{x.ext ?? <span className="text-slate-300">—</span>}</td>
            <td className="px-3 py-3 text-right tabular-nums">{x.int ?? <span className="text-slate-300">—</span>}</td>
            <td className="p-2 ">
              <div className="text-slate-900 truncate" title={x.anchor || ''}>{x.anchor || <span className="text-slate-400">No text</span>}</div>
              <a href={x.target_url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline break-all inline-flex items-start gap-1">{x.target_url}<ExternalLink size={12} className="mt-1 shrink-0" /></a>
              <div className="mt-1.5 flex gap-1.5"><span className="rounded bg-slate-100 px-2 py-0.5 text-11.5 text-slate-600">{ANCHOR[x.anchor_type] === 'Web address' ? 'Text' : ANCHOR[x.anchor_type] || 'Text'}</span><FollowBadge f={x.follow} /></div></td>
            <td className="px-3 py-3 whitespace-nowrap text-slate-700">{day(x.first_seen)}</td>
            <td className="px-3 py-3 whitespace-nowrap text-slate-700">{day(x.last_seen)}</td>
          </tr>))}</tbody>
      </table>
    </div>
  );
}

/** What state each backlink of a domain is in: label, colour of the bar and of the chip, and the group a filter button uses. */
const LINK_STATUS = {
  LIVE: ['Live', 'bg-emerald-500', 'bg-emerald-50 text-emerald-700', 'live'],
  RESTORED: ['Restored', 'bg-emerald-400', 'bg-emerald-50 text-emerald-700', 'live'],
  NEW: ['New', 'bg-sky-500', 'bg-sky-50 text-sky-700', 'new'],
  CHANGED: ['Changed', 'bg-amber-400', 'bg-amber-50 text-amber-800', 'live'],
  REDIRECTED_SOURCE: ['Redirected', 'bg-amber-300', 'bg-amber-50 text-amber-800', 'live'],
  BROKEN_TARGET: ['Broken target', 'bg-orange-500', 'bg-orange-50 text-orange-700', 'broken'],
  LOST_PENDING: ['Lost (checking)', 'bg-rose-300', 'bg-rose-50 text-rose-700', 'lost'],
  LOST_CONFIRMED: ['Lost', 'bg-rose-500', 'bg-rose-50 text-rose-700', 'lost'],
  SOURCE_UNAVAILABLE: ['Page unavailable', 'bg-violet-400', 'bg-violet-50 text-violet-700', 'unavailable'],
  UNKNOWN: ['Unknown', 'bg-slate-300', 'bg-slate-100 text-slate-600', 'unavailable'],
};
const STATUS_ORDER = ['LIVE', 'RESTORED', 'NEW', 'CHANGED', 'REDIRECTED_SOURCE', 'BROKEN_TARGET', 'LOST_PENDING', 'LOST_CONFIRMED', 'SOURCE_UNAVAILABLE', 'UNKNOWN'];
const STATUS_FILTERS = [['all', 'All domains'], ['live', 'With live links'], ['new', 'With new links'], ['broken', 'With broken target'], ['lost', 'With lost links'], ['unavailable', 'Page unavailable']];
const hasGroup = (x, g) => g === 'all' || Object.keys(x.statuses || {}).some(k => (LINK_STATUS[k] || LINK_STATUS.UNKNOWN)[3] === g);

function LinkStatus({ x }) {
  const st = x.statuses || {};
  const keys = STATUS_ORDER.filter(k => st[k]);
  if (!keys.length) return <span className="text-slate-300">—</span>;
  return (
    <div className="min-w-[210px]">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={keys.map(k => `${st[k]} ${LINK_STATUS[k][0]}`).join(', ')}>
        {keys.map(k => <span key={k} className={LINK_STATUS[k][1]} style={{ width: `${(100 * st[k]) / Math.max(1, x.links)}%` }} />)}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {keys.map(k => <span key={k} title={`${st[k]} link${st[k] === 1 ? '' : 's'}: ${LINK_STATUS[k][0]}`} className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-11 font-medium ${LINK_STATUS[k][2]}`}><b className="tabular-nums">{st[k]}</b>{LINK_STATUS[k][0]}</span>)}
      </div>
    </div>
  );
}

function DomainsTable({ b, d, resetKey, site }) {
  const [sf, setSf] = useState('all'); // show only the domains that have links in this state
  const all = d.domains || NONE;
  const counts = Object.fromEntries(STATUS_FILTERS.map(([k]) => [k, all.filter(x => hasGroup(x, k)).length]));
  const { sorted, sort, onSort } = useSorted(all.filter(x => hasGroup(x, sf)), domainValue);
  const pg = usePager(sorted, { size: 25, resetKey });
  const [open, setOpen] = useState(() => new Set());
  const toggle = (dom) => setOpen(prev => { const n = new Set(prev); if (n.has(dom)) n.delete(dom); else n.add(dom); return n; });
  const csv = () => sorted.map(x => [x.domain, x.sample_url || '', num(x.metrics?.da), x.category?.label || '', num(x.links), num(x.live), num(x.lost), num(x.dofollow), num(x.nofollow), x.country || '', x.ip || '', (USEFUL[x.useful] || USEFUL.unscored)[0], x.first_seen || '', x.last_seen || '']);
  return (
    <>
      <div className="mb-2 flex flex-wrap items-center gap-1.5 px-3" role="group" aria-label="Filter the domains by the state of their links">
        {STATUS_FILTERS.filter(([k]) => k === 'all' || counts[k] > 0).map(([k, l]) => <button key={k} type="button" aria-pressed={sf === k} onClick={() => setSf(k)} className={`cursor-pointer rounded-full px-2.5 py-1 text-12.5 ring-1 ring-inset ${sf === k ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <b className="tabular-nums">{counts[k]}</b></button>)}
      </div>
      <CsvBar name={`referring-domains-${site}`} head={['Domain', 'Example linking page', 'AS', 'Category', 'All links', 'Live links', 'Lost links', 'Follow links', 'Other links', 'Country', 'IP', 'Useful?', 'First seen', 'Last seen']} rows={csv} tip={`Exports the ${sorted.length} domains shown`} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-13">
          <thead className="bg-slate-50 text-12 text-slate-500"><tr>
            <SortTh id="as" sort={sort} onSort={onSort} right first="desc" className={TC} tip={{ what: 'Our Authority Score of the linking site, 0 to 100 (its Domain Authority).', from: 'Moz (through Apify).' }}>AS</SortTh>
            <SortTh id="domain" sort={sort} onSort={onSort} className={TC}>Root Domain / Category</SortTh>
            <SortTh id="links" sort={sort} onSort={onSort} right first="desc" className={TC} tip={{ what: 'How many backlinks this site gives you in all (live and lost), and how many of the live ones are follow.' }}>Backlinks</SortTh>
            <SortTh id="lostn" sort={sort} onSort={onSort} first="desc" className={TC} tip={{ what: 'The state of each of its backlinks: live, new, broken target, lost, or the page could not be opened. The bar shows the share of each.' }}>Status of its links</SortTh>
            <SortTh id="country" sort={sort} onSort={onSort} className={TC} tip={{ what: 'The country from the site address ending (.in, .uk), and the address the site is hosted on (read from DNS).' }}>Country / IP</SortTh>
            <SortTh id="first" sort={sort} onSort={onSort} first="desc" className={TC}>First Seen</SortTh>
            <SortTh id="seen" sort={sort} onSort={onSort} first="desc" className={TC}>Last Seen</SortTh>
            <th className={`${TH} text-right`}>Actions</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pg.rows.map(x => {
              const isOpen = open.has(x.domain);
              const cc = TLD_CC[x.country];
              return (
                <React.Fragment key={x.domain}>
                  <tr className={`align-middle cursor-pointer ${isOpen ? 'bg-slate-50' : x.is_new ? 'bg-emerald-50/40 hover:bg-slate-50' : 'hover:bg-slate-50'}`} onClick={() => toggle(x.domain)} aria-expanded={isOpen}>
                    <td className="px-3 py-3 text-right whitespace-nowrap"><span className="inline-flex items-center gap-1 text-indigo-700 tabular-nums">{x.metrics?.da ?? x.crawler_rd?.domain_rating ?? '—'}{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</span></td>
                    <td className="px-3 py-3 min-w-[240px]">
                      <a href={x.sample_url} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="text-indigo-600 hover:underline font-medium inline-flex items-center gap-1">{x.domain}<ExternalLink size={12} /></a>{x.is_new ? <span title="First found in the last 7 days" className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-11 font-bold uppercase tracking-wide text-emerald-700">New site</span> : x.new_links > 0 ? <span title="Links from this site found in the last 7 days" className="ml-2 rounded-full bg-emerald-50 px-2 py-0.5 text-11 font-semibold text-emerald-700">+{x.new_links} new</span> : null}
                      <div className="flex items-center gap-2 text-12 text-slate-500">{x.category?.label}{x.referral_only && <span title="A directory, bookmarking site or submission platform: a place your site is listed, not a page that links to it. It counts as a referring domain only." className="rounded-full bg-slate-100 px-2 py-0.5 text-11 font-semibold text-slate-600">Referral only</span>}<Verdict u={x.useful} why={x.useful_why} />{x.lost > 0 && <span className="text-rose-600">{x.lost} lost</span>}</div></td>
                    <td className="px-3 py-3 text-right tabular-nums"><span className="font-semibold text-slate-900">{x.links ?? x.live}</span><span className="block text-11.5 text-slate-500">{x.live} live · {x.dofollow} follow</span>{x.crawler_rd && <span className="block text-11.5 text-sky-700" title={`Our crawler counts ${x.crawler_rd.backlinks} backlinks from this site (${x.crawler_rd.dofollow} follow), first seen ${day(x.crawler_rd.first_seen)}, last seen ${ago(x.crawler_rd.last_seen)}.`}>crawler: {x.crawler_rd.backlinks} · {x.crawler_rd.dofollow} follow</span>}{x.live > 0 && <span className="ml-auto mt-1 block h-1 w-14 rounded-full bg-slate-100" title={`${Math.round(100 * x.dofollow / x.live)}% follow`}><span className="block h-full rounded-full bg-emerald-400" style={{ width: `${100 * Math.min(x.dofollow, x.live) / x.live}%` }} /></span>}</td>
                    <td className="px-3 py-3"><LinkStatus x={x} /></td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700">{x.country ? <span className="block">{cc ? `${flagOf(cc)} ` : ''}{x.country}</span> : <span className="block text-slate-400">—</span>}<span className="block text-12 text-slate-500 tabular-nums">{x.ip || 'not resolved'}</span></td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-700">{day(x.first_seen)}</td>
                    <td className="px-3 py-3 whitespace-nowrap text-slate-500">{ago(x.last_seen)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap" onClick={e => e.stopPropagation()}><span className="inline-flex items-center gap-1">
                      <a href={x.sample_url} target="_blank" rel="noreferrer" title="Open a page of this site that links to you" aria-label={`Open ${x.domain}`} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-indigo-50 hover:text-indigo-700"><ExternalLink size={14} /></a>
                      <Link to={`/backlinks/links?q=${encodeURIComponent(x.domain)}`} title="Show its links in the Backlinks list" aria-label={`Show the links from ${x.domain}`} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 ring-1 ring-inset ring-slate-200 hover:bg-sky-50 hover:text-sky-700"><Link2 size={14} /></Link>
                    </span></td>
                  </tr>
                  {isOpen && <tr><td colSpan={8} className="p-0 border-l-2 border-indigo-200 bg-slate-50/50"><DomainPages b={b} site={x.domain} /></td></tr>}
                </React.Fragment>
              );
            })}
            {d.state === 'ok' && !d.domains.length && <Empty>No referring domains match.</Empty>}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="domains" />
    </>
  );
}


const DOMAIN_RANGES = [['91', 'Last 3 months'], ['182', 'Last 6 months'], ['365', 'Last 12 months'], ['0', 'All time']];
const dayShort = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const weekSpan = (iso) => { const e = new Date(`${iso}T00:00:00`); e.setDate(e.getDate() + 6); return `${dayShort(iso)} – ${dayShort(e.toISOString().slice(0, 10))}`; };
/** Does a referring domain belong to the bar that was clicked: first found in that week (New), or lost in it (every link gone, last seen in that week)? */
const inPickedWeek = (x, wk) => {
  const start = Date.parse(`${wk.week}T00:00:00Z`), end = start + 7 * 86400000;
  const at = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) && t >= start && t < end; };
  return wk.kind === 'new' ? at(x.first_seen) : x.live === 0 && at(x.last_seen);
};

/** New and lost referring domains, week by week: new ones above the line, lost ones below it. A bar lists those domains in the table below. */
function NewLostDomains({ b, picked, onPick }) {
  const [days, setDays] = useState('182');
  const [show, setShow] = useState({ new: true, lost: true });
  const r = useApi(`/businesses/${b.id}/backlink-hub/domains-series?days=${days}`);
  const weeks = r.data?.weeks || [];
  const data = weeks.map(w => ({ ...w, lostNeg: -w.lost, label: dayShort(w.week) }));
  const every = data.length > 14 ? Math.ceil(data.length / 13) - 1 : 0;
  const pick = (kind) => (row) => { if (row?.week && (kind === 'new' ? row.new : row.lost)) onPick(picked && picked.kind === kind && picked.week === row.week ? null : { kind, week: row.week }); };
  const dim = (kind, row) => (picked && !(picked.kind === kind && picked.week === row.week) ? 0.35 : 1);
  const tip = ({ active, payload }) => { if (!active || !payload?.length) return null; const w = payload[0].payload; return <div className="rounded-lg bg-white px-3 py-2 text-12.5 shadow-lg ring-1 ring-slate-200"><div className="font-semibold text-slate-900">{weekSpan(w.week)}</div><div className="text-indigo-700">{w.new} new</div><div className="text-red-500">{w.lost} lost</div><div className="mt-1 text-11.5 text-slate-500">Click a bar to list these domains</div></div>; };
  return (
    <Card title="New and Lost Referring Domains" range={<Select value={days} onChange={e => setDays(e.target.value)} aria-label="Range of the new and lost domains chart" className="h-7 min-w-[130px] rounded-md bg-white px-2 text-12 font-medium text-slate-700 ring-1 ring-inset ring-slate-300 cursor-pointer text-left">{DOMAIN_RANGES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}>
      <div className="flex items-center gap-5 text-14 text-slate-800">
        {[['new', 'New', '#6366f1'], ['lost', 'Lost', '#f87171']].map(([k, l, c]) => <label key={k} className="inline-flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={show[k]} onChange={e => setShow(p => ({ ...p, [k]: e.target.checked }))} className="h-4 w-4 cursor-pointer rounded" style={{ accentColor: c }} />{l}</label>)}
        {r.data && <span className="ml-auto text-12.5 text-slate-500">{r.data.total_new} new, {r.data.total_lost} lost in this range</span>}
      </div>
      {!r.data && !r.error ? <div className="h-56 animate-pulse rounded bg-slate-50" role="status" aria-label="Loading the chart" /> : r.error ? <ErrorNote>{r.error.message}</ErrorNote> : (
        <div className="mt-2 h-56" role="img" aria-label="New and lost referring domains by week">
          <ResponsiveContainer width="100%" height="100%"><BarChart data={data} stackOffset="sign" margin={{ top: 8, right: 8, bottom: 0, left: -10 }}>
            <CartesianGrid stroke="#eef2f7" vertical={false} /><XAxis dataKey="label" tick={{ fontSize: 12 }} interval={every} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 12 }} tickFormatter={(v) => Math.abs(v)} />
            <RTooltip content={tip} cursor={{ fill: 'rgba(99,102,241,0.06)' }} /><ReferenceLine y={0} stroke="#cbd5e1" />
            {show.new && <Bar dataKey="new" name="New" stackId="w" fill="#6366f1" cursor="pointer" onClick={pick('new')}>{data.map(w => <Cell key={w.week} fillOpacity={dim('new', w)} />)}</Bar>}
            {show.lost && <Bar dataKey="lostNeg" name="Lost" stackId="w" fill="#f87171" cursor="pointer" onClick={pick('lost')}>{data.map(w => <Cell key={w.week} fillOpacity={dim('lost', w)} />)}</Bar>}</BarChart></ResponsiveContainer>
        </div>)}
    </Card>
  );
}

export function Domains({ b }) {
  const [f, setF] = useState({ sort: 'links', verdict: '' });
  const [params] = useSearchParams(); // the overview's cards and charts open this list already filtered
  const [status, setStatus] = useState(params.get('status') || 'all'); // all | live | new | lost
  const [follow, setFollow] = useState(params.get('follow') || 'all'); // all | follow | nofollow (sites with no follow link at all)
  const [refOnly, setRefOnly] = useState(params.get('ref') === '1'); // only the directories, bookmarking sites and submission platforms
  const [cat, setCat] = useState(params.get('cat') || ''), [daRange, setDaRange] = useState(params.get('da') || ''), [month, setMonth] = useState(params.get('month') || '');
  const [q, setQ] = useState(params.get('q') || '');
  const [wk, setWk] = useState(null); // a bar of the chart: { kind: 'new' | 'lost', week }
  const dq = useDebounced(q);
  const r = useList(b, 'domains', { ...f, q: dq, limit: 3000 }); // every referring domain, not only the first 100
  const d0 = r.data;
  const d = useMemo(() => {
    if (!d0) return d0;
    const cut = Date.now() - 30 * 86400000;
    const [lo, hi] = daRange ? daRange.split('-').map(Number) : [null, null];
    const keep = (x) => (!refOnly || x.referral_only) && (!cat || x.category?.label === cat) && (!daRange || (x.metrics?.da != null && x.metrics.da >= lo && x.metrics.da <= hi)) && (!month || (x.first_seen || '').startsWith(month)) && (!wk || inPickedWeek(x, wk))
      && (status === 'live' ? x.live > 0 : status === 'lost' ? x.lost > 0 : status === 'new' ? !!x.first_seen && Date.parse(x.first_seen) >= cut : true)
      && (follow === 'follow' ? x.dofollow > 0 : follow === 'nofollow' ? x.dofollow === 0 : true);
    return { ...d0, domains: (d0.domains || []).filter(keep) };
  }, [d0, status, follow, cat, daRange, month, wk, refOnly]);
  const [busyScores, errScores, runScores] = useAction();
  const [toastS, toastSNode] = useToast();
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={6} />;
  const sc = d.scores || {};
  const getScores = () => runScores('scores', async () => { const x = await api(`/businesses/${b.id}/backlink-hub/metrics/refresh`, { method: 'POST' }); toastS(x.message); r.reload(true); });
  return (
    <div className="space-y-4">
      {(() => {
        const all = d0.domains || [];
        const cut = Date.now() - 30 * 86400000;
        const live = all.filter(x => x.live > 0).length, lost = all.filter(x => x.lost > 0).length, fresh = all.filter(x => x.first_seen && Date.parse(x.first_seen) >= cut).length;
        const follow = all.filter(x => x.dofollow > 0).length, links = all.reduce((n, x) => n + (x.live || 0), 0);
        const das = all.map(x => x.metrics?.da).filter(v => v != null);
        const avg = das.length ? Math.round(das.reduce((a, c) => a + c, 0) / das.length) : null;
        const strong = das.filter(v => v >= 40).length;
        const tog = (k) => setStatus(status === k ? 'all' : k);
        return <Tiles cols="lg:grid-cols-6" items={[
          { label: 'Referring domains', value: all.length, sub: `${links.toLocaleString('en-US')} live backlinks`, onClick: () => { setStatus('all'); setFollow('all'); }, active: status === 'all' && follow === 'all', hint: 'Show every referring domain' },
          { label: 'Active', value: live, sub: all.length ? `${Math.round(100 * live / all.length)}% still link to you` : '', onClick: () => tog('live'), active: status === 'live', tone: 'text-emerald-600', bar: all.length ? 100 * live / all.length : 0, barColor: '#10b981' },
          { label: 'New, last 30 days', value: fresh, sub: 'First found this month', onClick: () => tog('new'), active: status === 'new', tone: 'text-indigo-600' },
          { label: 'Lost', value: lost, sub: lost ? 'Some links are gone' : 'No link lost', onClick: () => tog('lost'), active: status === 'lost', tone: 'text-red-600' },
          { label: 'With a follow link', value: follow, sub: all.length ? `${Math.round(100 * follow / all.length)}% of the sites` : '', onClick: () => setFollow(follow === 'all' ? 'all' : (follow === 'follow' ? 'all' : 'follow')), active: follow === 'follow', bar: all.length ? 100 * follow / all.length : 0, barColor: '#38bdf8' },
          { label: 'Average Authority', value: avg ?? '—', sub: das.length ? `${strong} of ${das.length} rated sites are 40+` : 'No Authority Score yet', tone: avg != null && avg >= 40 ? 'text-emerald-600' : 'text-slate-900' },
        ]} />;
      })()}
      <NewLostDomains b={b} picked={wk} onPick={setWk} />
      <Card pad={false}>
        {sc.configured && (
          <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-3 text-13">
            <Button size="sm" variant={sc.missing ? 'primary' : undefined} icon={RefreshCw} busy={busyScores === 'scores'} onClick={getScores}>{sc.missing ? `Get DA, PA and Spam for ${sc.missing} site${sc.missing === 1 ? '' : 's'}` : 'Refresh DA, PA and Spam'}</Button>
            <span className="text-slate-500">{sc.sites - sc.missing - sc.no_data} of {sc.sites} linking sites have figures. From {sc.source}: DA is the site's rank, PA its home page's rank (0-100), Spam is the spam score (lower is better).</span>
            <ErrorNote>{errScores}</ErrorNote>
          </div>)}
        {toastSNode}
        <Filters q={q} setQ={setQ}>
          <span className="inline-flex rounded-lg ring-1 ring-inset ring-slate-300 overflow-hidden" role="group" aria-label="Status">{[['all', 'All'], ['live', 'Active'], ['new', 'New'], ['lost', 'Lost']].map(([k, l], n) => <button key={k} type="button" aria-pressed={status === k} onClick={() => setStatus(k)} className={`h-8 px-3 text-13 cursor-pointer ${n ? 'border-l border-slate-300' : ''} ${status === k ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{l}</button>)}</span>
          <span className="inline-flex rounded-lg ring-1 ring-inset ring-slate-300 overflow-hidden" role="group" aria-label="Follow type">{[['all', 'All'], ['follow', 'Follow'], ['nofollow', 'Nofollow']].map(([k, l], n) => <button key={k} type="button" aria-pressed={follow === k} onClick={() => setFollow(k)} className={`h-8 px-3 text-13 cursor-pointer ${n ? 'border-l border-slate-300' : ''} ${follow === k ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{l}</button>)}</span>
          <button type="button" aria-pressed={refOnly} onClick={() => setRefOnly(v => !v)} title="Directories, bookmarking sites and submission platforms: referring domains that are not backlinks" className={`h-8 rounded-lg px-3 text-13 cursor-pointer ring-1 ring-inset ${refOnly ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>Referral only</button>
          {[[cat, 'Category', () => setCat('')], [daRange, 'Authority Score', () => setDaRange('')], [month, 'First seen', () => setMonth('')], [wk ? weekSpan(wk.week) : '', wk?.kind === 'lost' ? 'Lost' : 'First seen', () => setWk(null)]].filter(([v]) => v).map(([v, name, off]) => (
            <span key={name} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-indigo-50 pl-3 pr-1.5 text-13 font-semibold text-indigo-800 ring-1 ring-inset ring-indigo-200">{name}: {name === 'Authority Score' ? v.replace('-', ' to ') : v}
              <button type="button" aria-label={`Remove the ${name} filter`} onClick={off} className="grid h-5 w-5 place-items-center rounded text-indigo-600 hover:bg-indigo-100 cursor-pointer">&times;</button></span>))}
          {(refOnly || cat || daRange || month || wk || status !== 'all' || follow !== 'all' || f.verdict || q) && <button type="button" onClick={() => { setRefOnly(false); setCat(''); setDaRange(''); setMonth(''); setWk(null); setStatus('all'); setFollow('all'); setF({ ...f, verdict: '' }); setQ(''); }} className="text-13 font-semibold text-indigo-700 hover:underline cursor-pointer">Clear filters</button>}
          <Select value={f.verdict} onChange={e => setF({ ...f, verdict: e.target.value })} className={sel} aria-label="Useful"><option value="">Useful or not</option>{Object.entries(USEFUL).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</Select>
          <Select value={f.sort} onChange={e => setF({ ...f, sort: e.target.value })} className={sel} aria-label="Sort"><option value="links">Most links</option><option value="da">Highest DA</option><option value="risk">Highest risk</option><option value="recent">Newest</option><option value="domain">A to Z</option></Select>
        </Filters>
        <DomainsTable b={b} d={d} resetKey={`${JSON.stringify(f)}|${dq}|${status}|${follow}|${cat}|${daRange}|${month}|${wk ? wk.kind + wk.week : ''}`} site={siteName(b)} />
      </Card>
    </div>
  );
}

const WORK = { new: ['To do', 'gray'], planned: ['Planned', 'blue'], contacted: ['Contacted', 'amber'], live: ['Got the link', 'green'], skipped: ['Skipped', 'gray'] };
const EFFORT = { low: ['Easy', 'green'], medium: ['Some work', 'amber'], high: ['Hard', 'red'] };
const STAGES = [['todo', 'To do'], ['progress', 'In progress'], ['done', 'Got the link'], ['skipped', 'Skipped']];
const stageOf = (st) => (st === 'contacted' ? 'progress' : st === 'live' ? 'done' : st === 'skipped' ? 'skipped' : 'todo');

/** Write, address, send and track the pitch email for one place. Sending only happens when the button is pressed. */
const PURPOSES = [['submit_link', 'Post my link for me'], ['guest_post', 'Guest article'], ['listing', 'Add me to your list'], ['mention', 'Link my mention']];

function EmailPanel({ b, item, message, onChanged }) {
  const base = `/businesses/${b.id}/backlink-hub`;
  const plan = useApi(`${base}/plan`);
  const row = (plan.data?.items || []).find(x => x.domain === item.domain);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState(`Link request from ${b.name || 'our business'}`);
  const [body, setBody] = useState(message || '');
  const [found, setFound] = useState(null);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [asks, setAsks] = useState(false);
  const [link, setLink] = useState({ url: b.website || '', title: b.name || '', description: '' });
  const [posted, setPosted] = useState('');
  const [checked, setChecked] = useState(null);
  useEffect(() => { setBody(message || ''); }, [message]);
  useEffect(() => { if (row?.published_url && !posted) setPosted(row.published_url); }, [row?.published_url]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (row?.contact_email && !to) setTo(row.contact_email); }, [row?.contact_email]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (item.email && !to) setTo(item.email); }, [item.email]); // eslint-disable-line react-hooks/exhaustive-deps
  const find = (refresh = false) => run('find', async () => { const r = await api(`${base}/outreach/contacts`, { method: 'POST', body: { domain: item.domain, refresh } }); setFound(r); if (r.contacts[0] && (refresh || !to)) setTo(r.contacts[0].email); });
  useEffect(() => { // addresses found before are kept: show them at once, no search
    let live = true;
    api(`${base}/outreach/contacts`, { method: 'POST', body: { domain: item.domain, cached_only: true } }).then(r => { if (live && r.contacts?.length) { setFound(r); setTo(t => t || r.contacts[0].email); } }).catch(() => {});
    return () => { live = false; };
  }, [item.domain]); // eslint-disable-line react-hooks/exhaustive-deps
  const [kind, setKind] = useState('submit_link');
  const draft = () => run('draft', async () => { const r = await api(`${base}/outreach/generate`, { method: 'POST', body: { domain: item.domain, kind, ...link, about: item.name || '' } }); setSubject(r.subject); setBody(r.body); });
  const check = () => run('check', async () => { const r = await api(`${base}/outreach/check-link`, { method: 'POST', body: { domain: item.domain, url: posted.trim() } }); setChecked(r.result); plan.reload(true); onChanged?.(); });
  const left = /\[add/i.test(body) || /\[add/i.test(subject);
  const send = () => {
    if (!window.confirm(`Send this email to ${to}?\n\nIt goes from your platform mail account and replies come to ${b.contact_email || 'that account'}.`)) return;
    run('send', async () => { await api(`${base}/outreach/send`, { method: 'POST', body: { domain: item.domain, to, subject, body, name: item.name, source: item.source || 'competitor' } }); plan.reload(true); toast(`Email sent to ${to}`); onChanged?.(); });
  };
  const replied = (v) => run('replied', async () => { await api(`${base}/outreach/replied`, { method: 'POST', body: { domain: item.domain, replied: v } }); plan.reload(true); onChanged?.(); });
  const inp = 'h-9 px-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none w-full';
  return (
    <section className="rounded-lg ring-1 ring-inset ring-slate-200 p-3 grid gap-2.5">
      <h4 className="text-12 font-semibold uppercase tracking-wide text-slate-500">Email this site</h4>
      {row?.emailed_at && (
        <p className={`rounded-lg px-3 py-2 text-12.5 ${row.replied_at ? 'bg-emerald-50 text-emerald-800' : row.follow_up_due ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-700'}`}>
          Sent {row.email_count > 1 ? `${row.email_count} times, last ` : ''}on {fmtDate(row.emailed_at)} to <b>{row.contact_email}</b>.{' '}
          {row.replied_at ? `They replied on ${fmtDate(row.replied_at)}.` : row.follow_up_due ? 'No reply for over a week: send a short follow-up.' : 'No reply yet.'}{' '}
          <button type="button" onClick={() => replied(!row.replied_at)} className="font-semibold underline cursor-pointer">{row.replied_at ? 'Not replied' : 'They replied'}</button>
        </p>
      )}
      <div className="flex gap-2"><input value={to} onChange={e => setTo(e.target.value)} placeholder="Their email address" aria-label="To" className={inp} />
        <Button size="sm" icon={Search} busy={busy === 'find'} onClick={() => find(!!found?.contacts?.length)}>{found?.contacts?.length ? 'Search again' : 'Find email'}</Button></div>
      {found && (found.contacts.length ? (
        <div className="flex flex-wrap items-center gap-1.5 text-12"><span className="text-slate-500">Published on the site:</span>
          {found.contacts.map(c => <button key={c.email} type="button" onClick={() => setTo(c.email)} title={`${c.how} on ${c.page}`} className={`rounded-full px-2.5 py-1 ring-1 ring-inset cursor-pointer ${to === c.email ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{c.email}</button>)}</div>
      ) : <p className="text-12.5 text-amber-800">{found.note}</p>)}
      <div className="flex flex-wrap items-center gap-2 text-12.5"><span className="text-slate-500">This platform posts links for you?</span>
        <button type="button" onClick={() => setAsks(v => !v)} className="font-semibold text-indigo-600 hover:underline cursor-pointer">{asks ? 'Hide' : 'Write the email for me'}</button></div>
      {asks && (
        <div className="grid gap-2 rounded-lg bg-slate-50 p-2.5">
          <div className="flex flex-wrap gap-1.5">{PURPOSES.map(([k, l]) => <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-8 px-3 rounded-full text-12 font-semibold cursor-pointer ring-1 ring-inset ${kind === k ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l}</button>)}</div>
          <input value={link.url} onChange={e => setLink({ ...link, url: e.target.value })} placeholder="Your page to link to" aria-label="Your link" className={inp} />
          <input value={link.title} onChange={e => setLink({ ...link, title: e.target.value })} placeholder="Title they should show" aria-label="Title" className={inp} maxLength={160} />
          <input value={link.description} onChange={e => setLink({ ...link, description: e.target.value })} placeholder="One or two lines about it (optional)" aria-label="Description" className={inp} maxLength={600} />
          <div><Button size="sm" icon={Sparkles} busy={busy === 'draft'} disabled={!link.url.trim()} onClick={draft}>Write the email</Button><span className="ml-2 text-11.5 text-slate-400">Written by AI when it is set up, from a template otherwise. You edit it before sending.</span></div>
        </div>
      )}
      <input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} aria-label="Subject" className={inp} />
      <textarea value={body} onChange={e => setBody(e.target.value)} rows={8} maxLength={5000} aria-label="Message" className="px-3 py-2 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none w-full" />
      {left && <p className="text-12 text-amber-700">Fill in the [add ...] parts before sending.</p>}
      <ErrorNote>{error}</ErrorNote>
      <div className="flex items-center gap-3"><Button size="sm" variant="primary" icon={Send} busy={busy === 'send'} disabled={!to.includes('@') || left || body.trim().length < 30} onClick={send}>{row?.emailed_at ? 'Send again' : 'Send email'}</Button>
        <span className="text-11.5 text-slate-400">Nothing is sent until you press this. Keep it honest and personal: no payment or link swaps.</span></div>
      {row?.emailed_at && (
        <div className="border-t border-slate-100 pt-2.5 grid gap-2">
          <h4 className="text-12 font-semibold uppercase tracking-wide text-slate-500">After they post it</h4>
          <div className="flex gap-2"><input value={posted} onChange={e => setPosted(e.target.value)} placeholder={`Address of the page on ${item.domain} that has your link`} aria-label="Page with your link" className={inp} />
            <Button size="sm" icon={Search} busy={busy === 'check'} disabled={posted.trim().length < 8} onClick={check}>Check the link</Button></div>
          {(checked || row.link_checked_at) && (() => {
            const f = checked ? checked.found : row.link_found; const rel = checked ? checked.rel : row.link_rel; return f
              ? <p className="rounded-lg bg-emerald-50 text-emerald-800 px-3 py-2 text-12.5">Your link is there{rel && rel !== 'dofollow' ? ` (rel: ${rel}: it passes little ranking value)` : ' and it is followed'}. Marked as “Got the link”.</p>
              : <p className="rounded-lg bg-amber-50 text-amber-800 px-3 py-2 text-12.5">{checked?.note || 'Your link was not on the page the last time we looked.'} Reply to them politely or check again later.</p>;
          })()}
        </div>
      )}
      {toastNode}
    </section>
  );
}

export function AdviceModal({ b, item, onClose, onChanged }) {
  const [adv, setAdv] = useState(null);
  const [note, setNote] = useState(item?.note || '');
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const base = `/businesses/${b.id}/backlink-hub`;
  const load = (refresh = false) => run('advice', async () => { setAdv(await api(`${base}/advice`, { method: 'POST', body: { domain: item.domain, refresh } })); });
  useEffect(() => { if (item) { setAdv(null); setNote(item.note || ''); load(false); } }, [item?.domain]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!item) return null;
  const mark = (status) => run('mark', async () => { await api(`${base}/plan`, { method: 'POST', body: { domain: item.domain, status, note, source: item.source || 'competitor', name: item.name } }); toast(`Marked: ${WORK[status][0]}`); onChanged(); });
  const [el, et] = EFFORT[adv?.effort] || EFFORT.medium;
  return (
    <Modal open title={item.name || item.domain} onClose={onClose} width="max-w-2xl"
      footer={<div className="flex flex-wrap items-center gap-2 w-full">
        <Button size="sm" busy={busy === 'mark'} onClick={() => mark('planned')}>Add to my plan</Button>
        <Button size="sm" busy={busy === 'mark'} onClick={() => mark('contacted')}>I contacted them</Button>
        <Button size="sm" variant="primary" busy={busy === 'mark'} onClick={() => mark('live')}>I got the link</Button>
        <Button size="sm" busy={busy === 'mark'} onClick={() => mark('skipped')}>Not for us</Button>
        <Button size="sm" className="ml-auto" onClick={onClose}>Close</Button>
      </div>}>
      <div className="grid gap-4 text-13">
        <a href={`https://${item.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline w-fit">{item.domain}<ExternalLink size={12} /></a>
        <ErrorNote>{error}</ErrorNote>
        {!adv && !error && <SkList rows={3} />}
        {adv && (
          <>
            <div className="flex flex-wrap items-center gap-2"><span className="text-slate-700">{adv.what_it_is}</span><Badge tone={et}>{el}</Badge><Badge tone={adv.method === 'ai' ? 'blue' : 'gray'}>{adv.method === 'ai' ? 'Advice by AI' : 'Standard advice'}</Badge></div>
            <section><h4 className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">What you get from a link here</h4><ul className="grid gap-1 list-disc pl-5 text-slate-700">{adv.what_you_get.map((x, i) => <li key={i}>{x}</li>)}</ul></section>
            <section><h4 className="text-12 font-semibold uppercase tracking-wide text-slate-500 mb-1.5">How to get it</h4><ol className="grid gap-1 list-decimal pl-5 text-slate-700">{adv.steps.map((x, i) => <li key={i}>{x}</li>)}</ol></section>
            <EmailPanel b={b} item={item} message={adv.message} onChanged={onChanged} />
            {adv.caution && <p className="rounded-lg bg-amber-50 text-amber-800 px-3 py-2 text-12.5">{adv.caution}</p>}
            <label className="grid gap-1"><span className="text-12 font-semibold text-slate-500">Your note (who you contacted, when)</span><input value={note} onChange={e => setNote(e.target.value)} maxLength={500} className="h-9 px-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none" /></label>
            <button type="button" onClick={() => load(true)} className="text-12 text-slate-500 hover:underline w-fit cursor-pointer">Write the advice again</button>
          </>
        )}
      </div>
      {toastNode}
    </Modal>
  );
}

const aiValue = (p, k) => ({ site: p.name, kind: p.kind, why: p.why, how: p.how })[k];
function AiTable({ rows, busy, add, onOpen, site }) {
  const { sorted, sort, onSort } = useSorted(rows, aiValue);
  const pg = usePager(sorted, { size: 10 });
  return (
    <>
      <CsvBar pad="" name={`link-places-suggested-${site}`} head={['Site', 'Domain', 'Kind', 'You get', 'First step']} rows={() => sorted.map(p => [p.name, p.domain, p.kind, p.why, p.how])} tip={`Exports all ${sorted.length} suggested places`} />
      <div className="overflow-x-auto -mx-5">
        <table className="w-full min-w-[820px] text-13">
          <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr>
            <SortTh id="site" sort={sort} onSort={onSort} className={TC} tip={{ what: 'The website or listing site the AI suggests.', from: 'the AI, from what your business does and where it is.' }}>Site</SortTh>
            <SortTh id="kind" sort={sort} onSort={onSort} className={TC} tip={{ what: 'The kind of place: directory, news, community, partner and so on.' }}>Kind</SortTh>
            <SortTh id="why" sort={sort} onSort={onSort} className={TC} tip={{ what: 'What a link on this site gives you.', why: 'Pick the places with the most value for you.' }}>You get</SortTh>
            <SortTh id="how" sort={sort} onSort={onSort} className={TC} tip={{ what: 'The first thing to do to get the link.', why: 'Start here, then open the Guide for the full steps and a message.' }}>First step</SortTh>
            <th className={`${TH} text-right`}><Head right what="Add the site to your plan, open its Guide, or open the site." why="Suggestions are not checked: look at the site before you use it.">Actions</Head></th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pg.rows.map(p => (
              <tr key={p.domain} className="align-top hover:bg-slate-50">
                <td className="px-3 py-3 font-semibold text-slate-900 whitespace-nowrap">{p.name}<span className="block text-11.5 font-normal text-slate-400">{p.domain}</span></td>
                <td className="px-3 py-3"><Badge tone="gray">{p.kind}</Badge></td>
                <td className="px-3 py-3 max-w-[280px] text-slate-700">{p.why}</td>
                <td className="px-3 py-3 max-w-[280px] text-slate-600">{p.how}</td>
                <td className="px-3 py-3 text-right whitespace-nowrap"><span className="inline-flex gap-1.5">
                  <Act icon={Plus} tone="green" tip="Add to plan: put this site in your link plan." busy={busy === p.domain} onClick={() => add(p)} />
                  <Act icon={BookOpen} tone="violet" tip="Guide: how to get the link, with a draft message." onClick={() => onOpen({ domain: p.domain, name: p.name, source: 'ai' })} />
                  <OpenAct url={`https://${p.domain}`} tip="Open: show the site in a new tab." />
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="-mx-5"><Pager p={pg} label="sites" /></div>
    </>
  );
}

const AVATAR = ['bg-indigo-100 text-indigo-700', 'bg-emerald-100 text-emerald-700', 'bg-amber-100 text-amber-800', 'bg-sky-100 text-sky-700', 'bg-rose-100 text-rose-700', 'bg-violet-100 text-violet-700', 'bg-teal-100 text-teal-700'];
const Avatar = ({ name, domain }) => <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-14 font-bold ${AVATAR[[...String(domain)].reduce((a, c) => a + c.charCodeAt(0), 0) % AVATAR.length]}`} aria-hidden="true">{String(name || domain).charAt(0).toUpperCase()}</span>;

/** The platforms where the business can publish (blogs, articles, portfolios, communities, newsletters) and earn a link: the SEO priorities first, grouped, with a Save that puts one in the link plan. */
function PublishPlatforms({ b, r, onChanged, onOpen, type = 'self' }) {
  const base = `/businesses/${b.id}/backlink-hub`;
  const pl = useApi(`${base}/plan`); // the same plan as the rest of Link Opportunities: status, confirmed links and emails
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [group, setGroup] = useState(-1);
  const [onlyTop, setOnlyTop] = useState(false);
  const [q, setQ] = useState('');
  const d = r.data;
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={3} />;
  const planMap = Object.fromEntries((pl.data?.items || []).map(x => [x.domain, x]));
  const needle = q.trim().toLowerCase();
  const editor = type === 'editor'; // editors and directories: a person must say yes, so the work continues in Outreach
  const rows = d.items.filter(i => Boolean(i.outreach) === editor && (group < 0 || i.group === group) && (!onlyTop || i.priority || editor) && (!needle || `${i.name} ${i.domain}`.toLowerCase().includes(needle)));
  const save = (i) => run(i.domain, async () => { await api(`${base}/plan`, { method: 'POST', body: { domain: i.domain, status: 'planned', source: 'manual', name: i.name } }); r.reload(true); pl.reload(true); if (onChanged) onChanged(); toast(`${i.name} is in your link plan`); });
  const setStatus = (i, status) => run(i.domain, async () => { await api(`${base}/plan`, { method: 'POST', body: { domain: i.domain, status, source: 'manual', name: i.name } }); r.reload(true); pl.reload(true); if (onChanged) onChanged(); });
  const pill = (on) => `h-7 px-2.5 rounded-full text-12 font-semibold cursor-pointer ring-1 ring-inset ${on ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`;
  return (
    <Card title={editor ? "Editors and directories: you need a yes" : "Platforms you publish on yourself"} subtitle={editor ? "You send a pitch or a submission and wait for an answer. Add one to Outreach and it is tracked there: email, reply, link found." : "You make an account and post your own article or profile. No email needed. Most links are nofollow, so they build brand, indexing and traffic more than ranking."} pad={false}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-4 py-2.5">
        <button type="button" className={pill(group < 0)} onClick={() => setGroup(-1)}>All groups</button>
        {d.groups.map((g, i) => <button key={g.title} type="button" className={pill(group === i)} title={g.about} onClick={() => setGroup(group === i ? -1 : i)}>{i + 1}. {g.title.replace(' Platforms', '')}</button>)}
        {!editor && <span className="ml-2 inline-flex rounded-full bg-slate-100 p-0.5" role="group" aria-label="Which platforms">{[[false, `All ${d.items.filter(i => !i.outreach).length}`], [true, `SEO priority ${d.items.filter(i => !i.outreach && i.priority).length}`]].map(([v, l]) => <button key={String(v)} type="button" aria-pressed={onlyTop === v} onClick={() => setOnlyTop(v)} className={`h-6 cursor-pointer rounded-full px-2.5 text-12 font-semibold ${onlyTop === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{l}</button>)}</span>}
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search platforms" className="ml-auto h-7 w-40 rounded-lg px-3 text-12.5 ring-1 ring-inset ring-slate-300 outline-none focus:ring-2 focus:ring-indigo-500" />
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-13">
        <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-2 text-left font-semibold">Platform</th><th className="px-3 py-2 text-left font-semibold">What a link there gives</th><th className="px-3 py-2 text-left font-semibold">Group</th><th className="px-3 py-2 text-right font-semibold">Action</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{rows.map(i => (
          <tr key={i.domain} className="align-top hover:bg-slate-50">
            <td className="px-4 py-2.5"><div className="flex items-start gap-2.5"><Avatar name={i.name} domain={i.domain} /><div className="min-w-0"><div className="flex flex-wrap items-center gap-1.5"><a href={i.url} target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline">{i.name}</a>{i.priority && <Badge tone="green">SEO priority</Badge>}{i.price && <Badge tone={i.price === 'paid' ? 'amber' : 'gray'}>{i.price === 'free' ? 'Free' : i.price === 'free plan' ? 'Free plan' : 'Paid'}</Badge>}</div><div className="text-11.5 text-slate-400">{i.domain}</div></div></div></td>
            <td className="px-3 py-2.5 text-12.5 leading-snug text-slate-600">{i.why}</td>
            <td className="px-3 py-2.5 text-12 text-slate-500">{d.groups[i.group]?.title.replace(' Platforms', '')}</td>
            <td className="px-3 py-2.5 text-right"><div className="flex flex-col items-end gap-1.5">
              {(() => { const m = planMap[i.domain]; return (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <a href={i.url} target="_blank" rel="noreferrer" title={editor ? 'Open the page where you submit or pitch' : 'Open the page where you create your post or account'} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-2.5 text-12.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-300 hover:bg-indigo-50"><ExternalLink size={13} />{editor ? 'Submit page' : 'Post here'}</a>
                    <Button size="sm" icon={BookOpen} onClick={() => onOpen && onOpen({ domain: i.domain, name: i.name, source: 'manual', note: m?.note })}>Guide</Button>
                    {!m && <Button size="sm" icon={Plus} busy={busy === i.domain} onClick={() => save(i)}>{editor ? 'Add to Outreach' : 'Add to plan'}</Button>}
                  </span>
                  {m && <Select value={m.status} onChange={e => setStatus(i, e.target.value)} className="h-8 text-13 min-w-[130px]" aria-label={`Status of ${i.name}`} disabled={busy === i.domain}><option value="planned">Planned</option><option value="contacted">Contacted</option><option value="live">Got the link</option><option value="skipped">Skipped</option></Select>}
                  {m && editor && <Link to="/off-page-seo/outreach" className="text-11.5 font-semibold text-indigo-600 hover:underline">Continue in Outreach</Link>}
                  {m && <span className="text-11.5 text-slate-500">{m.confirmed ? <span className="font-semibold text-emerald-700">Link confirmed by the crawler</span> : m.emailed_at ? (m.replied_at ? 'Replied' : m.follow_up_due ? 'Follow up due' : 'Email sent') : 'No email sent yet'}</span>}
                </>); })()}
            </div></td>
          </tr>))}
          {!rows.length && <tr><td colSpan={4} className="px-4 py-8 text-center text-13 text-slate-500">No platform matches these filters.</td></tr>}</tbody>
      </table></div>
      {toastNode}
    </Card>
  );
}

function AiPlatforms({ b, onOpen, onChanged }) {
  const [res, setRes] = useState(null);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const base = `/businesses/${b.id}/backlink-hub`;
  const ask = () => run('ask', async () => setRes(await api(`${base}/platforms/suggest`, { method: 'POST' })));
  const add = (p) => run(p.domain, async () => { await api(`${base}/plan`, { method: 'POST', body: { domain: p.domain, status: 'planned', source: 'ai', name: p.name } }); setRes(r => ({ ...r, platforms: r.platforms.filter(x => x.domain !== p.domain) })); toast(`${p.name} added to your plan`); onChanged(); });
  return (
    <Card title="More places to get links, chosen by AI for your business" subtitle="Not only where competitors are: sites that fit what you do and where you are. Suggestions, to be checked before you use them."
      action={<Button size="sm" variant="primary" icon={Sparkles} busy={busy === 'ask'} onClick={ask}>{res ? 'Suggest again' : 'Suggest places'}</Button>}>
      <ErrorNote>{error}</ErrorNote>
      {!res && <p className="text-13 text-slate-500">Press “Suggest places” and the AI lists sites that suit this business, what a link there gives you, and the first step.</p>}
      {res?.state === 'no_ai' && <p className="text-13 text-amber-800">{res.message}</p>}
      {res?.state === 'error' && <p className="text-13 text-amber-800">{res.message}</p>}
      {res?.state === 'ok' && (res.platforms.length === 0 ? <p className="text-13 text-slate-500">Nothing new to suggest right now.</p> : (
        <AiTable rows={res.platforms} busy={busy} add={add} onOpen={onOpen} site={siteName(b)} />
      ))}
      {res?.note && <p className="text-11.5 text-slate-400 mt-3">{res.note}</p>}
      {toastNode}
    </Card>
  );
}

/** Write one email per chosen platform, let the owner read and fix each, then send them from the system. */
function BulkModal({ b, platforms, onClose, onSent }) {
  const base = `/businesses/${b.id}/backlink-hub`;
  const [kind, setKind] = useState('submit_link');
  const [drafts, setDrafts] = useState(null);
  const [results, setResults] = useState(null);
  const [busy, error, run] = useAction();
  const write = () => run('write', async () => {
    const out = [];
    for (const p of platforms) {
      const r = await api(`${base}/outreach/generate`, { method: 'POST', body: { domain: p.domain, kind, url: b.website || '', title: b.name || '', description: '', about: p.title || '' } });
      out.push({ domain: p.domain, name: p.title || p.domain, to: p.emails[0]?.email || '', subject: r.subject, body: r.body, include: true });
    }
    setDrafts(out); setResults(null);
  });
  useEffect(() => { write(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (i, patch) => setDrafts(d => d.map((x, k) => (k === i ? { ...x, ...patch } : x)));
  const ready = (drafts || []).filter(x => x.include && x.to.includes('@') && !/\[add/i.test(x.body));
  const send = () => {
    if (!window.confirm(`Send ${ready.length} email${ready.length === 1 ? '' : 's'}? Each goes to its own platform from your platform mail account.`)) return;
    run('send', async () => { const r = await api(`${base}/outreach/send-many`, { method: 'POST', body: { items: ready.map(x => ({ domain: x.domain, to: x.to, subject: x.subject, body: x.body, name: x.name, source: 'manual' })) } }); setResults(r.results); onSent(); });
  };
  const inp = 'h-9 px-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none w-full';
  const res = (d) => (results || []).find(r => r.domain === d);
  return (
    <Modal open title={`Email ${platforms.length} platform${platforms.length === 1 ? '' : 's'}`} onClose={onClose} width="max-w-3xl"
      footer={<div className="flex items-center gap-2 w-full"><span className="text-12 text-slate-500">Read each email: nothing is sent until you press Send. At most 10 at a time.</span>
        <Button size="sm" className="ml-auto" onClick={onClose}>{results ? 'Done' : 'Close'}</Button>
        {!results && <Button size="sm" variant="primary" icon={Send} busy={busy === 'send'} disabled={!ready.length} onClick={send}>Send {ready.length} email{ready.length === 1 ? '' : 's'}</Button>}</div>}>
      <div className="grid gap-3 text-13">
        <div className="flex flex-wrap items-center gap-1.5"><span className="text-slate-500">Purpose:</span>{PURPOSES.map(([k, l]) => <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k} className={`h-8 px-3 rounded-full text-12 font-semibold cursor-pointer ring-1 ring-inset ${kind === k ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l}</button>)}
          <Button size="sm" icon={Sparkles} busy={busy === 'write'} onClick={write}>Write again</Button></div>
        <ErrorNote>{error}</ErrorNote>
        {!drafts && <SkList rows={3} />}
        {(drafts || []).map((x, i) => {
          const r = res(x.domain); return (
            <div key={x.domain} className={`rounded-lg ring-1 ring-inset p-3 grid gap-2 ${r ? (r.ok ? 'ring-emerald-300 bg-emerald-50/40' : 'ring-red-300 bg-red-50/40') : 'ring-slate-200'}`}>
              <div className="flex items-center gap-2"><input type="checkbox" checked={x.include} onChange={e => set(i, { include: e.target.checked })} aria-label={`Send to ${x.domain}`} disabled={!!results} />
                <span className="font-semibold text-slate-900">{x.domain}</span>{r && <Badge tone={r.ok ? 'green' : 'red'}>{r.ok ? 'Sent' : 'Not sent'}</Badge>}</div>
              {r && !r.ok && <p className="text-12.5 text-red-700">{r.error}</p>}
              {!results && (<>
                <input value={x.to} onChange={e => set(i, { to: e.target.value })} placeholder="Their email address" aria-label="To" className={inp} />
                <input value={x.subject} onChange={e => set(i, { subject: e.target.value })} aria-label="Subject" className={inp} maxLength={200} />
                <textarea value={x.body} onChange={e => set(i, { body: e.target.value })} rows={6} aria-label="Message" className="px-3 py-2 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none w-full" maxLength={5000} />
              </>)}
            </div>);
        })}
      </div>
    </Modal>
  );
}

const foundValue = (p, k) => ({ domain: p.domain, kinds: (p.kinds || []).join(', '), email: p.emails?.[0]?.email, plan: p.in_plan })[k];
function FoundTable({ rows, picked, setPicked, busy, take, site }) {
  const { sorted, sort, onSort } = useSorted(rows, foundValue);
  const pg = usePager(sorted, { size: 25 });
  return (
    <div className="border-b border-slate-100">
      <CsvBar name={`outreach-platforms-${site}`} head={['Platform', 'Page found', 'Title', 'Found by', 'Emails', 'In plan']} rows={() => sorted.map(p => [p.domain, p.page || '', p.title || '', (p.kinds || []).join(', '), (p.emails || []).map(e => e.email).join('; '), p.in_plan || ''])} tip={`Exports all ${sorted.length} platforms found`} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[900px] text-13">
          <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr>
            <th className={`${TH} w-8`}><span className="sr-only">Choose</span></th>
            <SortTh id="domain" sort={sort} onSort={onSort} className={TC} tip={{ what: 'A website the searches found.', from: 'Google results for your searches.' }}>Platform</SortTh>
            <SortTh id="kinds" sort={sort} onSort={onSort} className={TC} tip={{ what: 'Which kind of search found it: sends links by email, guest posts or list pages.' }}>Found by</SortTh>
            <SortTh id="email" sort={sort} onSort={onSort} className={TC} tip={{ what: 'Email addresses the site itself publishes on its contact, about or submission pages.', why: 'Send your request here. Check that the site fits first.', from: "the site's own pages." }}>Email</SortTh>
            <SortTh id="plan" sort={sort} onSort={onSort} className={TC} tip={{ what: 'Whether it is already in your plan.' }}>In plan</SortTh>
            <th className={`${TH} text-right`}><Head right what="Add to the plan and write the email, or open the site." why="Look at the site before you email it.">Actions</Head></th>
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pg.rows.map(p => (
              <tr key={p.domain} className="align-top hover:bg-slate-50">
                <td className="px-3 py-3"><input type="checkbox" disabled={!p.emails.length} checked={picked.includes(p.domain)} onChange={e => setPicked(v => (e.target.checked ? [...v, p.domain].slice(0, 10) : v.filter(d => d !== p.domain)))} aria-label={`Choose ${p.domain}`} title={p.emails.length ? 'Include in the batch email' : 'No email published: use its contact form'} /></td>
                <td className="p-2 "><a href={p.page} target="_blank" rel="noreferrer noopener" className="font-semibold text-indigo-600 hover:underline">{p.domain}</a><span className="block text-12 text-slate-500 truncate" title={p.snippet}>{p.title}</span></td>
                <td className="px-3 py-3 text-slate-600 max-w-[220px]">{p.kinds.join(', ')}</td>
                <td className="px-3 py-3">{p.emails.length ? <ul className="grid gap-0.5">{p.emails.map(e => <li key={e.email} className="font-mono text-12 text-slate-800" title={`${e.how} on ${e.page}`}>{e.email}</li>)}</ul> : <span className="text-12 text-slate-400">None published: use its contact form</span>}</td>
                <td className="px-3 py-3 text-slate-600">{p.in_plan ? <Badge tone="gray">{p.in_plan}</Badge> : <span className="text-slate-300">—</span>}</td>
                <td className="px-3 py-3 text-right whitespace-nowrap"><span className="inline-flex gap-1.5">
                  <Act icon={Send} tone="violet" tip="Email: add it to your plan and write the email to this platform." busy={busy === `take${p.domain}`} onClick={() => take(p, p.emails[0]?.email)} />
                  <OpenAct url={p.page} tip="Open: look at the site in a new tab." />
                </span></td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="px-5 py-8 text-center text-slate-500">No platforms came up. Try again later or use the searches below.</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="platforms" />
    </div>
  );
}

/** Searches that find sites worth emailing, and a place to add a site you found yourself. */
function FindSites({ b, onOpen, onChanged }) {
  const base = `/businesses/${b.id}/backlink-hub`;
  const r = useApi(`${base}/outreach/search-ideas`);
  const [site, setSite] = useState('');
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const d = r.data;
  const [found, setFound] = useState(null);
  const [picked, setPicked] = useState([]);
  const [mailing, setMailing] = useState(false);
  const discover = (force = false) => run('discover', async () => { setFound(await api(`${base}/outreach/discover${force ? '?force=1' : ''}`, { method: 'POST' })); });
  const take = (p, email) => run(`take${p.domain}`, async () => { await api(`${base}/plan`, { method: 'POST', body: { domain: p.domain, status: 'planned', source: 'manual', name: p.title || p.domain } }); onChanged(); setFound(f => ({ ...f, platforms: f.platforms.map(x => x.domain === p.domain ? { ...x, in_plan: 'planned' } : x) })); onOpen({ domain: p.domain, name: p.title || p.domain, source: 'manual', email }); });
  const clean = site.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  const add = () => run('add', async () => { await api(`${base}/plan`, { method: 'POST', body: { domain: clean, status: 'planned', source: 'manual', name: clean } }); toast(`${clean} added to your plan`); setSite(''); onChanged(); onOpen({ domain: clean, name: clean, source: 'manual' }); });
  return (
    <Card title="Find more sites to email" subtitle="Searches written from your services and area. Open one, look for a site that fits, then add it here and email it from the Guide." pad={false}
      action={<div className="flex items-center gap-2"><input value={site} onChange={e => setSite(e.target.value)} onKeyDown={e => e.key === 'Enter' && clean.includes('.') && add()} placeholder="site you found, e.g. blog.com" aria-label="Site to add" className="h-8 w-52 px-3 text-13 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none" />
        <Button size="sm" variant="primary" icon={Plus} busy={busy === 'add'} disabled={!clean.includes('.')} onClick={add}>Add and write the email</Button></div>}>
      <div className="px-5 py-3 border-b border-slate-100 flex flex-wrap items-center gap-3">
        <Button size="sm" variant="primary" icon={Sparkles} busy={busy === 'discover'} onClick={() => discover(!!found)}>{found ? 'Search again' : 'Find platforms and emails for me'}</Button>
        <span className="text-12.5 text-slate-500">Runs the searches below, opens the sites that come up and reads the email addresses they publish. Takes about a minute.</span>
        {picked.length > 0 && <Button size="sm" className="ml-auto" icon={Send} onClick={() => setMailing(true)}>Write and send emails to {picked.length} chosen</Button>}
      </div>
      {found?.state && found.state !== 'ok' && <p className="px-5 py-3 text-13 text-amber-800">{found.message}</p>}
      {found?.state === 'ok' && (
        <FoundTable rows={found.platforms} picked={picked} setPicked={setPicked} busy={busy} take={take} site={siteName(b)} />
      )}
      <ErrorNote>{error}</ErrorNote>
      {r.error && <p className="px-5 py-4 text-13 text-red-600">{r.error.message}</p>}
      {!d && !r.error && <SkList rows={3} />}
      {d?.state === 'no_topic' && <p className="px-5 py-6 text-13 text-slate-500">{d.note}</p>}
      {d?.state === 'ok' && (
        <div className="overflow-x-auto">
          <CsvBar name={`outreach-searches-${siteName(b)}`} head={['Kind of site', 'Search', 'Search link', 'Finds', 'What to ask']} rows={() => d.groups.flatMap(g => g.queries.map(x => [g.title, x.q, x.url || '', x.why || '', g.ask || '']))} tip="Exports every search, with the kind of site and what to ask" />
          <table className="w-full min-w-[860px] text-13">
            <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr>
              <th className={TH}><Head what="The kind of site this search finds." why="Each kind needs a different ask.">Kind of site</Head></th>
              <th className={TH}><Head what="The Google search to run. It uses your services and area." from="your business details.">Search</Head></th>
              <th className={TH}><Head what="What the search turns up.">Finds</Head></th>
              <th className={TH}><Head what="What to ask for when you email a site of this kind.">What to ask</Head></th>
              <th className={`${TH} text-right`}><Head right what="Run the search on Google in a new tab." why="Read the first results, pick the sites that fit, then add them here.">Actions</Head></th>
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {d.groups.flatMap(g => g.queries.map((x, i) => (
                <tr key={`${g.key}${i}`} className="align-top hover:bg-slate-50">
                  <td className="px-3 py-3 font-semibold text-slate-900 whitespace-nowrap">{i === 0 ? g.title : ''}</td>
                  <td className="px-3 py-3 font-mono text-12 text-slate-700 max-w-[320px] break-words">{x.q}</td>
                  <td className="px-3 py-3 text-slate-600 max-w-[240px]">{x.why}</td>
                  <td className="px-3 py-3 text-slate-600 max-w-[260px]">{i === 0 ? g.ask : ''}</td>
                  <td className="px-3 py-3 text-right whitespace-nowrap"><a href={x.url} target="_blank" rel="noreferrer noopener"><Act icon={Search} tone="sky" tip="Search: run this search on Google in a new tab." /></a></td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      )}
      {mailing && <BulkModal b={b} platforms={(found?.platforms || []).filter(p => picked.includes(p.domain))} onClose={() => { setMailing(false); }} onSent={() => { onChanged(); setPicked([]); }} />}
      {toastNode}
    </Card>
  );
}

const doneSource = (x) => (x.source === 'ai' ? 'Suggested by AI' : x.source === 'manual' ? 'Found by you' : 'Competitor gap');
const doneValue = (x, k) => ({ domain: x.domain, source: doneSource(x), result: x.confirmed ? 0 : 1, note: x.note })[k];
function DoneTable({ rows, site }) {
  const { sorted, sort, onSort } = useSorted(rows, doneValue);
  const pg = usePager(sorted, { size: 25 });
  return (
    <>
      <CsvBar name={`links-won-${site}`} head={['Site', 'Where it came from', 'Result', 'Note']} rows={() => sorted.map(x => [x.domain, doneSource(x), x.confirmed ? 'Confirmed by the crawler' : 'Marked by you: not seen by the crawler yet', x.note || ''])} tip={`Exports all ${sorted.length} sites`} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-13">
          <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr><SortTh id="domain" sort={sort} onSort={onSort} className={TC}>Site</SortTh><SortTh id="source" sort={sort} onSort={onSort} className={TC}>Where it came from</SortTh><SortTh id="result" sort={sort} onSort={onSort} className={TC}>Result</SortTh><SortTh id="note" sort={sort} onSort={onSort} className={TC}>Note</SortTh><th className={`${TH} text-right`}>Actions</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pg.rows.map(x => <tr key={x.domain} className="align-middle"><td className="px-3 py-3 font-semibold text-slate-900">{x.domain}</td><td className="px-3 py-3 text-slate-600">{x.source === 'ai' ? 'Suggested by AI' : x.source === 'manual' ? 'Found by you' : 'Competitor gap'}</td><td className="px-3 py-3">{x.confirmed ? <Badge tone="green">Confirmed by the crawler</Badge> : <Badge tone="amber">Marked by you: not seen by the crawler yet</Badge>}</td><td className="px-3 py-3 text-slate-600">{x.note || '—'}</td><td className="px-3 py-3 text-right"><OpenAct url={`https://${x.domain}`} tip="Open the site that gave you the link." /></td></tr>)}
            {!rows.length && <Empty>No link won yet. Work through “To do”: the crawler confirms a link when it finds it.</Empty>}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="sites" />
    </>
  );
}

const PRI = { high: 3, medium: 2, low: 1 };
const oppValue = (planMap) => (x, k) => ({
  priority: PRI[x.priority] || 1, domain: x.domain, competitors: (x.competitors || []).length, category: x.category?.label, follow: x.follow,
  da: num(x.metrics?.da), useful: x.useful, status: x.status, email: stamp(planMap[x.domain]?.emailed_at)
})[k];
const METHODS = { post: ['Post it yourself', 'bg-emerald-50 text-emerald-700 ring-emerald-200', 'Publish from your own account: nothing to send to anyone.', 'Open the page to post'], submit: ['Submit a listing', 'bg-sky-50 text-sky-700 ring-sky-200', 'Fill in the submit or add-listing form of the site.', 'Open the submit page'], email: ['Email them', 'bg-violet-50 text-violet-700 ring-violet-200', 'A person decides: write to them (their contact or write-for-us page).', 'Open the contact page'] };
/** Open the page where this link is earned: the known one, or the one found on the site's home page. */
function useOpenAction(b) {
  const [busyD, setBusyD] = useState(null);
  const open = async (x) => {
    const a = x.action || {};
    if (a.url) { window.open(a.url, '_blank', 'noopener'); return; }
    const w = window.open('about:blank', '_blank');
    setBusyD(x.domain);
    try {
      const r = await api(`/businesses/${b.id}/backlink-hub/action-page?${new URLSearchParams({ domain: x.domain, kind: a.method === 'email' ? 'contact' : 'submit' })}`);
      if (w) { w.opener = null; w.location.href = r.url || `https://${x.domain}/`; } else window.open(r.url || `https://${x.domain}/`, '_blank');
    } catch { if (w) w.location.href = `https://${x.domain}/`; } finally { setBusyD(null); }
  };
  return [busyD, open];
}
function OppTable({ b, csvSlot, rows, all, stage, planMap, busy, setStatus, setOpen, resetKey, site }) {
  const [openingD, openAction] = useOpenAction(b);
  const valueOf = useMemo(() => oppValue(planMap), [planMap]);
  const { sorted, sort, onSort } = useSorted(rows, valueOf);
  const pg = usePager(sorted, { size: 25, resetKey });
  const moz = hasMoz(rows);
  const csv = () => sorted.map(x => {
    const m = planMap[x.domain]; return [(PRIORITY[x.priority] || PRIORITY.low)[0], x.domain, x.sample?.url || '', (x.competitors || []).join(', '), x.category?.label || '', (FOLLOW[x.follow] || FOLLOW.dofollow)[0], ...(moz ? [num(x.metrics?.da)] : []),
    (USEFUL[x.useful] || USEFUL.unscored)[0], (WORK[x.status] || WORK.new)[0], m?.emailed_at ? (m.replied_at ? 'Replied' : m.follow_up_due ? 'Follow up' : 'Sent') : 'Not emailed', m?.emailed_at || '', m?.contact_email || '', x.note || ''];
  });
  return (
    <>
      {csvSlot && createPortal(<CsvButton name={`link-opportunities-${site}`} head={['Priority', 'Site', 'Page that links to a competitor', 'Competitors linked there', 'Category', 'Follow', ...(moz ? ['DA'] : []), 'Useful?', 'Status', 'Email', 'Email sent on', 'Emailed to', 'Note']} rows={csv} tip={`Exports all ${sorted.length} sites in this list (up to 200 are loaded)`} />, csvSlot)}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-13">
          <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr>
            <SortTh id="priority" sort={sort} onSort={onSort} first="desc" className={TC}>Priority</SortTh>
            <SortTh id="domain" sort={sort} onSort={onSort} className={TC}>Site and the page that links</SortTh>
            <SortTh id="competitors" sort={sort} onSort={onSort} first="desc" className={TC}>Why it is worth asking</SortTh>
            <SortTh id="status" sort={sort} onSort={onSort} className={TC}>Progress</SortTh>
            <th className={`${TC} text-right`}>Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pg.rows.map(x => {
              const [pl2, pt] = PRIORITY[x.priority] || PRIORITY.low; const comps = x.competitors || []; const m = planMap[x.domain];
              const mail = !m?.emailed_at ? null : { txt: m.replied_at ? 'Replied' : m.follow_up_due ? 'Follow up due' : 'Email sent', on: fmtDate(m.replied_at || m.emailed_at), cls: m.replied_at ? 'text-emerald-700' : m.follow_up_due ? 'text-amber-700' : 'text-slate-600', tip: `${m.email_subject || ''} · to ${m.contact_email}` };
              return (
                <tr key={x.domain} className={`align-top hover:bg-slate-50 ${x.priority === 'high' ? 'shadow-[inset_3px_0_0_#ef4444]' : x.priority === 'medium' ? 'shadow-[inset_3px_0_0_#f59e0b]' : ''}`}>
                  <td className="px-3 py-3"><Badge tone={pt}>{pl2}</Badge></td>
                  <td className="px-3 py-3 min-w-[240px] max-w-[320px]">
                    <a href={x.sample?.url} target="_blank" rel="noreferrer" className="font-semibold text-indigo-600 hover:underline inline-flex items-center gap-1">{x.domain}<ExternalLink size={11} /></a>
                    {x.sample?.url && <span className="block truncate text-11.5 text-slate-400" title={x.sample.url}>{path(x.sample.url)}</span>}
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-11.5 text-slate-600">{x.category?.label && <span className="rounded bg-slate-100 px-1.5 py-0.5">{x.category.label}</span>}<FollowBadge f={x.follow} />{x.action && <span title={METHODS[x.action.method]?.[2]} className={`rounded-full px-2 py-0.5 text-11.5 font-semibold ring-1 ring-inset ${METHODS[x.action.method]?.[1]}`}>{METHODS[x.action.method]?.[0]}</span>}{moz && x.metrics?.da != null && <span className="rounded bg-slate-100 px-1.5 py-0.5 tabular-nums" title="Domain authority">DA {x.metrics.da}</span>}</span>
                    {x.note && <span className="mt-1 block truncate text-11.5 text-amber-700" title={x.note}>Note: {x.note}</span>}</td>
                  <td className="px-3 py-3 min-w-[260px]">
                    <div className="text-12.5 text-slate-800"><b className="tabular-nums">{comps.length}</b> competitor{comps.length === 1 ? '' : 's'} link{comps.length === 1 ? 's' : ''} here{comps.length >= 2 && <span className="ml-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-11.5 font-semibold text-emerald-700">strong signal</span>}</div>
                    <div className="mt-1 flex flex-wrap gap-1">{comps.map(c => <span key={c} className="max-w-[150px] truncate rounded-full bg-slate-100 px-2 py-0.5 text-11.5 text-slate-700" title={c}>{c}</span>)}</div>
                    <div className="mt-1.5 flex items-start gap-1.5 text-12 text-slate-600"><Verdict u={x.useful} why={x.useful_why} />{x.useful_why && <span className="line-clamp-2" title={x.useful_why}>{x.useful_why}</span>}</div></td>
                  <td className="px-3 py-3 min-w-[160px]">
                    <Select value={x.status} onChange={e => setStatus(x, e.target.value)} className="h-8 text-13 min-w-[130px]" aria-label={`Status of ${x.domain}`} disabled={busy === x.domain}><option value="new">To do</option><option value="planned">Planned</option><option value="contacted">Contacted</option><option value="live">Got the link</option><option value="skipped">Skipped</option></Select>
                    <div className="mt-1.5 text-11.5">{mail ? <Tip text={mail.tip}><span className={`font-semibold ${mail.cls}`}>{mail.txt} · {mail.on}</span></Tip> : <span className="text-slate-400">No email sent yet</span>}</div></td>
                  <td className="px-3 py-3 text-right whitespace-nowrap"><span className="inline-flex items-center gap-1.5"><button type="button" onClick={() => setOpen(x)} title="Guide: how to ask this site for a link, with a draft message and the email to send." className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-violet-600 px-2.5 text-12.5 font-semibold text-white hover:bg-violet-700"><BookOpen size={13} />Ask for a link</button>{x.action && <button type="button" disabled={openingD === x.domain} onClick={() => openAction(x)} title={METHODS[x.action.method]?.[3]} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-white px-2.5 text-12.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-300 hover:bg-indigo-50 disabled:opacity-60"><ExternalLink size={13} />{openingD === x.domain ? 'Finding…' : x.action.method === 'email' ? 'Contact page' : x.action.method === 'post' ? 'Post here' : 'Submit page'}</button>}<OpenAct url={x.sample?.url} tip="Open the site: the page that links to your competitor." /></span></td>
                </tr>);
            })}
            {!rows.length && <Empty>{stage === 'todo' ? (all.length ? 'Nothing left to do here.' : 'No opportunities yet: your crawler has not found sites that link to your competitors and not to you.') : stage === 'progress' ? 'Nothing in progress. Open a site and press “I contacted them”.' : 'Nothing skipped.'}</Empty>}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="sites" />
    </>
  );
}

function Opportunities({ b }) {
  const plat = useApi(`/businesses/${b.id}/backlink-hub/publish-platforms`);
  const [mode, setMode] = useState('sites'); // sites: ask sites for a link | publish: post on platforms yourself | editors: editors and directories
  const [stage, setStage] = useState('todo');
  const [cat, setCat] = useState('');
  const [q, setQ] = useState('');
  const [pri, setPri] = useState('');
  const [meth, setMeth] = useState('');
  const [open, setOpen] = useState(null);
  const [csvSlot, setCsvSlot] = useState(null);
  const dq = useDebounced(q);
  const r = useList(b, 'opportunities', { q: dq, category: cat, limit: 200 });
  const sk = useList(b, 'opportunities', { status: 'skipped', limit: 200 });
  const pl = useApi(`/businesses/${b.id}/backlink-hub/plan`);
  const [busy, error, run] = useAction();
  const d = r.data;
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={6} />;
  const changed = () => { r.reload(true); sk.reload(true); pl.reload(true); };
  const setStatus = (x, status) => run(x.domain, async () => { await api(`/businesses/${b.id}/backlink-hub/plan`, { method: 'POST', body: { domain: x.domain, status, source: 'competitor' } }); changed(); });
  const all = d.opportunities || [];
  const done = (pl.data?.items || []).filter(x => x.status === 'live');
  const planMap = Object.fromEntries((pl.data?.items || []).map(x => [x.domain, x]));
  const lists = { todo: all.filter(x => stageOf(x.status) === 'todo'), progress: all.filter(x => stageOf(x.status) === 'progress'), skipped: sk.data?.opportunities || [] };
  const shown = (lists[stage] || []).filter(x => (!pri || x.priority === pri) && (!meth || x.action?.method === meth));
  const methN = (k) => (lists[stage] || []).filter(x => x.action?.method === k).length;
  const pill = (on) => `h-7 px-2.5 rounded-full text-12 font-semibold cursor-pointer ring-1 ring-inset ${on ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`;
  const count = (id) => (id === 'done' ? done.length : (lists[id] || []).length);
  return (
    <div className="space-y-3">
      {(() => {
        const items = plat.data?.items || [];
        const selfN = items.filter(i => !i.outreach), edN = items.filter(i => i.outreach);
        const todoSites = (all || []).filter(x => stageOf(x.status) === 'todo').length;
        const defs = [
          { k: 'sites', n: '1', icon: Mail, title: 'Ask sites for a link', what: 'Sites that link to your competitors but not to you.', how: 'You email them · continues in Outreach', tag: 'Email', big: todoSites, unit: 'sites to ask', tone: 'indigo' },
          { k: 'publish', n: '2', icon: PenLine, title: 'Publish on platforms', what: 'Blogs, articles, portfolios and newsletters.', how: 'You post it yourself · no email', tag: 'Post yourself', big: selfN.length, unit: `platforms · ${selfN.filter(i => i.saved).length} in your plan`, tone: 'emerald' },
          { k: 'editors', n: '3', icon: Newspaper, title: 'Editors and directories', what: 'Sites where an editor or a review decides.', how: 'You pitch or submit · continues in Outreach', tag: 'Pitch', big: edN.length, unit: `places · ${edN.filter(i => i.saved).length} in Outreach`, tone: 'violet' },
        ];
        const T = { indigo: ['bg-indigo-600', 'text-indigo-700', 'bg-indigo-50 ring-indigo-300', 'bg-indigo-100 text-indigo-700'], emerald: ['bg-emerald-600', 'text-emerald-700', 'bg-emerald-50 ring-emerald-300', 'bg-emerald-100 text-emerald-700'], violet: ['bg-violet-600', 'text-violet-700', 'bg-violet-50 ring-violet-300', 'bg-violet-100 text-violet-700'] };
        return (
          <div className="grid gap-3 md:grid-cols-3" role="tablist" aria-label="Ways to get a link">
            {defs.map(({ k, n, icon: Icon, title, what, how, tag, big, unit, tone }) => {
              const t = T[tone], on = mode === k;
              return (
                <button key={k} type="button" role="tab" aria-selected={on} onClick={() => setMode(k)} className={`group relative cursor-pointer overflow-hidden rounded-2xl p-4 text-left ring-1 ring-inset transition hover:shadow-md ${on ? `${t[2]} shadow-sm` : 'bg-white ring-slate-200 hover:ring-slate-300'}`}>
                  <span className={`absolute inset-x-0 top-0 h-1 ${on ? t[0] : 'bg-transparent group-hover:bg-slate-200'}`} aria-hidden="true" />
                  <span className="flex items-start gap-3">
                    <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${t[3]}`}><Icon size={19} aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2"><span className="text-14 font-semibold text-slate-900">{n} · {title}</span><span className={`rounded-full px-2 py-0.5 text-11 font-semibold ${t[3]}`}>{tag}</span></span>
                      <span className="mt-0.5 block text-12.5 text-slate-600">{what}</span>
                    </span>
                  </span>
                  <span className="mt-3 flex items-end justify-between gap-2 border-t border-black/5 pt-2.5">
                    <span className="flex items-baseline gap-1.5"><span className={`text-24 font-bold tabular-nums leading-none ${t[1]}`}>{plat.data || k === 'sites' ? big : '…'}</span><span className="text-12 text-slate-500">{unit}</span></span>
                    <span className="text-11.5 text-slate-500">{how}</span>
                  </span>
                </button>);
            })}
          </div>);
      })()}
      {mode === 'sites' && (<>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 className="text-15 font-semibold text-slate-900">Where your competitors link and you do not</h2>
        {d.competitors?.length > 0 && <div className="flex flex-wrap items-center gap-1.5 text-12 text-slate-500"><span>vs</span>{d.competitors.map(c => <Badge key={c} tone="gray">{c}</Badge>)}</div>}
        {!d.competitors?.length && <span className="text-12.5 text-slate-500">Add competitors first.</span>}
        <Link to="/competitor-finder" className="ml-auto"><Button size="sm">Manage competitors</Button></Link>
      </div>
      {d.state === 'no_target' && <Card><p className="text-13 text-slate-500">Add the project's website first.</p></Card>}
      {d.state === 'no_competitors' && <Card><p className="text-13 text-slate-500">No competitors are saved for this project. Find them on the <Link to="/competitor-finder" className="text-indigo-600 hover:underline">Competitors page</Link>; their links are then read by your crawler.</p></Card>}
      {d.note && <p className="text-13 text-slate-500">{d.note}</p>}
      {d.state === 'ok' && (() => {
        const todo = lists.todo, hi = todo.filter(x => x.priority === 'high').length, strong = todo.filter(x => (x.competitors || []).length >= 2).length;
        const cats = {}; todo.forEach(x => { const k = x.category?.label; if (k) cats[k] = (cats[k] || 0) + 1; });
        const topCat = Object.entries(cats).sort((x, y) => y[1] - x[1])[0];
        const total = todo.length + lists.progress.length + done.length;
        return (
          <>
            {strong > 0 && <p className="flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-1.5 text-12.5 text-indigo-900 ring-1 ring-indigo-100"><Info size={14} className="shrink-0" /><span><b>{strong} of {todo.length}</b> open sites link to 2 or more of your competitors, the strongest sign they would link to you too.{topCat ? <> Most are <b>{topCat[0]}</b> ({topCat[1]}).</> : null}</span></p>}
          </>
        );
      })()}
      {d.state === 'ok' && (
        <Card pad={false}>
          <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-100">
            {STAGES.map(([id, label]) => <button key={id} type="button" aria-pressed={stage === id} onClick={() => setStage(id)} className={pill(stage === id)}>{label} <span className="opacity-70">{count(id)}</span></button>)}
            {(stage === 'todo' || stage === 'progress') && <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />}
            {(stage === 'todo' || stage === 'progress') && ['high', 'medium', 'low'].map(k => <button key={k} type="button" aria-pressed={pri === k} onClick={() => setPri(pri === k ? '' : k)} className={`h-7 rounded-full px-2.5 text-12 font-semibold cursor-pointer ring-1 ring-inset ${pri === k ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{(PRIORITY[k] || [k])[0]}</button>)}
            {stage !== 'done' && <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden="true" />}
            {stage !== 'done' && Object.entries(METHODS).map(([k, [lbl, , tip]]) => <button key={k} type="button" title={tip} aria-pressed={meth === k} onClick={() => setMeth(meth === k ? '' : k)} className={`h-7 rounded-full px-2.5 text-12 font-semibold cursor-pointer ring-1 ring-inset ${meth === k ? 'bg-slate-800 text-white ring-slate-800' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{lbl} <span className="opacity-70">{methN(k)}</span></button>)}
            {stage !== 'done' && <Select value={cat} onChange={e => setCat(e.target.value)} className="h-7 text-12.5 min-w-[130px]" aria-label="Category"><option value="">Any category</option>{[...new Set(all.map(x => x.category.key))].map(k => <option key={k} value={k}>{k}</option>)}</Select>}
            <label className="relative ml-auto"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search" className="h-7 w-44 pl-8 pr-3 text-12.5 rounded-lg ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 outline-none" /></label>
            <span ref={setCsvSlot} className="flex items-center" />
          </div>
          <ErrorNote>{error}</ErrorNote>
          <div className="overflow-x-auto">
            {stage === 'done' ? (
              <DoneTable rows={done} site={siteName(b)} />
            ) : (
              <OppTable b={b} csvSlot={csvSlot} rows={shown} all={all} stage={stage} planMap={planMap} busy={busy} setStatus={setStatus} setOpen={setOpen} resetKey={`${stage}|${cat}|${dq}|${pri}|${meth}`} site={siteName(b)} />
            )}
          </div>
          <p className="px-5 py-3 border-t border-slate-100 text-11.5 text-slate-400">Listed because a competitor has a link there and you do not: a place to ask, not a promise. “Got the link” is confirmed automatically once the crawler finds your link on that site. The best ones also become tasks in your <Link to="/growth#issues" className="text-indigo-600 hover:underline">Growth Plan</Link>.</p>
        </Card>
      )}
      {d.state !== 'no_target' && <FindSites b={b} onOpen={setOpen} onChanged={changed} />}
      </>)}
      {mode === 'publish' && <PublishPlatforms b={b} r={plat} onChanged={changed} onOpen={setOpen} type="self" />}
      {mode === 'editors' && <><PublishPlatforms b={b} r={plat} onChanged={changed} onOpen={setOpen} type="editor" />{d.state !== 'no_target' && <AiPlatforms b={b} onOpen={setOpen} onChanged={changed} />}</>}
      {open && <AdviceModal b={b} item={open} onClose={() => setOpen(null)} onChanged={() => { changed(); setOpen(null); }} />}
    </div>
  );
}

// GET /businesses/:id/backlink-intel/crawler/gap: our crawler's backlink gap between this business and one (or all) of its registered competitors.
const GapNote = ({ children }) => <p className="py-6 text-center text-13 text-slate-500">{children}</p>;

const gapOppValue = (o, k) => ({ site: o.referring_domain, targets: (o.competitor_targets || []).join(', '), page: o.source_pages?.[0] })[k];
function GapOppsTable({ rows, busy, addToPlan, resetKey, site }) {
  const [q, setQ] = useState('');
  const needle = norm(q.trim());
  const kept = useMemo(() => (needle ? rows.filter(o => norm(`${o.referring_domain} ${(o.competitor_targets || []).join(' ')} ${o.source_pages?.[0] || ''}`).includes(needle)) : rows), [rows, needle]);
  const { sorted, sort, onSort } = useSorted(kept, gapOppValue);
  const pg = usePager(sorted, { size: 25, resetKey: `${resetKey}|${needle}` });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2"><ListSearch q={q} setQ={setQ} placeholder="Search these websites" />
        <span className="mb-3"><CsvButton name={`competitor-gap-sites-${site}`} head={['Website', 'Links to', 'Example page']} rows={() => sorted.map(o => [o.referring_domain, (o.competitor_targets || []).join(', '), o.source_pages?.[0] || ''])} tip={`Exports all ${sorted.length} websites (up to 500 are loaded)`} /></span></div>
      <div className="overflow-x-auto"><table className="w-full text-13">
        <thead className="text-12 text-slate-500 border-b border-slate-200"><tr><SortTh id="site" sort={sort} onSort={onSort} className={TC}>Website</SortTh><SortTh id="targets" sort={sort} onSort={onSort} className={TC}>Competitors linking</SortTh><SortTh id="page" sort={sort} onSort={onSort} className={TC}>Example page</SortTh><th className={`${TH} text-right`}><Head right what="Open the site or its example page, or add the site to your link plan." why="The plan keeps the sites you will ask for a link, with their status." from="the Link Opportunities list.">Actions</Head></th></tr></thead>
        <tbody className="divide-y divide-slate-100">{pg.rows.map(o => (
          <tr key={o.referring_domain}>
            <td className="px-3 py-1.5 font-semibold text-slate-800">{o.referring_domain}</td>
            <td className="px-3 py-1.5"><div className="flex flex-wrap items-center gap-1"><span className={`mr-1 rounded-full px-2 py-0.5 text-11.5 font-bold tabular-nums ${o.competitor_targets.length >= 2 ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`} title={`${o.competitor_targets.length} competitor${o.competitor_targets.length === 1 ? '' : 's'} link here`}>{o.competitor_targets.length}</span>{o.competitor_targets.slice(0, 3).map(t => <Badge key={t} tone="blue">{t}</Badge>)}{o.competitor_targets.length > 3 && <span className="text-11.5 font-semibold text-slate-500" title={o.competitor_targets.slice(3).join(', ')}>+{o.competitor_targets.length - 3}</span>}</div></td>
            <td className="px-3 py-1.5 max-w-[360px]">{o.source_pages?.[0] ? <a className="block truncate text-indigo-600 hover:underline" href={o.source_pages[0]} target="_blank" rel="noreferrer noopener nofollow" title={o.source_pages[0]}>{o.source_pages[0].replace(/^https?:\/\//, '')}</a> : '—'}</td>
            <td className="px-3 py-1.5 text-right whitespace-nowrap"><span className="inline-flex gap-1.5">
              <OpenAct url={o.source_pages?.[0] || `https://${o.referring_domain}`} tip="Open the site: see the page that links to your competitor." />
              <Act icon={Plus} tone="green" tip="Add to link plan: put this site in Link Opportunities as a place to ask for a link." busy={busy === `plan${o.referring_domain}`} onClick={() => addToPlan(o)} />
            </span></td>
          </tr>))}</tbody>
      </table></div>
      {!pg.rows.length && <p className="py-4 text-center text-13 text-slate-500">No website matches the search.</p>}
      <div className="-mx-4"><Pager p={pg} label="websites" /></div>
    </>
  );
}

const gapPageValue = (p, k) => { const l = p.links?.[0] || {}; return ({ page: p.source_url, targets: (p.competitor_targets || []).join(', '), anchor: l.anchor_text, follow: l.nofollow ? 'Nofollow' : l.sponsored ? 'Sponsored' : 'Follow', seen: stamp(l.last_seen) })[k]; };
/** A competitor's referring domains and the pages that link to it, page by page, from GET /competitors/{domain}/backlinks. */
function CompetitorLinks({ b, comp, onClose }) {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [grouped, setGrouped] = useState(false);
  const [view, setView] = useState('domains'); // domains: its referring domains | links: the pages that link to it
  const r = useApi(comp ? `/businesses/${b.id}/backlink-intel/crawler/${view === 'domains' ? 'competitor-referring-domains' : 'competitor-backlinks'}?${new URLSearchParams({ competitor: comp, page: String(page), page_size: view === 'domains' ? '25' : '50' })}` : null);
  useEffect(() => { setPage(1); setQ(''); }, [comp, view]);
  useEffect(() => { setView('domains'); }, [comp]);
  const d = r.data, pg = d?.pagination, c = d?.competitor;
  const doms = (d?.domains || []).filter(x => !q.trim() || x.domain.toLowerCase().includes(q.trim().toLowerCase()));
  const needle = q.trim().toLowerCase();
  const links = (d?.links || []).filter(x => !needle || `${x.source_url} ${x.anchor || ''} ${x.target_url}`.toLowerCase().includes(needle));
  const groups = useMemo(() => { const m = new Map(); links.forEach(x => { const g = m.get(x.source_domain) || { domain: x.source_domain, n: 0, follow: 0, dr: x.domain_rating, first: x.first_seen, last: x.last_seen, sample: x.source_url }; g.n += 1; g.follow += x.follow === 'follow' ? 1 : 0; if (x.first_seen && (!g.first || x.first_seen < g.first)) g.first = x.first_seen; if (x.last_seen && (!g.last || x.last_seen > g.last)) g.last = x.last_seen; m.set(x.source_domain, g); }); return [...m.values()].sort((p, q2) => q2.n - p.n); }, [links]);
  const fd = (v) => (v ? new Date(v).toLocaleDateString() : '—');
  return (
    <Modal open={Boolean(comp)} onClose={onClose} width="max-w-5xl" title={`Who links to ${comp || ''}`} footer={<Button onClick={onClose}>Close</Button>}>
      {r.error && <ErrorNote>{r.error.message}</ErrorNote>}
      {!d && !r.error && <SkList rows={5} />}
      {d && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12.5 text-slate-600">
            <span><b className="tabular-nums text-slate-900">{pg?.total ?? '—'}</b> backlinks</span>
            {c?.referring_domain_count != null && <span><b className="tabular-nums text-slate-900">{c.referring_domain_count}</b> referring domains</span>}
            {c?.last_synced_at && <span>read {fd(c.last_synced_at)}</span>}
            <span className="ml-auto inline-flex rounded-full bg-slate-100 p-0.5" role="group" aria-label="What to show">{[['domains', 'Referring domains'], ['links', 'Backlinks']].map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`h-7 rounded-full px-3 text-12 font-semibold cursor-pointer ${view === k ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'}`}>{l}</button>)}</span>
            {view === 'links' && <label className="inline-flex cursor-pointer items-center gap-1.5"><input type="checkbox" checked={grouped} onChange={e => setGrouped(e.target.checked)} />Group this page by domain</label>}
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search this page" aria-label="Search" className="h-8 w-48 rounded-lg px-3 text-12.5 ring-1 ring-inset ring-slate-300 outline-none focus:ring-2 focus:ring-indigo-500" />
          </div>
          <div className="max-h-[55vh] overflow-auto rounded-lg ring-1 ring-slate-200"><table className="w-full min-w-[760px] text-13">
            {view === 'domains' ? (<>
              <thead className="sticky top-0 bg-slate-50 text-12 text-slate-500"><tr className="text-left"><th className="px-3 py-2 font-semibold">Referring domain</th><th className="px-3 font-semibold text-right">Backlinks</th><th className="px-3 font-semibold text-right">Follow</th><th className="px-3 font-semibold text-right">Nofollow</th><th className="px-3 font-semibold text-right">Pages</th><th className="px-3 font-semibold text-right">Rating</th><th className="px-3 font-semibold">First seen</th><th className="px-3 font-semibold">Last seen</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{doms.map(x => <tr key={x.domain}><td className="px-3 py-2"><a href={`https://${x.domain}`} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:underline">{x.domain}</a></td><td className="px-3 text-right tabular-nums font-semibold text-slate-900">{x.backlinks}</td><td className="px-3 text-right tabular-nums">{x.follow}</td><td className="px-3 text-right tabular-nums">{(x.nofollow || 0) + (x.sponsored || 0) + (x.ugc || 0)}</td><td className="px-3 text-right tabular-nums">{x.pages ?? '—'}</td><td className="px-3 text-right tabular-nums">{x.domain_rating ?? '—'}</td><td className="px-3 whitespace-nowrap">{fd(x.first_seen)}</td><td className="px-3 whitespace-nowrap">{fd(x.last_seen)}</td></tr>)}</tbody>
            </>) : grouped ? (<>
              <thead className="sticky top-0 bg-slate-50 text-12 text-slate-500"><tr className="text-left"><th className="px-3 py-2 font-semibold">Referring domain</th><th className="px-3 font-semibold text-right">Links here</th><th className="px-3 font-semibold text-right">Follow</th><th className="px-3 font-semibold text-right">Rating</th><th className="px-3 font-semibold">First seen</th><th className="px-3 font-semibold">Last seen</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{groups.map(g => <tr key={g.domain}><td className="px-3 py-2"><a href={g.sample} target="_blank" rel="noreferrer" className="font-medium text-indigo-600 hover:underline">{g.domain}</a></td><td className="px-3 text-right tabular-nums">{g.n}</td><td className="px-3 text-right tabular-nums">{g.follow}</td><td className="px-3 text-right tabular-nums">{g.dr ?? '—'}</td><td className="px-3 whitespace-nowrap">{fd(g.first)}</td><td className="px-3 whitespace-nowrap">{fd(g.last)}</td></tr>)}</tbody>
            </>) : (<>
              <thead className="sticky top-0 bg-slate-50 text-12 text-slate-500"><tr className="text-left"><th className="px-3 py-2 font-semibold">Linking page</th><th className="px-3 font-semibold">Anchor</th><th className="px-3 font-semibold">Type</th><th className="px-3 font-semibold text-right">Rating</th><th className="px-3 font-semibold">First seen</th><th className="px-3 font-semibold">Last seen</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{links.map(x => <tr key={x.id || x.source_url + x.target_url} className="align-top"><td className="max-w-[300px] px-3 py-2"><a href={x.source_url} target="_blank" rel="noreferrer" className="block truncate text-indigo-600 hover:underline" title={x.source_url}>{x.source_url.replace(/^https?:\/\/(www\.)?/, '')}</a><span className="text-11.5 text-slate-500">{x.source_domain}</span></td><td className="max-w-[180px] px-3 py-2"><span className="block truncate" title={x.anchor || ''}>{x.anchor || <span className="text-slate-400">no text</span>}</span></td><td className="px-3 py-2"><Badge tone={x.follow === 'follow' ? 'green' : 'gray'}>{x.follow}</Badge></td><td className="px-3 py-2 text-right tabular-nums">{x.domain_rating ?? '—'}</td><td className="px-3 py-2 whitespace-nowrap">{fd(x.first_seen)}</td><td className="px-3 py-2 whitespace-nowrap">{fd(x.last_seen)}</td></tr>)}</tbody>
            </>)}
          </table>{!(view === 'domains' ? doms : links).length && <div className="p-6 text-center text-13 text-slate-500">Nothing on this page matches.</div>}</div>
          <div className="flex items-center justify-between text-12.5 text-slate-600">
            <span>Page <b className="tabular-nums">{pg?.page}</b> of <b className="tabular-nums">{pg?.total_pages}</b></span>
            <span className="inline-flex gap-2"><Button size="sm" disabled={page <= 1 || r.loading} onClick={() => setPage(p => p - 1)}>Previous</Button><Button size="sm" disabled={!pg || page >= pg.total_pages || r.loading} onClick={() => setPage(p => p + 1)}>Next</Button></span>
          </div>
        </div>)}
    </Modal>
  );
}

function GapPagesTable({ rows, resetKey, site }) {
  const [q, setQ] = useState('');
  const needle = norm(q.trim());
  const kept = useMemo(() => (needle ? rows.filter(p => norm(`${p.source_url} ${(p.competitor_targets || []).join(' ')} ${p.links?.[0]?.anchor_text || ''}`).includes(needle)) : rows), [rows, needle]);
  const { sorted, sort, onSort } = useSorted(kept, gapPageValue);
  const pg = usePager(sorted, { size: 25, resetKey: `${resetKey}|${needle}` });
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2"><ListSearch q={q} setQ={setQ} placeholder="Search these pages" />
        <span className="mb-3"><CsvButton name={`competitor-gap-pages-${site}`} head={['Linking page', 'Competitor', 'Anchor', 'Follow', 'Last seen']} rows={() => sorted.map(p => { const l = p.links?.[0] || {}; return [p.source_url, (p.competitor_targets || []).join(', '), l.anchor_text || '', l.nofollow ? 'Nofollow' : l.sponsored ? 'Sponsored' : 'Follow', l.last_seen || '']; })} tip={`Exports all ${sorted.length} pages (up to 500 are loaded)`} /></span></div>
      <div className="overflow-x-auto"><table className="w-full text-13">
        <thead className="text-12 text-slate-500 border-b border-slate-200"><tr><SortTh id="page" sort={sort} onSort={onSort} className={TC}>Linking page</SortTh><SortTh id="targets" sort={sort} onSort={onSort} className={TC}>Competitor</SortTh><SortTh id="anchor" sort={sort} onSort={onSort} className={TC}>Anchor</SortTh><SortTh id="follow" sort={sort} onSort={onSort} className={TC}>Follow</SortTh><SortTh id="seen" sort={sort} onSort={onSort} first="desc" className={TC}>Last seen</SortTh><th className={`${TH} text-right`}><Head right what="Open the page that links to your competitor." why="Contact its owner and ask for a link to you too.">Actions</Head></th></tr></thead>
        <tbody className="divide-y divide-slate-100">{pg.rows.map(p => {
          const l = p.links?.[0] || {}; return (
            <tr key={p.source_url}>
              <td className="px-3 py-2 max-w-[320px]"><a className="block truncate text-indigo-600 hover:underline" href={p.source_url} target="_blank" rel="noreferrer noopener nofollow" title={p.source_url}>{p.source_url.replace(/^https?:\/\//, '')}</a></td>
              <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{p.competitor_targets.map(t => <Badge key={t} tone="blue">{t}</Badge>)}</div></td>
              <td className="px-3 py-2 max-w-[200px] truncate text-slate-700" title={l.anchor_text || ''}>{l.anchor_text || '—'}</td>
              <td className="px-3 py-2"><Badge tone={l.nofollow ? 'gray' : 'green'}>{l.nofollow ? 'Nofollow' : l.sponsored ? 'Sponsored' : 'Follow'}</Badge></td>
              <td className="px-3 py-2 text-12 text-slate-500">{l.last_seen ? fmtDateTime(l.last_seen) : '—'}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap"><OpenAct url={p.source_url} tip="Open the page: see the link to your competitor where it sits." /></td>
            </tr>);
        })}</tbody>
      </table></div>
      {!pg.rows.length && <p className="py-4 text-center text-13 text-slate-500">No page matches the search.</p>}
      <div className="-mx-4"><Pager p={pg} label="pages" /></div>
    </>
  );
}

function CompetitorGap({ b }) {
  const [params] = useSearchParams();
  const [comp, setComp] = useState(params.get('competitor') || ''); // opened from Competitor Watch: that competitor is already picked
  const [busy, , run] = useAction();
  const addToPlan = (o) => run(`plan${o.referring_domain}`, async () => { await api(`/businesses/${b.id}/backlink-hub/plan`, { method: 'POST', body: { domain: o.referring_domain, status: 'planned', source: 'competitor', name: o.referring_domain } }); });
  const [fresh, setFresh] = useState(false); // only the Refresh button asks the crawler for a new answer; otherwise the last one kept on the server is shown at once
  const r = useApi(`/businesses/${b.id}/backlink-intel/crawler/gap?${new URLSearchParams({ ...(comp ? { competitor: comp } : {}), limit: '500', ...(fresh ? { refresh: '1' } : {}) })}`);
  const d = r.data;
  const g = d?.gap;
  const choices = d?.competitors_available || [];
  const warnings = g?.coverage?.warnings || [];
  // Further pages of the answer: the crawler gives a cursor, and the next page is asked with it (fast at any depth).
  const [viewComp, setViewComp] = useState(null);
  const [more, setMore] = useState({ opps: [], pages: [], cursor: undefined, busy: false });
  useEffect(() => { setMore({ opps: [], pages: [], cursor: undefined, busy: false }); }, [comp, fresh, b.id]);
  const nextCursor = more.cursor === undefined ? g?.pagination?.next_cursor : more.cursor;
  const loadMore = async () => {
    setMore(m => ({ ...m, busy: true }));
    try {
      const x = await api(`/businesses/${b.id}/backlink-intel/crawler/gap?${new URLSearchParams({ ...(comp ? { competitor: comp } : {}), limit: '500', cursor: nextCursor })}`);
      setMore(m => ({ opps: [...m.opps, ...(x.gap?.opportunities || [])], pages: [...m.pages, ...(x.gap?.source_page_gap || [])], cursor: x.gap?.pagination?.next_cursor || null, busy: false }));
    } catch { setMore(m => ({ ...m, busy: false })); }
  };
  const pages = useMemo(() => { const seen = new Set(); return [...(g?.source_page_gap || []), ...more.pages].filter(p => !seen.has(p.source_url) && seen.add(p.source_url)); }, [g, more.pages]);
  const [tab, setTab] = useState('sites');
  const [strong, setStrong] = useState(false);
  const opps = useMemo(() => [...(g?.opportunities || []), ...more.opps].slice().sort((x, y) => (y.competitor_targets?.length || 0) - (x.competitor_targets?.length || 0) || String(x.referring_domain).localeCompare(String(y.referring_domain))), [g]);
  const strongN = opps.filter(o => (o.competitor_targets?.length || 0) >= 2).length;
  const rowsSites = strong ? opps.filter(o => (o.competitor_targets?.length || 0) >= 2) : opps;
  const pill = (on) => `h-8 px-3 rounded-full text-12.5 font-semibold cursor-pointer ring-1 ring-inset ${on ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`;
  const sm = g?.summary || {};
  const mini = (label, v, tip) => <div className="flex items-baseline gap-2 rounded-lg bg-slate-50 px-3 py-1.5 ring-1 ring-inset ring-slate-200" title={tip}><span className="text-18 font-bold tabular-nums text-slate-900">{v ?? '—'}</span><span className="text-12 text-slate-500">{label}</span></div>;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">
        <div className="min-w-0"><div className="text-12 text-slate-500">Your website</div><div className="text-14 font-semibold text-slate-900">{d?.business_domain || b.website || '—'}</div></div>
        <span className="hidden h-8 w-px bg-slate-200 sm:block" aria-hidden="true" />
        <div className="min-w-[260px] flex-1 sm:max-w-sm"><div className="mb-0.5 text-12 text-slate-500">Compare with</div>
          <Select className={`${inputCls} !h-9`} value={comp} onChange={(e) => { setComp(e.target.value); setFresh(false); }} searchPlaceholder="Search competitors…">
            <option value="">All competitors ({choices.length})</option>
            {choices.map(c => <option key={c.domain} value={c.domain}>{c.domain}</option>)}
          </Select></div>
        {g && <div className="flex flex-wrap items-center gap-2 lg:ml-2">
          {mini('sites to ask', sm.gap_domains, 'Sites that link your competitors but not you: your link opportunities')}
          {mini('pages', sm.gap_pages, 'Pages that link your competitors but not you')}
          {mini('link both', sm.shared_domains, 'Sites that link you and your competitors')}
          {mini('only you', sm.own_only_domains, 'Sites that link only you')}
        </div>}
        <Button icon={RefreshCw} busy={r.loading} className="ml-auto" onClick={() => { if (fresh) r.reload(true); else setFresh(true); }}>Refresh</Button>
      </div>
      {choices.length > 0 && (
        <Card title="Competitors targeted on the crawler" subtitle="The competitors sent to the crawler for this project, and what it has collected for each.">
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-13">
            <thead className="text-12 text-slate-500"><tr className="border-b border-slate-200 text-left"><th className="py-2 pr-3 font-semibold">Competitor</th><th className="px-3 font-semibold text-right">Backlinks</th><th className="px-3 font-semibold text-right">Referring domains</th><th className="px-3 font-semibold text-right">Follow</th><th className="px-3 font-semibold">Crawl status</th><th className="px-3 font-semibold">Added</th><th className="px-3 font-semibold">Last read</th><th className="px-3 font-semibold">Next refresh</th><th className="pl-3 font-semibold text-right">Links</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{choices.map(c => (
              <tr key={c.domain} className="cursor-pointer hover:bg-slate-50" onClick={() => { setComp(c.domain); setFresh(false); }} title="Compare with this competitor">
                <td className="py-2 pr-3 font-medium text-indigo-700">{c.domain}</td>
                <td className="px-3 text-right tabular-nums font-semibold text-slate-900">{c.known_backlinks ?? '—'}</td>
                <td className="px-3 text-right tabular-nums">{c.referring_domains ?? '—'}</td>
                <td className="px-3 text-right tabular-nums">{c.follow ?? '—'}</td>
                <td className="px-3"><Badge tone={c.status === 'completed' ? 'green' : c.error || c.status === 'failed' ? 'red' : 'amber'}>{c.status || 'queued'}</Badge>{c.quality && c.quality !== 'complete' && <span className="ml-1 text-11.5 text-slate-500" title="The crawler read most of its links; the next refresh fills any gap">{String(c.quality).replace(/_/g, ' ')}</span>}</td>
                <td className="px-3 whitespace-nowrap text-slate-600">{c.added_at ? new Date(c.added_at).toLocaleDateString() : '—'}</td>
                <td className="px-3 whitespace-nowrap text-slate-600">{c.last_synced_at ? new Date(c.last_synced_at).toLocaleDateString() : '—'}</td>
                <td className="px-3 whitespace-nowrap text-slate-600">{c.next_refresh_at ? new Date(c.next_refresh_at).toLocaleDateString() : '—'}</td>
                <td className="pl-3 text-right" onClick={e => e.stopPropagation()}><Button size="sm" onClick={() => setViewComp(c.domain)}>View links</Button></td>
              </tr>))}</tbody>
          </table></div>
        </Card>)}
      <CompetitorLinks b={b} comp={viewComp} onClose={() => setViewComp(null)} />
      <ErrorNote>{r.error && /not found/i.test(r.error.message) && comp ? `The backlink crawler has no data for ${comp} yet. A competitor is sent to it when it is chosen, and the crawler needs time to find its links. Try again later, or pick All competitors.` : r.error?.message}</ErrorNote>

      {r.loading ? <SkList rows={4} /> : d && !choices.length ? (
        <Card><GapNote>The crawler has no competitors for {d.business_domain} yet. Find them under SEO → Competitors: they are sent to the crawler when saved.</GapNote></Card>
      ) : g && (
        <>
          {warnings.length > 0 && (
            <details className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800 ring-1 ring-inset ring-amber-200">
              <summary className="flex cursor-pointer list-none items-center gap-2 font-medium"><Info size={14} className="shrink-0" />The crawler is still exploring some of these sites, so the gap may be incomplete. <span className="ml-auto font-normal underline">Details</span></summary>
              <p className="mt-1.5 text-slate-600">{g.coverage?.basis}.</p>
              <ul className="mt-1 list-disc pl-5 text-slate-600">{warnings.slice(0, 6).map(w => <li key={w}>{w}</li>)}</ul>
            </details>
          )}
          <Card pad={false}>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2.5">
              <button type="button" className={pill(tab === 'sites')} aria-pressed={tab === 'sites'} onClick={() => setTab('sites')}>Websites to get links from <span className="opacity-70">{opps.length}</span></button>
              <button type="button" className={pill(tab === 'pages')} aria-pressed={tab === 'pages'} onClick={() => setTab('pages')}>Pages that link to them <span className="opacity-70">{pages.length}</span></button>
              {tab === 'sites' && <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-12.5 text-slate-700" title="Sites that link to two or more of your competitors are the strongest signal they would link to you too"><input type="checkbox" checked={strong} onChange={e => setStrong(e.target.checked)} />Linked by 2+ competitors <span className="text-slate-400">({strongN})</span></label>}
              <p className="ml-auto text-12 text-slate-500">{tab === 'sites' ? (comp ? `Sites that link ${comp} but not you` : 'Sites that link your competitors but not you') : 'The exact pages, the competitor page they link to and the words used'}</p>
            </div>
            <div className="px-4 pb-1 pt-3">
              {tab === 'sites' ? (!opps.length ? <GapNote>No gap found yet. As the crawler finds more links to your competitors, sites appear here.</GapNote> : (
                <GapOppsTable rows={rowsSites} busy={busy} addToPlan={addToPlan} resetKey={`${comp}|${strong}`} site={siteName(b)} />
              )) : (!pages.length ? <GapNote>None yet.</GapNote> : <GapPagesTable rows={pages} resetKey={comp} site={siteName(b)} />)}
            </div>
            {g?.pagination && (
              <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">
                <span>Showing <b className="tabular-nums text-slate-900">{opps.length}</b> of <b className="tabular-nums text-slate-900">{g.pagination.total}</b> sites{g.data_complete === false && <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-11.5 font-semibold text-amber-800" title="A competitor is still being read by the crawler, so more sites will appear">still reading a competitor</span>}</span>
                {nextCursor && <Button size="sm" busy={more.busy} onClick={loadMore}>Show next {Math.min(500, g.pagination.total - opps.length)}</Button>}
              </div>)}
          </Card>
        </>
      )}
    </div>
  );
}

function Sites({ b }) {
  const base = `/businesses/${b.id}/backlink-intel`;
  const targets = useApi(`${base}/targets`);
  const bot = useApi(`${base}/bot`);
  const [domain, setDomain] = useState('');
  const [comp, setComp] = useState(false);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [ask, confirmNode] = useDoubleConfirm();
  const st = bot.data;
  const running = Boolean(st?.running);
  usePoll(() => bot.reload(true), running, 2500);
  const list = targets.data || [];
  const add = () => run('add', async () => { await api(`${base}/targets`, { method: 'POST', body: { domain, is_competitor: comp } }); setDomain(''); targets.reload(true); toast('Domain added'); });
  const remove = (t) => ask({ what: `the tracked domain ${t.domain}`, effect: 'It stops being monitored. Backlinks already found for it stay in your records.', onConfirm: () => run('rm', async () => { await api(`${base}/targets/${t.id}`, { method: 'DELETE' }); targets.reload(true); }) });
  const save = (patch) => run('save', async () => { await api(`${base}/bot`, { method: 'PUT', body: patch }); bot.reload(true); });
  const sync = () => run('sync', async () => { await api(`${base}/bot/run`, { method: 'POST' }); toast('Syncing from the crawler'); setTimeout(() => bot.reload(true), 800); });
  const addMine = () => run('mine', async () => { const r = await api(`${base}/targets/sync`, { method: 'POST' }); targets.reload(true); toast(r.added.length ? `Added ${r.added.length}: ${r.added.map(a => a.domain).join(', ')}` : 'Already up to date'); });
  const l = st?.last_stats && !st.last_stats.skipped ? st.last_stats : null;
  return (
    <>
      <Card title="Crawler sync" subtitle="Links are found by our own backlink crawler server. This copies what it found for your tracked sites into the project."
        action={st && <Badge tone={running ? 'blue' : st.source !== 'crawler' ? 'red' : st.config.enabled ? 'green' : 'gray'}>{running ? 'Syncing' : st.source !== 'crawler' ? 'Not connected' : st.config.enabled ? 'Scheduled' : 'Off'}</Badge>}>
        {st && st.source !== 'crawler' && <p className="text-13 text-amber-800">Our backlink crawler is not connected. Set CRAWLER_URL and CRAWLER_API_KEY in the backend settings and restart the backend.</p>}
        {st && st.source === 'crawler' && (
          <div className="grid gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex items-center gap-2 text-13 pb-2"><input type="checkbox" checked={st.config.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Sync automatically</label>
              <Field label="Every"><Select className={`${inputCls} !w-auto`} value={st.config.interval_minutes} onChange={(e) => save({ interval_minutes: Number(e.target.value) })}>{[15, 30, 60, 180, 360, 1440].map(n => <option key={n} value={n}>{n < 60 ? `${n} min` : `${n / 60} h`}</option>)}</Select></Field>
              <Button variant="primary" icon={running ? Loader2 : RefreshCw} busy={busy === 'sync' || running} disabled={running || !list.length} onClick={sync}>{running ? 'Syncing…' : 'Sync now'}</Button>
            </div>
            {l?.error && <p className="text-12.5 text-amber-700">The last sync stopped: {l.error}</p>}
            <p className="text-12 text-gray-500">{st.last_run_at ? <>Last sync {fmtDateTime(st.last_run_at)}{l ? `: ${l.links_read} links read for ${l.domains} domain(s), ${l.new_backlinks} new${l.seeded ? `, ${l.seeded} site(s) handed to the crawler to start looking` : ''}.` : '.'}</> : 'It has not synced yet.'}</p>
            <CrawlerStatusLine />
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
      </Card>
      <Card title="Tracked domains" subtitle="Your site and your competitors. Backlinks are collected for these.">
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <Field label="Domain"><input className={`${inputCls} !w-64`} placeholder="example.com" value={domain} onChange={(e) => setDomain(e.target.value)} /></Field>
          <label className="flex items-center gap-1.5 text-13 pb-2"><input type="checkbox" checked={comp} onChange={(e) => setComp(e.target.checked)} /> Competitor</label>
          <Button variant="primary" icon={Plus} busy={busy === 'add'} disabled={domain.trim().length < 3} onClick={add}>Add</Button>
          <Button icon={RefreshCw} busy={busy === 'mine'} onClick={addMine}>Add my website and saved competitors</Button>
        </div>
        {confirmNode}
        {list.length === 0 ? <p className="py-6 text-center text-13 text-slate-500">Nothing tracked yet.</p> : list.map(t => (
          <div key={t.id} className="flex items-center gap-3 py-2 border-b border-slate-100 text-13">
            <span className="flex-1 text-slate-900">{t.domain}</span>
            <Badge tone={t.is_competitor ? 'amber' : 'green'}>{t.is_competitor ? 'Competitor' : 'Your site'}</Badge>
            <button type="button" className="text-slate-400 hover:text-red-500 cursor-pointer" aria-label={`Remove ${t.domain}`} onClick={() => remove(t)}><Trash2 size={14} /></button>
          </div>
        ))}
      </Card>
      {toastNode}
    </>
  );
}

function CrawlerStatusLine() {
  const st = useApi('/backlink-intel/crawler/status');
  const d = st.data;
  if (st.error) return <div className="text-12.5 text-amber-700">{st.error.message}</div>;
  if (!d) return null;
  const ok = d.workers.length > 0 && d.workers.every(w => w.healthy);
  return (
    <div className="text-12.5 text-gray-600 flex flex-wrap items-center gap-x-3 gap-y-1">
      <Badge tone={d.paused ? 'amber' : ok ? 'green' : 'amber'}>{d.paused ? 'Crawler paused' : ok ? 'Crawler running' : 'Crawler needs attention'}</Badge>
      <span>{Number(d.discovered_domains).toLocaleString()} websites known · {Number(d.discovered_urls).toLocaleString()} pages found · {Number(d.outgoing_links).toLocaleString()} links recorded</span>
    </div>
  );
}

export default function BacklinkHubPage() {
  const { view } = useParams();
  if (!VIEWS[view]) return <Navigate to="/backlinks/links" replace />;
  const [title, subtitle] = VIEWS[view];
  return (
    <SeoShell step="links" title={title} subtitle={subtitle} hideTitle={view === 'overview'}>
      {(b) => <Body b={b} view={view} />}
    </SeoShell>
  );
}

const OWN_DATA = ['links', 'overview', 'graph', 'anchors', 'pages', 'outbound', 'authority', 'countries', 'types', 'attributes']; // the tabs that read their own data, not the summary of the links list
const TABS = [['overview', 'Overview'], ['graph', 'Network graph'], ['links', 'Backlinks'], ['anchors', 'Anchors'], ['domains', 'Referring domains'], ['pages', 'Indexed pages'], ['outbound', 'Outbound domains']];

/** The tabs of the one Backlinks page: the overview, the links, the sites, the graph, the anchors, the pages, what you link to, a bulk check and a bulk check. The other pages (link opportunities, competitor gap, tracked sites) have their own pages. */
function BacklinkTabs({ view }) {
  return (
    <div className="rounded-t-xl border-b border-slate-200 bg-white px-4 pt-1">
      <LinkTabs label="Backlinks" className="!mb-0 !border-b-0" active={view} tabs={[...TABS.map(([k, l]) => ({ id: k, label: l, to: `/backlinks/${k}` })), { id: 'bulk', label: 'Bulk analysis', to: '/backlink-checker', title: 'Check any list of links at once' }]} />
    </div>
  );
}

function Body({ b, view }) {
  const s = useApi(`/businesses/${b.id}/backlink-hub/summary`);
  const key = `${b.id}-${s.data?.totals?.live ?? 'x'}-${s.data?.useful?.useful ?? 'x'}-${s.data?.moz?.configured}-${s.data?.totals?.avg_da ?? 'x'}`;
  const V = { overview: BacklinkOverview, graph: GraphTab, anchors: AnchorsTab, pages: PagesTab, outbound: OutboundTab, authority: AuthorityTab, countries: CountriesTab, types: TypesTab, attributes: AttributesTab, links: BacklinksList, domains: Domains, opportunities: Opportunities, gap: CompetitorGap, sites: Sites }[view];
  const main = false; // the Backlinks list has its own figures on top
  const ov = useApi(view === 'overview' ? `/businesses/${b.id}/backlink-hub/overview?months=0` : null); // the same read the overview makes: the heading shows the site and what was found today
  const od = ov.data?.state === 'ok' ? ov.data : null;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      {view === 'overview' && (
        <div className="-mb-2">
          <h1 className="flex flex-wrap items-center gap-2 text-24 font-bold leading-tight text-slate-900">Backlinks:
            {od ? <a href={`https://${od.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-slate-600 hover:text-indigo-700 hover:underline" title="Open the website">{od.domain}<ExternalLink size={17} className="text-slate-400" /></a> : <span className="inline-block h-6 w-44 animate-pulse rounded bg-slate-200 align-middle" />}</h1>
          {od && <p className="mt-1.5 flex items-center gap-1.5 text-13.5 text-slate-700">Live Update: {od.totals.new_links_today ? <Link to="/backlinks/links?tab=new" className="font-medium text-sky-600 hover:underline">{od.totals.new_links_today} backlink{od.totals.new_links_today === 1 ? '' : 's'}</Link> : <span>no new backlinks</span>} found today
            <Tip text="Backlinks our crawler found for the first time today. The crawler reads new pages all day, so the number can grow."><span className="cursor-help text-slate-400">ⓘ</span></Tip></p>}
        </div>)}
      <BacklinkTabs view={view} />
      {view !== 'sites' && !OWN_DATA.includes(view) && (s.data ? <><Summary s={s.data} b={b} reload={s.reload} compact main={main} />{main && <Setup s={s.data} />}</> : s.error ? <Card><ErrorNote>{s.error.message}</ErrorNote></Card> : <SkList rows={3} />)}
      {(view === 'sites' || OWN_DATA.includes(view) || !s.data || s.data.state === 'ok') && <V key={key} b={b} />}
      {main && s.data && <Used s={s.data} />}
    </div>
  );
}
