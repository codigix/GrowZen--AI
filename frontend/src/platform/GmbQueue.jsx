import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Check, CheckCheck, CheckCircle2, ChevronLeft, ChevronRight, Globe, Hourglass, Image as ImageIcon, ImagePlus, Loader2, PenLine, Plus, RefreshCw, ScanSearch, Send, ShieldAlert, Sparkles, Star, TriangleAlert, Undo2, X } from 'lucide-react';
import { Button, ErrorNote, Modal, PageTools, Segmented, SkPage, areaCls, inputCls, useAction } from './SeoUi';
import { FromWebsite } from './PhotoAsk';
import { FileInput, PostCreator, PostImg, uploadPhoto } from './PostStudio';
import { KIND, KIND_ICON, clock, day, link, nameOf, pictureOf, servicesOf, useLive } from './GmbLive';
import { failureNote } from './GmbBadges';
import { api, fmtDateTime } from './seoApi';

const VIEWS = ['waiting', 'approved', 'failed', 'done'];
const MANY = { gbp_post: 'Posts', review_reply: 'Replies', profile_edit: 'Profile', gbp_photo: 'Photos', keyword_add: 'Searches' };
const CTA = { BOOK: 'Book', LEARN_MORE: 'Learn more', CALL: 'Call now', ORDER: 'Order online', SHOP: 'Buy', SIGN_UP: 'Sign up' };
const REASONS = ['Wrong facts', 'Too much like an advert', 'Wrong tone for us', 'Not about our business', 'Too much like an earlier one', 'The picture does not fit'];
const TIMED = ['gbp_post', 'gbp_photo'];
const at = (iso) => `${day(iso)}, ${clock(iso)}`;
const past = (iso) => Boolean(iso) && new Date(iso) <= new Date();
const two = (n) => String(n).padStart(2, '0');
const toInput = (iso) => { const t = iso ? new Date(iso) : null; return t && !Number.isNaN(t.getTime()) ? `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())}T${two(t.getHours())}:${two(t.getMinutes())}` : ''; };
const host = (url) => { try { return new URL(url).host.replace(/^www\./, ''); } catch { return url; } };
const original = (it) => it.text ?? it.changes?.description ?? '';
const changed = (it, e = {}) => ({ text: e.text != null && e.text !== original(it), day: TIMED.includes(it.kind) && Boolean(e.at) && e.at !== toInput(it.publish_at) });

const said = { gbp_post: 'It was published on Google', review_reply: 'The reply was sent to Google', profile_edit: 'Your profile was changed', gbp_photo: 'It was added to your profile', keyword_add: 'This search is followed' };
const PICTURE = { make: 'Making its picture: a photo from your website if one fits, or a drawn one. This takes about a minute.', draw: 'Drawing a picture from the text. This takes about a minute.', site: 'Making the picture with your website photo', photo: 'Adding your photo', write: 'Writing the post about your photo', check: 'Looking at the picture', save: 'Saving the price' };

