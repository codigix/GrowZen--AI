import { createPortal } from 'react-dom';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Check, Clock, Settings, CheckCircle2, ExternalLink, Eye, Layers, Loader2, MapPin, Plus, Search, Trash2, Users, X } from 'lucide-react';
import { Button, Badge, ErrorNote, Modal, useToast } from './SeoUi';
import DataTable from './DataTable';
import { BANDS, band } from './CompetitorTables';
import Select from '../components/Select';
import Tip from './Tip';
import { FocusBar, sameSite } from './TableBits';
import { api } from './seoApi';

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const kfmt = (n) => (n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : num(n));
const hostOf = (u) => { if (!u) return ''; try { return new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const STATUS = { analyzed: ['Analyzed', 'green'], partial: ['Partly read', 'amber'], pending: ['Pending', 'gray'], listing: ['Listing read', 'green'], queued: ['Queued', 'gray'], running: ['Analyzing…', 'blue'], failed: ['Failed', 'red'], retry: ['Needs retry', 'amber'] };
const SOURCE = { google_places: 'Google Maps', organic_serp: 'Organic search', manual: 'Added by hand', backlinks: 'Backlinks tool' };
const KIND = { direct: ['Direct', 'text-emerald-700 bg-emerald-50 ring-emerald-200'], indirect: ['Indirect', 'text-amber-700 bg-amber-50 ring-amber-200'] };
const fdate = (t) => (t ? new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const daTone = (v) => (v == null ? 'bg-slate-100 text-slate-400' : v >= 60 ? 'bg-emerald-100 text-emerald-800' : v >= 30 ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800');
const COST = (n) => (0.021 + 0.003 * n).toFixed(2);

/** What was last read for each competitor domain (and for your own site), kept on the server. */
/** The figures kept on the competitor itself (saved by its last analysis): used for whatever the live request did not bring, so a row is never empty while the database holds its figures. */
export const recordMetrics = (reg) => (reg && reg.analysis_status ? { da: reg.da, pa: reg.pa, spam: reg.spam_score, rd: reg.ref_domains, keywords: reg.kw_count, traffic: reg.traffic_est, top3: reg.top3, top10: reg.top10, avg_position: reg.avg_position, status: reg.analysis_status, site_read_at: reg.analyzed_at, kw_read_at: reg.analyzed_at, from_record: true } : null);

export function useAnalysis(b, domains, { ready = true } = {}) {
  const [data, setData] = useState({ metrics: {}, own: null });
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [tick, setTick] = useState(0);
  const sorted = [...new Set(domains)].sort();
  const key = sorted.join('|');
  const skip = !ready || !sorted.length;
  const gen = useRef(0);
  useEffect(() => {
    if (skip) return;
    const id = ++gen.current;
    const stale = () => gen.current !== id;
    setLoading(true);
    const ask = () => api(`/businesses/${b.id}/keyword-workspace/competitor-analysis`, { method: 'POST', body: { domains: sorted }, quiet: true });
    (async () => {
      try { const r = await ask(); if (!stale()) { setData(r); setError(false); } }
      catch { try { await new Promise(r => setTimeout(r, 2500)); const r = await ask(); if (!stale()) { setData(r); setError(false); } } catch { if (!stale()) setError(true); } }
      finally { if (!stale()) { setLoading(false); setLoaded(true); } }
    })();
  }, [b.id, key, skip, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...data, loading, loaded, error, reload: () => setTick(t => t + 1) };
}

/** Distance from the chosen place and the match score of every saved competitor, worked out from the saved list (no research run needed). Read again when the place or the list changes. */
export function useRatings(b, location, ids) {
  const [data, setData] = useState({ by_id: {} });
  const [loading, setLoading] = useState(false);
  const key = `${location || ''}|${ids.slice().sort().join(',')}`;
  useEffect(() => {
    if (!ids.length) return undefined;
    let on = true;
    setLoading(true);
    api(`/businesses/${b.id}/keyword-workspace/competitor-analysis/ratings`, { method: 'POST', body: { location: location || null }, timeout: 180000 })
      .then(r => on && setData(r)).catch(() => { }).finally(() => on && setLoading(false));
    return () => { on = false; };
  }, [b.id, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...data, loading };
}

const AUTO_KEY = 'bevisibe.auto-analyze';
const readAuto = () => { try { return localStorage.getItem(AUTO_KEY) !== 'off'; } catch { return true; } };

/** Analyze the competitors that were not analyzed yet, by itself: the server reads them one after another in the background, and the table refreshes as each finishes.
 *  A competitor tried in the last day is not tried again, and at most ten start at once. */
export function useAutoAnalysis(b, analysis, pending) {
  const [on, setOn] = useState(readAuto);
  const [prog, setProg] = useState({ running: false, total: 0, done: 0, current: null, queue: [], failed: {} });
  const tried = useRef(new Set());
  const done = useRef(0);
  const key = pending.join('|');
  const base = `/businesses/${b.id}/keyword-workspace/competitor-analysis`;
  const toggle = (v) => { setOn(v); try { localStorage.setItem(AUTO_KEY, v ? 'on' : 'off'); } catch { /* not remembered */ } api(`${base}/config`, { method: 'PUT', body: { auto_analyze: v } }).catch(() => { }); };
  useEffect(() => { api(`${base}/config`, { quiet: true }).then(c => setOn(c.auto_analyze !== false)).catch(() => { }); }, [base]);

  // pick up a run that is already going (another visit, another tab)
  useEffect(() => { api(`${base}/progress`, { quiet: true }).then(setProg).catch(() => { }); }, [base]);
  // start one when something is pending
  useEffect(() => {
    if (!on || !analysis.loaded || !pending.length || prog.running) return;
    const fresh = pending.filter(d => !tried.current.has(d));
    if (!fresh.length) return;
    fresh.forEach(d => tried.current.add(d));
    api(`${base}/auto`, { method: 'POST', body: { domains: fresh } }).then(setProg).catch(() => { });
  }, [on, analysis.loaded, key, prog.running]); // eslint-disable-line react-hooks/exhaustive-deps
  // follow it, and show each result as it arrives
  useEffect(() => {
    if (!prog.running) { if (done.current) { done.current = 0; analysis.reload(); } return undefined; }
    const t = setInterval(async () => {
      const p = await api(`${base}/progress`, { quiet: true }).catch(() => null);
      if (!p) return;
      if (p.done !== done.current) { done.current = p.done; analysis.reload(); }
      setProg(p);
    }, 2500);
    return () => clearInterval(t);
  }, [prog.running, base]); // eslint-disable-line react-hooks/exhaustive-deps
  const stop = () => api(`${base}/stop`, { method: 'POST' }).then(setProg).catch(() => { });
  return { on, toggle, prog, stop, b, base, setOn };
}

/** The line above the table: what the automatic analysis is doing. */
/** The two controls of the automatic analysis, small enough for a slim row: the switch and the button for its settings and usage. */
export function AutoControls({ auto }) {
  const { on, toggle } = auto;
  const [open, setOpen] = useState(false);
  return (
    <div className="flex items-center gap-3">
      <label className="inline-flex items-center gap-2 text-13 font-medium text-slate-800 cursor-pointer select-none" title={on ? 'Competitors that were not analyzed yet are read by themselves: their Domain Authority and the keywords they rank for. Their websites are not audited. Each read costs about $0.04 at Apify.' : 'Switched off. Use Analyze on a row to read a competitor.'}>
        <button type="button" role="switch" aria-checked={on} onClick={() => toggle(!on)} className={`relative w-9 h-5 rounded-full transition-colors cursor-pointer ${on ? 'bg-indigo-600' : 'bg-slate-300'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} /></button>
        Auto-analyze
      </label>
      <Button icon={Settings} onClick={() => setOpen(true)} title="What is read by itself, retries, refresh, the daily limit, and the calls made so far">Settings and usage</Button>
      {open && <AutoSettings auto={auto} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Shown only when there is something to say: the progress of a running analysis, the daily limit, and the competitors that could not be read. One slim line each. */
export function AutoNotices({ auto }) {
  const { prog, stop } = auto;
  const failed = Object.entries(prog.failed || {});
  if (!prog.running && !prog.limit_reached && !failed.length) return null;
  return (
    <div className="space-y-1.5">
      {prog.running && (
        <div className="flex items-center gap-3 rounded-lg bg-indigo-50/70 ring-1 ring-indigo-100 px-3 py-2">
          <Loader2 size={15} className="animate-spin text-indigo-600 shrink-0" />
          <span className="text-13 text-slate-800 shrink-0"><b>Analyzing competitors</b> {prog.done} of {prog.total}{prog.current ? ` · now ${prog.current}` : ''}</span>
          <div className="flex-1 h-1.5 rounded-full bg-white overflow-hidden min-w-[60px]"><div className="h-full rounded-full bg-indigo-500 transition-all" style={{ width: `${Math.max(4, (prog.done / Math.max(1, prog.total)) * 100)}%` }} /></div>
          <Button size="sm" onClick={stop}>Stop</Button>
        </div>
      )}
      {!prog.running && prog.limit_reached && <div role="status" className="rounded-lg bg-amber-50 ring-1 ring-amber-200 px-3 py-1.5 text-12.5 text-amber-900"><b>Today's automatic limit is reached.</b> The rest waits until tomorrow, or raise the limit in Settings and usage.</div>}
      {!prog.running && failed.length > 0 && <div role="status" className="rounded-lg bg-amber-50 ring-1 ring-amber-200 px-3 py-1.5 text-12.5 text-amber-900 truncate" title={failed.map(([d, m]) => `${d}: ${m}`).join('\n')}><b>{failed.length} competitor{failed.length === 1 ? '' : 's'} could not be fully read.</b> {failed[0][0]}: {failed[0][1]}{failed.length > 1 ? ` (and ${failed.length - 1} more)` : ''}</div>}
    </div>
  );
}

/** How a competitor's Match score was worked out: every factor that was measured, its weight and how much it added. A factor that could not be measured is named and left out, the rest count for more. */
function MatchDrawer({ c, rating, onClose, onProfile }) {
  const r = c.maps?.relevance;
  const W = rating?.weights || {};
  const L = rating?.labels || {};
  const f = r?.factors || {};
  const used = Object.keys(f).filter(k => W[k]);
  const total = used.reduce((a, k) => a + W[k], 0) || 1;
  const missing = Object.keys(W).filter(k => !(k in f));
  const capped = f.services != null && f.intent != null && Math.min(f.services, f.intent) < 40;
  return (
    <Modal open onClose={onClose} width="max-w-xl" title={`Match score: ${c.name}`} footer={<><Button onClick={onClose}>Close</Button><Button variant="primary" onClick={onProfile}>Open full profile</Button></>}>
      <div className="flex items-center gap-4">
        <span className="text-26 font-bold tabular-nums text-slate-900">{r.score}<span className="text-14 font-medium text-slate-400"> / 100</span></span>
        <div><Badge tone={r.label === 'direct' ? 'green' : r.label === 'related' ? 'amber' : 'gray'}>{r.label_text}</Badge>
          <div className="text-12 text-slate-500 mt-0.5">Direct from {rating?.direct_at ?? 65}, related from {rating?.related_at ?? 40}. This is how closely it competes with your business. It is not Domain Authority.</div></div>
      </div>
      {r.reason && <p className="mt-3 text-13 text-slate-700">{r.reason} <span className="text-slate-400">({r.judged_by === 'ai' ? 'judged by AI' : 'judged from the words on its listing and site'})</span></p>}
      <table className="mt-3 w-full text-12.5">
        <thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Factor</th><th className="font-medium text-right">Score</th><th className="font-medium text-right">Weight</th><th className="font-medium text-right">Adds</th></tr></thead>
        <tbody className="divide-y divide-slate-100">
          {used.sort((a, b2) => W[b2] * f[b2] - W[a] * f[a]).map(k => (
            <tr key={k}><td className="py-1.5"><div className="text-slate-900">{L[k] || k}</div><div className="h-1.5 w-40 rounded-full bg-slate-100 mt-1 overflow-hidden"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.max(0, Math.min(100, f[k]))}%` }} /></div></td>
              <td className=" tabular-nums">{f[k]}</td><td className=" tabular-nums text-slate-500">{Math.round((W[k] / total) * 100)}%</td><td className=" tabular-nums font-semibold">{((f[k] * W[k]) / total).toFixed(1)}</td></tr>))}
        </tbody>
      </table>
      {missing.length > 0 && <p className="mt-2 text-12 text-slate-500">Not measured, so left out (the others count for more): {missing.map(k => L[k] || k).join(', ')}.</p>}
      {capped && <p className="mt-2 text-12.5 text-amber-700">Capped: its services or the need it serves score under 40, so it cannot count as a direct competitor however near or visible it is.</p>}
      {r.traffic_from && <p className="mt-2 text-12 text-slate-500">Organic traffic strength comes from {r.traffic_from === 'keywords' ? 'its kept ranked keywords' : 'the strength of its site (Domain Authority), as no keyword read exists yet'}.</p>}
    </Modal>
  );
}

const REFRESH = [[0, 'Never by itself'], [7, 'Every 7 days'], [14, 'Every 14 days'], [30, 'Every 30 days']];
const PROVIDER = { apify_moz: 'Domain Authority (Moz via Apify)', apify_ranked: 'Ranked keywords (Apify)', google_places: 'Google Places' };

/** What is read by itself and how often, plus the calls made so far for this project. Every change is saved at once. */
function AutoSettings({ auto, onClose }) {
  const [cfg, setCfg] = useState(null);
  const [use, setUse] = useState(null);
  const [err, setErr] = useState('');
  const cfgUrl = `${auto.base}/config`;
  const loadUse = () => api(`${auto.base}/usage`).then(setUse).catch(e => setErr(e.message));
  useEffect(() => { api(cfgUrl).then(setCfg).catch(e => setErr(e.message)); loadUse(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async (patch) => {
    setCfg(c => ({ ...c, ...patch }));
    try { const r = await api(cfgUrl, { method: 'PUT', body: patch }); setCfg(r); if ('auto_analyze' in patch) auto.setOn(r.auto_analyze); loadUse(); } catch (e) { setErr(e.message); }
  };
  const Check1 = ({ k, label, hint }) => <label className="flex items-start gap-2.5 py-1.5 cursor-pointer"><input type="checkbox" checked={!!cfg[k]} onChange={e => save({ [k]: e.target.checked })} className="mt-1 accent-indigo-600" /><span><span className="block text-13 text-slate-900">{label}</span>{hint && <span className="block text-12 text-slate-500">{hint}</span>}</span></label>;
  const Num = ({ k, label, min, max, hint }) => <label className="flex items-center gap-3 py-1.5 text-13 text-slate-900"><span className="flex-1">{label}{hint && <span className="block text-12 text-slate-500">{hint}</span>}</span><input type="number" min={min} max={max} defaultValue={cfg[k]} onBlur={e => e.target.value !== '' && Number(e.target.value) !== cfg[k] && save({ [k]: Number(e.target.value) })} aria-label={label} className="h-8 w-20 rounded-lg ring-1 ring-inset ring-slate-300 px-2 text-13 text-right" /></label>;
  return (
    <Modal open onClose={onClose} title="Automatic analysis: settings and usage" width="max-w-2xl" footer={<Button onClick={onClose}>Close</Button>}>
      {err && <ErrorNote>{err}</ErrorNote>}
      {!cfg ? <p className="text-13 text-slate-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Loading…</p> : (
        <div className="space-y-4">
          <div className="divide-y divide-slate-100">
            <Check1 k="auto_analyze" label="Analyze newly found competitors automatically" hint="Also decides whether the scheduler reads competitors on its own." />
            <Check1 k="authority" label="Fetch Domain Authority" hint="Moz, read through Apify." />
            <Check1 k="keywords" label="Fetch the keywords each competitor ranks for" hint="Apify ranked-keywords actor. Paid per keyword." />
            <Check1 k="retry_failed" label="Try again when a read failed or only half worked" hint="Waits 30 minutes between tries, up to the number below." />
            <Num k="max_retries" label="Tries in a row" min={1} max={10} />
            <label className="flex items-center gap-3 py-1.5 text-13 text-slate-900"><span className="flex-1">Read analyzed competitors again</span>
              <Select value={cfg.refresh_days} onChange={e => save({ refresh_days: Number(e.target.value) })} aria-label="Refresh period" className="h-8 rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2 text-13">{REFRESH.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></label>
            <Num k="cache_hours" label="Keep a read as fresh for (hours)" min={0} max={720} hint="A competitor read more recently is not requested again; its saved figures are shown instead. Only Refresh on its row reads it again. Default 168 (7 days)." />
            <Num k="daily_limit" label="Most automatic reads a day" min={1} max={500} hint="Each read is paid at Apify (about $0.04 plus $0.003 a keyword)." />
          </div>
          {use && (
            <div>
              <h4 className="text-13 font-semibold text-slate-900">Usage</h4>
              <p className="text-12.5 text-slate-600 mt-0.5">Today: {use.today.automatic} automatic read{use.today.automatic === 1 ? '' : 's'} of {use.today.daily_limit} allowed · {use.today.all} in all.</p>
              {Object.keys(use.paused || {}).length > 0 && <p className="mt-1 text-12.5 text-amber-700">Paused after a quota or rate-limit answer: {Object.entries(use.paused).map(([k, v]) => `${PROVIDER[k] || k} until ${v}`).join(', ')}. Reads in that time are skipped, not failed.</p>}
              {use.providers.length ? (
                <table className="mt-2 w-full text-12.5"><thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Provider</th><th className="font-medium text-right">Calls</th><th className="font-medium text-right">Failed</th><th className="font-medium text-right">Cost</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">{use.providers.map(p => <tr key={p.provider}><td className="py-1">{PROVIDER[p.provider] || p.provider}</td><td className=" tabular-nums">{p.calls}</td><td className={` tabular-nums ${p.failed ? 'text-rose-600 font-semibold' : ''}`}>{p.failed}</td><td className=" tabular-nums">{p.cost ? `$${p.cost.toFixed(2)}` : '—'}</td></tr>)}</tbody></table>
              ) : <p className="mt-2 text-12.5 text-slate-500">No calls made yet for this project.</p>}
              {use.latest.length > 0 && <details className="mt-2"><summary className="text-12.5 text-indigo-700 cursor-pointer">Latest {Math.min(10, use.latest.length)} calls</summary>
                <ul className="mt-1 text-12 text-slate-600 space-y-0.5">{use.latest.slice(0, 10).map((c, i) => <li key={i}><span className={c.ok ? 'text-emerald-700' : 'text-rose-600'}>{c.ok ? 'ok' : 'failed'}</span> · {PROVIDER[c.provider] || c.provider} · {c.target} · {fdate(c.at)}{c.detail ? ` · ${c.detail}` : ''}</li>)}</ul></details>}
            </div>
          )}
        </div>)}
    </Modal>
  );
}

function Logo({ host, name }) {
  // A letter, not the site's own icon: loading icons from the web logs a 404 in the console for every competitor site that is down or unknown.
  return <span className="w-8 h-8 rounded-md bg-indigo-50 text-indigo-700 inline-flex items-center justify-center text-13 font-bold shrink-0">{(name || host || '?').trim().charAt(0).toUpperCase()}</span>;
}

function Stat({ icon: Icon, label, value, sub, tone, help }) {
  return (
    <div className="rounded-2xl bg-white ring-1 ring-slate-200 shadow-sm px-4 py-4 flex items-center gap-4 min-w-0">
      <span className={`w-12 h-12 rounded-xl inline-flex items-center justify-center shrink-0 ${tone}`}><Icon size={23} /></span>
      <div className="min-w-0">
        <div className="text-26 font-bold text-slate-900 tabular-nums leading-none">{value}</div>
        <div className="mt-1.5 text-13 font-medium text-slate-700 flex items-center gap-1">{label}{help && <Tip text={help} align="left"><span tabIndex={0} aria-label={help} className="cursor-help text-slate-400 text-11 font-bold rounded-full ring-1 ring-slate-300 w-4 h-4 inline-flex items-center justify-center">?</span></Tip>}</div>
        {sub && <div className="text-12 text-slate-500 truncate" title={sub}>{sub}</div>}
      </div>
    </div>
  );
}

/** The four figures above the table, as one slim line. Each is counted on its own: discovered (unique domains found), selected (confirmed by you), analyzed (every part read), Avg DA (only the sites that have one). The note under each is its tooltip. */
export function AnalysisStats({ rows, status, isChosen, metrics }) {
  const uniq = (list) => new Set(list.map(c => c.host || `name:${(c.name || '').toLowerCase()}`)).size;
  const das = [...new Map(rows.filter(c => c.host).map(c => [c.host, metrics[c.host]?.da])).values()].filter(v => v != null);
  const discovered = uniq(rows);
  const analyzed = uniq(rows.filter(c => status(c) === 'analyzed'));
  const items = [
    [Users, discovered, 'discovered', `${discovered} unique domains found`, 'Unique competitor websites found on Google Maps or added by hand. A business seen twice counts once. Found means a search showed it; it is only saved when you save it, and chosen when you tick it (see the words at the top of the page).', 'text-indigo-600'],
    [BarChart3, analyzed, 'analyzed', `${discovered - analyzed} not fully read`, 'Competitors whose Domain Authority and ranked keywords were both read. Reading only one of them is Partly read and does not count here.', 'text-sky-600'],
  ];
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
      {items.map(([Icon, v, label, sub, help, tone]) => (
        <Tip key={label} text={`${sub}. ${help}`} align="left">
          <span tabIndex={0} className="inline-flex items-center gap-2 cursor-help">
            <Icon size={16} className={tone} />
            <b className="text-16 text-slate-900 tabular-nums leading-none">{v}</b>
            <span className="text-12.5 text-slate-600">{label}</span>
          </span>
        </Tip>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------------------------- the table
export function CompetitorsPanel({ b, auto, rating, onListing, rows, scope, setScope, nearCount, allCount, radius, placeName, isChosen, metrics, reload, onChoose, onRemove, onAdd, onDetail, onGo, addBusy, addError, onFindMaps, findBusy, actionsHost }) {
  const [toast, toastNode] = useToast();
  const [sel, setSel] = useState(() => new Set());
  const [running, setRunning] = useState({}); // host -> 'running' | 'failed'
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [kinds, setKinds] = useState({}); // competitor id -> direct | indirect | '' (just set)
  const [hist, setHist] = useState(null); // {c, runs, loading}
  const [why, setWhy] = useState(null); // the competitor whose Match score is open
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [nameBusy, setNameBusy] = useState(false);
  const nameTyped = useRef(false); // a name the person typed is never overwritten by the one read from the site
  useEffect(() => { // the business name is read from the website once its address stops changing
    const u = url.trim();
    if (!adding || nameTyped.current || !/^(https?:\/\/)?[^\s/]+\.[a-z]{2,}/i.test(u)) return undefined;
    let live = true;
    const t = setTimeout(async () => {
      setNameBusy(true);
      try { const r = await api(`/competitors/site-name?url=${encodeURIComponent(u)}`); if (live && !nameTyped.current && r?.name) setName(r.name); } catch { /* the name stays empty: it can be typed */ }
      if (live) setNameBusy(false);
    }, 700);
    return () => { live = false; clearTimeout(t); setNameBusy(false); };
  }, [url, adding]);
  const [viewKeys, setViewKeys] = useState(null); // the keys of the rows the table shows now (filtered, sorted): the header checkbox selects these

  const queue = auto?.prog?.queue || [];
  const failedBy = auto?.prog?.failed || {};
  const noSite = (c) => !c.host && Boolean(c.reg?.id); // no website: its Google Maps and Business Profile listing is read instead
  const st = (c) => (noSite(c) ? (running[`listing:${c.reg.id}`] ? 'running' : c.reg.listing_done ? 'listing' : 'pending') : null) || running[c.host] || (auto?.prog?.running && auto.prog.current === c.host ? 'running' : auto?.prog?.running && queue.includes(c.host) ? 'queued' : metrics[c.host]?.status || 'pending');
  const [flip, setFlip] = useState({}); // a tick shows at once, and is undone if the server refuses
  const data = useMemo(() => rows.map(c => ({ ...c, m: metrics[c.host] || {}, status: st(c), chosen: c.key in flip ? flip[c.key] : isChosen(c) })), [rows, metrics, running, auto?.prog, isChosen, flip]); // eslint-disable-line react-hooks/exhaustive-deps
  const [onlyChosen, setOnlyChosen] = useState(false); // show every competitor found, or only the ones you chose
  const shown = onlyChosen ? data.filter(c => c.chosen) : data;
  const picked = data.filter(c => sel.has(c.key));
  const toggle = (k) => setSel(s => { const n = new Set(s); n.has(k) ? n.delete(k) : n.add(k); return n; });
  const view = viewKeys ? data.filter(c => viewKeys.has(c.key)) : data; // read from the current data, so the ticks it holds are never out of date
  const allOn = view.length > 0 && view.every(c => c.chosen);
  const chosenRows = data.filter(c => c.chosen);

  const setKind = async (c, kind) => {
    if (!c.reg?.id) { toast('Save this competitor first (select it), then mark it direct or indirect.'); return; }
    try { await api(`/competitors/${c.reg.id}/kind`, { method: 'PATCH', body: { kind: kind || null } }); setKinds(k => ({ ...k, [c.reg.id]: kind || '' })); } catch (e) { toast(e.message); }
  };
  const kindOf = (c) => (c.reg?.id != null && kinds[c.reg.id] !== undefined ? kinds[c.reg.id] : c.reg?.kind) || '';
  const openHistory = async (c) => {
    setHist({ c, runs: [], loading: true });
    try { const r = await api(`/businesses/${b.id}/keyword-workspace/competitor-analysis/history?domain=${encodeURIComponent(c.host)}`); setHist({ c, runs: r.runs || [], loading: false }); } catch (e) { setHist({ c, runs: [], loading: false, error: e.message }); }
  };
  const analyze = async (list, force = false) => {
    const sites = list.filter(c => noSite(c) && onListing && !running[`listing:${c.reg.id}`]);
    for (const c of sites) { // a competitor with no website: its Google listing is read
      setRunning(r => ({ ...r, [`listing:${c.reg.id}`]: 'running' }));
      try { await onListing(c.reg); } finally { setRunning(x => { const n = { ...x }; delete n[`listing:${c.reg.id}`]; return n; }); }
    }
    const todo = list.filter(c => c.host && running[c.host] !== 'running');
    if (!todo.length) { if (!sites.length) toast('Nothing to analyze: these have no website and no Google listing.'); else toast(`${sites.length} Google listing${sites.length === 1 ? '' : 's'} read`); return; }
    let ok = 0;
    for (const c of todo) { // one competitor at a time, each row shows its own state
      setRunning(r => ({ ...r, [c.host]: 'running' }));
      try {
        const r = await api(`/businesses/${b.id}/keyword-workspace/competitor-analysis/analyze`, { method: 'POST', body: { domain: c.host, limit: 100, force }, timeout: 240000 });
        setRunning(x => { const n = { ...x }; delete n[c.host]; return n; });
        await reload();
        if (r.cached) toast(`${c.name}: ${r.notes[0]}`); else if (r.notes?.length) toast(`${c.name}: ${r.notes[0]}`); else ok += 1;
      } catch (e) { setRunning(x => ({ ...x, [c.host]: 'failed' })); toast(`${c.name}: ${e.message}`); }
    }
    if (ok) toast(`${ok} competitor${ok === 1 ? '' : 's'} analyzed`);
  };
  // Bulk analysis: many competitors one after the other, with the scope chosen first, the cost shown, progress, and a Stop. A competitor read in the last days is skipped (its saved figures stay), unless refresh is ticked.
  const [bulk, setBulk] = useState(null); // {scope, refresh, running, done, total, failed, finished}
  const stopBulk = useRef(false);
  const bulkLists = { new: data.filter(c => (c.host || noSite(c)) && c.chosen && c.status !== 'analyzed' && c.status !== 'listing'), chosen: data.filter(c => c.host && c.chosen), shown: shown.filter(c => c.host), all: data.filter(c => c.host) };
  const runBulk = async () => {
    const list = bulkLists[bulk.scope] || [];
    if (!list.length) return;
    stopBulk.current = false;
    setBulk(x => ({ ...x, running: true, done: 0, total: list.length, failed: 0, finished: false }));
    let done = 0, failed = 0;
    for (const c of list) {
      if (stopBulk.current) break;
      setRunning(r => ({ ...r, [c.host]: 'running' }));
      try {
        const r = await api(`/businesses/${b.id}/keyword-workspace/competitor-analysis/analyze`, { method: 'POST', body: { domain: c.host, limit: 100, force: Boolean(bulk.refresh) }, timeout: 240000 });
        if (r.run && r.run.status !== 'analyzed' && !r.cached) failed += 1;
      } catch { failed += 1; }
      setRunning(x => { const n = { ...x }; delete n[c.host]; return n; });
      done += 1;
      setBulk(x => ({ ...x, done, failed }));
      await reload();
    }
    setBulk(x => ({ ...x, running: false, finished: true, done, failed }));
    toast(`${done} competitor${done === 1 ? '' : 's'} processed${failed ? `, ${failed} could not be read fully` : ''}.`);
  };
  const choose = async (list, on) => {
    const keys = list.map(c => c.key);
    setFlip(f => ({ ...f, ...Object.fromEntries(keys.map(k => [k, on])) }));
    let failed = 0;
    for (const c of list) { try { await onChoose({ ...(c.reg || {}), id: c.reg?.id, name: c.name, website: c.website, maps: c.maps }, on); } catch { failed += 1; } }
    setFlip(f => { const n = { ...f }; keys.forEach(k => delete n[k]); return n; });
    setSel(new Set());
    if (failed) { toast(`${failed} could not be ${on ? 'chosen' : 'taken out'}: the list was not changed for ${failed === 1 ? 'it' : 'them'}.`); return; }
    toast(on ? `${list.length === 1 ? list[0].name : `${list.length} competitors`} chosen: now followed in Competitor Watch.` : `${list.length === 1 ? list[0].name : `${list.length} competitors`} taken out of Competitor Watch.`);
  };
  const remove = async () => { for (const c of picked.filter(x => x.reg)) await onRemove(c.reg); setSel(new Set()); setConfirm(false); };
  const submitAdd = async (e) => { e.preventDefault(); if (await onAdd(url.trim(), name.trim())) { setUrl(''); setName(''); nameTyped.current = false; setAdding(false); } };
  const city = (c) => (c.maps?.address || '').split(',').slice(-3, -1).map(x => x.trim()).filter(Boolean).join(', ') || (c.maps?.address || '').split(',')[0];
  // A figure that is a link: pressing it lands on the page that explains it, and a sentence says where.
  const Go = ({ tip, onClick, children }) => (
    <Tip text={tip} align="left"><button type="button" onClick={onClick} aria-label={tip} className="rounded px-1 -mx-1 cursor-pointer hover:bg-indigo-50 hover:text-indigo-700 hover:underline decoration-dotted underline-offset-2 focus-visible:ring-2 focus-visible:ring-indigo-400/60 outline-none">{children}</button></Tip>
  );
  // A saved name that is only the website's address (healthcaredms.com) is not shown twice: the address line becomes a plain "Visit website" link.
  const sameAsHost = (c) => String(c.name || '').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '') === String(c.host || '').toLowerCase();
  const num0 = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
  const Icon = ({ label, onClick, children, disabled, tone = 'text-slate-500 hover:text-indigo-700' }) => <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={`p-1 cursor-pointer disabled:opacity-30 disabled:cursor-default ${tone}`}>{children}</button>;

  const cols = [
    {
      id: 'sel', header: <input type="checkbox" aria-label="Choose every competitor shown" title="Tick to choose every competitor shown: they are followed in Competitor Watch" checked={allOn} onChange={e => choose(view.filter(c => c.chosen !== e.target.checked), e.target.checked)} className="h-5 w-5 cursor-pointer rounded accent-indigo-600" />, csv: false,
      cell: c => <input type="checkbox" disabled={c.key in flip} aria-label={`Choose ${c.name} for Competitor Watch`} title={c.chosen ? 'Chosen: followed in Competitor Watch. Untick to take it out.' : 'Tick to choose it: it is then followed in Competitor Watch'} checked={c.chosen} onChange={() => choose([c], !c.chosen)} className="h-5 w-5 cursor-pointer rounded accent-indigo-600 disabled:opacity-60" />, className: 'pl-3 pr-2 py-2.5 w-10', thClass: 'pl-3 pr-2 py-3 w-10'
    },
    {
      id: 'name', header: 'Competitor', first: 'asc', value: c => [c.name, c.host, city(c), c.maps?.distance_m != null ? `${(c.maps.distance_m / 1000).toFixed(1)} km` : ''].filter(Boolean).join(' · '), className: 'px-3 py-1.5 min-w-[220px] max-w-[280px]',
      tip: { what: 'The competitor, its website and where it is. The distance is from the place you are searching. Press the name for its full profile.', from: 'Google Places' },
      cell: c => (
        <div className="flex items-center gap-2.5">
          <Logo host={c.host} name={c.name} />
          <div className="min-w-0">
            <button type="button" onClick={() => onDetail(c)} className="block max-w-full text-left font-semibold text-slate-900 hover:text-indigo-700 hover:underline truncate cursor-pointer" title={`Open the full profile of ${c.name}: rankings, strategy, Google Maps listing, site and links`}>{c.name}{c.chosen && <span className="ml-2 text-11 font-semibold text-emerald-700">Chosen</span>}</button>
            {c.host && !sameAsHost(c) ? <a href={`https://${c.host}`} target="_blank" rel="noreferrer" title={`Open ${c.host} in a new tab`} className="text-12.5 text-blue-700 hover:underline inline-flex items-center gap-1 max-w-full"><span className="truncate">{c.host}</span><ExternalLink size={10} className="shrink-0" /></a> : c.host ? <a href={`https://${c.host}`} target="_blank" rel="noreferrer" title={`Open ${c.host} in a new tab`} className="text-12 text-slate-400 hover:text-blue-700 hover:underline inline-flex items-center gap-1">Visit website<ExternalLink size={10} className="shrink-0" /></a> : <span className="block text-12 text-slate-400">no website</span>}
            <span className="flex items-center gap-1 text-12 text-slate-500 min-w-0"><MapPin size={11} className="text-slate-400 shrink-0" />{c.maps?.address ? <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${c.name} ${c.maps.address}`)}`} target="_blank" rel="noreferrer" title={`${c.maps.address}. Open it on Google Maps in a new tab`} className="truncate hover:text-indigo-700 hover:underline">{city(c)}</a> : <span className="truncate text-slate-400">location not available</span>}{c.maps?.distance_m != null && <span className="shrink-0 text-slate-400">· {c.maps.distance_m < 1000 ? `${c.maps.distance_m} m` : `${(c.maps.distance_m / 1000).toFixed(1)} km`}</span>}</span>
          </div>
        </div>)
    },
    {
      id: 'source', header: 'Found by', value: c => (c.reg?.discovery?.length ? c.reg.discovery : [c.reg?.source || (c.maps ? 'google_places' : '')]).filter(Boolean).map(x => SOURCE[x] || x).join(', '), className: 'px-3 py-1.5 text-12.5 text-slate-600', hide: true,
      tip: { what: 'How it was found. A business found on Google Maps is a local competitor; it is not automatically a competitor for organic search.', from: 'Google Places, organic search or added by hand' },
      cell: c => <span>{(c.reg?.discovery?.length ? c.reg.discovery : [c.reg?.source || (c.maps ? 'google_places' : '')]).filter(Boolean).map(x => SOURCE[x] || x).join(', ') || <span className="text-slate-300">Not available</span>}</span>
    },
    {
      id: 'kind', header: 'Type', value: c => (KIND[kindOf(c)] || ['Not judged'])[0], className: 'px-3 py-1.5 whitespace-nowrap',
      tip: { what: 'Your own judgement: a direct competitor sells what you sell to the same customers; an indirect one overlaps only in part. Press to change it.' },
      cell: c => { const k = kindOf(c); const next = k === 'direct' ? 'indirect' : k === 'indirect' ? '' : 'direct'; return <button type="button" onClick={() => setKind(c, next)} title={`Press to set: ${next ? KIND[next][0] : 'not judged'}`} className={`text-12 font-semibold px-2 py-0.5 rounded-full ring-1 cursor-pointer ${k ? KIND[k][1] : 'text-slate-400 ring-slate-200 bg-white'}`}>{k ? KIND[k][0] : 'Not judged'}</button>; }
    },
    { id: 'gmaps', header: 'Rating', right: true, first: 'desc', value: c => c.reg?.rating ?? c.maps?.rating ?? null,
      tip: { what: 'Its average Google rating and how many reviews it has, from its Google Maps listing. It is there even when the competitor has no website.', from: 'Google Maps' },
      cell: c => { const r = c.reg?.rating ?? c.maps?.rating; const n = c.reg?.reviews ?? c.maps?.reviews; return r == null ? <span className="text-slate-300">—</span> : <span className="tabular-nums" title={`${r} stars from ${n ?? '?'} Google reviews`}>★ {r}{n != null && <span className="text-slate-500"> ({num0(n)})</span>}</span>; } },
    { id: 'mapsrank', header: 'Maps rank', right: true, value: c => c.reg?.maps_rank ?? c.maps?.rank ?? null,
      tip: { what: 'Its best position on Google Maps in your last Find, and how many of your searches (business type and services) showed it. Lower is better.', from: 'Google Places' },
      cell: c => { const rk = c.reg?.maps_rank ?? c.maps?.rank, fn = c.reg?.found_for ?? c.maps?.found_for, fb = c.reg?.found_by || c.maps?.found_by_all || []; return (rk ? <span className="tabular-nums" title={fb.length ? `Shown for: ${fb.join(', ')}` : undefined}>#{rk}{fn > 1 && <span className="text-slate-500"> · {fn} searches</span>}</span> : <span className="text-slate-300">—</span>); } },
    { id: 'listing', hide: true, header: 'Listing score', right: true, first: 'desc', value: c => c.reg?.listing_score ?? null,
      tip: { what: 'How complete its Google listing is, 0 to 100: category, description, phone, website, hours, photos, reviews and rating.', from: 'Google Maps listing' },
      cell: c => (c.reg?.listing_score == null ? <span className="text-slate-300">—</span> : <span className="tabular-nums">{c.reg.listing_score}</span>) },
    { id: 'da', header: 'DA', value: c => c.m.da ?? null, first: 'desc', tip: { what: 'Domain Authority, 0 to 100: how strongly a site is likely to rank. It is not the Match score.', from: 'Moz, read through Apify' }, className: 'px-3 py-1.5', thClass: 'px-3 py-2', cell: c => <Go tip={`Domain Authority of ${c.host || c.name}: ${c.m.da ?? 'not read yet'}. Open the backlink comparison for it`} onClick={() => onGo('backlinks', c.host)}><span className={`inline-flex items-center justify-center min-w-[34px] h-7 px-2 rounded-md text-13 font-bold ${daTone(c.m.da)}`}>{c.m.da ?? '—'}</span></Go> },
    { id: 'kw', header: 'Keywords', right: true, first: 'desc', value: c => c.m.keywords ?? null, tip: { what: 'How many keywords it ranks for in a ranked-keywords read, for the market below. Not available until analyzed.', from: 'Ranked-keywords read (Apify)' }, cell: c => <Go tip={`See the ${num0(c.m.keywords)} keywords ${c.name} ranks for, and where you stand against it`} onClick={() => onGo('keywords', c.host)}>{num0(c.m.keywords)}</Go> },
    { id: 'top3', hide: true, header: 'Top 3', right: true, first: 'desc', value: c => c.m.top3 ?? null, tip: { what: 'Keywords where it holds one of the first three positions.', from: 'Counted from its ranked keywords' }, cell: c => <Go tip={`See the keywords where ${c.name} is in the top 3`} onClick={() => onGo('keywords', c.host, 'top3')}>{num0(c.m.top3)}</Go> },
    { id: 'top10', hide: true, header: 'Top 10', right: true, first: 'desc', value: c => c.m.top10 ?? null, tip: { what: 'Keywords on page 1 of Google.', from: 'Counted from its ranked keywords' }, cell: c => <Go tip={`See the keywords where ${c.name} is on page 1`} onClick={() => onGo('keywords', c.host, 'top10')}>{num0(c.m.top10)}</Go> },
    { id: 'avg', hide: true, header: 'Avg position', right: true, value: c => c.m.avg_position ?? null, tip: { what: 'Average position across its ranked keywords. Lower is better.', from: 'Counted from its ranked keywords' }, cell: c => <Go tip={`Average position of ${c.name} across its ranked keywords. Open them`} onClick={() => onGo('keywords', c.host)}>{c.m.avg_position == null ? '—' : `#${c.m.avg_position}`}</Go> },
    { id: 'traffic', header: 'Traffic', right: true, first: 'desc', value: c => c.m.traffic ?? null, tip: { what: 'Estimated organic visits a month. An estimate, not verified traffic.', from: 'Estimated from ranked keywords' }, cell: c => <Go tip={`Estimated monthly visits to ${c.name}. Open the traffic comparison`} onClick={() => onGo('traffic', c.host)}>{kfmt(c.m.traffic)}</Go> },
    { id: 'rd', hide: true, header: 'Ref. domains', right: true, first: 'desc', value: c => c.m.rd ?? null, cell: c => <Go tip={`Websites linking to ${c.name}. Open the backlink comparison`} onClick={() => onGo('backlinks', c.host)}>{kfmt(c.m.rd)}</Go>, tip: { what: 'Websites linking to it. Not available until analyzed.', from: 'Moz' } },
    {
      id: 'match', header: 'Match', first: 'desc', value: c => c.maps?.relevance?.score ?? null, tip: { what: 'Match score, 0 to 100: how closely it competes with your business. Press the score for the factors. It is not Domain Authority.', from: 'Calculated here from its Maps listing and site' },
      cell: c => (!c.maps?.relevance && rating?.loading ? <span className="inline-flex items-center gap-1 text-12 text-slate-400"><Loader2 size={12} className="animate-spin" />rating…</span> : c.maps?.relevance ? <Go tip={`${c.maps.relevance.label_text || 'Match'}, score ${c.maps.relevance.score}/100. Press to see which factors make it up`} onClick={() => setWhy(c)}><span className="inline-flex min-w-[64px] flex-col gap-1"><span className="inline-flex items-center gap-1.5"><b className="tabular-nums">{c.maps.relevance.score}</b><span className={`w-2 h-2 rounded-full ${c.maps.relevance.label === 'direct' ? 'bg-emerald-500' : c.maps.relevance.label === 'related' ? 'bg-amber-400' : 'bg-slate-300'}`} /></span><span className="h-1 w-full overflow-hidden rounded-full bg-slate-100"><span className={`block h-full rounded-full ${c.maps.relevance.label === 'direct' ? 'bg-emerald-500' : c.maps.relevance.label === 'related' ? 'bg-amber-400' : 'bg-slate-300'}`} style={{ width: `${Math.max(4, Math.min(100, c.maps.relevance.score))}%` }} /></span></span></Go> : <span className="text-slate-300">—</span>)
    },
    {
      id: 'last', hide: true, header: 'Last analyzed', first: 'desc', value: c => c.m.kw_read_at || c.m.site_read_at || null, className: 'px-3 py-1.5 whitespace-nowrap text-12.5 text-slate-600', tip: { what: 'When its figures were last read. Not available until it has been analyzed.' },
      cell: c => { const t = c.m.kw_read_at || c.m.site_read_at; return t ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : <span className="text-slate-300">Not available</span>; }
    },
    {
      id: 'status', header: 'Status', value: c => (STATUS[c.status] || STATUS.pending)[0], className: 'px-3 py-1.5 whitespace-nowrap',
      cell: c => {
        const done = c.status === 'analyzed' || c.status === 'partial' || c.status === 'listing';
        const busy = c.status === 'running' || c.status === 'queued';
        const tip = failedBy[c.host] && !done ? `Last try failed: ${failedBy[c.host]}. Press to analyze again` : done ? `${c.name} is analyzed. Open its traffic comparison` : busy ? 'It is being read now' : c.host ? 'Not analyzed yet. Press to read its Domain Authority and ranked keywords now' : 'It has no website to analyze';
        return <Go tip={tip} onClick={() => (c.status === 'listing' ? onDetail(c) : done ? onGo('traffic', c.host) : busy || (!c.host && !noSite(c)) ? null : analyze([c], true))}><Badge tone={failedBy[c.host] && c.status !== 'analyzed' ? 'amber' : (STATUS[c.status] || STATUS.pending)[1]}>{c.status === 'running' && <Loader2 size={11} className="animate-spin" />}{(STATUS[c.status] || STATUS.pending)[0]}</Badge></Go>;
      }
    },
    { id: 'chosen', header: 'Chosen', value: c => (c.chosen ? 'Yes' : 'No'), hide: true },
    {
      id: 'actions', header: 'Actions', right: true, csv: false, className: 'px-2 py-1.5 text-right whitespace-nowrap',
      cell: c => (
        <span className="inline-flex items-center">
          <Icon label={`View ${c.name}`} onClick={() => onDetail(c)}><Eye size={16} /></Icon>
          <Icon label={c.status === 'analyzed' ? 'Refresh: read it again (uses Apify credit). Its figures are already saved and shown.' : (noSite(c) ? 'Read its Google Maps and Business Profile listing: rating, reviews, phone, hours, services' : 'Analyze now: Domain Authority and ranked keywords')} disabled={(!c.host && !noSite(c)) || c.status === 'running'} onClick={() => analyze([c], true)}><BarChart3 size={16} /></Icon>
          <Icon label="Its keywords" onClick={() => onGo('keywords', c.host)}><Layers size={16} /></Icon>
          <Icon label="Analysis history: every earlier read of this competitor" disabled={!c.host} onClick={() => openHistory(c)}><Clock size={16} /></Icon>
          <Icon label={c.chosen ? 'Remove from chosen competitors' : 'Choose as a competitor'} onClick={() => choose([c], !c.chosen)} tone={c.chosen ? 'text-emerald-600 hover:text-emerald-800' : 'text-slate-500 hover:text-emerald-700'}><CheckCircle2 size={16} /></Icon>
          {c.reg && <Icon label="Remove this competitor" onClick={() => { setSel(new Set([c.key])); setConfirm(true); }} tone="text-slate-400 hover:text-rose-600"><Trash2 size={16} /></Icon>}
        </span>)
    },
  ];
  const Seg = ({ label, value, onChange, options }) => (
    <div className="flex items-center gap-2">
      {label && <span className="text-12 font-semibold uppercase tracking-wide text-slate-500">{label}</span>}
      <div className="inline-flex rounded-lg bg-slate-100 p-0.5" role="group" aria-label={label}>
        {options.map(([v, l, n, tip]) => <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)} title={tip}
          className={`h-8 cursor-pointer rounded-md px-3 text-12.5 font-medium whitespace-nowrap ${value === v ? 'bg-white text-indigo-700 font-semibold shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'}`}>{l}{n != null && <span className={`ml-1.5 tabular-nums ${value === v ? 'text-indigo-500' : 'text-slate-400'}`}>{n}</span>}</button>)}
      </div>
    </div>
  );
  const showDistance = Boolean(setScope && allCount > nearCount);
  const actions = (<>
    {showDistance && <Seg label="" value={scope} onChange={setScope}
        options={[['near', `Near ${placeName || 'this place'}`, nearCount, `Only competitors within ${Math.round((radius || 5000) / 1000)} km of the place searched, and the ones you chose`], ['all', 'Any distance', allCount, 'Every competitor found, including earlier searches in other places']]} />}
      <Button type="button" size="sm" icon={BarChart3} onClick={() => setBulk({ scope: bulkLists.new.length ? 'new' : bulkLists.chosen.length ? 'chosen' : 'shown', refresh: false, running: false, done: 0, total: 0, failed: 0, finished: false })} title="Analyze many competitors in one go: Domain Authority and ranked keywords, saved for each">Bulk analyze</Button>
      <Button type="button" size="sm" icon={Plus} variant="primary" onClick={() => setAdding(a => !a)} aria-expanded={adding}>Add competitor</Button>
  </>);
  const toolbar = actionsHost ? createPortal(<>{actions}</>, actionsHost) : <div className="mb-3 flex flex-wrap items-center justify-end gap-2">{actions}</div>;

  return (
    <div className="space-y-3">
      {adding && createPortal(
        <div className="fixed inset-0 z-[80] grid place-items-center p-4" role="presentation">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setAdding(false)} />
          <form onSubmit={submitAdd} role="dialog" aria-modal="true" aria-label="Add a competitor" className="relative w-full max-w-lg rounded-2xl bg-white shadow-2xl ring-1 ring-slate-200">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-16 font-semibold text-slate-900">Add a competitor</h2>
              <button type="button" onClick={() => setAdding(false)} aria-label="Close" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 text-18 leading-none">×</button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <label className="block text-12.5 font-medium text-slate-700">Website or domain
                <input autoFocus value={url} onChange={e => setUrl(e.target.value)} placeholder="e.g. competitor.com" aria-label="Competitor website" className="mt-1 h-10 w-full rounded-lg ring-1 ring-inset ring-slate-300 px-3 text-13 font-normal focus:ring-2 focus:ring-indigo-500 outline-none" /></label>
              <label className="block text-12.5 font-medium text-slate-700">Name <span className="font-normal text-slate-400">{nameBusy ? '(reading it from the website…)' : '(filled from the website, you can change it)'}</span>
                <input value={name} onChange={e => { nameTyped.current = e.target.value !== ''; setName(e.target.value); }} placeholder={nameBusy ? 'Reading the website…' : 'The business name'} aria-label="Competitor name" className="mt-1 h-10 w-full rounded-lg ring-1 ring-inset ring-slate-300 px-3 text-13 font-normal focus:ring-2 focus:ring-indigo-500 outline-none" /></label>
              {addError && <ErrorNote>{addError}</ErrorNote>}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 rounded-b-2xl">
              <Button type="button" onClick={() => setAdding(false)}>Cancel</Button>
              <Button type="submit" variant="primary" busy={addBusy} disabled={url.trim().length < 3}>Add competitor</Button>
            </div>
          </form>
        </div>, document.body)}
      {toolbar}
      <DataTable columnsKey="competitors" compactTools dense columns={cols} rows={shown} rowKey={c => c.key} initialSort={{ key: 'match', dir: 'desc' }} pageSize={15} serial minWidth={900} label="competitors"
        exportName="competitors" searchPlaceholder="Search competitors" onState={s => setViewKeys(prev => { const k = new Set(s.rows.map(r => r.key)); return prev && prev.size === k.size && [...k].every(x => prev.has(x)) ? prev : k; })}
        rowClass={c => (sel.has(c.key) ? 'bg-indigo-50/50' : c.chosen ? 'bg-emerald-50/30 hover:bg-emerald-50/60' : 'hover:bg-slate-50')}
        empty={rows.length ? 'No competitor matches these filters.' : scope === 'near' ? `No competitor found within ${radius >= 1000 ? `${radius / 1000} km` : `${radius} m`} of ${placeName || 'this place'}. Try Everywhere, a larger distance or Find more.` : 'No competitors yet. Find them on Google Maps or add one by its website.'} />
      <p className="text-12 text-slate-500">Ranking keywords, Top 3, Top 10, average position and traffic are for the market of this project{rating?.market ? ` (${rating.market})` : ''}, read from each competitor's ranked keywords. Distance and Match are for {placeName || 'the chosen place'}.</p>

      {chosenRows.length > 0 && (
        <div className="sticky bottom-3 z-20"><div role="toolbar" aria-label="Chosen competitors" className="rounded-xl bg-white shadow-xl ring-1 ring-slate-200 px-4 py-2 flex flex-wrap items-center gap-3">
          <span className="px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-800 text-13.5 font-semibold">{chosenRows.length} chosen</span>
          <span className="text-12.5 text-slate-500">Followed in Competitor Watch. Untick a row to take it out.</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <Link to="/competitor-watch"><Button icon={Eye}>Open Competitor Watch</Button></Link>
            <Button variant="primary" icon={BarChart3} disabled={!chosenRows.some(c => c.host)} onClick={() => analyze(chosenRows)} title={`Analyze reads Domain Authority and up to 100 keywords: about $${COST(100)} each at Apify.`}>Analyze chosen</Button>
          </div>
        </div></div>
      )}
      <Modal open={Boolean(bulk)} onClose={() => { if (bulk?.running) return; setBulk(null); }} title="Bulk analysis" width="max-w-lg"
        footer={bulk?.running ? <Button onClick={() => { stopBulk.current = true; }}>Stop after this one</Button> : bulk?.finished ? <Button variant="primary" onClick={() => setBulk(null)}>Done</Button>
          : <><Button onClick={() => setBulk(null)}>Cancel</Button><Button variant="primary" icon={BarChart3} disabled={!(bulkLists[bulk?.scope] || []).length} onClick={runBulk}>Analyze {(bulkLists[bulk?.scope] || []).length || ''}</Button></>}>
        {bulk && (() => {
          const list = bulkLists[bulk.scope] || [];
          const opts = [['new', 'Chosen, not analyzed yet', bulkLists.new.length], ['chosen', 'The ones I chose', bulkLists.chosen.length], ['shown', 'Everything in this list', bulkLists.shown.length], ['all', 'All found', bulkLists.all.length]];
          return (
            <div className="space-y-3 text-13">
              {!bulk.running && !bulk.finished && <>
                <div role="radiogroup" aria-label="Which competitors" className="space-y-1.5">
                  {opts.map(([k, l, n]) => <label key={k} className={`flex items-center justify-between gap-3 rounded-lg px-3 py-2 ring-1 cursor-pointer ${bulk.scope === k ? 'ring-indigo-400 bg-indigo-50/50' : 'ring-slate-200'} ${n ? '' : 'opacity-50'}`}><span className="inline-flex items-center gap-2"><input type="radio" name="bulk-scope" checked={bulk.scope === k} disabled={!n} onChange={() => setBulk(x => ({ ...x, scope: k }))} />{l}</span><span className="tabular-nums text-slate-500">{n}</span></label>)}
                </div>
                <label className="flex items-start gap-2 text-slate-700"><input type="checkbox" className="mt-0.5" checked={bulk.refresh} onChange={e => setBulk(x => ({ ...x, refresh: e.target.checked }))} /><span>Read again even if analyzed recently. Otherwise a competitor read in the last few days is skipped and its saved figures stay.</span></label>
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-slate-600">Each competitor read uses Apify credit: up to about ${COST(100)} for its authority and 100 keywords. {list.length} selected: up to about <b>${(list.length * Number(COST(100))).toFixed(2)}</b> if all are read. Competitors already analyzed recently cost nothing unless you tick the box above.</p>
              </>}
              {(bulk.running || bulk.finished) && <>
                <div className="flex items-center justify-between"><span className="font-medium text-slate-900">{bulk.finished ? 'Finished' : 'Analyzing…'}</span><span className="tabular-nums text-slate-600">{bulk.done} of {bulk.total}</span></div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuenow={bulk.done} aria-valuemax={bulk.total}><div className="h-full bg-indigo-500 transition-all" style={{ width: `${bulk.total ? Math.round((bulk.done / bulk.total) * 100) : 0}%` }} /></div>
                {bulk.failed > 0 && <p className="text-amber-700">{bulk.failed} could not be read fully (for example, Apify credit). Their saved figures stay; try them again later.</p>}
                {bulk.running && <p className="text-slate-500">You can leave this window open; each row shows its own state. Stop ends it after the one being read.</p>}
              </>}
            </div>
          );
        })()}
      </Modal>
      <Modal open={confirm} onClose={() => setConfirm(false)} title="Remove competitors?" width="max-w-md" footer={<><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="danger" onClick={remove}>Remove {picked.filter(c => c.reg).length}</Button></>}>
        <p className="text-13 text-slate-600">These saved competitors are deleted from your list, with their kept keywords: {picked.filter(c => c.reg).map(c => c.name).join(', ')}. Businesses only found on Google Maps are not saved and stay as they are.</p>
      </Modal>
      {why && <MatchDrawer c={why} rating={rating} onClose={() => setWhy(null)} onProfile={() => { const c = why; setWhy(null); onDetail(c); }} />}
      <Modal open={!!hist} onClose={() => setHist(null)} title={hist ? `Analysis history: ${hist.c.name}` : ''} width="max-w-2xl" footer={<Button onClick={() => setHist(null)}>Close</Button>}>
        {hist?.loading ? <p className="text-13 text-slate-500 flex items-center gap-2"><Loader2 size={14} className="animate-spin" />Loading…</p>
          : hist?.error ? <ErrorNote>{hist.error}</ErrorNote>
            : !hist?.runs.length ? <p className="text-13 text-slate-500">Not analyzed yet. Each analysis is kept here; a refresh adds a new line and never replaces an old one.</p>
              : <ul className="space-y-2">{hist.runs.map(r => (
                <li key={r.id ?? 'earlier'} className="rounded-lg ring-1 ring-slate-200 px-3 py-2 text-12.5">
                  <div className="flex flex-wrap items-center gap-2"><Badge tone={(STATUS[r.status] || STATUS.pending)[1]}>{(STATUS[r.status] || [r.status])[0]}</Badge><span className="text-slate-600">{fdate(r.finished_at || r.started_at)}</span><span className="text-slate-400">{r.earlier ? 'read before history was kept' : r.trigger === 'auto' ? 'automatic' : 'by hand'}</span></div>
                  <div className="mt-1 text-slate-600">{Object.entries(r.parts || {}).map(([k, v]) => `${k === 'authority' ? 'Domain Authority' : 'Ranked keywords'}: ${v.status === 'ok' ? 'read' : 'not read'} (${v.provider})`).join(' · ') || '—'}</div>
                  {r.error && <div className="mt-1 text-amber-700">{r.error}</div>}
                  {r.snapshot && Object.values(r.snapshot).some(v => v != null) && <div className="mt-1 text-slate-500">DA {r.snapshot.da ?? '—'} · keywords {num(r.snapshot.keywords)} · top 10 {num(r.snapshot.top10)} · traffic {kfmt(r.snapshot.traffic)} · ref. domains {kfmt(r.snapshot.rd)}</div>}
                </li>))}</ul>}
      </Modal>
      {toastNode}
    </div>
  );
}
// ---------------------------------------------------------------------------------------------------------------------------------- comparison tabs
function Bars({ rows, value, fmt = kfmt, color = '#6366f1' }) {
  const max = Math.max(1, ...rows.map(r => r.v || 0));
  return (
    <ul className="space-y-2.5">{rows.map(r => (
      <li key={r.host} className="flex items-center gap-3"><span className={`w-44 truncate text-13 ${r.you ? 'font-semibold text-slate-900' : 'text-slate-700'}`} title={r.host}>{r.you ? `${r.host} (you)` : r.name}</span>
        <div className="flex-1 h-3 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${Math.max(r.v ? 2 : 0, ((r.v || 0) / max) * 100)}%`, background: r.you ? '#059669' : color }} /></div>
        <span className="w-20  tabular-nums text-13 font-semibold">{r.v == null ? <span className="text-slate-300 font-normal">not read</span> : fmt(r.v)}</span></li>
    ))}</ul>
  );
}

const Panel = ({ title, sub, children, action }) => <div className="rounded-xl bg-white ring-1 ring-slate-200 p-4"><div className="flex items-start gap-3 mb-3"><div><h3 className="text-15 font-semibold text-slate-900">{title}</h3>{sub && <p className="text-12.5 text-slate-500">{sub}</p>}</div>{action && <div className="ml-auto">{action}</div>}</div>{children}</div>;
const unread = (analysis, rows) => rows.filter(c => c.host && !analysis.metrics[c.host]?.keywords).length;

const PALETTE = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#14b8a6', '#ef4444'];

/** One line per competitor: its estimated traffic at the end of each analysis run. Only real runs are points. */
function TrendChart({ trend, hosts }) {
  const series = hosts.map((h, i) => ({ h, color: PALETTE[i % PALETTE.length], pts: (trend[h] || []).filter(p => p.traffic != null) })).filter(x => x.pts.length);
  const many = series.filter(x => x.pts.length >= 2);
  if (!many.length) return <p className="text-13 text-slate-500">{series.length ? 'Each competitor has been analyzed once, so there is no trend yet. A line appears after its second analysis.' : 'No traffic has been read yet.'} Nothing is filled in between analyses.</p>;
  const all = many.flatMap(x => x.pts);
  const t0 = Math.min(...all.map(p => +new Date(p.at))), t1 = Math.max(...all.map(p => +new Date(p.at))), vmax = Math.max(1, ...all.map(p => p.traffic));
  const X = (t) => 40 + (t1 === t0 ? 0.5 : (t - t0) / (t1 - t0)) * 540, Y = (v) => 150 - (v / vmax) * 130;
  return (
    <div>
      <svg viewBox="0 0 600 175" className="w-full h-44" role="img" aria-label="Estimated organic traffic at each analysis">
        <line x1="40" y1="150" x2="580" y2="150" stroke="#e2e8f0" /><line x1="40" y1="20" x2="40" y2="150" stroke="#e2e8f0" />
        <text x="36" y="24" fontSize="10" textAnchor="end" fill="#64748b">{kfmt(vmax)}</text><text x="36" y="150" fontSize="10" textAnchor="end" fill="#64748b">0</text>
        <text x="40" y="168" fontSize="10" fill="#64748b">{new Date(t0).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text><text x="580" y="168" fontSize="10" textAnchor="end" fill="#64748b">{new Date(t1).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>
        {many.map(x => <g key={x.h}><polyline fill="none" stroke={x.color} strokeWidth="2" points={x.pts.map(p => `${X(+new Date(p.at))},${Y(p.traffic)}`).join(' ')} />{x.pts.map((p, i) => <circle key={i} cx={X(+new Date(p.at))} cy={Y(p.traffic)} r="3" fill={x.color}><title>{`${x.h}: ${kfmt(p.traffic)} on ${fdate(p.at)}`}</title></circle>)}</g>)}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-12 text-slate-600">{many.map(x => <span key={x.h} className="inline-flex items-center gap-1.5"><span className="w-3 h-0.5 rounded" style={{ background: x.color }} />{x.h}</span>)}</div>
    </div>
  );
}

export function TrafficTab({ b, rows, analysis, focus = '' }) {
  const [fh, setFh] = useState(focus);
  const [topKw, setTopKw] = useState(null);
  const [trend, setTrend] = useState(null);
  const [kwOf, setKwOf] = useState('');
  const doms = rows.filter(c => c.host && (!focus || sameSite(c.host, focus))).map(c => c.host);
  useEffect(() => {
    if (!b || !doms.length) return undefined;
    let on = true;
    const base = `/businesses/${b.id}/keyword-workspace/competitor-analysis`;
    api(`${base}/top-keywords`, { method: 'POST', body: { domains: doms } }).then(r => on && setTopKw(r.keywords || {})).catch(() => on && setTopKw({}));
    api(`${base}/trend`, { method: 'POST', body: { domains: doms } }).then(r => on && setTrend(r.trend || {})).catch(() => on && setTrend({}));
    return () => { on = false; };
  }, [b?.id, doms.join('|'), analysis.metrics]); // eslint-disable-line react-hooks/exhaustive-deps
  const own = fh ? null : analysis.own;
  const list = rows.filter(c => c.host && (!fh || sameSite(c.host, fh)));
  const mk = (key) => [...(own ? [{ host: own.domain, name: own.domain, you: true, v: own[key] }] : []), ...list.map(c => ({ host: c.host, name: c.name, v: analysis.metrics[c.host]?.[key] ?? null }))].sort((a, c) => (c.v ?? -1) - (a.v ?? -1));
  const data = useMemo(() => [...(own ? [{ host: own.domain, name: own.domain, you: true, ...own }] : []), ...list.map(c => ({ host: c.host, name: c.name, ...(analysis.metrics[c.host] || {}) }))], [own, rows, analysis.metrics]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = unread(analysis, rows);
  const compTotal = list.reduce((a, c) => a + (analysis.metrics[c.host]?.traffic || 0), 0);
  const cols = [
    { id: 'site', header: 'Site', first: 'asc', value: r => r.host, cell: r => <span className="font-medium">{r.host}{r.you && <span className="ml-2 text-11 font-semibold text-emerald-700">You</span>}</span> },
    { id: 'traffic', header: 'Organic traffic', right: true, first: 'desc', value: r => r.traffic ?? null, cell: r => (r.traffic == null ? <span className="text-slate-300">Not available</span> : <span className="inline-flex items-center gap-1.5"><b className="tabular-nums">{kfmt(r.traffic)}</b>{r.you ? <Badge tone="green">Verified</Badge> : <span className="text-11 text-slate-400">est.</span>}</span>), tip: { what: 'Competitors: estimated visits a month from their ranked keywords (an estimate). Yours: Google clicks in the last 28 days (verified).' } },
    { id: 'basis', hide: true, header: 'Traffic basis', value: r => (r.you ? 'Verified' : r.traffic != null ? 'Estimated' : ''), cell: r => (r.you ? <Badge tone="green">Verified</Badge> : r.traffic != null ? <Badge tone="gray">Estimated</Badge> : <span className="text-slate-300">—</span>), tip: { what: 'Verified = measured by Google for your own site (Search Console). Estimated = worked out from the keywords a competitor ranks for and their positions; it is not their real analytics.', from: 'Search Console / ranked keywords (Apify)' } },
    { id: 'share', header: 'Share of competitors', right: true, first: 'desc', value: r => (r.you || r.traffic == null || !compTotal ? null : r.traffic / compTotal), cell: r => (r.you || r.traffic == null || !compTotal ? <span className="text-slate-300">—</span> : <span className="inline-flex items-center gap-2"><span className="w-16 h-1.5 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full bg-indigo-500" style={{ width: `${Math.round((r.traffic / compTotal) * 100)}%` }} /></span><span className="tabular-nums">{Math.round((r.traffic / compTotal) * 100)}%</span></span>), tip: { what: 'Its part of all the estimated competitor traffic shown. Your own figure is not included: it is measured another way.' } },
    { id: 'keywords', header: 'Ranking keywords', right: true, first: 'desc', value: r => r.keywords ?? null, cell: r => num(r.keywords) },
    { id: 'top10', header: 'Top 3 / Top 10', right: true, first: 'desc', value: r => r.top10 ?? null, cell: r => (r.top10 == null && r.top3 == null ? <span className="text-slate-300">—</span> : <span className="tabular-nums"><b className="text-emerald-700">{r.top3 ?? 0}</b> <span className="text-slate-300">/</span> <b className="text-amber-700">{r.top10 ?? 0}</b></span>) },
    { id: 'avg', header: 'Avg position', right: true, value: r => r.avg_position ?? null, cell: r => (r.avg_position == null ? '—' : `#${r.avg_position}`) },
    { id: 'da', header: 'DA', right: true, first: 'desc', value: r => r.da ?? null },
    { id: 'read', header: 'Keywords read', value: r => r.kw_read_at || '', cell: r => (r.kw_read_at ? new Date(r.kw_read_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : r.you ? 'Search Console' : <span className="text-slate-400">not read</span>) },
  ];
  const filters = [
    { id: 'read', label: 'Keywords', options: [['read', 'Read'], ['unread', 'Not read']], test: (r, v) => (v === 'read' ? r.keywords != null : r.keywords == null) },
    { id: 'rank', label: 'Rankings', options: [['top3', 'Has top 3'], ['top10', 'Has page 1']], test: (r, v) => (v === 'top3' ? (r.top3 || 0) > 0 : (r.top10 || 0) > 0) },
  ];
  return (
    <div className="space-y-4">
      <FocusBar name={fh} what="its traffic, rankings and authority" onAll={() => setFh('')} />
      {n > 0 && <div className="rounded-lg bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-12.5 text-amber-900">{n} competitor{n === 1 ? ' has' : 's have'} not been analyzed yet, so {n === 1 ? 'its' : 'their'} traffic is “not read”. They are analyzed automatically; you can also select them on the Competitors tab and press Analyze selected.</div>}
      <DataTable dense compactTools columnsKey="traffic-v2" columns={cols} rows={data} rowKey={r => r.host} filters={filters} collapseFilters initialSort={{ key: 'traffic', dir: 'desc' }} exportName="traffic-comparison" searchPlaceholder="Search sites" label="sites" rowClass={r => (r.you ? 'bg-emerald-50/50' : 'hover:bg-slate-50')} />
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <Panel title="Organic traffic: estimated vs verified" sub="Competitors are estimated; you (green) are verified Google clicks, last 28 days."><Bars rows={mk('traffic')} /></Panel>
        <Panel title="Ranking keywords" sub="Keywords each one ranks for (yours: tracked keywords that rank)."><Bars rows={mk('keywords')} fmt={num} color="#0ea5e9" /></Panel>
        <Panel title="Where the competitors' traffic is" sub="Each competitor's share of the estimated competitor traffic.">
          {compTotal ? <><div className="flex h-5 rounded-full overflow-hidden bg-slate-100" role="img" aria-label="Share of estimated competitor traffic">{list.filter(c => analysis.metrics[c.host]?.traffic).map((c, i) => <div key={c.host} title={`${c.host}: ${Math.round((analysis.metrics[c.host].traffic / compTotal) * 100)}%`} style={{ width: `${(analysis.metrics[c.host].traffic / compTotal) * 100}%`, background: PALETTE[i % PALETTE.length] }} />)}</div>
            <ul className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-12.5">{list.filter(c => analysis.metrics[c.host]?.traffic).map((c, i) => <li key={c.host} className="flex items-center gap-1.5 min-w-0"><span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: PALETTE[i % PALETTE.length] }} /><span className="truncate">{c.host}</span><b className="ml-auto tabular-nums">{Math.round((analysis.metrics[c.host].traffic / compTotal) * 100)}%</b></li>)}</ul></> : <p className="text-13 text-slate-500">No competitor traffic has been read yet.</p>}
        </Panel>
        <Panel title="Keywords in the top 3" sub="Keywords in the first three positions."><Bars rows={mk('top3')} fmt={num} color="#10b981" /></Panel>
        <Panel title="Keywords in the top 10" sub="Keywords on page 1 of Google."><Bars rows={mk('top10')} fmt={num} color="#f59e0b" /></Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Traffic over time" sub="At the end of each analysis. Nothing is filled in between.">{trend ? <TrendChart trend={trend} hosts={list.map(c => c.host)} /> : <Loader2 size={16} className="animate-spin text-slate-400" />}</Panel>
        <Panel title="Keywords that bring the most traffic" sub="Estimated visits a month for each keyword." action={<Select value={kwOf || list.find(c => topKw?.[c.host])?.host || ''} onChange={e => setKwOf(e.target.value)} aria-label="Competitor" className="h-8 rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2 text-13">{list.filter(c => topKw?.[c.host]).map(c => <option key={c.host} value={c.host}>{c.host}</option>)}</Select>}>
          {!topKw ? <Loader2 size={16} className="animate-spin text-slate-400" /> : (() => {
            const h = kwOf || list.find(c => topKw[c.host])?.host; const ks = h ? topKw[h] || [] : []; return ks.length ? (
              <table className="w-full text-12.5"><thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Keyword</th><th className="font-medium text-right">Position</th><th className="font-medium text-right">Searches</th><th className="font-medium text-right">Est. visits</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{ks.map(k => <tr key={k.keyword}><td className="py-1 text-slate-900">{k.keyword}</td><td className=" tabular-nums">{k.position ? `#${k.position}` : '—'}</td><td className=" tabular-nums">{num(k.volume)}</td><td className=" tabular-nums font-semibold">{kfmt(Math.round(k.traffic))}</td></tr>)}</tbody></table>
            ) : <p className="text-13 text-slate-500">No keywords read yet. Analyze a competitor on the Competitors tab.</p>;
          })()}
        </Panel>
      </div>
    </div>
  );
}

export function BacklinkTab({ rows, analysis, focus = '' }) {
  const [fh, setFh] = useState(focus);
  const own = fh ? null : analysis.own;
  const data = useMemo(() => [...(own ? [{ host: own.domain, name: own.domain, you: true, ...own }] : []), ...rows.filter(c => c.host && (!fh || sameSite(c.host, fh))).map(c => ({ host: c.host, name: c.name, ...(analysis.metrics[c.host] || {}) }))], [own, rows, analysis.metrics, fh]);
  const bar = (key) => data.map(r => ({ host: r.host, name: r.name, you: r.you, v: r[key] ?? null })).sort((a, c) => (c.v ?? -1) - (a.v ?? -1));
  const cols = [
    { id: 'site', header: 'Site', first: 'asc', value: r => r.host, cell: r => <span className="font-medium">{r.host}{r.you && <span className="ml-2 text-11 font-semibold text-emerald-700">You</span>}</span> },
    { id: 'name', header: 'Name', value: r => r.name, hide: true },
    { id: 'da', header: 'Domain Authority', first: 'desc', value: r => r.da ?? null, className: 'px-3 py-1.5', cell: r => <span className={`inline-flex min-w-[34px] h-6 items-center justify-center rounded-md px-2 font-bold ${daTone(r.da)}`}>{r.da ?? '—'}</span> },
    { id: 'pa', header: 'Page Authority', right: true, first: 'desc', value: r => r.pa ?? null },
    { id: 'rd', header: 'Referring domains', right: true, first: 'desc', value: r => r.rd ?? null, cell: r => num(r.rd) },
    { id: 'spam', header: 'Spam score', right: true, value: r => r.spam ?? null, cell: r => (r.spam == null ? '—' : `${r.spam}%`) },
    { id: 'read', header: 'Last read', value: r => r.site_read_at || '', cell: r => (r.site_read_at ? new Date(r.site_read_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : <span className="text-slate-400">not read</span>) },
  ];
  const filters = [
    { id: 'da', label: 'Authority', options: [['strong', 'Strong (60+)'], ['mid', 'Medium (30 to 59)'], ['weak', 'Weak (under 30)'], ['unread', 'Not read']], test: (r, v) => (v === 'unread' ? r.da == null : r.da != null && (v === 'strong' ? r.da >= 60 : v === 'mid' ? r.da >= 30 && r.da < 60 : r.da < 30)) },
    { id: 'spam', label: 'Spam score', options: [['high', '10% and over'], ['low', 'Under 10%']], test: (r, v) => r.spam != null && (v === 'high' ? r.spam >= 10 : r.spam < 10) },
  ];
  return (
    <div className="space-y-4">
      <FocusBar name={fh} what="its authority and backlinks" onAll={() => setFh('')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Domain Authority" sub="How strong each site is, 0 to 100 (Moz, through Apify)."><Bars rows={bar('da')} fmt={num} color="#8b5cf6" /></Panel>
        <Panel title="Referring domains" sub="How many different websites link to each site (Moz)."><Bars rows={bar('rd')} fmt={num} color="#6366f1" /></Panel>
      </div>
      <DataTable dense compactTools columnsKey="backlinks" columns={cols} rows={data} rowKey={r => r.host} filters={filters} collapseFilters initialSort={{ key: 'read', dir: 'desc' }} exportName="backlink-comparison" searchPlaceholder="Search sites" label="sites" rowClass={r => (r.you ? 'bg-emerald-50/50' : 'hover:bg-slate-50')} />
      <p className="text-12 text-slate-500">The links themselves, the sites that link to a competitor and not to you, are on the <Link className="text-indigo-600 underline" to="/backlinks/overview">Backlinks</Link> page (Compare).</p>
    </div>
  );
}

function PageDrawer({ b, pg, all, onClose }) {
  const [toast, toastNode] = useToast();
  const [busy, setBusy] = useState(false);
  const [kdOf, setKdOf] = useState({});
  const [kdBusy, setKdBusy] = useState(false);
  const list = pg.list || [];
  const readKd = async () => {
    setKdBusy(true);
    try {
      const r = await api(`/businesses/${b.id}/keyword-workspace/competitor-gap/kd`, { method: 'POST', body: { limit: 10, keywords: list.filter(k => k.kd == null && kdOf[k.keyword] == null).map(k => k.keyword).slice(0, 10) }, timeout: 600000 });
      const got = {}; for (const row of r.gap?.rows || []) if (row.kd != null) got[row.keyword] = row.kd;
      setKdOf(m => ({ ...m, ...got }));
      toast(r.read ? `Difficulty read for ${r.read} keyword${r.read === 1 ? '' : 's'}${r.failed ? `, ${r.failed} could not be read` : ''}.` : r.failed ? `Could not read: ${(r.errors || [])[0] || 'no figures'}` : 'These keywords already have their difficulty.');
    } catch (e) { toast(e.message || 'The difficulty could not be read.'); } finally { setKdBusy(false); }
  };
  const onPage = new Set(list.map(k => k.keyword));
  const near = list.filter(k => k.position >= 4 && k.position <= 20).sort((x, y) => (y.volume || 0) - (x.volume || 0));
  const opps = list.filter(k => !k.yours).sort((x, y) => (y.volume || 0) - (x.volume || 0));
  const words = (pg.top_keyword || '').split(' ').filter(w => w.length > 3);
  const related = [...new Map(all.filter(p => p.domain === pg.domain && p.url !== pg.url).flatMap(p => p.list || []).filter(k => !onPage.has(k.keyword) && words.some(w => k.keyword.split(' ').includes(w))).map(k => [k.keyword, k])).values()].sort((x, y) => (y.volume || 0) - (x.volume || 0)).slice(0, 8);
  const add = async (ks) => {
    if (!ks.length) return;
    setBusy(true);
    try {
      const res = await api(`/businesses/${b.id}/keywords`, { method: 'POST', body: ks.map(k => ({ keyword: k.keyword, volume: k.volume ?? undefined, difficulty: k.difficulty ?? undefined, cpc: k.cpc ?? undefined, intent: k.intent || undefined, source: { kind: 'competitors', label: `Competitor keywords: ${pg.domain}`, competitor: pg.domain, from: 'competitor_top_pages', at: new Date().toISOString().slice(0, 10) } })), timeout: 120000 });
      toast(`${res.added} new keyword${res.added === 1 ? '' : 's'} added to My Keywords${res.existing?.length ? `. ${res.existing.length} already there, not duplicated` : ''}`);
    } catch (e) { toast(e.message || 'The keywords could not be added.'); } finally { setBusy(false); }
  };
  const Kw = ({ k }) => <tr><td className="py-1 text-slate-900">{k.keyword}</td><td className=" tabular-nums">{k.position ? `#${k.position}` : '—'}</td><td className=" tabular-nums">{num(k.volume)}</td><td className=" tabular-nums" title={k.kd != null ? 'SEO difficulty from the real top 10 on Google' : 'Not read yet. Use Read KD above.'}>{kdOf[k.keyword] ?? k.kd ?? '—'}</td><td className=" tabular-nums">{k.yours ? `#${k.yours}` : <span className="text-slate-400">Not ranking</span>}</td><td className="text-right"><button type="button" onClick={() => add([k])} title="Add to My Keywords" aria-label={`Add ${k.keyword} to My Keywords`} className="p-1 text-slate-400 hover:text-emerald-700 cursor-pointer"><Plus size={14} /></button></td></tr>;
  return (
    <Modal open onClose={onClose} width="max-w-3xl" title={pg.url.replace(/^https?:\/\/(www\.)?/, '')} footer={<Button onClick={onClose}>Close</Button>}>
      {pg.live === false && <div role="alert" className="mb-2 rounded-lg bg-rose-50 ring-1 ring-rose-200 px-3 py-2 text-13 text-rose-900"><b>This page no longer exists</b> (it answered {pg.page_status}). The rankings below were read {pg.read_at ? `on ${fdate(pg.read_at)}` : 'earlier'}, when Google still showed it, so they are out of date and its traffic is not counted.</div>}
      {pg.live !== false && pg.read_at && <p className="mb-2 text-12 text-slate-500">Rankings read on {fdate(pg.read_at)}.</p>}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        {[['Est. traffic', kfmt(pg.traffic)], ['Ranking keywords', num(pg.keywords)], ['Best position', pg.best ? `#${pg.best}` : '—'], ['Backlinks to the page', 'Not available']].map(([k, v]) => <div key={k} className="rounded-lg bg-slate-50 px-3 py-2"><div className="text-11.5 text-slate-500">{k}</div><div className="text-14 font-semibold text-slate-900">{v}</div></div>)}
      </div>
      <p className="mt-2 text-13"><a href={pg.url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline break-all inline-flex items-center gap-1">{pg.url}<ExternalLink size={11} /></a><span className="block text-12 text-slate-500">The page title and its backlinks are not read by any data source connected here, so they are not shown. The traffic is an estimate from its ranked keywords.</span></p>
      <div className="mt-4 flex items-center justify-between gap-2"><h4 className="text-13 font-semibold text-slate-900">Keywords this page ranks for <span className="font-normal text-slate-400">(top {list.length} by traffic)</span></h4><Button size="sm" busy={kdBusy} disabled={!list.some(k => k.kd == null && kdOf[k.keyword] == null)} onClick={readKd} title="Reads the SEO difficulty (top 10 on Google) of up to 10 of these keywords that have none yet. Costs Apify credit for each; the result is kept.">Read KD</Button></div>
      <table className="mt-1 w-full text-12.5"><thead><tr className="text-left text-slate-500"><th className="py-1 font-medium">Keyword</th><th className="font-medium text-right">Their position</th><th className="font-medium text-right">Searches</th><th className="font-medium text-right">KD</th><th className="font-medium text-right">You</th><th /></tr></thead><tbody className="divide-y divide-slate-100">{list.map(k => <Kw key={k.keyword} k={k} />)}</tbody></table>
      <h4 className="mt-4 text-13 font-semibold text-slate-900">Page-level opportunities</h4>
      {near.length ? <><p className="text-12 text-slate-500">Keywords where this page is on page 2 or low on page 1 (position 4 to 20): the ones a competitor could lose, or you could take.</p><div className="mt-1 flex flex-wrap gap-1.5">{near.map(k => <span key={k.keyword} className="px-2.5 py-1 rounded-full text-12.5 bg-amber-50 border border-amber-200 text-amber-900">{k.keyword} <b>#{k.position}</b></span>)}</div></> : <p className="text-13 text-slate-500">None of its keywords sit between position 4 and 20.</p>}
      <h4 className="mt-4 text-13 font-semibold text-slate-900">Related search terms</h4>
      {related.length ? <div className="mt-1 flex flex-wrap gap-1.5">{related.map(k => <span key={k.keyword} className="px-2.5 py-1 rounded-full text-12.5 bg-slate-50 border border-slate-200 text-slate-700">{k.keyword}{k.volume != null && <span className="ml-1 text-slate-400">{num(k.volume)}</span>}</span>)}</div> : <p className="text-13 text-slate-500">No other kept keyword of this competitor shares a word with this page's top keyword ({pg.top_keyword || '—'}).</p>}
      <div className="mt-4 rounded-lg bg-emerald-50 ring-1 ring-emerald-200 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-2"><h4 className="text-13 font-semibold text-emerald-900">Content opportunities for your website</h4>
          <Button size="sm" variant="primary" icon={Plus} busy={busy} disabled={!opps.length} className="ml-auto" onClick={() => add(opps)}>Add {opps.length} to My Keywords</Button></div>
        {opps.length ? <p className="mt-1 text-12.5 text-emerald-900">This page ranks for {opps.length} keyword{opps.length === 1 ? '' : 's'} where your site does not show: {opps.slice(0, 5).map(k => k.keyword).join(', ')}{opps.length > 5 ? '…' : ''}. A page of yours on this topic could compete for them.</p> : <p className="mt-1 text-12.5 text-emerald-900">You already rank for every keyword listed above.</p>}
      </div>
      {toastNode}
    </Modal>
  );
}

export function TopPagesTab({ b, rows, focus = '' }) {
  const [all, setList] = useState(null);
  const [fh, setFh] = useState(focus);
  const [open, setOpen] = useState(null);
  const list = all && (fh ? all.filter(p => sameSite(p.domain, fh)) : all);
  const domains = rows.map(c => c.host).filter(Boolean);
  useEffect(() => { let on = true; api(`/businesses/${b.id}/keyword-workspace/competitor-analysis/pages`, { method: 'POST', body: { domains }, timeout: 120000 }).then(r => on && setList(r.pages || [])).catch(() => on && setList([])); return () => { on = false; }; }, [b.id, domains.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState('');
  const checkPages = async (force = false, quiet = false) => {
    setChecking(true);
    try {
      const r = await api(`/businesses/${b.id}/keyword-workspace/competitor-analysis/pages/check${force ? '?force=true' : ''}`, { method: 'POST', body: { domains }, timeout: 180000 });
      setList(r.pages || []);
      if (!quiet || r.gone) setNote(r.checked ? `${r.checked} page${r.checked === 1 ? '' : 's'} checked${r.gone ? `: ${r.gone} no longer exist${r.gone === 1 ? 's' : ''} and ${r.gone === 1 ? 'its' : 'their'} traffic is not counted` : ': all still exist'}${r.unreachable ? `, ${r.unreachable} could not be reached` : ''}.` : 'Every page was already checked today.');
    } catch { if (!quiet) setNote('The pages could not be checked just now.'); } finally { setChecking(false); }
  };
  const autoChecked = useRef('');
  useEffect(() => { // the first time the pages are shown, the ones never checked are checked once
    const key = domains.join('|');
    if (list && list.length && autoChecked.current !== key && list.some(p => p.live === undefined || (p.page_status == null))) { autoChecked.current = key; checkPages(false, true); }
  }, [list && list.length, domains.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list) return <div className="flex items-center justify-center gap-2 py-14 text-13 text-slate-500"><Loader2 size={16} className="animate-spin" />Loading…</div>;
  const NA = <span className="text-slate-300">Not available</span>;
  const cols = [
    { id: 'url', header: 'Page · competitor', first: 'asc', value: p => `${p.url} (${p.domain})`, className: 'px-3 py-1.5 min-w-[260px] max-w-[380px]', cell: p => (
      <div className="min-w-0">
        <button type="button" onClick={() => setOpen(p)} title={`Open the details of ${p.url}`} className="text-left text-blue-700 hover:underline max-w-full truncate cursor-pointer block">{p.url.replace(/^https?:\/\/(www\.)?[^/]+/, '') || '/'}</button>
        <span className="flex items-center gap-1.5 text-12 text-slate-500 min-w-0"><span className="truncate">{p.domain}</span>{p.live === false ? <Badge tone="red" title={`The page answered ${p.page_status}: it no longer exists, so its traffic is not counted`}>Gone</Badge> : p.live ? <Badge tone="green" title="The page answers">Live</Badge> : null}</span>
      </div>) },
    { id: 'title', header: 'Page title', value: p => p.title || '', cell: p => p.title || NA, hide: true, tip: { what: 'The page title is not read by any data source connected here.' } },
    { id: 'domain', hide: true, header: 'Competitor', value: p => p.domain },
    { id: 'live', hide: true, header: 'Page', value: p => (p.live === false ? 'Gone' : p.live ? 'Live' : 'Not checked'), cell: p => (p.live === false ? <Badge tone="red" title={`The page answered ${p.page_status}: it no longer exists, so its traffic is not counted`}>Gone</Badge> : p.live ? <Badge tone="green" title="The page answers">Live</Badge> : <span className="text-slate-300" title={p.checked_at ? 'It could not be reached when asked' : 'Not checked yet'}>—</span>), tip: { what: 'Whether the page still exists, asked directly (a plain page request). A page that answers 404 or 410 is gone: its ranking is out of date and its traffic is not counted.' } },
    { id: 'read', header: 'Rankings read', value: p => p.read_at || '', cell: p => (p.read_at ? fdate(p.read_at) : '—'), hide: true, tip: { what: 'When the ranked keywords of this page were read from the data provider. Rankings change, and a page can disappear after that day.' } },
    { id: 'traffic', header: 'Est. organic traffic', right: true, first: 'desc', value: p => p.traffic, cell: p => (p.live === false ? <span title={`It was credited with about ${kfmt(p.traffic_was)} before the page was found gone`} className="text-slate-400">0 <span className="text-11 line-through">{kfmt(p.traffic_was)}</span></span> : kfmt(p.traffic)), tip: { what: 'Estimated visits a month to the page from the keywords it ranks for. An estimate, not verified traffic.', from: 'Ranked keywords (Apify)' } },
    { id: 'keywords', header: 'Ranking keywords', right: true, first: 'desc', value: p => p.keywords },
    { id: 'top', header: 'Top keyword', value: p => p.top_keyword || '', className: 'px-3 py-1.5 max-w-[240px]', tip: { what: 'The most searched keyword the page ranks for, with its position and difficulty (KD, 0 to 100, read on demand).' }, cell: p => (p.top_keyword ? <div className="min-w-0"><span className="block truncate" title={p.top_keyword}>{p.top_keyword}</span><span className="text-12 text-slate-500">{p.top_position ? `#${p.top_position}` : '—'}{p.top_kd != null ? ` · KD ${p.top_kd}` : ''}</span></div> : <span className="text-slate-300">—</span>) },
    { id: 'topkd', hide: true, header: 'Top keyword KD', right: true, value: p => p.top_kd ?? null, cell: p => (p.top_kd == null ? <span className="text-slate-300" title="Not read yet. Open the page and use Read KD.">—</span> : p.top_kd), tip: { what: 'SEO difficulty (0 to 100) of its top keyword, from the real top 10 on Google. Read on demand (open the page, then Read KD) because each read costs Apify credit.' } },
    { id: 'toppos', hide: true, header: 'Top keyword position', right: true, value: p => p.top_position ?? null, cell: p => (p.top_position ? `#${p.top_position}` : '—') },
    { id: 'best', header: 'Best position', right: true, value: p => p.best ?? null, cell: p => (p.best ? `#${p.best}` : '—'), hide: true },
    { id: 'backlinks', hide: true, header: 'Backlinks', right: true, value: p => p.backlinks ?? null, cell: () => NA, tip: { what: 'Backlinks to a single page are not read by any data source connected here.' } },
    { id: 'act', header: 'Actions', csv: false, right: true, className: 'px-2 py-1.5 text-right whitespace-nowrap', cell: p => <span className="inline-flex"><button type="button" onClick={() => setOpen(p)} aria-label="Page details" title="Details and content opportunities" className="p-1.5 text-slate-500 hover:text-indigo-700 cursor-pointer"><Eye size={16} /></button><a href={p.url} target="_blank" rel="noreferrer" aria-label="Open the page" title="Open the page" className="p-1.5 text-slate-500 hover:text-indigo-700"><ExternalLink size={16} /></a></span> },
  ];
  const filters = [
    { id: 'domain', label: 'Competitor', options: [...new Set(list.map(p => p.domain))].map(d => [d, d]), test: (p, v) => p.domain === v },
    { id: 'best', label: 'Best position', options: BANDS.filter(x => x[0] !== 'none'), test: (p, v) => band(p.best) === v },
    { id: 'traffic', label: 'Traffic', options: [['100', '100+ a month'], ['1000', '1,000+ a month']], test: (p, v) => p.traffic >= Number(v) },
    { id: 'opp', label: 'Opportunity', options: [['yes', 'Has keywords you do not rank for']], test: (p, v) => (p.list || []).some(k => !k.yours) },
  ];
  return <><FocusBar name={fh} what="its best pages" onAll={() => setFh('')} />{note && <p className="mb-2 rounded-lg bg-slate-50 ring-1 ring-slate-200 px-3 py-2 text-13 text-slate-700">{note}</p>}<DataTable dense compactTools columnsKey="pages-v2" key={fh} toolbar={<Button size="sm" icon={Eye} busy={checking} onClick={() => checkPages(true)} title="Asks each page whether it still exists. Pages that are gone stop counting toward traffic.">Check pages are live</Button>} columns={cols} rows={list} rowKey={p => `${p.domain}|${p.url}`} filters={filters} collapseFilters initialSort={{ key: 'traffic', dir: 'desc' }} exportName="competitor-top-pages" searchPlaceholder="Search pages or keywords" label="pages" empty="No pages yet. Analyze a competitor on the Competitors tab: the pages its keywords rank with appear here." />
    {open && <PageDrawer b={b} pg={open} all={all} onClose={() => setOpen(null)} />}</>;
}

export { hostOf };
