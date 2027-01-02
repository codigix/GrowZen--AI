import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, ChevronDown, Image as ImageIcon, IndianRupee, Newspaper, MessageSquare, Pause, Play, PlugZap, Search, Sparkles, Star, Store } from 'lucide-react';
import { Badge, Button, ErrorNote, Modal, PageTools, SkPage, inputCls, useAction } from './SeoUi';
import { DAYS, card, dayText, Head, link } from './GmbLive';
import { api, fmtDateTime } from './seoApi';
import GmbOffers from './GmbOffers';
import GmbPrices from './GmbPrices';
import GmbSeason from './GmbSeason';
import Switch from './GmbSwitch';

// How publishing to Google is decided, by risk. Only the two "Publish without asking" switches change any of it.
const PUBLISH_RULES = [
  ['Low risk', 'Can be approved together', [
    ['Posts with a price from your website or none, and no offer, link, claim or repeat of a recent post', 'Asks you, or by itself if you allow it', 'green'],
    ['Replies to new 5★ reviews with no complaint', 'Asks you, or by itself if you allow it', 'green'],
    ['Replies to 4★ reviews with no complaint', 'Asks you', 'amber'],
    ['Photos for the gallery', 'Asks you', 'amber']]],
  ['High risk', 'Always read and approved by a person, one at a time', [
    ['Replies to 1★ to 3★ reviews, complaints, and anything about safety, money or law', 'Asks you', 'red'],
    ['Offers you saved under Festival offers', 'By itself: saving is your yes', 'green'],
    ['Other offers, events, prices that are not from your website, and claims such as “best”', 'Asks you', 'red'],
    ['Posts that say you have a shop or office in an area you only serve', 'Asks you', 'red'],
    ['Profile description, services, cover photo and logo', 'Asks you', 'red'],
    ['Every item of a health business', 'Asks you', 'red'],
    ['Name, address, phone, category and hours', 'Only you change them', 'red'],
    ['Messages that ask a customer for a review', 'You press send in WhatsApp', 'red']]],
  ['Refused', 'Never queued or sent', [
    ['The website, phone number or pictures of another of your projects', 'Refused', 'red'],
    ['Replies with a phone number or email that is not this business’s own', 'Refused', 'red'],
    ['Offers and events that have ended', 'Refused', 'red']]]
];

