import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Clock, HelpCircle, Pencil, MessageSquareText, Image as ImageIcon, Newspaper, TrendingUp, Megaphone, QrCode, Star, Mail, MessageCircle, Facebook, Copy, Check,
  Download, ExternalLink, CheckCircle2, Circle, Plus, X, ArrowRight
, ListChecks, CalendarCheck } from 'lucide-react';
import { Card, Button } from './SeoUi';
import { api, useApi, fmt } from './seoApi';

// ---------- helpers


const dismissKey = (id) => `gbp.review.dismissed.${id}`;
const readDismissed = (id) => { try { return JSON.parse(localStorage.getItem(dismissKey(id)) || '[]'); } catch { return []; } };
const writeDismissed = (id, list) => { try { localStorage.setItem(dismissKey(id), JSON.stringify(list.slice(-50))); } catch { /* private mode */ } };

// ---------- 1. profile strength

/** A ring and one honest word, from our own profile score. Google does not publish its own number. */
export function ProfileStrength({ score }) {
  if (score == null) return null;
  const tone = score >= 80 ? { word: 'Looks good!', color: '#10b981' } : score >= 55 ? { word: 'Getting there', color: '#f59e0b' } : { word: 'Needs work', color: '#ef4444' };
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex items-center gap-3" title="Google does not share its own profile strength number; this is our check of the same things Google rewards.">
      <div className="text-right">
        <div className="text-13 font-semibold text-slate-800">Profile strength</div>
        <div className="text-12 font-medium" style={{ color: tone.color }}>{tone.word}</div>
      </div>
      <svg width="46" height="46" viewBox="0 0 46 46" role="img" aria-label={`Profile strength ${score} out of 100`}>
        <circle cx="23" cy="23" r={r} fill="none" stroke="#e2e8f0" strokeWidth="5" />
        <circle cx="23" cy="23" r={r} fill="none" stroke={tone.color} strokeWidth="5" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} transform="rotate(-90 23 23)" />
        <text x="23" y="27" textAnchor="middle" fontSize="12" fontWeight="700" fill="#334155">{score}</text>
      </svg>
    </div>
  );
}

// ---------- 2. quick-action tiles

