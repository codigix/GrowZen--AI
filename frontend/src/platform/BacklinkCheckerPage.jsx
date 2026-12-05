import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Tip from './Tip';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ClipboardPaste, Download, ExternalLink, HelpCircle, Link2, Loader2, RefreshCw, Repeat, Search, ShieldCheck, Timer, Trash2, XCircle } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { SeoShell, Button, Modal } from './SeoUi';
import Select from '../components/Select';
import { api, useApi } from './seoApi';
import LinkDetail from './BacklinkLinkDetail';
import useBrowserCheck from './useBrowserCheck';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';

const arr = (v) => (Array.isArray(v) ? v : []);
const when = (iso) => { if (!iso) return '—'; const t = new Date(iso); return Number.isNaN(t.getTime()) ? '—' : t.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }); };
const Card = ({ children, className = '' }) => <section className={`bg-white rounded-xl border border-slate-200 shadow-sm min-w-0 ${className}`}>{children}</section>;
const Chip = ({ children, cls = 'bg-slate-100 text-slate-700', title }) => <span title={title} className={`inline-flex items-center gap-1 text-12 rounded-full px-2.5 py-1 leading-none font-medium whitespace-nowrap ${cls}`}>{children}</span>;
const BAND = { toxic: ['Toxic', 'bg-red-50 text-red-700'], potential: ['Potentially toxic', 'bg-orange-100 text-orange-800'], clean: ['Non-toxic', 'bg-emerald-50 text-emerald-700'], unknown: ['Not judged', 'bg-slate-100 text-slate-600'] };
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const DAY30 = 30 * 86400000;
const auditLine = (a) => (a && a.backlinks ? `Backlink Audit updated: ${a.verified} backlink${a.verified === 1 ? '' : 's'} verified, ${a.lost_pending} waiting for a second check before they count as lost, ${a.lost} lost${a.broken_target ? `, ${a.broken_target} pointing to a page of yours that does not load` : ''}.` : '');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

const numOf = (v) => (v == null || v === '' ? null : Number(v));
const SPAM_RANK = { clean: 0, check: 1, risky: 2 };
const checkValue = (r, k) => ({
  page: host(r.source_url), status: r.expired ? 'Expired' : r.lost ? 'Link lost' : r.state, follow: r.follow, anchor: r.link?.anchor, category: r.category?.label,
  indexable: r.page_noindex == null ? null : r.page_noindex ? 0 : 1, google: r.google == null ? null : r.google.indexed ? 1 : 0, rank: numOf(r.domain_rank),
  sitelinks: numOf(r.site?.links), linkedby: numOf(r.site?.linked_by), spamreport: r.spam_report ? (SPAM_RANK[r.spam_report.level] ?? null) : null,
  da: numOf(r.moz?.da ?? r.scores?.da), pa: numOf(r.moz?.pa ?? r.scores?.pa), spam: numOf(r.moz?.spam ?? r.scores?.spam), refdomains: numOf(r.moz?.ref_domains),
  checked: r.checked_at ? Date.parse(r.checked_at) : null, tox: r.tox ? r.tox.score ?? null : null
})[k];
const HEAD_KEY = { 'Linking page': 'page', Status: 'status', Toxicity: 'tox', 'Link type': 'follow', 'Anchor text': 'anchor', 'Kind of site': 'category', Indexable: 'indexable', 'In Google': 'google', 'Domain rank': 'rank', 'Links from site': 'sitelinks', 'Linked by': 'linkedby', 'Spam report': 'spamreport', DA: 'da', PA: 'pa', Spam: 'spam', 'Ref. domains': 'refdomains', Checked: 'checked' };
const DESC_FIRST = new Set(['tox', 'rank', 'sitelinks', 'linkedby', 'da', 'pa', 'refdomains', 'checked']);

function State({ r }) {
  const hand = r.manual ? <span className="ml-1 text-10.5 font-semibold text-slate-500" title={r.manual_note ? `Checked by hand: ${r.manual_note}` : 'Checked by hand'}>by hand</span> : null;
  const chip = <StateChip r={r} />;
  return hand ? <span className="inline-flex items-center">{chip}{hand}</span> : chip;
}

function StateChip({ r }) {
  if ((r.state === 'working' || r.state === 'link_missing') && !r.lost && r.target_status >= 400) return <Chip cls="bg-orange-100 text-red-700" title={`The linking page opens, but your page it points to answers ${r.target_status} (not found or broken): the link brings nobody and passes no value`}><AlertTriangle size={12} />Destination broken</Chip>;
  if (r.expired) return <Chip cls="bg-amber-100 text-amber-900" title={`The link lived ${r.lifespan_days != null ? `${r.lifespan_days} days` : 'for a while'} and is gone. This site deletes posts after about ${r.expires_days || 30} days: it ran out, it was not removed against you. Post it again.`}><Timer size={12} />Expired{r.lifespan_days != null ? ` · ${r.lifespan_days}d` : ''}</Chip>;
  if (r.lost) return <Chip cls="bg-red-50 text-red-700" title="It worked at the check before and is gone now"><XCircle size={12} />Link lost</Chip>;
  if (r.state === 'working' && r.days_left != null && r.days_left <= 7) return <Chip cls="bg-amber-50 text-amber-800" title={`This site deletes posts after ${r.expires_days} days. It ends on ${r.expires_on}. Post the link again before then.`}><Timer size={12} />{r.days_left <= 0 ? 'Expires today' : `Expires in ${r.days_left}d`}</Chip>;
  if (r.state === 'working') return <Chip cls="bg-emerald-50 text-emerald-700" title={r.note || 'The page loads and has your link'}><CheckCircle2 size={12} />Working{r.evidence === 'mention' ? ' (domain mentioned)' : r.evidence === 'brand' ? ' (brand named)' : ''}</Chip>;
  if (r.state === 'link_missing') return <Chip cls="bg-amber-50 text-amber-800" title={r.mention ? 'Your domain is on the page as text, but not as a link' : 'The page opens but has no link to your site'}><XCircle size={12} />Link missing{r.mention ? ' (text only)' : ''}</Chip>;
  if (r.state === 'unconfirmed') return <Chip cls="bg-violet-50 text-violet-700" title={r.error}><HelpCircle size={12} />{r.block === 'js' ? 'JavaScript page' : 'Blocked by the site'}</Chip>;
  return <Chip cls="bg-red-50 text-red-700" title={r.error}><AlertTriangle size={12} />Page error{r.http_status ? ` ${r.http_status}` : ''}</Chip>;
}

const FOLLOW = { dofollow: ['Follow', 'bg-emerald-50 text-emerald-700'], nofollow: ['Nofollow', 'bg-slate-100 text-slate-700'], sponsored: ['Sponsored', 'bg-slate-100 text-slate-700'], ugc: ['UGC', 'bg-slate-100 text-slate-700'] };
const Moz = ({ v, on }) => (v == null ? <span className="text-slate-300" title={on ? 'No figure yet: press “Get DA, PA and Spam” above the table, or DataForSEO has no data for this page' : 'Needs a Moz or DataForSEO key'}>—</span> : <span className="tabular-nums text-slate-800">{v}</span>);

/** Why a figure is missing for a page, in a few words and in full: shown instead of a bare dash. */
const reasonOf = (r, what) => {
  if (!r.state) return ['Not checked yet', 'Press Check to open this page and read it.'];
  if (r.expired) return ['Expired', `This site deletes posts after about ${r.expires_days || 30} days. Post the link again.`];
  if (r.lost) return ['Link gone', 'The link worked at the check before and is gone now.'];
  if (r.state === 'unconfirmed') return [r.block === 'js' ? 'Needs JavaScript' : 'Site blocked the check', r.error || 'The site refuses automated checks. Use “From source” to paste the page source and read it from there.'];
  if (r.state === 'page_error') return [`Page error${r.http_status ? ` ${r.http_status}` : ''}`, r.error || 'The page could not be opened.'];
  if (what === 'kind') return ['Not classified', 'The kind of site could not be worked out from what the page shows.'];
  if (r.state === 'link_missing') return ['No link on the page', r.mention ? 'Your domain is on the page as text, but not as a link.' : 'The page opens but has no link to your site.'];
  return ['No data', r.note || 'Nothing was read for this.'];
};
const NoData = ({ r, what }) => { const [label, why] = reasonOf(r, what); return <Tip text={why} wide><span tabIndex={0} className="cursor-help text-12 italic text-slate-400 outline-none">{label}</span></Tip>; };
const IconBtn = ({ icon: Icon, tip, tone = 'text-slate-500 hover:text-indigo-700 hover:bg-indigo-50', busy, ...rest }) => <Tip text={tip} wide align="right"><button type="button" aria-label={tip} {...rest} className={`inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-md transition-colors disabled:cursor-default disabled:opacity-40 ${tone}`}>{busy ? <Loader2 size={15} className="animate-spin" /> : <Icon size={15} />}</button></Tip>;

