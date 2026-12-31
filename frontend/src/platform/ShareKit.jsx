import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Copy, Check, Mail, MessageCircle, Facebook, ExternalLink, Download } from 'lucide-react';
import { Button, inputCls } from './SeoUi';

// Shared pieces for every page that shares a link: copy hook, QR code with logo, the printable card, copy row and share buttons.

export function useCopy() {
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
const fit = (c, text, max, size, weight) => { let n = size; do { c.font = `${weight} ${n}px Barlow, Arial, sans-serif`; n -= 2; } while (c.measureText(text).width > max && n > 18); };

export const BRAND_URL = 'https://bevisibe.codigixinfotech.com';
const BRAND_HOST = 'bevisibe.codigixinfotech.com';

/** The printable "Rate us on Google" card, drawn to a PNG with the same layout as ReviewCard. */
/** What each kind of QR card says. Both the on-screen card and the downloaded poster read from here. */
export const QR_KINDS = {
  review: { title: 'Rate us on Google', tagline: 'Your review helps others find us', stars: true, caption: 'SCAN TO REVIEW', steps: ['Open your phone camera', 'Scan the QR code', 'Write your review'], alt: 'QR code for the review page', file: 'review', label: 'Download review card', hint: 'Print it for the counter, the bill or a thank-you card, or send the image on WhatsApp.' },
  profile: { title: 'Find us on Google', tagline: 'Open our profile on Maps and Search', stars: false, caption: 'SCAN TO OPEN', steps: ['Open your phone camera', 'Scan the QR code', 'See our Google profile'], alt: 'QR code for the profile', file: 'profile', label: 'Download profile card', hint: 'Print it for the shop window, the counter or a visiting card.' },
};

export async function reviewPoster(name, city, qrUrl, o = QR_KINDS.review) {
  await Promise.all(['400', '600', '700'].map(w => document.fonts.load(`${w} 20px Barlow`).catch(() => null))); // canvas needs the font loaded first
  const W = 900, H = 1310, c = Object.assign(document.createElement('canvas'), { width: W, height: H }).getContext('2d');
  const qr = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = qrUrl; });
  const F = (w, n) => `${w} ${n}px Barlow, Arial, sans-serif`;
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  const g = c.createLinearGradient(0, 0, W, 420); g.addColorStop(0, '#312e81'); g.addColorStop(1, '#4f46e5'); c.fillStyle = g; c.fillRect(0, 0, W, 470);
  c.textAlign = 'center'; c.fillStyle = '#fff'; c.beginPath(); c.arc(W / 2, 100, 46, 0, 7); c.fill(); gMark(c, W / 2, 100, 23);
  c.fillStyle = '#fff'; c.font = F(800, 66); c.fillText(o.title, W / 2, 232);
  c.fillStyle = '#c7d2fe'; c.font = F(500, 28); c.fillText(o.tagline, W / 2, 282);
  if (o.stars) { c.fillStyle = '#FBBC05'; c.font = '46px Arial'; c.fillText('★ ★ ★ ★ ★', W / 2, 352); }
  c.save(); c.shadowColor = 'rgba(15,23,42,.25)'; c.shadowBlur = 40; c.shadowOffsetY = 14; c.fillStyle = '#fff'; rr(c, 200, 390, 500, 500, 36); c.fill(); c.restore();
  c.drawImage(qr, 240, 420, 420, 420);
  gMark(c, 392, 868, 11); c.textAlign = 'left'; c.fillStyle = '#0f172a'; c.font = F(800, 22); c.fillText(o.caption, 416, 876);
  o.steps.forEach((t, i) => { const x = 150 + i * 300; c.fillStyle = '#eef2ff'; c.beginPath(); c.arc(x, 990, 28, 0, 7); c.fill(); c.fillStyle = '#4338ca'; c.textAlign = 'center'; c.font = F(800, 26); c.fillText(String(i + 1), x, 999); c.fillStyle = '#334155'; c.font = F(600, 22); const w = t.split(' '); const m = Math.ceil(w.length / 2); c.fillText(w.slice(0, m).join(' '), x, 1050); c.fillText(w.slice(m).join(' '), x, 1078); });
  c.fillStyle = '#f1f5f9'; c.fillRect(0, 1220, W, 90);
  c.fillStyle = '#0f172a'; c.textAlign = 'center'; fit(c, name, 780, 34, 800); c.fillText(name, W / 2, city ? 1262 : 1275);
  if (city) { c.fillStyle = '#64748b'; c.font = F(500, 22); c.fillText(city, W / 2, 1294); }
  const ic = await new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = '/bevisibe-icon.png'; });
  const bg = c.createLinearGradient(0, 0, W, 0); bg.addColorStop(0, '#312e81'); bg.addColorStop(1, '#4f46e5'); c.fillStyle = bg; rr(c, 230, 1118, 440, 62, 31); c.fill();
  if (ic) { c.fillStyle = '#fff'; rr(c, 244, 1128, 42, 42, 10); c.fill(); c.drawImage(ic, 249, 1133, 32, 32); }
  c.textAlign = 'left'; c.fillStyle = '#c7d2fe'; c.font = F(600, 13); c.fillText('POWERED BY', 300, 1142); c.fillStyle = '#fff'; c.font = F(800, 20); c.fillText('bevisibe', 300, 1166);
  c.fillStyle = '#c7d2fe'; c.font = F(500, 16); c.fillText(BRAND_HOST, 392, 1166);
  return c.canvas.toDataURL('image/png');
}

