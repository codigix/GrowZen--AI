import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, ExternalLink, Mail, MailCheck, Plus, Search, Undo2, X } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, SkList, useAction, useToast } from './SeoUi';
import { api, useApi } from './seoApi';
import { usePager, Pager, downloadCsv } from './DataTable';
import Tiles from './BacklinkTiles';
import FlowSteps from './FlowSteps';
import { AdviceModal } from './BacklinkHubPage';

const date = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const STAGES = {
  todo: ['To contact', 'bg-slate-100 text-slate-700', 'Added to the plan, no email sent yet'],
  waiting: ['Waiting for a reply', 'bg-sky-50 text-sky-700', 'Emailed, no answer yet'],
  follow: ['Follow up', 'bg-amber-50 text-amber-800', 'Emailed over a week ago, no answer: write a short follow-up'],
  replied: ['Replied', 'bg-indigo-50 text-indigo-700', 'They answered'],
  live: ['Got the link', 'bg-emerald-50 text-emerald-700', 'The link is live'],
  skipped: ['Skipped', 'bg-slate-50 text-slate-500', 'Set aside'],
};
const SOURCE = { competitor: 'Competitor gap', ai: 'AI suggestion', manual: 'Added by you' };
const stageOf = (x) => (x.status === 'skipped' ? 'skipped' : x.status === 'live' ? 'live' : x.replied_at ? 'replied' : x.follow_up_due ? 'follow' : x.emailed_at ? 'waiting' : 'todo');


