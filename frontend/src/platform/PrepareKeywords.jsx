import React, { useEffect, useMemo, useState } from 'react';
import DataTable, { IntentChip, intentOf } from './DataTable';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, ExternalLink, Loader2, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { SeoShell, Card, Button, Badge, ErrorNote, useAction, useToast } from './SeoUi';
import { api } from './seoApi';

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const INTENT_WORD = intentOf;
const IntentTag = ({ value, keyword }) => { const v = value || INTENT_WORD(keyword); return <span className="inline-flex items-center gap-1.5"><IntentChip value={v} /><span className="text-12 capitalize text-slate-600">{v}</span></span>; };
// the kinds of suggestion, in the order they are offered
const KINDS = [['wording', 'Wordings'], ['near', 'Near me'], ['location', 'In a place'], ['service', 'With your services'], ['trend', 'Rising'], ['questions', 'What people type'], ['buying', 'Buying words'], ['related', 'Related'], ['mine', 'Your own']];
const KIND_LABEL = Object.fromEntries(KINDS);
const money = (v) => (v == null || v === '' ? null : `₹${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const COMP = { LOW: 'Low', MEDIUM: 'Medium', HIGH: 'High' };

/** The last twelve months of searches as a small line: green when it is climbing, red when it is falling. Real figures from Keyword Planner. */
function Spark({ series, trend, growth }) {
  if (!series || series.length < 3) return <span className="text-slate-300">—</span>;
  const max = Math.max(...series, 1), w = 84, h = 22;
  const pts = series.map((v, i) => `${(i / (series.length - 1)) * w},${h - 2 - (v / max) * (h - 4)}`).join(' ');
  const color = trend === 'rising' ? '#059669' : trend === 'falling' ? '#e11d48' : '#64748b';
  return (
    <span className="inline-flex items-center gap-1.5" title={`Searches a month over the last ${series.length} months: from ${num(series[0])} to ${num(series[series.length - 1])}`}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"><polyline fill="none" stroke={color} strokeWidth="1.6" points={pts} /></svg>
      {growth != null && trend !== 'steady' && <span className="text-11 font-semibold tabular-nums" style={{ color }}>{growth > 0 ? '▲' : '▼'} {Math.abs(growth)}%</span>}
    </span>
  );
}
const PRIO = ['High', 'Medium', 'Low'];

function Seg({ value, onChange, options, label }) {
  return (
    <div className="inline-flex rounded-md ring-1 ring-inset ring-slate-300 overflow-hidden bg-white" role="group" aria-label={label}>
      {options.map(([k, l, tone]) => (
        <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={`px-2.5 h-7 text-12 font-semibold cursor-pointer transition-colors ${value === k ? (tone || 'bg-indigo-600 text-white') : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>
      ))}
    </div>
  );
}

/** A keyword you can reword: the pencil opens it for editing (Enter keeps the new wording, Esc leaves it). */
function EditableKeyword({ text, onSave, children }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(text);
  if (!open) {
    return (
      <span className="inline-flex items-center gap-1.5 group">
        <span>{text}</span>{children}
        <button type="button" aria-label={`Edit ${text}`} title="Reword this keyword" onClick={() => { setDraft(text); setOpen(true); }} className="p-1 rounded text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"><Pencil size={13} /></button>
      </span>
    );
  }
  const done = (keep) => { setOpen(false); if (keep && draft.trim() && draft.trim().toLowerCase() !== text) onSave(draft); };
  return (
    <span className="inline-flex items-center gap-1">
      <input autoFocus value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); }} aria-label={`Reword ${text}`} className="ai-glass-input h-8 w-64 px-2 text-13 rounded" />
      <button type="button" aria-label="Keep the new wording" onClick={() => done(true)} className="p-1 rounded text-emerald-600 hover:bg-emerald-50 cursor-pointer"><Check size={15} /></button>
      <button type="button" aria-label="Cancel" onClick={() => done(false)} className="p-1 rounded text-slate-400 hover:bg-slate-100 cursor-pointer"><X size={15} /></button>
    </span>
  );
}
/** Every suggestion for one picked keyword in ONE table (the wordings, near me, places, your services, rising searches, what people type, buying words, related searches and your own): sort, filter
 *  by any column or by kind, reword with the pencil, and tick the ones that become your keywords. Their role is set in Our keywords, below. */
