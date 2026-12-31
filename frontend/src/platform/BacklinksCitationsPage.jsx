import { useCrumb } from './crumbs';
import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, CheckCircle2, Clock3, Copy, Download, ExternalLink, Link2, Minus, Pencil, Plus, Search, ShieldCheck, Trash2, X } from 'lucide-react';
import { SeoShell, Tabs, Button, ErrorNote, PageTools, useToast, useAction, useUrlTab, useDoubleConfirm, inputCls, SkTable } from './SeoUi';
import { api, useApi, fmtDate } from './seoApi';
import { downloadCsv } from './DataTable';
import OutreachHub from './OutreachHub';

const sameDigits = (a, b) => { const x = String(a || '').replace(/\D/g, ''), y = String(b || '').replace(/\D/g, ''); return x.length >= 7 && y.length >= 7 && (x.endsWith(y.slice(-8)) || y.endsWith(x.slice(-8))); };
const isLink = (u) => /^https?:\/\/\S+\.\S+/i.test(u.trim());
const short = (u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
const siteSlug = (b) => String(b?.website || b?.name || 'site').replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/[^a-z0-9.-]+/gi, '-');

// What is known about a listing, in the order it needs a person. Only "confirmed" was read by us on Google or on the listing page.
const GROUPS = [
  { id: 'fix', label: 'Need fixing', title: 'Fix these first', hint: 'We opened the page and something differs from your business details.', tone: 'text-rose-600', dot: 'bg-rose-500' },
  { id: 'check', label: 'Need a check', title: 'Check these', hint: 'A link is saved, but we could not confirm it is your public listing.', tone: 'text-amber-600', dot: 'bg-amber-500' },
  { id: 'told', label: 'Marked by you', title: 'Marked correct by you', hint: 'You said these are right. We have not been able to confirm them.', tone: 'text-sky-700', dot: 'bg-sky-500' },
  { id: 'waiting', label: 'Waiting', title: 'Waiting to go live', hint: 'Submitted. When the listing is live, add its link.', tone: 'text-slate-600', dot: 'bg-slate-400' },
  { id: 'none', label: 'No link saved', title: 'No listing saved', hint: 'You may already be listed. Look first, so you do not create a second listing.', tone: 'text-slate-600', dot: 'bg-slate-300' },
  { id: 'confirmed', label: 'Confirmed', title: 'Confirmed', hint: 'Read on Google or on the listing page itself.', tone: 'text-emerald-600', dot: 'bg-emerald-500' }
];
const GROUP = Object.fromEntries(GROUPS.map(g => [g.id, g]));

const groupOf = (d) => {
  if (d.managed) return d.status === 'listed' ? 'confirmed' : 'none';
  if (d.status === 'pending') return 'waiting';
  if (d.account_page) return 'check'; // a private or wrong link proves nothing, whoever marked it
  if (d.status === 'inconsistent') return 'fix';
  if (d.status === 'listed') return d.confidence === 'verified' ? (d.found?.address_ok === false ? 'fix' : 'confirmed') : d.confidence === 'self_reported' ? 'told' : 'check';
  if (d.status === 'missing') return d.url ? 'fix' : 'none';
  return d.url ? 'check' : 'none';
};

const LOOK_AT = {
  bing: (q) => `https://www.bing.com/maps?q=${q}`,
  apple: (q) => `https://maps.apple.com/?q=${q}`
};
/** A search the person opens: there is no service that reports listings, so nothing is looked up in the background. */
const lookUrl = (d, b) => {
  const name = `${b.name} ${b.city || ''}`.trim();
  return LOOK_AT[d.key]?.(encodeURIComponent(name)) || (d.domain ? `https://www.google.com/search?q=${encodeURIComponent(`site:${d.domain} ${name}`)}` : null);
};

function CopyButton({ text, label }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text || ''); setDone(true); setTimeout(() => setDone(false), 1500); } catch { /* the browser refused: nothing was copied, so nothing is claimed */ } };
  return <button type="button" onClick={copy} disabled={!text} aria-label={`Copy ${label}`} title={`Copy ${label}`} className="w-7 h-7 shrink-0 rounded-md flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-30 cursor-pointer">{done ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}</button>;
}