/** The QR code with the business logo (or its initial, when the logo cannot be read) in a white circle at the centre. Level H keeps it scannable. */
export async function qrWithLogo(text, logo, name) {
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
    c.fillStyle = '#fff'; c.font = `800 ${Math.round(r * 1.1)}px Barlow, Arial, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText((name || '?').trim().charAt(0).toUpperCase(), cx, cx + 2);
  }
  try { return c.canvas.toDataURL('image/png'); } catch { return base; } // a logo from another site can taint the canvas
}

const GLogo = ({ s = 20 }) => <svg width={s} height={s} viewBox="0 0 48 48" aria-hidden><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>;

/** The "Rate us on Google" card as it will print: same layout as the downloaded PNG, readable on screen. */
export function QrCard({ name, city, qr, title = 'Rate us on Google', tagline = 'Your review helps others find us', stars = true, caption = 'SCAN TO REVIEW', steps = ['Open your phone camera', 'Scan the QR code', 'Write your review'], alt = 'QR code for the review page', dense = false }) {
  return (
    <div className="w-full max-w-[340px] mx-auto rounded-2xl overflow-hidden bg-white ring-1 ring-slate-200 shadow-sm">
      <div className={`bg-gradient-to-br from-indigo-900 to-indigo-600 text-center px-5 ${dense ? 'pt-3 pb-14' : 'pt-6 pb-24'}`}>
        {!dense && <div className="mx-auto w-11 h-11 rounded-full bg-white flex items-center justify-center"><GLogo s={22} /></div>}
        <h3 className={`${dense ? '' : 'mt-3 '}text-[24px] leading-tight font-extrabold text-white`}>{title}</h3>
        <p className="text-12 text-indigo-200 mt-1">{tagline}</p>
        {stars && <div className="text-[#FBBC05] text-18 tracking-[0.25em] mt-1.5">★★★★★</div>}
      </div>
      <div className={dense ? '-mt-11 px-14' : '-mt-[72px] px-8'}>
        <div className="rounded-2xl bg-white p-3 shadow-xl ring-1 ring-slate-100">
          {qr ? <img src={qr} alt={alt} className="w-full aspect-square" /> : <div className="aspect-square bg-slate-100" />}
          <div className="mt-1 flex items-center justify-center gap-1.5 text-11 font-extrabold tracking-wide text-slate-900"><GLogo s={12} />{caption}</div>
        </div>
      </div>
      {!dense && <div className="grid grid-cols-3 gap-2 px-4 pt-5 pb-5 text-center">
        {steps.map((t, i) => <div key={t}><span className="mx-auto w-7 h-7 rounded-full bg-indigo-50 text-indigo-700 text-12 font-bold flex items-center justify-center">{i + 1}</span><p className="mt-1.5 text-11.5 font-semibold text-slate-600 leading-snug">{t}</p></div>)}
      </div>}
      <div className={`bg-slate-100 text-center px-4 ${dense ? 'py-2 mt-3' : 'py-3'}`}><div className="text-15 font-extrabold text-slate-900 truncate">{name}</div>{city && <div className="text-11.5 text-slate-500">{city}</div>}</div>
      <a href={BRAND_URL} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2.5 bg-gradient-to-r from-indigo-900 to-indigo-600 px-4 py-2.5 text-white no-underline">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-white"><img src="/bevisibe-icon.png" alt="bevisibe" className="h-6 w-6" /></span>
        <span className="text-left leading-tight"><span className="block text-10 font-medium uppercase tracking-wider text-indigo-200">Powered by</span><span className="block text-13 font-extrabold">bevisibe <span className="font-medium text-indigo-200">· {BRAND_HOST}</span></span></span>
      </a>
    </div>
  );
}


/** The QR image for a link (logo in the middle). Empty until it is drawn. */
export function useQrImage(url, logo, name) {
  const [qr, setQr] = useState('');
  useEffect(() => { if (url) qrWithLogo(url, logo, name).then(setQr).catch(() => setQr('')); else setQr(''); }, [url, logo, name]);
  return qr;
}

/** A labelled read-only link with a Copy button. */
export function CopyRow({ label, value, k = 'link', done, copy, mono = true }) {
  return (
    <div>
      {label && <div className="text-12 font-medium text-slate-500 mb-1">{label}</div>}
      <div className="flex items-stretch gap-2">
        <input readOnly value={value} onFocus={e => e.target.select()} className={`${inputCls} flex-1 min-w-0 ${mono ? 'font-mono ' : ''}text-12.5`} aria-label={label || 'Link'} />
        <Button icon={done === k ? Check : Copy} onClick={() => copy(k, value)}>{done === k ? 'Copied' : 'Copy'}</Button>
      </div>
    </div>
  );
}

/** Email, WhatsApp, Facebook and "open" buttons for a link. */
export function ShareLinks({ url, message, subject, openLabel = 'Open', compact = false }) {
  const enc = encodeURIComponent;
  const channels = [
    ['Email', Mail, `mailto:?subject=${enc(subject || '')}&body=${enc(message)}`],
    ['WhatsApp', MessageCircle, `https://wa.me/?text=${enc(message)}`],
    ['Facebook', Facebook, `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`],
  ];
  const cls = `h-9 rounded-lg ring-1 ring-slate-300 hover:bg-slate-50 inline-flex items-center justify-center gap-2 text-13 font-medium text-slate-700 cursor-pointer ${compact ? 'px-3' : 'px-3.5'}`;
  return (
    <div className={compact ? 'grid grid-cols-4 gap-1.5' : 'flex flex-wrap gap-2'}>
      {channels.map(([l, I, href]) => <a key={l} href={href} target="_blank" rel="noreferrer" className={cls} title={l}><I size={15} />{!compact && l}</a>)}
      <a href={url} target="_blank" rel="noreferrer" className={cls} title={openLabel}><ExternalLink size={15} />{!compact && openLabel}</a>
    </div>
  );
}

