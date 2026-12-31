import React from 'react';
import { fmtDateTime } from './seoApi';

const NAMES = { posts: 'posts', reviews: 'reviews', media: 'photos', insights: 'performance figures', search_keywords: 'search terms', special_hours: 'special hours' };

/** When the profile figures on a page were read from Google (short: on the heading line), and what Google did not give that time (problems: said on the page itself). */
export default function SyncNote({ business, short = false, problems = false }) {
  const s = business?.gbp_status || {};
  if (!business?.gbp_location) return null;
  const failed = (s.sync_errors || []).map(k => NAMES[k] || k.replace(/_/g, ' '));
  if (short) return <span className="text-12 text-slate-500" title="When this profile was last read from Google">{s.synced_at ? `Synced ${fmtDateTime(s.synced_at)}` : 'Not synced yet'}</span>;
  if (problems) return failed.length ? <p className="text-12 text-amber-800">Partly synced from Google: {failed.join(', ')} could not be read.</p> : null;
  return (
    <p className={`text-12 ${failed.length ? 'text-amber-800' : 'text-slate-500'}`}>
      Google Business Profile data · {s.synced_at ? `last synced ${fmtDateTime(s.synced_at)}` : 'not synced yet'}
      {failed.length > 0 && ` · partly synced: ${failed.join(', ')} could not be read`}
    </p>
  );
}
