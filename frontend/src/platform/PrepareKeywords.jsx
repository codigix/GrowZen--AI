import React, { useEffect, useMemo, useState } from 'react';
import { IntentChip, intentOf } from './DataTable';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Check, Loader2, Pencil, Plus, Sparkles, X } from 'lucide-react';
import { SeoShell, Card, Button, Badge, ErrorNote, useAction, useToast } from './SeoUi';
import { api } from './seoApi';

const num = (n) => (n == null ? '—' : Number(n).toLocaleString('en-US'));
const INTENT_WORD = intentOf;
const IntentTag = ({ value, keyword }) => { const v = value || INTENT_WORD(keyword); return <span className="inline-flex items-center gap-1.5"><IntentChip value={v} /><span className="text-12 capitalize text-slate-600">{v}</span></span>; };
const FORM = { base: 'Keyword', near: 'Near me', area: 'In an area' };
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
/** Rows of one picked keyword: reword the ones you like and tick the ones to make your keywords. Their role is set in Our keywords, below. */
function Group({ g, state, set, ways, mine, addMine, edit }) {
  const head = (
    <thead>
      <tr className="text-12 uppercase tracking-wide text-slate-500 bg-slate-50/70">
        <th className="px-4 py-2 w-8" /><th className="px-3 py-2 text-left">Keyword</th><th className="px-3 py-2 text-left">Kind</th><th className="px-3 py-2 text-left">Intent</th>
        <th className="px-3 py-2 ">Searches / mo</th><th className="px-3 py-2 ">Index</th><th className="px-3 py-2 ">CPC</th>
        <th className="px-3 py-2 text-left">Competitors</th>
      </tr>
    </thead>
  );
  const row = (r) => {
    const s = { role: 'secondary', priority: 'Medium', ...(state[r.keyword] || {}) };
    return (
      <tr key={r.keyword} className={s.on ? 'bg-indigo-50/40' : ''}>
        <td className="px-4 py-2"><input type="checkbox" aria-label={`Keep ${r.keyword}`} checked={!!s.on} disabled={r.saved} onChange={e => set(r.keyword, { on: e.target.checked, origin: g.keyword })} className="h-4 w-4 accent-indigo-600 cursor-pointer" /></td>
        <td className="px-3 py-2 font-medium text-slate-900"><EditableKeyword text={s.text ?? r.keyword} onSave={t => edit(r, g.keyword, t)}>{r.saved && <Badge tone="green">In My Keywords</Badge>}{r.role === 'primary' && !s.text && <span className="text-11 font-semibold text-indigo-600" title="The most searched of these: a good first choice for the main keyword">suggested primary</span>}{s.text && <span className="text-11 text-slate-400" title={`Reworded from ${r.keyword}`}>reworded</span>}</EditableKeyword></td>
        <td className="px-3 py-2 text-slate-500">{FORM[r.form] || 'Related'}{r.trend === 'rising' && <span className="ml-1.5 text-11 font-semibold text-emerald-700" title={`Searches grew ${r.growth}% over the last three months`}>▲ {r.growth}%</span>}{r.trend === 'falling' && <span className="ml-1.5 text-11 font-semibold text-rose-600" title={`Searches fell ${Math.abs(r.growth)}% over the last three months`}>▼ {Math.abs(r.growth)}%</span>}</td>
        <td className="px-3 py-2"><IntentTag value={s.text ? null : r.intent} keyword={s.text ?? r.keyword} /></td>
        <td className="px-3 py-2  tabular-nums">{(s.fig ? s.fig.volume : r.volume) == null ? '—' : (s.fig ? s.fig.volume : r.volume) === 0 ? <span className="text-slate-400" title="Google has no measured searches for this exact wording">0</span> : num(s.fig ? s.fig.volume : r.volume)}</td>
        <td className="px-3 py-2  tabular-nums">{r.difficulty ?? '—'}</td>
        <td className="px-3 py-2  tabular-nums">{(s.fig ? s.fig.cpc : r.cpc) ? `₹${s.fig ? s.fig.cpc : r.cpc}` : '—'}</td>
        <td className="px-3 py-2 text-12 text-slate-500">{r.competitors?.length ? <span title="Competitors found with this keyword in your workspace">{r.competitors.join(', ')}</span> : '—'}</td>
      </tr>
    );
  };
  return (
    <Card title={`Suggestions for “${g.keyword}”`} subtitle="Edit, then select the ones that become your keywords" pad={false}>
      <div className="px-4 pt-3 pb-2 text-13 text-slate-600">“{g.keyword}” is only the starting point. Reword any suggestion with the pencil, and tick the ones you want as your keywords. They appear in Our keywords below, where you set each as primary or secondary. Nothing is saved until you press Add to My Keywords.</div>
      <div className="overflow-x-auto">
        <div className="px-4 py-1.5 text-12 font-semibold text-slate-500 bg-slate-50/70">How people word it</div>
        <table className="w-full text-13">{head}<tbody className="divide-y divide-slate-100">{g.rows.map(row)}</tbody></table>
        <div className="px-4 py-1.5 mt-1 text-12 font-semibold text-slate-500 bg-slate-50/70">Related searches from Google Keyword Planner{g.ideas?.length ? ` (${g.ideas.length})` : ''}</div>
        {g.ideas_note && <p className="px-4 py-3 text-13 text-amber-800">{g.ideas_note}</p>}
        {!g.ideas_note && !g.ideas?.length && <p className="px-4 py-3 text-13 text-slate-500">Planner has no further on-topic searches around this keyword.</p>}
        {g.ideas?.length > 0 && <table className="w-full text-13">{head}<tbody className="divide-y divide-slate-100">{g.ideas.map(row)}</tbody></table>}
        {(ways === undefined) && <div className="px-4 py-3 text-13 text-slate-500 inline-flex items-center gap-2"><Loader2 className="animate-spin" size={14} />Finding every way to use it: near me, places, your services, rising searches, what people type…</div>}
        {ways?.note && <p className="px-4 py-2 text-13 text-amber-800">{ways.note}</p>}
        {(ways?.ways || []).filter(w => w.id !== 'related').map(w => (
          <div key={w.id}>
            <div className="px-4 py-1.5 mt-1 text-12 bg-slate-50/70 flex flex-wrap items-baseline gap-x-2"><span className="font-semibold text-slate-600">{w.title} ({w.rows.length})</span><span className="text-slate-400">{w.hint}</span></div>
            <table className="w-full text-13">{head}<tbody className="divide-y divide-slate-100">{w.rows.map(row)}</tbody></table>
          </div>
        ))}
        <div className="px-4 py-1.5 mt-1 text-12 font-semibold text-slate-500 bg-slate-50/70">Your own wording{mine?.length ? ` (${mine.length})` : ''}</div>
        {mine?.length > 0 && <table className="w-full text-13">{head}<tbody className="divide-y divide-slate-100">{mine.map(row)}</tbody></table>}
        <form onSubmit={e => { e.preventDefault(); const v = e.currentTarget.elements.own.value; if (v.trim()) { addMine(g.keyword, v); e.currentTarget.reset(); } }} className="px-4 py-3 flex flex-wrap items-center gap-2">
          <input name="own" aria-label={`Add your own wording of ${g.keyword}`} placeholder={`Type your own wording, e.g. ${g.keyword} for weddings`} className="ai-glass-input h-8 w-80 px-3 text-13 rounded" />
          <Button size="sm" icon={Plus} type="submit">Add</Button>
          <span className="text-12 text-slate-400">It is looked up on Keyword Planner and added to the choices above.</span>
        </form>
      </div>
    </Card>
  );
}

