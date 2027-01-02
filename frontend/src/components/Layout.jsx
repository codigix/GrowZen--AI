import React, { Suspense, useEffect, useRef, useState } from 'react';
import { loaderBegin, loaderEnd } from '../pageLoader';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Search, LogOut, Menu, X, KeyRound, PanelLeftClose, PanelLeftOpen, Check, Target } from 'lucide-react';
import { SIDEBAR_GROUPS, SIDEBAR_SECTIONS } from './sidebarGroups';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../platform/seoApi';
import { useSeoBusiness } from '../platform/SeoUi';
import AssistantWidget from './AssistantWidget';
import TableHelp from '../platform/TableHelp';
import ErrorBoundary from './ErrorBoundary';
import { SideContext } from '../platform/side';

export { SIDEBAR_GROUPS };


const BADGE_TONES = {
  AI: 'bg-indigo-50 text-indigo-600 ring-indigo-100',
  Live: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  'Phase 1': 'bg-amber-50 text-amber-700 ring-amber-100',
  Soon: 'bg-slate-100 text-slate-500 ring-slate-200'
};

const COLLAPSE_KEY = 'growzen.sidebar.collapsed';
const readCollapsed = () => { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (e) { return false; } };

const initials = (name = '') => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';

const splitTo = (to) => { const [path, query = ''] = to.split('?'); return [path, new URLSearchParams(query).get('tab')]; };
// One page can carry several entries (?tab=): an entry is active on its own tab; one without a tab, when no sibling claims the current tab.
const isActivePath = (pathname, search, to) => {
  const [path, tab] = splitTo(to);
  if (!(pathname === path || (path !== '/dashboard' && pathname.startsWith(`${path}/`)))) return false;
  const all = SIDEBAR_SECTIONS.flatMap(sec => sec.groups.flatMap(grp => grp.items.map(i => splitTo(i.to)[0])));
  if (!tab && path !== pathname && all.includes(pathname)) return false; // a sibling entry is this exact page (the entry for a page's default view is active only on its own address)
  const current = new URLSearchParams(search).get('tab');
  if (tab) return current ? current === tab : SIDEBAR_GROUPS.flatMap(g => g.items).find(i => splitTo(i.to)[0] === path)?.to === to;
  if (current && SIDEBAR_SECTIONS.some(sec => sec.groups.some(grp => grp.items.some(i => { const [p, t] = splitTo(i.to); return p === path && t === current; })))) return false; // another entry owns this tab
  return true;
};

// An entry can also own other pages (`also`): the merged "My Search Performance" entry stays highlighted on its three views.
const ownedBySomeone = (pathname) => SIDEBAR_SECTIONS.some(sec => sec.groups.some(grp => grp.items.some(i => splitTo(i.to)[0] === pathname)));
// An `also` prefix never takes a page that another entry owns outright (SEO's Position Tracking covers /rank-tracking/…, but /rank-tracking/geo is the GMB Map Rank Tracker).
const itemActive = (pathname, search, item) => isActivePath(pathname, search, item.to) || (!(ownedBySomeone(pathname) && splitTo(item.to)[0] !== pathname) && (item.also || []).some(p => pathname === p || pathname.startsWith(`${p}/`)));

// Real numbers only: what the backend reports as connected (GET /status).
function useConnections() {
  const { data } = useApi('/status', { quiet: true });
  if (!data) return null;
  const checks = [data.ai?.configured, data.google_oauth, data.pagespeed_key, data.smtp, data.intake_imap];
  return { connected: checks.filter(Boolean).length, total: checks.length, problems: Array.isArray(data.startup_problems) ? data.startup_problems : [] };
}

// While a page's code downloads, hold the screen loader open.
function LoaderHold() { useEffect(() => { loaderBegin(); return loaderEnd; }, []); return null; }

