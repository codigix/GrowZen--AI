import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, CornerDownLeft, FileText, Link2, MapPin, Megaphone, Plus, ScanSearch, Search, Target, X } from 'lucide-react';
import { SIDEBAR_SECTIONS } from '../components/sidebarGroups';

/** Every page of the software as one flat list: [{ to, label, where }]. */
const PAGES = (() => {
  const seen = new Set(), out = [];
  for (const sec of SIDEBAR_SECTIONS) {
    for (const g of sec.groups || []) {
      for (const it of g.items || []) {
        const key = `${it.to}|${it.label}`;
        if (!it.to || !it.label || seen.has(key)) continue;
        seen.add(key);
        out.push({ to: it.elsewhere ? it.to : it.to, label: it.label, where: [sec.label, g.title].filter(Boolean).join(' · ') });
      }
    }
  }
  return out;
})();

/** What people do most, one click from anywhere. */
const QUICK = [
  ['Write a blog', '/ai-content-generation/blog', FileText, 'Draft an article'],
  ['Create a Google post', '/google-posts', Megaphone, 'Update, offer or event'],
  ['Find keywords', '/keyword-management/workspace', Search, 'Ideas with volume'],
  ['Run a website audit', '/website-audit', ScanSearch, 'Find what to fix'],
  ['Check positions', '/rank-tracking/landscape', BarChart3, 'Where you rank'],
  ['See backlinks', '/backlinks/overview', Link2, 'Who links to you'],
  ['Map rank tracker', '/rank-tracking/geo', MapPin, 'Rank on the map'],
  ['Open the growth plan', '/growth', Target, 'Your next tasks'],
];

const score = (p, q) => {
  const l = p.label.toLowerCase(), w = p.where.toLowerCase();
  if (l === q) return 100;
  if (l.startsWith(q)) return 80;
  if (l.includes(q)) return 60;
  if (q.split(/\s+/).every(t => l.includes(t) || w.includes(t))) return 40;
  return 0;
};

/** Search every page (press / or Ctrl+K from anywhere) and a quick-actions menu: the two things every page needs. */
export default function GlobalSearch() {
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [quick, setQuick] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef(null);
  const box = useRef(null);
  const qbox = useRef(null);
  const hits = useMemo(() => {
    const n = q.trim().toLowerCase();
    if (!n) return [];
    return PAGES.map(p => [p, score(p, n)]).filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([p]) => p);
  }, [q]);

  useEffect(() => {
    const key = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); input.current?.focus(); setOpen(true); }
    };
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); if (qbox.current && !qbox.current.contains(e.target)) setQuick(false); };
    document.addEventListener('keydown', key); document.addEventListener('mousedown', away);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', away); };
  }, []);
  useEffect(() => setAt(0), [q]);

  const go = (to) => { setOpen(false); setQuick(false); setQ(''); input.current?.blur(); nav(to); };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setAt(i => Math.min(hits.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && hits[at]) go(hits[at].to);
    else if (e.key === 'Escape') { setOpen(false); input.current?.blur(); }
  };

  return (
    <div className="flex min-w-0 items-center gap-2">
      <div className="relative w-[min(420px,52vw)]" ref={box}>
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input ref={input} value={q} onChange={e => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKey} role="combobox" aria-expanded={open && hits.length > 0} aria-label="Search pages"
          placeholder="Search any page…" className="h-10 w-full rounded-xl bg-slate-50 pl-9 pr-8 text-13.5 sm:pr-16 text-slate-900 outline-none ring-1 ring-inset ring-slate-200 transition placeholder:text-slate-400 hover:ring-slate-300 focus:bg-white focus:ring-2 focus:ring-indigo-500" />
        {q ? <button type="button" onClick={() => { setQ(''); input.current?.focus(); }} aria-label="Clear" className="absolute right-2 top-1/2 -translate-y-1/2 cursor-pointer text-slate-400 hover:text-slate-700"><X size={14} /></button>
          : <kbd className="pointer-events-none absolute right-2.5 top-1/2 hidden -translate-y-1/2 rounded-md bg-white px-1.5 py-0.5 text-11 font-semibold text-slate-400 ring-1 ring-slate-200 sm:block">Ctrl K</kbd>}
        {open && q.trim() && (
          <div role="listbox" className="absolute left-0 right-0 top-full z-50 mt-2 overflow-hidden rounded-xl bg-white text-slate-800 shadow-2xl ring-1 ring-slate-200">
            {hits.length === 0 ? <div className="px-4 py-3 text-13 text-slate-500">No page matches “{q}”.</div> : hits.map((p, i) => (
              <button key={p.to + p.label} type="button" role="option" aria-selected={i === at} onMouseEnter={() => setAt(i)} onClick={() => go(p.to)} className={`flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-left ${i === at ? 'bg-indigo-50' : ''}`}>
                <span className="min-w-0 flex-1"><span className="block truncate text-13 font-semibold text-slate-900">{p.label}</span><span className="block truncate text-11.5 text-slate-500">{p.where}</span></span>
                {i === at && <CornerDownLeft size={13} className="shrink-0 text-indigo-500" />}
              </button>))}
          </div>)}
      </div>
      <div className="relative" ref={qbox}>
        <button type="button" aria-haspopup="menu" aria-expanded={quick} aria-label="Quick actions" onClick={() => setQuick(v => !v)} className="inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 text-13 font-semibold text-white shadow-sm hover:bg-indigo-700"><Plus size={16} /><span className="hidden sm:inline">Quick actions</span></button>
        {quick && (
          <div role="menu" className="absolute left-0 top-full z-50 mt-2 w-72 overflow-hidden rounded-xl bg-white py-1.5 text-slate-800 shadow-2xl ring-1 ring-slate-200">
            {QUICK.map(([label, to, Icon, hint]) => <button key={to} type="button" role="menuitem" onClick={() => go(to)} className="flex w-full cursor-pointer items-center gap-3 px-3.5 py-2 text-left hover:bg-indigo-50"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-indigo-50 text-indigo-600"><Icon size={15} /></span><span className="min-w-0"><span className="block text-13 font-semibold text-slate-900">{label}</span><span className="block text-11.5 text-slate-500">{hint}</span></span></button>)}
          </div>)}
      </div>
    </div>
  );
}
