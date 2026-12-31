import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, CheckCircle2, ChevronDown, Image as ImageIcon, MessageSquare, Newspaper, Plus, Search, Store } from 'lucide-react';
import { Button, ErrorNote, Modal, PageTools, SkPage, areaCls, inputCls, useAction, useToast } from './SeoUi';
import { api, useApi, fmt, fmtDate, fmtDateTime } from './seoApi';
import { ItemCard } from './AutopilotPanels';
import { RiskBadge, StatusBadge, failureNote } from './GmbBadges';

/**
 * Tasks for the Google profile. Three kinds, each finished in its own way: a prepared change is approved here; a profile or keyword task closes by itself once the work is on the profile;
 * a task written down by a person, or one that cannot be measured, is ticked off by hand.
 */

const KIND = { gbp_post: ['Google post', Newspaper], review_reply: ['Review reply', MessageSquare], profile_edit: ['Profile change', Store], gbp_photo: ['Photo', ImageIcon], keyword_add: ['Keyword to track', Search] };
const GROUP = { tracked: 'You track it', looked_up: 'Looked up on Google Maps' };
const FIRST = 5;
const card = 'overflow-hidden rounded-xl bg-white ring-1 ring-slate-200';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const quote = (xs) => xs.map(x => `“${x}”`).join(', ');

function Head({ id, title, n, note, children }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3"><div className="min-w-0 flex-1 basis-56"><h2 id={id} className="scroll-mt-24 text-16 font-bold text-slate-900">{title}{n != null && <span className="ml-1.5 text-13 font-medium tabular-nums text-slate-500">{n}</span>}</h2>{note && <p className="text-12.5 text-slate-600">{note}</p>}</div>{children}</div>;
}

const Go = ({ to, children, what }) => <Link to={to} className="inline-flex shrink-0 items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">{children}<span className="sr-only">: {what}</span><ArrowRight size={13} /></Link>;

const More = ({ n, open, onClick }) => <button type="button" onClick={onClick} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{open ? 'Show fewer' : `Show all ${n}`}</button>;

/** One prepared item as a single line; opened, it can be read, edited and decided. */
function Decision({ it, bid, onChanged }) {
  const [open, setOpen] = useState(false);
  const [label, Icon] = KIND[it.kind] || ['Change', Store];
  const text = it.kind === 'review_reply' ? `Reply to ${it.review?.author || 'a customer'}` : it.kind === 'keyword_add' ? it.keyword : it.headline || it.title;
  const sub = [it.status === 'failed' ? [it.result?.error || 'It could not be sent', failureNote(it.result, fmtDateTime)].filter(Boolean).join(' · ') : it.status === 'unknown' ? 'Google did not answer. It is not sent again until this is checked' : it.publish_at ? `${it.status === 'scheduled' ? 'Goes out' : 'Planned for'} ${fmtDateTime(it.publish_at)}` : `Prepared ${fmtDate(it.created_at)}`, it.uses?.length ? `Uses ${quote(it.uses)}` : null].filter(Boolean);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="group flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-slate-50 cursor-pointer">
        <Icon size={17} className="mt-0.5 shrink-0 text-slate-500" aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="block break-words text-13.5 font-semibold text-slate-900 group-hover:text-indigo-700">{text}</span>
          <span className={`block break-words text-12.5 ${it.status === 'failed' ? 'text-rose-700' : 'text-slate-600'}`}>{label} · {sub.join(' · ')}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5"><StatusBadge status={it.status} />{['pending', 'scheduled'].includes(it.status) && <RiskBadge risk={it.risk} />}{it.risk === 'high' && it.status === 'pending' && <span className="text-12 text-slate-600">{it.risk_why}</span>}</span></span>
        <span className="flex shrink-0 items-center gap-1 text-12.5 font-semibold text-indigo-600">{open ? 'Close' : it.status === 'pending' ? 'Review' : 'Open'}<ChevronDown size={15} className={`transition-transform ${open ? 'rotate-180' : ''}`} /></span>
      </button>
      {open && <div className="bg-slate-50 px-3 pb-3 pt-1 sm:px-4"><ItemCard it={it} bid={bid} onChanged={onChanged} /></div>}
    </li>);
}

const mapsText = (m) => (!m ? 'Position not checked' : m.position ? `Number ${m.position} on Google Maps` : 'Not in the first 20 on Google Maps');
const seen = (k) => (k.impressions != null ? `Shown ${fmt(k.impressions)} times` : k.below ? `Shown fewer than ${k.below} times` : GROUP[k.group]);