const Fact = ({ state, children }) => {
  const [I, tone] = state === true ? [Check, 'text-emerald-700'] : state === false ? [X, 'text-rose-700'] : [Minus, 'text-slate-500'];
  return <span className={`inline-flex items-center gap-1 text-12 font-medium ${tone}`}><I size={13} className="shrink-0" />{children}</span>;
};

/** What we read on the listing page, next to the profile: only for pages that were really opened. */
function Facts({ d, nap }) {
  if (d.managed || d.confidence !== 'verified' || !d.found) return null;
  const nameOk = d.status !== 'missing', social = d.kind === 'social', f = d.found;
  const phoneOk = !nap.phone ? null : d.status === 'listed' && !social ? true : f.phone ? sameDigits(f.phone, nap.phone) : social ? null : false;
  if (!nameOk) return <Fact state={false}>Your business name is not on this page</Fact>;
  return (
    <>
      <Fact state>{social ? 'Name or website found' : 'Name found'}</Fact>
      <Fact state={phoneOk}>{phoneOk ? 'Phone matches' : phoneOk === null ? 'Phone not shown to us' : f.phone ? `Phone on the page: ${f.phone}` : 'Your phone is not on the page'}</Fact>
      {!social && <Fact state={f.address_ok ?? null}>{f.address_ok ? 'Address matches' : f.address_ok === false ? 'Your address is not on the page' : 'Address not compared'}</Fact>}
    </>);
}

const linkBtn = 'h-8 px-3 rounded inline-flex items-center gap-1.5 text-12.5 font-semibold whitespace-nowrap cursor-pointer';

