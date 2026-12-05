import React, { useMemo, useState } from 'react';
import FixLink from './FixLink';
import { Link, useSearchParams } from 'react-router-dom';
import MergedFindings from './MergedFindings';
import AuditImprovements from './AuditImprovements';
import FixDrawer from './FixDrawer';
import { ArrowRight, CheckCircle2, Clock, RefreshCw, TrendingUp, ExternalLink, Download } from 'lucide-react';
import { SeoShell, Card, Button, Badge, ScoreRing, ErrorNote, SkList, useAction, useToast, Segmented } from './SeoUi';
import { api, useApi } from './seoApi';
import Tip from './Tip';
import OnboardingPhases from './OnboardingPhases';
import { usePager, Pager, useSorted, SortTh, downloadCsv, downloadFile } from './DataTable';

const SEV = { critical: ['Critical', 'red'], serious: ['Serious', 'amber'], warning: ['Warning', 'blue'], info: ['Notice', 'gray'] };
const STATUS = { todo: ['To do', 'gray'], done: ['Marked done: not confirmed', 'amber'], unverified: ['Check still fails', 'red'], failed: ['Check failed', 'red'], blocked: ['Blocked', 'gray'], verified: ['Confirmed', 'green'] };
const TH = 'px-3 py-2.5 font-semibold whitespace-nowrap text-left';
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—');

function Trend({ h }) {
  if (!h || h.length < 2) return null;
  return (
    <div className="flex items-end gap-1" style={{ height: 30 }} aria-label="Score over time">
      {h.map((p, i) => <Tip key={i} text={`${p.score}/100 · ${day(p.at)}`}><span className="block w-2.5 rounded-t bg-indigo-300" style={{ height: `${Math.max(3, Math.round((p.score / 100) * 30))}px` }} /></Tip>)}
    </div>
  );
}

/** One area's card: its score (website areas) or task progress, and it filters the list below when clicked. */
function AreaCard({ a, on, onPick }) {
  const sc = a.score;
  // the whole card takes the colour of its state: green when strong or finished, amber when middling, red when weak, indigo when there are fixes but no page score
  const tone = sc ? (sc.now >= 80 ? 'emerald' : sc.now >= 50 ? 'amber' : 'red') : (a.open_total ? 'indigo' : 'emerald');
  const BG = { emerald: 'bg-emerald-50 border-emerald-200 hover:bg-emerald-100/70', amber: 'bg-amber-50 border-amber-200 hover:bg-amber-100/70', red: 'bg-red-50 border-red-200 hover:bg-red-100/70', indigo: 'bg-indigo-50 border-indigo-200 hover:bg-indigo-100/70' }[tone];
  const CHIP = { emerald: 'bg-emerald-500 text-white', amber: 'bg-amber-500 text-white', red: 'bg-red-500 text-white', indigo: 'bg-indigo-500 text-white' }[tone];
  return (
    <button type="button" onClick={onPick} aria-pressed={on} className={`text-left rounded-xl border p-2.5 cursor-pointer transition ${BG} ${on ? 'ring-2 ring-slate-900/70 ring-offset-1' : ''}`}>
      <div className="flex items-center gap-2.5">
        {sc ? <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-16 font-bold tabular-nums ${CHIP}`} title={`Score ${sc.now} out of 100`}>{sc.now}</span> : <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-16 font-bold tabular-nums ${CHIP}`} title={`${a.open_total} to do`}>{a.open_total}</span>}
        <div className="min-w-0 flex-1">
          <div className="truncate text-13 font-semibold text-slate-900 leading-tight" title={a.label}>{a.label}</div>
          <div className="text-12 text-slate-500 mt-0.5">{a.open_total} to do{a.closed_total ? ` · ${a.closed_total} confirmed` : ''}</div>
          {sc ? <div className="text-12 text-emerald-700 mt-0.5">{a.potential ? `up to ${sc.potential} if fixed` : 'nothing left to fix'}</div> : <div className="text-12 text-slate-400 mt-0.5">no page score</div>}
        </div>
      </div>
      
    </button>
  );
}

const SEV_RANK = { critical: 0, serious: 1, warning: 2, info: 3 };
const FIX_VAL = (x, k, names, tab) => (k === 'title' ? x.title : k === 'area' ? (names[x.area] || x.area) : k === 'sev' ? SEV_RANK[x.severity] : k === 'points' ? x.points : k === 'time' ? x.est_minutes : k === 'who' ? x.fix_mode_label : k === 'status' ? (STATUS[x.status] || STATUS.todo)[0] : k === 'date' ? (tab === 'open' ? x.due_on : x.verified_at) : undefined);

