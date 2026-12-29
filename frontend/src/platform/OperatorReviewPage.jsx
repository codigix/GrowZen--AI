import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Mail, ArrowRight } from 'lucide-react';
import { SeoShell, Card, Button, Badge, ErrorNote, SkList, useToast } from './SeoUi';
import { api, useApi } from './seoApi';

const fmt = (v) => (v == null ? <span className="text-slate-400" title="Not measured">not measured</span> : Number(v).toLocaleString('en-US'));
const Move = ({ v, low }) => (v == null || v === 0 ? null : <span className={`ml-1 text-12 font-semibold ${(v > 0) !== !!low ? 'text-emerald-600' : 'text-red-600'}`}>{v > 0 ? '+' : ''}{v}</span>);
const when = (iso) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? 'never' : t.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }); };

/** A small line of one figure across the saved weekly snapshots, ending today. Needs two measured points; it never fills a gap. */
function Spark({ points, low }) {
  const pts = points.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (pts.length < 2) return <div className="mt-1 h-8 text-11 leading-8 text-slate-400">builds weekly</div>;
  const W = 96, H = 32, vs = pts.map(([, v]) => Number(v)), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
  const x = (i) => (i / (points.length - 1)) * (W - 4) + 2, y = (v) => H - 4 - ((Number(v) - lo) / span) * (H - 8);
  const d = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ');
  const first = vs[0], last = vs[vs.length - 1], good = last === first ? null : (last > first) !== !!low;
  const color = good == null ? '#94a3b8' : good ? '#10b981' : '#ef4444';
  const [li, lv] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-8 w-full" role="img" aria-label={`${pts.length} weekly points, from ${first} to ${last}`}>
      <path d={d} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(li)} cy={y(lv)} r="2.5" fill={color} />
    </svg>
  );
}

function Figure({ label, value, moved, low, hint, series }) {
  return (
    <div title={hint}>
      <div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="text-18 font-bold tabular-nums text-slate-900">{fmt(value)}<Move v={moved} low={low} /></div>
      <Spark points={series || []} low={low} />
    </div>
  );
}