const Stars = ({ n = 0 }) => <span role="img" aria-label={`${n} of 5 stars`} className="inline-flex align-middle">{[1, 2, 3, 4, 5].map(i => <Star key={i} size={14} aria-hidden="true" className={i <= n ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />)}</span>;
const Label = ({ children, htmlFor, note }) => <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-3"><label htmlFor={htmlFor} className="text-13 font-bold text-slate-900">{children}</label>{note && <span className="text-12.5 tabular-nums text-slate-600">{note}</span>}</div>;

/* ------------------------------------------------------------------------------------------------ the list */
function Row({ it, on, edited, making, onPick }) {
  const Icon = KIND_ICON[it.kind];
  const note = making || it.drawing ? 'Its picture is being made' : it.status === 'unknown' ? 'Checking with Google' : it.status === 'approved' ? 'Being sent now' : it.status === 'applied' ? `Done ${at(it.applied_at || it.decided_at || it.created_at)}` : it.status === 'rejected' ? 'Rejected' : it.status === 'handoff' ? 'To do by hand' : it.status === 'failed' ? it.result?.at ? `Tried ${at(it.result.at)}` : 'Not sent'
    : TIMED.includes(it.kind) ? !it.publish_at ? 'No day chosen yet' : it.status === 'pending' && past(it.publish_at) ? 'Its day has passed' : at(it.publish_at)
      : it.kind === 'review_reply' ? null : KIND[it.kind];
  return (
    <li>
      <button type="button" aria-current={on ? 'true' : undefined} onClick={() => onPick(it.id)}
        className={`relative flex w-full items-center gap-3 px-3 py-2.5 text-left cursor-pointer transition-colors ${on ? 'lg:bg-indigo-50 lg:before:absolute lg:before:inset-y-0 lg:before:left-0 lg:before:w-[3px] lg:before:bg-indigo-600' : ''} hover:bg-slate-50`}>
        <PostImg src={pictureOf(it)} alt="" loading="lazy" className="h-12 w-16 shrink-0 rounded-lg bg-slate-100 object-contain">
          <span className={`flex h-12 w-16 shrink-0 items-center justify-center rounded-lg ${it.kind === 'review_reply' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-600'}`}><Icon size={20} aria-hidden="true" /></span></PostImg>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 break-words text-13.5 font-semibold text-slate-900">{nameOf(it)}</span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-12.5 text-slate-600">{it.kind === 'review_reply' && it.review && <Stars n={it.review.rating} />}{note}</span>
          {edited ? <span className="block text-12.5 font-semibold text-indigo-700">Edited, not saved yet</span> : it.changed ? <span className="flex items-center gap-1 text-12.5 font-semibold text-rose-700"><TriangleAlert size={13} aria-hidden="true" />Approve it again</span> : it.status === 'pending' && it.result?.note ? <span className="block text-12.5 font-semibold text-amber-800">Needs your yes again</span> : it.needs_picture && !making ? <span className="flex items-center gap-1 text-12.5 font-semibold text-amber-800"><ImageIcon size={13} aria-hidden="true" />Needs a picture</span> : it.picture_check?.ok === false ? <span className="flex items-center gap-1 text-12.5 font-semibold text-amber-800"><ImageIcon size={13} aria-hidden="true" />Picture to fix</span> : it.status === 'pending' && it.risk === 'high' && <span className="flex items-center gap-1 text-12.5 font-semibold text-rose-700"><ShieldAlert size={13} aria-hidden="true" />Read it carefully</span>}
        </span>
        <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-slate-400 lg:hidden" />
      </button>
    </li>);
}

/* ------------------------------------------------------------------------------------------------ one item, by kind */
const NoPicture = ({ children }) => <p className="flex h-40 items-center justify-center gap-2 rounded-xl bg-slate-100 px-6 text-center text-13 text-slate-600">{children && <ImageIcon size={18} aria-hidden="true" className="shrink-0" />}{children}</p>;

/** The post the way people see it on the profile. The heading of an ordinary post is on its picture only: Google shows no heading for those. */
function PostPreview({ b, it, text, drawing }) {
  const pic = pictureOf(it);
  const dated = it.post_type === 'Offer' || it.post_type === 'Event';
  return (
    <figure className="min-w-0">
      <div className="overflow-hidden rounded-xl bg-white shadow-md ring-1 ring-slate-200">
        <div className="flex items-center gap-2.5 px-3.5 py-3"><span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sky-700 text-15 font-bold text-white">{(b.name || '?').charAt(0).toUpperCase()}</span>
          <span className="min-w-0"><span className="block truncate text-13.5 font-semibold text-slate-900">{b.name}</span><span className="block text-12.5 text-slate-600">{it.published_at ? day(it.published_at) : it.publish_at && !past(it.publish_at) ? day(it.publish_at) : 'Today'}</span></span></div>
        <div className="relative bg-slate-100">
          <PostImg src={pic} alt={`Picture of the post ${it.headline || ''}`} className="max-h-[420px] w-full object-contain"><NoPicture>{!drawing && (pic ? `The picture could not be loaded here.${it.status === 'pending' ? ' Choose one from your website, draw one or use your photo.' : ''}` : it.needs_picture ? 'No picture yet. Create one that fits this post.' : 'No picture')}</NoPicture></PostImg>
          {drawing && <p role="status" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/85 px-6 text-center text-13 font-semibold text-slate-800"><Loader2 size={22} aria-hidden="true" className="text-indigo-600 motion-safe:animate-spin" />{drawing}</p>}
        </div>
        <div className="px-3.5 py-3">
          {dated && <p className="text-15 font-semibold text-slate-900">{it.headline}</p>}
          {dated && it.ends_on && <p className="mb-1.5 text-12.5 text-slate-600">{it.starts_on ? `${day(`${it.starts_on}T00:00`)} to ` : 'Until '}{day(`${it.ends_on}T00:00`)}{it.coupon_code ? `, code ${it.coupon_code}` : ''}</p>}
          <p className="whitespace-pre-line break-words text-13.5 leading-relaxed text-slate-800">{text}</p>
          {it.cta && <p className="mt-2.5 text-13.5 font-semibold text-sky-700">{CTA[it.cta] || it.cta}</p>}
        </div>
      </div>
      <figcaption className="mt-2 text-12.5 text-slate-600">About how it looks on Google{it.cta && it.cta !== 'CALL' && it.cta_url ? `. The button opens ${it.product ? `the page of “${it.product}”` : host(it.cta_url)}` : ''}.{it.card && !drawing ? ' It has no picture of its own, so this card is made from its words.' : it.photo_from && !drawing ? ' The photo is from your website.' : ''}</figcaption>
    </figure>);
}

/** What was found when the finished picture was looked at, or the button to have it looked at. Advice only: the post can be approved anyway. */
function PictureCheck({ it, busy, disabled, onCheck }) {
  const c = it.picture_check;
  const again = (label) => <button type="button" disabled={disabled} onClick={onCheck} className="font-semibold underline cursor-pointer disabled:cursor-default disabled:opacity-50">{busy ? 'Looking…' : label}</button>;
  if (!c) return <Button size="sm" icon={ScanSearch} busy={busy} disabled={disabled} onClick={onCheck}>Check this picture</Button>;
  if (!c.ok) {
    return (
      <div className="rounded-lg bg-amber-50 px-3 py-2 text-13 text-amber-900"><p className="font-semibold">Fix this before you approve</p>
        <ul className="mt-0.5 list-disc space-y-0.5 pl-4">{c.reasons.map(r => <li key={r} className="break-words">{r}</li>)}</ul>
        {!c.seen && <p className="mt-1">AI could not look at the photo itself.</p>}
        <p className="mt-1">{again('Check again')}</p></div>);
  }
  return (
    <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-13 ${c.seen ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-800'}`}>{c.seen ? <CheckCircle2 size={16} aria-hidden="true" className="mt-px shrink-0" /> : <ImageIcon size={16} aria-hidden="true" className="mt-px shrink-0" />}
      <span>{c.seen ? `Checked: the photo fits the post, and the heading is easy to read.${it.fixed?.length ? ` Put right by itself: ${it.fixed.join(', ')}.` : ''}` : <>Only its size and heading were checked. AI could not look at the photo. {again('Check again')}</>}</span></p>);
}

/** The heading printed on the picture. A new one is put on the same website photo; without one, a picture is drawn again. */
function Heading({ it, disabled, onPicture }) {
  const [value, setValue] = useState(it.headline || '');
  useEffect(() => setValue(it.headline || ''), [it.headline]);
  const words = value.trim() ? value.trim().split(/\s+/).length : 0;
  const fresh = value.trim() !== (it.headline || '') && words > 0;
  return (
    <div>
      <Label htmlFor={`head-${it.id}`} note={words > 6 ? `${words} words. Six or fewer read best` : null}>Heading on the picture</Label>
      <input id={`head-${it.id}`} value={value} maxLength={90} disabled={disabled} onChange={e => setValue(e.target.value)} className={inputCls} />
      {fresh && <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5"><Button size="sm" icon={RefreshCw} disabled={disabled} onClick={() => onPicture(it.photo_from ? 'site' : 'make', it.photo_from, { headline: value.trim() })}>{it.needs_picture ? 'Create the picture with it' : 'Put it on the picture'}</Button><button type="button" onClick={() => setValue(it.headline || '')} className="text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer">Undo</button></div>}
    </div>);
}

/** The price in the text and on the picture: the website's, or one typed here. */
function Price({ it, disabled, onPicture }) {
  const first = it.price?.amount ? String(it.price.amount) : '';
  const [value, setValue] = useState(first);
  const [label, setLabel] = useState(it.price?.label || 'Rent');
  useEffect(() => { setValue(first); if (it.price) setLabel(it.price.label); }, [first, it.price?.label]); // eslint-disable-line react-hooks/exhaustive-deps
  const fresh = value !== first || (value && it.price && label !== it.price.label);
  return (
    <div>
      <Label htmlFor={`price-${it.id}`} note={it.price && !it.price.own && !fresh ? 'Read from your website' : null}>Price</Label>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Kind of price" value={label} disabled={disabled} onChange={e => setLabel(e.target.value)} className={`${inputCls} !w-auto`}><option value="Rent">Rent ₹</option><option value="Price">Price ₹</option></select>
        <input id={`price-${it.id}`} inputMode="numeric" value={value} disabled={disabled} onChange={e => setValue(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="No price" className={`${inputCls} !w-32`} />
        {fresh && <Button size="sm" icon={RefreshCw} disabled={disabled} onClick={() => onPicture(it.picture_own ? 'save' : it.photo_from ? 'site' : 'make', it.photo_from, { price: Number(value) || 0, price_label: label })}>{value ? 'Put it on the post' : 'Take it off'}</Button>}
      </div>
    </div>);
}

function PictureTools({ b, it, work, disabled, missing, onPicture }) {
  const [site, setSite] = useState(false);
  const swap = useRef(null);
  const write = useRef(null);
  return (
    <div>
      <Label>Picture</Label>
      <div className="flex flex-wrap gap-2">
        {missing && <Button size="sm" variant="primary" icon={Sparkles} busy={work?.key === 'make'} disabled={disabled} onClick={() => onPicture('make')}>Create picture</Button>}
        {b.website && <Button size="sm" icon={Globe} busy={work?.key === 'site'} disabled={disabled} onClick={() => setSite(true)}>From my website</Button>}
        {!missing && <Button size="sm" icon={RefreshCw} busy={work?.key === 'draw'} disabled={disabled} onClick={() => onPicture('draw')}>Draw with AI</Button>}
        <Button size="sm" icon={ImagePlus} busy={work?.key === 'photo'} disabled={disabled} onClick={() => swap.current?.click()}>Use my photo</Button>
        <Button size="sm" icon={Sparkles} busy={work?.key === 'write'} disabled={disabled} title="Uploads your photo and writes the post again about what it shows" onClick={() => write.current?.click()}>Photo and new text</Button>
      </div>
      {it.image_url && !disabled && <div className="mt-3"><PictureCheck it={it} busy={work?.key === 'check'} disabled={disabled} onCheck={() => onPicture('check')} /></div>}
      <FileInput inputRef={swap} onFile={f => onPicture('photo', f)} />
      <FileInput inputRef={write} onFile={f => onPicture('write', f)} />
      <ErrorNote>{work?.error}</ErrorNote>
      {site && <FromWebsite b={b} onClose={() => setSite(false)} onPick={(url) => { setSite(false); onPicture('site', url); }} />}
    </div>);
}

function TextBox({ id, label, max, value, first, open, onText }) {
  if (!open) return <div><p className="mb-1.5 text-13 font-bold text-slate-900">{label}</p><p className="whitespace-pre-line break-words text-13.5 leading-relaxed text-slate-800">{value || 'No text'}</p></div>;
  return (
    <div>
      <Label htmlFor={id} note={`${value.length} of ${max}`}>{label}</Label>
      <textarea id={id} value={value} onChange={e => onText(e.target.value.slice(0, max))} className={`${areaCls} min-h-[130px] leading-relaxed [field-sizing:content]`} />
      {value !== first && <button type="button" onClick={() => onText(first)} className="mt-1 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer"><Undo2 size={13} aria-hidden="true" />Undo my changes</button>}
    </div>);
}

const sameZone = (zone) => { try { return !zone || new Date().toLocaleString('en-GB', { timeZone: zone }) === new Date().toLocaleString('en-GB'); } catch { return true; } };

function When({ it, value, zone, others, onAt }) {
  const same = sameZone(zone);
  const clash = value && !past(value) && others.find(x => x.id !== it.id && x.kind === it.kind && toInput(x.publish_at).slice(0, 10) === value.slice(0, 10));
  const hint = [!value ? 'No day is chosen yet. Approve it for the next free day, or pick one.' : past(value) && 'This day has passed. Approve it for the next free day, or pick another.', !same && `Times are the ones of your device, not of ${zone}.`].filter(Boolean).join(' ');
  return (
    <div>
      <Label htmlFor={`at-${it.id}`}>Goes out</Label>
      <input id={`at-${it.id}`} type="datetime-local" min={toInput(new Date())} value={value} onChange={e => onAt(e.target.value)} className={`${inputCls} max-w-[260px]`} />
      {clash && <p className="mt-1 text-12.5 font-semibold text-amber-800">“{nameOf(clash)}” already goes out on this day.</p>}
      {hint && <p className="mt-1 text-12.5 text-slate-600">{hint}</p>}
    </div>);
}

const Risk = ({ it }) => it.risk && (
  <p className={`flex items-start gap-2 rounded-lg px-3 py-2 text-13 ${it.risk === 'high' ? 'bg-rose-50 text-rose-800' : 'bg-emerald-50 text-emerald-800'}`}>{it.risk === 'high' ? <ShieldAlert size={16} aria-hidden="true" className="mt-px shrink-0" /> : <CheckCircle2 size={16} aria-hidden="true" className="mt-px shrink-0" />}<span>{it.risk === 'high' && <b className="font-semibold">Read it carefully. </b>}{it.risk_why}</span></p>);

function Body({ b, it, zone, others, text, when, open, work, drawing, onText, onAt, onPicture }) {
  const [typing, setTyping] = useState(false); // on a phone the text is in the preview just above, so the box opens when it is asked for
  if (it.kind === 'gbp_post') {
    return (
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <PostPreview b={b} it={it} text={text} drawing={drawing} />
        <div className="min-w-0 space-y-5">
          {open && <Risk it={it} />}
          {open && <When others={others} it={it} value={when} zone={zone} onAt={onAt} />}
          {it.picture_local && <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-13 text-amber-900"><Hourglass size={16} aria-hidden="true" className="mt-px shrink-0" /><span>Its picture is kept only on the computer where it was made. Keep the app running there at this time, or create the picture on the live site.</span></p>}
          {open && !typing && <Button size="sm" icon={PenLine} className="md:hidden" onClick={() => setTyping(true)}>Change the text</Button>}
          {open && <div className={typing ? '' : 'hidden md:block'}><TextBox id={`text-${it.id}`} label="Text" max={1500} value={text} first={original(it)} open onText={onText} /></div>}
          {open && it.post_id && !it.picture_own && <Heading it={it} disabled={Boolean(drawing)} onPicture={onPicture} />}
          {open && it.post_id && it.post_type !== 'Offer' && <Price it={it} disabled={Boolean(drawing)} onPicture={onPicture} />}
          {open && it.post_id && <PictureTools b={b} it={it} missing={it.needs_picture} work={work} disabled={Boolean(drawing)} onPicture={onPicture} />}
          {it.topic && <div><p className="text-13 font-bold text-slate-900">Written about</p><p className="text-13.5 text-slate-800">{it.topic}{it.area ? `, for people in ${it.area}` : ''}</p></div>}
        </div>
      </div>);
  }
  if (it.kind === 'review_reply') {
    return (
      <div className="max-w-3xl space-y-5">
        {it.review ? (
          <div className="flex gap-3"><span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-200 text-15 font-bold text-slate-700">{(it.review.author || 'C').charAt(0).toUpperCase()}</span>
            <div className="min-w-0"><p className="text-14 font-semibold text-slate-900">{it.review.author || 'A customer'}</p><p className="flex flex-wrap items-center gap-x-2 text-12.5 text-slate-600"><Stars n={it.review.rating} />{it.review.at && fmtDateTime(it.review.at).split(',')[0]}</p>
              <p className="mt-1.5 whitespace-pre-line break-words text-13.5 leading-relaxed text-slate-800">{it.review.text || 'Only stars, no words.'}</p></div></div>
        ) : <p className="text-13 text-slate-700">This review is no longer on the profile.</p>}
        <div className="space-y-3 border-l-2 border-indigo-200 pl-4 sm:ml-5 sm:pl-6">{open && <Risk it={it} />}<TextBox id={`text-${it.id}`} label="Your reply" max={1500} value={text} first={original(it)} open={open} onText={onText} /></div>
      </div>);
  }
  if (it.kind === 'profile_edit') {
    const added = servicesOf(it);
    return (
      <div className="space-y-5">
        {open && <Risk it={it} />}
        {it.changes?.description != null && (
          <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
            <div className="min-w-0"><p className="mb-1.5 text-13 font-bold text-slate-900">Description before</p><p className="whitespace-pre-line break-words rounded-lg bg-slate-50 px-3 py-2.5 text-13 leading-relaxed text-slate-700">{it.before?.description || 'There is no description.'}</p></div>
            <TextBox id={`text-${it.id}`} label="New description" max={750} value={text} first={original(it)} open={open} onText={onText} />
          </div>)}
        {added.length > 0 && <div><p className="text-13 font-bold text-slate-900">{added.length === 1 ? 'New service' : `${added.length} new services`}</p><p className="text-12.5 text-slate-600">The services you have stay as they are.</p>
          <ul className="mt-1.5 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">{added.map(s => <li key={s.name} className="px-3 py-2"><p className="break-words text-13.5 font-semibold text-slate-900">{s.name}</p>{s.description && <p className="break-words text-13 text-slate-700">{s.description}</p>}</li>)}</ul></div>}
      </div>);
  }
  if (it.kind === 'gbp_photo') {
    const place = { COVER: 'Cover photo', LOGO: 'Logo', PROFILE: 'Logo' }[it.category] || 'Photo for the gallery';
    return (
      <div className="grid gap-x-6 gap-y-5 md:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <PostImg src={pictureOf(it)} alt={it.name || 'The photo'} className="max-h-[420px] w-full rounded-xl bg-slate-100 object-contain ring-1 ring-slate-200"><NoPicture>The photo could not be loaded here.</NoPicture></PostImg>
        <div className="min-w-0 space-y-5">{open && <Risk it={it} />}{open && <When others={others} it={it} value={when} zone={zone} onAt={onAt} />}<div><p className="text-13 font-bold text-slate-900">Where it goes</p><p className="break-words text-13.5 text-slate-800">{place}{it.width ? `, ${it.width} × ${it.height} pixels` : ''}</p></div></div>
      </div>);
  }
  return <div className="max-w-3xl space-y-3"><p className="text-18 font-bold text-slate-900">{it.keyword}</p>{it.reason && <p className="text-13.5 text-slate-800">{it.reason}</p>}<p className="text-13 text-slate-600">Following a search shows where you stand for it on Google. It changes nothing on your profile.</p></div>;
}

/** What happened to an item that is not waiting any more. */
function Fate({ it, paused }) {
  const by = it.decided_by || it.approved_by;
  const [Icon, tone, text] = it.status === 'scheduled' && it.retry_at ? [Hourglass, 'bg-amber-50 text-amber-900', `${it.result?.error || 'Google did not take it yet.'} It is tried again by itself.`]
    : it.status === 'approved' ? [Hourglass, 'bg-emerald-50 text-emerald-900', 'It is being sent to Google now.']
    : it.status === 'scheduled' ? [Check, 'bg-emerald-50 text-emerald-900', `Approved${by ? ` by ${by}` : ''}. ${paused ? 'Sending is paused, so it is held until you resume it.' : `It goes out ${it.publish_at ? at(it.publish_at) : 'at its time'}.`}`]
    : it.status === 'unknown' ? [Hourglass, 'bg-amber-50 text-amber-900', 'It was sent, but Google did not answer. The profile is read again before anything is sent a second time.']
      : it.status === 'failed' ? [X, 'bg-rose-50 text-rose-800', `${it.result?.error || 'It could not be sent.'} ${failureNote(it.result, fmtDateTime)}`]
        : it.status === 'rejected' ? [X, 'bg-slate-100 text-slate-800', `${it.result?.note || `Rejected${by ? ` by ${by}` : ''}${it.decided_at ? `, ${at(it.decided_at)}` : ''}.`}${it.reject_note ? ` Reason: ${it.reject_note}` : ''}`]
          : it.status === 'handoff' ? [Hourglass, 'bg-amber-50 text-amber-900', it.result?.note || 'This one has to be done by hand on Google.']
            : [CheckCircle2, 'bg-emerald-50 text-emerald-900', `${said[it.kind]}${it.applied_at ? ` on ${at(it.applied_at)}` : ''}${by ? `. Approved by ${by}` : ''}.${it.result?.note ? ` ${it.result.note}` : ''}`];
  return <p className={`flex items-start gap-2 rounded-lg px-3 py-2.5 text-13 ${tone}`}><Icon size={16} aria-hidden="true" className="mt-px shrink-0" /><span className="min-w-0 break-words">{text}</span></p>;
}

function Reject({ busy, onReject, onClose }) {
  const [note, setNote] = useState('');
  return (
    <form onSubmit={e => { e.preventDefault(); onReject(note.trim()); }} className="space-y-2.5">
      <Label htmlFor="why">Why not? <span className="font-normal text-slate-600">(you can leave this empty)</span></Label>
      <div className="flex flex-wrap gap-1.5">{REASONS.map(r => <button key={r} type="button" aria-pressed={note === r} onClick={() => setNote(note === r ? '' : r)} className={`rounded-full px-3 py-1 text-12.5 font-semibold cursor-pointer ring-1 ${note === r ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-100'}`}>{r}</button>)}</div>
      <input id="why" autoFocus={window.innerWidth >= 1024} maxLength={300} value={note} onChange={e => setNote(e.target.value)} placeholder="Or in your own words" className={inputCls} />
      <p className="pr-14 text-12.5 text-slate-600 lg:pr-0">The next draft of this kind is written with your reason in mind.</p>
      <div className="flex flex-wrap gap-2"><Button size="sm" type="submit" busy={busy} className="!border-rose-600 !bg-rose-600 !text-white hover:!bg-rose-700">Reject it</Button><Button size="sm" type="button" variant="ghost" disabled={busy} onClick={onClose}>Keep it</Button></div>
    </form>);
}

/* ------------------------------------------------------------------------------------------------ one item with its decision */
function Detail({ b, it, n, of, data, edit, work, settled, onEdit, onPicture, onStep, onBack, onDone, onRefused, onReload }) {
  const [busy, error, run, setError] = useAction();
  const [rejecting, setRejecting] = useState(false);
  const [asking, setAsking] = useState(false);
  const since = useRef(settled ? 0 : Date.now()); // the page went on to this item by itself: a second, impatient click on the last one must not decide it
  const drawing = work?.key ? PICTURE[work.key] : it.drawing ? 'Its picture is being drawn. This takes about a minute.' : null;
  const open = it.status === 'pending';
  const Icon = KIND_ICON[it.kind];
  const text = edit.text ?? original(it);
  const when = edit.at ?? toInput(it.publish_at);
  const now = changed(it, edit);
  const timed = TIMED.includes(it.kind);
  const missed = timed && when && past(when);
  const nextFree = timed && (missed || !when);
  const url = `/businesses/${b.id}/autopilot/items/${it.id}`;
  const words = now.text ? it.kind === 'profile_edit' ? { description: text } : { text } : {};
  const patch = (body) => (Object.keys(body).length ? api(url, { method: 'PATCH', body }) : null);
  const send = (key, fn) => run(key, async () => { try { await fn(); } catch (e) { if (e.status === 409) await onRefused(it, e.message); throw e; } });
  const act = (key, path, body, told) => send(key, async () => {
    if (path === 'approve') await patch(words);
    const r = await api(`${url}/${path}`, { method: 'POST', body, timeout: 120000 });
    await onDone(r, told(r));
  });
  const save = () => send('save', async () => { await patch({ ...words, ...(now.day ? { publish_at: new Date(edit.at).toISOString() } : {}) }); await onReload(); onEdit({ text: undefined, at: undefined }); });
  const approved = (r) => (r.status === 'scheduled' ? r.retry_at ? 'Google did not take it yet. It is tried again by itself.' : `Approved. ${data.settings.paused ? 'Sending is paused, so it is held until you resume it.' : `It goes out ${at(r.publish_at)}.`}` : r.status === 'unknown' ? 'Sent. Google has not answered yet, so it is being checked.' : r.status === 'handoff' ? r.result?.note || 'Saved. This one has to be done by hand on Google.' : { review_reply: 'The reply was sent to Google.', profile_edit: 'Your profile was changed.', keyword_add: 'This search is followed now.' }[it.kind] || 'It was sent to Google.');
  const approve = () => Date.now() - since.current > 800 && act('yes', 'approve', nextFree ? { free: true } : timed && edit.at ? { publish_at: new Date(when).toISOString() } : {}, approved);
  const yes = { review_reply: 'Approve and send the reply', profile_edit: 'Approve and change Google now', keyword_add: 'Follow this search' }[it.kind] || (nextFree ? 'Approve for the next free day' : `Approve for ${when ? at(when) : 'its day'}`);
  const written = it.kind === 'gbp_post' || it.kind === 'review_reply' || it.changes?.description != null;
  const off = Boolean(busy) || Boolean(drawing) || (open && written && !text.trim());
  return (
    <section aria-label="Selected item" className="min-w-0 rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-4 py-3">
        <button type="button" onClick={onBack} aria-label="Back to the list" className="-ml-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer lg:hidden"><ArrowLeft size={18} aria-hidden="true" /></button>
        <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 lg:flex"><Icon size={18} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1"><h2 className="line-clamp-2 break-words text-16 font-bold text-slate-900">{nameOf(it)}</h2><p className="text-12.5 text-slate-600">{KIND[it.kind]}{it.created_at ? `, ${it.source === 'autopilot' && it.kind !== 'gbp_photo' ? 'written for you on' : 'added on'} ${day(it.created_at)}` : ''}</p></div>
        {of > 1 && <div className="flex shrink-0 items-center gap-0.5"><button type="button" aria-label="Previous item" disabled={n === 0} onClick={() => onStep(-1)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer disabled:cursor-default disabled:opacity-30"><ChevronLeft size={17} aria-hidden="true" /></button><span className="text-12.5 tabular-nums text-slate-700">{n + 1} of {of}</span><button type="button" aria-label="Next item" disabled={n === of - 1} onClick={() => onStep(1)} className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer disabled:cursor-default disabled:opacity-30"><ChevronRight size={17} aria-hidden="true" /></button></div>}
      </div>
      <div className="space-y-5 px-4 py-4">
        {!open && !it.changed && <Fate it={it} paused={data.settings.paused} />}
        {it.changed && <p className="flex items-start gap-2 rounded-lg bg-rose-50 px-3 py-2.5 text-13 font-semibold text-rose-800"><TriangleAlert size={16} aria-hidden="true" className="mt-px shrink-0" /><span>It changed after you approved it, so it will not be sent. Press “Take it back” below, then approve it again.</span></p>}
        {open && it.result?.note && <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-13 text-amber-900"><Hourglass size={16} aria-hidden="true" className="mt-px shrink-0" /><span>{it.result.note}</span></p>}
        <Body b={b} it={it} zone={data.timezone} others={[...data.inbox, ...data.scheduled]} text={text} when={when} open={open} work={work} drawing={drawing} onText={(v) => onEdit({ text: v })} onAt={(v) => onEdit({ at: v })} onPicture={onPicture} />
      </div>
      {(open || it.status === 'scheduled' || it.status === 'failed') && (
        <div className="sticky bottom-0 z-10 rounded-b-xl border-t border-slate-200 bg-white px-4 py-3">
          <div className="-mt-2 mb-2 empty:hidden"><ErrorNote>{error}</ErrorNote></div>
          {rejecting ? <Reject busy={busy === 'no'} onClose={() => setRejecting(false)} onReject={(note) => act('no', 'reject', { note: note || null }, () => 'Rejected. Nothing was sent.')} /> : (
            <div className="flex flex-wrap items-center gap-2 pr-14 lg:pr-0">
              {open && it.needs_picture && <p className="min-w-0 flex-1 basis-56 text-13 text-slate-800">Create its picture first. Then you can approve it{when && !missed ? ` for ${at(when)}` : ' for a day'}.</p>}
              {open && !it.needs_picture && <Button variant="primary" icon={Check} busy={busy === 'yes'} disabled={off} onClick={approve}>{yes}</Button>}
              {open && timed && !it.needs_picture && <Button icon={Send} disabled={off} onClick={() => { setError(''); setAsking(true); }}>Publish now</Button>}
              {open && (now.text || now.day) && <Button busy={busy === 'save'} disabled={off} onClick={save}>Save changes</Button>}
              {open && <Button variant="ghost" icon={X} disabled={off} onClick={() => { setError(''); setRejecting(true); }}>Reject</Button>}
              {it.status === 'scheduled' && <Button icon={Undo2} busy={busy === 'back'} disabled={off} onClick={() => act('back', 'unschedule', {}, () => 'Taken back. It waits for your approval again.')}>Take it back</Button>}
              {it.status === 'failed' && it.approved_by && it.kind !== 'profile_edit' && <Button variant="primary" icon={RefreshCw} busy={busy === 'again'} disabled={off} onClick={() => act('again', 'retry', {}, approved)}>Try again</Button>}
              {it.status === 'failed' && (it.kind !== 'gbp_post' || it.text) && <Button icon={PenLine} busy={busy === 'back'} disabled={off} onClick={() => act('back', 'unschedule', {}, () => 'Change what is needed, then approve it again.')}>Change it first</Button>}
              {it.status === 'failed' && <Button variant="ghost" icon={X} busy={busy === 'no'} disabled={off} onClick={() => act('no', 'reject', {}, () => 'Removed. Nothing was sent.')}>Remove it</Button>}
              {it.status === 'scheduled' && <p className="min-w-0 flex-1 basis-56 text-12.5 text-slate-600">If it is not sent within 2 days of its time, it asks for your approval again.</p>}
            </div>)}
        </div>)}
      <Modal open={asking} title="Publish it now?" onClose={() => setAsking(false)} width="max-w-md"
        footer={<><Button onClick={() => setAsking(false)}>Not now</Button><Button variant="primary" icon={Send} onClick={() => { setAsking(false); act('yes', 'approve', { now: true }, approved); }}>Publish now</Button></>}>
        <p className="text-13.5 text-slate-800"><b className="font-semibold text-slate-900">{nameOf(it)}</b> goes to Google at once and everyone can see it.</p>
      </Modal>
    </section>);
}

/* ------------------------------------------------------------------------------------------------ the whole tab */
const EMPTY = {
  waiting: ['You are up to date', null],
  approved: ['Nothing is approved and waiting to go out', 'Approved posts and photos stay here until their day.'],
  failed: ['Everything was sent', 'If Google refuses something, it shows here with the reason.'],
  done: ['Nothing yet', 'What was sent or rejected shows here.']
};

/** The approval queue: everything prepared for Google, one at a time, the way it will look, with the decision under it. */
export default function GmbQueue({ b, state }) {
  const data = state.data;
  const live = useLive(b.id);
  const [params, setParams] = useSearchParams();
  const [kind, setKind] = useState('all');
  const [edits, setEdits] = useState({}); // by item, so an edit is still there after a look at another item or a reload
  const [message, setMessage] = useState(null);
  const [writing, setWriting] = useState(false);
  const [several, setSeveral] = useState(false);
  const [work, setWork] = useState({}); // by item: the picture being made for it, or why it was not. It goes on while another item is open
  const [busy, error, run, setError] = useAction();
  const [creating, createError, runCreate, setCreateError] = useAction();
  const top = useRef(null);
  const opened = useRef(null); // the item a person opened: any other got on the screen by itself
  const shown = useRef(null); // the item on the screen: new ones may arrive above it, but it stays until a person moves on
  const writingNow = useRef(false);
  writingNow.current = writing;
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  const latest = useRef(setParams);
  latest.current = setParams;
  const reload = () => state.reload(true);

  // Something was written, approved or sent, here or anywhere else: the list is read again.
  const mark = live.data && JSON.stringify([live.data.counts, live.data.run?.state, live.data.run?.now, live.data.run?.stage?.text, live.data.feed[0]?.id]);
  const before = useRef(null);
  useEffect(() => { if (mark && before.current && before.current !== mark) reload(); if (mark) before.current = mark; }, [mark]); // eslint-disable-line react-hooks/exhaustive-deps

  const drawingNow = Boolean(data?.inbox.some(x => x.drawing));
  useEffect(() => { if (!drawingNow) return undefined; const t = setInterval(reload, 5000); return () => clearInterval(t); }, [drawingNow]); // eslint-disable-line react-hooks/exhaustive-deps

  const lists = useMemo(() => (data ? { waiting: data.inbox, approved: [...(data.checking || []), ...data.scheduled], failed: data.failed, done: data.recent } : null), [data]);
  if (!lists) return state.error ? <ErrorNote>{state.error.message}</ErrorNote> : <SkPage header={false} />;

  const id = Number(params.get('item')) || null;
  const view = VIEWS.includes(params.get('show')) ? params.get('show') : (id && VIEWS.find(v => lists[v].some(x => x.id === id))) || 'waiting';
  const go = (patch, push = false) => here.current && latest.current(p => { const n = new URLSearchParams(p); Object.entries(patch).forEach(([k, v]) => (v == null ? n.delete(k) : n.set(k, v))); return n; }, { replace: !push });
  const kinds = Object.keys(MANY).filter(k => lists[view].some(x => x.kind === k));
  const chosen = kinds.length > 1 && kinds.includes(kind) ? kind : 'all';
  const rows = lists[view].filter(x => chosen === 'all' || x.kind === chosen);
  const picked = rows.find(x => x.id === id); // on a phone the list shows until one is picked; on a wide screen the first is open already
  const it = picked || rows.find(x => x.id === shown.current) || rows[0];
  const n = rows.indexOf(it);
  shown.current = it?.id ?? null;
  const routine = view === 'waiting' ? rows.filter(x => x.risk === 'low' && !x.drawing && !x.needs_picture && !work[x.id]?.key && edits[x.id]?.text === undefined && edits[x.id]?.at === undefined).slice(0, 40) : [];
  const bare = view === 'waiting' ? rows.filter(x => x.needs_picture && !work[x.id]?.key && edits[x.id]?.text === undefined) : []; // posts still without a picture of their own
  const onEdit = (key, patch) => setEdits(e => ({ ...e, [key]: { ...e[key], ...patch } }));
  const toTop = () => window.requestAnimationFrame(() => { // on a phone the item takes the place of the list; on a wide screen only when the top is out of sight
    if (top.current && (window.innerWidth < 1024 || top.current.getBoundingClientRect().top < 70)) top.current.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });
  const pick = (next, push = true) => { opened.current = next; setMessage(null); setError(''); go({ item: next, show: view }, push); if (window.innerWidth < 1024) toTop(); };

  const picture = async (x, key, file, words, extra) => {
    const set = (v) => setWork(w => ({ ...w, [x.id]: v }));
    set({ key });
    try {
      if (key === 'check') { await api(`/businesses/${b.id}/autopilot/items/${x.id}/check-picture`, { method: 'POST', body: {}, timeout: 120000 }); await reload(); set(undefined); return true; }
      if (words || extra) { await api(`/businesses/${b.id}/autopilot/items/${x.id}`, { method: 'PATCH', body: { ...(words ? { text: words } : {}), ...(extra || {}) } }); if (words) onEdit(x.id, { text: undefined }); } // the picture is made for the text as it is now
      if (key === 'save') { await reload(); set(undefined); return true; }
      const body = key === 'site' ? { website_url: file } : key === 'draw' ? { draw: true } : file ? { image_url: await uploadPhoto(b.id, file), write_text: key === 'write' } : {};
      await api(`/businesses/${b.id}/posts/${x.post_id}/picture`, { method: 'POST', body, timeout: 240000 });
      await reload();
      if (key === 'write') onEdit(x.id, { text: undefined }); // the text was written again
      set(undefined);
      return true;
    } catch (e) { set({ error: e.message }); return false; }
  };
  const pictures = async () => { // one after another: when one cannot be made, the others would fail for the same reason
    setError('');
    const todo = bare;
    for (let i = 0; i < todo.length && here.current; i += 1) {
      if (!await picture(todo[i], 'make')) { setError(`The picture for "${nameOf(todo[i])}" could not be made, so the rest were not tried. Open that post for the reason.`); return; }
    }
    if (here.current) setMessage({ text: 'The pictures are made. Check each post, then approve it for its day.' });
  };
  const making = Object.values(work).some(w => w?.key === 'make');

  /** Refused: another window was first, or something is missing. An item that has moved on takes its own error line with it, so the reason is said above the list. */
  const refused = async (x, why) => {
    const fresh = await api(`/businesses/${b.id}/autopilot`, { quiet: true }).catch(() => null);
    if (!fresh) return;
    state.setData(fresh);
    if (![...fresh.inbox, ...fresh.scheduled, ...fresh.failed].some(r => r.id === x.id && r.status === x.status)) setError(`${nameOf(x)}: ${why}`);
  };

  const done = async (r, told) => {
    opened.current = null;
    const next = rows[n + 1] || rows[n - 1];
    const stayed = shown.current === r.id; // a person who opened another item meanwhile is not moved
    await reload();
    if (r.status === 'failed') { // the item, with its reason and "Try again", is in the other list now
      setMessage(null); setError(`${nameOf(r)} was not sent. ${r.result?.error || ''}`);
      if (stayed) { go({ show: 'failed', item: r.id }); toTop(); }
      return;
    }
    setError('');
    setEdits(e => ({ ...e, [r.id]: undefined }));
    setMessage({ text: told, undo: r.status === 'scheduled' ? r.id : null });
    if (!stayed) return;
    if (r.status !== 'pending') shown.current = next?.id ?? null;
    go(r.status === 'pending' ? { show: 'waiting', item: r.id } : { show: view, item: picked && next ? next.id : null }); // taken back: it stays open, where it can be changed
    toTop();
  };
  const create = (body) => runCreate('post', async () => {
    const r = await api(`/businesses/${b.id}/posts/from-idea`, { method: 'POST', body, timeout: 240000 });
    await reload();
    setError(r.note || '');
    if (!writingNow.current) { setMessage({ text: 'The post you asked for is written. It is in the list.' }); return; }
    setWriting(false); setKind('all'); setMessage({ text: 'The post is written. Check it below.' });
    go({ show: 'waiting', item: r.task_id }); toTop();
  });
  const undo = () => run('undo', async () => { const back = message.undo; await api(`/businesses/${b.id}/autopilot/items/${back}/unschedule`, { method: 'POST', body: {} }); setMessage({ text: 'Taken back. It waits for your approval again.' }); await reload(); go({ show: 'waiting', item: back }); });
  const approveRoutine = () => run('all', async () => {
    const r = await api(`/businesses/${b.id}/autopilot/approve-low-risk`, { method: 'POST', body: { ids: routine.map(x => x.id) }, timeout: 180000 });
    await reload(); setSeveral(false);
    go({ item: null, show: view });
    setMessage({ text: `${r.approved.length} approved.` });
    if (r.errors.length) setError(`${r.errors.length} could not be approved. ${r.errors[0].error}`);
  });

  return (
    <div className="min-w-0 space-y-4" ref={top} style={{ scrollMarginTop: 84 }}>
      <PageTools><Button size="sm" variant="primary" icon={Plus} onClick={() => { setCreateError(''); setWriting(true); }}>Create a post</Button></PageTools>
      <div className={`flex-wrap items-center gap-x-4 gap-y-3 ${picked ? 'hidden lg:flex' : 'flex'}`}>
        <Segmented label="Show" value={view} onChange={(v) => { setKind('all'); setMessage(null); setError(''); go({ show: v, item: null }); }} options={[
          { id: 'waiting', label: 'Waiting', icon: false, count: lists.waiting.length }, { id: 'approved', label: 'Approved', icon: false, count: lists.approved.length },
          { id: 'failed', label: 'Not sent', icon: false, count: lists.failed.length, tone: lists.failed.length ? 'red' : undefined }, { id: 'done', label: 'Done', icon: false }]} />
        {kinds.length > 1 && <div role="group" aria-label="Kind" className="flex flex-wrap gap-1.5">{['all', ...kinds].map(k => <button key={k} type="button" aria-pressed={chosen === k} onClick={() => { setKind(k); go({ item: null, show: view }); }} className={`h-8 rounded-full px-3 text-12.5 font-semibold cursor-pointer ring-1 ${chosen === k ? 'bg-indigo-50 text-indigo-700 ring-indigo-300' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-50'}`}>{k === 'all' ? 'All' : MANY[k]}</button>)}</div>}
        {bare.length > 1 && <Button size="sm" icon={Sparkles} className="lg:ml-auto" disabled={making} onClick={pictures}>Create {bare.length} missing pictures</Button>}
        {routine.length > 1 && <Button size="sm" icon={CheckCheck} className={bare.length > 1 ? '' : 'lg:ml-auto'} onClick={() => { setError(''); setSeveral(true); }}>Approve {routine.length} routine items</Button>}
      </div>
      {message && <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-emerald-50 px-3.5 py-2.5 text-13.5 font-semibold text-emerald-900 ring-1 ring-emerald-200"><CheckCircle2 size={17} aria-hidden="true" className="shrink-0 text-emerald-600" /><span className="min-w-0 flex-1 basis-48">{message.text}</span>{message.undo && <button type="button" disabled={busy === 'undo'} onClick={undo} className="font-semibold text-emerald-900 underline cursor-pointer">Take it back</button>}<button type="button" aria-label="Close this message" onClick={() => setMessage(null)} className="rounded p-1 hover:bg-emerald-100 cursor-pointer"><X size={15} aria-hidden="true" /></button></div>}
      {creating && !writing && <p role="status" className="flex items-center gap-2 rounded-lg bg-indigo-50 px-3.5 py-2.5 text-13.5 font-semibold text-indigo-900 ring-1 ring-indigo-200"><Loader2 size={16} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />Writing the post you asked for and its picture. This takes about a minute.</p>}
      {!data.linked && <p className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-amber-50 px-3.5 py-2.5 text-13.5 text-amber-900 ring-1 ring-amber-200"><span className="min-w-0 flex-1 basis-60">This profile is not connected to Google, so nothing can be sent.</span><Link to="/gmb-profile/settings" className={link}>Connect Google</Link></p>}
      {!several && <ErrorNote>{error || (createError && !writing && `The post was not written. ${createError}`) || (state.error && 'The list could not be read again just now, so it may be out of date.')}</ErrorNote>}
      {!it ? (
        <section className="flex flex-col items-center rounded-xl bg-white px-6 py-14 text-center ring-1 ring-slate-200">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><CheckCircle2 size={24} aria-hidden="true" /></span>
          <h2 className="mt-3 text-18 font-bold text-slate-900">{EMPTY[view][0]}</h2>
          <p className="mt-1 max-w-md text-13.5 text-slate-700">{EMPTY[view][1] || (data.settings.enabled ? `New posts, replies and profile changes appear here by themselves.${data.next_run && !past(data.next_run) ? ` The next run is ${at(data.next_run)}.` : ''}` : 'Automation is off, so nothing new is written.')}</p>
          {view === 'waiting' && !data.settings.enabled && <Link to="?tab=settings" className={`mt-3 ${link}`}>Open the settings</Link>}
        </section>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
          <div className={`min-w-0 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 lg:sticky lg:top-[86px] ${picked ? 'hidden lg:block' : ''}`}>
            <ul aria-label="Items" className="divide-y divide-slate-100 lg:max-h-[calc(100vh-110px)] lg:overflow-y-auto">{rows.map(x => <Row key={x.id} it={x} on={x === it} edited={Object.values(changed(x, edits[x.id])).includes(true)} making={Boolean(work[x.id]?.key)} onPick={(x2) => pick(x2)} />)}</ul>
          </div>
          <div className={`min-w-0 ${picked ? '' : 'hidden lg:block'}`}>
            <Detail key={`${it.id}:${it.status}`} b={b} it={it} n={n} of={rows.length} data={data} edit={edits[it.id] || {}} work={work[it.id]} settled={opened.current === it.id} onEdit={(patch) => onEdit(it.id, patch)} onPicture={(key, file, extra) => picture(it, key, file, ['make', 'draw', 'site', 'save'].includes(key) && changed(it, edits[it.id]).text && edits[it.id].text.trim() ? edits[it.id].text : null, extra)} onStep={(d) => pick(rows[n + d].id, false)} onBack={() => go({ item: null })} onDone={done} onRefused={refused} onReload={reload} />
          </div>
        </div>)}

      <Modal open={writing} title="Create a post" onClose={() => setWriting(false)}><PostCreator business={b} busy={Boolean(creating)} error={createError} onCreate={create} /></Modal>
      <Modal open={several} title={`Approve ${routine.length} routine items?`} onClose={() => setSeveral(false)} footer={<><Button onClick={() => setSeveral(false)}>Not now</Button><Button variant="primary" icon={CheckCheck} busy={busy === 'all'} onClick={approveRoutine}>Approve {routine.length}</Button></>}>
        <ul className="max-h-[50vh] divide-y divide-slate-100 overflow-y-auto">{routine.map(x => <li key={x.id} className="flex items-start justify-between gap-4 py-2 text-13"><span className="min-w-0"><span className="block break-words font-semibold text-slate-900">{nameOf(x)}</span>{x.kind === 'review_reply' && <span className="line-clamp-2 break-words text-slate-600">{x.text}</span>}</span><span className="shrink-0 text-slate-700">{TIMED.includes(x.kind) ? !x.publish_at || past(x.publish_at) ? 'Next free day' : at(x.publish_at) : x.kind === 'review_reply' ? 'Sent now' : 'Followed now'}</span></li>)}</ul>
        <p className="mt-3 text-13 text-slate-700">Items that need careful reading are not in this list.</p>
        <ErrorNote>{error}</ErrorNote>
      </Modal>
    </div>);
}
