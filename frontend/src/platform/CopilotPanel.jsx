import React, { useState } from 'react';
import { Sparkles, Download } from 'lucide-react';
import { Button, Modal, ErrorNote, useAction, useToast } from './SeoUi';
import { api } from './seoApi';

/**
 * The AI copilot on the dashboard: today's priorities across every client, alerts with their likely
 * cause and next step, and every client's monthly report in one go. Rule-based until an AI key is set.
 */

// Where each kind of priority or alert is handled.
const SCREEN = {
  approvals: ['automation', 'Review drafts'], audit: ['website-audit?tab=report', 'Open audit'], reviews: ['reviews', 'Open reviews'],
  gbp: ['gmb-profile', 'Open profile'], link_google: ['gmb-profile', 'Find on Google'], rank: ['rank-tracking', 'Open rankings'],
  insights: ['reports', 'Open insights'], jobs: ['automation-pipeline', 'Open jobs']
};
const LEVEL = {
  critical: 'bg-red-50 text-red-700 ring-red-200', serious: 'bg-orange-50 text-orange-700 ring-orange-200', warning: 'bg-amber-50 text-amber-700 ring-amber-200'
};
const screen = (action) => SCREEN[action] || SCREEN.audit;

function SourceBadge({ source }) {
  return source === 'ai'
    ? <span className="inline-flex items-center gap-1 text-10.5 font-bold  tracking-wide px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200"><Sparkles size={10} /> AI</span>
    : <span className="text-10.5 font-bold  tracking-wide px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200">Rules</span>;
}

export function ReportsModal({ open, onClose }) {
  const [res, setRes] = useState(null);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const draft = () => run('draft', async () => setRes(await api('/copilot/reports', { method: 'POST' })));
  const download = (r) => run(`pdf${r.business_id}`, async () => {
    const res = await api(r.pdf, { raw: true });
    const href = URL.createObjectURL(await res.blob());
    Object.assign(document.createElement('a'), { href, download: `${r.business}-${r.month}.pdf` }).click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    toast(`${r.business} report downloaded`);
  });
  return (
    <Modal open={open} onClose={onClose} width="max-w-3xl" title="Monthly reports for every client">
      {!res ? (
        <div className="py-4">
          <p className="text-13 text-slate-600">Writes this month's plain-words summary for each active client from their calls, directions, reviews, leads, scores and rankings, ready to send as a PDF.</p>
          <Button className="mt-4" variant="primary" icon={Sparkles} busy={busy === 'draft'} onClick={draft}>Draft all reports</Button>
        </div>
      ) : (
        <div className="space-y-3 max-h-[60vh] overflow-y-auto pr-1">
          <div className="text-12 text-slate-500 flex items-center gap-2"><SourceBadge source={res.ai ? 'ai' : 'rules'} /> {res.reports.length} report{res.reports.length === 1 ? '' : 's'} for {res.reports[0]?.month || 'this month'}</div>
          {res.reports.map(r => (
            <div key={r.business_id} className="rounded ring-1 ring-inset ring-slate-200 px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-13.5 font-semibold text-slate-900">{r.business}</div>
                <div className="flex items-center gap-3 text-12 text-slate-500"><span>{r.calls} calls <span className="text-slate-400">(was {r.previous_calls})</span></span>{r.overall != null && <span>Score {r.overall}</span>}
                  <Button size="sm" icon={Download} busy={busy === `pdf${r.business_id}`} onClick={() => download(r)}>PDF</Button></div>
              </div>
              <p className="mt-1.5 text-12.5 text-slate-700 leading-relaxed">{r.summary}</p>
            </div>
          ))}
        </div>
      )}
      <ErrorNote>{error}</ErrorNote>
      {toastNode}
    </Modal>
  );
}

