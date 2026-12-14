import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { RefreshCw, Target } from 'lucide-react';
import { SkList, ErrorNote, Segmented } from './SeoUi';
import { api } from './seoApi';
import { PeriodView } from './GrowthPlanPage';
import MeasurePlan from './MeasurePlan';
import { GROWTH_AREAS } from './areas';

const VIEWS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month']];
const keep = (list, areas) => (Array.isArray(list) ? list : []).filter(x => areas.includes(x.area));

/** The growth plan of ONE area: only the targets and tasks whose growth area belongs to it, from the same real-data plan, never mixed with another area's. */
export default function SectorGrowth({ b, area, name }) {
  const areas = GROWTH_AREAS[area] || [];
  const [g, setG] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState('today');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api(`/businesses/${b.id}/growth`).then(d => { setG(d); setError(''); }).catch(e => setError(e.message || 'Could not load the plan.')); }, [b.id]);
  useEffect(() => { setG(null); if (areas.length) load(); }, [load, areas.length]);

  if (!areas.length) return <MeasurePlan b={b} sector={area} name={name} />; // an area with no growth-plan targets of its own (SXO) reads its own measurements
  if (error && !g) return <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200"><ErrorNote>{error}</ErrorNote></div>;
  if (!g) return <SkList rows={3} />;
  const mine = {
    ...g,
    targets: { daily: keep(g.targets?.daily, areas), weekly: keep(g.targets?.weekly, areas), monthly: keep(g.targets?.monthly, areas) },
    actions: { today: keep(g.actions?.today, areas), week: keep(g.actions?.week, areas), month: keep(g.actions?.month, areas) },
  };
  const open = ['today', 'week', 'month'].reduce((n, k) => n + mine.actions[k].filter(a => a.status === 'todo').length, 0);
  const refresh = async () => { setBusy(true); try { setG(await api(`/businesses/${b.id}/growth/refresh`, { method: 'POST', body: {}, timeout: 240000 })); setError(''); } catch (e) { setError(e.message || 'Could not refresh the plan.'); } finally { setBusy(false); } };
  const met = ['daily', 'weekly', 'monthly'].reduce((n, k) => n + mine.targets[k].filter(t => t.status === 'met').length, 0);
  const total = ['daily', 'weekly', 'monthly'].reduce((n, k) => n + mine.targets[k].length, 0);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented size="sm" label={`${name} plan period`} value={view} onChange={setView} options={VIEWS.map(([k, l]) => ({ id: k, label: l, count: mine.actions[k].filter(a => a.status === 'todo').length || undefined }))} />
        <span className="inline-flex items-center gap-1 text-12.5 text-slate-500"><Target size={13} aria-hidden="true" />{open} task{open === 1 ? '' : 's'} to do{total ? ` · ${met} of ${total} targets met` : ' · no targets set yet'}</span>
        <span className="ml-auto flex items-center gap-3">
          <button type="button" onClick={refresh} disabled={busy} className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md bg-white px-2.5 text-12.5 font-semibold text-slate-700 ring-1 ring-inset ring-slate-300 hover:bg-slate-50 disabled:opacity-60"><RefreshCw size={12} className={busy ? 'animate-spin' : ''} aria-hidden="true" />{busy ? 'Measuring…' : 'Refresh plan'}</button>
          <Link to={`/growth?project=${b.id}`} className="text-12.5 font-semibold text-indigo-700 hover:underline">Whole project plan</Link>
        </span>
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200"><PeriodView g={mine} periodKey={view} bid={b.id} onChanged={load} compact /></div>
    </div>
  );
}