/** The outreach pipeline: every place in the link plan, how far the email conversation has got, and the real send, reply and link-check tools. */
export default function OutreachHub({ b, tasks }) {
  const plan = useApi(`/businesses/${b.id}/backlink-hub/plan`);
  const plat = useApi(`/businesses/${b.id}/backlink-hub/publish-platforms`); // which platforms need a person to say yes (editors, directories) and which you publish on yourself
  const [stage, setStage] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [adding, setAdding] = useState(false);
  const [newSite, setNewSite] = useState('');
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const selfPublish = useMemo(() => new Set((plat.data?.items || []).filter(p => !p.outreach).map(p => p.domain)), [plat.data]);
  // a self-publish platform (Medium, WordPress...) has nobody to email, so it stays out of the pipeline unless an email was already sent
  const items = useMemo(() => plan.data?.items?.filter(x => !selfPublish.has(x.domain) || x.emailed_at), [plan.data, selfPublish]);
  const rows = useMemo(() => (items || []).map(x => ({ ...x, stage: stageOf(x) })), [items]);
  const shown = useMemo(() => rows.filter(x => (!stage || x.stage === stage) && (!q.trim() || `${x.domain} ${x.name || ''} ${x.contact_email || ''}`.toLowerCase().includes(q.trim().toLowerCase()))), [rows, stage, q]);
  const pg = usePager(shown, { size: 10, resetKey: `${stage}|${q}` });
  if (plan.error) return <Card><ErrorNote>{plan.error.message}</ErrorNote></Card>;
  if (!items) return <SkList rows={5} />;
  const n = (k) => rows.filter(x => x.stage === k).length;
  const emailed = rows.filter(x => x.emailed_at).length;
  const replied = rows.filter(x => x.replied_at).length;
  const live = rows.filter(x => x.status === 'live').length;
  const confirmed = rows.filter(x => x.confirmed).length;
  const pc = (v, of) => (of ? Math.round((100 * v) / of) : 0);
  const reload = () => plan.reload(true);
  const setReplied = (x, v) => run(`r${x.domain}`, async () => { await api(`/businesses/${b.id}/backlink-hub/outreach/replied`, { method: 'POST', body: { domain: x.domain, replied: v } }); toast(v ? 'Marked as replied.' : 'Marked as not replied.'); reload(); });
  const add = () => run('add', async () => {
    const domain = newSite.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
    if (domain.length < 4 || !domain.includes('.')) throw new Error('Type a website, for example example.com');
    await api(`/businesses/${b.id}/backlink-hub/plan`, { method: 'POST', body: { domain, status: 'planned', source: 'manual' } });
    setNewSite(''); setAdding(false); toast(`${domain} added to the plan.`); reload();
  });
  const csv = () => downloadCsv(`outreach-${b.name || 'site'}`.replace(/\s+/g, '-'), ['Site', 'Stage', 'Source', 'Contact email', 'Subject', 'Emailed on', 'Times emailed', 'Replied on', 'Page with your link', 'Link found', 'Note'],
    shown.map(x => [x.domain, STAGES[x.stage][0], SOURCE[x.source] || x.source, x.contact_email || '', x.email_subject || '', x.emailed_at || '', x.email_count || 0, x.replied_at || '', x.published_url || '', x.link_found == null ? '' : x.link_found ? 'yes' : 'no', x.note || '']));
  const todoTasks = (tasks || []).filter(t => t.kind === 'outreach_email');

  return (
    <div className="space-y-3">
      <p className="rounded-lg bg-slate-50 px-3 py-2 text-12.5 text-slate-600 ring-1 ring-inset ring-slate-200">Outreach is for <b>people you write to</b>: sites you chose to ask for a link, and editors or directories you pitch. Platforms where you post yourself (Medium, WordPress, DEV and so on) are not here: find them in <Link to="/backlinks/opportunities" className="font-semibold text-indigo-700 hover:underline">Link opportunities</Link>, under 2 · Publish on platforms.</p>
      <FlowSteps steps={[
        { title: 'Find sites', detail: rows.length ? `${rows.length} site${rows.length === 1 ? '' : 's'} in your plan.` : 'Find sites that link to competitors but not to you.', done: rows.length > 0 },
        { title: 'Email them', detail: emailed ? `${emailed} emailed, ${n('todo')} still to contact.` : 'Open a site, find its contact and send a short email.', done: emailed > 0 && n('todo') === 0 },
        { title: 'Follow up', detail: n('follow') ? `${n('follow')} did not reply for over a week.` : replied ? `${replied} replied.` : 'Replies and follow-ups are tracked here.', done: emailed > 0 && n('follow') === 0 && n('waiting') === 0 },
        { title: 'Get the link', detail: live ? `${live} link${live === 1 ? ' is' : 's are'} live${confirmed ? `, ${confirmed} confirmed by the crawler` : ''}.` : 'The checker confirms when your link is on their page.', done: live > 0 },
      ]} />
      <Tiles cols="lg:grid-cols-6" items={[
        { label: 'To contact', value: n('todo'), sub: 'In the plan, not emailed', onClick: () => setStage(stage === 'todo' ? '' : 'todo'), active: stage === 'todo' },
        { label: 'Waiting for a reply', value: n('waiting'), sub: 'Emailed, no answer yet', tone: 'text-sky-700', onClick: () => setStage(stage === 'waiting' ? '' : 'waiting'), active: stage === 'waiting' },
        { label: 'Follow up due', value: n('follow'), sub: n('follow') ? 'No reply for over a week' : 'Nobody is overdue', tone: 'text-amber-700', onClick: () => setStage(stage === 'follow' ? '' : 'follow'), active: stage === 'follow' },
        { label: 'Replied', value: n('replied'), sub: emailed ? `${pc(replied, emailed)}% of the emails` : 'No email sent yet', tone: 'text-indigo-700', bar: pc(replied, emailed), barColor: '#6366f1', onClick: () => setStage(stage === 'replied' ? '' : 'replied'), active: stage === 'replied' },
        { label: 'Got the link', value: live, sub: confirmed ? `${confirmed} confirmed by the crawler` : emailed ? `${pc(live, emailed)}% of the emails` : '', tone: 'text-emerald-600', bar: pc(live, emailed), barColor: '#10b981', onClick: () => setStage(stage === 'live' ? '' : 'live'), active: stage === 'live' },
        { label: 'Emails sent', value: rows.reduce((a, x) => a + (x.email_count || 0), 0), sub: `to ${emailed} site${emailed === 1 ? '' : 's'}` },
      ]} />

      <div className="flex items-start gap-2 rounded-lg bg-slate-50 px-4 py-2.5 text-13 text-slate-700 ring-1 ring-slate-200"><Mail size={15} className="mt-0.5 shrink-0 text-slate-500" /><span><b>Real outreach, never bought.</b> Open a site to find its public contact address, write the email (AI when set up) and send it from your platform mail account. Nothing goes out until you press Send, and a link is confirmed when the page really has it. No payments, no link swaps.</span></div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-2 border-b border-slate-100 px-5 py-3">
          <h3 className="mr-2 text-15 font-semibold text-slate-900">Outreach pipeline <span className="font-normal text-slate-500">({shown.length}{stage || q ? ` of ${rows.length}` : ''})</span></h3>
          {stage && <button type="button" onClick={() => setStage('')} className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200 cursor-pointer">{STAGES[stage][0]}<X size={12} /></button>}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <label className="relative"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search site or email" aria-label="Search the outreach list" className="h-8 w-52 rounded-lg pl-8 pr-3 text-13 ring-1 ring-inset ring-slate-300 outline-none focus:ring-2 focus:ring-indigo-500" /></label>
            <Button size="sm" icon={Plus} onClick={() => setAdding(v => !v)}>Add a site</Button>
            <Link to="/backlinks/opportunities"><Button size="sm" variant="primary">Find sites to contact</Button></Link>
            <button type="button" onClick={csv} disabled={!shown.length} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-12.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"><Download size={13} />Export CSV</button>
          </div>
        </div>
        {adding && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/60 px-5 py-3">
            <input value={newSite} onChange={e => setNewSite(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} placeholder="Website to contact, for example example.com" aria-label="Website to add" className="h-9 w-80 max-w-full rounded-lg bg-white px-3 text-13 ring-1 ring-inset ring-slate-300 outline-none focus:ring-2 focus:ring-indigo-500" autoFocus />
            <Button size="sm" variant="primary" busy={busy === 'add'} onClick={add} disabled={!newSite.trim()}>Add to the plan</Button><Button size="sm" onClick={() => { setAdding(false); setNewSite(''); }}>Cancel</Button>
          </div>)}
        <ErrorNote>{error}</ErrorNote>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-13">
            <thead className="bg-slate-50 text-12 text-slate-600"><tr>{['Site', 'Stage', 'Contact', 'Emailed', 'Reply', 'Link', 'Note'].map(h => <th key={h} className="p-2.5 first:pl-5 text-left font-semibold whitespace-nowrap">{h}</th>)}<th className="p-2.5 pr-5 text-right font-semibold">Actions</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {!pg.rows.length && <tr><td colSpan={8} className="px-5 py-12 text-center">{rows.length ? <span className="text-slate-500">Nothing matches. <button type="button" onClick={() => { setStage(''); setQ(''); }} className="font-semibold text-indigo-600 hover:underline cursor-pointer">Clear filters</button></span> : (
                <div className="mx-auto max-w-lg"><div className="text-14 font-semibold text-slate-900">No site is in your outreach plan yet</div>
                  <ol className="mx-auto mt-2 inline-block space-y-1 text-left text-13 text-slate-600"><li><b>1.</b> Find sites that link to your competitors but not to you.</li><li><b>2.</b> Open one, find its contact address and send a personal email.</li><li><b>3.</b> Follow the replies here until the link is live.</li></ol>
                  <div className="mt-3 flex justify-center gap-2"><Link to="/backlinks/opportunities"><Button size="sm" variant="primary">Find sites to contact</Button></Link><Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add a site yourself</Button></div></div>)}</td></tr>}
              {pg.rows.map(x => {
                const [label, tone, hint] = STAGES[x.stage];
                return (
                  <tr key={x.domain} className="align-middle hover:bg-slate-50">
                    <td className="max-w-[240px] p-2.5 pl-5"><a href={`https://${x.domain}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline">{x.name || x.domain}<ExternalLink size={11} className="text-slate-400" /></a>
                      <div className="truncate text-11.5 text-slate-500">{x.name ? `${x.domain} · ` : ''}{SOURCE[x.source] || x.source}</div></td>
                    <td className="p-2.5"><span title={hint} className={`whitespace-nowrap rounded-full px-2.5 py-1 text-12 font-semibold ${tone}`}>{label}</span></td>
                    <td className="max-w-[200px] p-2.5">{x.contact_email ? <span className="block truncate text-slate-700" title={x.contact_email}>{x.contact_email}</span> : <span className="text-slate-300">No address yet</span>}</td>
                    <td className="p-2.5 whitespace-nowrap">{x.emailed_at ? <><span className="text-slate-800">{date(x.emailed_at)}</span><div className="text-11.5 text-slate-500">{x.email_count > 1 ? `${x.email_count} emails` : '1 email'}</div></> : <span className="text-slate-300">Not emailed</span>}</td>
                    <td className="p-2.5 whitespace-nowrap">{x.replied_at ? <span className="inline-flex items-center gap-1 font-semibold text-indigo-700"><MailCheck size={13} />{date(x.replied_at)}</span> : x.emailed_at ? <span className={x.follow_up_due ? 'font-semibold text-amber-700' : 'text-slate-500'}>{x.follow_up_due ? 'Follow up now' : 'No reply yet'}</span> : <span className="text-slate-300">—</span>}</td>
                    <td className="max-w-[200px] p-2.5">{x.link_found === true ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={13} />{x.link_rel && x.link_rel !== 'dofollow' ? `Found (${x.link_rel})` : 'Found, followed'}</span> : x.link_found === false ? <span className="text-amber-700" title={x.published_url || ''}>Not on the page yet</span> : x.confirmed ? <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 size={13} />Seen by the crawler</span> : <span className="text-slate-300">—</span>}</td>
                    <td className="max-w-[180px] p-2.5"><span className="block truncate text-12 text-slate-500" title={x.note || ''}>{x.note || '—'}</span></td>
                    <td className="p-2.5 pr-5 text-right whitespace-nowrap"><span className="inline-flex items-center gap-1.5">
                      {x.emailed_at && <button type="button" disabled={busy === `r${x.domain}`} onClick={() => setReplied(x, !x.replied_at)} title={x.replied_at ? 'Mark as not replied' : 'They replied: mark it'} className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md px-2 text-12.5 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">{x.replied_at ? <Undo2 size={13} /> : <MailCheck size={13} />}{x.replied_at ? 'Undo' : 'Replied'}</button>}
                      <button type="button" onClick={() => setOpen({ domain: x.domain, name: x.name, source: x.source, note: x.note, email: x.contact_email })} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md bg-violet-600 px-2.5 text-12.5 font-semibold text-white hover:bg-violet-700"><Mail size={13} />{x.emailed_at ? (x.follow_up_due ? 'Follow up' : 'Open') : 'Write & send'}</button></span></td>
                  </tr>);
              })}
            </tbody>
          </table>
        </div>
        <Pager p={pg} label="sites" sizes={[10, 25, 50]} />
      </Card>

      {todoTasks.length > 0 && (
        <Card title="Suggested outreach from your audits" subtitle="Tasks created from backlink and citation issues. Open the site above to act on them.">
          <div className="divide-y divide-slate-100">{todoTasks.map(t => (
            <div key={t.id} className="flex flex-wrap items-center gap-3 py-2.5"><div className="min-w-[240px] flex-1"><div className="text-13 text-slate-900">{t.title}</div><div className="text-12 text-slate-500">{t.detail?.fix}</div></div><Badge tone={t.status === 'pending' ? 'amber' : t.status === 'applied' ? 'green' : 'gray'}>{t.status}</Badge></div>))}</div>
        </Card>)}
      {open && <AdviceModal b={b} item={open} onClose={() => setOpen(null)} onChanged={reload} />}
      {toastNode}
    </div>
  );
}
