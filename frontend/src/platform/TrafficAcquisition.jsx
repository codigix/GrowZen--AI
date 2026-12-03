import React, { useEffect, useRef, useState } from 'react';
import { Download, Loader2, Search, X } from 'lucide-react';
import { Card, Button, ErrorNote, Empty } from './SeoUi';
import Select from '../components/Select';
import { api, fmt } from './seoApi';
import { useFilterVersion } from './reportFilter';
import { downloadCsv } from './DataTable';

/**
 * Traffic acquisition, the same report as Analytics' Reports > Acquisition > Traffic acquisition, for the period chosen at the top of the page:
 * pick what to break the sessions down by, search it, click a row to look inside it (a filter chip is added, then pick another breakdown), sort any column, choose how many rows.
 * Data: GET /analytics/ga4/acquisition (Google Analytics 4).
 */
const dur = (s) => { const t = Math.floor(s || 0); const m = Math.floor(t / 60); return m ? `${m}m ${t % 60}s` : `${t}s`; };
const COLS = [
  ['sessions', 'Sessions', (r) => fmt(r.sessions)], ['users', 'Users', (r) => fmt(r.users)], ['new_users', 'New users', (r) => fmt(r.new_users)], ['engaged', 'Engaged sessions', (r) => fmt(r.engaged)],
  ['engagement_rate', 'Engagement rate', (r) => `${r.engagement_rate}%`], ['avg_time', 'Avg engagement time', (r) => dur(r.avg_time)], ['events_per_session', 'Events / session', (r) => r.events_per_session.toFixed(2)],
  ['events', 'Events', (r) => fmt(r.events)], ['key_events', 'Key events', (r) => fmt(r.key_events)],
];
const ROWS = [10, 25, 50, 100, 250];