const AGO = (iso) => (iso ? Math.floor((Date.now() - Date.parse(iso)) / 86400000) : null);
const ADDED = [
  ['any', 'Added: any time', () => true],
  ['d7', 'Added: last 7 days', p => AGO(p.first_seen) != null && AGO(p.first_seen) < 7],
  ['d30', 'Added: last 30 days', p => AGO(p.first_seen) != null && AGO(p.first_seen) < 30],
  ['d90', 'Added: last 90 days', p => AGO(p.first_seen) != null && AGO(p.first_seen) < 90],
  ['y1', 'Added: last 12 months', p => AGO(p.first_seen) != null && AGO(p.first_seen) < 365],
];
const RESULTS = [
  ['any', 'Result: any', () => true],
  ['never', 'Never checked', p => !p.state],
  ['stale', 'Not checked in 30+ days', p => !!p.state && (AGO(p.checked_at) ?? 0) >= 30],
  ['bad', 'Broken or lost', p => p.lost || p.state === 'link_missing' || p.state === 'page_error'],
  ['unc', 'Blocked by the site', p => p.state === 'unconfirmed'],
];
const MODES = [['period', 'Recent or problem links', 'Check the links added lately, or the ones that failed last time'], ['paste', 'Paste links', 'Check one link or a list you paste'], ['domain', 'Referring domains', 'Check all the links of the domains you tick'], ['all', 'Check all backlinks', 'Open every page that links to you'], ['seed', 'Find more backlinks', 'Give the crawler pages or domains to explore: it looks for links to your site on them']];

