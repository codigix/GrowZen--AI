import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw, Send, Search as SearchIcon, ShieldCheck, Download, CheckCircle2, AlertTriangle, ExternalLink, Play, Eye, Loader2 } from 'lucide-react';
import { SeoShell, Card, Button, Badge, ErrorNote, useAction, useToast, SkList, Tabs } from './SeoUi';
import { Act, OpenAct } from './TableBits';
import PageDetail from './PageDetail';
import Select from '../components/Select';
import { api, useApi } from './seoApi';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';
import { Ring, Segments, Spark, Delta, trendOf } from './StatBits';

const when = (iso) => { if (!iso) return '—'; const t = new Date(iso); return Number.isNaN(t.getTime()) ? '—' : t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
const TH = 'px-3 py-2.5 text-left font-medium whitespace-nowrap';
const STATE = { indexed: ['Indexed', 'green'], not_indexed: ['Not indexed', 'amber'], blocked: ['Blocked', 'red'], unknown: ['Unknown', 'gray'] };
const TECH = { indexable: ['Can be indexed', 'green'], risky: ['Risky', 'amber'], blocked: ['Blocked', 'red'] };
const FILTERS = [['all', 'Every page'], ['tech_problem', 'Blocked or risky: may not be indexed'], ['new', 'New this week'], ['pending', 'Waiting to be sent'], ['indexed', 'Indexed in Google'], ['not_indexed', 'Not indexed in Google'], ['unchecked', 'Not checked yet'], ['skipped', 'Not sent: a problem'], ['excluded', 'Excluded: no need to index']];

const PAGE_VALUE = (p, k) => (k === 'page' ? p.path : k === 'tech' ? p.tech?.verdict ?? null : k === 'google' ? p.g_state ?? null : k === 'crawl' ? (p.g_last_crawl ? Date.parse(p.g_last_crawl) : null) : (p.submitted_at ? Date.parse(p.submitted_at) : null));

/** The pages table: sortable headings and real pages over the rows the server sent for the filter and search above it. */
function IndexTable({ pages, d, gs, busy, goGoogle, onDetails, total, resetKey }) {
  const { sorted, sort, onSort } = useSorted(pages, PAGE_VALUE);
  const pager = usePager(sorted, { size: 25, resetKey: `${resetKey}|${sort?.key}|${sort?.dir}` });
  return (
    <>
      <div className="overflow-auto max-h-[68vh]">
        <table className="w-full min-w-[900px] text-13 table-fixed">
          <colgroup><col className="w-10" /><col className="w-[30%]" /><col className="w-[20%]" /><col className="w-[18%]" /><col className="w-[110px]" /><col className="w-[15%]" /><col className="w-[230px]" /></colgroup>
          <thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500 sticky top-0 z-10 shadow-[0_1px_0_#e2e8f0]"><tr><th scope="col" className={`${TH} w-12`}>#</th>{[['page', 'Page'], ['tech', 'Can it be indexed?'], ['google', 'In Google'], ['crawl', 'Last crawled by Google'], ['sent', 'Sent to other engines']].map(([k, l]) => <SortTh key={k} id={k} sort={sort} onSort={onSort} className={TH.replace(' text-left', '').replace(' font-medium', '')}>{l}</SortTh>)}<th className={`${TH} text-right`}>Actions</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {pager.rows.map((p, i) => {
              const [lab, tone] = p.excluded ? ['Excluded', 'gray'] : (STATE[p.g_state] || ['Not checked', 'gray']); return (
                <tr key={p.id} className="align-middle hover:bg-indigo-50/40 even:bg-slate-50/40">
                  <td className="pl-4 pr-2 py-2 text-12 text-slate-400 tabular-nums">{pager.from + i + 1}</td>
                  <td className="px-3 py-1.5"><div className="font-medium text-slate-900 truncate" title={p.url}>{p.path}</div><div className="text-11.5 text-slate-500 flex items-center gap-1.5">{when(p.first_seen)}{p.is_new && <Badge tone="blue">New</Badge>}{p.changed_at && <Badge tone="amber">Changed</Badge>}{!p.in_sitemap && <span className="text-slate-400">not in the sitemap now</span>}</div></td>
                  <td className="px-3 py-1.5">{p.tech ? <><Badge tone={(TECH[p.tech.verdict] || ['', 'gray'])[1]}>{(TECH[p.tech.verdict] || ['Not checked'])[0]}</Badge>{p.tech.reasons.length > 0 && <div className="text-11.5 text-slate-600 mt-0.5 truncate cursor-help" title={p.tech.reasons.map(r => r.text).join('\n')}>{p.tech.reasons[0].text}{p.tech.reasons.length > 1 ? ` (+${p.tech.reasons.length - 1} more)` : ''}</div>}</> : <Badge tone="gray">Not checked</Badge>}</td>
                  <td className="px-3 py-1.5"><Badge tone={tone}>{lab}</Badge>{p.excluded && <div className="text-11.5 text-slate-600 mt-0.5 truncate cursor-help" title={p.excluded}>{p.excluded}</div>}{!p.excluded && !p.g_state && gs && gs.state !== 'ok' && <div className="text-11.5 text-amber-800 mt-0.5">Connect Search Console to ask Google</div>}{p.g_reason && <div className="text-11.5 text-slate-600 mt-0.5 truncate cursor-help" title={[p.g_reason, p.g_advice].filter(Boolean).join('\n\n')}>{p.g_reason}</div>}{p.g_checked_at && <div className="text-11 text-slate-400">checked {when(p.g_checked_at)}</div>}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-slate-600">{when(p.g_last_crawl)}</td>
                  <td className="px-3 py-1.5">{p.skip_reason ? <span className="text-amber-800 inline-flex gap-1"><AlertTriangle size={13} className="mt-0.5 shrink-0" />{p.skip_reason}</span> : p.submitted_at ? <span className="text-emerald-700 inline-flex gap-1"><CheckCircle2 size={13} className="mt-0.5 shrink-0" />Sent {when(p.submitted_at)}</span> : p.pending ? <span className="text-indigo-700">Waiting to be sent</span> : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 py-1.5 whitespace-nowrap text-right"><span className="inline-flex gap-1.5">
                    <Act icon={ExternalLink} tone={p.g_state === 'indexed' ? 'sky' : 'indigo'} busy={busy === `go${p.url}`} onClick={() => goGoogle(p)}
                      tip={p.g_state === 'indexed' ? "Check: ask Google about this page and open its report in Search Console." : "Index it: ask Google about this page, send it to the other search engines, and open its report in Search Console, where you press Request indexing."}>{p.g_state === 'indexed' ? 'Check' : 'Index it'}</Act>
                    <Act icon={Eye} tone="violet" tip="Details: what Google holds for this page (like Search Console's URL inspection) and a fresh test of the page." onClick={() => onDetails(p.url)}>Details</Act>
                    <OpenAct url={p.url} tip="Open: show the page in a new tab." />
                  </span></td>
                </tr>);
            })}
            {!d.pages.length && <tr><td colSpan={7} className="px-5 py-10 text-center text-slate-500">{total ? 'No page matches this filter.' : 'No pages yet. Press “Read the sitemap now” to find the pages of your site.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pager} label="pages" />
    </>
  );
}

function Indexing({ b }) {
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const o = useApi(`/businesses/${b.id}/indexing?status=${status}&q=${encodeURIComponent(q)}&limit=300`);
  const g = useApi(`/businesses/${b.id}/indexing/google`);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [keyMsg, setKeyMsg] = useState(null);
  const [detail, setDetail] = useState(null); // the address of the page whose details are open
  const [linkText, setLinkText] = useState('');
  const [linkErr, setLinkErr] = useState('');
  const [view, setView] = useState('pages'); // pages | setup
  const [notice, setNotice] = useState(null); // what the last Index it / Check press did
  const d = o.data;
  const tried = useRef(false);
  // The first time the page opens with pages nobody has checked, check them: no button to press.
  useEffect(() => {
    const n = o.data?.counts;
    if (!n || tried.current || !n.total || !n.tech_unchecked) return;
    tried.current = true;
    api(`/businesses/${b.id}/indexing/check`, { method: 'POST', body: {}, timeout: 170000 }).then(() => o.reload(true)).catch(() => { /* the button below does the same, with the error shown */ });
  }, [o.data?.counts?.tech_unchecked, o.data?.counts?.total]); // eslint-disable-line react-hooks/exhaustive-deps
  if (o.error) return <Card><ErrorNote>{o.error.message}</ErrorNote></Card>;
  if (!d) return <Card><div className="flex items-center gap-2 px-5 py-8 text-13 text-slate-500" role="status"><Loader2 size={16} className="animate-spin text-indigo-500" />Loading the pages of this site…</div></Card>;
  const c = d.counts;
  const act = (key, path, body, then) => run(key, async () => { const r = await api(`/businesses/${b.id}/indexing${path}`, { method: 'POST', body: body || {}, timeout: 170000 }); await o.reload(true); then?.(r); });
  const scan = () => act('scan', '/scan', null, r => toast(`${r.found} pages in the sitemap: ${r.new} new, ${r.changed} changed${r.seen_in_google ? `, ${r.seen_in_google} already shown in Google` : ''}`));
  const send = (urls) => act(urls ? `send${urls[0]}` : 'send', '/submit', urls ? { urls } : {}, r => toast(r.sent ? `${r.sent} page${r.sent === 1 ? '' : 's'} sent to ${d.engines.join(', ')}${r.skipped.length ? `; ${r.skipped.length} skipped (a problem on the page)` : ''}` : r.message));
  const techCheck = (urls) => act(urls ? `tech${urls[0]}` : 'tech', '/check', urls ? { urls } : null, r => toast(r.checked ? `${r.checked} page${r.checked === 1 ? '' : 's'} checked: ${r.indexable} can be indexed, ${r.risky} risky, ${r.blocked} blocked` : 'Every page was checked in the last 3 days.'));
  const inspect = (urls) => act(urls ? `check${urls[0]}` : 'inspect', '/inspect', urls ? { urls } : { limit: 25 }, r => toast(r.checked ? `Google answered for ${r.checked} pages: ${r.indexed} indexed, ${r.not_indexed + r.blocked} not` : (r.error || 'Nothing to check')));
  // One action for a page: ask Google about it, send it to the other engines when it is not indexed, and open its own report in Search Console (Google's link, with the Request indexing button).
  // Every outcome is said on the page (a notice above the table), also when Google cannot be asked or the browser blocked the new tab.
  const goGoogle = (p) => {
    const tab = window.open('', '_blank'); // opened by the click, filled when Google has answered (a tab opened later would be blocked)
    setNotice(null);
    return run(`go${p.url}`, async () => {
      let link = p.g_link || null;
      let state = p.g_state;
      let problem = '';
      try {
        const r = await api(`/businesses/${b.id}/indexing/inspect`, { method: 'POST', body: { urls: [p.url] }, timeout: 170000 });
        const got = r.pages?.[p.url];
        if (got) { link = got.link || link; state = got.state; }
        else if (r.error) problem = r.error;
      } catch (e) { problem = e.message || 'Google could not be asked.'; }
      let sent = false;
      if (state !== 'indexed' && d.key.ready) {
        try { const r = await api(`/businesses/${b.id}/indexing/submit`, { method: 'POST', body: { urls: [p.url] } }); sent = !!r.sent; if (!r.sent && r.message) problem = problem || r.message; } catch (e) { problem = problem || e.message; }
      }
      await o.reload(true);
      const path = p.path || p.url;
      if (link) {
        if (tab) { tab.location.href = link; } else { tab?.close(); }
        setNotice({ tone: state === 'indexed' ? 'ok' : 'info', page: path, link, text: state === 'indexed' ? 'Google shows this page. Its report in Search Console:' : `This page is not indexed yet${sent ? ' and was sent to the other search engines' : ''}. In Search Console press Request indexing:` });
      } else {
        tab?.close();
        const why = problem || 'Google has not given a Search Console link for this page.';
        const tail = sent ? ' The page was sent to the other search engines.' : (!d.key.ready ? ' Set up the key file (IndexNow, below) to send it to the other search engines.' : '');
        setNotice({ tone: 'warn', page: path, text: `Could not ask Google: ${why}${tail}`, connect: gs?.state && gs.state !== 'ok' });
      }
    });
  };
  const verify = () => run('verify', async () => { const r = await api(`/businesses/${b.id}/indexing/verify-key`, { method: 'POST' }); setKeyMsg(r); await o.reload(true); });
  const auto = (on) => run('auto', async () => { await api(`/businesses/${b.id}/indexing/settings`, { method: 'PUT', body: { auto: on } }); await o.reload(true); toast(on ? 'Automatic indexing is on: it runs every day' : 'Automatic indexing is off'); });
  const runNow = () => act('run', '/run', null, r => toast(r.note || `Done: ${r.new ?? 0} new pages, ${r.submitted ?? 0} sent, ${r.inspected ?? 0} checked in Google`));
  const download = () => run('key', async () => {
    const k = await api(`/businesses/${b.id}/indexing/key`);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([k.content], { type: 'text/plain' })); a.download = k.name; a.click();
    await o.reload(true);
  });
  const gs = g.data;
  const last = d.last_scan || {};
  return (
    <div className="space-y-3">
      {(() => {
        const hist = d.history || [];
        const tr = (k) => trendOf(hist, k);
        const total = c.in_sitemap || c.total || 0;
        const idx = tr('indexed');
        const Move = ({ k, now, low }) => { const x = tr(k); return x.before == null ? null : <Delta now={now} before={x.before} since={x.since} lowerIsBetter={low} />; };
        const Dot = ({ color, label, n }) => <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />{label} <b className="tabular-nums text-slate-900">{n}</b></span>;
        const Mini = ({ label, n, k, low, hint }) => <div className="px-4 py-2 min-w-0" title={hint}><div className="text-12 text-slate-500">{label}</div><div className="flex items-baseline gap-2"><span className="text-20 font-bold tabular-nums text-slate-900">{n}</span><Move k={k} now={n} low={low} /></div></div>;
        return (
          <div className="bg-white ring-1 ring-slate-200 overflow-hidden">
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
              <div className="p-4 flex items-center gap-4">
                <Ring value={c.indexed} total={total} label="indexed" size={72} stroke={7} />
                <div className="min-w-0 flex-1">
                  <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">In Google</div>
                  <div className="text-15 font-semibold text-slate-900"><span className="tabular-nums">{c.indexed}</span> of <span className="tabular-nums">{total}</span> pages indexed</div>
                  <div className="mt-2"><Segments total={total} parts={[{ label: 'Indexed', value: c.indexed, color: '#10b981' }, { label: 'Not indexed', value: c.not_indexed, color: '#f59e0b' }, { label: 'Not asked yet', value: c.unchecked, color: '#cbd5e1' }]} /></div>
                  <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-12 text-slate-600"><Dot color="#10b981" label="Indexed" n={c.indexed} /><Dot color="#f59e0b" label="Not indexed" n={c.not_indexed} /><Dot color="#cbd5e1" label="Not asked" n={c.unchecked} /></div>
                </div>
                {idx.series.length > 1 && <div className="hidden xl:block shrink-0 text-right"><Spark values={idx.series} tone="#10b981" width={110} height={40} /><div className="mt-0.5"><Delta now={c.indexed} before={idx.before} since={idx.since} /></div></div>}
              </div>
              <div className="p-4">
                <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">Can Google index them? <span className="normal-case font-normal tracking-normal text-slate-400">(our own check)</span></div>
                <div className="text-15 font-semibold text-slate-900"><span className="tabular-nums">{c.tech_ok}</span> of <span className="tabular-nums">{total}</span> can be indexed</div>
                <div className="mt-2"><Segments total={total} parts={[{ label: 'Can be indexed', value: c.tech_ok, color: '#10b981' }, { label: 'Risky', value: c.tech_risky, color: '#f59e0b' }, { label: 'Blocked', value: c.tech_blocked, color: '#ef4444' }, { label: 'Not checked', value: c.tech_unchecked, color: '#cbd5e1' }]} /></div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-0.5 text-12 text-slate-600"><Dot color="#10b981" label="Can be indexed" n={c.tech_ok} /><Dot color="#f59e0b" label="Risky" n={c.tech_risky} /><Dot color="#ef4444" label="Blocked" n={c.tech_blocked} /><Dot color="#cbd5e1" label="Not checked" n={c.tech_unchecked} /></div>
              </div>
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100 bg-slate-50/50">
              <Mini label="Pages in your sitemap" n={c.in_sitemap} k="in_sitemap" />
              <Mini label="Sent to other engines" n={c.sent} k="sent" hint="Bing, Yandex, Seznam, Naver, Yep (IndexNow)" />
              <Mini label="Waiting to be sent" n={c.pending} k="pending" low />
            </div>
          </div>
        );
      })()}

      <Tabs label="Page indexing" className="!mb-0" value={view} onChange={setView} tabs={[{ id: 'pages', label: 'Pages', count: c.total }, { id: 'setup', label: 'Setup & automation', count: (!d.key.ready ? 1 : 0) + (gs && gs.state !== 'ok' ? 1 : 0) || undefined }]} />
      {notice && (
        <div role="status" className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-4 py-2.5 text-13 ring-1 ${notice.tone === 'warn' ? 'bg-amber-50 text-amber-900 ring-amber-200' : notice.tone === 'ok' ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-indigo-50 text-indigo-900 ring-indigo-200'}`}>
          {notice.tone === 'warn' ? <AlertTriangle size={15} className="shrink-0" /> : <CheckCircle2 size={15} className="shrink-0" />}
          <span className="min-w-0"><b className="break-all">{notice.page}</b>: {notice.text}</span>
          {notice.link && <a href={notice.link} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-semibold underline">Open in Search Console<ExternalLink size={12} /></a>}
          {notice.connect && <a href="/connections" className="font-semibold underline">Connect Search Console</a>}
          <button type="button" onClick={() => setNotice(null)} aria-label="Close this message" className="ml-auto cursor-pointer text-lg leading-none opacity-60 hover:opacity-100">&times;</button>
        </div>)}
      <ErrorNote>{error}</ErrorNote>
      {view === 'pages' && <>
      <form className="rounded-xl bg-white ring-1 ring-slate-200 px-4 py-2.5 flex flex-wrap items-center gap-2" onSubmit={e => {
        e.preventDefault();
        let u = linkText.trim();
        if (!u) return;
        if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
        try { new URL(u); } catch { setLinkErr('That does not look like a web address.'); return; }
        setLinkErr(''); setDetail(u);
      }}>
        <span className="text-13 font-semibold text-slate-800 shrink-0">Check any link</span>
        <input value={linkText} onChange={e => { setLinkText(e.target.value); setLinkErr(''); }} placeholder="Paste a page address, e.g. https://yoursite.com/some-page" aria-label="Page link to check" className="h-9 flex-1 min-w-[240px] rounded-lg border border-slate-300 px-3 text-13" />
        <Button size="sm" variant="primary" icon={SearchIcon} type="submit">Check if indexed</Button>
        {linkErr && <span className="basis-full text-12 text-amber-800">{linkErr}</span>}
      </form>
      <Card pad={false}>
        <div className="px-4 py-2 border-b border-slate-100 flex flex-wrap items-center gap-1.5">
          <Select value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter" className="h-[30px] w-44 rounded-lg border border-slate-300 bg-white px-2.5 text-12">{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <div className="relative"><SearchIcon size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a page" aria-label="Find a page" className="h-[30px] w-40 rounded-lg border border-slate-300 pl-8 pr-3 text-12" /></div>
          <span className="text-12 text-slate-500" title="Only pages that should be in Google are listed. Tag and category archives, page 2/3 lists, filters and tracking links, carts, logins, search results, feeds and files are left out.">{d.shown} of {c.total} pages{d.hidden ? <> · <button type="button" className="text-indigo-600 hover:underline cursor-pointer" onClick={() => setStatus('excluded')}>{d.hidden} excluded</button></> : ''}</span>
          <span className="flex-1" />
          <Button size="sm" icon={RefreshCw} busy={busy === 'scan'} onClick={scan}>Read sitemap</Button>
          <Button size="sm" icon={ShieldCheck} busy={busy === 'tech'} onClick={() => techCheck()} title="Load each page like a crawler and check what could stop indexing">Check pages</Button>
          <Button size="sm" icon={SearchIcon} busy={busy === 'inspect'} onClick={() => inspect()}>Check Google (25)</Button>
          <Button size="sm" title="Download the pages shown as a spreadsheet" icon={Download} disabled={!d.pages.length} onClick={() => downloadCsv('page-indexing', ['Page URL', 'First seen', 'New this week', 'Can it be indexed?', 'Reasons', 'In Google', 'Last crawled by Google', 'Sent to other engines', 'Not sent because'],
            d.pages.map(p => [p.url, p.first_seen || '', p.is_new ? 'yes' : 'no', p.tech ? (TECH[p.tech.verdict] || ['Not checked'])[0] : 'Not checked', (p.tech?.reasons || []).join('; '), (STATE[p.g_state] || ['Not checked'])[0], p.g_last_crawl || '', p.submitted_at || '', p.skip_reason || '']))}>CSV</Button>
          <Button size="sm" variant="primary" icon={Send} busy={busy === 'send'} disabled={!c.pending || !d.key.ready} title={d.key.ready ? '' : 'Put the key file on the site first'} onClick={() => send()}>Send {c.pending} waiting</Button>
        </div>
        <IndexTable pages={d.pages} d={d} gs={gs} busy={busy} goGoogle={goGoogle} onDetails={setDetail} total={c.total} resetKey={`${status}|${q}`} />
      </Card>
      </>}
      {view === 'setup' && <>
      <Card title="Automatic indexing" subtitle="Every day the software reads your sitemap, finds new and changed pages, sends them to the other search engines, and asks Google how each page is doing."
        action={<span className="flex gap-2"><Button size="sm" icon={Play} busy={busy === 'run'} onClick={runNow}>Run it now</Button>{d.auto ? <Button size="sm" onClick={() => auto(false)} busy={busy === 'auto'}>Turn off</Button> : <Button size="sm" variant="primary" onClick={() => auto(true)} busy={busy === 'auto'}>Turn on</Button>}</span>}>
        <ErrorNote>{error}</ErrorNote>
        <div className="flex flex-wrap items-center gap-3 text-13">
          <Badge tone={d.auto ? 'green' : 'gray'}>{d.auto ? 'On: runs daily' : 'Off'}</Badge>
          <span className="text-slate-600">{last.at ? `Last run ${when(last.at)}: ${last.found ?? 0} pages, ${last.new ?? 0} new, ${last.changed ?? 0} changed${last.submitted != null ? `, ${last.submitted} sent` : ''}${last.inspected != null ? `, ${last.inspected} checked in Google` : ''}.` : 'It has not run yet.'}</span>
          {(() => { const n = last.note || (d.key.ready ? '' : last.submit_note) || last.google_note; return n ? <span className="text-amber-800">{n}</span> : null; })()}
        </div>
        <p className="mt-3 text-12.5 text-slate-500">New pages published from this app are recorded the moment they go live{d.auto && d.key.ready ? ' and sent within a minute' : ''}. Pages with an error or a noindex tag are not sent: they are listed with the reason.</p>
        <RunConclusion d={d} last={last} />
      </Card>

      <div className="grid lg:grid-cols-2 gap-3">
        <Card title="Bing, Yandex and other search engines" subtitle="IndexNow: one message reaches Bing, Yandex, Seznam, Naver and Yep at once, so new pages appear in hours instead of weeks."
          action={<Badge tone={d.key.ready ? 'green' : 'amber'}>{d.key.ready ? 'Ready' : 'Setup needed'}</Badge>}>
          {d.key.ready ? (
            <div className="grid gap-2 text-13 text-slate-700">
              <p className="text-emerald-700">The key file is in place{d.key.verified_at ? ` (checked ${when(d.key.verified_at)})` : ''}. New pages are sent to the search engines automatically.</p>
              <div className="flex flex-wrap items-center gap-2"><Button size="sm" icon={ShieldCheck} busy={busy === 'verify'} onClick={verify}>Check again</Button><a href={d.key.url || '#'} target="_blank" rel="noreferrer noopener" className="text-12 text-indigo-600 hover:underline break-all">{d.key.url}</a></div>
              {keyMsg && <p className={keyMsg.ok ? 'text-emerald-700' : 'text-amber-800'}>{keyMsg.message}</p>}
            </div>
          ) : (
            <ol className="grid gap-3 text-13 text-slate-700 list-decimal pl-5">
              <li><div className="flex flex-wrap items-center gap-2">Download your key file <Button size="sm" icon={Download} busy={busy === 'key'} onClick={download}>Download key file</Button></div></li>
              <li>Upload it to the root of {d.host || 'your site'}, so it opens at <a href={d.key.url || '#'} target="_blank" rel="noreferrer noopener" className="text-indigo-600 hover:underline break-all">{d.key.url || 'the key address'}</a>. It proves the site is yours.</li>
              <li><div className="flex flex-wrap items-center gap-2">Check that it is there <Button size="sm" icon={ShieldCheck} busy={busy === 'verify'} onClick={verify}>Check the file</Button></div>
                {keyMsg && <p className={`mt-1.5 ${keyMsg.ok ? 'text-emerald-700' : 'text-amber-800'}`}>{keyMsg.message}</p>}
                {d.key.verified_at && !keyMsg && <p className="mt-1.5 text-emerald-700">Checked {when(d.key.verified_at)}: ready.</p>}</li>
            </ol>
          )}
          <p className="mt-3 text-12 text-slate-500">Google does not take part in IndexNow. Its part is on the right.</p>
        </Card>

        <Card title="Google" subtitle="Google has no way to ask for a page to be indexed. The software checks each page's real status in Google and tells you the reason and the fix."
          action={gs?.console_url ? <a href={gs.console_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-13 font-semibold text-indigo-600 hover:underline"><ExternalLink size={13} />Search Console</a> : null}>
          {!gs && !g.error && <SkList rows={2} />}
          {gs && gs.state !== 'ok' && <p className="text-13 text-amber-800 flex gap-2"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{gs.message}</p>}
          {gs?.state === 'ok' && (
            <div className="grid gap-3 text-13">
              <p className="text-slate-600">Reading {gs.property} through {gs.account}.</p>
              {gs.sitemaps?.length ? <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200"><table className="w-full min-w-[420px]"><thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr><th className={`${TH} w-10`}>#</th><th className={TH}>Sitemap Google knows</th><th className={`${TH} text-right`}>Pages</th><th className={`${TH} text-right`}>Problems</th><th className={TH}>Last read</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{gs.sitemaps.map((m, i) => <tr key={m.path}><td className="px-3 py-2 text-12 text-slate-400 tabular-nums">{i + 1}</td><td className="px-3 py-2 break-all">{m.path}</td><td className="px-3 py-2  tabular-nums">{m.submitted}</td><td className="px-3 py-2  tabular-nums">{m.errors + m.warnings ? <span className="text-amber-700">{m.errors} errors, {m.warnings} warnings</span> : <span className="text-emerald-700">None</span>}</td><td className="px-3 py-2 whitespace-nowrap">{when(m.last_downloaded)}</td></tr>)}</tbody></table></div>
                : <p className="text-amber-800">Google has no sitemap for this site. In Search Console open Sitemaps and submit your sitemap address.</p>}
              <p className="text-slate-500">For an important page that is not indexed, fix what the reason says, then press “Request indexing” for it in Search Console (that step is manual, by Google's design).</p>
            </div>)}
        </Card>
      </div>

      </>}
      {toastNode}
      <PageDetail bid={b.id} url={detail} onClose={() => setDetail(null)} onChanged={() => o.reload(true)} />
    </div>
  );
}


/** What the last run found, in words: pages Google has not indexed grouped by Google's own reason (with the fix and which pages), pages our check says could be blocked, and pages not sent. Built only from the checked pages. */
function RunConclusion({ d, last }) {
  const pages = d.pages || [];
  const path = (p) => p.path || p.url;
  const txt = (v) => (v && typeof v === 'object' ? v.text || v.message || '' : v == null ? '' : String(v));
  const group = (items, key, adviceOf) => { const m = new Map(); items.forEach(p => { const k = key(p); if (!m.has(k)) m.set(k, { why: k, fix: adviceOf ? adviceOf(p) : '', pages: [] }); m.get(k).pages.push(p); }); return [...m.values()].sort((a, b) => b.pages.length - a.pages.length); };
  const notIdx = group(pages.filter(p => p.g_state === 'not_indexed' || p.g_state === 'blocked'), p => txt(p.g_reason) || 'Google gave no reason yet', p => txt(p.g_advice));
  const tech = group(pages.filter(p => ['risky', 'blocked'].includes(p.tech?.verdict)), p => txt((p.tech.reasons || [])[0]) || 'Needs a look');
  const skipped = group(pages.filter(p => p.skip_reason), p => txt(p.skip_reason));
  const indexed = pages.filter(p => p.g_state === 'indexed').length, unchecked = pages.filter(p => !p.g_state).length;
  if (!last.at && !pages.length) return null;
  const Row = ({ g, tone }) => (
    <li className="py-2"><div className="flex flex-wrap items-baseline gap-x-2"><span className={`text-13 font-semibold ${tone}`}>{g.pages.length} {g.pages.length === 1 ? 'page' : 'pages'}</span><span className="text-13 text-slate-800">{g.why}</span></div>
      {g.fix && <div className="text-12.5 text-slate-600 mt-0.5">What to do: {g.fix}</div>}
      <div className="text-12 text-slate-500 mt-0.5 break-all">{g.pages.slice(0, 4).map(path).join(' · ')}{g.pages.length > 4 ? ` · and ${g.pages.length - 4} more` : ''}</div></li>);
  return (
    <div className="mt-4 rounded-lg ring-1 ring-slate-200 bg-slate-50/60 px-4 py-3">
      <div className="text-13 font-semibold text-slate-900">Conclusion of the last run</div>
      <p className="text-13 text-slate-700 mt-1">{indexed} of {pages.length} pages are in Google{unchecked ? `, ${unchecked} not asked yet` : ''}. {notIdx.length ? `${notIdx.reduce((n, g) => n + g.pages.length, 0)} are not indexed, for these reasons:` : 'Nothing is waiting to be indexed.'}</p>
      {notIdx.length > 0 && <ul className="divide-y divide-slate-200">{notIdx.map(g => <Row key={g.why} g={g} tone="text-amber-700" />)}</ul>}
      {tech.length > 0 && <><div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mt-3">Could stop Google (our own check)</div><ul className="divide-y divide-slate-200">{tech.map(g => <Row key={g.why} g={g} tone="text-red-700" />)}</ul></>}
      {skipped.length > 0 && <><div className="text-12 font-semibold uppercase tracking-wide text-slate-500 mt-3">Not sent to other engines</div><ul className="divide-y divide-slate-200">{skipped.map(g => <Row key={g.why} g={g} tone="text-amber-700" />)}</ul></>}
      <p className="text-12 text-slate-500 mt-2">{last.submitted != null ? `${last.submitted} page${last.submitted === 1 ? '' : 's'} sent to Bing and the other engines in this run.` : ''}{last.submitted === 0 && !d.key.ready ? ' Nothing was sent because the key file was not verified at that time.' : last.submitted === 0 ? ' Nothing new needed sending.' : ''}</p>
    </div>);
}

export default function PageIndexingPage() {
  return (
    <SeoShell step="indexing" title="Page Indexing" subtitle="Which pages of your site Google and the other search engines know, and getting new pages found sooner.">
      {(b) => <Indexing key={b.id} b={b} />}
    </SeoShell>
  );
}