/** One listing site: what is known, the listing link, and the one thing to do next. */
function Listing({ d, group, b, nap, base, reload, toast }) {
  const navigate = useNavigate();
  const [busy, error, run, setError] = useAction();
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(d.url || '');
  const [ask, confirmNode] = useDoubleConfirm();
  const verify = () => run('verify', async () => { const r = await api(`${base}/listings/${d.key}/verify`, { method: 'POST' }); toast(r.note); reload(); });
  const saveUrl = () => run('save', async () => {
    await api(`${base}/listings/${d.key}`, { method: 'PUT', body: { url: url.trim() } });
    setEditing(false);
    try { const r = await api(`${base}/listings/${d.key}/verify`, { method: 'POST' }); toast(r.note); } finally { reload(); } // the link is saved even when the page could not be opened
  });
  const mark = (status) => run('mark', async () => { await api(`${base}/listings/${d.key}`, { method: 'PUT', body: { status, note: status === 'pending' ? `Submitted ${new Date().toLocaleDateString('en-GB')}` : '' } }); reload(); });
  const remove = () => ask({ what: `your saved ${d.label} listing`, effect: 'The saved link and its check are removed from this list. The listing on the site itself is not touched.', onConfirm: () => run('remove', async () => { await api(`${base}/listings/${d.key}`, { method: 'DELETE' }); setUrl(''); reload(); }) });
  const startEdit = () => { setUrl(d.account_page ? '' : d.url || ''); setEditing(true); setError(''); };
  const look = lookUrl(d, b);
  const linkText = d.account_page ? 'Add public link' : 'I have a link';
  const text = d.managed ? (group === 'confirmed' ? 'Connected. Read from Google Business Profile.' : d.note)
    : d.account_page ? `${d.status === 'listed' ? 'You marked it correct, but the' : 'The'} saved link is not your public listing. ${/account page/.test(d.note || '') ? 'It is your private account page.' : d.note || ''}`
    : group === 'confirmed' ? (/make sure/.test(d.note || '') ? 'We found the name only. Make sure this profile is yours.' : null)
      : group === 'none' ? null
        : d.note || (group === 'told' ? 'Not confirmed by us.' : 'Not checked yet.');
  return (
    <li className="px-4 py-3">
      {confirmNode}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2.5">
        <span aria-hidden="true" className="w-9 h-9 rounded-lg bg-slate-100 text-slate-600 text-13 font-bold flex items-center justify-center shrink-0">{d.label.charAt(0).toUpperCase()}</span>
        <div className="min-w-0 flex-1 basis-52">
          <div className="flex flex-wrap items-baseline gap-x-2"><span className="text-13.5 font-semibold text-slate-900">{d.label}</span><span className="text-11.5 text-slate-500">{d.kind_label}</span></div>
          {d.url && !editing && <a href={d.url} target="_blank" rel="noreferrer" title={d.url} className="mt-0.5 flex max-w-full items-center gap-1 text-12.5 text-indigo-600 hover:underline"><span className="truncate">{short(d.url)}</span><ExternalLink size={12} className="shrink-0" /></a>}
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 empty:hidden"><Facts d={d} nap={nap} /></div>
          {text && !editing && <p className="mt-1 text-12.5 leading-snug text-slate-600">{text}</p>}
          {!d.managed && d.url && d.confidence === 'verified' && d.checked_at && <p className="mt-1 text-11.5 text-slate-500">Page opened {fmtDate(d.checked_at)}</p>}
        </div>
        {!editing && (
          <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
            {d.managed ? <Button size="sm" onClick={() => navigate('/gmb-profile?tab=profile')}>{group === 'confirmed' ? 'Manage' : 'Connect'}</Button> : (
              <>
                {(group === 'none' || d.account_page) && look && <a href={look} target="_blank" rel="noreferrer" title={`Search for ${b.name} on ${d.label} in a new tab`} className={`${linkBtn} bg-slate-100 text-slate-700 hover:bg-slate-200`}><Search size={13} />Look for it</a>}
                {(group === 'none' || group === 'waiting' || d.account_page) && <Button size="sm" icon={Link2} onClick={startEdit}>{linkText}</Button>}
                {group === 'none' && d.submit_url && <a href={d.submit_url} target="_blank" rel="noreferrer" className={`${linkBtn} bg-indigo-600 text-white hover:bg-indigo-700`}><Plus size={13} />Add business</a>}
                {group === 'none' && <button type="button" onClick={() => mark('pending')} disabled={busy === 'mark'} aria-label={`Mark ${d.label} as submitted`} title="I submitted it and I am waiting for it to go live" className="w-8 h-8 rounded flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-indigo-600 cursor-pointer disabled:opacity-40"><Clock3 size={15} /></button>}
                {d.url && !d.account_page && <Button size="sm" icon={ShieldCheck} busy={busy === 'verify'} onClick={verify}>{group === 'check' ? 'Check' : 'Check again'}</Button>}
                {d.status === 'unchecked' && d.url && <Button size="sm" icon={Check} busy={busy === 'mark'} onClick={() => mark('listed')} title="I opened my public listing and the name, address and phone are right">It is correct</Button>}
                {d.url && !d.account_page && <button type="button" onClick={startEdit} aria-label={`Edit ${d.label} link`} title="Edit link" className="w-8 h-8 rounded flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-indigo-600 cursor-pointer"><Pencil size={14} /></button>}
                {d.source === 'manual' && <button type="button" onClick={remove} aria-label={`Remove ${d.label} entry`} title="Remove from this list" className="w-8 h-8 rounded flex items-center justify-center text-slate-500 hover:bg-rose-50 hover:text-rose-600 cursor-pointer"><Trash2 size={14} /></button>}
              </>)}
          </div>)}
      </div>
      {editing && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 sm:pl-[52px]">
          <input autoFocus type="url" className={`${inputCls} !h-9 text-13 flex-1 min-w-[200px]`} value={url} onChange={e => setUrl(e.target.value)} placeholder={`Link of your public page${d.domain ? ` on ${d.domain}` : ''}`} aria-label={`${d.label} listing link`} onKeyDown={e => { if (e.key === 'Enter' && isLink(url)) saveUrl(); if (e.key === 'Escape') setEditing(false); }} />
          <Button size="sm" variant="primary" busy={busy === 'save'} disabled={!isLink(url)} onClick={saveUrl}>Save and check</Button>
          <Button size="sm" onClick={() => { setEditing(false); setError(''); }}>Cancel</Button>
        </div>)}
      {error && <p role="alert" className="mt-2 text-12.5 text-rose-700 sm:pl-[52px]">{error}</p>}
    </li>
  );
}

