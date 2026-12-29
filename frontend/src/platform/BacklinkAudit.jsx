import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { RefreshCw, CheckCircle2, Download, ExternalLink, Info, Mail, Search, ShieldBan, Upload, Undo2, X, Copy } from 'lucide-react';
import { Card, Button, ErrorNote, Modal, SkList, useAction, useToast, Tabs } from './SeoUi';
import Select from './../components/Select';
import { usePager, Pager, downloadCsv } from './DataTable';
import { api, useApi } from './seoApi';
import AuditOverview from './BacklinkAuditOverview';
import InsightStrip from './BacklinkAuditInsights';
import { AuditTab, LostFoundTab, TargetPagesTab } from './BacklinkAuditTabs';

const TABS = [['overview', 'Overview'], ['audit', 'Audit'], ['remove', 'Remove'], ['disavow', 'Disavow'], ['lost', 'Lost & Found'], ['pages', 'Target Pages'], ['about', 'About']];
const BAND = { toxic: ['Toxic', 'bg-rose-50 text-rose-700', 'bg-rose-500'], potential: ['Potentially toxic', 'bg-amber-50 text-amber-700', 'bg-amber-400'], clean: ['Non-toxic', 'bg-emerald-50 text-emerald-700', 'bg-emerald-500'], unknown: ['Not judged', 'bg-slate-100 text-slate-600', 'bg-slate-300'] };
const AUTH = [['', 'Authority Score'], ['80-100', '80 to 100'], ['60-79', '60 to 79'], ['40-59', '40 to 59'], ['20-39', '20 to 39'], ['0-19', '0 to 19']];
const fmt = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const date = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const sel = 'h-9 text-13 min-w-[130px]';
const box = 'h-4 w-4 rounded border-slate-300 cursor-pointer';

/** Sets the decision for some referring domains (null clears it). */
function useDecide(b, rep, toast) {
  const [busy, , run] = useAction();
  return [busy, (domains, status, say) => run('decide', async () => {
    await api(`/businesses/${b.id}/backlink-intel/reviews`, { method: 'PUT', body: { domain: rep.data.domain, source_domains: domains, status } });
    toast(say || 'Saved.');
    rep.reload(true);
  })];
}

function ToxicityCell({ d, markers }) {
  const [label, , bar] = BAND[d.band];
  const names = d.markers.map(k => markers[k]?.label).filter(Boolean);
  const title = `${label}${d.reason ? `: ${d.reason}` : ''}${names.length ? `\nToxic markers: ${names.join(', ')}` : ''}`;
  return d.toxicity == null
    ? <span className="inline-flex items-center gap-1.5 text-slate-400" title={title}>Not judged</span>
    : <span className="inline-flex items-center gap-2" title={title}><b className="w-7 tabular-nums text-slate-900">{d.toxicity}</b><span className="h-1.5 w-16 rounded-full bg-slate-100 overflow-hidden"><span className={`block h-full rounded-full ${bar}`} style={{ width: `${d.toxicity}%` }} /></span></span>;
}