/** The keywords chosen so far: here each is made the primary or a secondary keyword, given a priority, reworded or taken out. */
function Ours({ rows, set, edit, groups }) {
  const origins = [...new Set(rows.map(r => r.origin))];
  const noPrimary = origins.filter(o => !rows.some(r => r.origin === o && r.role === 'primary'));
  return (
    <Card title="2 · Our keywords" subtitle="The ones you selected. Set each as the primary keyword (the main one of a page) or a secondary one, and a priority" pad={false}>
      {!rows.length ? <p className="px-4 py-4 text-13 text-slate-500">Nothing selected yet. Tick suggestions above to make them your keywords.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-13">
            <thead><tr className="text-12 uppercase tracking-wide text-slate-500 bg-slate-50/70"><th className="px-4 py-2 text-left">Keyword</th><th className="px-3 py-2 text-left">From</th><th className="px-3 py-2 text-left">Intent</th><th className="px-3 py-2">Searches / mo</th><th className="px-3 py-2 text-left">Role</th><th className="px-3 py-2 text-left">Priority</th><th className="px-3 py-2 w-8" /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(r => (
                <tr key={r.id}>
                  <td className="px-4 py-2 font-medium text-slate-900"><EditableKeyword text={r.keyword} onSave={t => edit(r.rowRef, r.origin, t)} /></td>
                  <td className="px-3 py-2 text-12 text-slate-500">{r.origin}</td>
                  <td className="px-3 py-2"><IntentTag value={r.intent} keyword={r.keyword} /></td>
                  <td className="px-3 py-2 tabular-nums">{num(r.volume)}</td>
                  <td className="px-3 py-2"><Seg label="Role" value={r.role} onChange={v => set(r.id, { role: v })} options={[['primary', 'Primary', 'bg-indigo-600 text-white'], ['secondary', 'Secondary', 'bg-slate-700 text-white']]} /></td>
                  <td className="px-3 py-2"><Seg label="Priority" value={r.priority} onChange={v => set(r.id, { priority: v })} options={PRIO.map(p => [p, p, p === 'High' ? 'bg-rose-600 text-white' : p === 'Medium' ? 'bg-amber-500 text-white' : 'bg-slate-500 text-white'])} /></td>
                  <td className="px-3 py-2"><button type="button" aria-label={`Take ${r.keyword} out`} title="Take it out of your keywords" onClick={() => set(r.id, { on: false })} className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"><X size={15} /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {noPrimary.length > 0 && <p className="px-4 py-2 text-12.5 text-amber-800 bg-amber-50/60">No primary keyword yet for: {noPrimary.join(', ')}. Mark one of them as Primary.</p>}
        </div>
      )}
    </Card>
  );
}

function Body({ b }) {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const picked = useMemo(() => (sp.get('k') || '').split('|').map(x => x.trim()).filter(Boolean), [sp]);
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
    api(`/businesses/${b.id}/seo/check-ranks`, { method: 'POST', body: { keywords: chosen.slice(0, 25).map(r => r.keyword) }, timeout: 120000 }).catch(() => null); // where the site stands now (Search Console), so Track Results has a first reading
    toast(`${res.added} new keyword${res.added === 1 ? '' : 's'} added to My Keywords${res.existing?.length ? `. ${res.existing.length} already there${res.updated ? ` (${res.updated} got a new source)` : ''}, not duplicated` : ''}`);
    navigate('/keyword-management/tracked', { state: { added: chosen.map(r => r.keyword), newCount: res.added } });
  });

  return (
    <div className="space-y-4">
      <Card title="1 · Keywords to prepare" subtitle="The keywords you picked in the research. Each one is shown the ways customers word it: as it is, near me and in your target areas.">
        <div className="flex flex-wrap items-center gap-2">
          {picked.map(k => <span key={k} className="inline-flex items-center gap-1 h-8 pl-3 pr-1.5 rounded-full bg-indigo-50 text-indigo-700 text-13 font-medium">{k}<button type="button" aria-label={`Remove ${k}`} onClick={() => remove(k)} className="h-5 w-5 rounded-full hover:bg-indigo-100 inline-flex items-center justify-center cursor-pointer"><X size={12} /></button></span>)}
          <form onSubmit={e => { e.preventDefault(); addPicked(); }} className="inline-flex items-center gap-2">
            <input value={typed} onChange={e => setTyped(e.target.value)} placeholder="Add a keyword, e.g. digital marketing" aria-label="Add a keyword" className="ai-glass-input h-8 w-64 px-3 text-13 rounded" />
            <Button size="sm" icon={Plus} type="submit" disabled={!typed.trim()}>Add</Button>
          </form>
        </div>
        {!picked.length && <p className="mt-3 text-13 text-slate-500">Nothing picked yet. Type a keyword above, or select keywords in the <Link className="text-indigo-600 underline" to="/keyword-management/workspace">Keyword Workspace</Link> or the <Link className="text-indigo-600 underline" to="/keyword-management/magic">Keyword Magic Tool</Link> and choose Prepare.</p>}
      </Card>

      {error && <ErrorNote>{error}</ErrorNote>}
      {picked.length > 0 && !data && !error && <div className="flex items-center gap-2 text-13 text-slate-500 py-6 justify-center"><Loader2 className="animate-spin" size={16} /> Reading real searches from Google Keyword Planner…</div>}
      {data?.metrics_note && <ErrorNote>{data.metrics_note}</ErrorNote>}

      {data && (
        <>
          <div className="text-13 text-slate-500">Target areas: {data.areas.length ? data.areas.join(', ') : 'none set on the project'}. Volumes are Google Keyword Planner's monthly searches for {data.country}. The most searched suggestions are marked as a good first choice; you decide which become your keywords.</div>
          {data.groups.map(g => <Group key={g.keyword} g={g} state={state} set={set} ways={ways[g.keyword]} mine={mine[g.keyword]} addMine={addMine} edit={edit} />)}

          <Ours rows={chosen} set={set} edit={edit} />

          <Card title="3 · Secondary keywords" subtitle="Searches around each primary keyword, from Keyword Planner, without off-topic words or ones you already have">
            {!primariesNow.length && <p className="text-13 text-slate-500">Mark a keyword as Primary in Our keywords to get the secondary keywords around it.</p>}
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

          <div className="sticky bottom-3 z-20">
            <div className="bg-slate-900 text-white rounded-xl shadow-xl px-4 py-3 flex flex-wrap items-center gap-3">
              <span className="text-13 font-semibold">{chosen.length} keyword{chosen.length === 1 ? '' : 's'} ready</span>
              <span className="text-12.5 text-slate-300">{chosen.filter(c => c.role === 'primary').length} primary · {chosen.filter(c => c.role !== 'primary').length} secondary</span>
              <div className="ml-auto flex gap-2">
                <Button size="sm" variant="primary" icon={ArrowRight} busy={busy === 'save'} disabled={!chosen.length} onClick={save}>Add to My Keywords</Button>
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
  return <SeoShell title="Prepare Keywords" subtitle="Turn a picked keyword into the wording customers search (near me, in your areas), choose primary and secondary keywords with a priority, then add them all to My Keywords">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
