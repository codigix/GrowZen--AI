import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Angry, Check, ClipboardCheck, Clock, Copy, Frown, Gem, Heart, Hourglass, Languages, Laugh, Link2Off, LoaderCircle, MapPin, Meh, MessageCircle, MessageCircleHeart,
  MessageCircleQuestion, PartyPopper, PenLine, PhoneOff, RefreshCw, Ruler, Send, Shirt, Smile, Sparkles, Star, ThumbsDown, Timer, Users, UserX, Wallet, Zap,
} from 'lucide-react';

/* The page a customer opens from the link or QR code. Two taps: the stars, then copy and post on Google. The words are written as soon as the stars are picked,
   and a tap on what they used or liked is worked into them. No sign-in. Every picture on it is a Lucide icon, never an emoji.
   Every star rating takes the same path to Google: nobody is filtered out, nothing is offered for a review, and no star is chosen for the customer. */

const MOODS = [
  { Icon: MessageCircleHeart, word: '', ink: 'text-indigo-600', bg: 'bg-indigo-50', ring: 'ring-indigo-50/60' },
  { Icon: Angry, word: 'Oh no!', tone: 'bad', ink: 'text-rose-500', bg: 'bg-rose-50', ring: 'ring-rose-50/60' },
  { Icon: Frown, word: 'Not great', tone: 'bad', ink: 'text-amber-700', bg: 'bg-amber-50', ring: 'ring-amber-50/60' },
  { Icon: Meh, word: 'It was okay', tone: 'mid', ink: 'text-amber-600', bg: 'bg-amber-50', ring: 'ring-amber-50/60' },
  { Icon: Smile, word: 'Really good!', tone: 'good', ink: 'text-emerald-600', bg: 'bg-emerald-50', ring: 'ring-emerald-50/60' },
  { Icon: Laugh, word: 'Loved it!', tone: 'good', ink: 'text-fuchsia-600', bg: 'bg-fuchsia-50', ring: 'ring-fuchsia-50/60' },
];
const STEPS = [[Star, 'Tap your stars'], [Copy, 'Copy your review'], [Send, 'Paste it on Google']];
const ROW = { good: 'I liked', mid: 'I noticed', bad: 'Went wrong' };
const TAGS = {
  good: [[Users, 'Friendly team'], [Zap, 'Quick service'], [Gem, 'Great quality'], [Wallet, 'Fair price'], [Clock, 'On time'], [MessageCircle, 'Explained well']],
  mid: [[Users, 'Friendly team'], [Gem, 'Good quality'], [Hourglass, 'Slow service'], [Wallet, 'Price was high'], [Clock, 'There was a delay'], [MessageCircleQuestion, 'Not explained well']],
  bad: [[Hourglass, 'Slow service'], [Wallet, 'Too costly'], [UserX, 'Staff behaviour'], [ThumbsDown, 'Poor quality'], [Clock, 'There was a delay'], [PhoneOff, 'Hard to reach']],
};
const CLOTHES = {
  good: [[Shirt, 'Lovely collection'], [Ruler, 'Perfect fit'], [Sparkles, 'Clean and neat']],
  mid: [[Shirt, 'Needs more choice'], [Ruler, 'Fitting was average']],
  bad: [[Shirt, 'Very few choices'], [Ruler, 'Poor fitting']],
};
const LANGUAGE_NAMES = { English: 'English', Hindi: 'हिन्दी', Marathi: 'मराठी' };
const OFFLINE = 'Please check your internet and try again.';
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400';