export function QuickTiles({ b, onPick, unreplied = 0, compact = false }) {
  const navigate = useNavigate();
  const tiles = [
    ['Edit profile', Pencil, '/gmb-profile?tab=profile&sub=edit'],
    ['Read reviews', MessageSquareText, '/gmb-profile?tab=reviews', unreplied > 0],
    ['Photos', ImageIcon, '/media-management'],
    ['Posts', Newspaper, '/google-posts'],
    ['Performance', TrendingUp, '/gmb-profile?tab=performance'],
    ['Advertise', Megaphone, '/gmb-profile?tab=settings'],
    ['Get profile QR', QrCode, '#share-profile'],
    ['Edit services', ListChecks, '/gmb-profile?tab=profile&sub=edit&step=services'],
    ['Bookings', CalendarCheck, '/gmb-profile?tab=profile&sub=edit&step=contact'],
    ['Ask for reviews', Star, '/gmb-profile?tab=reviews']
  ];
  const open = (to) => {
    if (to === '#share-profile') { document.getElementById('share-profile')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
    navigate(to);
  };
  if (compact === 'list') { // things you can edit or do on the profile; the six profile steps are not repeated here
    const items = [
      ['Opening hours', 'Regular and special days', Clock, 'bg-sky-50 text-sky-600', '/gmb-profile?tab=profile&sub=hours'],
      ['Q&A / FAQs', 'Answer common questions', HelpCircle, 'bg-violet-50 text-violet-600', '/gmb-profile?tab=profile&sub=faq'],
      ['Photos & media', 'Logo, cover and photos', ImageIcon, 'bg-emerald-50 text-emerald-600', '/media-management'],
      ['Posts', 'Write and schedule updates', Newspaper, 'bg-blue-50 text-blue-600', '/google-posts'],
      ['Reviews', unreplied > 0 ? `${unreplied} waiting for a reply` : 'Read and reply', MessageSquareText, 'bg-amber-50 text-amber-600', '/gmb-profile?tab=reviews', unreplied > 0],
      ['Advertise', 'Promote the profile', Megaphone, 'bg-orange-50 text-orange-600', '/gmb-profile?tab=settings'],
      ['Profile QR', 'Print or share the link', QrCode, 'bg-indigo-50 text-indigo-600', '#share-profile'],
    ];
    return (
      <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6">
        {items.filter(i => i[0] !== 'Profile QR').map(([label, sub, Icon, tone, to, dot]) => (
          <li key={label}><button type="button" title={sub} onClick={() => open(to)} className="group relative flex w-full cursor-pointer items-center gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-left ring-1 ring-slate-200 transition hover:bg-white hover:ring-indigo-300">
            <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-md ${tone}`}><Icon size={13} /></span>
            <span className="min-w-0 flex-1 truncate text-12.5 font-semibold text-slate-800">{label}</span>
            {dot && <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-label="New" />}
            <Pencil size={11} className="shrink-0 text-slate-300 group-hover:text-indigo-500" />
          </button></li>))}
      </ul>
    );
  }
  if (compact === 'icons') { // header actions: the edit buttons stand out, the other shortcuts are small round icons
    const edits = new Set(['Edit profile', 'Edit services', 'Bookings']);
    const skip = new Set(['Ask for reviews']);
    return (
      <div className="flex flex-wrap items-center gap-2">
        {tiles.filter(t => edits.has(t[0])).map(([label, Icon, to], i) => (
          <button key={label} type="button" onClick={() => open(to)} className={`inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 text-13 font-semibold transition ${i === 0 ? 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700' : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-100'}`}>
            <Icon size={15} />{label}
          </button>))}
        <span className="mx-1 hidden h-6 w-px bg-slate-200 sm:block" />
        {tiles.filter(t => !edits.has(t[0]) && !skip.has(t[0])).map(([label, Icon, to, dot]) => (
          <button key={label} type="button" onClick={() => open(to)} title={label} aria-label={label} className="relative grid h-9 w-9 cursor-pointer place-items-center rounded-full text-slate-500 ring-1 ring-slate-200 transition hover:bg-slate-50 hover:text-indigo-700 hover:ring-indigo-200">
            <Icon size={16} />{dot && <span className="absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white" aria-label="New" />}
          </button>))}
      </div>
    );
  }
  if (compact) {
    return (
      <div className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
        <span className="hidden shrink-0 text-11 font-bold uppercase tracking-wider text-slate-400 sm:block">Quick actions</span>
        <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto no-scrollbar">
          {tiles.map(([label, Icon, to, dot]) => (
            <button key={label} type="button" onClick={() => open(to)} className="relative inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-12.5 font-medium text-slate-700 ring-1 ring-slate-200 transition hover:bg-indigo-50 hover:text-indigo-700 hover:ring-indigo-200">
              <Icon size={14} className="text-indigo-600" />{label}{dot && <span className="h-2 w-2 rounded-full bg-red-500" aria-label="New" />}
            </button>))}
        </div>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1">
      {tiles.map(([label, Icon, to, dot]) => (
        <button key={label} type="button" onClick={() => open(to)} className="relative flex flex-col items-center gap-1.5 px-1 py-3 rounded-lg hover:bg-indigo-50/60 cursor-pointer text-center">
          <span className="relative text-indigo-600"><Icon size={22} />{dot && <span className="absolute -top-1 -right-1.5 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-white" aria-label="New" />}</span>
          <span className="text-12.5 text-slate-700 leading-tight">{label}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- 3. what is missing

function missingFor(b, d) {
  const items = [];
  const photoCount = b.photo_count || (d?.live?.media || []).length || 0;
  const hasBooking = Boolean(b.booking_url || (b.action_links || []).some(x => x.type === 'APPOINTMENT'));
  const edit = (step) => `/gmb-profile?tab=profile&sub=edit&step=${step}`;
  const add = (key, label, why, to, empty) => items.push({ key, label, why, to, empty });
  add('phone', 'Phone number', 'Customers cannot call you from Google.', edit('contact'), !(b.phone || '').trim());
  add('website', 'Website', 'Adds the Website button.', edit('contact'), !(b.website || '').trim());
  add('hours', 'Opening hours', 'People look for “open now”.', '/gmb-profile?tab=profile&sub=hours', !(b.hours?.periods || []).length);
  add('booking', 'Booking or appointment link', 'Adds a Book button.', edit('contact'), !hasBooking);
  add('address', 'Address', 'Needed to show on the map.', edit('location'), !(b.address || '').trim());
  add('description', 'Description', `Write at least 250 characters (now ${(b.description || '').length}).`, edit('about'), (b.description || '').length < 250);
  add('services', 'Services', 'Shown under Services on your profile.', edit('services'), !(b.services || []).some(s => s?.name));
  add('categories', 'Extra categories', 'Helps you show for more searches.', edit('details'), !(b.secondary_categories || []).length);
  add('attributes', 'Highlights / attributes', 'e.g. “Free Wi-Fi”, “Women-led”.', edit('highlights'), !(b.attributes || []).length);
  add('photos', `Photos (${photoCount} of 5)`, 'Profiles with photos get more actions.', '/media-management', photoCount < 5);
  add('logo', 'Logo', 'Shown next to your name.', '/media-management', !(b.logo || d?.profile?.logo));
  add('cover', 'Cover photo', 'The first picture people see.', '/media-management', !b.cover_photo);
  return items;
}

export function MissingInfoCard({ b, d }) {
  const navigate = useNavigate();
  const all = useMemo(() => missingFor(b, d), [b, d]);
  const todo = all.filter(x => x.empty);
  const pct = Math.round(((all.length - todo.length) / all.length) * 100);
  return (
    <Card title="Add missing information" subtitle={todo.length ? `${todo.length} thing${todo.length === 1 ? '' : 's'} still empty · profile ${pct}% filled in` : 'Everything Google asks for is filled in'}>
      {todo.length === 0 ? (
        <div className="py-4 flex items-center gap-2 text-13 text-emerald-700"><CheckCircle2 size={18} />Nothing missing. Keep it fresh with posts and photos.</div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {todo.map(x => (
            <li key={x.key} className="py-2.5 flex items-center gap-3">
              <Circle size={16} className="text-slate-300 shrink-0" />
              <div className="flex-1 min-w-0"><div className="text-13 font-medium text-slate-900">{x.label}</div><div className="text-12 text-slate-500">{x.why}</div></div>
              <Button size="sm" icon={Plus} onClick={() => window.open(x.to, "_blank", "noopener")}>Add</Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

// ---------- 4. share the profile

import { useCopy as useCopyKit, QrPanel, CopyRow, SocialShare } from './ShareKit';

export function ShareProfileCard({ b, compact = false }) {
  const link = useApi(`/businesses/${b.id}/review-link`);
  const url = link.data?.profile_url;
  const [done, copy] = useCopyKit();
  const msg = `Find ${b.name} on Google: ${url || ''}`;
  return (
    <div id="share-profile">
      <Card title="Share your profile" subtitle="One link and QR code that open this business on Google Maps and Search">
        {!url ? <p className="text-13 text-slate-500">{link.error ? link.error.message : 'Loading the link…'}</p> : (
          <div className="flex flex-col gap-3">
            <QrPanel b={b} url={url} logo={link.data?.icon} kind="profile" bare dense={compact} />
            <CopyRow value={url} k="profile" done={done} copy={copy} />
            <SocialShare url={url} message={msg} subject={b.name} />
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------- 5. new-review banner

/** Like Google's "You have a new 5-star review": from the notifications list when it exists, else the latest review that still has no reply. */
export function NewReviewBanner({ b }) {
  const navigate = useNavigate();
  const [note, setNote] = useState(null);
  const [dismissed, setDismissed] = useState(() => readDismissed(b.id));
  const reviews = useApi(`/businesses/${b.id}/reviews`);

  useEffect(() => { // the notifications API is optional: no answer means no banner from it
    let live = true;
    api(`/notifications?business_id=${b.id}&unread=true`).then(r => {
      const rows = Array.isArray(r) ? r : r?.notifications || r?.items || [];
      if (live) setNote(rows.find(x => x.kind === 'review' || x.kind === 'new_review') || null);
    }).catch(() => { if (live) setNote(null); });
    return () => { live = false; };
  }, [b.id]);

  const fromReviews = useMemo(() => {
    const cutoff = Date.now() - 14 * 86400000;
    const rows = (reviews.data?.reviews || []).filter(r => r.reply_status !== 'posted' && !dismissed.includes(`r${r.id}`) && new Date(r.review_at || r.review_date || 0).getTime() >= cutoff);
    return rows.sort((a, c) => new Date(c.review_at || c.review_date || 0) - new Date(a.review_at || a.review_date || 0))[0] || null;
  }, [reviews.data, dismissed]);

  // a notification stays unread after the reply went out: it is news only while its review still waits
  const waits = !note?.review_id || (reviews.data?.reviews || []).some(r => r.id === note.review_id && r.reply_status !== 'posted' && !r.gone_at);
  const item = note && waits ? { key: `n${note.id}`, rating: note.rating, author: note.author || note.reviewer || '', notification: note } : fromReviews ? { key: `r${fromReviews.id}`, rating: fromReviews.rating, author: fromReviews.author } : null;
  if (!item || dismissed.includes(item.key)) return null;
  const stars = Number(item.rating) || 0;
  const good = stars >= 4;
  const close = async () => {
    const next = [...dismissed, item.key];
    setDismissed(next); writeDismissed(b.id, next);
    if (item.notification) { try { await api(`/notifications/${item.notification.id}/read`, { method: 'POST' }); } catch { /* the banner is hidden either way */ } }
  };
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl px-3 py-2 ring-1 ${good ? 'bg-emerald-50 ring-emerald-200' : 'bg-amber-50 ring-amber-200'}`} role="status">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-12 font-bold text-white ${good ? 'bg-emerald-600' : 'bg-amber-500'}`}>{(item.author || '★').trim().charAt(0).toUpperCase()}</span>
      <div className="min-w-0 flex-1 text-13 text-slate-700"><b className="text-slate-900">{stars ? `New ${stars}-star review` : 'New review'}</b><span className="hidden sm:inline"> · {good ? 'Reply to build trust with future customers.' : 'Reply to put things right.'}</span></div>
      <Button size="sm" variant="primary" icon={ArrowRight} onClick={() => navigate('/gmb-profile?tab=reviews')}>Reply</Button>
      <button type="button" onClick={close} aria-label="Dismiss" className="cursor-pointer text-slate-400 hover:text-slate-700"><X size={15} /></button>
    </div>
  );
}

export const interactions = (m) => fmt((m?.calls_30 || 0) + (m?.directions_30 || 0) + (m?.website_clicks_30 || 0) + (m?.bookings_30 || 0));
