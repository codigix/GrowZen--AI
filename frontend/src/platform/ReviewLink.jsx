import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Mail, MessageCircle, Facebook, Download, ExternalLink, QrCode, Sparkles, Star, Loader2, RefreshCw, ClipboardCheck } from 'lucide-react';
import { Card, Button, ErrorNote, inputCls } from './SeoUi';
import { api, useApi } from './seoApi';
import Select from '../components/Select';

function useCopy() {
  const [done, setDone] = useState('');
  const copy = async (key, text) => {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); } catch { /* ignore */ } t.remove();
    }
    setDone(key); setTimeout(() => setDone(d => (d === key ? '' : d)), 1800);
  };
  return [done, copy];
}


const rr = (c, x, y, w, h, r) => { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };
const gMark = (c, cx, cy, r) => { // Google "G" in its four colours
  const cols = ['#EA4335', '#FBBC05', '#34A853', '#4285F4']; c.lineWidth = r * 0.34;
  [[-0.2, 0.55], [0.55, 1.0], [1.0, 1.5], [1.5, 2.0]].forEach(([a, z], i) => { c.strokeStyle = cols[i]; c.beginPath(); c.arc(cx, cy, r, (a + 0.0) * Math.PI, (z + 0.0) * Math.PI); c.stroke(); });
  c.fillStyle = '#4285F4'; c.fillRect(cx, cy - r * 0.17, r * 1.0, r * 0.34);
};
const fit = (c, text, max, size, weight) => { let n = size; do { c.font = `${weight} ${n}px Inter, Arial, sans-serif`; n -= 2; } while (c.measureText(text).width > max && n > 18); };

/** The printable "Rate us on Google" card, drawn to a PNG with the same layout as ReviewCard. */
export async function reviewPoster(name, city, qrUrl) {
  const W = 900, H = 1200, c = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d');
  const qr = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = qrUrl; });
  const F = (w, n) => `${w} ${n}px Inter, Arial, sans-serif`;
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  const g = c.createLinearGradient(0, 0, W, 420); g.addColorStop(0, '#312e81'); g.addColorStop(1, '#4f46e5'); c.fillStyle = g; c.fillRect(0, 0, W, 470);
  c.textAlign = 'center'; c.fillStyle = '#fff'; c.beginPath(); c.arc(W / 2, 100, 46, 0, 7); c.fill(); gMark(c, W / 2, 100, 23);
  c.fillStyle = '#fff'; c.font = F(800, 66); c.fillText('Rate us on Google', W / 2, 232);
  c.fillStyle = '#c7d2fe'; c.font = F(500, 28); c.fillText('Your review helps others find us', W / 2, 282);
  c.fillStyle = '#FBBC05'; c.font = '46px Arial'; c.fillText('★ ★ ★ ★ ★', W / 2, 352);
  c.save(); c.shadowColor = 'rgba(15,23,42,.25)'; c.shadowBlur = 40; c.shadowOffsetY = 14; c.fillStyle = '#fff'; rr(c, 200, 390, 500, 500, 36); c.fill(); c.restore();
  c.drawImage(qr, 240, 420, 420, 420);
  gMark(c, 392, 868, 11); c.textAlign = 'left'; c.fillStyle = '#0f172a'; c.font = F(800, 22); c.fillText('SCAN TO REVIEW', 416, 876);
  const steps = ['Open your phone camera', 'Scan the QR code', 'Rate us 5 stars'];
  steps.forEach((t, i) => { const x = 150 + i * 300; c.fillStyle = '#eef2ff'; c.beginPath(); c.arc(x, 990, 28, 0, 7); c.fill(); c.fillStyle = '#4338ca'; c.textAlign = 'center'; c.font = F(800, 26); c.fillText(String(i + 1), x, 999); c.fillStyle = '#334155'; c.font = F(600, 22); const w = t.split(' '); const m = Math.ceil(w.length / 2); c.fillText(w.slice(0, m).join(' '), x, 1050); c.fillText(w.slice(m).join(' '), x, 1078); });
  c.fillStyle = '#f1f5f9'; c.fillRect(0, 1110, W, 90);
  c.fillStyle = '#0f172a'; c.textAlign = 'center'; fit(c, name, 780, 34, 800); c.fillText(name, W / 2, city ? 1152 : 1165);
  if (city) { c.fillStyle = '#64748b'; c.font = F(500, 22); c.fillText(city, W / 2, 1184); }
  return c.canvas.toDataURL('image/png');
}

