import { fmtDateTime } from './seoApi';
import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, MapPin, Star, CheckCircle2, AlertTriangle, XCircle, Info, ExternalLink, Plus, ArrowLeft, Download, ThumbsUp, Bug } from 'lucide-react';
import { SeoShell, Card, Button, ErrorNote, SkList, useAction } from './SeoUi';
import { api } from './seoApi';

const tone = (s) => (s == null ? 'slate' : s >= 75 ? 'green' : s >= 55 ? 'amber' : 'red');
const COL = { green: ['#16a34a', 'bg-emerald-50 text-emerald-700'], amber: ['#d97706', 'bg-amber-50 text-amber-700'], red: ['#dc2626', 'bg-red-50 text-red-700'], slate: ['#94a3b8', 'bg-slate-50 text-slate-500'] };
const PRIO = { High: 'bg-red-50 text-red-700', Medium: 'bg-amber-50 text-amber-700', Low: 'bg-emerald-50 text-emerald-700' };
const ST = { good: [CheckCircle2, 'text-emerald-600', 'Good'], warn: [AlertTriangle, 'text-amber-500', 'Improve'], bad: [XCircle, 'text-red-500', 'Fix'], info: [Info, 'text-slate-400', 'Info'] };

function Ring({ score, size = 104 }) {
  const r = (size - 12) / 2, c = 2 * Math.PI * r, col = COL[tone(score)][0];
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#f1f5f9" strokeWidth="10" /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={col} strokeWidth="10" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - (score || 0) / 100)} /></svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-28 font-bold tabular-nums text-slate-900 leading-none">{score ?? '—'}</span><span className="text-11 text-slate-400">/100</span></div>
    </div>
  );
}

const byArea = (list) => { const m = new Map(); list.forEach(x => { const a = x.area || 'Profile'; if (!m.has(a)) m.set(a, []); m.get(a).push(x); }); return [...m.entries()]; };

