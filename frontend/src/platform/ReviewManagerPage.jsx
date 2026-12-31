import SyncNote from './SyncNote';
import { useCrumb } from './crumbs';
import AccessGate from './AccessGate';
import React, { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ReviewLinkCard } from './ReviewLink';
import ReviewRequestsCard from './ReviewRequests';
import { AutopilotPanel } from './AutopilotPanels';
import { Star, Sparkles, Send, MessageCircle, Mail, Smartphone, Copy, ShieldCheck, Check, Pencil, RefreshCw, ExternalLink } from 'lucide-react';
import { SeoShell, Card, Tabs, Badge, StatusPill, Button, Field, inputCls, areaCls, ErrorNote, useToast, useAction, useDoubleConfirm, SkStats, SkList, SkCard, refreshBusinesses, PageTools } from './SeoUi';
import { api, useApi, fmtDate, fmtDateTime } from './seoApi';
import Select from '../components/Select';

const Stars = ({ n, size = 13 }) => (
  <span className="inline-flex" aria-label={`${n} stars`}>{[1, 2, 3, 4, 5].map(i => <Star key={i} size={size} className={i <= n ? 'text-amber-500 fill-amber-500' : 'text-slate-300'} />)}</span>
);

const replySaid = (res) => (!res?.posted ? null : res.confirmed === true ? 'Reply posted: Google has it on your Business Profile. Google Maps and Search can take from a few minutes to a few hours to show it.' : res.confirmed === false ? 'Reply sent to Google, but the review does not show it yet. Press Sync now in a minute to check.' : 'Reply sent to Google. Maps and Search can take a while to show it.');
const waiting = (r) => !r.gone_at && r.reply_status !== 'posted';