const CSS = `
@keyframes rl-in{from{opacity:0;transform:translateX(18px)}to{opacity:1;transform:none}}
@keyframes rl-pop{0%{transform:scale(.6)}60%{transform:scale(1.15)}100%{transform:scale(1)}}
@keyframes rl-bump{0%{transform:scale(.92)}60%{transform:scale(1.07)}100%{transform:scale(1)}}
@keyframes rl-write{0%,100%{transform:rotate(-8deg) translateX(-8px)}50%{transform:rotate(8deg) translateX(8px)}}
@keyframes rl-dot{0%,80%,100%{transform:scale(.6);opacity:.35}40%{transform:scale(1);opacity:1}}
@keyframes rl-float{0%,100%{transform:translate(0,0)}50%{transform:translate(20px,16px)}}
@keyframes rl-fall{from{transform:translate3d(0,-14px,0) rotate(0)}to{transform:translate3d(var(--dx),102vh,0) rotate(var(--r))}}
.rl-in{animation:rl-in .35s ease both}.rl-pop{animation:rl-pop .4s ease both}.rl-bump{animation:rl-bump .3s ease both}
.rl-write{animation:rl-write .9s ease-in-out infinite}.rl-dot{animation:rl-dot 1.1s ease-in-out infinite}.rl-blob{animation:rl-float 9s ease-in-out infinite}
.rl-row{display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;padding:3px 1px}.rl-row::-webkit-scrollbar{display:none}
@media (min-height:720px){.rl-all{flex-wrap:wrap;overflow:visible}}
@media (min-width:768px){.rl-row{flex-wrap:wrap;overflow-x:hidden;overflow-y:auto;max-height:132px}}
@media (min-width:768px) and (max-height:700px){.rl-screen{padding-top:16px!important}.rl-foot{padding-bottom:16px!important}.rl-chip{min-height:32px!important}.rl-box textarea{font-size:14px!important;line-height:24px!important}}
@media (max-height:520px){.rl{padding:8px!important}.rl-face{width:52px!important;height:52px!important}.rl-face svg{width:28px;height:28px}.rl-box{min-height:76px!important}.rl-extra{display:none!important}}
@media (prefers-reduced-motion:reduce){.rl *{animation:none!important;transition:none!important}.rl-confetti{display:none}}
`;