/** What to check: one link, a list, the links of some referring domains, the links of a period or of a last result, or everything. Each choice says how many pages it will open before it is pressed. */
function CheckPanel({ d, scope, mode, setMode, text, setText, target, setTarget, note, busy, job, checking, checkRows, checkAll, onSeed }) {
  const [seeds, setSeeds] = useState('');
  const [seedBusy, setSeedBusy] = useState(false);
  const [seedRes, setSeedRes] = useState(null);
  const seedList = seeds.split(/[\s,]+/).filter(Boolean);
  const [one, setOne] = useState('');
  const [open, setOpen] = useState(false); // the window of the chosen way to check
  const [added, setAdded] = useState('d30');
  const [result, setResult] = useState('any');
  const [pq, setPq] = useState('');
  const [dq, setDq] = useState('');
  const [doms, setDoms] = useState(() => new Set());
  const pages = scope?.pages || [];
  const on = (k) => checking.has(k); // this button's own check is running
  const toRows = (list) => list.map(p => ({ source_url: p.url, id: p.url }));
  const listed = new Set(text.split(/\s+/).map(x => x.trim()).filter(Boolean)).size;
  const addedF = (ADDED.find(x => x[0] === added) || ADDED[0])[2];
  const resultF = (RESULTS.find(x => x[0] === result) || RESULTS[0])[2];
  const periodPages = useMemo(() => { const n = pq.trim().toLowerCase(); return pages.filter(p => addedF(p) && resultF(p) && (!n || p.url.toLowerCase().includes(n) || (p.domain || '').toLowerCase().includes(n))); }, [pages, added, result, pq]); // eslint-disable-line react-hooks/exhaustive-deps
  const domList = useMemo(() => (scope?.domains || []).filter(x => !dq.trim() || x.domain.includes(dq.trim().toLowerCase())), [scope, dq]);
  const chosen = pages.filter(p => doms.has(p.domain));
  const sum = (list) => list.reduce((n, p) => n + (p.links || 0), 0);
  const isUrl = /^https?:\/\/\S+\.\S+/i.test(one.trim()) || /^[a-z0-9.-]+\.[a-z]{2,}\/\S*$/i.test(one.trim());
  const go = (list, key) => checkRows(toRows(list), key);
  const bigBtn = (label, n, links, onClick, off, key) => <Button variant="primary" icon={on(key) ? Loader2 : ShieldCheck} disabled={on(key) || off || !n} onClick={onClick}>{on(key) ? 'Checking…' : `${label} (${n} page${n === 1 ? '' : 's'}${links ? `, ${links} backlink${links === 1 ? '' : 's'}` : ''})`}</Button>;
  return (
    <Card className="p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h3 className="flex items-center gap-2 text-15 font-semibold text-slate-900"><Link2 size={16} className="text-indigo-600" />Check your backlinks</h3>
          <p className="mt-0.5 text-12.5 text-slate-500">Each page is opened live, and the result updates the Backlink Audit.</p></div>
        <div className="flex flex-wrap gap-2 text-12"><Chip cls="bg-slate-100 text-slate-700" title="Pages that link to your site, found by our crawler">{scope ? `${scope.total_pages} pages · ${scope.total_links} backlinks known` : 'Reading the list…'}</Chip></div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="What to check">
        {MODES.map(([k, l, hint]) => <Button key={k} size="sm" variant={k === 'all' ? 'primary' : 'secondary'} icon={k === 'all' ? ShieldCheck : k === 'paste' ? Link2 : k === 'domain' || k === 'seed' ? Search : RefreshCw} title={hint} onClick={() => { setMode(k); setOpen(true); }}>{l}</Button>)}
        <label className="ml-auto flex items-center gap-2 text-12 text-slate-500">Links must point to<input id="bc-target" value={target} onChange={e => setTarget(e.target.value)} placeholder="yoursite.com" className="h-8 w-48 rounded-md border border-slate-300 px-2 text-12.5 text-slate-800 outline-none focus:border-indigo-500" /></label>
      </div>
      {!open && note && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-13 text-slate-700" role="status">{note}</p>}

      <Modal open={open} onClose={() => setOpen(false)} width={mode === 'domain' ? 'max-w-4xl' : 'max-w-2xl'} title={(MODES.find(x => x[0] === mode) || MODES[0])[1]} footer={<Button onClick={() => setOpen(false)}>Close</Button>}>
        {mode === 'period' && <p className="mb-3 text-13 text-slate-600">Choose which links to open. The button shows how many pages and backlinks it will check.</p>}
        {mode === 'domain' && <p className="mb-3 text-13 text-slate-600">Tick the referring domains whose links you want to open.</p>}
        {mode === 'all' && <p className="mb-3 text-13 text-slate-600">Opens every page that links to you, one after another, in the background.</p>}
        {mode === 'seed' && <p className="mb-3 text-13 text-slate-600">Give pages or whole sites (one per line). Our crawler explores them first and finds the links they hold to your website. What it finds appears in Backlinks, ready to check here.</p>}
        <div>
          {mode === 'seed' && (
            <div>
              <div className="mb-1 flex items-baseline justify-between"><label className="text-12 font-semibold text-slate-700" htmlFor="bc-seeds">Pages or domains to explore <span className="font-normal text-slate-500">(up to 100)</span></label><span className="text-12 tabular-nums text-slate-500">{seedList.length} listed</span></div>
              <textarea id="bc-seeds" rows={4} value={seeds} onChange={e => setSeeds(e.target.value)} placeholder={'https://blog.example.com/best-clinics, example-directory.com'} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-13 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="primary" icon={seedBusy ? Loader2 : Search} disabled={seedBusy || !seedList.length} onClick={async () => { setSeedBusy(true); setSeedRes(null); try { setSeedRes(await onSeed(seedList)); } catch (e) { setSeedRes({ error: e.message || 'The crawler did not take the list.' }); } finally { setSeedBusy(false); } }}>{seedBusy ? 'Sending…' : `Send ${seedList.length || ''} to the crawler`.replace('Send  ', 'Send ')}</Button>
                {seeds.trim() && <button type="button" onClick={() => { setSeeds(''); setSeedRes(null); }} className="cursor-pointer text-13 font-semibold text-slate-500 hover:text-slate-800">Clear the list</button>}
              </div>
              {seedRes && (seedRes.error
                ? <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-13 text-rose-800" role="alert">{seedRes.error}</p>
                : <div className="mt-3 space-y-2" role="status">
                    <p className="text-13 text-slate-700">
                      {seedRes.queued > 0 && <><b className="text-emerald-700">{seedRes.queued}</b> sent to the crawler. </>}
                      {seedRes.already_added + seedRes.already_queued > 0 && <><b className="text-sky-700">{seedRes.already_added + seedRes.already_queued}</b> already added. </>}
                      {seedRes.rejected > 0 && <><b className="text-rose-700">{seedRes.rejected}</b> not accepted. </>}
                      The crawler explores them in the background: links to {seedRes.target_domain} it finds show up in Backlinks (press Find backlinks now there).
                    </p>
                    <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
                      {(seedRes.results || []).map(x => {
                        const T = { queued: ['Sent to the crawler', 'bg-emerald-50 text-emerald-700'], already_queued: ['Already added: waiting at the crawler', 'bg-sky-50 text-sky-700'], already_added: ['Already added', 'bg-sky-50 text-sky-700'], duplicate: ['Duplicate', 'bg-slate-100 text-slate-600'], rejected: ['Not accepted', 'bg-rose-50 text-rose-700'] }[x.status] || ['', 'bg-slate-100 text-slate-600'];
                        return (
                          <li key={x.seed} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-13">
                            <span className="min-w-0 flex-1 truncate font-mono text-12.5 text-slate-800" title={x.seed}>{x.seed}</span>
                            <span className={`rounded-full px-2 py-0.5 text-11.5 font-semibold ${T[1]}`} title={x.reason || ''}>{T[0]}{x.status === 'already_added' && x.at ? ` · ${new Date(x.at).toLocaleDateString()}` : ''}</span>
                            {x.status === 'rejected' && x.reason && <span className="w-full text-12 text-rose-700">{x.reason}</span>}
                          </li>);
                      })}
                    </ul>
                    {(seedRes.skipped || []).length > 0 && <p className="text-12.5 text-amber-800">Not an address, skipped: {seedRes.skipped.join(', ')}</p>}
                  </div>)}
            </div>)}
          {mode === 'paste' && (
            <div>
              <div className="mb-1 flex items-baseline justify-between"><label className="text-12 font-semibold text-slate-700" htmlFor="bc-urls">Paste one link or many <span className="font-normal text-slate-500">(one per line)</span></label><span className="text-12 tabular-nums text-slate-500">{listed} page{listed === 1 ? '' : 's'}{listed > d.limit ? ' · checked in the background' : ''}</span></div>
              <textarea id="bc-urls" rows={3} value={text} onChange={e => setText(e.target.value)} placeholder={'https://blog.example.com/best-salons\nhttps://directory.example/listing/yours'} className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-13 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Button variant="primary" icon={on('paste') ? Loader2 : Search} disabled={on('paste') || !listed} onClick={() => checkRows(text.split(/\s+/).filter(Boolean).map(u => ({ source_url: u, id: u })), 'paste')}>{`Check ${listed || ''} link${listed === 1 ? '' : 's'}`.replace('Check  ', 'Check ')}</Button>
                {text.trim() && <button type="button" onClick={() => setText('')} className="cursor-pointer text-13 font-semibold text-slate-500 hover:text-slate-800">Clear the list</button>}
              </div>
            </div>)}

          {mode === 'domain' && (
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <label className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={dq} onChange={e => setDq(e.target.value)} placeholder="Find a referring domain" aria-label="Find a referring domain" className="h-9 w-56 rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-13 outline-none focus:border-indigo-500" /></label>
                <span className="text-12.5 text-slate-500">{domList.length} referring domain{domList.length === 1 ? '' : 's'}</span>
                <span className="flex-1" />
                {doms.size > 0 && <button type="button" onClick={() => setDoms(new Set())} className="cursor-pointer text-12.5 font-semibold text-slate-500 hover:text-slate-800">Clear</button>}
                {bigBtn(`Check ${doms.size || ''} selected domain${doms.size === 1 ? '' : 's'}`.replace('Check  ', 'Check '), chosen.length, sum(chosen), () => go(chosen, 'domains'), !doms.size, 'domains')}
              </div>
              <div className="max-h-72 overflow-auto rounded-lg ring-1 ring-slate-200">
                <table className="w-full text-13"><thead className="sticky top-0 bg-slate-50 text-12 text-slate-600"><tr>
                  <th className="w-9 px-3 py-2"><input type="checkbox" aria-label="Select every domain in this list" className="h-4 w-4 cursor-pointer rounded border-slate-300" checked={domList.length > 0 && domList.every(x => doms.has(x.domain))} onChange={e => setDoms(prev => { const n = new Set(prev); domList.forEach(x => (e.target.checked ? n.add(x.domain) : n.delete(x.domain))); return n; })} /></th>
                  <th className="px-2 py-2 text-left font-semibold">Referring domain</th><th className="px-2 py-2 text-right font-semibold">Pages</th><th className="px-2 py-2 text-right font-semibold">Backlinks</th><th className="px-2 py-2 text-right font-semibold">Checked</th><th className="px-2 py-2 text-right font-semibold">Working</th><th className="px-2 py-2 text-right font-semibold">Broken</th><th className="px-2 py-2 text-left font-semibold">Last checked</th><th className="px-2 py-2" /></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {!domList.length && <tr><td colSpan={9} className="px-4 py-6 text-center text-slate-500">{scope ? 'No referring domain matches.' : 'Reading the list…'}</td></tr>}
                    {domList.map(x => (
                      <tr key={x.domain} className="hover:bg-slate-50"><td className="px-3 py-1.5"><input type="checkbox" aria-label={`Select ${x.domain}`} className="h-4 w-4 cursor-pointer rounded border-slate-300" checked={doms.has(x.domain)} onChange={() => setDoms(prev => { const n = new Set(prev); if (n.has(x.domain)) n.delete(x.domain); else n.add(x.domain); return n; })} /></td>
                        <td className="px-2 py-1.5 font-medium text-slate-900">{x.domain}</td><td className="px-2 py-1.5 text-right tabular-nums">{x.pages}</td><td className="px-2 py-1.5 text-right tabular-nums">{x.links}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-slate-600">{x.checked}/{x.pages}</td><td className="px-2 py-1.5 text-right tabular-nums text-emerald-700">{x.working || <span className="text-slate-300">0</span>}</td><td className="px-2 py-1.5 text-right tabular-nums text-red-600">{x.broken || <span className="text-slate-300">0</span>}</td>
                        <td className="whitespace-nowrap px-2 py-1.5 text-12 text-slate-500">{x.checked_at ? when(x.checked_at) : 'never'}</td>
                        <td className="px-2 py-1.5 text-right"><button type="button" disabled={pages.some(p => p.domain === x.domain && on(p.url))} onClick={() => go(pages.filter(p => p.domain === x.domain))} aria-label={`Check the links of ${x.domain}`} className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md bg-indigo-600 px-2.5 text-12 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{pages.some(p => p.domain === x.domain && on(p.url)) && <Loader2 size={12} className="animate-spin" />}Check</button></td></tr>))}
                  </tbody></table>
              </div>
            </div>)}

          {mode === 'period' && (
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-[200px] flex-1 max-w-xs"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={pq} onChange={e => setPq(e.target.value)} placeholder="Search a page or domain" aria-label="Search the links to check" className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-13 outline-none focus:border-indigo-500" /></label>
              <Select value={added} onChange={e => setAdded(e.target.value)} aria-label="When the link was added" className="h-9 w-48 rounded-lg border border-slate-300 bg-white px-2.5 text-13">{ADDED.map(([k, l, f]) => <option key={k} value={k}>{l}{k === 'any' ? '' : ` (${pages.filter(f).length})`}</option>)}</Select>
              <Select value={result} onChange={e => setResult(e.target.value)} aria-label="Result of the last check" className="h-9 w-56 rounded-lg border border-slate-300 bg-white px-2.5 text-13">{RESULTS.map(([k, l, f]) => <option key={k} value={k}>{l}{k === 'any' ? '' : ` (${pages.filter(f).length})`}</option>)}</Select>
              {(pq || added !== 'd30' || result !== 'any') && <button type="button" onClick={() => { setPq(''); setAdded('d30'); setResult('any'); }} className="cursor-pointer text-12.5 font-semibold text-slate-500 hover:text-slate-800">Reset</button>}
              <span className="flex-1" />
              <span className="text-12.5 text-slate-500">{periodPages.length ? `${new Set(periodPages.map(p => p.domain)).size} referring domains` : 'No link matches these filters.'}</span>
              <Button variant="primary" icon={on('period') ? Loader2 : ShieldCheck} disabled={on('period') || !periodPages.length} onClick={() => go(periodPages, 'period')}>{on('period') ? 'Checking…' : `Check ${periodPages.length} page${periodPages.length === 1 ? '' : 's'} · ${sum(periodPages)} backlinks`}</Button>
            </div>)}

          {mode === 'all' && (
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary" icon={job?.running ? Loader2 : ShieldCheck} disabled={busy || job?.running} onClick={checkAll} title="Open every page our crawler found that links to you, plus the pages saved here, and report on each one">{job?.running ? 'Checking all backlinks…' : `Check all my backlinks${scope ? ` (${scope.total_pages} pages, ${scope.total_links} backlinks)` : ''}`}</Button>
              <span className="text-12.5 text-slate-500">New links found by the crawler since the last check are included. It runs in the background in batches.</span>
            </div>)}
        </div>
        {(checking.size > 0 || job?.running) && (
          <div className="mt-4 rounded-lg bg-indigo-50 px-3.5 py-2.5 text-13 text-indigo-900 ring-1 ring-indigo-200" role="status">
            <div className="flex items-center gap-2 font-semibold"><Loader2 size={14} className="animate-spin" />{job?.running ? `Checking ${job.done} of ${job.total} pages…` : `Opening ${checking.size} page${checking.size === 1 ? '' : 's'} now…`}</div>
            {job?.running && <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={job.total} aria-valuenow={job.done}><div className="h-full rounded-full bg-indigo-500" style={{ width: `${job.total ? Math.round((100 * job.done) / job.total) : 0}%` }} /></div>}
            {job?.running && <div className="mt-1.5 text-12 text-indigo-800">{job.working} working · {job.missing} link missing · {job.errors} errors{job.unconfirmed > 0 ? ` · ${job.unconfirmed} blocked` : ''}</div>}
          </div>)}
        {note && <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-13 text-slate-700" role="status">{note}</p>}
      </Modal>
    </Card>
  );
}

export function BacklinkChecker({ b }) {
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
  const [job, setJob] = useState(null); // the whole check running in the background
  const [showProblems, setShowProblems] = useState(true);
  const [band, setBand] = useState('all');
  const [mode, setMode] = useState('period');
  const [scope, setScope] = useState(null); // every page that can be checked, with its domain, its backlinks and its last result
  const [domFilter, setDomFilter] = useState('');
  const [view, setView] = useState('pages');
  const [srcRow, setSrcRow] = useState(null); // the page whose source is being pasted
  const [srcHtml, setSrcHtml] = useState('');
  const [srcBusy, setSrcBusy] = useState(false);
  const [srcErr, setSrcErr] = useState('');
  const [toxJob, setToxJob] = useState(null); // judging the toxicity of the linking sites, in the background
  const [showMore, setShowMore] = useState(false); // the extra columns of the list
  const [picked, setPicked] = useState(() => new Set()); // the pages ticked for a bulk action
  const [checking, setChecking] = useState(() => new Set()); // the rows being checked now
  const [newOnly, setNewOnly] = useState(false);
  const audit = useApi(`/businesses/${b.id}/backlink-hub/audit/report`); // the toxicity of each linking site, the same reading the Backlink Audit uses
  const load = useCallback(async () => {
    api(`/businesses/${b.id}/backlink-check/scope`).then(setScope).catch(() => { });  // beside the saved checks: what else can be checked
    try { const r = await api(`/businesses/${b.id}/backlink-check`); setD(r); setTarget(t => t || r.default_target || ''); setError(''); } catch (e) { setError(e.message || 'Could not load the saved checks.'); }
  }, [b.id]);
  useEffect(() => { setD(null); load(); }, [load]);
  const [showInstall, setShowInstall] = useState(false);
  const bx = useBrowserCheck({ base: `/businesses/${b.id}/backlink-check`, target, onSaved: load, onNote: setNote }); // pages that refuse the server, read in the person's own browser

  const run = async (sources) => {
    const list = [...new Set(sources.map(s => s.trim()).filter(Boolean))];
    if (!list.length) { setNote('Add at least one page address to check.'); return; }
    setBusy(true); setNote('');
    try {
      const r = await api(`/businesses/${b.id}/backlink-check`, { method: 'POST', body: { target: target.trim() || null, sources: list.slice(0, d?.limit || 25) }, timeout: 170000 });
      setNote([r.note, auditLine(r.audit)].filter(Boolean).join(' '));
      await load();
    } catch (e) { setNote(e.message || 'The check did not finish.'); } finally { setBusy(false); }
  };
  const fromCrawler = async () => {
    setBusy(true); setNote('');
    try { const r = await api(`/businesses/${b.id}/backlink-check/candidates`); if (r.urls?.length) setText(r.urls.slice(0, d?.limit || 25).join('\n')); setNote(r.note || (r.total_found > r.urls.length ? `Our crawler found ${r.total_found} pages that link to you. The first ${r.urls.length} were added to the list; press “Check all my backlinks” to check all ${r.total_found}.` : `${r.urls.length} pages found by the crawler were added to the list: press Check links.`)); } catch (e) { setNote(e.message); } finally { setBusy(false); }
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
  const base = `/businesses/${b.id}/backlink-check`;
  useEffect(() => { api(`${base}/run-all/status`).then(setJob).catch(() => { }); }, [base]);  // a check started earlier may still be running
  useEffect(() => {
    if (!job?.running) return undefined;
    const t = setInterval(async () => {
      try { const st = await api(`${base}/run-all/status`); setJob(st); await load(); if (!st.running) setNote(st.error || `Checked ${st.done} of ${st.total} pages: ${st.working} working, ${st.missing} without your link, ${st.errors} errors${st.unconfirmed ? `, ${st.unconfirmed} could not be confirmed` : ''}.${st.cancelled ? ' Stopped before the end.' : ''} ${auditLine(st.audit)}`.trim()); } catch { /* the next tick tries again */ }
    }, 2500);
    return () => clearInterval(t);
  }, [job?.running, base, load]);
  const checkAll = async () => {
    setNote('');
    try { const r = await api(`${base}/run-all`, { method: 'POST' }); setJob(r); setNote(r.started ? `Checking ${r.total} pages in the background. The list fills as each batch finishes.` : 'A full check is already running.'); } catch (e) { setNote(e.message || 'The check could not start.'); }
  };
  const stopAll = async () => { try { setJob(await api(`${base}/run-all/cancel`, { method: 'POST' })); } catch (e) { setNote(e.message); } };
  const verdict = (r) => (r.expired ? 'expired: the site deleted the post, post the link again' : r.lost ? 'link lost' : r.state === 'working' ? (r.target_status >= 400 ? `the link is there but your page answers ${r.target_status} (broken)` : r.evidence === 'mention' || r.evidence === 'brand' ? `working: the page loads and ${r.evidence === 'mention' ? 'carries your domain' : 'names your brand'}, but has no link to your site` : `working${r.follow ? `, ${r.follow === 'dofollow' ? 'follow' : r.follow}` : ''}`) : r.state === 'link_missing' ? 'the page opens but your link is not on it' : r.state === 'unconfirmed' ? 'blocked: the site refuses automated checks, use “From source” on the row' : `page error${r.http_status ? ` ${r.http_status}` : ''}`);
  // Open the pages now: is the link there, follow or nofollow, does the page of yours load. The result is saved, shown on the row, and the Backlink Audit is updated.
  const checkRows = async (list, key) => {  // `key` names the button that was pressed (a panel button or the bulk one); a row or a domain is known by its own pages
    const urls = [...new Set(list.map(r => r.source_url))];
    if (!urls.length) return;
    const tag = [...list.map(r => r.id), key].filter(Boolean);
    setChecking(prev => new Set([...prev, ...tag])); setNote('');
    try {
      if (urls.length > 1 || urls.length > d.limit) {  // more than one page (a selection, a domain, a list): in the background, in batches, with progress; a blocked page can take a while
        const r = await api(`${base}/run-all`, { method: 'POST', body: { sources: urls } });
        setJob(r); setNote(r.started ? `Checking ${r.total} pages in the background. Each row updates as its batch finishes.` : `Another check is already running (${r.done} of ${r.total} pages done). Wait for it to finish or stop it, then press this again.`);
      } else {
        const r = await api(`${base}`, { method: 'POST', timeout: 170000, body: { target: target.trim() || null, sources: urls } });
        setNote(urls.length === 1 && r.rows?.[0] ? `${host(urls[0])}: ${verdict(r.rows[0])}. ${auditLine(r.audit)}`.trim() : `${r.summary.working} working, ${r.summary.missing} without your link, ${r.summary.errors} errors${r.summary.unconfirmed ? `, ${r.summary.unconfirmed} blocked` : ''}. ${auditLine(r.audit)}`.trim());
        await load();
      }
      if (key === 'bulk') setPicked(prev => (prev.size ? new Set() : prev));
    } catch (e) { setNote(e.message || 'The check did not finish.'); } finally { setChecking(prev => { const n = new Set(prev); tag.forEach(t => n.delete(t)); return n; }); }
  };
  // Links picked in the Backlinks list arrive here: the whole selection is checked at once, in the background, and the Backlinks list is updated as each batch is saved
  const [qs] = useSearchParams();
  const fromLinks = qs.get('from') === 'links';
  const started = React.useRef(false);
  useEffect(() => {
    if (!d || started.current || !fromLinks) return;
    started.current = true;
    let urls = [];
    try { urls = JSON.parse(sessionStorage.getItem('bc.queue') || '[]'); sessionStorage.removeItem('bc.queue'); } catch { urls = []; }
    if (urls.length) checkRows(urls.map(u => ({ source_url: u })), 'bulk');
  }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  // Posts on listing sites are deleted after about 30 days: such a link is Expired (not Lost), and the fix is to post it again.
  const [rp, setRp] = useState(null); // the links being re-posted
  const [rpUrl, setRpUrl] = useState('');
  const [rpBusy, setRpBusy] = useState(false);
  const setExpiry = async (list, days) => {
    const doms = new Set(list.map(r => r.dom));
    const ids = all.filter(r => doms.has(r.dom)).map(r => r.id);  // the whole site: they all expire alike
    try { await api(`${base}/expiry`, { method: 'PUT', body: { ids, days } }); await load(); setNote(days ? `${[...doms].join(', ')} marked as deleting posts after ${days} days (${ids.length} link${ids.length === 1 ? '' : 's'}). When one of its links goes it shows as Expired, and a countdown shows while it lives.` : 'That site no longer expires its links.'); }
    catch (e) { setNote(e.message || 'Could not save.'); }
  };
  const doRepost = async () => {
    setRpBusy(true);
    try {
      const r = await api(`${base}/repost`, { method: 'POST', timeout: 170000, body: { ids: rp.map(x => x.id), new_url: rp.length === 1 && rpUrl.trim() ? rpUrl.trim() : null } });
      const w = (r.rows || []).filter(x => x.state === 'working').length;
      setNote(`Re-posted ${r.rows.length} link${r.rows.length === 1 ? '' : 's'}: ${w} confirmed live now${r.rows.length - w ? `, ${r.rows.length - w} not seen yet (the site may need time to publish it: check again later)` : ''}. The 30-day clock starts again.`);
      setRp(null); setRpUrl(''); setPicked(new Set()); await load();
    } catch (e) { setNote(e.message || 'The re-post check did not finish.'); } finally { setRpBusy(false); }
  };
  // Pages or domains given to the crawler as seeds: it explores them for links to this site.
  const seedUrls = async (list) => api(`${base}/seed`, { method: 'POST', body: { seeds: list }, timeout: 60000 });
  // A site that refuses automated reads is checked from its source, copied from the browser: the link is looked for exactly as in a live check, the row is updated and so is the audit.
  const checkSource = async () => {
    setSrcBusy(true); setSrcErr('');
    try {
      const r = await api(`${base}/from-html`, { method: 'POST', timeout: 60000, body: { url: srcRow.source_url, html: srcHtml, target: target.trim() || null } });
      const row = r.rows?.[0];
      setNote(`${host(srcRow.source_url)}: ${row ? verdict(row) : r.result}. ${auditLine(r.audit)}`.trim());
      setSrcRow(null); setSrcHtml('');
      await load();
    } catch (e) { setSrcErr(e.message || 'The source could not be checked.'); } finally { setSrcBusy(false); }
  };
  useEffect(() => { api(`${base}/toxicity/status`).then(setToxJob).catch(() => { }); }, [base]);
  useEffect(() => {
    if (!toxJob?.running) return undefined;
    const t = setInterval(async () => {
      try { const st = await api(`${base}/toxicity/status`); setToxJob(st); if (!st.running) { audit.reload?.(true); setNote(st.error || `Toxicity found for ${st.total} site${st.total === 1 ? '' : 's'}.`); } } catch { /* the next tick tries again */ }
    }, 2500);
    return () => clearInterval(t);
  }, [toxJob?.running, base]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (job && !job.running && job.total > 0) api(`${base}/toxicity/status`).then(setToxJob).catch(() => { }); }, [job?.running]); // eslint-disable-line react-hooks/exhaustive-deps -- the sites of a finished check are judged by the server: follow it
  const judgeToxicity = async () => { setNote(''); try { setToxJob(await api(`${base}/toxicity`, { method: 'POST' })); } catch (e) { setNote(e.message || 'The toxicity could not be started.'); } };
  const remove = async (id) => { try { await api(`/businesses/${b.id}/backlink-check/${id}`, { method: 'DELETE' }); await load(); } catch (e) { setNote(e.message); } };

  const toxMap = useMemo(() => new Map((audit.data?.domains || []).map(x => [x.domain, { band: x.band || 'unknown', score: x.toxicity ?? null }])), [audit.data]);
  const all = useMemo(() => arr(d?.rows).map(r => {
    let h = hostOf(r.source_url), tox = null, dom = h;
    for (let parts = h.split('.'); parts.length >= 2; parts = parts.slice(1)) { const key = parts.join('.'); if (toxMap.has(key)) { tox = toxMap.get(key); dom = key; break; } }
    const first = r.crawler?.first_seen ? Date.parse(r.crawler.first_seen) : null;
    return { ...r, tox: tox || { band: 'unknown', score: null }, dom, isNew: !!first && Date.now() - first < DAY30 };
  }), [d, toxMap]);
  const isBroken = (r) => r.lost || r.state === 'link_missing' || r.state === 'page_error' || (r.state === 'working' && r.target_status >= 400);
  const rows = useMemo(() => all.filter(r => (!domFilter || r.dom === domFilter) && (status === 'all' || (status === 'lost' ? r.lost : status === 'broken' ? isBroken(r) : r.state === status)) && (band === 'all' || r.tox.band === band) && (!newOnly || r.isNew) && (follow === 'all' || (follow === 'nofollow' ? ['nofollow', 'sponsored', 'ugc'].includes(r.follow) : r.follow === follow)) && (!q.trim() || `${r.source_url} ${r.title || ''} ${r.link?.anchor || ''} ${r.category?.label || ''}`.toLowerCase().includes(q.trim().toLowerCase()))), [all, status, band, newOnly, follow, q, domFilter]);
  const { sorted, sort, onSort } = useSorted(rows, checkValue);
  useEffect(() => { setPicked(new Set()); }, [status, band, newOnly, follow, q, domFilter]);
  const pg = usePager(sorted, { size: 10, resetKey: `${status}|${band}|${newOnly}|${follow}|${q}|${domFilter}|${view}` });
  const csv = () => {
    const withMoz = d.moz || d.dfs || d.apify;
    const head = ['Source page', 'Page title', 'Status', 'HTTP status', 'Link type', 'Anchor text', 'Kind of site', 'Placement', 'Page indexable', 'Domain rank (0-10)', 'Links from this site', 'Linked by (sites)', ...(withMoz ? ['DA', 'PA', 'Spam score'] : []), ...(d.moz ? ['Referring domains'] : []), 'Target', 'Last checked', 'Times checked', 'Referring domain', 'Toxicity', 'Toxicity score', 'New in the last 30 days'];
    const body = sorted.map(r => [r.source_url, r.title || '', r.expired ? 'Expired' : r.lost ? 'Link lost' : { working: 'Working', link_missing: 'Link missing', unconfirmed: 'Blocked', page_error: 'Page error' }[r.state] || r.state, numOf(r.http_status), r.follow ? (FOLLOW[r.follow] || FOLLOW.nofollow)[0] : '', r.link?.anchor || '', r.category?.label || '', r.link?.placement || '', r.page_noindex == null ? '' : r.page_noindex ? 'No (noindex)' : 'Yes',
    numOf(r.domain_rank), numOf(r.site?.links), numOf(r.site?.linked_by), ...(withMoz ? [numOf(r.moz?.da ?? r.scores?.da), numOf(r.moz?.pa ?? r.scores?.pa), numOf(r.moz?.spam ?? r.scores?.spam)] : []), ...(d.moz ? [numOf(r.moz?.ref_domains)] : []), r.target || '', r.checked_at || '', numOf(r.checks), r.dom || '', BAND[r.tox?.band || 'unknown'][0], r.tox?.score ?? '', r.isNew ? 'Yes' : 'No']);
    downloadCsv(`backlink-check-${String(d.default_target || b.website || b.name || 'site').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/[^a-z0-9.-]+/gi, '-')}`, head, body);
  };

  if (error && !d) return <Card className="p-6 text-13 text-red-700">{error} <button type="button" className="font-semibold underline cursor-pointer" onClick={load}>Try again</button></Card>;
  if (!d) return <div className="space-y-4" role="status" aria-busy="true"><div className="h-40 rounded-xl bg-slate-100 animate-pulse" /><div className="h-64 rounded-xl bg-slate-100 animate-pulse" /></div>;
  const s = d.summary || {};
  const listed = new Set(text.split(/\s+/).map(x => x.trim()).filter(Boolean)).size;
  const tiles = [['Working', s.working, 'text-emerald-700'], ['Link missing', s.missing, 'text-amber-700'], ['Blocked', s.unconfirmed, 'text-violet-700'], ['Page errors', s.errors, 'text-red-700'], ['Follow', s.dofollow, 'text-slate-900'], ['Nofollow', s.nofollow, 'text-slate-900'], ['Noindex pages', s.noindex, 'text-slate-900']];
  return (
    <div className="space-y-5 min-w-0">
      {fromLinks && <div className="flex flex-wrap items-center gap-3 rounded-xl bg-indigo-50 px-4 py-3 text-13 text-indigo-900 ring-1 ring-indigo-100"><span className="flex-1">Checking the links you picked in <b>Backlinks</b>. Each page is opened live; the Active, Lost and Broken status there is updated as the results are saved. Pages that block the checker can be checked from their source on their row.</span><Link to="/backlinks/links?tab=lost" className="inline-flex h-8 items-center rounded-md bg-indigo-600 px-3 text-12.5 font-semibold text-white hover:bg-indigo-700">Back to Backlinks</Link></div>}
      <CheckPanel d={d} scope={scope} mode={mode} setMode={setMode} text={text} setText={setText} target={target} setTarget={setTarget} note={note} busy={busy} job={job} checking={checking} checkRows={checkRows} checkAll={checkAll} onSeed={seedUrls} />

      {bx.run && (
        <Card className="p-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-13">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900"><Loader2 size={14} className="animate-spin text-violet-600" />Checking in your browser<span className="font-normal tabular-nums text-violet-700">{Math.round((100 * bx.run.done) / bx.run.total)}%</span></span>
            <span className="tabular-nums text-slate-600"><b className="text-slate-900">{bx.run.done}</b> of {bx.run.total} pages</span>
            {bx.run.current && <span className="max-w-[300px] truncate text-12 text-violet-700" title={bx.run.current}>Now: {host(bx.run.current)}</span>}
            <span className="text-12 text-slate-500">{bx.run.working} working · {bx.run.missing} link missing{bx.run.failed ? ` · ${bx.run.failed} could not be opened` : ''}</span>
            <button type="button" onClick={bx.cancel} className="ml-auto h-7 cursor-pointer rounded-md px-2.5 text-12.5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Stop</button>
          </div>
          {bx.run.waiting && <p className="mt-2 rounded-md bg-amber-50 px-3 py-1.5 text-12.5 text-amber-900">A site is asking you to prove you are human. Its tab is open in your browser: solve it once and the check goes on.</p>}
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={bx.run.total} aria-valuenow={bx.run.done}><div className="h-full rounded-full bg-violet-500" style={{ width: `${Math.round((100 * bx.run.done) / bx.run.total)}%` }} /></div>
        </Card>)}
      <Modal open={Boolean(rp)} onClose={() => !rpBusy && setRp(null)} width="max-w-lg" title="Post the link again" footer={<><Button onClick={() => setRp(null)} disabled={rpBusy}>Cancel</Button><Button variant="primary" busy={rpBusy} onClick={doRepost}>Check the new post{rp?.length > 1 ? 's' : ''}</Button></>}>
        {rp && <div className="space-y-3 text-13.5 text-slate-700">
          <p>{rp.length === 1 ? <>This link on <b>{rp[0].dom}</b> {rp[0].expired ? `ran out after ${rp[0].lifespan_days ?? '~30'} days` : 'is gone'}.</> : <><b>{rp.length}</b> links are gone.</>} Sites like this delete posts after about 30 days, so the fix is to post your link there again.</p>
          <ol className="list-decimal space-y-1 pl-5"><li>Open the site and post your link again.</li><li>Come back and press <b>Check the new post{rp.length > 1 ? 's' : ''}</b>. It is opened and checked now, and its 30-day clock starts again.</li></ol>
          {rp.length === 1 && <label className="block text-12.5 font-semibold text-slate-700">Address of the new post <span className="font-normal text-slate-500">(only if the site gave it a new address; otherwise leave empty)</span>
            <input value={rpUrl} onChange={e => setRpUrl(e.target.value)} placeholder="https://" className="mt-1 h-9 w-full rounded-md border border-slate-300 px-3 text-13.5 font-normal outline-none focus:border-indigo-400" /></label>}
          <p className="text-12 text-slate-500">The old post stays in the history of the new one.</p>
        </div>}
      </Modal>
      <Modal open={showInstall} onClose={() => setShowInstall(false)} width="max-w-xl" title="Install the browser extension (once)" footer={<Button onClick={() => setShowInstall(false)}>Close</Button>}>
        <ol className="list-decimal space-y-2 pl-5 text-13.5 text-slate-700">
          <li>In Chrome open <b>chrome://extensions</b> and switch on <b>Developer mode</b> (top right).</li>
          <li>Press <b>Load unpacked</b> and choose the folder <b>browser-extension</b> from the GrowZen project.</li>
          <li>Come back here and <b>reload this page</b> (Ctrl+F5). The button then starts the check.</li>
        </ol>
        <p className="mt-3 text-12.5 text-slate-500">The extension works only on this page. It opens the blocked pages one at a time in background tabs of your own browser, so keep Chrome open while it runs. If a site shows a human check, its tab comes forward: solve it once.</p>
      </Modal>
      {job && job.running && (
        <Card className="p-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-13">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900"><Loader2 size={14} className="animate-spin text-indigo-600" />Checking in the background<span className="font-normal tabular-nums text-indigo-700">{job.total ? Math.round((100 * job.done) / job.total) : 0}%</span></span>
            <span className="tabular-nums text-slate-600"><b className="text-slate-900">{job.done}</b> of {job.total} pages</span>
            {job.current?.length > 0 && <span className="max-w-[260px] truncate text-12 text-indigo-700" title={job.current.join(", ")}>Now: {host(job.current[0])}{job.current.length > 1 ? ` +${job.current.length - 1} more` : ''}</span>}
            <span className="text-12 text-slate-500">{job.working} working · {job.missing} link missing · {job.errors} errors{job.unconfirmed > 0 ? ` · ${job.unconfirmed} blocked` : ''}</span>
            <button type="button" onClick={stopAll} className="ml-auto h-7 cursor-pointer rounded-md px-2.5 text-12.5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Stop</button>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuemin={0} aria-valuemax={job.total} aria-valuenow={job.done}><div className="h-full rounded-full bg-indigo-500" style={{ width: `${job.total ? Math.round((100 * job.done) / job.total) : 0}%` }} /></div>
        </Card>)}

      {d.rows.length > 0 && (
        <>
          {(() => {
            const linksOf = (set) => set.reduce((n, r) => n + (r.own_links || 0), 0);
            const bad = all.filter(isBroken);
            const okPct = all.length ? Math.round((100 * all.filter(r => r.state === 'working' && !r.lost).length) / all.length) : 0;
            const sites = new Set(all.map(r => r.dom)).size, fresh = all.filter(r => r.isNew);
            const byStatus = [['Working', r => r.state === 'working' && !r.lost && !(r.target_status >= 400), 'working', 'bg-emerald-50 text-emerald-700 ring-emerald-200'], ['Link missing', r => r.state === 'link_missing', 'link_missing', 'bg-amber-50 text-amber-800 ring-amber-200'], ['Page error', r => r.state === 'page_error', 'page_error', 'bg-red-50 text-red-700 ring-red-200'], ['Blocked', r => r.state === 'unconfirmed', 'unconfirmed', 'bg-violet-50 text-violet-700 ring-violet-200'], ['Lost', r => r.lost, 'lost', 'bg-rose-50 text-rose-700 ring-rose-200']];
            const byBand = ['toxic', 'potential', 'clean', 'unknown'];
            const BAR = { working: 'bg-emerald-500', link_missing: 'bg-amber-400', page_error: 'bg-red-500', unconfirmed: 'bg-violet-400', lost: 'bg-rose-300' };
            const BAND_BAR = { toxic: 'bg-red-500', potential: 'bg-orange-400', clean: 'bg-emerald-500', unknown: 'bg-slate-300' };
            const doms = [...new Set(all.map(r => r.dom))], judged = doms.filter(dm => all.find(r => r.dom === dm)?.tox.score != null).length, left = doms.length - judged;
            const working = all.filter(r => r.state === 'working' && !r.lost);
            const confirmed = linksOf(working), known = d.coverage?.backlinks_total || 0;
            const Stat = ({ label, value, sub, tone = 'text-slate-900', hint }) => <div className="min-w-0 rounded-lg bg-slate-50 px-3.5 py-2.5" title={hint}><div className="text-12 text-slate-500">{label}</div><div className={`text-22 font-bold tabular-nums leading-tight ${tone}`}>{value}</div><div className="text-12 text-slate-500 truncate">{sub}</div></div>;
            const Group = ({ title, action, items, bar, on, toggle, total }) => (
              <div className="min-w-0">
                <div className="mb-1.5 flex flex-wrap items-center gap-x-3 text-12 font-semibold uppercase tracking-wide text-slate-500">{title}{action}</div>
                <div className="flex h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={title}>{items.map(([l, n, k]) => (n ? <span key={k} className={bar[k]} style={{ width: `${(100 * n) / Math.max(1, total)}%` }} title={`${l}: ${n}`} /> : null))}</div>
                <div className="mt-2 flex flex-wrap gap-1.5">{items.map(([l, n, k, tone]) => <button key={k} type="button" aria-pressed={on === k} onClick={() => toggle(k)} className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-12.5 cursor-pointer ring-1 ring-inset ${tone} ${on === k ? '!ring-2 !ring-slate-500' : ''} ${n ? '' : 'opacity-50'}`}><span className={`h-2 w-2 rounded-full ${bar[k]}`} />{l} <b className="tabular-nums">{n}</b></button>)}</div>
              </div>);
            return (
              <Card className="p-3.5">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <h3 className="text-15 font-semibold text-slate-900">Backlink health</h3>
                  <span className="text-12.5 text-slate-500">{all.length} pages checked</span>
                  <span className="flex-1" />
                  <Button size="sm" icon={Download} onClick={csv} title="Every checked page with its status, toxicity, follow type, anchor, kind of site and scores">Report (CSV)</Button><Button size="sm" onClick={() => window.print()} title="Print the report or save it as a PDF">Print</Button>
                </div>
                <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
                  <Stat label="Pages still linking" value={`${okPct}%`} tone={okPct >= 80 ? 'text-emerald-600' : okPct >= 50 ? 'text-amber-600' : 'text-red-600'} sub={`${working.length} of ${all.length} pages`} hint="Working = the page loads and has your link, or carries your domain's own information." />
                  <Stat label="Backlinks confirmed" value={known ? confirmed : '—'} sub={known ? `of ${known} known` : 'none known yet'} />
                  <Stat label="Referring domains" value={sites} sub={`${fresh.length} new in 30 days`} />
                  <Stat label="Broken or lost" value={bad.length} tone={bad.length ? 'text-red-600' : 'text-slate-900'} sub={`${all.filter(r => r.state === 'link_missing').length} missing · ${all.filter(r => r.state === 'page_error').length} errors`} />
                </div>
                {d.coverage?.backlinks_checked < d.coverage?.backlinks_total && <p className="mt-2 text-12.5 text-slate-600">{d.coverage.backlinks_total - d.coverage.backlinks_checked} backlinks are not checked yet. <button type="button" onClick={checkAll} disabled={job?.running} className="cursor-pointer font-semibold text-indigo-700 hover:underline disabled:opacity-50">Check them now</button></p>}
                <div className="mt-3.5 grid gap-x-8 gap-y-4 border-t border-slate-100 pt-3.5 lg:grid-cols-2">
                  <Group title="Result" items={byStatus.map(([l, f, st, tone]) => [l, all.filter(f).length, st, tone])} bar={BAR} on={status} toggle={(k) => setStatus(status === k ? 'all' : k)} total={all.length} />
                  <Group title="Toxicity of the linking sites" items={byBand.map(bd => [BAND[bd][0], all.filter(r => r.tox.band === bd).length, bd, BAND[bd][1]])} bar={BAND_BAR} on={band} toggle={(k) => setBand(band === k ? 'all' : k)} total={all.length}
                    action={toxJob?.running ? <span className="inline-flex items-center gap-1.5 normal-case font-normal text-indigo-700"><Loader2 size={12} className="animate-spin" />Judging {toxJob.done} of {toxJob.total}…</span> : left > 0 ? <button type="button" onClick={judgeToxicity} className="cursor-pointer normal-case font-semibold text-indigo-700 hover:underline">Judge the other {left} of {doms.length} sites</button> : null} />
                </div>
              </Card>);
          })()}
          <Card className="overflow-hidden">
            {(() => {
              const ids = [...picked];
              const chip = (label, off) => <button type="button" onClick={off} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 cursor-pointer">{label} &times;</button>;
              return (
                <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-slate-100 px-3 py-2.5">
                  <span className="text-13.5 font-semibold tabular-nums text-slate-900">{rows.length} <span className="font-normal text-slate-500">of {all.length}</span></span>
                  <span className="inline-flex h-8 overflow-hidden rounded-lg ring-1 ring-slate-300" role="group" aria-label="List by">{[['pages', 'Pages'], ['domains', 'Domains']].map(([k, l], i) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} className={`px-2.5 text-12.5 cursor-pointer ${i ? 'border-l border-slate-300' : ''} ${view === k ? 'bg-indigo-50 font-semibold text-indigo-700' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{l}</button>)}</span>
                  {status !== 'all' && chip({ working: 'Working', link_missing: 'Link missing', unconfirmed: 'Blocked', page_error: 'Page error', lost: 'Lost', broken: 'Broken' }[status], () => setStatus('all'))}
                  {band !== 'all' && chip(BAND[band][0], () => setBand('all'))}
                  {domFilter && chip(domFilter, () => setDomFilter(''))}
                  {newOnly && chip('New in 30 days', () => setNewOnly(false))}
                  <div className={`flex items-center gap-2 ${ids.length ? 'rounded-lg bg-indigo-50 px-2 py-0.5' : ''}`} role="group" aria-label="Check selected pages">
                    {ids.length > 0 && <>
                      <span className="text-12.5 font-semibold text-indigo-800">{ids.length} selected</span>
                      <Tip text="Open the selected pages now. The statuses and the Backlink Audit are updated" wide><button type="button" disabled={checking.has('bulk')} onClick={() => checkRows(rows.filter(r => picked.has(r.id)), 'bulk')} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 text-12.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{checking.has('bulk') ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}Check {ids.length} selected</button></Tip>
                      <Tip text="These sites delete posts after about 30 days: a gone link then shows as Expired, with a countdown while it lives" wide><button type="button" onClick={() => setExpiry(rows.filter(r => picked.has(r.id)), 30)} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-white px-2.5 text-12.5 font-semibold text-amber-800 ring-1 ring-amber-300 hover:bg-amber-50"><Timer size={13} />30-day sites</button></Tip>
                      <Tip text="You posted the expired links again: check the new posts now and restart their 30-day clocks" wide><button type="button" onClick={() => { setRp(rows.filter(r => picked.has(r.id))); setRpUrl(''); }} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-amber-600 px-2.5 text-12.5 font-semibold text-white hover:bg-amber-700"><Repeat size={13} />Re-posted</button></Tip>
                      <button type="button" onClick={() => setPicked(new Set())} className="cursor-pointer text-12.5 text-slate-500 hover:text-slate-800">Clear</button></>}
                  </div>
                  {(() => {
                    const blocked = all.filter(r => r.state === 'unconfirmed');
                    const pickedBlocked = blocked.filter(r => picked.has(r.id));
                    const list = pickedBlocked.length ? pickedBlocked : blocked;
                    if (!blocked.length) return null;
                    return <Tip text="Sites that refuse the server are opened in your own Chrome, one at a time, and checked from what your browser sees. Needs the GrowZen browser extension." wide><button type="button" disabled={!!bx.run} onClick={() => (bx.installed ? bx.start(list.map(r => r.source_url)) : setShowInstall(true))} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-violet-600 px-2.5 text-12.5 font-semibold text-white hover:bg-violet-700 disabled:opacity-50"><ShieldCheck size={13} />Check {list.length} blocked in my browser</button></Tip>;
                  })()}
                  <span className="flex-1" />
                  <label className="relative"><Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search pages" className="h-8 w-36 rounded-lg border border-slate-300 bg-white pl-7 pr-2 text-13" /></label>
                  <Select className="h-8 w-32 rounded-lg border border-slate-300 bg-white px-2 text-12.5" aria-label="Follow" value={follow} onChange={e => setFollow(e.target.value)}><option value="all">All links</option><option value="dofollow">Follow</option><option value="nofollow">Nofollow</option></Select>
                  {view === 'pages' && <Tip text="Show or hide the extra columns: indexable, domain rank, spam report, DA, PA and more" wide align="right"><button type="button" onClick={() => setShowMore(v => !v)} aria-pressed={showMore} className={`h-8 cursor-pointer rounded-lg px-2.5 text-12.5 ring-1 ring-inset ${showMore ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>More columns</button></Tip>}
                  {(d.dfs || d.apify) && d.missing_scores > 0 && <Button size="sm" variant="primary" busy={busy} onClick={fillScores}>Get DA, PA, Spam ({d.missing_scores})</Button>}
                  <Button size="sm" icon={Download} onClick={csv} title={`Download all ${sorted.length} pages in this list (with the filters applied) as a CSV file`}>CSV</Button>
                </div>);
            })()}
            {view === 'domains' && (() => {
              const g = new Map();
              rows.forEach(r => { const x = g.get(r.dom) || { domain: r.dom, pages: 0, links: 0, working: 0, broken: 0, unc: 0, fresh: 0, tox: r.tox, at: null, urls: [] }; x.pages += 1; x.links += r.own_links || 0; if (r.state === 'working' && !r.lost && !(r.target_status >= 400)) x.working += 1; else if (isBroken(r)) x.broken += 1; else if (r.state === 'unconfirmed') x.unc += 1; if (r.isNew) x.fresh += 1; if (!x.at || (r.checked_at || '') > x.at) x.at = r.checked_at; x.urls.push(r); g.set(r.dom, x); });
              const list = [...g.values()].sort((a, c) => c.links - a.links || c.pages - a.pages);
              return (
                <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-13.5">
                  <thead><tr className="border-b border-slate-200 bg-slate-50 text-12 text-slate-600"><th className="px-4 py-2.5 text-left font-semibold">Referring domain</th><th className="px-3 py-2.5 text-left font-semibold">Toxicity</th><th className="px-3 py-2.5 text-right font-semibold">Pages</th><th className="px-3 py-2.5 text-right font-semibold">Backlinks</th><th className="px-3 py-2.5 text-right font-semibold">Working</th><th className="px-3 py-2.5 text-right font-semibold">Broken</th><th className="px-3 py-2.5 text-right font-semibold">Blocked</th><th className="px-3 py-2.5 text-right font-semibold">New</th><th className="px-3 py-2.5 text-left font-semibold">Last checked</th><th className="px-3 py-2.5 text-right font-semibold">Actions</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {!list.length && <tr><td colSpan={10} className="px-5 py-10 text-center text-slate-500">No referring domain matches these filters.</td></tr>}
                    {list.map(x => (
                      <tr key={x.domain} className="hover:bg-slate-50"><td className="px-4 py-2.5"><button type="button" onClick={() => { setDomFilter(x.domain); setView('pages'); }} title="Show the pages of this domain" className="cursor-pointer font-medium text-indigo-700 hover:underline">{x.domain}</button></td>
                        <td className="px-3 py-2.5"><span className={`rounded-full px-2 py-0.5 text-12 font-semibold ${BAND[x.tox.band][1]}`}>{x.tox.score != null ? `${x.tox.score} ` : ''}{BAND[x.tox.band][0]}</span></td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{x.pages}</td><td className="px-3 py-2.5 text-right tabular-nums">{x.links}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-emerald-700">{x.working || <span className="text-slate-300">0</span>}</td><td className="px-3 py-2.5 text-right tabular-nums text-red-600">{x.broken || <span className="text-slate-300">0</span>}</td><td className="px-3 py-2.5 text-right tabular-nums text-violet-700">{x.unc || <span className="text-slate-300">0</span>}</td><td className="px-3 py-2.5 text-right tabular-nums">{x.fresh || <span className="text-slate-300">0</span>}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-12 text-slate-500">{x.at ? when(x.at) : '—'}</td>
                        <td className="px-3 py-2.5 text-right"><button type="button" aria-label={`Check the ${x.pages} pages of ${x.domain}`} disabled={x.urls.some(u => checking.has(u.id))} onClick={() => checkRows(x.urls)} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-indigo-600 px-2.5 text-12.5 font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{x.urls.some(u => checking.has(u.id)) ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}Check {x.pages > 1 ? `${x.pages} pages` : ''}</button></td></tr>))}
                  </tbody></table></div>);
            })()}
            {view === 'pages' && <div className="overflow-x-auto">
              <table className="w-max min-w-full text-13.5">
                <thead><tr className="text-12 text-slate-500 bg-slate-50 border-b border-slate-200">
                  <th className="w-9 px-3 py-2.5"><input type="checkbox" aria-label="Select every page on this screen" className="h-4 w-4 cursor-pointer rounded border-slate-300" checked={pg.rows.length > 0 && pg.rows.every(r => picked.has(r.id))} onChange={e => setPicked(prev => { const n = new Set(prev); pg.rows.forEach(r => (e.target.checked ? n.add(r.id) : n.delete(r.id))); return n; })} /></th>
                  {['Linking page', 'Status', 'Toxicity', 'Link type', 'Anchor text', 'Kind of site', 'Indexable', 'In Google', 'Domain rank', 'Links from site', 'Linked by', 'Spam report', 'DA', 'PA', 'Spam', 'Ref. domains', 'Checked', 'Actions'].filter(h => (showMore || ['Linking page', 'Status', 'Toxicity', 'Link type', 'Anchor text', 'Kind of site', 'Checked', 'Actions'].includes(h)) && ((d.moz || d.dfs || d.apify) && ['DA', 'PA', 'Spam'].includes(h) || d.moz && h === 'Ref. domains' || !['DA', 'PA', 'Spam', 'Ref. domains'].includes(h)) && (d.opr || h !== 'Domain rank') && (d.google || h !== 'In Google')).map((h) => { const right = ['DA', 'PA', 'Spam', 'Ref. domains', 'Links from site', 'Linked by', 'Domain rank'].includes(h); return HEAD_KEY[h] ? <SortTh key={h} id={HEAD_KEY[h]} sort={sort} onSort={onSort} right={right} first={DESC_FIRST.has(HEAD_KEY[h]) ? 'desc' : 'asc'} className="px-3 py-2.5 whitespace-nowrap">{h}</SortTh> : <th key={h} className={`px-3 py-2.5 font-medium whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}>{h}</th>; })}</tr></thead>
                <tbody>{pg.rows.map(r => (
                  <React.Fragment key={r.id}>
                    <tr className="border-b border-slate-100 align-top hover:bg-slate-50 cursor-pointer" onClick={() => setOpenId(openId === r.id ? null : r.id)}>
                      <td className="px-3 py-3" onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${host(r.source_url)}`} className="h-4 w-4 cursor-pointer rounded border-slate-300" checked={picked.has(r.id)} onChange={() => setPicked(prev => { const n = new Set(prev); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; })} /></td>
                      <td className="px-3 py-3"><div className="max-w-[280px] font-medium text-slate-900 truncate"><button type="button" onClick={e => { e.stopPropagation(); setDomFilter(r.dom); }} title="Show only the pages of this referring domain" className="cursor-pointer hover:text-indigo-700 hover:underline">{host(r.source_url)}</button>{r.isNew && <span className="ml-1.5 rounded bg-emerald-100 px-1.5 text-11 font-semibold text-emerald-700">New</span>}</div><div className="max-w-[100px] text-12 text-slate-500 truncate" title={r.source_url}>{r.title || r.source_url}</div></td>
                      <td className="px-3 py-3">{job?.running && job.current?.includes(r.source_url) ? <Chip cls="bg-indigo-50 text-indigo-700" title="This page is being opened and checked now"><Loader2 size={12} className="animate-spin" />Checking…</Chip> : job?.running && !r.state ? <Chip cls="bg-slate-100 text-slate-600" title="Waiting in the queue">Queued</Chip> : <State r={r} />}{r.state && r.state !== 'working' && <div className="mt-0.5 w-[100px] truncate text-11.5 text-slate-500" title={reasonOf(r, 'link')[1]}>{reasonOf(r, 'link')[1]}</div>}</td>
                      <td className="px-3 py-3 whitespace-nowrap" title={r.tox.score != null ? `Toxicity Score ${r.tox.score} of 100 (the Backlink Audit's reading of ${r.dom})` : 'Not judged yet in the Backlink Audit'}><span className={`rounded-full px-2 py-0.5 text-12 font-semibold ${BAND[r.tox.band][1]}`}>{r.tox.score != null ? `${r.tox.score} ` : ''}{BAND[r.tox.band][0]}</span></td>
                      <td className="px-3 py-3">{r.follow ? <Chip cls={(FOLLOW[r.follow] || FOLLOW.nofollow)[1]}>{(FOLLOW[r.follow] || FOLLOW.nofollow)[0]}</Chip> : <NoData r={r} what="link" />}</td>
                      <td className="px-3 py-3" title={r.link?.anchor || ''}><div className="max-w-[200px] truncate">{r.link ? (r.link.anchor || <span className="text-slate-400">({r.link.type} link)</span>) : <NoData r={r} what="anchor" />}</div></td>
                      <td className="px-3 py-3 whitespace-nowrap text-slate-700">{r.category?.label || <NoData r={r} what="kind" />}</td>
                      {showMore && <>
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
                      </>}
                      <td className="px-3 py-3 text-12 text-slate-500 whitespace-nowrap">{r.checked_at ? <>{when(r.checked_at)}<div>{r.checks}× checked</div></> : <NoData r={r} what="checked" />}</td>
                      <td className="px-2 py-2 whitespace-nowrap text-right" onClick={e => e.stopPropagation()}><span className="inline-flex items-center gap-0.5">
                        <IconBtn icon={RefreshCw} tip="Check now: open this page, see if the link is there, follow or nofollow, and whether your page loads. Updates the Backlink Audit." busy={checking.has(r.id)} disabled={checking.has(r.id)} onClick={() => checkRows([r])} tone="text-white bg-indigo-600 hover:bg-indigo-700" />
                        {r.state !== 'working' && <IconBtn icon={ClipboardPaste} tip="From source: open the page in your browser, paste its source here, and the link is looked for in it. Use it when the site refuses automated checks." onClick={() => { setSrcRow(r); setSrcHtml(''); setSrcErr(''); }} tone="text-violet-700 hover:bg-violet-50" />}
                        {(r.expired || r.lost) && <IconBtn icon={Repeat} tip="Post again: this link is gone. After you post it again on the site, press this to check the new post and restart its 30-day clock." onClick={() => { setRp([r]); setRpUrl(''); }} tone="text-amber-700 hover:bg-amber-50" />}
                        <IconBtn icon={Timer} tip={r.expires_days ? `This site deletes posts after ${r.expires_days} days. Press to say it does not.` : 'This site deletes posts after about 30 days: mark it, so a gone link shows as Expired and a countdown shows while it lives.'} onClick={() => setExpiry([r], r.expires_days ? null : 30)} tone={r.expires_days ? 'text-amber-700 bg-amber-50' : undefined} />
                        <Tip text="Open the linking page in a new tab" align="right"><a href={r.source_url} target="_blank" rel="noreferrer noopener" aria-label="Open the linking page in a new tab" className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800"><ExternalLink size={15} /></a></Tip>
                        <IconBtn icon={openId === r.id ? ChevronDown : ChevronRight} tip={openId === r.id ? 'Hide the details' : 'Show the details of this link'} onClick={() => setOpenId(openId === r.id ? null : r.id)} />
                        <IconBtn icon={Trash2} tip="Remove: take this link off your list." onClick={() => remove(r.id)} tone="text-slate-400 hover:text-rose-600 hover:bg-rose-50" />
                      </span></td>
                    </tr>
                    {openId === r.id && (
                      <tr className="bg-slate-50/70"><td colSpan={showMore ? 13 + (d.google ? 1 : 0) + (d.opr ? 1 : 0) + (d.moz ? 4 : (d.dfs || d.apify) ? 3 : 0) : 9} className="px-5 py-4 text-13">
                        <div className="sticky left-0 w-[min(88vw,1040px)]"><LinkDetail r={r} /></div>
                      </td></tr>
                    )}
                  </React.Fragment>))}
                </tbody>
              </table>
            </div>}
            {view === 'pages' && <Pager p={pg} label="pages" />}
          </Card>
        </>
      )}
      <Modal open={!!srcRow} title={srcRow ? `Check ${host(srcRow.source_url)} from its page source` : ''} onClose={() => setSrcRow(null)} width="max-w-2xl"
        footer={<><Button onClick={() => setSrcRow(null)}>Cancel</Button><Button variant="primary" icon={srcBusy ? Loader2 : ShieldCheck} disabled={srcBusy || srcHtml.trim().length < 50} onClick={checkSource}>Check this source</Button></>}>
        <div className="space-y-3 text-13 text-slate-700">
          <p>This site refuses automated checks, so we cannot open it. Open the page in your browser, press <b>Ctrl+U</b> (view source), select everything (<b>Ctrl+A</b>), copy (<b>Ctrl+C</b>) and paste it here. The link to {target || 'your site'} is looked for in what you paste, as in a live check, and your Backlink Audit is updated.</p>
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-12.5 text-slate-600">If the page shows its content only after it loads (a page built with JavaScript), its source has no text and the link cannot be found in it. Then press <b>F12</b>, open <b>Elements</b>, right-click the <b>&lt;html&gt;</b> line, choose <b>Copy → Copy outerHTML</b>, and paste that instead.</p>
          {srcRow && <p className="break-all text-12 text-slate-500">{srcRow.source_url}</p>}
          <textarea aria-label="The page source" value={srcHtml} onChange={e => setSrcHtml(e.target.value)} rows={10} placeholder="Paste the page source here" className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-12 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100" />
          {srcErr && <p className="text-red-600" role="alert">{srcErr}</p>}
        </div>
      </Modal>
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