function BusinessDetails({ nap }) {
  const navigate = useNavigate();
  const rows = [['Name', nap.name], ['Address', nap.address], ['Phone', nap.phone], ['Website', nap.website]];
  const missing = rows.filter(([, v]) => !v).map(([k]) => k.toLowerCase());
  return (
    <section aria-label="Your business details" className="rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <h2 className="text-14 font-bold text-slate-900">Your business details</h2>
        <button type="button" onClick={() => navigate('/gmb-profile?tab=profile&sub=edit&step=contact')} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">Edit</button>
      </div>
      <p className="px-4 pt-0.5 text-12.5 text-slate-500">Use exactly these on every site.</p>
      <dl className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start gap-2 py-2 pl-4 pr-2">
            <div className="min-w-0 flex-1"><dt className="text-11.5 text-slate-500">{k}</dt><dd className={`text-13 break-words ${v ? 'text-slate-900' : 'text-amber-700'}`}>{v || 'Not added yet'}</dd></div>
            <CopyButton text={v} label={k.toLowerCase()} />
          </div>))}
      </dl>
      {missing.length > 0 && <p className="flex gap-2 border-t border-slate-100 px-4 py-2.5 text-12.5 text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" />Without your {missing.join(' and ')}, we cannot compare it on listing pages.</p>}
    </section>);
}

const HowItWorks = () => (
  <section aria-label="How checking works" className="rounded-xl bg-white ring-1 ring-slate-200 px-4 py-3">
    <h2 className="text-14 font-bold text-slate-900">How checking works</h2>
    <ul className="mt-2 space-y-2 text-12.5 leading-snug text-slate-600">
      <li className="flex gap-2"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />We open the link you save and compare the page with your details.</li>
      <li className="flex gap-2"><Link2 size={14} className="mt-0.5 shrink-0 text-indigo-600" />Save the public page customers see, not your login or account page.</li>
      <li className="flex gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-600" />Some sites, such as Justdial and LinkedIn, often block our check. Open those yourself and press “It is correct”.</li>
      <li className="flex gap-2"><Search size={14} className="mt-0.5 shrink-0 text-slate-500" />We do not search for listings on our own. “Look for it” opens a search for you.</li>
    </ul>
  </section>);