/** One review: what was said, then its reply: draft, write, post, and later edit or delete it. */
function ReviewCard({ r, b, onSaved, onReload, toast }) {
  const [language, setLanguage] = useState(r.reply_language || 'English');
  const [text, setText] = useState(r.reply_text || '');
  const [editing, setEditing] = useState(false);
  const [busy, error, run] = useAction();
  const [ask, confirmNode] = useDoubleConfirm();
  const posted = r.reply_status === 'posted';
  const draft = () => run('draft', async () => { const out = await api(`/businesses/${b.id}/reviews/${r.id}/draft`, { method: 'POST', body: { language } }); setText(out.reply_text); onSaved(out); });
  const approve = () => run('approve', async () => {
    const out = await api(`/businesses/${b.id}/reviews/${r.id}/approve`, { method: 'POST', body: { text, language } });
    onSaved(out);
    setEditing(false);
    toast(replySaid(out.task?.result) || 'Reply approved and saved (not linked to Google: post it from the Google app)');
  });
  const remove = () => ask({ what: `your reply to ${r.author || 'this reviewer'}`, effect: 'The reply is removed from your Google Business Profile. The review itself stays.', onConfirm: () => run('delete', async () => {
    await api(`/businesses/${b.id}/gbp/reviews/${r.id}/reply`, { method: 'DELETE' });
    setText(''); setEditing(false); toast('Reply deleted from Google'); onReload();
  }) });
  const low = !posted && r.rating <= 2;
  return (
    <article className={`rounded-xl bg-white p-4 sm:p-5 ring-1 ${low ? 'ring-rose-300' : 'ring-slate-200'}`}>
      {confirmNode}
      <div className="flex items-center gap-3">
        <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full text-14 font-bold ${low ? 'bg-rose-100 text-rose-700' : 'bg-indigo-50 text-indigo-700'}`}>{(r.author || 'C').trim().charAt(0).toUpperCase()}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-14 font-bold text-slate-900">{r.author || 'Customer'}</div>
          <div className="flex flex-wrap items-center gap-2"><Stars n={r.rating} /><span className="text-12 text-slate-500">{fmtDate(r.review_date)}</span></div>
        </div>
        <span className="shrink-0">{posted ? <StatusPill level="good">Replied</StatusPill> : low ? <StatusPill level="critical">Reply first</StatusPill> : text ? <StatusPill level="info">Draft ready</StatusPill> : <StatusPill level="warning">Needs a reply</StatusPill>}</span>
      </div>
      <p className={`mt-3 whitespace-pre-line text-14 leading-relaxed ${r.body ? 'text-slate-800' : 'italic text-slate-400'}`}>{r.body || 'A rating with no written comment.'}</p>
      {(r.topics || []).length > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{r.topics.map(t => <Badge key={t} tone="gray">{t}</Badge>)}</div>}

      <div className={`mt-4 rounded-lg border-l-4 px-4 py-3 ${posted && !editing ? 'border-emerald-400 bg-emerald-50/40' : text ? 'border-violet-400 bg-violet-50/40' : 'border-slate-200 bg-slate-50'}`}>
              {editing ? <textarea rows={3} autoFocus className={areaCls} value={text} onChange={e => setText(e.target.value)} placeholder="Write your reply" aria-label="Your reply" />
                : text || posted ? (
                  <>
                    <div className="mb-1 flex items-center gap-1 text-11 font-semibold text-slate-500">{posted ? <>Reply from {b.name}{r.replied_at ? <span className="font-normal"> · {fmtDate(r.replied_at)}</span> : null}</> : <><Sparkles size={11} className="text-violet-600" /> Draft ({r.reply_language || language}) · waiting for your approval</>}</div>
                    <p className="whitespace-pre-line text-13 leading-relaxed text-slate-700">{posted ? r.reply_text : text}</p>
                  </>
                ) : <p className="text-12 text-slate-500">No reply written yet.</p>}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {posted && !editing ? (
                  <>
                    <Button size="sm" icon={Pencil} onClick={() => { setText(r.reply_text || ''); setEditing(true); }}>Edit reply</Button>
                    <button type="button" onClick={remove} disabled={busy === 'delete'} className="cursor-pointer text-12 font-semibold text-slate-400 hover:text-rose-600">Delete reply</button>
                  </>
                ) : (
                  <>
                    {!posted && <Select className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-12" value={language} onChange={e => setLanguage(e.target.value)} aria-label="Reply language">{['English', 'Hindi', 'Marathi'].map(l => <option key={l}>{l}</option>)}</Select>}
                    {!posted && <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'draft'} onClick={draft}>{text ? 'Redraft' : 'Draft with AI'}</Button>}
                    <Button size="sm" icon={editing ? Check : Pencil} onClick={() => setEditing(e => !e)}>{editing ? (posted ? 'Cancel' : 'Done') : text ? 'Edit' : 'Write'}</Button>
                    {text.trim() && <Button size="sm" variant="primary" icon={Send} busy={busy === 'approve'} onClick={approve}>{posted ? 'Update reply on Google' : 'Approve & post'}</Button>}
                  </>
                )}
              </div>
              <ErrorNote>{error}</ErrorNote>
              {String(error || '').startsWith('This review') && <Button size="sm" icon={Copy} onClick={() => { try { navigator.clipboard.writeText(text); toast('Reply copied: paste it under the review on Google Maps'); } catch { toast('Select the reply text and copy it'); } }}>Copy the reply</Button>}
      </div>
    </article>
  );
}

const Metric = ({ label, value, hint, tone = 'text-slate-900' }) => (
  <div className="min-w-0 px-5 py-4">
    <div className="text-12 font-semibold text-slate-500">{label}</div>
    <div className={`text-22 font-bold leading-tight tabular-nums ${tone}`}>{value}</div>
    <div className="text-11.5 text-slate-500">{hint}</div>
  </div>);

const GOOGLE_HELP = 'https://support.google.com/business/gethelp?symptom=review_missing';
/** What Google support needs to find the reviews. It states only what was recorded, and asks for a check. */
const caseText = (b, gone) => [
  `Business: ${b.name}`, b.place_id && `Place ID: ${b.place_id}`, b.gbp_location && `Profile: ${b.gbp_location}`, '',
  `${gone.length} review${gone.length === 1 ? ' was' : 's were'} on this Business Profile and ${gone.length === 1 ? 'is' : 'are'} no longer shown. Please check whether ${gone.length === 1 ? 'it was' : 'they were'} removed by mistake.`, '',
  ...gone.map((r, i) => `${i + 1}. ${r.author || 'Customer'}, ${r.rating} stars, posted ${fmtDate(r.review_date)}, found missing ${fmtDate(r.gone_at)}\n"${r.body || 'No written comment'}"`)
].filter(x => typeof x === 'string').join('\n');

/** Reviews Google took off the profile. Nothing here can put one back: only Google can, so this explains why and prepares the request. */
function MissingReviews({ b, gone, toast }) {
  const text = caseText(b, gone);
  const [seen, setSeen] = useState(false);
  const [help, setHelp] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); toast('Details copied: paste them into the Google support form'); } catch { setSeen(true); toast('Copying is blocked by the browser: select the text and copy it'); } };
  return (
    <section aria-label="Reviews not on Google now" className="rounded-xl bg-white ring-1 ring-slate-200 overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-amber-50/60 px-4 sm:px-5 py-3">
        <div className="min-w-[220px] flex-1">
        <h2 className="text-14 font-bold text-slate-900">Not on Google now ({gone.length})</h2>
        <p className="mt-0.5 text-12.5 text-slate-600">Google stopped listing {gone.length === 1 ? 'this review' : 'these reviews'}. Only Google can bring one back; a copy is kept here and does not count in your rating.</p>
        </div>
        <Button size="sm" aria-expanded={help} onClick={() => setHelp(v => !v)}>{help ? 'Hide steps' : 'What can I do?'}</Button>
      </div>
      <ul className="divide-y divide-slate-100">
        {gone.map(r => (
          <li key={r.id} className="px-4 sm:px-5 py-3">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-13 font-semibold text-slate-900">{r.author || 'Customer'}</span><Stars n={r.rating} /><span className="text-12 text-slate-500">posted {fmtDate(r.review_date)} · missing since {fmtDate(r.gone_at)}</span></div>
            <p className={`mt-1 text-12.5 ${r.body ? 'text-slate-600' : 'italic text-slate-400'}`}>{r.body || 'A rating with no written comment.'}</p>
            {r.reply_text && <details className="mt-1 text-12 text-slate-500"><summary className="cursor-pointer font-semibold">Your reply</summary><p className="mt-1 whitespace-pre-line">{r.reply_text}</p></details>}
          </li>))}
      </ul>
      {help && <div className="border-t border-slate-100 bg-slate-50/60 px-4 sm:px-5 py-4 space-y-2">
        <div className="text-12.5 font-semibold text-slate-800">If a real customer wrote it, ask Google to check</div>
        <ol className="list-decimal pl-5 space-y-1 text-12.5 text-slate-600">
          <li>Ask the customer if they still see the review in their own Google Maps account. They may have deleted it.</li>
          <li>Copy the details, open Google support with the account that owns the profile, and paste them.</li>
          <li>Send one request and wait. After Google restores a review, press Sync now and it moves back to your list.</li>
        </ol>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button size="sm" variant="primary" icon={Copy} onClick={copy}>Copy details</Button>
          <a href={GOOGLE_HELP} target="_blank" rel="noreferrer noopener" className="inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-12.5 font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50"><ExternalLink size={13} />Open Google support</a>
          <button type="button" aria-expanded={seen} onClick={() => setSeen(v => !v)} className="cursor-pointer px-1 text-12.5 font-semibold text-indigo-600 hover:underline">{seen ? 'Hide details' : 'See details'}</button>
        </div>
        {seen && <textarea readOnly rows={8} className={areaCls} value={text} aria-label="Details for Google support" onFocus={e => e.target.select()} />}
        <p className="text-11.5 text-slate-500">Google does not restore reviews it removed for breaking its rules, such as reviews from staff, friends or people who were paid or offered something.</p>
      </div>}
    </section>
  );
}

function Reviews({ b, tab, onAsk }) {
  const rv = useApi(`/businesses/${b.id}/reviews`);
  const [toast, toastNode] = useToast();
  const [busy, error, run] = useAction();
  const [form, setForm] = useState({ name: '', contact: '', channel: 'WhatsApp' });
  if (!rv.data) return rv.error ? <ErrorNote>{rv.error.message}</ErrorNote> : <div className="space-y-4"><SkStats labels={["Average rating", "Waiting for a reply", "Reply rate", "Low ratings unanswered"]} /><SkCard title="Reviews"><SkList rows={5} /></SkCard></div>;
  const { reviews, summary } = rv.data;
  const n = summary.count;
  const onGoogle = reviews.filter(r => !r.gone_at), gone = reviews.filter(r => r.gone_at);
  const shown = [...onGoogle.filter(waiting), ...onGoogle.filter(r => !waiting(r))]; // what needs an answer comes first
  const low = reviews.filter(r => waiting(r) && r.rating <= 2).length;
  const saved = (next) => rv.setData(d => ({ ...d, reviews: d.reviews.map(x => x.id === next.id ? { ...x, ...next } : x) }));
  const reload = () => rv.reload(true);
  const undrafted = reviews.filter(r => !r.gone_at && r.reply_status === 'none');
  const draftAll = () => run('all', async () => {
    for (const r of undrafted) await api(`/businesses/${b.id}/reviews/${r.id}/draft`, { method: 'POST', body: { language: 'English' } });
    reload();
    toast(`Drafted ${undrafted.length} replies. Read each one, then post it.`);
  });
  const sync = () => run('sync', async () => { const r = await api(`/businesses/${b.id}/sync`, { method: 'POST' }); reload(); refreshBusinesses(); toast(`Synced: ${r.new_reviews} new review${r.new_reviews === 1 ? '' : 's'}`); });
  const link = b.gbp_status?.review_url || (b.place_id ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(b.place_id)}` : '');
  const message = `Hi ${form.name || ''}, thank you for visiting ${b.name}! Could you share your experience on Google? It takes 30 seconds: ${link || '[review link]'}`;
  const phone = form.contact.replace(/\D/g, '');
  const sendHref = form.channel === 'WhatsApp' ? `https://wa.me/${phone.length === 10 ? `91${phone}` : phone}?text=${encodeURIComponent(message)}` : form.channel === 'SMS' ? `sms:${form.contact}?body=${encodeURIComponent(message)}` : `mailto:${form.contact}?subject=${encodeURIComponent(`How was your visit to ${b.name}?`)}&body=${encodeURIComponent(message)}`;

  return (
    <>
      {tab === 'inbox' && (
        <div className="mt-3 space-y-4">
          <PageTools>
            {undrafted.length > 0 && <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'all'} onClick={draftAll}>Draft all ({undrafted.length})</Button>}
            {b.gbp_location && <Button size="sm" icon={RefreshCw} busy={busy === 'sync'} onClick={sync} title={b.gbp_status?.synced_at ? `Last synced from Google ${fmtDateTime(b.gbp_status.synced_at)}` : 'Not synced from Google yet'}>Sync now</Button>}
          </PageTools>
          <SyncNote business={b} problems />
          <section aria-label="Summary" className="grid rounded-xl bg-white ring-1 ring-slate-200 divide-y divide-slate-100 lg:grid-cols-[minmax(0,1.5fr)_repeat(3,minmax(0,1fr))] lg:divide-x lg:divide-y-0">
            <div className="flex items-center gap-5 px-5 py-4">
              <div className="shrink-0 text-center">
                <div className="text-4xl font-extrabold leading-none tabular-nums text-slate-900">{summary.avg_rating ? summary.avg_rating.toFixed(1) : '—'}</div>
                <div className="mt-1.5"><Stars n={Math.round(summary.avg_rating || 0)} size={14} /></div>
                <div className="mt-1 text-11.5 text-slate-500">{n} review{n === 1 ? '' : 's'}</div>
              </div>
              <div className="min-w-0 flex-1">
                {[5, 4, 3, 2, 1].map(star => { const c = summary.distribution[star] || 0; return <div key={star} className="flex items-center gap-2 text-11 leading-4"><span className="w-5 text-slate-500">{star}★</span><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-amber-400" style={{ width: `${n ? (c / n) * 100 : 0}%` }} /></span><span className="w-5 text-right tabular-nums text-slate-500">{c}</span></div>; })}
              </div>
            </div>
            <Metric label="Waiting for a reply" value={summary.awaiting_reply} tone={summary.awaiting_reply ? 'text-amber-600' : 'text-emerald-600'} hint={summary.awaiting_reply ? 'Reply within 24 hours' : 'All answered'} />
            <Metric label="Low ratings unanswered" value={low} tone={low ? 'text-rose-600' : 'text-emerald-600'} hint="1 and 2 stars" />
            <Metric label="Reply rate" value={n ? `${summary.reply_rate}%` : '—'} tone={summary.reply_rate >= 90 ? 'text-emerald-600' : 'text-slate-900'} hint="Target 90% or more" />
          </section>

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-4">
              <ErrorNote>{error}</ErrorNote>
              {shown.length ? shown.map(r => <ReviewCard key={r.id} r={r} b={b} onSaved={saved} onReload={reload} toast={toast} />) : (
                <div className="rounded-xl bg-white px-6 py-10 text-center ring-1 ring-slate-200">
                  <MessageCircle size={28} className="mx-auto text-slate-300" />
                  <p className="mt-2 text-14 font-bold text-slate-900">No reviews on Google yet</p>
                  <p className="text-12.5 text-slate-500">{b.gbp_location ? 'Press Sync now, or ask customers for a review.' : 'Connect the Google profile to bring in reviews.'}</p>
                </div>
              )}
              {gone.length > 0 && <MissingReviews b={b} gone={gone} toast={toast} />}
            </div>
            <aside className="space-y-4">
              <section className="rounded-xl bg-indigo-50/70 p-4 ring-1 ring-indigo-100">
                <h2 className="text-14 font-bold text-slate-900">Get more reviews</h2>
                <p className="mt-1 text-12.5 text-slate-600">Share your link or QR code with every customer after their visit, in their own words and with no reward.</p>
                <Button className="mt-3" size="sm" variant="primary" icon={Send} onClick={onAsk}>Ask for a review</Button>
              </section>
              {summary.topics.length > 0 && (
                <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
                  <h2 className="text-14 font-bold text-slate-900">What customers talk about</h2>
                  <div className="mt-2 flex flex-wrap gap-1.5">{summary.topics.map(t => <Badge key={t.name} tone="gray">{t.name} · {t.count}</Badge>)}</div>
                </section>)}
              <section className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
                <h2 className="text-14 font-bold text-slate-900">Replying well</h2>
                <ul className="mt-2 space-y-1.5 text-12.5 text-slate-600">
                  {['Thank them by name and mention what they said.', 'For a complaint, apologise and offer to talk by phone.', 'Never share private details in a reply.'].map(t => <li key={t} className="flex gap-2"><Check size={13} className="mt-0.5 shrink-0 text-emerald-600" />{t}</li>)}
                </ul>
                <p className="mt-2 text-11.5 text-slate-500">AI only drafts. Nothing is posted until you press post, unless Auto replies is on.</p>
              </section>
            </aside>
          </div>
        </div>
      )}

      {tab === 'requests' && (
        <ReviewLinkCard b={b}>
          <ReviewRequestsCard b={b} />
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
          <Card title="Ask for a review" subtitle="Opens WhatsApp, SMS or email with the message ready to send">
            <div className="space-y-3">
              <Field label="Customer name"><input className={inputCls} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></Field>
              <Field label="Phone or email"><input className={inputCls} value={form.contact} onChange={e => setForm({ ...form, contact: e.target.value })} /></Field>
              <div className="grid grid-cols-3 gap-1">{[['WhatsApp', MessageCircle], ['SMS', Smartphone], ['Email', Mail]].map(([c, I]) => <button key={c} onClick={() => setForm({ ...form, channel: c })} className={`h-9 flex items-center justify-center gap-1.5 text-12 rounded border cursor-pointer ${form.channel === c ? 'bg-gray-900 text-white border-gray-900' : 'bg-white border-gray-300 text-gray-700'}`}><I size={13} /> {c}</button>)}</div>
              <div className="bg-success-soft rounded p-3 text-12 text-gray-800">{message}</div>
              <a href={form.contact && link ? sendHref : undefined} target="_blank" rel="noreferrer" className={`h-8 w-full inline-flex items-center justify-center gap-1.5 rounded text-13 font-medium ${form.contact && link ? 'bg-blue-600 text-white hover:bg-blue-700' : 'bg-gray-100 text-gray-400 pointer-events-none'}`}><Send size={13} /> Open {form.channel}</a>
              {!link && <p className="text-12 text-amber-800">The review link needs the profile's Place ID: connect the Google profile first.</p>}
            </div>
          </Card>
          <Card title="Review rules we enforce">
            <ul className="text-12 text-gray-700 space-y-1.5">
              {['Ask every customer, never only happy ones (no “review gating”)', 'No discounts or gifts for reviews', 'No AI-written reviews; AI only drafts your replies', 'Message customers only with consent (DPDP Act)'].map(t => <li key={t} className="flex gap-2"><ShieldCheck size={14} className="text-emerald-600 shrink-0 mt-px" />{t}</li>)}
            </ul>
          </Card>
          </div>
        </ReviewLinkCard>
      )}
      {toastNode}
    </>
  );
}

export default function ReviewManagerPage() {
  const [params] = useSearchParams();
  const [tab, setTab] = useState(() => (['inbox', 'requests', 'automation'].includes(params.get('tab')) ? params.get('tab') : 'inbox'));
  useCrumb({ inbox: 'Review inbox', requests: 'Review requests', automation: 'Auto replies' }[tab]);
  return (
    <SeoShell step="reviews" title="Reviews" subtitle="Reply to every review within 24 hours, ask every customer for one, and see what people talk about">
      {(b) => (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[{ id: 'inbox', label: 'Review inbox' }, { id: 'requests', label: 'Review requests' }, { id: 'automation', label: 'Auto replies' }]} />
          {tab !== 'inbox' && <SyncNote business={b} problems />}
          <AccessGate b={b} kind="gmb">{tab === 'automation' ? <AutopilotPanel bid={b.id} feature="replies" hideItems /> : <Reviews key={b.id} b={b} tab={tab} onAsk={() => { setTab('requests'); window.scrollTo({ top: 0 }); }} />}</AccessGate>
        </>
      )}
    </SeoShell>
  );
}