export default function TrafficAcquisition({ businessId }) {
  const fv = useFilterVersion();
  const [dimension, setDimension] = useState('sessionDefaultChannelGroup');
  const [q, setQ] = useState('');
  const [qLive, setQLive] = useState('');
  const [filters, setFilters] = useState([]); // [{ dim, label, value }]
  const [sort, setSort] = useState({ key: 'sessions', desc: true });
  const [limit, setLimit] = useState(25);
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(true);
  const no = useRef(0);

  useEffect(() => { const t = setTimeout(() => setQLive(q), 350); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    const mine = ++no.current;
    setBusy(true); setErr('');
    const p = new URLSearchParams({ business_id: String(businessId), dimension, q: qLive, sort: sort.key, desc: String(sort.desc), limit: String(limit) });
    filters.forEach(f => p.append('f', `${f.dim}:${f.value}`));
    api(`/analytics/ga4/acquisition?${p}`)
      .then(r => { if (mine === no.current) setData(r); })
      .catch(e => { if (mine === no.current) setErr(e.message || 'Google Analytics did not answer.'); })
      .finally(() => { if (mine === no.current) setBusy(false); });
  }, [businessId, dimension, qLive, filters, sort, limit, fv]);

  const dims = data?.dimensions || {};
  const label = data?.dimension_label || dims[dimension] || '';
  const t = data?.totals;
  const rows = data?.rows || [];
  const drill = (name) => {
    if (!name || filters.length >= 5) return;
    setFilters(prev => [...prev.filter(f => f.dim !== dimension), { dim: dimension, label, value: name }]);
    const next = Object.keys(dims).find(k => k !== dimension && !filters.some(f => f.dim === k) && k !== 'sessionDefaultChannelGroup') || dimension;
    setDimension(dimension === 'sessionDefaultChannelGroup' ? 'sessionSourceMedium' : next);
    setQ('');
  };
  const csv = () => downloadCsv(`traffic-acquisition-${dimension}`, [label, ...COLS.map(c => c[1])], rows.map(r => [r.name, ...COLS.map(c => (typeof r[c[0]] === 'number' ? r[c[0]] : ''))]));
  const th = 'px-3 py-2 text-11 font-semibold uppercase tracking-wide text-slate-500 whitespace-nowrap';

  return (
    <Card title="Traffic acquisition" subtitle={data?.period ? `${data.period.start} to ${data.period.end}. Sessions broken down by what you choose. Click a row to look inside it.` : 'Sessions broken down by what you choose'}
      action={<span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-10.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-100">Google Analytics 4</span>}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-12.5 text-slate-600">Break down by
          <Select className="h-9 w-48 rounded-lg border border-slate-300 bg-white px-2.5 text-13" value={dimension} onChange={e => { setDimension(e.target.value); setQ(''); }} aria-label="Break the sessions down by">
            {Object.entries(dims).length ? Object.entries(dims).map(([k, l]) => <option key={k} value={k}>{l}</option>) : <option value={dimension}>{label || 'Channel group'}</option>}
          </Select>
        </label>
        <label className="relative min-w-[180px] max-w-xs flex-1"><Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${label.toLowerCase() || 'rows'}`} aria-label="Search the rows" className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 text-13 outline-none focus:border-indigo-500" /></label>
        {filters.map(f => <button key={f.dim} type="button" onClick={() => setFilters(filters.filter(x => x.dim !== f.dim))} title="Remove this filter" className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-12.5 font-semibold text-indigo-700 ring-1 ring-indigo-200">{f.label}: {f.value}<X size={12} /></button>)}
        {filters.length > 0 && <button type="button" onClick={() => setFilters([])} className="cursor-pointer text-12.5 text-slate-500 hover:text-slate-800">Clear filters</button>}
        <span className="flex-1" />
        {busy && <Loader2 size={15} className="animate-spin text-indigo-600" />}
        <label className="flex items-center gap-1.5 text-12.5 text-slate-600">Rows
          <Select className="h-9 w-20 rounded-lg border border-slate-300 bg-white px-2 text-13" value={limit} onChange={e => setLimit(Number(e.target.value))} aria-label="Rows to show">{ROWS.map(n => <option key={n} value={n}>{n}</option>)}</Select>
        </label>
        <Button size="sm" icon={Download} onClick={csv} disabled={!rows.length} title="Download the rows shown as a CSV file">CSV</Button>
      </div>
      {err && <ErrorNote>{err}</ErrorNote>}
      {!err && data && !rows.length && !busy && <Empty>No sessions for this period and filter.</Empty>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-13">
            <thead>
              <tr className="border-b border-slate-200">
                <th className={`${th} text-left`}>{label}</th>
                {COLS.map(([k, l]) => <th key={k} className={`${th} text-right`} aria-sort={sort.key === k ? (sort.desc ? 'descending' : 'ascending') : 'none'}><button type="button" onClick={() => setSort(s => ({ key: k, desc: s.key === k ? !s.desc : true }))} className="cursor-pointer uppercase tracking-wide hover:text-slate-800">{l}{sort.key === k ? (sort.desc ? ' ↓' : ' ↑') : ''}</button></th>)}
              </tr>
              {t && (
                <tr className="bg-slate-50 font-semibold text-slate-900">
                  <td className="px-3 py-2">Total</td>
                  {COLS.map(([k, , f]) => <td key={k} className="px-3 py-2 text-right tabular-nums">{f(t)}</td>)}
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(r => (
                <tr key={r.name} className="cursor-pointer hover:bg-indigo-50/40" onClick={() => drill(r.name)} title={`Look inside ${r.name || '(not set)'}`}>
                  <td className="max-w-[320px] truncate px-3 py-2 text-slate-800">{r.name || '(not set)'}</td>
                  {COLS.map(([k, , f]) => <td key={k} className="px-3 py-2 text-right tabular-nums text-slate-700">{k === 'sessions' && t?.sessions ? <div className="min-w-[88px]"><div>{f(r)} <span className="text-11.5 text-slate-400">({((100 * r.sessions) / t.sessions).toFixed(1)}%)</span></div><div className="mt-1 h-1 rounded-full bg-slate-100"><div className="h-1 rounded-full bg-indigo-400" style={{ width: `${Math.min(100, (100 * r.sessions) / t.sessions)}%` }} /></div></div> : f(r)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-12 text-slate-500">Showing {rows.length} row{rows.length === 1 ? '' : 's'}{rows.length >= limit ? `, the top ${limit}. Raise “Rows” to see more.` : '.'}</p>
        </div>
      )}
    </Card>
  );
}