function MarkerChips({ d, markers }) {
  if (!d.markers.length) return <span className="text-slate-300">â€”</span>;
  const shown = d.markers.slice(0, 2);
  return (
    <span className="inline-flex flex-wrap gap-1">
      {shown.map(k => <span key={k} title={markers[k]?.why} className={`whitespace-nowrap rounded px-1.5 py-0.5 text-11.5 font-medium ${markers[k]?.kind === 'serious' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>{markers[k]?.label}</span>)}
      {d.markers.length > 2 && <span title={d.markers.slice(2).map(k => markers[k]?.label).join(', ')} className="rounded bg-slate-100 px-1.5 py-0.5 text-11.5 font-medium text-slate-600">+{d.markers.length - 2}</span>}
    </span>
  );
}

// ------------------------------------------------------------------------------------------------------------------------ Remove tab
/** Write to the site owner from here: the site's public contact addresses are looked up, the message can be changed, and sending moves the domain to "Not replied". */
function SendModal({ b, own, d, draft, onClose, onSent, toast }) {
  const [contacts, setContacts] = useState(null);
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [busy, err, run] = useAction();
  useEffect(() => {
    let live = true;
    api(`/businesses/${b.id}/backlink-hub/outreach/contacts`, { method: 'POST', body: { domain: d.domain } })
      .then(r => { if (live) { setContacts(r); if (r.contacts?.[0]) setTo(r.contacts[0].email); } })
      .catch(e => { if (live) setContacts({ contacts: [], note: e.message }); });
    return () => { live = false; };
  }, [b.id, d.domain]);
  const send = () => run('send', async () => {
    await api(`/businesses/${b.id}/backlink-hub/outreach/send`, { method: 'POST', body: { domain: d.domain, to: to.trim(), subject: subject.trim(), body: body.trim(), source: 'manual' } });
    await api(`/businesses/${b.id}/backlink-intel/reviews`, { method: 'PUT', body: { domain: own, source_domains: [d.domain], status: 'not_replied' } });
    toast(`Email sent to ${to.trim()}.`);
    onSent();
  });
  const inp = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-13 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';
  return (
    <Modal open title={`Ask ${d.domain} to remove the link`} onClose={onClose} width="max-w-2xl"
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" icon={Mail} busy={busy === 'send'} disabled={!/.+@.+\..+/.test(to) || subject.trim().length < 3 || body.trim().length < 30} onClick={send}>Send email</Button></>}>
      <div className="space-y-3">
        <div>
          <div className="text-12.5 font-semibold text-slate-700">Contact addresses found on {d.domain}</div>
          {!contacts ? <p className="mt-1 text-13 text-slate-500" role="status">Looking for the site's contact page…</p>
            : contacts.contacts.length ? <ul className="mt-1 space-y-1">{contacts.contacts.map(c => <li key={c.email}><label className="inline-flex items-center gap-2 text-13 text-slate-800 cursor-pointer"><input type="radio" name="contact" checked={to === c.email} onChange={() => setTo(c.email)} className="h-4 w-4 cursor-pointer" />{c.email}<span className="text-12 text-slate-400">({c.how})</span></label></li>)}</ul>
              : <p className="mt-1 text-13 text-amber-700">{contacts.note || 'No public email address was found.'} You can type an address below.</p>}
        </div>
        <label className="block text-12.5 font-semibold text-slate-700">To<input type="email" value={to} onChange={e => setTo(e.target.value)} aria-label="To" className={`${inp} mt-1 font-normal`} /></label>
        <label className="block text-12.5 font-semibold text-slate-700">Subject<input value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} aria-label="Subject" className={`${inp} mt-1 font-normal`} /></label>
        <label className="block text-12.5 font-semibold text-slate-700">Message<textarea value={body} onChange={e => setBody(e.target.value)} rows={9} maxLength={5000} aria-label="Message" className={`${inp} mt-1 font-normal`} /></label>
        <p className="text-12 text-slate-500">Replies come to your saved reply address. Read the message before you send it: it goes out as it is.</p>
        <ErrorNote>{err}</ErrorNote>
      </div>
    </Modal>
  );
}

const STAGE = {
  to_contact: { label: 'To contact', hint: 'Sites you decided to ask. Write to them next.', bar: 'bg-sky-300', text: 'text-sky-700', ring: 'ring-sky-300', soft: 'bg-sky-50' },
  not_replied: { label: 'Not replied', hint: 'You wrote and there is no answer yet. Wait a week, then write again.', bar: 'bg-sky-500', text: 'text-sky-800', ring: 'ring-sky-400', soft: 'bg-sky-50' },
  replied: { label: 'Replied', hint: 'The site owner answered. Check that the link is really gone.', bar: 'bg-indigo-500', text: 'text-indigo-700', ring: 'ring-indigo-400', soft: 'bg-indigo-50' },
  removed: { label: 'Removed', hint: 'The link is gone. Nothing more to do.', bar: 'bg-emerald-500', text: 'text-emerald-700', ring: 'ring-emerald-400', soft: 'bg-emerald-50' },
};

function RemoveTab({ b, rep, markers, toast, go }) {
  const data = rep.data;
  const [busy, decide] = useDecide(b, rep, toast);
  const rows = data.domains.filter(d => d.group === 'remove');
  const [state, setState] = useState('');
  const [q, setQ] = useState('');
  const [order, setOrder] = useState('new');
  const [writing, setWriting] = useState(null);
  const mailbox = useApi(`/businesses/${b.id}/backlink-hub/audit/mailbox`);
  const canSend = Boolean(mailbox.data?.connected);
  const own = data.domain;
  const mail = (d) => {
    const subject = `Please remove a link to ${own} from ${d.domain}`;
    const body = `Hello,\n\nI am writing about the links to ${own} on ${d.domain} (${d.links} link${d.links === 1 ? '' : 's'}). We did not ask for them and would be grateful if you could remove them.\n\nYou can see them here: ${(d.anchors || []).length ? `anchor text “${d.anchors[0]}”` : 'from your pages'}.\n\nThank you for your help.`;
    return { subject, body };
  };
  const copy = async (d) => { const m = mail(d); try { await navigator.clipboard.writeText(`Subject: ${m.subject}\n\n${m.body}`); toast('Email copied.'); } catch (e) { toast('Could not copy: select the text and copy it.'); } };
  const counts = Object.fromEntries(Object.keys(STAGE).map(k => [k, rows.filter(d => d.review === k).length]));
  const total = rows.length;
  const links = rows.reduce((n, d) => n + d.links, 0);
  const done = counts.removed, waiting = counts.to_contact + counts.not_replied;
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const t = (d) => Date.parse(d.first_seen || '') || 0;
    return rows.filter(d => (!state || d.review === state) && (!needle || d.domain.toLowerCase().includes(needle) || (d.anchor || '').toLowerCase().includes(needle)))
      .sort((x, y) => (order === 'toxic' ? (y.toxicity ?? -1) - (x.toxicity ?? -1) : order === 'links' ? y.links - x.links : t(y) - t(x)) || y.links - x.links);
  }, [rows, state, q, order]);
  const pg = usePager(shown, { size: 10, resetKey: `${state}|${q}|${order}` });
  const csv = () => downloadCsv(`removal-requests-${own}`, ['Domain', 'Status', 'Toxicity Score', 'Backlinks', 'First seen', 'Top anchor'], shown.map(d => [d.domain, STAGE[d.review]?.label || d.review, d.toxicity ?? '', d.links, date(d.first_seen), d.anchor || '']));
  return (
    <div className="space-y-3">
      {/* the pipeline: four steps, each a filter */}
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="text-14 font-semibold text-slate-900">Removal progress <span className="font-normal text-slate-500">· {total} site{total === 1 ? '' : 's'}, {fmt(links)} backlink{links === 1 ? '' : 's'}</span></div>
          <div className="text-13 text-slate-600">{total ? <><b className="text-emerald-700">{Math.round(100 * done / total)}%</b> removed · <b className="text-slate-900">{waiting}</b> waiting on you or on the site</> : 'Nothing sent yet'}</div>
        </div>
        <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Removal progress">{Object.entries(STAGE).map(([k, st]) => counts[k] > 0 && <div key={k} className={st.bar} style={{ width: `${100 * counts[k] / Math.max(1, total)}%` }} title={`${st.label}: ${counts[k]}`} />)}</div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">{Object.entries(STAGE).map(([k, st], i) => (
          <button key={k} type="button" aria-pressed={state === k} onClick={() => setState(state === k ? '' : k)} title={st.hint} className={`relative flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-left ring-1 cursor-pointer ${state === k ? `${st.soft} ${st.ring} ring-2` : 'bg-white ring-slate-200 hover:ring-slate-300'}`}>
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-13 font-bold text-white ${st.bar}`}>{i + 1}</span>
            <span className="min-w-0"><span className="block text-12.5 text-slate-600">{st.label}</span><span className="flex items-baseline gap-2"><span className={`text-22 font-bold leading-tight tabular-nums ${counts[k] ? st.text : 'text-slate-400'}`}>{counts[k]}</span>{total > 0 && counts[k] > 0 && <span className="text-12 text-slate-500">{Math.round(100 * counts[k] / total)}%</span>}</span></span>
          </button>))}</div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-sky-50 px-4 py-2 text-13 text-slate-700 ring-1 ring-sky-100"><Info size={15} className="shrink-0 text-sky-600" /><span><b>Ask first, disavow last.</b> Google advises asking the site owner to remove a harmful link, and disavowing only when that fails. Write the message here, then update the status as they answer.</span>
        {!canSend && <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('audit:open-panel', { detail: 'mail' }))} className="ml-auto font-semibold text-sky-700 hover:underline cursor-pointer">Connect your email to send from here</button>}</div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-5 py-3">
          <h3 className="text-15 font-semibold text-slate-900">Removal requests <span className="font-normal text-slate-500">({shown.length}{state || q ? ` of ${total}` : ''})</span></h3>
          {state && <button type="button" onClick={() => setState('')} className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-12 font-semibold text-sky-700 ring-1 ring-sky-200 cursor-pointer">{STAGE[state].label}<X size={12} /></button>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search domain or anchor" aria-label="Search the removal requests" className="h-8 w-52 rounded-md border border-slate-300 bg-white pl-8 pr-2 text-13 outline-none focus:border-sky-500" /></label>
            <Select value={order} onChange={e => setOrder(e.target.value)} className="h-8 text-13 min-w-[150px]" aria-label="Order"><option value="new">Newest first</option><option value="toxic">Most toxic first</option><option value="links">Most backlinks first</option></Select>
            <button type="button" onClick={csv} disabled={!shown.length} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-13 text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Download size={14} />Export to CSV</button>
          </div>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[960px] text-13">
          <thead className="bg-slate-50 text-12 text-slate-600"><tr>{['Referring Domain', 'Toxicity Score', 'Toxic Markers', 'Backlinks', 'First seen', 'Status', 'Message'].map(h => <th key={h} className="p-2 first:pl-5 text-left font-semibold whitespace-nowrap">{h}</th>)}<th className="p-2 pr-5 text-right font-semibold">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!pg.rows.length && <tr><td colSpan={8} className="px-5 py-12 text-center">
              {rows.length ? <p className="text-slate-500">Nothing matches. <button type="button" onClick={() => { setState(''); setQ(''); }} className="font-semibold text-sky-600 hover:underline cursor-pointer">Clear filters</button></p> : (
                <div className="mx-auto max-w-lg"><div className="text-14 font-semibold text-slate-900">No removal requests yet</div>
                  <ol className="mx-auto mt-2 inline-block space-y-1 text-left text-13 text-slate-600"><li><b>1.</b> In the Audit tab, press Remove on a site you want to ask.</li><li><b>2.</b> It lands here. Write the ready message and send it.</li><li><b>3.</b> Set the status as the owner answers.</li></ol>
                  <div className="mt-3"><button type="button" onClick={() => go?.('audit', 'toxic')} className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3 text-13 font-semibold text-white hover:bg-slate-700 cursor-pointer">Review toxic sites</button></div></div>)}</td></tr>}
            {pg.rows.map(d => {
              const m = mail(d); const st = STAGE[d.review] || STAGE.to_contact; return (
                <tr key={d.domain} className="align-middle hover:bg-slate-50">
                  <td className="p-2 pl-5 max-w-[240px]"><a href={`https://${d.domain}`} target="_blank" rel="noreferrer" className="block truncate font-semibold text-indigo-700 hover:underline">{d.domain}</a>{d.anchor && <div className="truncate text-12 text-slate-500" title={d.anchor}>“{d.anchor}”</div>}</td>
                  <td className="p-2 whitespace-nowrap"><ToxicityCell d={d} markers={markers} /></td>
                  <td className="p-2 max-w-[240px]"><MarkerChips d={d} markers={markers} /></td>
                  <td className="p-2 tabular-nums">{fmt(d.links)}{d.pages > 1 && <div className="text-11.5 text-slate-400">{d.pages} pages</div>}</td>
                  <td className="p-2 whitespace-nowrap text-slate-600">{date(d.first_seen)}</td>
                  <td className="p-2"><span className="inline-flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${st.bar}`} /><Select value={d.review} onChange={e => decide([d.domain], e.target.value, 'Status updated.')} className="h-8 text-13 min-w-[130px]" aria-label={`Status for ${d.domain}`}>{Object.entries(STAGE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select></span></td>
                  <td className="p-2 whitespace-nowrap"><span className="inline-flex gap-1.5">
                    {canSend
                      ? <button type="button" onClick={() => setWriting(d)} className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-12 font-semibold text-white hover:bg-slate-700 cursor-pointer"><Mail size={13} />Send email</button>
                      : <button type="button" onClick={() => window.dispatchEvent(new CustomEvent('audit:open-panel', { detail: 'mail' }))} title="Connect your email to send from here" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-12 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 cursor-pointer"><Mail size={13} />Connect email</button>}
                    <a href={`mailto:?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-12 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50"><Mail size={13} />Write email</a>
                    <button type="button" onClick={() => copy(d)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-12 font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 cursor-pointer"><Copy size={13} />Copy</button></span></td>
                  <td className="p-2 pr-5 text-right whitespace-nowrap"><span className="inline-flex items-center gap-1.5">
                    <button type="button" disabled={busy === 'decide'} onClick={() => decide([d.domain], 'disavow', 'Moved to the disavow list.')} title="The site did not answer: ask Google to ignore it" className="rounded-md px-2 py-1 text-12 font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50 cursor-pointer">Disavow</button>
                    <button type="button" title="Back to review" aria-label={`Move ${d.domain} back to review`} onClick={() => decide([d.domain], null, 'Moved back to review.')} className="text-slate-500 hover:text-slate-900 cursor-pointer"><Undo2 size={15} /></button></span></td>
                </tr>);
            })}
          </tbody></table></div>
        <Pager p={pg} label="requests" sizes={[10, 25, 50]} />
      </Card>
      {writing && <SendModal b={b} own={own} d={writing} draft={mail(writing)} toast={toast} onClose={() => setWriting(null)} onSent={() => { setWriting(null); rep.reload(true); mailbox.reload(true); }} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------------------ Disavow tab
function DisavowTab({ b, rep, toast }) {
  const data = rep.data;
  const [busy, decide] = useDecide(b, rep, toast);
  const [busy2, err, run] = useAction();
  const file = useRef(null);
  const rows = data.domains.filter(d => d.group === 'disavow');
  const waiting = rows.filter(d => d.review === 'disavow');
  const done = rows.length - waiting.length;
  const links = rows.reduce((n, d) => n + d.links, 0);
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const shown = useMemo(() => rows.filter(d => (!state || (state === 'done' ? d.review === 'disavowed' : d.review !== 'disavowed')) && (!q.trim() || d.domain.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((x, y) => (y.toxicity ?? -1) - (x.toxicity ?? -1) || y.links - x.links), [rows, q, state]);
  const pg = usePager(shown, { size: 10, resetKey: `${q}|${state}` });
  const exportTxt = () => {
    const text = `# Disavow file for ${data.domain}, made ${new Date().toISOString().slice(0, 10)} from our backlink audit.\n# Upload it in Google Search Console: Disavow links tool. Check each site first.\n${rows.map(d => `domain:${d.domain}\n`).join('')}`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a'); a.href = url; a.download = `disavow-${data.domain}.txt`; a.click(); URL.revokeObjectURL(url);
  };
  const onFile = (e) => {
    const fl = e.target.files?.[0]; e.target.value = '';
    if (!fl) return;
    run('import', async () => {
      const text = await fl.text();
      const r = await api(`/businesses/${b.id}/backlink-hub/audit/disavow/import`, { method: 'POST', body: { text } });
      toast(`${r.added} site${r.added === 1 ? '' : 's'} added${r.already ? `, ${r.already} already there` : ''}${r.skipped_urls ? `. ${r.skipped_urls} single-address line${r.skipped_urls === 1 ? '' : 's'} not added (the list works by site)` : ''}.`);
      rep.reload(true);
    });
  };
  const confirm = () => run('confirm', async () => { const r = await api(`/businesses/${b.id}/backlink-hub/audit/disavow/confirm`, { method: 'POST' }); toast(`${r.confirmed} site${r.confirmed === 1 ? '' : 's'} marked as disavowed.`); rep.reload(true); });
  // a draft of the toxic sites nobody has decided about: only downloaded, never sent anywhere
  const draft = () => run('draft', async () => {
    const r = await api(`/businesses/${b.id}/backlink-hub/audit/disavow/draft`);
    if (!r.count) { toast('No toxic sites are waiting for a decision.'); return; }
    const url = URL.createObjectURL(new Blob([r.text], { type: 'text/plain' }));
    const el = document.createElement('a'); el.href = url; el.download = `disavow-draft-${data.domain}.txt`; el.click(); URL.revokeObjectURL(url);
    toast(`Draft with ${r.count} toxic site${r.count === 1 ? '' : 's'} downloaded. Check each one before you upload it.`);
  });
  // real spam only: a toxic site that also shows a spam marker. Own and client sites are put on the whitelist first, so they are never in this file.
  const spam = () => run('spam', async () => {
    const r = await api(`/businesses/${b.id}/backlink-hub/audit/disavow/spam`);
    if (!r.spam) { toast(r.whitelisted ? `No spam found. ${r.whitelisted} own or client site${r.whitelisted === 1 ? '' : 's'} kept on the whitelist.` : 'No real spam found.'); rep.reload(true); return; }
    const url = URL.createObjectURL(new Blob([r.file], { type: 'text/plain' }));
    const el = document.createElement('a'); el.href = url; el.download = `disavow-spam-${data.domain}.txt`; el.click(); URL.revokeObjectURL(url);
    toast(`File with ${r.spam} spam site${r.spam === 1 ? '' : 's'} downloaded${r.whitelisted ? `; ${r.whitelisted} own or client site${r.whitelisted === 1 ? '' : 's'} whitelisted` : ''}. Check it, then upload it in Search Console.`);
    rep.reload(true);
  });
  const csv = () => downloadCsv(`disavow-${data.domain}`, ['Domain', 'Status', 'Toxicity Score', 'Backlinks', 'First seen'], shown.map(d => [d.domain, d.review === 'disavowed' ? 'Disavowed' : 'In file, not uploaded yet', d.toxicity ?? '', d.links, date(d.first_seen)]));
  // the three steps, each with its own button and a state that follows the data
  const steps = [
    {
      n: 1, title: 'Build the list', state: rows.length ? 'done' : 'now', text: rows.length ? `${rows.length} site${rows.length === 1 ? ' is' : 's are'} on the list.` : 'Press Disavow on a site in the Audit tab, or import a file you already have.',
      action: <div className="flex flex-wrap gap-2"><Button size="sm" icon={Download} busy={busy2 === 'draft'} onClick={draft} title="Download a draft of the toxic sites nobody has decided about. Nothing is sent.">Draft from toxic sites</Button><Button size="sm" icon={Download} busy={busy2 === 'spam'} onClick={spam} title="Real spam only. Your own and client sites are whitelisted first and never listed. Nothing is sent.">Spam-only file</Button><Button size="sm" icon={Upload} busy={busy2 === 'import'} onClick={() => file.current?.click()}>Import disavow file</Button></div>
    },
    {
      n: 2, title: 'Export and upload', state: !rows.length ? 'wait' : waiting.length ? 'now' : 'done', text: 'Upload the whole file in Google Search Console, Disavow links tool. A new file replaces the old one, and Google can take weeks to apply it.',
      action: <Button size="sm" icon={Download} variant="primary" onClick={exportTxt} disabled={!rows.length}>Export to TXT</Button>
    },
    {
      n: 3, title: 'Confirm', state: !rows.length ? 'wait' : waiting.length ? 'next' : 'done', text: 'We cannot see Google\'s side. Press “I uploaded it” and the sites are marked as disavowed.',
      action: <Button size="sm" icon={CheckCircle2} busy={busy2 === 'confirm'} onClick={confirm} disabled={!waiting.length} title="Mark every site waiting in the list as disavowed">I uploaded it ({waiting.length})</Button>
    },
  ];
  const dotCls = { done: 'bg-emerald-500 text-white', now: 'bg-indigo-600 text-white', next: 'bg-slate-200 text-slate-600', wait: 'bg-slate-200 text-slate-500' };
  return (
    <div className="space-y-3">
      <ErrorNote>{err}</ErrorNote>
      <div className="grid gap-3 lg:grid-cols-3">
        {steps.map(st => (
          <div key={st.n} className={`flex flex-col rounded-xl bg-white p-4 ring-1 ${st.state === 'now' ? 'ring-2 ring-indigo-300' : 'ring-slate-200'}`}>
            <div className="flex items-center gap-2.5"><span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-13 font-bold ${dotCls[st.state]}`}>{st.state === 'done' ? <CheckCircle2 size={15} /> : st.n}</span><span className="text-14 font-semibold text-slate-900">{st.title}</span>{st.state === 'now' && <span className="ml-auto rounded-full bg-indigo-50 px-2 py-0.5 text-11.5 font-semibold text-indigo-700">Next</span>}</div>
            <p className="mt-2 flex-1 text-13 text-slate-600">{st.text}</p>
            <div className="mt-3">{st.action}</div>
          </div>))}
        <input ref={file} type="file" accept=".txt,text/plain" className="hidden" onChange={onFile} aria-label="Choose a disavow .txt file" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[['On the list', rows.length, 'Sites in your disavow file', '', ''], ['Not uploaded yet', waiting.length, 'Waiting for you to upload them', 'wait', 'text-amber-600'], ['Disavowed', done, 'Uploaded to Google and confirmed here', 'done', 'text-emerald-600'], ['Backlinks covered', links, 'Links from the sites on the list', '', '']].map(([l, n, h, st, tone]) => {
          const on = st && state === st;
          const Tag = st ? 'button' : 'div';
          return <Tag key={l} type={st ? 'button' : undefined} onClick={st ? () => setState(on ? '' : st) : undefined} aria-pressed={st ? on : undefined} className={`rounded-xl bg-white px-4 py-3 text-left ring-1 ${on ? 'ring-2 ring-sky-300' : 'ring-slate-200'} ${st ? 'cursor-pointer hover:ring-slate-300' : ''}`}><div className="text-12.5 text-slate-600">{l}</div><div className={`text-24 font-bold tabular-nums leading-tight ${n ? (tone || 'text-slate-900') : 'text-slate-300'}`}>{fmt(n)}</div><div className="truncate text-12 text-slate-500">{h}</div></Tag>;
        })}
      </div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 px-5 py-3">
          <h3 className="text-15 font-semibold text-slate-900">Disavow list <span className="font-normal text-slate-500">({shown.length}{q || state ? ` of ${rows.length}` : ''})</span></h3>
          {state && <button type="button" onClick={() => setState('')} className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-0.5 text-12 font-semibold text-sky-700 ring-1 ring-sky-200 cursor-pointer">{state === 'done' ? 'Disavowed' : 'Not uploaded yet'}<X size={12} /></button>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="relative"><Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search domain" aria-label="Search the disavow list" className="h-8 w-48 rounded-md border border-slate-300 bg-white pl-8 pr-2 text-13 outline-none focus:border-sky-500" /></label>
            <button type="button" onClick={csv} disabled={!shown.length} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-white px-3 text-13 text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Download size={14} />Export to CSV</button>
          </div>
        </div>
        <div className="overflow-x-auto"><table className="w-full min-w-[820px] text-13">
          <thead className="bg-slate-50 text-12 text-slate-600"><tr>{['Domain', 'Toxicity Score', 'Backlinks', 'First seen', 'Status'].map(h => <th key={h} className="p-2 first:pl-5 text-left font-semibold whitespace-nowrap">{h}</th>)}<th className="p-2 pr-5 text-right font-semibold">Action</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!pg.rows.length && <tr><td colSpan={6} className="px-5 py-12 text-center text-slate-500">{rows.length ? <>Nothing matches. <button type="button" onClick={() => { setQ(''); setState(''); }} className="font-semibold text-sky-600 hover:underline cursor-pointer">Clear filters</button></> : 'The disavow list is empty. Press Disavow on a domain in the Audit tab, or import a file.'}</td></tr>}
            {pg.rows.map(d => (
              <tr key={d.domain} className="hover:bg-slate-50 align-middle"><td className="p-2 pl-5"><a href={`https://${d.domain}`} target="_blank" rel="noreferrer" className="font-semibold text-slate-800 hover:text-indigo-700 hover:underline">{d.domain}</a>{d.anchor && <div className="max-w-[260px] truncate text-12 text-slate-500">“{d.anchor}”</div>}</td>
                <td className="p-2 whitespace-nowrap"><ToxicityCell d={d} markers={{}} /></td><td className="p-2 tabular-nums">{fmt(d.links)}</td><td className="p-2 whitespace-nowrap text-slate-600">{date(d.first_seen)}</td>
                <td className="p-2"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-12 font-semibold ${d.review === 'disavowed' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{d.review === 'disavowed' ? 'Disavowed' : 'In file, not uploaded yet'}</span></td>
                <td className="p-2 pr-5 text-right"><button type="button" disabled={busy === 'decide'} onClick={() => decide([d.domain], null, 'Removed from the disavow list. Upload the file again to undo it on Google.')} className="inline-flex items-center gap-1 text-12.5 font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"><X size={13} />Remove</button></td></tr>))}
          </tbody></table></div>
        <Pager p={pg} label="sites" sizes={[10, 25, 50]} />
      </Card>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------------------ the page
function AboutTab({ rep }) {
  const d = rep.data, t = d.summary;
  const dot = (c) => <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${c}`} />;
  const judged = d.domains.filter(x => x.toxicity != null).length;
  const flagged = d.markers.filter(m => m.domains > 0);
  const flows = [['Audit', 'Every referring domain gets a Toxicity Score and the toxic markers it triggers. Open a domain to see its links.', 'bg-sky-500'], ['Remove', 'Ask the site owner to take the link down. We prepare the message and keep the status.', 'bg-indigo-500'], ['Disavow', 'For links that cannot be removed: export one file and upload it to Google.', 'bg-violet-500'], ['Whitelist', 'Keep a site you checked and trust. It stays in the audit and does not change the Overall Toxicity Score.', 'bg-emerald-500']];
  const scores = [
    ['Toxicity Score', '0 to 100, per site', 'Our risk reading of the site (relevance to your business, spam signals) together with Moz\'s spam score.', <span className="inline-flex gap-1"><span className="rounded bg-red-100 px-1.5 text-11.5 font-semibold text-red-700">60+ toxic</span><span className="rounded bg-orange-100 px-1.5 text-11.5 font-semibold text-orange-700">30–59 potential</span><span className="rounded bg-emerald-50 px-1.5 text-11.5 font-semibold text-emerald-700">&lt;30 fine</span></span>],
    ['Overall Toxicity Score', 'Low, Medium or High', 'High when more than 10% of your backlinks come from toxic sites, Medium from 3% to 10%, Low below 3%.', <span className="inline-flex gap-1"><span className="rounded bg-emerald-50 px-1.5 text-11.5 font-semibold text-emerald-700">&lt;3% low</span><span className="rounded bg-orange-100 px-1.5 text-11.5 font-semibold text-orange-700">3–10% medium</span><span className="rounded bg-red-100 px-1.5 text-11.5 font-semibold text-red-700">&gt;10% high</span></span>],
    ['Authority Score', '0 to 100, per site', 'Our own score for a site, from its Domain Authority and spam score.', null],
    ['New, Broken, Lost', 'Links and sites', 'New: first found in the last 30 days. Broken: the page of yours the link points to does not load. Lost: the link is gone.', null],
    ['Anchor types', '7 kinds', 'Money (keyword or commercial phrase), Compound (brand plus other words), Branded, Organic (one plain word), Naked (a web address), Empty (no text), Other.', null],
    ['Link types', 'Text and Image', 'Told apart by the link text. Frame and Form links cannot be told apart by our crawler.', null],
  ];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="text-18 font-bold text-slate-900">About the Backlink Audit</h3><p className="text-13 text-slate-600">Find the links that can hurt your site, then decide what to do about each one.</p></div>
        <div className="flex flex-wrap gap-2 text-13">{[[fmt(d.domains.length), 'sites audited'], [fmt(judged), 'judged'], [fmt(flagged.length), 'warning signs found'], [t.risk || '—', 'overall risk']].map(([v, l]) => <span key={l} className="rounded-lg bg-white px-3 py-1.5 ring-1 ring-slate-200"><b className="tabular-nums text-slate-900">{v}</b> <span className="text-slate-500">{l}</span></span>)}</div></div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {flows.map(([title, x, c], i) => (
          <div key={title} className="relative overflow-hidden rounded-xl bg-white p-4 ring-1 ring-slate-200"><span className={`absolute inset-x-0 top-0 h-1 ${c}`} />
            <div className="flex items-center gap-2"><span className={`grid h-6 w-6 place-items-center rounded-full text-12 font-bold text-white ${c}`}>{i + 1}</span><span className="text-14 font-semibold text-slate-900">{title}</span></div>
            <p className="mt-2 text-13 text-slate-600">{x}</p></div>))}
      </div>

      <Card title="How the scores work">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {scores.map(([title, sub, x, chips]) => (
            <div key={title} className="rounded-lg bg-slate-50 p-3.5"><div className="flex items-baseline justify-between gap-2"><span className="text-13.5 font-semibold text-slate-900">{title}</span><span className="text-12 text-slate-500">{sub}</span></div><p className="mt-1 text-13 text-slate-600">{x}</p>{chips && <div className="mt-2">{chips}</div>}</div>))}
        </div>
      </Card>

      <Card title="How the audit decides" subtitle="Toxic markers we can really tell, and the ones we cannot">
        <div className="grid gap-x-8 gap-y-4 text-13 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div><div className="mb-2 flex items-center justify-between"><span className="font-semibold text-slate-800">Checked on every linking site</span><span className="text-12 text-slate-500">{flagged.length} of {d.markers.length} found on your sites</span></div>
            <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">{d.markers.map(m => (
              <li key={m.key} className="flex items-start gap-3 px-3 py-2">{dot(m.kind === 'serious' ? 'bg-rose-500' : 'bg-slate-400')}<span className="min-w-0 flex-1"><b className="text-slate-800">{m.label}</b>{m.kind === 'serious' && <span className="ml-2 rounded bg-rose-50 px-1.5 text-11 font-semibold text-rose-700">serious</span>}<span className="block text-slate-500">{m.why}</span></span>
                <span className={`shrink-0 text-right tabular-nums ${m.domains ? 'font-semibold text-slate-900' : 'text-slate-300'}`}>{m.domains}<span className="block text-11.5 font-normal text-slate-500">site{m.domains === 1 ? '' : 's'}</span></span></li>))}</ul></div>
          <div><div className="mb-2 font-semibold text-slate-800">Not checked: our crawler cannot see these</div><ul className="space-y-1.5 text-slate-600">{d.not_told.map(n => <li key={n} className="flex items-start gap-2">{dot('bg-slate-300')}{n}</li>)}</ul>
            <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800">They need an index of the whole web, which we do not have. We do not guess them.</p></div>
        </div>
      </Card>
    </div>
  );
}

export default function BacklinkAudit({ b }) {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'overview';
  const [preset, setPreset] = useState(null);
  const [toast, toastNode] = useToast();
  const [busy, , run] = useAction();
  const au = useApi(`/businesses/${b.id}/backlink-hub/audit`);
  const rep = useApi(`/businesses/${b.id}/backlink-hub/audit/report`);
  const sm = useApi(`/businesses/${b.id}/backlink-hub/summary`);
  const conn = useApi(`/businesses/${b.id}/connections`);
  const markers = useMemo(() => Object.fromEntries((rep.data?.markers || []).map(m => [m.key, m])), [rep.data]);
  const go = (t, band, q, category, auth) => { setPreset(band && typeof band === 'object' ? band : (band || q || category || auth ? { band, q, category, auth } : null)); setParams(prev => { const n = new URLSearchParams(prev); n.set('tab', t); return n; }, { replace: false }); window.scrollTo?.({ top: 0 }); };
  const onChanged = () => { au.reload(true); rep.reload(true); sm.reload(true); };
  const rerun = () => run('rerun', async () => { await api(`/businesses/${b.id}/backlink-intel/bot/run`, { method: 'POST' }); toast('Looking for backlinks again. This page updates when it is done.'); setTimeout(onChanged, 4000); });
  if (rep.error || au.error) return <Card><ErrorNote>{(rep.error || au.error).message}</ErrorNote></Card>;
  if (rep.data && rep.data.state !== 'ok') return <Card><p className="text-13 text-slate-500">Add the project's website first.</p></Card>;
  const c = rep.data?.counts;
  const badge = { audit: c?.review, remove: c?.remove, disavow: c?.disavow, pages: rep.data?.target_pages?.length, lost: rep.data?.totals?.lost };
  const integ = (conn.data?.connections || []).filter(x => x.key === 'search_console' || x.key === 'analytics');
  const lastUpdate = sm.data?.crawler?.last_sync_at;
  return (
    <div className="space-y-3">
      {/* one row: the site, its risk and when it was read on the left, the three buttons on the right (the page title above already says "Backlink Audit") */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-13 text-slate-600">
          <h1 className="text-18 font-semibold tracking-tight text-slate-900">Backlink Audit</h1><span className="h-5 w-px bg-slate-300" aria-hidden="true" />
          {rep.data?.domain
            ? <a href={`https://${rep.data.domain}`} target="_blank" rel="noreferrer" title="Report scope: all links to this site. Open the website" className="inline-flex items-center gap-1.5 text-16 font-bold text-sky-700 hover:underline">{rep.data.domain}<ExternalLink size={14} className="text-slate-400" /></a>
            : <span className="inline-block h-6 w-40 rounded bg-slate-100 animate-pulse" />}
          {['High', 'Medium'].includes(rep.data?.summary?.risk) && <button type="button" data-testid="risk-chip" onClick={() => go('audit', 'toxic')} title="Share of your backlinks that come from toxic sites. Click to review them." className={`inline-flex items-center gap-1.5  text-12 font-semibold  cursor-pointer ${rep.data.summary.risk === 'High' ? 'bg-red-600 text-white ring-red-700 hover:bg-red-700' : 'bg-orange-100 text-orange-800 ring-orange-300 hover:bg-orange-200'}`}><ShieldBan size={13} />{rep.data.summary.risk} toxicity {rep.data.summary.toxic_share}%</button>}
          <span className="text-12.5 text-slate-500" title="When our crawler last read your backlinks">Updated {lastUpdate ? new Date(lastUpdate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—'}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="sm" icon={RefreshCw} busy={busy === 'rerun'} onClick={rerun} title="Look for backlinks again">Rerun campaign</Button>
          <Link to="/connections" title="Search Console and Google Analytics: connect them for traffic and disavow data" className="inline-flex h-8 items-center gap-2 rounded-lg bg-white px-3 text-13 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Integrations <span className="rounded-full bg-slate-100 px-2 py-0.5 text-12">{integ.filter(x => x.connected).length}/{integ.length || 2}</span></Link>
          <Button size="sm" icon={Upload} onClick={() => window.print()}>Export to PDF</Button>
        </div>
      </div>
      <Tabs label="Backlink audit" className="!mb-0" wrap value={tab} onChange={go} tabs={TABS.map(([k, l]) => ({ id: k, label: l, count: badge[k] != null ? fmt(badge[k]) : undefined }))} />
      {!rep.data ? <SkList rows={6} /> : (
        <>
          <div className={['overview', 'audit'].includes(tab) ? '' : 'hidden'}><InsightStrip b={b} rep={rep} au={au} sm={sm} go={go} toast={toast} onChanged={onChanged} /></div>
          {tab === 'overview' && <AuditOverview b={b} rep={rep} go={go} />}
          {tab === 'audit' && <AuditTab b={b} rep={rep} markers={markers} filterPreset={preset} toast={toast} key={JSON.stringify(preset)} />}
          {tab === 'remove' && <RemoveTab b={b} rep={rep} markers={markers} toast={toast} go={go} />}
          {tab === 'disavow' && <DisavowTab b={b} rep={rep} toast={toast} />}
          {tab === 'lost' && <LostFoundTab b={b} rep={rep} markers={markers} toast={toast} filterPreset={preset} key={JSON.stringify(preset)} />}
          {tab === 'pages' && <TargetPagesTab rep={rep} go={go} />}
          {tab === 'about' && <AboutTab rep={rep} />}
        </>)}
      {toastNode}
    </div>
  );
}

