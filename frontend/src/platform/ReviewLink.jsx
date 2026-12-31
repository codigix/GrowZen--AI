import React, { useEffect, useState } from 'react';
import { ExternalLink, Loader2 } from 'lucide-react';
import { Card, ErrorNote } from './SeoUi';
import { useApi } from './seoApi';
import { useCopy, QrPanel, CopyRow, ShareLinks } from './ShareKit';

/** Reviews page card: the customer review link, its QR code and one-tap sharing. The link opens Google's own review form, so every word in a review is the customer's. */
export function ReviewLinkCard({ b, children }) {
  const link = useApi(`/businesses/${b.id}/review-link`);
  const [done, copy] = useCopy();
  const d = link.data;
  if (!d) return link.error ? <ErrorNote>{link.error.message}</ErrorNote> : null;
  const msg = `Hi! Thank you for choosing ${b.name}. Could you share your experience on Google? It takes a minute: ${d.share_url}`;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
      <div className="space-y-4 min-w-0">
        <Card title="Get more reviews" subtitle="Send every customer this link. It opens Google's review form, and they write in their own words.">
          <div className="space-y-4 min-w-0">
            <ShareLinks url={d.share_url} message={msg} subject={`How was your visit to ${b.name}?`} openLabel="Open the link" />
            <CopyRow label="Your review link" value={d.share_url} k="share" done={done} copy={copy} />
            {!d.google_url && <p className="text-12.5 text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Google has not given a review link for this profile yet, so this opens a page that tells the customer where to write. Connect the Google account and sync to get the real one.</p>}
            {!d.public_site && <p className="text-12.5 text-slate-600 bg-slate-50 rounded-lg px-3 py-2">This link points to a private address ({new URL(d.share_url).host}), so customers outside your network cannot open it. Set FRONTEND_URL to your public website address.</p>}
          </div>
        </Card>
        {children}
      </div>
      <QrPanel b={b} url={d.share_url} logo={d.icon} kind="review" />
    </div>
  );
}

/** Where an older link or a printed QR code (/r/...) lands: it goes on to Google's review form. No sign-in, and nothing is written for the customer. */
export function PublicReviewPage({ token }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const base = import.meta.env.VITE_API_URL || '/api/v1';
  useEffect(() => {
    document.title = 'Share your experience';
    fetch(`${base}/public/review/${encodeURIComponent(token)}`).then(async r => { if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || 'This review link is not valid.'); return r.json(); })
      .then(x => { setInfo(x); if (x.google_url) window.location.replace(x.google_url); }).catch(e => setError(e.message));
  }, [token, base]);
  return (
    <div className="min-h-screen bg-slate-50 flex justify-center px-4 py-8 sm:py-12">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-sm ring-1 ring-slate-200 p-6 sm:p-8 h-fit text-center">
        {error ? <><h1 className="text-18 font-semibold text-slate-900">Link not available</h1><p className="text-14 text-slate-600 mt-2">{error}</p></>
          : !info ? <div role="status" className="py-12 flex justify-center text-slate-500"><Loader2 className="animate-spin" aria-label="Loading" /></div> : (
            <>
              {info.logo ? <img src={info.logo} alt="" className="mx-auto w-16 h-16 rounded-full object-cover ring-1 ring-slate-200" /> : <div className="mx-auto w-16 h-16 rounded-full bg-indigo-100 text-indigo-700 flex items-center justify-center text-24 font-bold">{info.name.charAt(0).toUpperCase()}</div>}
              <h1 className="text-22 font-semibold text-slate-900 mt-3">{info.name}</h1>
              {info.google_url ? <><p className="text-14 text-slate-700 mt-2">Google opens now, so you can write your review there.</p>
                <a href={info.google_url} className="mt-5 w-full h-12 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-15 font-semibold inline-flex items-center justify-center gap-2"><ExternalLink size={18} aria-hidden="true" />Write a review on Google</a></>
                : <p className="text-14 text-slate-700 mt-2">To write a review, search for {info.name} on Google Maps and press “Write a review”.</p>}
            </>)}
      </div>
    </div>
  );
}
