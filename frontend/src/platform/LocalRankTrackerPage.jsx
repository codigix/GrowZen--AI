import { useCrumb } from './crumbs';
import MapsRanking from './MapRanks';
import React, { useEffect, useRef, useState } from 'react';
import { Navigate, Link, useParams, useSearchParams } from 'react-router-dom';
import KeywordPosition from './KeywordPosition';
import { ArrowLeft } from 'lucide-react';
import PagePositions from './PagePositions';
import { SeoShell, Tabs, useUrlTab } from './SeoUi';
import PositionLandscape from './PositionLandscape';
import { TABS as LANDSCAPE_TABS } from './PositionExtras';

function Page({ b }) {
  // One row of views: the page positions, every Landscape view (Overview, Rankings Distribution, Tags, Pages...), the Maps grid and the tasks
  const views = LANDSCAPE_TABS.map(([id, label]) => ({ id, label }));
  const all = [{ id: 'positions', label: 'Page positions' }, ...views]; // Maps ranking is the GMB Map Rank Tracker page, not a tab here
  const [tab, setTab] = useUrlTab('positions', all.map(t => t.id));
  useCrumb(all.find(t => t.id === tab)?.label);
  const [stuck, setStuck] = useState(false);
  const sentinel = useRef(null);
  useEffect(() => {
    const el = sentinel.current; if (!el || typeof IntersectionObserver === 'undefined') return undefined;
    const io = new IntersectionObserver(([e]) => setStuck(!e.isIntersecting), { rootMargin: '-8px 0px 0px 0px' });
    io.observe(el); return () => io.disconnect();
  }, []);
  useEffect(() => { try { document.getElementById(`pos-tab-${tab}`)?.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch { /* optional */ } }, [tab]);
  const onKey = (e) => {
    const ids = all.map(t => t.id), i = ids.indexOf(tab);
    const next = e.key === 'ArrowRight' ? ids[(i + 1) % ids.length] : e.key === 'ArrowLeft' ? ids[(i - 1 + ids.length) % ids.length] : e.key === 'Home' ? ids[0] : e.key === 'End' ? ids[ids.length - 1] : null;
    if (next) { e.preventDefault(); setTab(next); requestAnimationFrame(() => document.getElementById(`pos-tab-${next}`)?.focus()); }
  };
  return (
    <div className="pos-theme space-y-6 min-w-0" style={{ contain: 'inline-size' }}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Link to="/projects" className="inline-flex items-center gap-1.5 text-13 font-semibold text-indigo-600 hover:underline"><ArrowLeft size={14} />All projects</Link>
        <span className="text-slate-300" aria-hidden="true">/</span>
        <span className="text-14 font-semibold text-slate-900">{b.name}</span>
        {b.website && <span className="text-13 text-slate-500 truncate max-w-[280px]">{String(b.website).replace(/^https?:\/\//, '').replace(/\/$/, '')}</span>}
      </div>
      <div ref={sentinel} aria-hidden="true" className="h-px !mt-3 -mb-6" />
      <div className={`sticky top-2 z-20 bg-white rounded-xl border border-slate-200 transition-shadow ${stuck ? 'shadow-md' : 'shadow-sm'}`}>
        <Tabs label="Position tracking views" className="!mb-0 !border-b-0 px-4" value={tab} onChange={setTab} tabs={all} />
      </div>
      <div role="tabpanel" aria-labelledby={`pos-tab-${tab}`} className="min-w-0">
        {tab === 'positions' ? <PagePositions key={b.id} b={b} />
              : <PositionLandscape key={b.id} b={b} tab={tab} onTab={setTab} />}
      </div>
    </div>
  );
}

/** The GMB tool at /rank-tracking/geo: where the business shows on Google Maps. Its own page, with no SEO tabs, SEO step bar or SEO title. */
function MapRankTrackerPage() {
  return (
    <SeoShell title="Map Rank Tracker" subtitle="Your position on Google Maps for each search, point by point around your business and in the areas you serve">
      {(b) => <MapsRanking key={b.id} b={b} />}
    </SeoShell>
  );
}

export default function LocalRankTrackerPage() {
  const [params] = useSearchParams();
  const { tab: routeTab } = useParams();
  if (routeTab === 'geo' || (!routeTab && params.get('tab') === 'geo')) return <MapRankTrackerPage />;
  // Without a tab the page opens the Landscape of the selected project (the table of every project is on the Dashboard and on Tracking Overview)
  if (!routeTab && !params.get('tab')) return <Navigate to="/rank-tracking/landscape" replace />;
  return (
    <SeoShell step="track" title="Position Tracking" subtitle="Visibility, estimated traffic and positions of your tracked keywords on Google, and how you rank in the Maps pack">
      {(b) => (params.get('kw') ? <KeywordPosition key={`${b.id}|${params.get('kw')}`} b={b} keyword={params.get('kw').trim().toLowerCase()} /> : <Page key={b.id} b={b} />)}
    </SeoShell>
  );
}