function Listings({ b, ov, reload, toast }) {
  const [busy, scanError, run] = useAction();
  const [filter, setFilter] = useState(null);
  const nap = ov.nap || {};
  const all = (ov.directories || []).map(d => ({ d, group: groupOf(d) }));
  const count = (id) => all.filter(x => x.group === id).length;
  const active = filter && count(filter) ? filter : null; // the last listing of a filter can move to another group
  const shown = GROUPS.filter(g => (!active || g.id === active) && count(g.id));
  const links = all.filter(({ d }) => !d.managed && d.source === 'manual' && d.url && !d.account_page).length;
  const base = `/businesses/${b.id}/citations`;
  const scan = () => run('scan', async () => {
    const r = await api(`${base}/scan`, { method: 'POST' });
    toast(`${r.checked + r.failed} saved link${r.checked + r.failed === 1 ? '' : 's'} tried${r.failed ? `, ${r.failed} did not open` : ''}. See the result on each listing.`);
    reload();
  });
  const exportCsv = () => downloadCsv(`citations-${siteSlug(b)}`, ['Site', 'Kind', 'What we know', 'Listing link', 'Page title', 'Phone on the page', 'Note', 'Last update'],
    shown.flatMap(g => all.filter(x => x.group === g.id)).map(({ d, group }) => [d.label, d.kind_label || '', GROUP[group].label, d.url || '', d.found?.name || '', d.found?.phone || '', d.note || '', d.checked_at ? fmtDate(d.checked_at) : '']));
  const tiles = ['confirmed', 'fix', 'check', 'told', 'waiting', 'none'];
  return (
    <>
      <PageTools>
        <Button size="sm" icon={Download} onClick={exportCsv} disabled={!all.length} title="Download the listings shown below as a CSV file">Export</Button>
        <Button size="sm" variant="primary" icon={ShieldCheck} busy={busy === 'scan'} disabled={!links} onClick={scan} title={links ? 'Open every saved link and compare it with your business details' : 'Save the link of a listing first'}>Check my links</Button>
      </PageTools>
      <ErrorNote>{scanError}</ErrorNote>
      <section aria-label="Summary" className="grid grid-cols-2 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(id => {
          const n = count(id), on = active === id;
          return (
            <button key={id} type="button" disabled={!n} aria-pressed={on} onClick={() => setFilter(on ? null : id)} title={GROUP[id].hint}
              className={`border-b border-r border-slate-100 px-4 py-3 text-left ${n ? 'cursor-pointer hover:bg-slate-50' : ''} ${on ? 'bg-indigo-50 hover:bg-indigo-50' : ''}`}>
              <span className={`block text-22 font-bold leading-tight tabular-nums ${n ? GROUP[id].tone : 'text-slate-400'}`}>{n}{id === 'confirmed' && <span className="text-13 font-semibold text-slate-500"> of {all.length}</span>}</span>
              <span className="block text-12.5 font-medium text-slate-600">{GROUP[id].label}</span>
            </button>);
        })}
      </section>
      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {active && <button type="button" onClick={() => setFilter(null)} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">Show all {all.length} sites</button>}
          {shown.map(g => (
            <section key={g.id} aria-label={g.title} className="rounded-xl bg-white ring-1 ring-slate-200">
              <div className="border-b border-slate-100 px-4 py-2.5">
                <h2 className="flex items-center gap-2 text-14 font-bold text-slate-900"><span className={`w-2 h-2 rounded-full ${g.dot}`} />{g.title}<span className="text-12.5 font-semibold text-slate-500 tabular-nums">{count(g.id)}</span></h2>
                <p className="text-12.5 text-slate-500">{g.hint}</p>
              </div>
              <ul className="divide-y divide-slate-100">{all.filter(x => x.group === g.id).map(({ d, group }) => <Listing key={d.key} d={d} group={group} b={b} nap={nap} base={base} reload={reload} toast={toast} />)}</ul>
            </section>))}
        </div>
        <aside className="space-y-4 lg:sticky lg:top-4"><BusinessDetails nap={nap} /><HowItWorks /></aside>
      </div>
    </>
  );
}

function Citations({ b }) {
  const ov = useApi(`/businesses/${b.id}/citations/overview`);
  const [toast, toastNode] = useToast();
  if (!ov.data) return ov.error ? <ErrorNote>{ov.error}</ErrorNote> : <SkTable cols={['w-1/3', 'w-20', 'w-20', 'w-16']} rows={6} />;
  return <><Listings b={b} ov={ov.data} reload={() => ov.reload(true)} toast={toast} />{toastNode}</>;
}

function Outreach({ b }) {
  const tasks = useApi(`/tasks?status=&business_id=${b.id}`);
  return <OutreachHub b={b} tasks={tasks.data} />;
}

export default function BacklinksCitationsPage() {
  const [tab, setTab] = useUrlTab('citations', ['citations', 'backlinks', 'outreach']);
  useCrumb({ citations: 'Citations & NAP', outreach: 'Outreach' }[tab]);
  // Backlinks moved to Backlink Intelligence (our own discovery bot); old bookmarks and links keep working.
  if (tab === 'backlinks') return <Navigate to="/backlinks/links" replace />;
  return (
    <SeoShell title="Citations & outreach" subtitle="Your name, address and phone on other sites, and outreach for links worth earning, never bought">
      {(b) => (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'citations', label: 'Citations & NAP' }, { id: 'outreach', label: 'Outreach' }]} />
          {tab === 'outreach' ? <Outreach key={b.id} b={b} /> : <Citations key={b.id} b={b} />}
        </>
      )}
    </SeoShell>
  );
}