export function PublicReviewPage({ token }) {
  const api = `${import.meta.env.VITE_API_URL || '/api/v1'}/public/review/${encodeURIComponent(token)}`;
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState('stars');
  const [rating, setRating] = useState(0); // none is preselected: the customer chooses
  const [hover, setHover] = useState(0);
  const [used, setUsed] = useState([]);
  const [tags, setTags] = useState([]);
  const [language, setLanguage] = useState('English');
  const [text, setText] = useState('');
  const [writing, setWriting] = useState(false); // waiting for the server
  const [typing, setTyping] = useState(false); // the words are appearing
  const [edited, setEdited] = useState(false); // the customer typed: their words are not replaced unasked
  const [problem, setProblem] = useState('');
  const [copied, setCopied] = useState(false);
  const [party, setParty] = useState(0);
  const whole = useRef(''), asked = useRef(''), turn = useRef(0), typer = useRef(null), onward = useRef(null);

  useEffect(() => {
    document.title = 'Share your experience';
    fetch(api)
      .then(async r => { if (!r.ok) throw new Error(r.status === 404 ? 'This review link is not valid.' : 'This page is not available just now. Please open the link again in a minute.'); return r.json(); })
      .then(x => { setInfo(x); document.title = `Review ${x.name}`; })
      .catch(e => setError(e instanceof TypeError ? OFFLINE : e.message));
    return () => { clearInterval(typer.current); clearTimeout(onward.current); };
  }, [api]);

  const body = JSON.stringify({ rating, services: used, notes: tags.join(', ').slice(0, 300), language });
  const stale = step === 'review' && body !== asked.current; // what is picked on the screen is not in the words yet

  const show = (words) => { clearInterval(typer.current); setTyping(false); setText(words); };
  const typeOut = (words) => {
    whole.current = words;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { show(words); return; }
    let n = 0;
    clearInterval(typer.current); setText(''); setTyping(true);
    typer.current = setInterval(() => { n += 5; if (n >= words.length) show(words); else setText(words.slice(0, n)); }, 16);
  };
  const write = async () => {
    const mine = ++turn.current; // only the answer to the newest picks is shown
    asked.current = body;
    setWriting(true); setEdited(false); setProblem(''); setCopied(false);
    try {
      const r = await fetch(`${api}/suggest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      const j = await r.json().catch(() => ({}));
      if (mine !== turn.current) return;
      if (!r.ok) throw new Error(typeof j.detail === 'string' ? j.detail : 'Could not write it just now.');
      typeOut(j.text);
    } catch (e) {
      if (mine !== turn.current) return;
      setProblem(e instanceof TypeError ? OFFLINE : e.message);
    } finally { if (mine === turn.current) setWriting(false); }
  };

  // Written as soon as the screen opens. After a tap on a pick it waits a moment, so that several taps make one request.
  useEffect(() => {
    if (!stale || edited) return undefined;
    const timer = setTimeout(write, asked.current ? 1200 : 0);
    return () => clearTimeout(timer);
  }, [body, step, edited]);

  if (error) return <Stage><Notice Icon={Link2Off} title="Link not available">{error}</Notice></Stage>;
  if (!info) return <Stage><Notice Icon={LoaderCircle} spin title="One moment…" /></Stage>;

  const mood = MOODS[rating];
  const face = MOODS[hover || rating];
  const tone = mood.tone || 'good';
  const choices = [...(/dress|cloth|wear|costume|boutique|fashion|saree|lehenga|sherwani|bridal/i.test(`${info.category} ${info.name}`) ? CLOTHES[tone] : []), ...TAGS[tone]];
  const toggle = (set, value, max) => { setCopied(false); set(list => (list.includes(value) ? list.filter(x => x !== value) : [...list, value].slice(0, max))); };

  const pick = (n) => {
    navigator.vibrate?.(15);
    if (n !== rating) {
      if (MOODS[n].tone !== mood.tone) setTags([]); // praise picked for 5 stars makes no sense for 1
      setRating(n); setEdited(false); setCopied(false);
    }
    clearTimeout(onward.current);
    if (step === 'stars') onward.current = setTimeout(() => setStep('review'), 700); // long enough to see the face react
  };
  const copy = () => {
    const words = text.trim();
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(words).catch(() => copyByHand(words)); else copyByHand(words);
    setCopied(true); navigator.vibrate?.([20, 40, 20]);
    if (tone !== 'bad') setParty(p => p + 1); // no paper falls on someone who had a bad visit
  };
  const busy = writing || (stale && !edited);
  const ready = !!text.trim() && !busy && !typing;
  const postCls = `flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-fuchsia-500 text-16 font-bold text-white no-underline shadow-lg shadow-indigo-200 transition hover:brightness-110 active:scale-[.98] ${FOCUS} ${ready ? 'cursor-pointer' : 'pointer-events-none opacity-50'}`;
  const PostIcon = busy ? LoaderCircle : copied ? ClipboardCheck : Copy;
  const postLabel = <><PostIcon size={19} className={busy ? 'animate-spin' : ''} />{busy ? 'Writing…' : copied ? (info.google_url ? 'Copied! Open Google again' : 'Copied!') : (info.google_url ? 'Copy & post on Google' : 'Copy my review')}</>;
  const at = step === 'stars' ? 0 : copied ? 2 : 1;

  return (
    <Stage>
      <div className="relative flex h-full w-full max-w-md flex-col overflow-hidden rounded-[24px] bg-white shadow-2xl ring-1 ring-slate-200/70 md:max-h-[660px] md:max-w-[940px] md:flex-row">
        <aside className="relative hidden w-[290px] shrink-0 flex-col justify-between gap-5 overflow-hidden bg-gradient-to-br from-indigo-800 via-indigo-600 to-fuchsia-500 p-7 text-white md:flex">
          <span aria-hidden="true" className="absolute -right-16 -top-16 h-44 w-44 rounded-full bg-white/10" />
          <span aria-hidden="true" className="absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-white/10" />
          <div className="relative">
            <Logo info={info} api={api} big />
            <h1 className="mt-4 text-24 font-bold leading-tight">{info.name}</h1>
            {info.category && <p className="mt-1.5 text-14 text-white/85">{info.category}</p>}
            {info.place && <p className="mt-2 flex items-center gap-1.5 text-13 text-white/75"><MapPin size={14} className="shrink-0" />{info.place}</p>}
          </div>
          <ol className="rl-extra relative">
            {STEPS.map(([Icon, label], i) => (
              <li key={label} className="relative flex items-center gap-3 pb-5 last:pb-0" aria-current={i === at ? 'step' : undefined}>
                {i < STEPS.length - 1 && <span aria-hidden="true" className={`absolute left-[17px] top-9 h-5 w-0.5 ${i < at ? 'bg-white' : 'bg-white/25'}`} />}
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors ${i < at ? 'bg-white text-indigo-700' : i === at ? 'bg-white/25 ring-2 ring-white' : 'bg-white/10 text-white/70'}`}>{i < at ? <Check size={17} /> : <Icon size={17} />}</span>
                <span className={`text-14 ${i === at ? 'font-semibold' : 'text-white/75'}`}>{label}</span>
              </li>
            ))}
          </ol>
          <p className="rl-extra relative flex items-center gap-2 text-12.5 text-white/75"><Timer size={15} />Takes less than a minute</p>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-3 border-b border-slate-100 px-4 py-2.5 md:hidden">
            <Logo info={info} api={api} />
            <div className="min-w-0">
              <h1 className="truncate text-16 font-bold text-slate-900">{info.name}</h1>
              <p className="truncate text-12 text-slate-500">{[info.category, info.place].filter(Boolean).join(' · ')}</p>
            </div>
          </header>

          <div key={step} className="rl-in rl-screen flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3 md:px-8 md:pt-6">
            {step === 'stars' ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div key={hover || rating} className={`rl-pop rl-face grid h-24 w-24 shrink-0 place-items-center rounded-full ring-[10px] ${face.bg} ${face.ring} ${face.ink}`} aria-hidden="true">
                  <face.Icon size={50} strokeWidth={1.5} />
                </div>
                <h2 className="mt-6 text-26 font-bold text-slate-900 md:text-32">How was your visit?</h2>
                <p className="mt-1 text-14 text-slate-500">Tap a star and your review is written for you.</p>
                <div className="mt-5" onMouseLeave={() => setHover(0)}>
                  <Stars value={rating} shown={hover || rating} onHover={setHover} onPick={pick} big />
                  <div className="mt-1 flex justify-between px-2 text-12 text-slate-400"><span>Poor</span><span>Excellent</span></div>
                </div>
                <p className={`mt-2 min-h-[24px] text-16 font-semibold ${face.ink}`} aria-live="polite">{face.word}</p>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col gap-3">
                <div className="flex items-center justify-center gap-3 md:justify-between">
                  <div className="flex items-center gap-3">
                    <span key={rating} className={`rl-pop grid h-10 w-10 shrink-0 place-items-center rounded-full ${mood.bg} ${mood.ink}`} aria-hidden="true"><mood.Icon size={22} strokeWidth={1.8} /></span>
                    <div className="hidden md:block">
                      <h2 className="text-18 font-bold leading-tight text-slate-900">Your review</h2>
                      <p className={`text-13 font-semibold ${mood.ink}`}>{mood.word}</p>
                    </div>
                  </div>
                  <Stars value={rating} shown={rating} onPick={pick} />
                </div>

                <div className="rl-box relative flex min-h-[130px] flex-1 flex-col">
                  {!text && busy ? (
                    <div className="flex flex-1 flex-col items-center justify-center rounded-[16px] bg-slate-50 ring-1 ring-slate-200" role="status">
                      <PenLine size={34} strokeWidth={1.6} className="rl-write text-indigo-600" aria-hidden="true" />
                      <div className="mt-3 flex gap-1.5" aria-hidden="true">{[0, 1, 2].map(i => <span key={i} className="rl-dot h-2 w-2 rounded-full bg-indigo-500" style={{ animationDelay: `${i * 0.15}s` }} />)}</div>
                      <p className="mt-2 text-13 text-slate-500">Writing your review…</p>
                    </div>
                  ) : (
                    <textarea value={text} readOnly={writing} onChange={e => { show(e.target.value.slice(0, 1000)); setEdited(true); setCopied(false); setProblem(''); }} onFocus={() => { if (typing) show(whole.current); }} aria-label="Your review" placeholder="Write a few words about your visit…" className={`w-full flex-1 resize-none rounded-[16px] border-0 bg-slate-50 p-4 text-14 leading-6 text-slate-800 ring-1 ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400 md:text-15 md:leading-[26px] ${busy ? 'opacity-50' : ''}`} />
                  )}
                  {text && busy && <span className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-3 py-1 text-12 font-semibold text-white shadow" role="status"><LoaderCircle size={13} className="animate-spin" />Updating…</span>}
                </div>
                {problem && <p className="text-13 text-red-600" role="alert">{problem}</p>}

                {info.services.length > 0 && (
                  <Picks label="I used" all>
                    {info.services.map(s => <Chip key={s} on={used.includes(s)} onClick={() => toggle(setUsed, s, 5)}>{s}</Chip>)}
                  </Picks>
                )}
                <Picks label={ROW[tone]}>
                  {choices.map(([Icon, t]) => <Chip key={t} Icon={Icon} on={tags.includes(t)} onClick={() => toggle(setTags, t, 6)}>{t}</Chip>)}
                </Picks>
              </div>
            )}
          </div>

          <footer className="rl-foot px-4 pb-3 md:px-8 md:pb-6">
            {step === 'stars' ? (
              <p className="flex h-12 items-center justify-center gap-2 text-center text-13 text-slate-400">Your honest answer helps other people<Heart size={14} className="shrink-0 fill-fuchsia-400 text-fuchsia-400" aria-hidden="true" /></p>
            ) : (
              <>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Languages size={16} className="hidden shrink-0 text-slate-400 sm:block" aria-hidden="true" />
                    <div className="flex rounded-full bg-slate-100 p-0.5" role="group" aria-label="Language">
                      {info.languages.map(l => <button key={l} type="button" onClick={() => { setLanguage(l); setEdited(false); setCopied(false); }} aria-pressed={language === l} className={`h-8 cursor-pointer rounded-full px-2.5 text-13 ${FOCUS} ${language === l ? 'bg-white font-semibold text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{LANGUAGE_NAMES[l] || l}</button>)}
                    </div>
                  </div>
                  <button type="button" onClick={write} disabled={writing} className={`inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3 text-13 font-semibold text-indigo-600 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-50 disabled:opacity-50 ${FOCUS}`}><RefreshCw size={14} className={writing ? 'animate-spin' : ''} />{edited && stale ? 'Add my picks' : 'New words'}</button>
                </div>
                {info.google_url
                  ? <a href={info.google_url} target="_blank" rel="noopener noreferrer" onClick={copy} aria-disabled={!ready} tabIndex={ready ? 0 : -1} className={postCls}>{postLabel}</a>
                  : <button type="button" onClick={copy} disabled={!ready} className={postCls}>{postLabel}</button>}
                {/* the same room before and after copying, so nothing on the screen moves */}
                <div className="mt-2 flex min-h-[32px] items-center justify-center text-center" aria-live="polite">
                  {copied ? (
                    <p className="rl-bump flex w-full items-center justify-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-13 font-medium text-emerald-800">
                      {tone === 'bad' ? <ClipboardCheck size={16} className="shrink-0" aria-hidden="true" /> : <PartyPopper size={16} className="shrink-0" aria-hidden="true" />}
                      <span>{info.google_url ? <>On Google: pick {rating} <Star size={13} className="-mt-0.5 inline fill-amber-400 text-amber-500" aria-label="stars" />, paste, then <b>Post</b></> : <>Search {info.name} on Google Maps and tap “Write a review”</>}</span>
                    </p>
                  ) : <p className="rl-extra text-11 text-slate-400">You can change the words. You post it yourself on Google.</p>}
                </div>
              </>
            )}
          </footer>
        </div>
      </div>
      <Confetti run={party} />
    </Stage>
  );
}

// A copy on a plain http address (a PC on the local network) has no clipboard API: the old way still works there.
function copyByHand(words) {
  const box = document.createElement('textarea');
  box.value = words; box.setAttribute('readonly', ''); box.style.position = 'fixed'; box.style.opacity = '0';
  document.body.appendChild(box); box.select();
  try { document.execCommand('copy'); } catch { /* the words stay on the screen to copy by hand */ }
  box.remove();
}

// The whole screen, nothing to scroll: the card inside takes the height that is there.
function Stage({ children }) {
  return (
    <div className="rl relative flex h-screen items-center justify-center overflow-hidden bg-gradient-to-br from-indigo-100 via-slate-50 to-fuchsia-100 p-2.5 md:p-6" style={{ height: '100dvh' }}>
      <style>{CSS}</style>
      <div aria-hidden="true" className="rl-blob absolute -left-24 -top-24 h-72 w-72 rounded-full bg-indigo-300/40 blur-3xl" />
      <div aria-hidden="true" className="rl-blob absolute -bottom-24 -right-16 h-80 w-80 rounded-full bg-fuchsia-300/40 blur-3xl" />
      {children}
    </div>
  );
}

function Notice({ Icon, spin, title, children }) {
  return (
    <div className="relative w-full max-w-sm rounded-[22px] bg-white p-8 text-center shadow-xl">
      <Icon size={44} strokeWidth={1.5} className={`mx-auto text-indigo-500 ${spin ? 'animate-spin' : ''}`} aria-hidden="true" />
      <div className="mt-3 text-18 font-bold text-slate-900">{title}</div>
      {children && <p className="mt-2 text-14 text-slate-500">{children}</p>}
    </div>
  );
}

// The logo from the business's website; else the listing's picture; else its first letter.
function Logo({ info, api, big }) {
  const [failed, setFailed] = useState(0);
  // a website's logo is often wide and is shown whole; a listing's picture fills a square
  const pictures = [info.site && { src: `${api}/logo`, cls: `object-contain ${big ? 'h-28 w-36 p-2' : 'h-12 w-14 p-1'}` }, info.logo && { src: info.logo, cls: `object-cover ${big ? 'h-24 w-24' : 'h-11 w-11'}` }].filter(Boolean);
  const picture = pictures[failed];
  const tile = 'shrink-0 rounded-[18px] bg-white shadow-lg ring-1 ring-black/5';
  return picture
    ? <img key={picture.src} src={picture.src} alt="" onError={() => setFailed(n => n + 1)} className={`${picture.cls} ${tile}`} />
    : <div className={`${big ? 'h-24 w-24 text-32' : 'h-11 w-11 text-18'} ${tile} grid place-items-center font-bold text-indigo-700`}>{info.name.charAt(0).toUpperCase()}</div>;
}

// Five stars to tap: large on the first screen, small above the words to change the rating there.
function Stars({ value, shown, onHover, onPick, big }) {
  return (
    <div className={`flex justify-center ${big ? 'gap-1 md:gap-2' : 'gap-0'}`} role="group" aria-label="Your rating">
      {[1, 2, 3, 4, 5].map(n => (
        <button key={n} type="button" onMouseEnter={onHover && (() => onHover(n))} onClick={() => onPick(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} aria-pressed={value === n} className={`cursor-pointer rounded-full transition-transform hover:scale-125 active:scale-90 ${FOCUS} ${big ? 'p-1' : 'p-0.5'}`}>
          <Star strokeWidth={1.5} className={`${big ? 'h-11 w-11 md:h-14 md:w-14' : 'h-7 w-7'} ${n <= shown ? 'fill-amber-400 text-amber-500' : 'fill-slate-100 text-slate-300'} ${big && n <= value ? 'rl-pop' : ''}`} />
        </button>
      ))}
    </div>
  );
}

// Things to tap. A wide screen names the row on the left and wraps them; a phone swipes one line sideways (a tall one shows every service, `all`).
function Picks({ label, all, children }) {
  return (
    <div className="flex shrink-0 items-start gap-2">
      <span className="hidden w-[68px] shrink-0 pt-[13px] text-11 font-semibold uppercase leading-tight tracking-wide text-slate-400 md:block">{label}</span>
      <div className={`rl-row min-w-0 flex-1 ${all ? 'rl-all' : ''}`} onWheel={e => { e.currentTarget.scrollLeft += e.deltaY; }}>
        <span className="shrink-0 pr-0.5 text-12 font-semibold text-slate-400 md:hidden">{label}</span>
        {children}
      </div>
    </div>
  );
}

function Chip({ Icon, on, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={`rl-chip inline-flex min-h-[36px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-13 font-medium transition-colors active:scale-95 ${FOCUS} ${on ? 'rl-bump bg-indigo-600 text-white shadow-md shadow-indigo-200' : 'bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-indigo-50 hover:ring-indigo-300'}`}>
      {on ? <Check size={14} aria-hidden="true" /> : Icon && <Icon size={14} className="text-indigo-500" aria-hidden="true" />}
      {children}
    </button>
  );
}

const CONFETTI = ['#6658dd', '#f7b84b', '#1abc9c', '#f1556c', '#43bfe5', '#d946ef'];

// A burst of paper when the words are copied. Only for the eyes.
function Confetti({ run }) {
  const pieces = useMemo(() => Array.from({ length: run ? 90 : 0 }, (_, i) => ({
    left: Math.random() * 100, wait: Math.random() * 0.35, time: 1.8 + Math.random() * 1.4, dx: (Math.random() - 0.5) * 240, turn: 360 + Math.random() * 720, size: 7 + Math.random() * 6, color: CONFETTI[i % CONFETTI.length], round: i % 3 === 0,
  })), [run]);
  return (
    <div key={run} aria-hidden="true" className="rl-confetti pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {pieces.map((p, i) => <span key={i} style={{ position: 'absolute', top: 0, left: `${p.left}%`, width: p.size, height: p.round ? p.size : p.size * 0.45, borderRadius: p.round ? '50%' : 2, background: p.color, '--dx': `${p.dx}px`, '--r': `${p.turn}deg`, animation: `rl-fall ${p.time}s ${p.wait}s cubic-bezier(.25,.6,.6,1) both` }} />)}
    </div>
  );
}