/** The QR card with its downloads (full printable card + QR only). One component for every page that shows a QR. */
export function QrPanel({ b, url, logo, kind = 'review', bare = false, dense = false }) {
  const o = QR_KINDS[kind];
  const qr = useQrImage(url, logo || b.logo, b.name);
  const [poster, setPoster] = useState('');
  useEffect(() => { if (qr) reviewPoster(b.name, b.city, qr, o).then(setPoster).catch(() => setPoster('')); else setPoster(''); }, [qr, b.name, b.city, kind]);
  const slug = b.name.replace(/\W+/g, '-');
  const dl = (href, name, cls, on, children) => <a href={href || undefined} download={name} className={`${cls} inline-flex items-center gap-1.5 ${on ? 'cursor-pointer' : 'text-slate-300 pointer-events-none'}`}>{children}</a>;
  const body = (
    <>
      <QrCard name={b.name} city={b.city} qr={qr} {...o} dense={dense} />
      {dl(poster, `${slug}-${o.file}-card.png`, 'text-13 font-medium ' + (poster ? 'text-indigo-600 hover:underline' : ''), poster, <><Download size={14} />{o.label}</>)}
      {dl(qr, `${slug}-${o.file}-qr.png`, 'text-12 ' + (qr ? 'text-slate-500 hover:underline' : ''), qr, 'QR code only')}
      {!dense && <p className="text-11.5 text-slate-400 text-center">{o.hint}</p>}
    </>
  );
  return bare ? <div className="flex flex-col items-center gap-2">{body}</div> : <div className="flex flex-col items-center gap-2 rounded-xl bg-white ring-1 ring-slate-200 p-4 lg:sticky lg:top-20">{body}</div>;
}

