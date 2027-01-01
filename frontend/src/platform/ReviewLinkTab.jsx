import React from 'react';
import { ExternalLink } from 'lucide-react';
import { Button, Card, ErrorNote, PageTools, SkCard, SkList } from './SeoUi';
import { useApi } from './seoApi';
import { CopyRow, QrPanel, SocialShare, useCopy } from './ShareKit';

/** Reviews → Review link & QR: bevisibe's own review page for customers, its link, its QR card to print and one-tap sharing. */
export default function ReviewLinkTab({ b }) {
  const link = useApi(`/businesses/${b.id}/review-link`);
  const [done, copy] = useCopy();
  const d = link.data;
  if (!d) return link.error ? <ErrorNote>{link.error.message}</ErrorNote> : <SkCard title="Your review page"><SkList rows={4} /></SkCard>;
  // The live site makes a live link. A copy on a computer makes its own local one, from the address it is open on: a network address in the settings goes stale.
  const path = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/r/${d.token}`;
  const url = d.public_site ? d.share_url : `${window.location.origin}${path}`;
  const local = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(new URL(url).hostname);
  const message = `Hi! Thank you for choosing ${b.name}. Would you share your experience in a short Google review? ${url}`;
  const row = { done, copy };
  return (
    <>
      <PageTools>
        <Button size="sm" icon={ExternalLink} onClick={() => window.open(path, '_blank', 'noopener')}>Preview customer page</Button>
      </PageTools>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card title="Your review page" subtitle="Customers open the link or scan the code, pick what they used, get words they can change, and post on Google.">
          <div className="space-y-4 min-w-0">
            <CopyRow label="Review page link" value={url} k="page" {...row} />
            <SocialShare url={url} message={message} subject={`How was your experience with ${b.name}?`} open={false} />
            <CopyRow label="Message to send" value={message} k="message" mono={false} {...row} />
            {d.google_url
              ? <CopyRow label="Direct Google review link" value={d.google_url} k="google" {...row} />
              : <p className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800">Google has not given a review link for this profile yet. Connect the Google account and sync.</p>}
            {local && <p className="rounded-lg bg-amber-50 px-3 py-2 text-12.5 text-amber-800">This link opens only on your own computer or network. Use the one on the live site for customers.</p>}
          </div>
        </Card>
        <QrPanel b={b} url={url} logo={d.icon} kind="review" />
      </div>
    </>
  );
}