function FixTable({ rows: all, tab, names, onOpen, toolbar }) {
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const kept = useMemo(() => (needle ? all.filter(x => `${x.title} ${names[x.area] || x.area}`.toLowerCase().includes(needle)) : all), [all, needle, names]);
  const valueOf = useMemo(() => (x, k) => FIX_VAL(x, k, names, tab), [names, tab]);
  const { sorted, sort, onSort } = useSorted(kept, valueOf);
  const pager = usePager(sorted, { size: 25, resetKey: `${tab}|${needle}|${all.length}|${sort?.key}|${sort?.dir}` });
  const rows = pager.rows;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-100 px-4 py-2">
        {toolbar}
        <span className="ml-auto flex items-center gap-1.5">{all.length > 10 && <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the changes" aria-label="Search the changes" className="h-7 w-48 px-2.5 text-12.5 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" />}<Button size="sm" icon={Download} disabled={!sorted.length} onClick={() => downloadCsv(tab === 'open' ? 'fix-plan-changes-to-make' : 'fix-plan-confirmed', ['Change to make', 'Area', 'Priority', 'Score points', 'Time (minutes)', 'Who', 'Status', tab === 'open' ? 'Due date' : 'Confirmed on', 'Overdue', 'Closes when'],
        sorted.map(x => [x.title, names[x.area] || x.area, (SEV[x.severity] || SEV.warning)[0], x.points ?? '', x.est_minutes ?? '', x.fix_mode_label || '', (STATUS[x.status] || STATUS.todo)[0], (tab === 'open' ? x.due_on : x.verified_at) || '', x.overdue ? 'yes' : 'no', x.closes_when || '']))}>Export CSV</Button></span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] text-13">
          <thead className="bg-slate-50 text-12 uppercase tracking-wide text-slate-500"><tr>
            <SortTh id="title" sort={sort} onSort={onSort} className={TH}>Change to make</SortTh><SortTh id="area" sort={sort} onSort={onSort} className={TH}>Area</SortTh><SortTh id="sev" sort={sort} onSort={onSort} className={TH}>Priority</SortTh>
            <SortTh id="points" sort={sort} onSort={onSort} right first="desc" className={TH}><Tip text="What fixing it adds to that area's score (homepage checks only)." align="right">Score</Tip></SortTh>
            <SortTh id="time" sort={sort} onSort={onSort} className={TH}>Time</SortTh><SortTh id="who" sort={sort} onSort={onSort} className={TH}>Who</SortTh><SortTh id="status" sort={sort} onSort={onSort} className={TH}>Status</SortTh><SortTh id="date" sort={sort} onSort={onSort} className={TH}>{tab === 'open' ? 'Due' : 'Confirmed'}</SortTh><th className={TH} /></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map(x => {
              const [sl, st] = SEV[x.severity] || SEV.warning; const [stl, stt] = STATUS[x.status] || STATUS.todo; return (
                <tr key={x.id} className="hover:bg-slate-50 align-top">
                  <td className="px-3 py-3 min-w-[320px] max-w-[520px] align-top">
                    <button type="button" onClick={() => onOpen(x.id)} className="cursor-pointer text-left font-semibold text-slate-900 hover:text-indigo-700 block">{x.title}</button>
                    {x.why && <p className="mt-0.5 line-clamp-2 text-12.5 leading-snug text-slate-600" title={x.why}>{x.why}</p>}
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-11.5 text-slate-500">
                      {x.source && <span title="Where this problem was found"><b className="font-semibold text-slate-600">Found by</b> {x.source}</span>}
                      {x.page && <span className="max-w-[240px] truncate" title={x.page}><b className="font-semibold text-slate-600">Page</b> {String(x.page).replace(/^https?:\/\/(www\.)?/, '')}</span>}
                      {x.closes_when && <span className="max-w-[300px] truncate" title={x.closes_when}><b className="font-semibold text-slate-600">Fixed when</b> {x.closes_when}</span>}
                    </div>
                    {x.last_check && <div className="mt-0.5 text-11.5 text-slate-400 truncate" title={x.last_check}>Last check: {x.last_check}</div>}
                  </td>
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{names[x.area] || x.area}</td>
                  <td className="px-3 py-3"><Badge tone={st}>{sl}</Badge></td>
                  <td className="px-3 py-3  tabular-nums font-semibold text-emerald-700">{x.points != null ? `+${x.points}` : <span className="text-slate-300">—</span>}</td>
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap"><Clock size={12} className="inline mr-1 text-slate-400" />{x.est_minutes ? `${x.est_minutes} min` : '—'}</td>
                  <td className="px-3 py-3 text-slate-600 whitespace-nowrap">{x.fix_mode_label || '—'}</td>
                  <td className="px-3 py-3"><Tip text={x.closes_when} wide><Badge tone={stt}>{stl}</Badge></Tip></td>
                  <td className={`px-3 py-3 whitespace-nowrap ${x.overdue ? 'text-red-600 font-semibold' : 'text-slate-600'}`}>{day(tab === 'open' ? x.due_on : x.verified_at)}{x.overdue ? ' · overdue' : ''}</td>
                  <td className="px-3 py-3 text-right"><FixLink id={x.id}><Button size="sm" variant={tab === 'open' ? 'primary' : 'secondary'} icon={tab === 'open' ? ArrowRight : CheckCircle2}>{tab === 'open' ? 'How to fix' : 'Details'}</Button></FixLink></td>
                </tr>);
            })}
            {!rows.length && <tr><td colSpan={9} className="px-5 py-10 text-center text-slate-500">{tab === 'open' ? 'Nothing to change here. Press “Check my fixes” to scan again, or run a scan from the Growth Plan.' : 'Nothing confirmed yet. A fix counts only when a real check of the live site passes.'}</td></tr>}
          </tbody>
        </table>
      </div>
      <Pager p={pager} label="changes" />
    </>
  );
}