// Real brand marks (24x24 paths), so share buttons look like the apps people know.
const BRANDS = {
  whatsapp: { name: 'WhatsApp', color: '#25D366', d: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z' },
  facebook: { name: 'Facebook', color: '#1877F2', d: 'M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z' },
  x: { name: 'X', color: '#0f172a', d: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z' },
  linkedin: { name: 'LinkedIn', color: '#0A66C2', d: 'M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z' },
  telegram: { name: 'Telegram', color: '#26A5E4', d: 'M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z' },
};

/** Round brand buttons (WhatsApp, Facebook, X, LinkedIn, Telegram, Email) that share a link. */
export function SocialShare({ url, message, subject }) {
  const enc = encodeURIComponent;
  const links = {
    whatsapp: `https://wa.me/?text=${enc(message)}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}`,
    x: `https://twitter.com/intent/tweet?text=${enc(message)}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}`,
    telegram: `https://t.me/share/url?url=${enc(url)}&text=${enc(message)}`,
  };
  const btn = 'grid h-9 w-9 place-items-center rounded-full ring-1 ring-slate-200 bg-white hover:scale-105 hover:ring-slate-300 transition cursor-pointer';
  return (
    <div className="flex items-center gap-2">
      {Object.entries(BRANDS).map(([k, br]) => (
        <a key={k} href={links[k]} target="_blank" rel="noreferrer" title={`Share on ${br.name}`} aria-label={`Share on ${br.name}`} className={btn}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill={br.color} aria-hidden><path d={br.d} /></svg>
        </a>))}
      <a href={`mailto:?subject=${enc(subject || '')}&body=${enc(message)}`} title="Share by email" aria-label="Share by email" className={btn}><Mail size={16} className="text-slate-600" /></a>
      <a href={url} target="_blank" rel="noreferrer" title="Open the link" aria-label="Open the link" className={btn}><ExternalLink size={15} className="text-slate-600" /></a>
    </div>
  );
}

/** A small share block: the QR with its logo, the two downloads, the link and the social buttons. Takes little room. */
export function ShareMini({ b, url, logo, kind = 'profile', title, subtitle, message, subject }) {
  const o = QR_KINDS[kind];
  const qr = useQrImage(url, logo || b.logo, b.name);
  const [poster, setPoster] = useState('');
  const [done, copy] = useCopy();
  useEffect(() => { if (qr) reviewPoster(b.name, b.city, qr, o).then(setPoster).catch(() => setPoster('')); else setPoster(''); }, [qr, b.name, b.city, kind]);
  const slug = b.name.replace(/\W+/g, '-');
  const dl = (href, name, text, strong) => <a href={href || undefined} download={name} className={`inline-flex items-center gap-1 text-12 ${href ? (strong ? 'font-semibold text-indigo-600 hover:underline cursor-pointer' : 'text-slate-500 hover:underline cursor-pointer') : 'text-slate-300 pointer-events-none'}`}>{strong && <Download size={13} />}{text}</a>;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3">
        <div className="h-[92px] w-[92px] shrink-0 rounded-xl bg-white p-1 ring-1 ring-slate-200">{qr ? <img src={qr} alt={o.alt} className="h-full w-full" /> : <div className="h-full w-full bg-slate-100" />}</div>
        <div className="min-w-0">
          <div className="text-14 font-semibold text-slate-900">{title}</div>
          <div className="text-12 leading-snug text-slate-500">{subtitle}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">{dl(poster, `${slug}-${o.file}-card.png`, 'Print card', true)}{dl(qr, `${slug}-${o.file}-qr.png`, 'QR only', false)}</div>
        </div>
      </div>
      <CopyRow value={url} k="mini" done={done} copy={copy} />
      <SocialShare url={url} message={message} subject={subject} />
      <a href={BRAND_URL} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1.5 rounded-lg bg-slate-50 py-1.5 text-11 text-slate-400 no-underline hover:text-slate-600"><img src="/bevisibe-icon.png" alt="" className="h-3.5 w-3.5" />Powered by <b className="font-bold text-slate-600">bevisibe</b> · {BRAND_HOST}</a>
    </div>
  );
}
