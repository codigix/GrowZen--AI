import React, { useState } from 'react';
import { Eraser, Loader2, CheckCircle2 } from 'lucide-react';
import { Modal, Button } from './SeoUi';
import { api, clearApiCache } from './seoApi';

const CLEARED = ['The Google search and traffic readings kept for this project (they are read from Google again)', 'The website audits held in memory (the next audit builds them again)',
    'Pages the website no longer has (left its sitemap or answer 404/410), with their saved X-Ray reports and Google position history', 'The screens this browser remembered for this project'];
const KEPT = ['Keywords, articles, fixes, plans, reports, reviews and leads', 'Score history, the audit trend, the autopilot’s runs and the summary of the last audit (when it ran, the score and the problem counts)', 'Connections and settings'];

/** Drops what the software only remembers, so every screen shows the project as it is now. Saved work is never deleted. */
export default function ClearCacheButton({ b }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  const [error, setError] = useState('');

  const run = async () => {
    setBusy(true); setError('');
    try {
      const r = await api(`/businesses/${b.id}/clear-cache`, { method: 'POST', body: {} });
      clearApiCache();
      try { Object.keys(sessionStorage).filter(k => k.startsWith(`growzen.siteImages.${b.id}.`)).forEach(k => sessionStorage.removeItem(k)); } catch { /* ignore */ }
      setDone(r.cleared || {});
      setTimeout(() => window.location.reload(), 1200);
    } catch (e) { setError(e.message || 'Could not clear the cache.'); } finally { setBusy(false); }
  };

  return (
    <>
      <button type="button" onClick={() => { setDone(null); setError(''); setOpen(true); }} title="Remove what the software only remembers for this project" className="inline-flex h-9 items-center gap-1.5 rounded border border-slate-300 bg-white px-3 text-13 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"><Eraser size={14} />Clear cache</button>
      <Modal open={open} onClose={() => !busy && setOpen(false)} width="max-w-lg" title="Clear the cache of this project">
        {done ? (
          <div className="flex items-start gap-2 text-13 text-emerald-800"><CheckCircle2 size={16} className="mt-0.5 shrink-0" /><span>Cleared: {done.google_readings || 0} Google reading{done.google_readings === 1 ? '' : 's'}, {done.audits_in_memory || 0} audit{done.audits_in_memory === 1 ? '' : 's'} in memory, {done.removed_pages || 0} removed page{done.removed_pages === 1 ? '' : 's'}. Reloading the page…</span></div>
        ) : (
          <div className="space-y-4 text-13 text-slate-700">
            <p>Use this when a screen still shows something that was changed or removed. The page reads everything again afterwards.</p>
            <div><div className="mb-1 font-semibold text-slate-900">This clears</div><ul className="list-disc space-y-1 pl-5">{CLEARED.map(x => <li key={x}>{x}</li>)}</ul></div>
            <div><div className="mb-1 font-semibold text-slate-900">This never deletes</div><ul className="list-disc space-y-1 pl-5">{KEPT.map(x => <li key={x}>{x}</li>)}</ul></div>
            {error && <p className="rounded bg-red-50 px-3 py-2 text-red-700" role="alert">{error}</p>}
            <div className="flex justify-end gap-2 pt-1"><Button onClick={() => setOpen(false)} disabled={busy}>Cancel</Button><Button variant="primary" icon={busy ? Loader2 : Eraser} disabled={busy} onClick={run}>{busy ? 'Clearing…' : 'Clear cache'}</Button></div>
          </div>
        )}
      </Modal>
    </>
  );
}
