import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, MapPin, RefreshCw } from 'lucide-react';
import { Card, Button, ErrorNote, useAction, useToast } from './SeoUi';
import { api } from './seoApi';
import { usePager, Pager } from './DataTable';

const ISSUE_TONE = (i) => (i === 'Not Present' ? 'bg-rose-50 text-rose-700' : /^(Wrong|No) /.test(i) ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600');

/** The local listings scan: every directory with what is wrong on it (not present, wrong address, wrong or missing phone), what it shows, and a button that opens every saved listing link and compares it with the profile. */
export default function LocalScan({ b, ov }) {
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [f, setF] = useState('');
  const rows = ov.data?.directories || [];
  const reload = () => ov.reload(true);
  const fix = rows.filter(r => (r.issues || []).length);
  const shown = useMemo(() => rows.filter(r => !f || (f === 'ok' ? !(r.issues || []).length : (r.issues || []).includes(f))), [rows, f]);
  const pg = usePager(shown, { size: 10, resetKey: f });
  const pct = rows.length ? Math.round((100 * (rows.length - fix.length)) / rows.length) : 0;
  const level = pct >= 80 ? ['Good', 'text-emerald-600'] : pct >= 50 ? ['Fair', 'text-amber-600'] : ['Poor', 'text-rose-600'];
  const kinds = ['Not Present', 'Wrong Address', 'Wrong Phone Number', 'No Phone Number'].filter(k => rows.some(r => (r.issues || []).includes(k)));
  const scan = () => run('scan', async () => { const r = await api(`/businesses/${b.id}/citations/scan`, { method: 'POST' }); toast(r.checked ? `${r.checked} listings checked${r.failed ? `, ${r.failed} could not be opened` : ''}.` : 'No listing has a link to check yet. Add the listing links on the Citations page.'); reload(); });
  return (
    <Card pad={false}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-slate-100 px-5 py-3">
        <div><div className="text-12 text-slate-500">Online presence</div><div className={`text-18 font-bold ${level[1]}`}>{level[0]} <span className="text-13 font-normal text-slate-500">{pct}% of listings correct</span></div></div>
        <div><div className="text-12 text-slate-500">Listings to fix</div><div className="text-18 font-bold text-slate-900">{fix.length} <span className="text-13 font-normal text-slate-500">/ {rows.length}</span></div></div>
        <div className="min-w-[220px] flex-1"><div className="flex items-center gap-1 text-14 font-semibold text-slate-900"><MapPin size={14} />{ov.data.nap?.name}</div><div className="truncate text-12 text-slate-500">{[ov.data.nap?.address, ov.data.nap?.phone].filter(Boolean).join(' · ') || 'Add the address and phone in the business profile'}</div></div>
        <Button size="sm" icon={RefreshCw} busy={busy === 'scan'} onClick={scan}>Scan listings</Button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-2.5">
        {[['', `All ${rows.length}`], ...kinds.map(k => [k, `${k} ${rows.filter(r => (r.issues || []).includes(k)).length}`]), ['ok', `Correct ${rows.length - fix.length}`]].map(([k, l]) => (
          <button key={k} type="button" aria-pressed={f === k} onClick={() => setF(k)} className={`cursor-pointer rounded-full px-3 py-1 text-12.5 ring-1 ring-inset ${f === k ? 'bg-indigo-50 font-semibold text-indigo-700 ring-indigo-300' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}>{l}</button>))}
        <Link to="/off-page-seo" className="ml-auto text-12.5 font-semibold text-indigo-700 hover:underline">Manage listing links</Link>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-13">
          <thead className="bg-slate-50 text-12 text-slate-600"><tr><th className="p-2.5 pl-5 text-left font-semibold">Directory</th><th className="p-2.5 text-left font-semibold">Status</th><th className="p-2.5 pr-5 text-left font-semibold">Details</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {!pg.rows.length && <tr><td colSpan={3} className="px-5 py-8 text-center text-slate-500">Nothing matches.</td></tr>}
            {pg.rows.map(r => {
              const iss = r.issues || [];
              const fd = r.found || {};
              const detail = r.status === 'listed' && !iss.length ? 'Name, phone and address match your profile.' : iss.includes('Not Present') ? 'Missed opportunity: not listed here yet.' : [fd.name, fd.phone, r.note].filter(Boolean).join(' · ') || 'Not checked yet. Add the listing link, then scan.';
              return (
                <tr key={r.key} className="align-top hover:bg-slate-50">
                  <td className="p-2.5 pl-5 font-semibold text-slate-900">{r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">{r.label}</a> : r.label}<div className="text-11.5 font-normal text-slate-500">{r.kind_label}</div></td>
                  <td className="p-2.5"><div className="flex flex-wrap gap-1">{iss.length ? iss.map(i => <span key={i} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-12 font-semibold ${ISSUE_TONE(i)}`}>{i}</span>) : <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-12 font-semibold text-emerald-700"><CheckCircle2 size={12} />Correct</span>}</div></td>
                  <td className="p-2.5 pr-5 text-slate-600">{detail}</td>
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      <Pager p={pg} label="directories" sizes={[10, 25, 50]} />
      <p className="border-t border-slate-100 px-5 py-2 text-12 text-slate-500">Source: the listing pages themselves, opened by this software and compared with your profile. A directory without a saved link shows what the Google search found, or "Not Present".</p>
      {toastNode}
    </Card>
  );
}