export default function GbpTasks({ b }) {
  const base = `/businesses/${b.id}`;
  const data = useApi(`${base}/gbp/tasks`);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [all, setAll] = useState({});
  const [form, setForm] = useState(null);
  const d = data.data;
  if (!d) return data.error ? <ErrorNote>{data.error.message || String(data.error)}</ErrorNote> : <SkPage header={false} />;

  const { counts } = d;
  const reload = () => data.reload(true);
  const mark = (id, status, said) => run(`w${id}`, async () => { await api(`${base}/workplan/items/${id}`, { method: 'PATCH', body: { status }, repeat: true }); await reload(); toast(said); });
  const add = (e) => { e.preventDefault(); return run('add', async () => {
    await api(`${base}/workplan/items`, { method: 'POST', body: { title: form.title.trim(), area: 'gmb', how: form.how.trim(), ...(form.due ? { due_date: form.due } : {}) } });
    setForm(null); await reload(); toast('Task added'); }); };
  const cut = (k, xs) => (all[k] ? xs : xs.slice(0, FIRST));
  const more = (k, xs) => xs.length > FIRST && <More n={xs.length} open={all[k]} onClick={() => setAll(a => ({ ...a, [k]: !a[k] }))} />;
  const jump = (id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const waiting = [...d.failed, ...d.checking, ...d.approve];
  const strip = [['Waiting for approval', counts.approve, counts.failed ? `${plural(counts.failed, 'more item')} could not be sent` : counts.approve ? `${counts.low} low risk, ${counts.high} high risk` : 'Nothing is waiting', 't-approve'],
    ['To do', counts.todo, d.points ? `Up to ${plural(d.points, 'point')} on your profile score` : 'Your profile checklist is complete', d.profile.length ? 't-profile' : d.keywords.length ? 't-keywords' : 't-work'],
    ['Scheduled', counts.scheduled, d.scheduled[0] ? `Next ${fmtDateTime(d.scheduled[0].publish_at)}` : 'Nothing is planned to go out', 't-scheduled'],
    ['Done', counts.done, `In the last ${d.days} days`, 't-done']];

  return (
    <div className="min-w-0 space-y-4">
      <PageTools><Button size="sm" icon={Plus} onClick={() => setForm({ title: '', how: '', due: '' })}>Add task</Button></PageTools>
      {!form && <ErrorNote>{error}</ErrorNote>}

      <section aria-label="Summary" className={card}>
        <div className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4">
          {strip.map(([label, n, note, to]) => (
            <button key={label} type="button" onClick={() => jump(to)} className="group flex flex-col items-start justify-start bg-white px-4 py-3 text-left hover:bg-slate-50 cursor-pointer">
              <span className="text-12 font-medium text-slate-500">{label}</span><span className="text-26 font-bold leading-tight tabular-nums text-slate-900 group-hover:text-indigo-700">{n}</span><span className={`text-11.5 ${label.startsWith('Waiting') && counts.failed ? 'text-rose-700' : 'text-slate-600'}`}>{note}</span>
            </button>))}
        </div>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {waiting.length > 0 && <section aria-labelledby="t-approve" className={card}>
            <Head id="t-approve" title="Waiting for your approval" n={counts.approve} note={[counts.failed && `${plural(counts.failed, 'item')} could not be sent`, counts.checking && `${plural(counts.checking, 'item')} being checked with Google`, 'Open one to read it, change it, and approve or reject it'].filter(Boolean).join('. ') + '.'}><Link to="/gmb-automation" className="text-12.5 font-semibold text-indigo-600 hover:underline">Automation settings</Link></Head>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">{cut('approve', waiting).map(it => <Decision key={`${it.id}-${it.status}`} it={it} bid={b.id} onChanged={reload} />)}</ul>{more('approve', waiting)}
          </section>}

          {d.keywords.length > 0 && <section aria-labelledby="t-keywords" className={card}>
            <Head id="t-keywords" title="For the searches you want to be found for" n={d.keywords.length} note="The next step for each real search. It moves on by itself when your profile has it."><Link to="/gmb-profile/local-seo" className="text-12.5 font-semibold text-indigo-600 hover:underline">All keywords</Link></Head>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">{cut('keywords', d.keywords).map(k => (
              <li key={k.keyword} className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-4 py-3">
                <div className="min-w-0 flex-1 basis-64"><p className="break-words text-13.5 font-semibold text-slate-900">{k.keyword}</p><p className="text-12.5 text-slate-600">{seen(k)} · {mapsText(k.maps)}</p><p className="mt-0.5 text-13 text-slate-700">{k.why}</p></div>
                <Go to={k.to} what={k.keyword}>{k.title}</Go>
              </li>))}</ul>{more('keywords', d.keywords)}
          </section>}

          <section aria-labelledby="t-profile" className={card}>
            <Head id="t-profile" title="On your Google profile" n={d.profile.length || null} note={d.profile.length ? `Your profile score is ${d.score} of 100. A task closes by itself when Google shows the change.` : null} />
            {!d.profile.length ? <p className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-13 text-emerald-800"><CheckCircle2 size={16} />Every check of your profile passes.</p> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">{cut('profile', d.profile).map(c => (
                <li key={c.key} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-64"><p className="text-13.5 font-semibold text-slate-900">{c.title}</p><p className="text-13 text-slate-700">{c.fix}</p></div>
                  <span className="text-12.5 font-semibold tabular-nums text-emerald-700" title="Points on your profile score">+{c.points}<span className="sr-only"> points</span></span><Go to={c.to} what={c.title}>Open</Go>
                </li>))}</ul>)}{more('profile', d.profile)}
          </section>

          {d.work.length > 0 && <section aria-labelledby="t-work" className={card}>
            <Head id="t-work" title="Tick off yourself" n={d.work.length} note="Your own tasks, and things we cannot check for you." />
            <ul className="divide-y divide-slate-100 border-t border-slate-100">{cut('work', d.work).map(w => (
              <li key={w.id} className="flex items-start gap-3 px-4 py-3">
                <button type="button" disabled={!!busy} onClick={() => mark(w.id, 'done', 'Marked as done')} aria-label={`Mark as done: ${w.title}`} title="Mark as done" className="group -m-1.5 shrink-0 p-1.5 cursor-pointer disabled:opacity-40"><span className="flex h-5 w-5 items-center justify-center rounded-md border-2 border-slate-300 bg-white text-transparent group-hover:border-emerald-600 group-hover:text-emerald-600"><Check size={13} strokeWidth={3} /></span></button>
                <div className="min-w-0 flex-1"><p className="break-words text-13.5 font-semibold text-slate-900">{w.title}</p>{(w.how || w.why) && <p className="break-words text-13 text-slate-700">{w.how || w.why}</p>}
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">{w.due && <span className="text-12.5 text-slate-600">Due {fmtDate(w.due)}</span>}{w.to && <Go to={w.to} what={w.title}>Open</Go>}<button type="button" disabled={!!busy} onClick={() => mark(w.id, 'skipped', 'Skipped. It is under Done if you want it back')} className="text-12.5 font-medium text-slate-600 hover:underline cursor-pointer">Skip<span className="sr-only">: {w.title}</span></button></div></div>
              </li>))}</ul>{more('work', d.work)}
          </section>}
        </div>

        <div className="min-w-0 space-y-4">
          <section aria-labelledby="t-scheduled" className={card}>
            <Head id="t-scheduled" title="Going out next" />
            {!d.scheduled.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">Nothing is scheduled. Approve a prepared post or <Link to="/google-posts" className="font-semibold text-indigo-600 hover:underline">write one</Link>.</p>
              : <><ul className="divide-y divide-slate-100 border-t border-slate-100">{cut('scheduled', d.scheduled).map(it => <Decision key={`${it.id}-${it.status}`} it={it} bid={b.id} onChanged={reload} />)}</ul>{more('scheduled', d.scheduled)}</>}
          </section>
          <section aria-labelledby="t-done" className={card}>
            <Head id="t-done" title="Done" note={`Last ${d.days} days`}><Link to="/gmb-profile/sync" className="text-12.5 font-semibold text-indigo-600 hover:underline">Full history</Link></Head>
            {!d.done.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">Nothing finished yet.</p> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">{cut('done', d.done).map(x => (
                <li key={`${x.kind}${x.id}`} className="flex items-start gap-2.5 px-4 py-2.5">
                  <Check size={15} strokeWidth={2.5} className={`mt-0.5 shrink-0 ${x.status === 'done' ? 'text-emerald-700' : 'text-slate-300'}`} aria-hidden="true" />
                  <div className="min-w-0 flex-1"><p className="break-words text-13 font-medium text-slate-900">{x.title}</p><p className="text-12 text-slate-600">{[x.status === 'skipped' ? 'Skipped' : KIND[x.kind]?.[0], fmtDate(x.at), x.by].filter(Boolean).join(' · ')}</p></div>
                  {x.can_reopen && <button type="button" disabled={!!busy} onClick={() => mark(x.id, 'todo', 'Back on the list')} className="shrink-0 text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">Put back</button>}
                </li>))}</ul>)}{more('done', d.done)}
          </section>
        </div>
      </div>

      <Modal open={Boolean(form)} onClose={() => !busy && setForm(null)} title="Add a task" width="max-w-md" footer={<><Button disabled={!!busy} onClick={() => setForm(null)}>Cancel</Button><Button type="submit" form="add-task" variant="primary" busy={busy === 'add'} disabled={(form?.title || '').trim().length < 3}>Add task</Button></>}>
        {form && <form id="add-task" onSubmit={add} className="space-y-3">
          <label className="block text-12.5 font-semibold text-slate-700">Task<input autoFocus value={form.title} maxLength={200} onChange={e => setForm({ ...form, title: e.target.value })} placeholder="Take photos of the new collection" className={`${inputCls} mt-1 font-normal`} /></label>
          <label className="block text-12.5 font-semibold text-slate-700">Details (optional)<textarea value={form.how} maxLength={1000} rows={3} onChange={e => setForm({ ...form, how: e.target.value })} className={`${areaCls} mt-1 font-normal`} /></label>
          <label className="block text-12.5 font-semibold text-slate-700">Due date (this week if left empty)<input type="date" value={form.due} onChange={e => setForm({ ...form, due: e.target.value })} className={`${inputCls} mt-1 font-normal`} /></label>
          <ErrorNote>{error}</ErrorNote>
        </form>}
      </Modal>
      {toastNode}
    </div>);
}
