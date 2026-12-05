import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { CheckCircle2, ExternalLink, ShieldAlert, Target, TrendingUp } from 'lucide-react';
import { Card, Badge, Segmented } from './SeoUi';
import { useApi } from './seoApi';
import DataTable from './DataTable';

/** Which parts of the fix plan belong to each area. The fix plan scores and lists real findings from page checks, the audit and the profile. */
const FIX_AREAS = { seo: ['seo', 'local'], aeo: ['aeo'], geo: ['geo'], gmb: ['gmb', 'local'], sxo: ['seo'] };
/** SXO has no checks of its own: it reads the website findings that decide the visitor's experience (speed, mobile, images, broken pages, readability). */
const SXO_RE = /speed|perf|vital|lcp|cls|mobile|viewport|image|alt|redirect|broken|404|heading|h1|readab|title|description|link/i;
const SEV = { critical: ['red', 'Critical'], serious: ['red', 'Serious'], warning: ['amber', 'Warning'], info: ['gray', 'Note'] };
const AREA_NAME = { seo: 'Website SEO', aeo: 'Answer engines', geo: 'AI search', gmb: 'Google profile', local: 'Listings', chatgpt: 'ChatGPT' };

const when = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
const Stat = ({ label, value, sub, tone = 'text-slate-900' }) => (
  <div className="min-w-0 rounded-xl bg-white p-3.5 ring-1 ring-slate-200"><div className="text-12 font-semibold text-slate-500">{label}</div><div className={`mt-0.5 text-24 font-bold tabular-nums leading-tight ${tone}`}>{value}</div><div className="text-11.5 text-slate-500">{sub}</div></div>
);