export function Report({ r, onBack, publicView = false }) {
  const [pdf, setPdf] = useState(false);
  const download = async () => { setPdf(true); try { await (await import('./gmbQuickPdf')).downloadGmbQuickPdf(r); } finally { setPdf(false); } };
  const col = COL[tone(r.score)];
  const c = r.competitors;
  const good = r.checks.filter(x => x.weight && x.status === 'good').length, scored = r.checks.filter(x => x.weight).length;
  return (
    <div className="space-y-4">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-13 font-semibold text-indigo-700 hover:underline cursor-pointer"><ArrowLeft size={14} />Audit another business</button>
      <p className="text-12 text-slate-500">bevisibe's own score, not a Google score. Read from the public Google listing{r.owner_checked ? " and this profile's connected data" : ''}{r.checked_at ? ` on ${fmtDateTime(r.checked_at)}` : ''}.</p>
      <Card>
        <div className="flex flex-wrap items-center gap-5">
          <Ring score={r.score} />
          <div className="min-w-[240px] flex-1">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-20 font-bold text-slate-900">{r.name}</h2><span className={`rounded-full px-2.5 py-0.5 text-12 font-semibold ${col[1]}`}>{r.verdict}</span></div>
            <div className="text-13 text-slate-500 mt-0.5">{[r.category, r.address].filter(Boolean).join(' · ')}</div>
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-13 text-slate-700"><span className="inline-flex items-center gap-1"><Star size={14} className="text-amber-500" /><b>{r.rating ?? '—'}</b> rating</span><span><b>{r.reviews}</b> reviews</span><span><b>{r.photos >= 10 ? '10+' : r.photos}</b> photos</span><span>{good} of {scored} checks pass</span></div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" icon={Download} busy={pdf} onClick={download}>Download report (PDF)</Button>
            {r.maps_url && <a href={r.maps_url} target="_blank" rel="noreferrer"><Button icon={ExternalLink}>Open on Google Maps</Button></a>}
            {!publicView && <Link to="/gmb-profile/onboarding"><Button icon={Plus}>Onboard this business</Button></Link>}
          </div>
        </div>
      </Card>

      {(r.benchmark || []).length > 0 && (
        <Card title="You against nearby competitors" subtitle={`Marks = the share of the ${c.count} nearby businesses this profile beats or equals. Competitive marks ${r.competitive_score ?? '—'}/100 and profile completeness ${r.profile_score ?? '—'}/100 make the score above (70% / 30%).`}>
          <div className="space-y-3">
            {r.benchmark.map(m => { const k = COL[tone(m.marks)]; const num = m.unit != null; return (
              <div key={m.key} className="grid grid-cols-12 items-center gap-3">
                <div className="col-span-12 sm:col-span-3"><div className="text-13 font-semibold text-slate-900">{m.label}</div><div className="text-12 text-slate-500">Rank {m.rank} of {m.of}</div></div>
                <div className="col-span-12 sm:col-span-5"><div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full" style={{ width: `${Math.max(m.marks, 3)}%`, background: k[0] }} /></div></div>
                <div className="col-span-8 sm:col-span-3 text-12.5 text-slate-600">{num ? <>You <b className="text-slate-900">{m.you}</b> · avg {m.avg} · best {m.best}</> : <>{m.you ? 'You have it' : 'You do not have it'} · {m.have} of {m.competitors} nearby do</>}</div>
                <div className="col-span-4 sm:col-span-1 text-right"><span className={`rounded-full px-2 py-0.5 text-12 font-bold ${k[1]}`}>{m.marks}</span></div>
              </div>); })}
          </div>
        </Card>)}

      <Card title="Report card by area" subtitle={`${r.improve_count ?? r.problems.length} thing${(r.improve_count ?? r.problems.length) === 1 ? '' : 's'} to improve, ${r.wins.length} working. ${r.owner_checked ? '' : 'Replies, posts and services are not public, so they are listed under "Check these when you onboard".'}`}>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {(r.report_card || []).map(a => { const k = COL[tone(a.score)]; return (
            <div key={a.area} className="rounded-lg border border-slate-200 p-3">
              <div className="flex items-center justify-between gap-2"><span className="text-13 font-semibold text-slate-900">{a.area}</span><span className={`rounded-full px-2 py-0.5 text-12 font-bold ${k[1]}`}>{a.score}</span></div>
              <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-current" style={{ width: `${a.score}%`, color: k[0] }} /></div>
              <div className="mt-2 flex gap-3 text-12"><span className="text-rose-600">{a.problems} to improve</span><span className="text-emerald-600">{a.wins} working</span></div>
            </div>); })}
        </div>
      </Card>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <Card title={`Problems found (${r.problems.length})`} subtitle="The bugs on this profile, biggest first.">
          {r.problems.length === 0 ? <p className="text-13 text-slate-500 py-3 flex items-center gap-2"><CheckCircle2 size={15} className="text-emerald-600" />No problems were found in the public data. Check the owner-only items below.</p> : (
            <ol className="divide-y divide-slate-100">
              {r.problems.map((t, i) => (
                <li key={t.key} title={t.area} className="flex items-start gap-3 py-3"><span className="w-6 h-6 rounded-full bg-red-50 text-red-600 flex items-center justify-center shrink-0"><Bug size={13} /></span>
                  <div className="min-w-0 flex-1"><div className="text-11 font-semibold uppercase tracking-wide text-slate-400">{t.area}</div><div className="text-13 font-semibold text-slate-900">{t.label}</div><div className="text-12.5 text-slate-600">{t.detail}</div></div>
                  <span className={`rounded-full px-2 py-0.5 text-11.5 font-semibold ${PRIO[t.priority]}`}>{t.priority}</span></li>))}
            </ol>)}
        </Card>
        <Card title={`What is working (${r.wins.length})`} subtitle="The strengths to keep and to show the client.">
          {r.wins.length === 0 ? <p className="text-13 text-slate-500 py-3">Nothing stands out yet.</p> : (
            <ul className="divide-y divide-slate-100">
              {r.wins.map(w => <li key={w.key} className="flex items-start gap-3 py-3"><span className="w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0"><ThumbsUp size={13} /></span><div className="min-w-0 flex-1"><div className="text-11 font-semibold uppercase tracking-wide text-slate-400">{w.area}</div><div className="text-13 font-semibold text-slate-900">{w.label}</div><div className="text-12.5 text-slate-600">{w.detail}</div></div></li>)}
            </ul>)}
        </Card>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <Card title="All profile checks" subtitle={r.owner_checked ? "Public listing plus this profile's connected data (replies, services, posts)." : "Each one is read from the public listing."}>
          <ul className="divide-y divide-slate-100">
            {r.checks.map(x => { const [I, cls] = ST[x.status]; return (
              <li key={x.key} className="flex items-start gap-3 py-2.5"><I size={16} className={`mt-0.5 shrink-0 ${cls}`} /><div className="min-w-0 flex-1"><div className="text-13 font-medium text-slate-900">{x.label}</div><div className="text-12.5 text-slate-500 break-words">{x.detail}</div></div></li>); })}
          </ul>
        </Card>
        <div className="space-y-4">
          <Card title="Competitors nearby" subtitle={c.count ? `${c.count} similar businesses within 5 km. They average ${c.avg_rating ?? '—'} stars; the middle one has ${c.median_reviews} reviews.` : 'No similar business was found nearby.'}>
            {c.list.length > 0 && (
              <div className="overflow-x-auto"><table className="w-full text-13"><thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="p-2 text-left font-semibold">Business</th><th className="p-2 text-center font-semibold">Rating</th><th className="p-2 text-center font-semibold">Reviews</th><th className="p-2 text-center font-semibold">Website</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-indigo-50/50"><td className="p-2 font-semibold text-slate-900">{r.name} (this business)</td><td className="p-2 text-center tabular-nums">{r.rating ?? '—'}</td><td className="p-2 text-center tabular-nums">{r.reviews}</td><td className="p-2 text-center">{r.checks.find(x => x.key === 'website')?.status === 'good' ? 'Yes' : 'No'}</td></tr>
                  {c.list.map(x => <tr key={x.name + x.address}><td className="p-2">{x.maps_url ? <a href={x.maps_url} target="_blank" rel="noreferrer" className="text-slate-800 hover:text-indigo-700">{x.name}</a> : x.name}</td><td className="p-2 text-center tabular-nums">{x.rating ?? '—'}</td><td className="p-2 text-center tabular-nums">{x.reviews}</td><td className="p-2 text-center">{x.website ? 'Yes' : 'No'}</td></tr>)}
                </tbody></table></div>)}
          </Card>
          {r.recent_reviews.length > 0 && (
            <Card title="Reviews Google shows" subtitle="A sample of up to 5 of the most relevant reviews.">
              <ul className="space-y-3">{r.recent_reviews.map((v, i) => <li key={i} className="text-13"><div className="flex items-center gap-2"><b className="text-slate-900">{v.author || 'Customer'}</b><span className="inline-flex items-center gap-0.5 text-amber-600"><Star size={12} />{v.rating}</span><span className="text-12 text-slate-400">{v.when}</span></div>{v.text && <p className="text-slate-600 mt-0.5 line-clamp-3">{v.text}</p>}</li>)}</ul>
            </Card>)}
          {(r.to_verify || []).length > 0 && (
            <Card title="Check these when you onboard" subtitle="Google does not publish them, so a high score above does not mean they are fine. They are often where the real bugs are.">
              <ul className="space-y-3">{r.to_verify.map(x => <li key={x.label} className="flex items-start gap-3"><span className="w-6 h-6 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center shrink-0 text-12 font-bold">?</span><div><div className="text-13 font-semibold text-slate-900">{x.label}</div><div className="text-12.5 text-slate-600">{x.why}</div></div></li>)}</ul>
            </Card>)}
          <Card title="Not measured here" subtitle={r.note}>
            <ul className="space-y-1.5 text-13 text-slate-600">{r.not_measured.map(x => <li key={x} className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-slate-300" />{x}</li>)}</ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

export default function GmbQuickAuditPage() {
  const [q, setQ] = useState('');
  const [results, setResults] = useState(null);
  const [report, setReport] = useState(null);
  const [busy, error, run] = useAction();
  const find = () => run('find', async () => { setResults((await api(`/gmb-quick/search?q=${encodeURIComponent(q.trim())}`)).results); });
  const audit = (id) => run(`a${id}`, async () => { setReport(await api('/gmb-quick/audit', { method: 'POST', body: { place_id: id }, timeout: 90000 })); window.scrollTo({ top: 0 }); });
  return (
    <SeoShell hideSwitcher portfolio needsBusiness={false} title="GMB quick audit" subtitle="Audit any business on Google Maps in seconds: no Google sign-in, nothing saved. It uses only what Google shows the public.">
      {report ? <Report r={report} onBack={() => setReport(null)} /> : (
        <div className="max-w-3xl space-y-4">
          <Card>
            <div className="text-14 font-semibold text-slate-900">Find the business</div>
            <p className="text-12.5 text-slate-500 mt-0.5 mb-3">Type its name and area, as you would on Google Maps. For example: “RK’z makeup studio Wagholi Pune”.</p>
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[260px]"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && q.trim().length > 2) find(); }} placeholder="Business name and city" className="w-full h-10 rounded-lg ring-1 ring-slate-300 pl-9 pr-3 text-14 focus:outline-none focus:ring-2 focus:ring-indigo-400" /></div>
              <Button variant="primary" icon={Search} busy={busy === 'find'} disabled={q.trim().length < 3} onClick={find}>Search</Button>
            </div>
            <ErrorNote>{error}</ErrorNote>
          </Card>
          {results && (results.length === 0 ? <Card><p className="text-13 text-slate-500 text-center py-4">Google found no business for that search. Add the area or city.</p></Card> : (
            <Card pad={false} title="Pick the right one" subtitle="Click a business to audit it.">
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {results.map(p => (
                  <li key={p.place_id}><button type="button" onClick={() => audit(p.place_id)} disabled={busy.startsWith?.('a')} className="w-full px-5 py-3 flex items-center gap-3 text-left hover:bg-slate-50 cursor-pointer">
                    <span className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><MapPin size={16} /></span>
                    <span className="min-w-0 flex-1"><span className="block text-14 font-semibold text-slate-900">{p.name}</span><span className="block text-12 text-slate-500 truncate">{[p.category, p.address].filter(Boolean).join(' · ')}</span></span>
                    <span className="text-12.5 text-slate-600 shrink-0">{p.rating ? <><Star size={12} className="inline text-amber-500 -mt-0.5" /> {p.rating} ({p.reviews})</> : 'No rating'}</span>
                    <span className="text-12.5 font-semibold text-indigo-700 shrink-0">{busy === `a${p.place_id}` ? 'Auditing…' : 'Audit'}</span>
                  </button></li>))}
              </ul>
            </Card>))}
          {Boolean(busy) && String(busy).startsWith('a') && <Card><SkList rows={3} /><p className="text-12 text-slate-500 mt-2">Reading the listing and the businesses near it…</p></Card>}
        </div>)}
    </SeoShell>
  );
}
