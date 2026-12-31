import React, { useState } from 'react';
import { Send } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, inputCls, useAction } from './SeoUi';
import { api, useApi, fmtDateTime } from './seoApi';

const STATUS = { queued: ['Waiting to send', 'gray'], sent: ['Sent', 'blue'], reminded: ['Reminded', 'green'], opted_out: ['Opted out', 'amber'], failed: ['Could not be sent', 'red'] };

// "name, email" per line (or just the email), the way a spreadsheet pastes.
const parse = (text) => text.split(/\r?\n/).map(line => line.split(/[,;\t]/).map(x => x.trim()).filter(Boolean)).filter(c => c.length)
  .map(c => { const email = c.find(x => x.includes('@')) || c[c.length - 1]; return { email, name: c.find(x => x !== email) || '' }; })
  .filter(p => !/^e-?mail$/i.test(p.email));

/** Review requests that bevisibe emails itself, with one reminder. */
export default function ReviewRequestsCard({ b }) {
  const list = useApi(`/businesses/${b.id}/review-requests`);
  const [text, setText] = useState('');
  const [consent, setConsent] = useState(false);
  const [note, setNote] = useState('');
  const [busy, error, run] = useAction();
  const people = parse(text);
  const send = () => run('send', async () => {
    const r = await api(`/businesses/${b.id}/review-requests`, { method: 'POST', body: { people: people.slice(0, 200), consent } });
    setNote(`${r.added} added.${r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped.slice(0, 3).map(s => `${s.email} (${s.why})`).join(', ')}.` : ''}`);
    setText(''); setConsent(false); await list.reload(true);
  });
  const d = list.data;
  return (
    <Card title="Email review requests" subtitle={`bevisibe sends your review link to ${d?.per_day || 'a few'} customers a day, so reviews arrive steadily. It reminds once after 3 days and never writes to anyone who opted out`}>
      <div className="space-y-3">
        {d?.not_ready && <p className="text-12.5 text-amber-800 bg-amber-50 rounded-lg px-3 py-2">{d.not_ready} Requests you add now wait until this is fixed.</p>}
        <textarea className={`${inputCls} min-h-24`} value={text} onChange={e => setText(e.target.value)} aria-label="Customers, one per line" placeholder={'One customer per line: name, email\nAsha Patil, asha@example.com'} />
        <label className="flex items-start gap-2 text-12.5 text-slate-700"><input type="checkbox" className="mt-0.5" checked={consent} onChange={e => setConsent(e.target.checked)} />These customers agreed to receive email from us.</label>
        <Button variant="primary" icon={Send} busy={busy === 'send'} disabled={!people.length || !consent || people.length > 200} onClick={send}>Send to {people.length || 0} customer{people.length === 1 ? '' : 's'}</Button>
        {people.length > 200 && <p className="text-12 text-amber-800">200 at a time at most.</p>}
        {note && <p className="text-12.5 text-slate-700" role="status">{note}</p>}
        <ErrorNote>{error || list.error?.message}</ErrorNote>
        {d?.items.length > 0 && <ul className="divide-y divide-slate-100 max-h-72 overflow-auto">{d.items.map(r => (
          <li key={r.id} className="py-2 flex items-center gap-2 text-12.5"><span className="min-w-0 flex-1 truncate text-slate-800">{r.name ? `${r.name} · ` : ''}{r.email}</span>
            {r.sent_at && <span className="text-slate-400">{fmtDateTime(r.sent_at)}</span>}<Badge tone={(STATUS[r.status] || [])[1]} title={r.error || undefined}>{(STATUS[r.status] || [r.status])[0]}</Badge></li>))}</ul>}
      </div>
    </Card>
  );
}