/** One area's own numbers: how far it has come, what is still wrong, what has been fixed. Every figure is read from the fix plan; nothing is invented. */
export default function AreaReport({ b, area, color, name }) {
  const r = useApi(`/businesses/${b.id}/fix-plan`);
  const [show, setShow] = useState('open');
  const mine = FIX_AREAS[area] || [];
  const d = r.data;
  const pick = (x) => mine.includes(x.area) && (area !== 'sxo' || SXO_RE.test(`${x.key} ${x.title}`));
  const open = useMemo(() => (d?.open || []).filter(pick), [d, area]); // eslint-disable-line react-hooks/exhaustive-deps
  const closed = useMemo(() => (d?.closed || []).filter(pick), [d, area]); // eslint-disable-line react-hooks/exhaustive-deps
  const scored = (d?.areas || []).filter(a => mine.includes(a.key) && a.scored);
  const main = scored[0];
  const history = (main?.history || []).map(h => ({ at: when(h.at), score: h.score }));
  const total = open.length + closed.length;
  const donePct = total ? Math.round((closed.length / total) * 100) : null;
  const sev = (k) => open.filter(x => x.severity === k).length;
  const potential = scored.length === 1 ? main?.score?.potential : null;

  if (r.error) return null;
  if (!d) return <div className="h-40 animate-pulse rounded-xl bg-slate-100" role="status" aria-busy="true" />;
  if (!d.has_website && area !== 'gmb') return null;

  const rows = show === 'open' ? open : closed;
  const columns = [
    { id: 'sev', header: 'Priority', value: x => ['critical', 'serious', 'warning', 'info'].indexOf(x.severity), cell: x => <Badge tone={(SEV[x.severity] || SEV.info)[0]}>{(SEV[x.severity] || SEV.info)[1]}</Badge>, className: 'px-3 py-2.5 whitespace-nowrap' },
    { id: 'title', header: 'What to change', value: x => x.title, cell: x => <div className="min-w-[260px] max-w-[460px]"><div className="font-semibold text-slate-900">{x.title}</div>{x.why && <div className="mt-0.5 line-clamp-2 text-12 text-slate-500">{x.why}</div>}</div>, className: 'px-3 py-2.5' },
    ...(mine.length > 1 ? [{ id: 'area', header: 'Part', value: x => x.area_label || AREA_NAME[x.area] || x.area, cell: x => <span className="whitespace-nowrap text-12.5 text-slate-600">{x.area_label || AREA_NAME[x.area] || x.area}</span>, className: 'px-3 py-2.5' }] : []),
    { id: 'page', header: 'Where', value: x => x.page || '', cell: x => (x.page ? <a href={x.page} target="_blank" rel="noreferrer" className="inline-flex max-w-[220px] items-center gap-1 truncate text-indigo-700 hover:underline">{x.page.replace(/^https?:\/\/(www\.)?/, '')}<ExternalLink size={11} /></a> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5' },
    ...(show === 'open' ? [
      { id: 'points', header: 'Worth', right: true, value: x => x.points ?? -1, cell: x => (x.points ? <span className="font-semibold text-emerald-700">+{x.points}</span> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5 tabular-nums whitespace-nowrap' },
      { id: 'due', header: 'Due', value: x => x.due_on || '', cell: x => (x.due_on ? <span className={x.overdue ? 'font-semibold text-rose-600' : 'text-slate-600'}>{x.overdue ? 'Overdue · ' : ''}{when(x.due_on)}</span> : <span className="text-slate-300">—</span>), className: 'px-3 py-2.5 whitespace-nowrap' },
    ] : [{ id: 'done', header: 'Fixed', value: x => x.verified_at || '', cell: x => <span className="text-emerald-700">{x.verified_at ? when(x.verified_at) : 'Confirmed'}</span>, className: 'px-3 py-2.5 whitespace-nowrap' }]),
    { id: 'go', header: '', cell: x => (x.link ? <Link to={x.link} className="inline-flex h-8 items-center rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700">Fix</Link> : null), className: 'px-3 py-2.5 text-right' },
  ];

  return (
    <div className="space-y-3" aria-label={`${name} progress and problems`}>
      <div className={`grid grid-cols-1 gap-3 ${history.length > 1 ? 'xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]' : ''}`}>
        <div className="min-w-0 space-y-3">
          {total > 0 && (
            <div className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200">
              <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-12.5"><span className="font-semibold text-slate-800">{closed.length} fixed</span><span className="text-slate-500">of {total} problems · {donePct}%</span>{open.reduce((n, x) => n + (x.points || 0), 0) > 0 && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-11.5 font-semibold text-emerald-700">+{Math.round(open.reduce((n, x) => n + (x.points || 0), 0))} points to win</span>}
                <span className="ml-auto flex flex-wrap gap-1.5 text-11.5">{[['critical', 'critical', 'bg-red-50 text-red-700'], ['serious', 'serious', 'bg-orange-50 text-orange-700'], ['warning', 'warnings', 'bg-amber-50 text-amber-800'], ['info', 'notes', 'bg-slate-100 text-slate-600']].map(([k, l, c]) => sev(k) > 0 && <span key={k} className={`rounded-full px-2 py-0.5 font-semibold ${c}`}>{sev(k)} {l}</span>)}</span></div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${closed.length} fixed, ${open.length} open`}><div className="bg-emerald-500" style={{ width: `${donePct}%` }} /><div className="bg-rose-300" style={{ width: `${100 - donePct}%` }} /></div>
            </div>)}
          <Card pad={false} title={show === 'open' ? 'Problems to fix' : 'Fixed so far'} subtitle={area === 'sxo' ? 'The website findings that shape the visitor’s experience.' : `Every change ${name} still needs, most serious first.`}
          action={<Segmented size="sm" label="Problems or fixed" value={show} onChange={setShow} options={[{ id: 'open', label: 'Open', count: open.length, tone: open.length ? 'red' : undefined }, { id: 'closed', label: 'Fixed', count: closed.length, tone: closed.length ? 'green' : undefined }]} />}>
          {rows.length ? (
            <DataTable bare rows={rows} rowKey={x => x.id ?? x.key} columns={columns} pageSize={10} sizes={[10, 25, 50]} search={rows.length > 10} searchPlaceholder="Search problems" columnsMenu={false} serial={false} exportName={`${area}-${show === 'open' ? 'problems' : 'fixed'}-${b.name}`} label="problems" minWidth={680} />
          ) : (
            <div className="flex flex-col items-center gap-1 px-5 py-10 text-center text-13 text-slate-500">
              {show === 'open' ? <CheckCircle2 size={22} className="text-emerald-500" /> : <Target size={22} className="text-slate-300" />}
              {show === 'open' ? (total ? 'No open problems in this area.' : 'No problems are recorded for this area yet. Scan the homepage from the fix plan to find them.') : 'Nothing has been fixed yet: a problem moves here when a real check confirms the change.'}
              {show === 'open' && !total && <Link to="/fix-plan/seo" className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-md bg-slate-900 px-3 text-12.5 font-semibold text-white hover:bg-slate-700"><ShieldAlert size={13} />Open the fix plan</Link>}
            </div>)}
        </Card>
        </div>
        {history.length > 1 && (
          <Card title="Score over time" subtitle={`${name} at each check`}>
          {(
            <div className="h-44">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history} margin={{ top: 6, right: 8, left: -14, bottom: 0 }}>
                  <defs><linearGradient id={`ar-${area}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity={0.28} /><stop offset="100%" stopColor={color} stopOpacity={0.02} /></linearGradient></defs>
                  <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 4" vertical={false} />
                  <XAxis dataKey="at" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={36} />
                  <Tooltip formatter={(v) => [v, 'Score']} />
                  <Area type="monotone" dataKey="score" stroke={color} strokeWidth={2} fill={`url(#ar-${area})`} dot={{ r: 3 }} isAnimationActive={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
            {main?.score?.scanned_at && <p className="mt-2 text-11.5 text-slate-400">Last check: {when(main.score.scanned_at)}</p>}
          </Card>)}
      </div>
    </div>
  );
}