function Suggestions({ places, country, g, state, set, ways, mine, addMine, edit }) {
  const [kind, setKind] = useState('all');
  const shown = React.useRef([]);
  const all = useMemo(() => {
    const seen = new Map();
    const add = (r, k) => { const e = seen.get(r.keyword); if (e) { if (!e.kinds.includes(k)) e.kinds.push(k); } else seen.set(r.keyword, { ...r, kinds: [k] }); };
    g.rows.forEach(r => add(r, r.form === 'base' ? 'wording' : r.form === 'near' ? 'near' : 'location'));
    (g.ideas || []).forEach(r => add(r, 'related'));
    (ways?.ways || []).forEach(w => w.rows.forEach(r => add(r, w.id)));
    (mine || []).forEach(r => add(r, 'mine'));
    return [...seen.values()];
  }, [g, ways, mine]);
  const counts = Object.fromEntries(KINDS.map(([id]) => [id, all.filter(r => r.kinds.includes(id)).length]));
  const rows = kind === 'all' ? all : all.filter(r => r.kinds.includes(kind));
  const sel = (r) => state[r.keyword] || {};
  const tick = (r, on) => set(r.keyword, { on, origin: g.keyword });
  const figure = (r) => { const f = sel(r).fig; return { volume: f ? f.volume : r.volume, cpc: f ? f.cpc : r.cpc }; };
  const columns = [
    { id: 'pick', header: '', csv: false, className: 'pl-4 pr-1 py-3 w-8', thClass: 'pl-4 pr-1 py-3 w-8',
      cell: r => <input type="checkbox" aria-label={`Select ${sel(r).text ?? r.keyword} as one of our keywords`} checked={!!sel(r).on} disabled={r.saved} onChange={e => tick(r, e.target.checked)} className="h-4 w-4 accent-indigo-600 cursor-pointer" /> },
    { id: 'keyword', header: 'Keyword', first: 'asc', value: r => sel(r).text ?? r.keyword, className: 'px-3 py-3 min-w-[240px]',
      tip: { what: 'The suggestion. Press the pencil to reword it: the new wording is looked up on Keyword Planner.', from: 'Google Keyword Planner, Google suggestions, your services and places' },
      cell: r => (
        <EditableKeyword text={sel(r).text ?? r.keyword} onSave={t => edit(r, g.keyword, t)}>
          {r.saved && <Badge tone="green">In My Keywords</Badge>}
          {r.role === 'primary' && !sel(r).text && <span className="text-11 font-semibold text-indigo-600" title="The most searched of the first suggestions: a good first choice for the main keyword">suggested primary</span>}
          {sel(r).text && <span className="text-11 text-slate-400" title={`Reworded from ${r.keyword}`}>reworded</span>}
        </EditableKeyword>) },
    { id: 'type', header: 'Type', value: r => KIND_LABEL[r.kinds[0]] || '', className: 'px-3 py-3 whitespace-nowrap',
      tip: { what: 'How the suggestion was found. One keyword can be found more than one way.' },
      cell: r => <span className="inline-flex flex-wrap gap-1">{r.kinds.slice(0, 3).map(k => <span key={k} className="rounded-full bg-slate-100 px-2 py-0.5 text-11.5 text-slate-600 whitespace-nowrap">{KIND_LABEL[k] || k}</span>)}</span> },
    { id: 'intent', header: 'Intent', value: r => (sel(r).text ? intentOf(sel(r).text) : (r.intent || intentOf(r.keyword))), tip: { what: 'What the person typing it wants: informational, commercial, transactional or local. Worked out from its words.' } },
    { id: 'volume', header: 'Searches / mo', right: true, first: 'desc', value: r => figure(r).volume ?? null,
      tip: { what: 'Average searches a month on Google for this exact wording, for the project\'s country.', from: 'Google Keyword Planner' },
      cell: r => { const v = figure(r).volume; return v == null ? <span className="text-slate-300" title="Keyword Planner gave no figure">—</span> : v === 0 ? <span className="text-slate-400" title="Google has no measured searches for this exact wording">0</span> : <span className="tabular-nums font-medium">{num(v)}</span>; } },
    { id: 'trend', header: 'Trend (12 mo)', first: 'desc', value: r => r.growth ?? null, tip: { what: 'Searches a month over the last twelve months. Green: the last three months grew by 30% or more over the three before; red: they fell by that much.', from: 'Google Keyword Planner' },
      cell: r => <Spark series={r.series} trend={r.trend} growth={r.growth} /> },
    { id: 'idx', header: 'Ad competition', right: true, value: r => r.difficulty ?? null, tip: { what: 'How many advertisers compete for it in Google Ads, 0 to 100. It is not the SEO difficulty of ranking on page 1.', from: 'Google Keyword Planner' },
      cell: r => (r.difficulty == null ? <span className="text-slate-300">—</span> : <span className="tabular-nums" title={r.competition ? `${COMP[r.competition] || r.competition} competition` : undefined}>{r.difficulty}</span>) },
    { id: 'cpc', header: 'CPC', right: true, value: r => figure(r).cpc ?? null, tip: { what: 'What advertisers pay at the top of the page per click, in the Google Ads account currency.', from: 'Google Keyword Planner' },
      cell: r => { const m = money(figure(r).cpc); return m ? <span className="tabular-nums">{m}</span> : <span className="text-slate-300">—</span>; } },
    { id: 'rivals', header: 'Competitors', value: r => (r.rivals || []).map(x => x.domain).join(', '), filter: false, className: 'px-3 py-3 min-w-[170px]',
      tip: { what: 'The competitors you chose that rank on Google for exactly this keyword, with their position. From their kept ranked-keywords read: nothing is guessed.', from: 'Your chosen competitors\' ranked keywords' },
      cell: r => ((r.rivals || []).length ? <span className="flex flex-col gap-0.5">{r.rivals.slice(0, 3).map(x => <a key={x.domain} href={x.url || `https://${x.domain}`} target="_blank" rel="noreferrer" title={`${x.domain} ranks #${x.position ?? '?'} for it`} className="text-12 text-blue-700 hover:underline whitespace-nowrap">{x.domain} <span className="text-slate-500">#{x.position ?? '?'}</span></a>)}{r.rivals.length > 3 && <span className="text-11 text-slate-400">+{r.rivals.length - 3} more</span>}</span> : <span className="text-slate-300" title="None of your chosen competitors ranks for it in their kept data">—</span>) },
    { id: 'yours', header: 'Your position', right: true, value: r => r.yours ?? null, tip: { what: 'Where your site ranks on Google for it now (the last check of a tracked keyword).', from: 'Search Console / rank check' },
      cell: r => (r.yours ? <span className="tabular-nums">#{r.yours}</span> : <span className="text-slate-300" title="Not tracked yet, or Google does not show your site for it">—</span>) },
    { id: 'act', header: 'Actions', csv: false, right: true, className: 'px-3 py-3 text-right whitespace-nowrap',
      cell: r => <span className="inline-flex items-center gap-1">
        <a href={`/keyword-management/magic?q=${encodeURIComponent(sel(r).text ?? r.keyword)}`} target="_blank" rel="noreferrer" aria-label={`Open the overview of ${r.keyword}`} title="Open its full overview (difficulty, searches by country, related ideas) in a new tab" className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-indigo-50"><ExternalLink size={15} /></a>
        {!r.saved && <Button size="sm" variant={sel(r).on ? 'secondary' : undefined} onClick={() => tick(r, !sel(r).on)}>{sel(r).on ? 'Selected' : 'Select'}</Button>}
      </span> },
  ];
  const chosenHere = all.filter(r => sel(r).on).length;
  return (
    <Card title={`Suggestions for “${g.keyword}”`} subtitle={`Pencil to reword, tick the ones that become your keywords; nothing is saved until Add to My Keywords. Places: ${places?.length ? places.join(', ') : 'none set on the project'} · monthly searches from Keyword Planner, ${country}.`} pad={false}>
      <div className="px-4 pt-2 pb-1.5 flex flex-wrap items-center gap-1.5" role="group" aria-label="Kind of suggestion">
        {[['all', 'All', all.length], ...KINDS.map(([id, l]) => [id, l, counts[id]]).filter(x => x[2] > 0)].map(([id, l, n]) => (
          <button key={id} type="button" aria-pressed={kind === id} onClick={() => setKind(id)} className={`h-7 px-3 rounded-full text-12.5 font-medium cursor-pointer ring-1 ring-inset ${kind === id ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className={kind === id ? 'text-indigo-100' : 'text-slate-400'}>{n}</span></button>
        ))}
        {ways === undefined && <span className="inline-flex items-center gap-1.5 text-12 text-slate-500 ml-1"><Loader2 className="animate-spin" size={13} />finding more ways to use it…</span>}
      </div>
      {g.ideas_note && <p className="px-4 pb-2 text-13 text-amber-800">{g.ideas_note}</p>}
      {ways?.note && <p className="px-4 pb-2 text-13 text-amber-800">{ways.note}</p>}
      <DataTable bare rows={rows} rowKey={r => r.keyword} columns={columns} columnsKey="prepare-suggestions" initialSort={{ key: 'volume', dir: 'desc' }} pageSize={25} sizes={[10, 25, 50]} exportName={`prepare-${g.keyword.replace(/\s+/g, '-')}`} label="suggestions"
        searchPlaceholder="Search the suggestions" onState={x => { shown.current = x.rows; }}
        toolbar={<span className="inline-flex items-center gap-2"><Button size="sm" icon={Check} onClick={() => shown.current.filter(r => !r.saved && !sel(r).on).forEach(r => tick(r, true))}>Select all shown</Button><Button size="sm" onClick={() => all.forEach(r => sel(r).on && tick(r, false))} disabled={!chosenHere}>Clear selection{chosenHere ? ` (${chosenHere})` : ''}</Button></span>}
        empty="No suggestion of this kind yet." />
      <form onSubmit={e => { e.preventDefault(); const v = e.currentTarget.elements.own.value; if (v.trim()) { addMine(g.keyword, v); e.currentTarget.reset(); } }} className="px-4 py-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
        <input name="own" aria-label={`Add your own wording of ${g.keyword}`} placeholder={`Type your own wording, e.g. ${g.keyword} for weddings`} className="ai-glass-input h-8 w-80 px-3 text-13 rounded" />
        <Button size="sm" icon={Plus} type="submit">Add</Button>
        <span className="text-12 text-slate-400">It is looked up on Keyword Planner and added to the table above, selected.</span>
      </form>
    </Card>
  );
}
/** The keywords chosen so far: here each is made the primary or a secondary keyword, given a priority, reworded or taken out. */
function Ours({ rows, set, edit }) {
  const origins = [...new Set(rows.map(r => r.origin))];
  const noPrimary = origins.filter(o => !rows.some(r => r.origin === o && r.role === 'primary'));
  const columns = [
    { id: 'keyword', header: 'Keyword', first: 'asc', value: r => r.keyword, className: 'px-4 py-3 min-w-[240px]', cell: r => <EditableKeyword text={r.keyword} onSave={t => edit(r.rowRef, r.origin, t)} /> },
    { id: 'from', header: 'From', value: r => r.origin, className: 'px-3 py-3 text-12 text-slate-500' },
    { id: 'intent', header: 'Intent', value: r => r.intent || intentOf(r.keyword) },
    { id: 'volume', header: 'Searches / mo', right: true, first: 'desc', value: r => r.volume ?? null, cell: r => (r.volume == null ? <span className="text-slate-300">—</span> : <span className="tabular-nums">{num(r.volume)}</span>) },
    { id: 'cpc', header: 'CPC', right: true, value: r => r.cpc ?? null, cell: r => (money(r.cpc) ? <span className="tabular-nums">{money(r.cpc)}</span> : <span className="text-slate-300">—</span>) },
    { id: 'role', header: 'Role', value: r => (r.role === 'primary' ? 'Primary' : 'Secondary'), className: 'px-3 py-3',
      cell: r => <Seg label="Role" value={r.role} onChange={v => set(r.id, { role: v })} options={[['primary', 'Primary', 'bg-indigo-600 text-white'], ['secondary', 'Secondary', 'bg-slate-700 text-white']]} /> },
    { id: 'priority', header: 'Priority', value: r => r.priority, className: 'px-3 py-3',
      cell: r => <Seg label="Priority" value={r.priority} onChange={v => set(r.id, { priority: v })} options={PRIO.map(p => [p, p, p === 'High' ? 'bg-rose-600 text-white' : p === 'Medium' ? 'bg-amber-500 text-white' : 'bg-slate-500 text-white'])} /> },
    { id: 'out', header: '', csv: false, className: 'px-3 py-3 w-8', cell: r => <button type="button" aria-label={`Take ${r.keyword} out`} title="Take it out of your keywords" onClick={() => set(r.id, { on: false })} className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"><X size={15} /></button> },
  ];
  return (
    <Card title="Our keywords" subtitle="The ones you selected. Set each as the primary keyword (the main one of a page) or a secondary one, and a priority" pad={false}>
      {!rows.length ? <p className="px-4 py-4 text-13 text-slate-500">Nothing selected yet. Select suggestions above to make them your keywords.</p> : (
        <>
          <DataTable bare rows={rows} rowKey={r => r.id} columns={columns} columnsKey="prepare-ours" search={false} pageSize={25} sizes={[25, 50]} serial={false} exportName="our-keywords" label="keywords" />
          {noPrimary.length > 0 && <p className="px-4 py-2 text-12.5 text-amber-800 bg-amber-50/60">No primary keyword yet for: {noPrimary.join(', ')}. Mark one of them as Primary.</p>}
        </>
      )}
    </Card>
  );
}
function Body({ b }) {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  // With no keyword in the address the page opens on the keywords already saved in My Keywords, so it is never empty
  const [defaults, setDefaults] = useState([]);
  const hasK = sp.has('k');
  useEffect(() => {
    if (hasK) return undefined;
    let live = true;
    api(`/businesses/${b.id}/keyword-workspace/saved`).then(r => { if (live) setDefaults((r.rows || []).map(x => x.keyword).slice(0, 12)); }).catch(() => {});
    return () => { live = false; };
  }, [b.id, hasK]);
  const picked = useMemo(() => hasK ? (sp.get('k') || '').split('|').map(x => x.trim()).filter(Boolean) : defaults, [sp, hasK, defaults]);
  const stage = sp.get('step') === 'roles' ? 'roles' : 'pick'; // pick = choose the wordings; roles = say which of them is primary and which are secondary
  const goStage = (st) => { const n = new URLSearchParams(sp); if (st === 'roles') n.set('step', 'roles'); else n.delete('step'); setSp(n); window.scrollTo({ top: 0 }); };
  const [typed, setTyped] = useState('');
  const [data, setData] = useState(null);
  const [state, setState] = useState({});
  const [sec, setSec] = useState({});
  const [ways, setWays] = useState({}); // picked keyword -> every way to use it (undefined while it is being found)
  const [mine, setMine] = useState({}); // picked keyword -> wordings typed here
  const [error, setError] = useState('');
  const [busy, , run] = useAction();
  const [toast, toastNode] = useToast();

  useEffect(() => {
    if (!picked.length) { setData(null); return undefined; }
    let live = true;
    setData(null); setError('');
    api(`/businesses/${b.id}/keyword-workspace/prepare`, { method: 'POST', body: { keywords: picked }, timeout: 120000 })
      .then(d => {
        if (!live) return;
        setData(d);
        const st = {};
        d.groups.forEach(g => [...g.rows, ...(g.ideas || [])].forEach(r => { st[r.keyword] = { on: false, role: 'secondary', priority: r.priority || 'Medium', origin: g.keyword }; }));
        setState(st);
      })
      .catch(e => live && setError(e.message || String(e)));
    return () => { live = false; };
  }, [b.id, picked.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k, patch) => setState(s => ({ ...s, [k]: { role: 'secondary', priority: 'Medium', ...s[k], ...patch } }));
  // reword a keyword: the new wording is looked up on Keyword Planner, and the keyword is selected as one of ours
  const edit = async (row, seed, text) => {
    const kw = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!kw) return;
    let m = {};
    try { const r = await api(`/businesses/${b.id}/keyword-workspace/bulk-metrics`, { method: 'POST', body: { keywords: [kw] } }); m = (r.rows || [])[0] || {}; } catch { /* reworded without figures */ }
    set(row.keyword, { text: kw, fig: { volume: m.volume ?? null, cpc: m.cpc ?? null }, on: true, origin: seed });
  };
  // every way to use each picked keyword is found after the page is up (near me, places, services, rising, what people type, buying words, related)
  useEffect(() => {
    let live = true;
    picked.slice(0, 4).forEach(k => {
      setWays(w => (k in w ? w : { ...w, [k]: undefined }));
      api(`/businesses/${b.id}/keyword-workspace/ways`, { method: 'POST', body: { keyword: k }, timeout: 180000 })
        .then(r => live && setWays(w => ({ ...w, [k]: r })))
        .catch(e => live && setWays(w => ({ ...w, [k]: { ways: [], note: e.message || 'The suggestions could not be read.' } })));
    });
    return () => { live = false; };
  }, [b.id, picked.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  const addMine = async (seed, text) => {
    const kw = text.trim().toLowerCase().replace(/\s+/g, ' ');
    if (!kw) return;
    let m = {};
    try { const r = await api(`/businesses/${b.id}/keyword-workspace/bulk-metrics`, { method: 'POST', body: { keywords: [kw] } }); m = (r.rows || r.metrics || [])[0] || (r.found || {})[kw] || {}; } catch { /* added without figures */ }
    setMine(x => (x[seed]?.some(r => r.keyword === kw) ? x : { ...x, [seed]: [...(x[seed] || []), { keyword: kw, form: 'mine', volume: m.volume ?? null, cpc: m.cpc ?? null, difficulty: m.difficulty ?? null, competition: m.competition ?? null, saved: false, competitors: [] }] }));
    set(kw, { on: true, role: 'secondary', priority: 'Medium', origin: seed });
  };
  const addPicked = () => { const list = [...new Set([...picked, ...typed.split(/[,\n|]/).map(x => x.trim()).filter(Boolean)])].slice(0, 12); setTyped(''); setSp({ k: list.join('|') }); };
  const remove = (k) => setSp({ k: picked.filter(x => x !== k).join('|') });

  const everyRow = (g) => [...g.rows, ...(g.ideas || []), ...(ways[g.keyword]?.ways || []).flatMap(w => w.rows), ...(mine[g.keyword] || [])];
  const askSecondary = (p) => run(`sec:${p}`, async () => {
    const r = await api(`/businesses/${b.id}/keyword-workspace/secondary`, { method: 'POST', body: { primary: p }, timeout: 120000 });
    setSec(s => ({ ...s, [p]: r }));
  });
  const addSecondary = (p, k) => set(k.keyword, { on: true, role: 'secondary', priority: 'Medium', origin: p, extra: k });

  const chosen = useMemo(() => {
    const out = [];
    const add = (r, s) => { const kw = s.text || r.keyword; if (!out.some(o => o.keyword === kw)) out.push({ ...r, ...s, id: r.keyword, rowRef: r, keyword: kw, volume: s.fig ? s.fig.volume : r.volume, cpc: s.fig ? s.fig.cpc : r.cpc, intent: s.text ? null : r.intent }); };
    if (data) data.groups.forEach(g => everyRow(g).forEach(r => { const s = state[r.keyword]; if (s?.on && !r.saved) add(r, s); }));
    Object.values(sec).forEach(x => (x.rows || []).forEach(r => { const s = state[r.keyword]; if (s?.on && s.extra) add(r, s); }));
    return out;
  }, [data, state, sec, ways, mine]);

  const primariesNow = chosen.filter(c => c.role === 'primary');
  const save = () => run('save', async () => {
    const body = chosen.map(r => ({ keyword: r.keyword, volume: r.volume ?? undefined, cpc: r.cpc ?? undefined, role: r.role, priority: r.priority, cluster: r.origin, source: { type: 'prepare', from: r.origin } }));
    const res = await api(`/businesses/${b.id}/keywords`, { method: 'POST', body });
    await api(`/businesses/${b.id}/keyword-workspace/mark-picked`, { method: 'POST', body: { keywords: chosen.map(r => r.origin).concat(chosen.map(r => r.keyword)) } }).catch(() => null);
    api(`/businesses/${b.id}/seo/check-ranks`, { method: 'POST', body: { keywords: chosen.slice(0, 25).map(r => r.keyword), quiet: true }, timeout: 120000 }).catch(() => null); // where the site stands now (Search Console), so Track Results has a first reading
    toast(`${res.added} new keyword${res.added === 1 ? '' : 's'} added to My Keywords${res.existing?.length ? `. ${res.existing.length} already there${res.updated ? ` (${res.updated} got a new source)` : ''}, not duplicated` : ''}`);
    navigate('/keyword-management/tracked', { state: { added: chosen.map(r => r.keyword), newCount: res.added } });
  });

  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white ring-1 ring-slate-200 px-3 py-2 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="text-12.5 font-semibold text-slate-500 mr-1">Keywords to prepare</span>
          {picked.map(k => {
            const g = data?.groups.find(x => x.keyword === k);
            const cur = stage === 'pick' && data && (data.groups.find(x => x.keyword === sp.get('kw')) || data.groups[0])?.keyword === k;
            const n = g ? [...g.rows, ...(g.ideas || [])].filter(r => state[r.keyword]?.on).length : 0;
            const pick = () => { if (!g) return; const nx = new URLSearchParams(sp); nx.set('kw', k); setSp(nx, { replace: true }); };
            return <span key={k} className={`inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full text-13 font-medium ring-1 ring-inset ${cur ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-indigo-50 text-indigo-700 ring-indigo-100'}`}>
              <button type="button" onClick={pick} aria-pressed={cur} title="Show the suggestions for this keyword" className="cursor-pointer">{k}{n > 0 && <span className={`ml-1.5 rounded-full px-1.5 text-11.5 tabular-nums ${cur ? 'bg-white/25' : 'bg-indigo-100'}`}>{n}</span>}</button>
              <button type="button" aria-label={`Remove ${k}`} onClick={() => remove(k)} className={`h-5 w-5 rounded-full inline-flex items-center justify-center cursor-pointer ${cur ? 'hover:bg-white/25' : 'hover:bg-indigo-100'}`}><X size={12} /></button></span>;
          })}
          <form onSubmit={e => { e.preventDefault(); addPicked(); }} className="inline-flex items-center gap-2">
            <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Add a keyword, e.g. digital marketing" aria-label="Add a keyword" className="ai-glass-input h-7 w-56 px-3 text-13 rounded" />
            <Button size="sm" icon={Plus} type="submit" disabled={!typed.trim()}>Add</Button>
          </form>
      </div>
        {!picked.length && <p className="text-13 text-slate-500 px-1">Nothing picked yet. Type a keyword above, or select keywords in the <Link className="text-indigo-600 underline" to="/keyword-management/workspace">Keyword Workspace</Link> or the <Link className="text-indigo-600 underline" to="/keyword-management/magic">Keyword Magic Tool</Link> and choose Prepare.</p>}

      {error && <ErrorNote>{error}</ErrorNote>}
      {picked.length > 0 && !data && !error && <div className="flex items-center gap-2 text-13 text-slate-500 py-6 justify-center"><Loader2 className="animate-spin" size={16} /> Reading real searches from Google Keyword Planner…</div>}
      {data?.metrics_note && <ErrorNote>{data.metrics_note}</ErrorNote>}

      {data && (
        <>
          {stage === 'pick' && (() => {
            // One keyword's table at a time: four stacked tables made the page very long.
            const cur = data.groups.find(g => g.keyword === sp.get('kw')) || data.groups[0];
            return <>
              <Suggestions key={cur.keyword} g={cur} places={data.areas} country={data.country} state={state} set={set} ways={ways[cur.keyword]} mine={mine[cur.keyword]} addMine={addMine} edit={edit} />
            </>;
          })()}

          {stage === 'roles' && <>
          <div className="rounded-xl bg-indigo-50 ring-1 ring-indigo-100 px-4 py-3 text-13 text-indigo-900">
            <b>Primary or secondary?</b> For each keyword you selected, say whether it is the <b>primary</b> keyword (the main one of a page) or a <b>secondary</b> one that supports it. Pick one primary for each starting keyword, then add them to My Keywords.
          </div>
          <Ours rows={chosen} set={set} edit={edit} />

          <Card title="Secondary keywords" subtitle="Searches around each primary keyword, from Keyword Planner, without off-topic words or ones you already have">
            {!primariesNow.length && <p className="text-13 text-slate-500">Mark a keyword as Primary above to get the secondary keywords around it.</p>}
            <div className="space-y-4">
              {primariesNow.map(p => (
                <div key={p.keyword}>
                  <div className="flex items-center gap-3">
                    <span className="text-13.5 font-semibold text-slate-900">Around “{p.keyword}”</span>
                    <Button size="sm" icon={Sparkles} busy={busy === `sec:${p.keyword}`} onClick={() => askSecondary(p.keyword)}>{sec[p.keyword] ? 'Refresh' : 'Find secondary keywords'}</Button>
                  </div>
                  {sec[p.keyword]?.note && <div className="mt-2"><ErrorNote>{sec[p.keyword].note}</ErrorNote></div>}
                  {sec[p.keyword] && !sec[p.keyword].note && !sec[p.keyword].rows.length && <p className="mt-2 text-13 text-slate-500">Planner has no further on-topic searches around this one.</p>}
                  {sec[p.keyword]?.rows?.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {sec[p.keyword].rows.map(k => {
                        const on = !!state[k.keyword]?.on;
                        return (
                          <button key={k.keyword} type="button" aria-pressed={on} onClick={() => (on ? set(k.keyword, { on: false }) : addSecondary(p.keyword, k))} className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-12.5 font-medium cursor-pointer ring-1 ring-inset transition-colors ${on ? 'bg-emerald-50 ring-emerald-300 text-emerald-800' : 'bg-white ring-slate-300 text-slate-700 hover:bg-slate-50'}`}>
                            {on ? <Check size={13} /> : <Plus size={13} />}{k.keyword}<span className="text-slate-400 font-normal">{num(k.volume)}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </Card>
          </>}

          <div className="sticky bottom-3 z-20">
            <div className="bg-slate-900 text-white rounded-xl shadow-xl px-4 py-3 flex flex-wrap items-center gap-3">
              <span className="text-13 font-semibold">{chosen.length} keyword{chosen.length === 1 ? '' : 's'} ready</span>
              {stage === 'roles' && <span className="text-12.5 text-slate-300">{chosen.filter(c => c.role === 'primary').length} primary · {chosen.filter(c => c.role !== 'primary').length} secondary</span>}
              <div className="ml-auto flex gap-2">
                {stage === 'roles' ? <>
                  <Button size="sm" onClick={() => goStage('pick')}>Back</Button>
                  <Button size="sm" variant="primary" icon={ArrowRight} busy={busy === 'save'} disabled={!chosen.length} onClick={save}>Add to My Keywords</Button>
                </> : <Button size="sm" variant="primary" icon={ArrowRight} disabled={!chosen.length} onClick={() => goStage('roles')}>Next: Primary / secondary</Button>}
              </div>
            </div>
          </div>
        </>
      )}
      {toastNode}
    </div>
  );
}

export function PrepareKeywordsPage() {
  return <SeoShell step="keywords" title="Prepare Keywords" subtitle="Turn a picked keyword into the wording customers search (near me, in your areas), choose primary and secondary keywords with a priority, then add them all to My Keywords">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