export default function Layout({ user, onLogout, onChangePassword, checking = false }) {
  const [open, setOpen] = useState(false); // mobile drawer
  const [collapsed, setCollapsed] = useState(readCollapsed); // desktop: hides the pages panel and keeps the icon rail
  const [picked, setPicked] = useState(null); // the rail section the user opened last
  const location = useLocation();
  const navigate = useNavigate();
  const connections = useConnections();
  const hidePanel = collapsed && !open; // the mobile drawer always shows the panel
  const mainRef = useRef(null);
  const [biz] = useSeoBusiness();
  // Where the project stands on its journey: a stage group gets a tick when its step is done, and the first group still to do opens on its own.
  const flow = useApi(biz ? `/businesses/${biz.id}/flow` : null, { quiet: true }).data;
  const sideApi = useApi(biz ? `/businesses/${biz.id}/sidebar-health` : null, { quiet: true });
  const sideHealth = sideApi.data?.items || {};
  // the counts beside Website audit and Page Indexing are read again every 30 seconds and when the tab is opened again, so they follow what the autopilot just fixed
  useEffect(() => {
    if (!biz) return undefined;
    const tick = () => { if (!document.hidden) sideApi.reload(true); };
    const t = setInterval(tick, 30000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [biz?.id, sideApi.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const stepDone = Object.fromEntries((flow?.steps || []).map(st => [st.key, st.status === 'done']));
  const STAGE_STEP = { '1': 'details', '2': 'competitors', '3': 'keywords', '4': 'mapping', '5': 'website', '6a': 'fix', '6b': 'content', '6c': 'links', '6d': 'report' };
  const stageKey = (t) => STAGE_STEP[String(t || '').split(' ')[0]];
  // A project that does not use GEO or AEO is not shown the ChatGPT or AI sections (they open again when the page is reached by address). The GMB section is always shown: it holds the Connect Google and Find on Google screens, and it works from the public Maps listing before any account is linked.
  const on = biz?.services_on;
  const needs = { chatgpt: ['geo', 'aeo'], ai: ['geo', 'aeo'] };
  const holds = (sec) => sec.groups.some(grp => grp.items.some(i => !i.elsewhere && itemActive(location.pathname, location.search, i)));  // a pointer to another section's page does not make this section the page's own
  const shown = (sec) => !on || !needs[sec.id] || [].concat(needs[sec.id]).some(m => on.includes(m)) || holds(sec);
  const sections = SIDEBAR_SECTIONS.filter(shown);
  const touches = (sec) => sec.groups.some(grp => grp.items.some(i => itemActive(location.pathname, location.search, i))); // listed in this section, whether it belongs here or is a pointer to another section's page
  // The section you are in stays shown while you use a page it lists (Competitor Watch from the SEO list stays in SEO). Only a page this section does not list changes the section.
  const section = (picked && sections.find(s => s.id === picked && touches(s))) || sections.find(holds) || sections.find(s => s.id === picked) || sections[0];
  const isPlan = (i) => /^\/plan\//.test(i.to) || (i.to === '/growth' && i.label === 'Growth Plan');
  const shownGroups = (section?.groups || []).map(g => ({ ...g, items: g.items.filter(i => !isPlan(i) && !i.pin) })).filter(g => g.items.length); // Growth Plan and a pinned page are shown on their own at the top, not in the list
  useEffect(() => { if (section && section.id !== picked) setPicked(section.id); }, [section?.id]); // eslint-disable-line react-hooks/exhaustive-deps -- remember what is shown, so a link inside a page keeps the section too
  // SEO and GMB stay separate: a page both of them use (reports, progress, onboarding, connections) shows one side. It follows the menu section you enter, is remembered, and <SideSwitch /> changes it.
  const [side, setSideState] = useState(() => { try { return localStorage.getItem('gz_side') === 'gmb' ? 'gmb' : 'seo'; } catch (e) { return 'seo'; } });
  const setSide = (v) => { setSideState(v); try { localStorage.setItem('gz_side', v); } catch (e) { /* private mode */ } };
  useEffect(() => { if (section?.id === 'GMB' && side !== 'gmb') setSide('gmb'); else if (section?.id === 'seo' && side !== 'seo') setSide('seo'); }, [section?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A rail tab opens that section's dashboard (its "overview" or "dashboard" page), not the Growth Plan that is listed first.
  const landingOf = (sec) => { const items = sec.groups.flatMap(g => g.items).filter(i => !isPlan(i)); return (items.find(i => /dashboard|overview/i.test(i.label)) || items[0] || sec.groups[0].items[0]).to; };
  const openSection = (sec) => { setPicked(sec.id); setCollapsed(false); if (!holds(sec)) navigate(landingOf(sec)); };

  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch (e) { /* private mode */ } }, [collapsed]);
  useEffect(() => {
    setOpen(false);
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="h-screen flex bg-body text-slate-700 relative overflow-hidden">
      <div className="ambient-glow-mesh" />
      <div className="fixed inset-0 ai-grid-pattern pointer-events-none z-0" />

      {open && <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden" onClick={() => setOpen(false)} />}

      <aside className={`fixed lg:static top-0 bottom-0 left-0 z-50 h-screen shrink-0 flex transition-transform duration-300 ease-in-out ${open ? 'translate-x-0 shadow-2xl shadow-slate-900/10' : '-translate-x-full lg:translate-x-0'}`}>
        {/* Rail: the sections */}
        <div className="w-[84px] shrink-0 h-full flex flex-col bg-slate-100 border-r border-slate-200">
          <NavLink to="/dashboard" title="bevisibe AI" className="h-[70px] shrink-0 flex items-center justify-center bg-topbar outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/60">
            <span className="w-9 h-9 rounded bg-white p-1 flex items-center justify-center"><img src="/bevisibe-mark.png" alt="bevisibe" className="w-full h-full object-contain" /></span>
          </NavLink>
          <nav className="flex-1 overflow-y-auto no-scrollbar py-2 px-1.5 space-y-1" aria-label="Sections">
            {sections.map(sec => {
              const on = sec.id === section.id;
              const Icon = sec.icon;
              const tones = sec.groups.flatMap(g => g.items).map(i => sideHealth[i.to]?.tone);
              const worst = tones.includes('bad') ? 'bad' : tones.includes('warn') ? 'warn' : null;
              return (
                <button key={sec.id} type="button" onClick={() => openSection(sec)} aria-current={on ? 'true' : undefined} title={sec.title}
                  className={`relative w-full py-2.5 rounded flex flex-col items-center gap-1 text-11 leading-tight text-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/50 transition-colors ${on ? 'bg-slate-300/70 text-slate-900 font-semibold' : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'}`}>
                  <Icon size={19} strokeWidth={on ? 2.4 : 1.8} />
                  {worst && <span data-testid="section-health-dot" title={worst === 'bad' ? 'A page in this section needs attention' : 'A page in this section has something to check'} className={`absolute right-3 top-2 h-2.5 w-2.5 rounded-full ring-2 ring-slate-100 ${worst === 'bad' ? 'bg-red-500 animate-pulse' : 'bg-orange-400'}`} />}
                  <span className="px-0.5">{sec.label}</span>
                </button>);
            })}
          </nav>
          <button type="button" onClick={() => setCollapsed(c => !c)} aria-label={hidePanel ? 'Show the pages panel' : 'Hide the pages panel'} title={hidePanel ? 'Show the pages panel' : 'Hide the pages panel'}
            className="hidden lg:flex h-11 shrink-0 items-center justify-center border-t border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer">
            {hidePanel ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>

        {/* Panel: this section's pages */}
        <div className={`h-full flex flex-col bg-white border-r border-slate-200 w-60 ${hidePanel ? 'lg:hidden' : ''}`}>
          <div className="h-[70px] shrink-0 px-5 flex items-center justify-between bg-topbar">
            <span className="text-16 font-bold text-white truncate">{section.title}</span>
            <button className="lg:hidden p-1.5 rounded-md text-topbar-item hover:text-white hover:bg-white/10 cursor-pointer" onClick={() => setOpen(false)} aria-label="Close menu"><X size={18} /></button>
          </div>
          <nav className="flex-1 overflow-y-auto px-3 py-3 [scrollbar-width:thin]" aria-label={section.title}>
            {section.groups.flatMap(g => g.items).filter(i => i.pin).map(item => {
              const active = itemActive(location.pathname, location.search, item);
              const Icon = item.icon;
              return (
                <Link key={item.to} to={item.to} onClick={() => { setOpen(false); setPicked(section.id); }} aria-current={active ? 'page' : undefined}
                  className={`mb-2 flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-14 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 transition-colors ${active ? 'bg-indigo-600 text-white shadow-sm' : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100 hover:bg-indigo-100'}`}>
                  <Icon size={16} className="shrink-0" /><span className="flex-1">{item.label}</span>
                </Link>);
            })}
            {(() => {
              const plan = section.groups.flatMap(g => g.items).find(isPlan);
              if (!plan) return null;
              const active = itemActive(location.pathname, location.search, plan);
              return (
                <Link to={plan.to} onClick={() => { setOpen(false); setPicked(section.id); }} aria-current={active ? 'page' : undefined}
                  className={`mb-3 flex items-center gap-2.5 rounded-lg px-3 py-2.5 text-14 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 transition-colors ${active ? 'bg-indigo-600 text-white shadow-sm' : 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-100 hover:bg-indigo-100'}`}>
                  <Target size={16} className="shrink-0" /><span className="flex-1">Growth Plan</span><span className={`text-11 font-medium ${active ? 'text-indigo-100' : 'text-indigo-500'}`}>{section.title}</span>
                </Link>);
            })()}
            {shownGroups.map((grp, gi) => {
              const items = grp.items.filter(item => !item.adminOnly || user?.is_admin);
              if (!items.length) return null;
              const stage = stageKey(grp.title);
              const before = shownGroups.slice(0, gi).reduce((n, g) => n + g.items.filter(it => !it.adminOnly || user?.is_admin).length, 0); // pages above this group: the serial numbers run through the whole section
              return (
                <div key={`${grp.title || 'main'}-${gi}`} className={gi ? 'mt-3' : ''}>
                  {grp.title && (
                    <div className="flex items-center gap-1.5 px-3 mb-1 text-12 font-semibold text-slate-500">
                      <span className="flex-1">{grp.title}</span>
                      {stage && stepDone[stage] ? <Check size={13} className="text-emerald-600 shrink-0" aria-label="Done" /> : (() => {
                        const tones = items.map(i => sideHealth[i.to]?.tone).filter(Boolean);
                        if (!tones.length || !/^\d/.test(String(grp.title || '').trim())) return null;
                        const worst = tones.includes('bad') ? 'bad' : tones.includes('warn') ? 'warn' : 'good';
                        return worst === 'good' && tones.length === items.filter(i => !i.badge).length
                          ? <Check size={13} className="text-emerald-600 shrink-0" aria-label="Every page here is healthy" />
                          : <span data-testid="group-health" data-tone={worst} title={worst === 'bad' ? 'A page in this step needs attention' : worst === 'warn' ? 'A page in this step has something to check' : 'The pages with a reading are healthy'} className={`h-2 w-2 shrink-0 rounded-full ${worst === 'bad' ? 'bg-red-500' : worst === 'warn' ? 'bg-orange-400' : 'bg-emerald-400'}`} />;
                      })()}
                    </div>)}
                  <div className="space-y-0.5">
                    {items.map((item, ix) => {
                      const active = itemActive(location.pathname, location.search, item);
                      return (
                        <Link key={item.to} to={item.to} onClick={() => { setOpen(false); setPicked(section.id); }} aria-current={active ? 'page' : undefined}
                          className={`flex items-center gap-2 min-h-8 px-3 py-1.5 rounded text-14 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 transition-colors ${active ? 'bg-slate-200/80 text-slate-900 font-semibold' : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'}`}>
                          {(() => {
                            const h = sideHealth[item.to];
                            // the reading sits under the page name: a short bar (a score or "3/5" fills it by its value, other readings fill it in the colour of the state) and the reading in words
                            const m = String(h?.label || '').match(/(\d+)\s*\/\s*(\d+)/);
                            const sc = /^Score (\d+)/.exec(String(h?.label || ''));
                            const fill = m ? Math.round((100 * m[1]) / Math.max(1, m[2])) : sc ? Number(sc[1]) : 100;
                            const tone = h && { bad: ['bg-red-500', 'text-red-600'], warn: ['bg-amber-400', 'text-amber-700'], good: ['bg-emerald-500', 'text-slate-500'] }[h.tone];
                            return (
                              <span className="min-w-0 flex-1 leading-snug">
                                <span className="block truncate"><span className="mr-1.5 inline-block min-w-[1.25rem] text-12 font-medium tabular-nums text-slate-400">{before + ix + 1}.</span>{item.label}</span>
                                {h && tone && (
                                  <span data-testid="health-badge" data-tone={h.tone} title={h.tip} className="mt-0.5 flex items-center gap-2">
                                    <span role="progressbar" aria-valuenow={fill} aria-valuemin={0} aria-valuemax={100} aria-label={h.label} className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-slate-200">
                                      <span className={`block h-full rounded-full ${tone[0]}`} style={{ width: `${Math.max(8, Math.min(100, fill))}%` }} />
                                    </span>
                                    <span className={`truncate text-11 font-medium tabular-nums ${tone[1]}`}>{h.label}</span>
                                  </span>)}
                              </span>);
                          })()}
                          {!sideHealth[item.to] && item.badge && <span className={`shrink-0 text-10 font-semibold leading-none px-1.5 py-1 rounded-md ring-1 ring-inset ${BADGE_TONES[item.badge] || 'bg-slate-500/15 text-slate-700 ring-slate-400/25'}`}>{item.badge}</span>}
                        </Link>);
                    })}
                  </div>
                </div>);
            })}
          </nav>
          {/* Footer: real connection status + account */}
          <div className="shrink-0 border-t border-slate-200 p-3 space-y-2">
            {connections && (
              <NavLink to="/google-integrations" title={false ? `${connections.connected} of ${connections.total} services connected` : undefined}
                className={`flex items-center rounded-lg h-9 text-12 text-slate-500 hover:text-slate-900 hover:bg-slate-50 outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60 ${false ? 'justify-center' : 'gap-2.5 px-3'}`}>
                <span className="relative flex w-2 h-2 shrink-0">
                  <span className={`absolute inset-0 rounded-full ${connections.connected === connections.total ? 'bg-emerald-400' : connections.connected ? 'bg-amber-400' : 'bg-slate-500'}`} />
                </span>
                {!false && <span className="truncate"><span className="text-slate-800 font-medium tabular-nums">{connections.connected}/{connections.total}</span> services connected</span>}
              </NavLink>
            )}
            <div className={`flex items-center rounded bg-slate-50 ring-1 ring-inset ring-slate-200 ${false ? 'flex-col gap-2 p-2' : 'gap-3 p-2.5'}`}>
              <div className="w-9 h-9 shrink-0 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center text-12 font-semibold text-white ring-2 ring-white" title={false ? `${user?.name || ''} · ${user?.role || ''}` : undefined}>
                {checking ? '' : initials(user?.name)}
              </div>
              {!false && (
                <div className="min-w-0 flex-1">
                  {checking ? <div className="space-y-1.5"><div className="h-3 w-20 rounded bg-slate-200 animate-pulse" /><div className="h-2.5 w-14 rounded bg-slate-200 animate-pulse" /></div> : (
                    <>
                      <div className="text-13 font-medium text-slate-900 truncate">{user?.name || 'Signed in'}</div>
                      <div className="text-11 text-slate-500 truncate capitalize">{user?.is_admin ? 'Administrator' : user?.role || user?.email}</div>
                    </>
                  )}
                </div>
              )}
              <div className="flex items-center gap-0.5">
                {onChangePassword && (
                  <button
                    type="button"
                    onClick={onChangePassword}
                    className="p-2 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer outline-none transition-colors"
                    aria-label="Change password"
                    title="Change password"
                  >
                    <KeyRound size={15} />
                  </button>
                )}
                <button onClick={onLogout} className="p-2 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-500/10 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60" aria-label="Sign out" title="Sign out">
                  <LogOut size={15} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      <div ref={mainRef} className="flex-1 min-w-0 flex flex-col h-screen overflow-y-auto relative z-10">
        {/* Mobile header */}
        <header className="lg:hidden h-14 px-4 flex items-center justify-between bg-topbar text-topbar-item sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <button onClick={() => setOpen(true)} className="p-2 -ml-1 text-topbar-item hover:text-white rounded-lg cursor-pointer" aria-label="Open navigation menu">
              <Menu size={20} />
            </button>
            <div className="flex items-center gap-2">
              <img src="/bevisibe-mark.png" alt="bevisibe" className="w-7 h-7 object-contain" />
              <span className="font-bold text-15 text-white">bevisibe</span>
              <span className="text-9 font-bold px-1.5 py-0.5 rounded bg-indigo-500 text-white ">AI</span>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onChangePassword && (
              <button onClick={onChangePassword} className="text-12 font-medium text-topbar-item hover:text-white cursor-pointer flex items-center gap-1">
                <KeyRound size={13} />
                <span>Password</span>
              </button>
            )}
            <button onClick={onLogout} className="text-12 font-medium text-topbar-item hover:text-white cursor-pointer">Sign out</button>
          </div>
        </header>

        <main className="flex-1 min-w-0">
          {connections?.problems?.length > 0 && (
            <div role="alert" className="mx-6 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-13 text-red-800">
              <b>The server did not start cleanly.</b> Some pages may fail until this is fixed: {connections.problems.map(p => `${p.step} (${p.error})`).join('; ')}. Check the backend log, fix the cause and restart it.
            </div>
          )}
          <ErrorBoundary key={location.pathname}><Suspense fallback={<LoaderHold />}><SideContext.Provider value={{ side, setSide }}><Outlet /></SideContext.Provider></Suspense></ErrorBoundary>
        </main>
      </div>
      <AssistantWidget />
      <TableHelp />
    </div>
  );
}
