import React, { useEffect, useState } from 'react';
import { AlertOctagon, ArrowRight, CalendarCheck, CheckCircle2, Clock, Gauge, ListChecks, Sparkles } from 'lucide-react';
import { api } from './seoApi';
import FixDrawer from './FixDrawer';

const SEV = { critical: ['Critical', 'bg-red-50 text-red-700 ring-red-200'], serious: ['Serious', 'bg-orange-50 text-orange-700 ring-orange-200'], warning: ['Warning', 'bg-amber-50 text-amber-800 ring-amber-200'], info: ['Notice', 'bg-slate-100 text-slate-600 ring-slate-200'] };
const ORDER = { critical: 0, serious: 1, warning: 2, info: 3 };
const ABOUT = {
  seo: 'Everything that decides whether Google can find, understand and trust your website: what to change, in what order, and what each change is worth.',
  gmb: 'Everything missing or weak on your Google Business Profile, and the daily and weekly work that keeps it strong.',
  chatgpt: 'The checklist that gets your business claimed, described and listed correctly for ChatGPT.',
};

function Ring({ score, size = 64 }) {
  const r = (size - 10) / 2, c = 2 * Math.PI * r, pct = Math.max(0, Math.min(100, score ?? 0));
  const color = pct >= 80 ? '#10b981' : pct >= 50 ? '#f59e0b' : '#ef4444';
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={score == null ? 'No score yet' : `Score ${pct} out of 100`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#e2e8f0" strokeWidth="7" />
      {score != null && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />}
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="fill-slate-900" style={{ fontSize: size / 3.2, fontWeight: 700 }}>{score ?? '—'}</text>
    </svg>
  );
}

const Stat = ({ icon: Icon, label, value, sub, tone = 'text-slate-900' }) => (
  <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1.5 ring-1 ring-inset ring-slate-200" title={sub}>
    <Icon size={14} className="shrink-0 text-slate-400" aria-hidden="true" />
    <span className={`text-16 font-bold leading-none tabular-nums ${tone}`}>{value}</span>
    <span className="text-12 leading-tight text-slate-500">{label}</span>
  </div>
);

/**
 * The top of a sector's plan page: what the plan is, the score, what is open by priority, the tasks due, and the three changes to make first.
 * Reads the fix plan (every change, its priority and what it adds to the score) and the growth plan (the daily, weekly and monthly tasks), both filtered to the sector's own area.
 */
export default function SectorHero({ b, area, name }) {
  const [fix, setFix] = useState(null);
  const [growth, setGrowth] = useState(null);
  const [fixId, setFixId] = useState(null);
  useEffect(() => {
    let live = true;
    api(`/businesses/${b.id}/fix-plan`).then(d => { if (live) setFix(d); }).catch(() => { if (live) setFix(false); });
    api(`/businesses/${b.id}/growth`).then(d => { if (live) setGrowth(d); }).catch(() => { if (live) setGrowth(false); });
    return () => { live = false; };
  }, [b.id]);

  const a = fix && (fix.areas || []).find(x => x.key === area);
  const open = fix ? (fix.open || []).filter(x => x.area === area) : [];
  const by = (k) => open.filter(x => x.severity === k).length;
  const next = [...open].sort((x, y) => (ORDER[x.severity] ?? 9) - (ORDER[y.severity] ?? 9) || (y.points || 0) - (x.points || 0)).slice(0, 3);
  const tasks = (k) => (growth ? (growth.actions?.[k] || []).filter(t => (t.area === area || (area === 'seo' && ['local', 'local_seo'].includes(t.area))) && t.status === 'todo').length : null);
  const score = a?.score;

  const secs = growth ? `${tasks('week')} this week, ${tasks('month')} this month` : '';
  return (
    <section className="rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200" aria-label={`${name} at a glance`}>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="flex items-center gap-3">
          <Ring score={score?.now} />
          <div className="min-w-0">
            <h2 className="text-15 font-bold leading-tight text-slate-900">{name} growth plan</h2>
            <p className="mt-0.5 text-12 leading-snug text-slate-500">{score ? <>Score <b className="text-slate-700">{score.now}</b>, up to <b className="text-emerald-700">{score.potential}</b> when fixed{score.scanned_at ? ` · scanned ${new Date(score.scanned_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}` : ''}</> : fix === null ? 'Reading…' : a && a.scored === false ? 'Progress counts fixes confirmed.' : 'No score yet: press "Check my fixes".'}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Stat icon={AlertOctagon} label="Critical" value={fix ? by('critical') : '…'} sub="Blocks Google or visitors" tone={by('critical') ? 'text-red-600' : 'text-slate-900'} />
          <Stat icon={Gauge} label="Serious" value={fix ? by('serious') : '…'} sub="Hurts ranking or speed" tone={by('serious') ? 'text-orange-600' : 'text-slate-900'} />
          <Stat icon={ListChecks} label="Other" value={fix ? by('warning') + by('info') : '…'} sub="Warnings and notices" />
          <Stat icon={CheckCircle2} label="Confirmed" value={a ? a.closed_total || 0 : '…'} sub="Checked on the live site" tone="text-emerald-600" />
          <Stat icon={CalendarCheck} label="Tasks today" value={growth === false ? '—' : tasks('today') ?? '…'} sub={secs} />
          <Stat icon={Clock} label="To fix" value={fix ? `${Math.round(open.reduce((s, x) => s + (x.est_minutes || 0), 0) / 60 * 10) / 10}h` : '…'} sub="Estimated time for all open fixes" />
        </div>
      </div>
      {next.length > 0 && (
        <div className="mt-3 flex flex-wrap items-stretch gap-2 border-t border-slate-100 pt-3">
          <span className="flex items-center gap-1.5 pr-1 text-12.5 font-semibold text-slate-700"><Sparkles size={14} className="text-indigo-500" aria-hidden="true" />Do first</span>
          {next.map((x, i) => {
            const [lab, cls] = SEV[x.severity] || SEV.warning;
            return (
              <button key={x.id} type="button" onClick={() => setFixId(x.id)} title={`${x.title}${x.est_minutes ? ` · about ${x.est_minutes} min` : ''}`}
                className="flex min-w-0 max-w-[340px] flex-1 cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left ring-1 ring-inset ring-slate-200 hover:bg-slate-50">
                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-slate-900 text-10 font-bold text-white">{i + 1}</span>
                <span className={`shrink-0 rounded px-1 py-0.5 text-10.5 font-semibold ring-1 ring-inset ${cls}`}>{lab}</span>
                <span className="truncate text-12.5 font-medium text-slate-800">{x.title}</span>
                <ArrowRight size={12} className="shrink-0 text-indigo-600" />
              </button>);
          })}
        </div>
      )}
      <FixDrawer b={b} id={fixId} onClose={() => setFixId(null)} />
    </section>
  );
}