/** The QR code with the business logo (or its initial, when the logo cannot be read) in a white circle at the centre. Level H keeps it scannable. */
async function qrWithLogo(text, logo, name) {
  const base = await QRCode.toDataURL(text, { width: 600, margin: 1, errorCorrectionLevel: 'H' });
  const load = (src, cors) => new Promise((ok, no) => { const i = new Image(); if (cors) i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const qr = await load(base);
  const c = Object.assign(document.createElement('canvas'), { width: qr.width, height: qr.height }).getContext('2d');
  c.drawImage(qr, 0, 0);
  const W = qr.width, cx = W / 2, r = W * 0.13;
  let img = null;
  if (logo) { try { img = await load(logo, true); } catch { img = null; } }
  c.fillStyle = '#fff'; c.beginPath(); c.arc(cx, cx, r + W * 0.015, 0, 7); c.fill();
  c.strokeStyle = '#e2e8f0'; c.lineWidth = 3; c.stroke();
  if (img) {
    c.save(); c.beginPath(); c.arc(cx, cx, r, 0, 7); c.clip();
    const k = Math.max((2 * r) / img.width, (2 * r) / img.height); c.drawImage(img, cx - (img.width * k) / 2, cx - (img.height * k) / 2, img.width * k, img.height * k); c.restore();
  } else {
    c.fillStyle = '#4f46e5'; c.beginPath(); c.arc(cx, cx, r, 0, 7); c.fill();
    c.fillStyle = '#fff'; c.font = `800 ${Math.round(r * 1.1)}px Inter, Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText((name || '?').trim().charAt(0).toUpperCase(), cx, cx + 2);
  }
  try { return c.canvas.toDataURL('image/png'); } catch { return base; } // a logo from another site can taint the canvas
}

const GLogo = ({ s = 20 }) => <svg width={s} height={s} viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>;

/** The "Rate us on Google" card as it will print: same layout as the downloaded PNG, readable on screen. */
function ReviewCard({ name, city, qr }) {
  const steps = ['Open your phone camera', 'Scan the QR code', 'Rate us 5 stars'];
  return (
    <div className="w-full max-w-[340px] mx-auto rounded-2xl overflow-hidden bg-white ring-1 ring-slate-200 shadow-sm">
      <div className="bg-gradient-to-br from-indigo-900 to-indigo-600 text-center px-5 pt-6 pb-24">
        <div className="mx-auto w-11 h-11 rounded-full bg-white flex items-center justify-center"><GLogo s={22} /></div>
        <h3 className="mt-3 text-[24px] leading-tight font-extrabold text-white">Rate us on Google</h3>
        <p className="text-12 text-indigo-200 mt-1">Your review helps others find us</p>
        <div className="text-[#FBBC05] text-18 tracking-[0.25em] mt-1.5">★★★★★</div>
      </div>
      <div className="-mt-[72px] px-8">
        <div className="rounded-2xl bg-white p-3 shadow-xl ring-1 ring-slate-100">
          {qr ? <img src={qr} alt="QR code for the review page" className="w-full aspect-square" /> : <div className="aspect-square bg-slate-100" />}
          <div className="mt-1 flex items-center justify-center gap-1.5 text-11 font-extrabold tracking-wide text-slate-900"><GLogo s={12} />SCAN TO REVIEW</div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 px-4 pt-5 pb-5 text-center">
        {steps.map((t, i) => <div key={t}><span className="mx-auto w-7 h-7 rounded-full bg-indigo-50 text-indigo-700 text-12 font-bold flex items-center justify-center">{i + 1}</span><p className="mt-1.5 text-11.5 font-semibold text-slate-600 leading-snug">{t}</p></div>)}
      </div>
      <div className="bg-slate-100 text-center px-4 py-3"><div className="text-15 font-extrabold text-slate-900 truncate">{name}</div>{city && <div className="text-11.5 text-slate-500">{city}</div>}</div>
    </div>
  );
}

/** Reviews page card: the customer review link, its QR code and one-tap sharing. */
export function ReviewLinkCard({ b, children }) {
  const link = useApi(`/businesses/${b.id}/review-link`);
  const [qr, setQr] = useState('');
  const [poster, setPoster] = useState('');
  const [done, copy] = useCopy();
  const d = link.data;
  useEffect(() => { if (d?.share_url) qrWithLogo(d.share_url, d.icon || b.logo, b.name).then(setQr).catch(() => setQr('')); }, [d?.share_url, d?.icon, b.logo, b.name]);
  useEffect(() => { if (qr) reviewPoster(b.name, b.city, qr).then(setPoster).catch(() => setPoster('')); }, [qr, b.name, b.city]);
  if (!d) return link.error ? <ErrorNote>{link.error.message}</ErrorNote> : null;
  const msg = `Hi! Thank you for choosing ${b.name}. Could you share your experience in a quick review? It takes a minute: ${d.share_url}`;
  const enc = encodeURIComponent;
  const channels = [
    ['Email', Mail, `mailto:?subject=${enc(`How was your visit to ${b.name}?`)}&body=${enc(msg)}`],
    ['WhatsApp', MessageCircle, `https://wa.me/?text=${enc(msg)}`],
    ['Facebook', Facebook, `https://www.facebook.com/sharer/sharer.php?u=${enc(d.share_url)}`]
  ];
  const Row = ({ label, value, k }) => (
    <div>
      <div className="text-12 font-medium text-slate-500 mb-1">{label}</div>
      <div className="flex items-stretch gap-2">
        <input readOnly value={value} onFocus={e => e.target.select()} className={`${inputCls} flex-1 min-w-0 font-mono text-12.5`} aria-label={label} />
        <Button icon={done === k ? Check : Copy} onClick={() => copy(k, value)}>{done === k ? 'Copied' : 'Copy'}</Button>
      </div>
    </div>
  );
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
      <div className="space-y-4 min-w-0">
        <Card title="Get more reviews" subtitle="Send customers one link. They pick what they used, get a ready-to-edit review, and post it on Google themselves.">
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap gap-2">
            {channels.map(([l, I, href]) => <a key={l} href={href} target="_blank" rel="noreferrer" className="h-9 px-3.5 rounded-lg ring-1 ring-slate-300 hover:bg-slate-50 inline-flex items-center gap-2 text-13 font-medium text-slate-700 cursor-pointer"><I size={15} />{l}</a>)}
            <a href={d.share_url} target="_blank" rel="noreferrer" className="h-9 px-3.5 rounded-lg ring-1 ring-slate-300 hover:bg-slate-50 inline-flex items-center gap-2 text-13 font-medium text-slate-700 cursor-pointer"><ExternalLink size={15} />Preview the customer page</a>
          </div>
          <Row label="Review page link (share this)" value={d.share_url} k="share" />
          {d.google_url ? <Row label="Direct Google review link" value={d.google_url} k="google" /> : <p className="text-12.5 text-amber-700 bg-amber-50 rounded-lg px-3 py-2">Google’s review link is not available yet. Connect the Google account and sync, and the customer page will send people straight to Google.</p>}
          {!d.public_site && <p className="text-12.5 text-slate-500 bg-slate-50 rounded-lg px-3 py-2">This link points to a private address ({new URL(d.share_url).host}), so customers outside your network cannot open it. Set FRONTEND_URL to your public website address for the link and QR code to work for everyone.</p>}
        </div>
        </Card>
        {children}
      </div>
        <div className="flex flex-col items-center gap-2 rounded-xl bg-white ring-1 ring-slate-200 p-4 lg:sticky lg:top-20">
          <ReviewCard name={b.name} city={b.city} qr={qr} />
          <a href={poster || undefined} download={`${b.name.replace(/\W+/g, '-')}-review-card.png`} className={`text-13 font-medium inline-flex items-center gap-1.5 ${poster ? 'text-indigo-600 hover:underline cursor-pointer' : 'text-slate-300 pointer-events-none'}`}><Download size={14} />Download review card</a>
          <a href={qr || undefined} download={`${b.name.replace(/\W+/g, '-')}-review-qr.png`} className={`text-12 inline-flex items-center gap-1.5 ${qr ? 'text-slate-500 hover:underline cursor-pointer' : 'text-slate-300 pointer-events-none'}`}>QR code only</a>
          <p className="text-11.5 text-slate-400 text-center">Print it for the counter, the bill or a thank-you card, or send the image on WhatsApp.</p>
        </div>
    </div>
  );
}

/** The page a customer opens from the link: pick stars and services, get a worded review to edit, copy it and post on Google. No sign-in. */
export function PublicReviewPage({ token }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [rating, setRating] = useState(5);
  const [hover, setHover] = useState(0);
  const [picked, setPicked] = useState([]);
  const [notes, setNotes] = useState('');
  const [language, setLanguage] = useState('English');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const area = useRef(null);
  const base = import.meta.env.VITE_API_URL || '/api/v1';

  useEffect(() => {
    document.title = 'Share your experience';
    fetch(`${base}/public/review/${encodeURIComponent(token)}`).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'This review link is not valid.'); return r.json(); }).then(setInfo).catch(e => setError(e.message));
  }, [token, base]);

  const write = async () => {
    setBusy(true); setError(''); setCopied(false);
    try {
      const r = await fetch(`${base}/public/review/${encodeURIComponent(token)}/suggest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rating, services: picked, notes, language }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.detail || 'Could not write a suggestion. Please try again.');
      setText(j.text);
      setTimeout(() => area.current?.focus(), 50);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const post = async () => {
    try { await navigator.clipboard.writeText(text); } catch { area.current?.select(); try { document.execCommand('copy'); } catch { /* ignore */ } }
    setCopied(true);
    if (info?.google_url) window.open(info.google_url, '_blank', 'noopener');
  };

  if (error && !info) return <Shell><div className="text-center py-10"><div className="text-18 font-semibold text-slate-900">Link not available</div><p className="text-14 text-slate-500 mt-2">{error}</p></div></Shell>;
  if (!info) return <Shell><div className="py-16 flex justify-center text-slate-400"><Loader2 className="animate-spin" /></div></Shell>;
  const toggle = (s) => setPicked(p => (p.includes(s) ? p.filter(x => x !== s) : [...p, s].slice(0, 5)));
  const shownStars = hover || rating;
  return (
    <Shell>
      <div className="flex flex-col items-center text-center">
        {info.logo ? <img src={info.logo} alt="" className="w-16 h-16 rounded-full object-cover ring-1 ring-slate-200" /> : <div className="w-16 h-16 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-24 font-bold">{info.name.charAt(0).toUpperCase()}</div>}
        <h1 className="text-22 font-semibold text-slate-900 mt-3">{info.name}</h1>
        {(info.category || info.city) && <div className="text-13 text-slate-500 mt-0.5">{[info.category, info.city].filter(Boolean).join(' · ')}</div>}
        <p className="text-15 text-slate-700 mt-4">How was your experience?</p>
        <div className="flex gap-1 mt-2" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map(n => <button key={n} type="button" onMouseEnter={() => setHover(n)} onClick={() => setRating(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`} className="p-1 cursor-pointer"><Star size={34} className={n <= shownStars ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} /></button>)}
        </div>
      </div>

      {info.services.length > 0 && (
        <section className="mt-6">
          <div className="text-13 font-semibold text-slate-800 mb-2">What did you use? <span className="font-normal text-slate-400">(pick up to 5)</span></div>
          <div className="flex flex-wrap gap-2">{info.services.map(s => <button key={s} type="button" onClick={() => toggle(s)} aria-pressed={picked.includes(s)} className={`h-9 px-3.5 rounded-full text-13 cursor-pointer transition-colors ${picked.includes(s) ? 'bg-indigo-600 text-white' : 'ring-1 ring-slate-300 text-slate-700 hover:bg-slate-50'}`}>{s}</button>)}</div>
        </section>
      )}

      <section className="mt-5">
        <label className="text-13 font-semibold text-slate-800 block mb-1.5" htmlFor="note">Anything you liked? <span className="font-normal text-slate-400">(optional)</span></label>
        <input id="note" className={inputCls} value={notes} onChange={e => setNotes(e.target.value.slice(0, 300))} placeholder="e.g. friendly staff, delivered on time" />
      </section>

      <div className="mt-5 flex items-end gap-3">
        <div className="w-36 shrink-0"><div className="text-13 font-semibold text-slate-800 mb-1.5">Language</div><Select className={inputCls} value={language} onChange={e => setLanguage(e.target.value)} aria-label="Language">{info.languages.map(l => <option key={l} value={l}>{l}</option>)}</Select></div>
        <button type="button" onClick={write} disabled={busy} className="flex-1 h-11 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-14 font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">{busy ? <Loader2 size={16} className="animate-spin" /> : text ? <RefreshCw size={16} /> : <Sparkles size={16} />}{text ? 'Write another version' : 'Write my review'}</button>
      </div>
      {error && <p className="text-13 text-red-600 mt-3">{error}</p>}

      {text && (
        <section className="mt-6">
          <div className="text-13 font-semibold text-slate-800 mb-1.5">Your review</div>
          <textarea ref={area} rows={6} value={text} onChange={e => { setText(e.target.value.slice(0, 1000)); setCopied(false); }} className={`${inputCls} !h-auto py-3 leading-relaxed`} aria-label="Your review" />
          <p className="text-12 text-slate-400 mt-1.5">This is a suggestion from your answers. Please change it so it says what you really felt.</p>
          <button type="button" onClick={post} disabled={!text.trim()} className="mt-3 w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-15 font-semibold inline-flex items-center justify-center gap-2 cursor-pointer">
            {copied ? <ClipboardCheck size={18} /> : <Copy size={18} />}{copied ? 'Copied: now paste it on Google' : 'Copy and post on Google'}
          </button>
          {copied && <ol className="mt-3 text-13 text-slate-600 list-decimal pl-5 space-y-0.5"><li>Google opens in a new tab.</li><li>Choose your stars, paste your review (Ctrl+V or long-press).</li><li>Tap <b>Post</b>. Thank you!</li></ol>}
          {!info.google_url && <p className="text-12.5 text-amber-700 mt-2">The Google review link is not ready yet. Search for {info.name} on Google Maps and tap “Write a review”.</p>}
        </section>
      )}
      <p className="text-11.5 text-slate-400 text-center mt-8">Your review is posted by you on Google. We never post for you.</p>
    </Shell>
  );
}

function Shell({ children }) {
  return (
    <div className="min-h-screen bg-slate-50 flex justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm ring-1 ring-slate-200 p-6 sm:p-8 h-fit">{children}</div>
    </div>
  );
}