function Project({ p, onOpen }) {
  const [toast, node] = useToast();
  const [busy, setBusy] = useState(false);
  if (p.error) return <Card title={p.name}><ErrorNote>{p.error}</ErrorNote></Card>;
  const n = p.now, m = p.moved || {};
  const w = p.waiting;
  const h = (k) => (p.history || []).map(x => x.v?.[k] ?? null);
  const mail = async () => { setBusy(true); try { const r = await api(`/businesses/${p.id}/review/email`, { method: 'POST' }); toast(`Sent to ${r.sent_to}`); } catch (e) { toast(e.message); } finally { setBusy(false); } };
  return (
    <div className="rounded-xl bg-white ring-1 ring-slate-200">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b border-slate-100">
        <div className="min-w-0 flex-1 basis-64">
          <div className="text-15 font-semibold text-slate-900 truncate">{p.name}</div>
          <div className="text-12.5 text-slate-500 truncate">{p.website || 'no website'} · {p.stage}</div>
        </div>
        <div className="w-44"><div className="flex justify-between text-12 text-slate-500"><span>Journey</span><span className="tabular-nums">{p.done} of {p.total}</span></div><div className="h-2 rounded bg-slate-100 overflow-hidden"><div className="h-full bg-indigo-500" style={{ width: `${(p.done * 100) / Math.max(1, p.total)}%` }} /></div></div>
        <Badge tone={p.autopilot_on ? 'green' : 'gray'}>{p.autopilot_on ? 'Autopilot on' : 'Autopilot off'}</Badge>
        <Button size="sm" icon={Mail} busy={busy} onClick={mail} title="Email this summary to yourself">Email me</Button>
        <Button size="sm" variant="primary" icon={ArrowRight} onClick={() => onOpen(p.id)}>Open</Button>
      </div>
      <div className="grid grid-cols-2 gap-4 px-4 py-3 sm:grid-cols-3 lg:grid-cols-6">
        <Figure label="Keywords ranking" value={n.ranking_keywords} series={h('ranking_keywords')} moved={m.ranking_keywords} hint={`${n.tracked_keywords} tracked`} />
        <Figure label="In the top 10" value={n.top10} series={h('top10')} moved={m.top10} />
        <Figure label="Average position" value={n.avg_position} series={h('avg_position')} moved={m.avg_position} low hint="Lower is better" />
        <Figure label="Backlinks" value={n.backlinks} series={h('backlinks')} moved={m.backlinks} hint={n.referring_domains != null ? `from ${n.referring_domains} sites` : ''} />
        <Figure label="Pages indexed" value={n.indexed_pages} series={h('indexed_pages')} moved={m.indexed_pages} hint={n.pages_known != null ? `of ${n.pages_known} known` : ''} />
        <Figure label="Google clicks, 28 days" value={n.organic_clicks_28d} series={h('organic_clicks_28d')} moved={m.organic_clicks_28d} />
      </div>
      <div className="grid gap-3 border-t border-slate-100 px-4 py-3 text-13 lg:grid-cols-3">
        <div>
          <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">Done this week</div>
          <p className="mt-1 text-slate-700">{p.did.length ? p.did.join(', ') : 'Nothing run by the autopilot.'}</p>
          <p className="text-slate-500">{p.week.website_changes_confirmed} website changes confirmed live · {p.week.social_posts_published} social posts published{p.last_run_at ? ` · last run ${when(p.last_run_at)}` : ''}</p>
          {p.rhythm_due.length > 0 && <p className="mt-1 text-amber-800">Due: {p.rhythm_due.join(', ')}</p>}
        </div>
        <div>
          <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">Waiting for you ({p.waiting_total})</div>
          {p.waiting_total ? <ul className="mt-1 space-y-0.5 text-slate-700">
            {w.keywords > 0 && <li>{w.keywords} keyword suggestions</li>}
            {w.website_changes > 0 && <li>{w.website_changes} website changes</li>}
            {w.social_posts > 0 && <li>{w.social_posts} social posts</li>}
            {w.google_posts > 0 && <li>{w.google_posts} Google profile items</li>}
          </ul> : <p className="mt-1 text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 size={14} />Nothing waiting.</p>}
        </div>
        <div>
          <div className="text-12 font-semibold uppercase tracking-wide text-slate-500">Needs attention ({p.problems.length})</div>
          {p.problems.length ? <ul className="mt-1 space-y-1">{p.problems.slice(0, 4).map((x, i) => <li key={i} className="flex gap-1.5 text-amber-900"><AlertTriangle size={14} className="mt-0.5 shrink-0" /><span><b className="font-medium">{x.what}</b>{x.why ? <span className="text-slate-600">: {String(x.why).slice(0, 110)}</span> : null}</span></li>)}</ul>
            : <p className="mt-1 text-emerald-700 inline-flex items-center gap-1"><CheckCircle2 size={14} />All clear.</p>}
          {p.next && <p className="mt-2 text-slate-600">Next step: <Link to={p.next.link} className="text-indigo-700 hover:underline">{p.next.title}</Link></p>}
        </div>
      </div>
      <p className="border-t border-slate-100 px-4 py-1.5 text-11.5 text-slate-500">Lines show each figure week by week (up to the last 12 weeks), ending today. Green is better, red is worse.</p>
      {p.compared_with == null && <p className="border-t border-slate-100 px-4 py-2 text-12 text-slate-500">The “since last week” changes appear after the first full week: today's figures are saved as the starting point.</p>}
      {node}
    </div>
  );
}

function Body() {
  const o = useApi('/review');
  const navigate = useNavigate();
  const open = (id) => { try { localStorage.setItem('seoBusinessId', String(id)); window.dispatchEvent(new Event('seo-business')); } catch { /* private window */ } navigate('/seo-autopilot'); };
  if (o.error) return <Card><ErrorNote>{o.error.message}</ErrorNote></Card>;
  if (!o.data) return <SkList rows={5} />;
  const rows = o.data.projects;
  const attention = rows.filter(r => (r.problems || []).some(x => !/autopilot is off/i.test(x.what))).length;
  const waiting = rows.reduce((n, r) => n + (r.waiting_total || 0), 0);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[['Projects', rows.length], ['On autopilot', rows.filter(r => r.autopilot_on).length], ['Waiting for approval', waiting], ['With problems', attention]].map(([l, v]) => (
          <div key={l} className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200"><div className="text-12 text-slate-500">{l}</div><div className="text-24 font-bold tabular-nums text-slate-900">{v}</div></div>))}
      </div>
      {!rows.length && <Card><p className="py-6 text-center text-13 text-slate-500">No projects are assigned to you.</p></Card>}
      {rows.map(p => <Project key={p.id} p={p} onOpen={open} />)}
    </div>
  );
}

export default function OperatorReviewPage() {
  return <SeoShell title="Weekly Review" subtitle="Every project in one place: where it stands, what the software did, what waits for you, what failed, and what moved since last week." needsBusiness={false} hideSwitcher portfolio>{() => <Body />}</SeoShell>;
}