function Body({ b, defaultArea = 'all' }) {
  const r = useApi(`/businesses/${b.id}/fix-plan`);
  const [params, setParams] = useSearchParams();
  const area = params.get('area') || defaultArea;
  const [tab, setTab] = useState('open');
  const [sev, setSev] = useState('all');
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [result, setResult] = useState(null);
  const [fixId, setFixId] = useState(null);
  const d = r.data;
  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={6} />;
  const setArea = (k) => setParams(k === 'all' ? { view: 'all' } : { view: 'all', area: k }, { replace: true });
  const check = () => run('check', async () => {
    const out = await api(`/businesses/${b.id}/fix-plan/check`, { method: 'POST', timeout: 180000 });
    r.setData(out); setResult(out.result);
    const up = Object.entries(out.result.areas).filter(([, v]) => v.delta > 0);
    toast(up.length ? up.map(([k, v]) => `${k.toUpperCase()} +${v.delta}`).join(', ') : out.result.closed ? `${out.result.closed} fix${out.result.closed > 1 ? 'es' : ''} confirmed` : 'Nothing new passes yet');
  });
  const pill = (on) => `h-7 px-2.5 rounded-full text-12 font-semibold cursor-pointer ring-1 ring-inset ${on ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`;
  const src = tab === 'open' ? d.open : d.closed;
  const rows = src.filter(x => (area === 'all' || x.area === area) && (sev === 'all' || x.severity === sev));
  const names = Object.fromEntries(d.areas.map(a => [a.key, a.label]));
  const scored = d.areas.filter(a => a.scored && a.score);
  const downloadPlan = () => {
    const item = (x) => `- **${x.title}** (${(SEV[x.severity] || SEV.warning)[0]}${x.points != null ? `, +${x.points} points` : ''}${x.est_minutes ? `, about ${x.est_minutes} min` : ''}${x.fix_mode_label ? `, ${x.fix_mode_label}` : ''})${x.closes_when ? `
  Confirmed when: ${x.closes_when}` : ''}`;
    const md = [`# Fix plan: ${b.name || 'project'}`, '', `Made ${new Date().toISOString().slice(0, 10)}. ${d.open_total} changes to make, ${d.closed.length} confirmed.`, '',
      '## Scores', '', ...d.areas.map(a => `- ${a.label}: ${a.score ? `${a.score.now}/100${a.potential ? `, up to ${a.score.potential} if fixed` : ''}` : 'no page score'}; ${a.open_total} to do, ${a.closed_total || 0} confirmed`), '',
    ...d.areas.flatMap(a => { const list = d.open.filter(x => x.area === a.key); return list.length ? [`## ${a.label}: changes to make`, '', ...list.map(item), ''] : []; }),
      '## Confirmed', '', ...(d.closed.length ? d.closed.map(x => `- ${x.title} (${names[x.area] || x.area}${x.verified_at ? `, ${x.verified_at.slice(0, 10)}` : ''})`) : ['Nothing confirmed yet.']), ''].join('\n');
    downloadFile(`fix-plan-${String(b.name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${new Date().toISOString().slice(0, 10)}.md`, md, 'text/markdown');
  };
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Card title="Everything to change on your website and profile" subtitle="Pick an area to filter. A fix counts, and the score rises, only after a real scan of the live site confirms it."
        action={<span className="flex gap-2"><Button size="sm" icon={Download} onClick={downloadPlan}>Download plan</Button><Button size="sm" variant="primary" icon={RefreshCw} busy={busy === 'check'} disabled={!d.has_website} onClick={check}>Check my fixes</Button></span>}>
        <ErrorNote>{error}</ErrorNote>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">{d.areas.map(a => <AreaCard key={a.key} a={a} on={area === a.key} onPick={() => setArea(area === a.key ? 'all' : a.key)} />)}</div>
        {!scored.length && <p className="mt-3 text-13 text-amber-700">{d.has_website ? 'No website score yet: press “Check my fixes” to scan the homepage.' : 'Add the project’s website to get the website scores.'}</p>}
        {result && (
          <p className="mt-3 text-13 font-semibold text-slate-800"><TrendingUp size={14} className="inline mr-1 text-emerald-600" />
            {Object.entries(result.areas).filter(([, v]) => v.before != null).map(([k, v]) => `${k.toUpperCase()} ${v.before} → ${v.after}${v.delta > 0 ? ` (+${v.delta})` : ''}`).join(' · ')}{'. '}{result.closed} fix{result.closed === 1 ? '' : 'es'} confirmed by this scan, {result.still_open} still open.</p>
        )}
      </Card>
      <Card pad={false}>
        <FixTable rows={rows} tab={tab} names={names} onOpen={setFixId} toolbar={<>
          <button type="button" aria-pressed={tab === 'open'} onClick={() => setTab('open')} className={pill(tab === 'open')}>Changes to make <span className="opacity-70">{d.open_total}</span></button>
          <button type="button" aria-pressed={tab === 'done'} onClick={() => setTab('done')} className={pill(tab === 'done')}>Confirmed <span className="opacity-70">{d.closed.length}</span></button>
          <span className="w-px h-5 bg-slate-200 mx-1" aria-hidden="true" />
          {[['all', 'Any priority'], ['critical', 'Critical'], ['serious', 'Serious'], ['warning', 'Warning'], ['info', 'Notice']].map(([k, l]) => <button key={k} type="button" aria-pressed={sev === k} onClick={() => setSev(k)} className={pill(sev === k)}>{l}{k !== 'all' && tab === 'open' && d.counts[k] ? <span className="opacity-70"> {d.counts[k]}</span> : null}</button>)}
          
        </>} />
        <p className="px-5 py-3 border-t border-slate-100 text-11.5 text-slate-400">Marking a task done does not change a score. After you make a change, press “Check my fixes”: the homepage is scanned again, tasks whose check passes are confirmed, and the scores come from that scan.{scored[0]?.score?.url && <> <a href={scored[0].score.url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline inline-flex items-center gap-1">Page scanned<ExternalLink size={10} /></a></>}</p>
      </Card>
      {toastNode}
      <FixDrawer b={b} id={fixId} onClose={() => setFixId(null)} />
    </div>
  );
}

/** Two views of the same plan: step by step (the website first, then each profile phase) and every change in one list with the scores. */
export function Views({ b, defaultView = 'steps', defaultArea = 'all' }) {
  const [params, setParams] = useSearchParams();
  const website = defaultArea === 'all' || defaultArea === 'seo'; // the website's audit findings belong to these
  const views = [['all', 'All changes', 'Every change to make, with its priority and what it adds to the score'],
    ...(website ? [['topics', 'By topic', 'The same problems grouped by topic: titles, descriptions, headings, images, links, security...'], ['upgrades', 'Upgrades', 'Ranked improvements from the website audit, with a how-to-fix guide for each']] : []),
    ['steps', 'Step by step', 'The guided order: the website first, then each profile phase']];
  const asked = params.get('view');
  const view = views.some(v => v[0] === asked) ? asked : params.get('area') ? 'all' : (views.some(v => v[0] === defaultView) ? defaultView : 'all');
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <Segmented size="sm" label="Ways to see the fixes" value={view} onChange={(id) => setParams({ view: id }, { replace: true })} options={views.map(([id, label, hint]) => ({ id, label, title: hint }))} />
        <span className="min-w-[200px] flex-1 text-12 text-slate-500">{views.find(v => v[0] === view)?.[2]}. After changing something press "Check my fixes": a fix counts only when the check confirms it.</span>
      </div>
      {view === 'steps' ? <OnboardingPhases b={b} /> : view === 'topics' ? <MergedFindings bid={b.id} /> : view === 'upgrades' ? <AuditImprovements b={b} /> : <Body b={b} defaultArea={defaultArea} />}
    </div>
  );
}

export default function FixPlanPage() {
  return (
    <SeoShell title="Fix plan" subtitle="Start with the website, page by page. When it is right, build the profiles phase by phase.">
      {(b) => <Views key={b.id} b={b} />}
    </SeoShell>
  );
}