/** One thing that can be switched on or off. `children` opens under it. */
const Row = ({ icon: Icon, title, text, on, children, ...rest }) => (
  <li className="px-4 py-3">
    <div className="flex items-start gap-3">
      {Icon && <span aria-hidden="true" className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${on ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-500'}`}><Icon size={17} /></span>}
      <div className="min-w-0 flex-1"><p className="text-14 font-semibold text-slate-900">{title}</p><p className="break-words text-13 text-slate-600">{text}</p></div>
      <div className="pt-1"><Switch on={on} label={title} {...rest} /></div>
    </div>
    {children}
  </li>);

/** When something goes out: how many a week, the days and the time. */
function Times({ name, s, per, days, time, save }) {
  const on = s[days] || [];
  const toggle = (k) => save(days, { [days]: on.includes(k) ? on.filter(x => x !== k) : [...on, k] });
  return (
    <div className="mt-3 flex flex-wrap items-end gap-x-6 gap-y-3 rounded-lg bg-slate-50 px-3.5 py-3 sm:ml-12">
      <label className="text-12.5 font-semibold text-slate-700">A week<select value={s[per]} onChange={e => save(per, { [per]: Number(e.target.value) })} className={`${inputCls} mt-1 block !w-20`}>{[1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
      <div role="group" aria-label={`Days for ${name}`}><p className="mb-1 text-12.5 font-semibold text-slate-700">Days</p>
        <div className="flex flex-wrap gap-1">{DAYS.map(([k, l]) => <button key={k} type="button" aria-pressed={on.includes(k)} onClick={() => toggle(k)} className={`h-9 rounded-lg px-2.5 text-12.5 font-semibold cursor-pointer ${on.includes(k) ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-100'}`}>{l}</button>)}</div></div>
      <label className="text-12.5 font-semibold text-slate-700">Time<input type="time" key={s[time]} defaultValue={s[time]} onBlur={e => e.target.value && e.target.value !== s[time] && save(time, { [time]: e.target.value })} className={`${inputCls} mt-1 block !w-32`} /></label>
      {on.length < s[per] && <p className="basis-full text-12.5 font-semibold text-amber-800">{on.length ? `One goes out a day, so ${on.length === 1 ? 'one day gives 1' : `${on.length} days give ${on.length}`} a week. Choose ${s[per] - on.length} more for ${s[per]}.` : 'Choose at least one day, or nothing goes out.'}</p>}
    </div>);
}

function Fold({ title, note, children }) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label={title} className={card}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 cursor-pointer">
        <span className="min-w-0 flex-1"><span className="block text-16 font-bold text-slate-900">{title}</span><span className="block text-12.5 text-slate-600">{note}</span></span>
        <ChevronDown size={18} aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} /></button>
      {open && <div className="border-t border-slate-100">{children}</div>}
    </section>);
}

/** The settings of the automation for one business: on or off, what it prepares and when, what may go out without asking, and who is emailed. */
export default function GmbAutomationBoard({ business: b, state }) {
  const d = state.data;
  const [busy, error, run] = useAction();
  const [params, setParams] = useSearchParams();
  const [lead] = useState({ open: params.get('open'), festival: params.get('festival') }); // ?open=prices or ?open=offer: where a notification leads
  useEffect(() => { if (lead.open) setParams(p => { const n = new URLSearchParams(p); n.delete('open'); n.delete('festival'); return n; }, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps -- opened once, not again on coming back
  const [prices, setPrices] = useState(lead.open === 'prices');
  const [festival, setFestival] = useState(null); // what the offer form starts with
  const [times, setTimes] = useState(null); // whose days are open: posts or photos
  const [allow, setAllow] = useState(null); // what would go out without asking, until it is confirmed
  const [everyone, setEveryone] = useState(false);
  const [message, setMessage] = useState(null);
  if (!d) return state.error ? <ErrorNote>{state.error.message}</ErrorNote> : <SkPage header={false} />;
  if (!d.linked) {
    return (
      <section className={`${card} flex flex-col items-center px-6 py-14 text-center`}>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600"><PlugZap size={22} aria-hidden="true" /></span>
        <h2 className="mt-3 text-18 font-bold text-slate-900">Not connected to Google</h2>
        <p className="mt-1 max-w-md text-13.5 text-slate-700">Nothing can run for this business until its Google profile is connected.</p>
        <Link to="/gmb-profile/onboarding" className={`mt-3 ${link}`}>Connect it</Link>
      </section>);
  }
  const s = d.settings;
  const put = (id, body) => api(`/businesses/${id}/autopilot/settings`, { method: 'PUT', body });
  const save = (key, patch) => { setMessage(null); return run(key, async () => { await put(b.id, patch); await state.reload(true); }); };
  // With automation on, the daily writing step is started in the background: it writes the whole month with pictures, which takes minutes. Off, one week is written while the page waits.
  const generate = () => { setMessage(null); return run('gen', async () => {
    if (s.enabled) { await api(`/businesses/${b.id}/gmb-engine/start`, { method: 'POST', body: { step: 'drafts' } }); setMessage('Writing the month now, with pictures. It takes a few minutes: watch it on the Overview tab.'); return; }
    await api(`/businesses/${b.id}/autopilot/generate`, { method: 'POST', body: { what: 'all' }, timeout: 240000 }); await state.reload(true); setMessage('Finished. New drafts are under Approvals.');
  }); };
  const pauseAll = (paused) => run('all', async () => {
    setEveryone(false); setMessage(null);
    const list = (await api('/gbp/portfolio')).projects.filter(x => x.google?.linked);
    const failed = [];
    for (const x of list) { try { await put(x.id, { paused }); } catch { failed.push(x.name); } }
    await state.reload(true);
    if (failed.length) throw new Error(`${paused ? 'Not paused' : 'Not resumed'}: ${failed.join(', ')}. Try again.`);
    setMessage(`Sending is ${paused ? 'paused' : 'on again'} for ${list.length} business${list.length === 1 ? '' : 'es'}.`);
  });
  const week = (n, days, time) => (days?.length ? `${Math.min(n, days.length)} a week, on ${dayText(days, n)} at ${time}` : `${n} a week, but no day is chosen`);
  const change = (key) => s[key === 'posts' ? 'posts_per_week' : 'photos_per_week'] > 0 && <button type="button" aria-expanded={times === key} onClick={() => setTimes(times === key ? null : key)} className={`mt-1 cursor-pointer sm:ml-12 ${link}`}>{times === key ? 'Close' : 'Change days and time'}</button>;
  const sw = (key, patch) => ({ busy: busy === key, onChange: (v) => save(key, patch(v)) });
  return (
    <div className="min-w-0 space-y-4">
      <PageTools><Button size="sm" variant="primary" icon={Sparkles} busy={busy === 'gen'} disabled={!d.ai_ready} title={d.ai_ready ? 'Writes what is missing now, without waiting for the daily run' : 'The AI is not set up on the server'} onClick={generate}>Write drafts now</Button></PageTools>

      <section aria-label="Automation" className={card}>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-4">
          <div className="min-w-0 flex-1 basis-72"><h2 className="text-18 font-bold text-slate-900">{!s.enabled ? 'Automation is off' : s.paused ? 'Sending to Google is paused' : 'Automation is on'}</h2>
            <p className="text-13 text-slate-600">{!s.enabled ? s.paused ? 'Nothing new is written, and approved items are held.' : 'Nothing new is written. What is approved already still goes out, unless you pause sending.' : s.paused ? 'Writing goes on. Approved items are held, and ask for a yes again if their time passes.' : `It runs every day${d.next_run ? `, next ${fmtDateTime(d.next_run)}` : ''}. Times are for ${d.timezone}.`}</p></div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><Button size="sm" variant={s.paused ? 'primary' : 'secondary'} icon={s.paused ? Play : Pause} busy={busy === 'paused'} title={s.paused ? undefined : 'Holds approved posts and photos. What you send yourself still goes out.'} onClick={() => save('paused', { paused: !s.paused })}>{s.paused ? 'Resume sending' : 'Pause sending'}</Button>
            <button type="button" disabled={Boolean(busy)} onClick={() => setEveryone(true)} className={`cursor-pointer disabled:opacity-50 ${link}`}>{s.paused ? 'Resume all businesses' : 'Pause all businesses'}</button></div>
          <Switch on={s.enabled} label="Automation" {...sw('enabled', v => ({ enabled: v }))} />
        </div>
      </section>
      {message && <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-13 font-semibold text-emerald-800 ring-1 ring-emerald-200"><CheckCircle2 size={15} aria-hidden="true" />{message}</p>}
      <ErrorNote>{error}</ErrorNote>

      <div className="grid items-start gap-4 min-[1360px]:grid-cols-2">
        <div className="min-w-0 space-y-4">
        <section aria-label="What it prepares" className={card}>
          <Head title="What it prepares for you" note={s.enabled ? 'Everything waits for your yes, unless you allow it otherwise.' : 'These start when automation is on.'} />
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            <Row icon={Newspaper} title="Google posts" on={s.posts_per_week > 0} text={s.posts_per_week > 0 ? week(s.posts_per_week, s.post_days, s.post_time) : 'Text and a picture, ready to approve'} {...sw('posts', v => ({ posts_per_week: v ? 2 : 0 }))}>
              {change('posts')}{times === 'posts' && s.posts_per_week > 0 && <><Times name="posts" s={s} per="posts_per_week" days="post_days" time="post_time" save={save} /><p className="mt-2 text-12.5 text-slate-600 sm:ml-12">One or two a week are enough: more do not move your place on Google.</p></>}</Row>
            <Row icon={ImageIcon} title="Photos" on={s.photos_per_week > 0} text={s.photos_per_week > 0 ? week(s.photos_per_week, s.photo_days, s.photo_time) : 'From your phone, your website or your uploads'} {...sw('photos', v => ({ photos_per_week: v ? 2 : 0 }))}>
              {change('photos')}{times === 'photos' && s.photos_per_week > 0 && <Times name="photos" s={s} per="photos_per_week" days="photo_days" time="photo_time" save={save} />}</Row>
            <Row icon={IndianRupee} title="Prices in posts" on={s.post_prices} text="A post about a product says its price. It is read from your website, and again just before it is sent." {...sw('post_prices', v => ({ post_prices: v }))}>
              {s.post_prices && <button type="button" aria-expanded={prices} onClick={() => setPrices(o => !o)} className={`mt-1 cursor-pointer sm:ml-12 ${link}`}>{prices ? 'Close' : 'See and add prices'}</button>}{s.post_prices && prices && <GmbPrices b={b} />}</Row>
            <Row icon={MessageSquare} title="Review replies" on={s.replies} text="A reply for every new review" {...sw('replies', v => ({ replies: v }))} />
            <Row icon={Star} title="Review requests" on={d.ask.on} text={d.ask.on ? `${d.ask.pace} customers a day, ${d.ask.days === 0 ? 'the same day' : d.ask.days === 1 ? 'the day after the order' : `${d.ask.days} days after the order`}. You press send in WhatsApp.` : 'Shows whom to ask each day. You press send in WhatsApp.'}
              busy={busy === 'ask'} onChange={(v) => run('ask', async () => { await api(`/businesses/${b.id}/review-requests/settings`, { method: 'PUT', body: { on: v }, repeat: true }); await state.reload(true); })} />
            <Row icon={Store} title="Profile improvements" on={s.profile} text="A better description and missing services" {...sw('profile', v => ({ profile: v }))} />
            <Row icon={Search} title="Searches to follow" on={s.keywords} text="New local searches worth following" {...sw('keywords', v => ({ keywords: v }))} />
          </ul>
          <p className="border-t border-slate-100 px-4 py-2.5 text-12.5 text-slate-600">Drafts are written in {s.language}.</p>
        </section>
        {!d.auto_blocked && <GmbSeason key={b.id} b={b} open={lead.open === 'offer' ? lead.festival : null} onOffer={setFestival} />}
        </div>

        <div className="min-w-0 space-y-4">
          {!d.auto_blocked && <GmbOffers b={b} start={lead.open === 'offer' && !lead.festival} preset={festival} onChange={() => state.reload(true)} />}
          <section aria-label="Publish without asking" className={card}>
            <Head title="Publish without asking" note={d.auto_blocked ? null : 'Off is the safe choice. Switching it off also stops what was scheduled this way.'} />
            {d.auto_blocked ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-amber-800">{d.auto_blocked}</p> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">{[['auto_posts', 'Posts', 'Only with no offer or link, a price only when it matches your website, and a picture that passed its check. Each waits for its time, so you can take it back.'], ['auto_replies', '5★ review replies', 'Only new 5★ reviews with no complaint. Every other review waits for you.']].map(([k, title, text]) => (
                <Row key={k} title={title} text={text} on={s[k]} busy={busy === k} disabled={!s[k] && !s.enabled} onChange={(v) => (v ? setAllow([k, title]) : save(k, { [k]: false }))} />))}</ul>)}
          </section>

          <section aria-label="Emails" className={card}>
            <Head title="Emails" note="At most one a day each." />
            {!d.mail_ready && <p className="border-t border-slate-100 bg-amber-50 px-4 py-2.5 text-13 text-amber-900">Email is not set up on this server, so nothing is sent yet.</p>}
            <ul className="divide-y divide-slate-100 border-t border-slate-100">
              <Row title="Tell me when something waits" text="Goes to the owner of this project" on={s.approval_email} {...sw('approval_email', v => ({ approval_email: v }))} />
              <Row title="Tell the client what changed" text={d.client_email ? 'Lists the changes made on their Google profile' : 'Add the client’s email first'} on={s.client_notice} disabled={!s.client_notice && !d.client_email} {...sw('client_notice', v => ({ client_notice: v }))}>
                <label className="mt-2 block text-12.5 font-semibold text-slate-700">Client’s email<input type="email" key={d.client_email || ''} defaultValue={d.client_email || ''} placeholder="name@example.com" onBlur={e => e.target.value.trim() !== (d.client_email || '') && save('client_email', { client_email: e.target.value.trim() })} className={`${inputCls} mt-1 block max-w-sm`} /></label>
                <p className="mt-1.5 text-12.5 text-slate-600">Whoever signs in with this email can open this business. They cannot delete the Google profile or change its managers.</p></Row>
            </ul>
          </section>
        </div>
      </div>

      <Fold title="What goes out, and what waits" note="The rules for every kind of item. They are the same for every business.">
        <div className="grid gap-x-8 gap-y-4 px-4 py-4 min-[1360px]:grid-cols-3">{PUBLISH_RULES.map(([tier, note, rules]) => (
          <div key={tier} className="min-w-0"><h3 className="text-14 font-bold text-slate-900">{tier}</h3><p className="text-12.5 text-slate-600">{note}</p>
            <ul className="mt-1 divide-y divide-slate-100">{rules.map(([label, mode, tone]) => <li key={label} className="flex flex-col items-start gap-1 py-2 text-13 text-slate-800"><span>{label}</span><Badge tone={tone}>{mode}</Badge></li>)}</ul></div>))}</div>
      </Fold>
      <Fold title="Learnt from your rejections" note={d.lessons?.length ? `${d.lessons.length} reason${d.lessons.length === 1 ? '' : 's'}, read before the next draft is written` : 'Nothing yet'}>
        {d.lessons?.length ? <ul className="divide-y divide-slate-100">{d.lessons.map((l, i) => <li key={i} className="px-4 py-2.5 text-13"><p className="break-words font-semibold text-slate-900">{l.title}</p><p className="break-words text-slate-700">“{l.note}” <span className="text-slate-600">{l.by || 'A team member'}</span></p></li>)}</ul>
          : <p className="px-4 py-3 text-13 text-slate-700">Reject an item with a short reason, and the next drafts follow it.</p>}
      </Fold>

      <Modal open={Boolean(allow)} title={`Publish ${allow?.[1] || ''} without asking?`} onClose={() => setAllow(null)} width="max-w-md" footer={<><Button onClick={() => setAllow(null)}>Keep asking me</Button><Button variant="primary" onClick={() => { const k = allow[0]; setAllow(null); save(k, { [k]: true }); }}>Allow it</Button></>}>
        <p className="text-13.5 text-slate-800">They go to the Google profile of <b className="font-semibold text-slate-900">{b.name}</b> without your yes, and everyone can see them.</p>
      </Modal>
      <Modal open={everyone} title={s.paused ? 'Resume sending for every business?' : 'Pause sending for every business?'} onClose={() => setEveryone(false)} width="max-w-md" footer={<><Button onClick={() => setEveryone(false)}>Cancel</Button><Button variant="primary" icon={s.paused ? Play : Pause} onClick={() => pauseAll(!s.paused)}>{s.paused ? 'Resume all' : 'Pause all'}</Button></>}>
        <p className="text-13.5 text-slate-800">{s.paused ? 'Approved posts and photos go out again at their times, for every business connected to Google.' : 'Approved posts and photos are held for every business connected to Google, until you resume.'}</p>
      </Modal>
    </div>);
}
