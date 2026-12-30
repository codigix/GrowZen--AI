import React from 'react';
import { fmtDateTime } from './seoApi';

const NAMES = { posts: 'posts', reviews: 'reviews', media: 'photos', insights: 'performance figures', search_keywords: 'search terms', special_hours: 'special hours' };

/** Where the profile figures on a page come from, when they were read, and what Google did not give that time. */
export default function SyncNote({ business }) {
  const s = business?.gbp_status || {};
  if (!business?.gbp_location) return null;
  const failed = (s.sync_errors || []).map(k => NAMES[k] || k.replace(/_/g, ' '));
  return (
    <p className={`text-12 ${failed.length ? 'text-amber-800' : 'text-slate-500'}`}>
      Google Business Profile data · {s.synced_at ? `last synced ${fmtDateTime(s.synced_at)}` : 'not synced yet'}
      {failed.length > 0 && ` · partly synced: ${failed.join(', ')} could not be read`}
    </p>
  );
}
