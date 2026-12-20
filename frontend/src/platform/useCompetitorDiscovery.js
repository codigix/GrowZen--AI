import { useEffect, useRef, useState } from 'react';
import { api } from './seoApi';

/** What to find and where, and the searches that find it (Google Maps, and the Google research after it).
 *  Holds the place and distance, the discovery options (remembered on this device), the businesses a search just showed and nobody saved (`found`, kept for this tab only),
 *  the service typed in the search box, and "Find competitors". A change of place, distance or options searches again by itself once you stop changing it.
 *  `later()` gives what the page defines after this hook runs: { start, defaults }. */
export function useCompetitorDiscovery({ b, state, runMaps, toast, later }) {
  const [place, setPlace] = useState(''); // where competitors are found: '' = the project's own area
  const [radiusKm, setRadiusKm] = useState(''); // no distance limit: the search is for the place chosen
  const optKey = `discovery.${b.id}`;
  const [opts, setOptsState] = useState(() => { try { return { category: '', services: '', seeds: '', country: '', language: 'en', ...(JSON.parse(localStorage.getItem(optKey)) || {}) }; } catch { return { category: '', services: '', seeds: '', country: '', language: 'en' }; } }); // what to look for: business type, services, seed keywords, country, language
  const setOpts = (patch) => setOptsState(o => { const n = { ...o, ...patch }; try { localStorage.setItem(optKey, JSON.stringify(n)); } catch { /* not remembered */ } return n; });
  const listOf = (t) => [...new Set(String(t || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean))];
  const foundKey = `gz-found-${b.id}`;
  const [found, setFoundState] = useState(() => { try { return JSON.parse(sessionStorage.getItem(foundKey)) || []; } catch { return []; } }); // what the last searches showed: kept here only, saved when one is chosen
  const setFound = (list) => { setFoundState(list); try { sessionStorage.setItem(foundKey, JSON.stringify(list)); } catch { /* storage full or blocked: the list stays on screen */ } };
  const addFound = (list) => setFound([...(list || []), ...found.filter(o => !(list || []).some(n => (n.place_id && n.place_id === o.place_id) || (n.website && n.website === o.website)))]);
  // Google Maps finder: registers the competitors that have a website. Nothing about their sites is audited.
  const findOnMaps = () => runMaps('maps', async () => {
    const type = opts.category.trim() || b.primaryCategory || (state?.defaults?.keywords?.[0] || '').split(' in ')[0] || 'business';
    const where = place || [b.area, b.city].filter(Boolean).join(', ') || state?.defaults?.location || '';
    const r = await api('/competitors', { method: 'POST', body: { business_type: type, location: where, business_id: b.id, top_n: 15, services: listOf(opts.services).slice(0, 3), country: opts.country || undefined, language: opts.language || undefined, radius_km: Number(radiusKm) || undefined } });
    addFound(r.competitors);
    const sm = r.summary || { found: r.count || 0, added: [], added_count: 0, already: 0 };
    setLastFind({ n: 0, at: new Date().toISOString(), ...sm });
    toast(sm.found ? `Google Maps showed ${sm.found}. Nothing is saved: tick the ones you want to keep.` : 'No competitors found for this search.');
    return r;
  });

  // Service-wise search: the businesses Google Maps shows for one service (typed here) in the chosen place and distance, added to the same list.
  const [svc, setSvc] = useState('');
  const [svcOpen, setSvcOpen] = useState(false);
  const [svcAt, setSvcAt] = useState(-1);
  // Suggestions: the project's own services and the services typed in the discovery options, narrowed to what is being typed (at most 8).
  const svcOptions = [...(b.services || []).map(s => s?.name), ...listOf(opts.services)].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i)
    .filter(v => !svc.trim() || (v.toLowerCase().includes(svc.trim().toLowerCase()) && v.toLowerCase() !== svc.trim().toLowerCase())).slice(0, 8);
  // "Find competitors" does it all: the Maps competitors for the service in this place, then the Google research (keywords, visibility, page 1) for the same search and place.
  const findCompetitors = async () => {
    const q = svc.trim();
    if (q.length < 2) return;
    await findForService();
    if (state?.setup?.google_results) await later().start([q], place || later().defaults.location);
  };
  const findForService = () => runMaps('maps', async () => {
    const q = svc.trim();
    if (q.length < 2) return null;
    const where = place || [b.area, b.city].filter(Boolean).join(', ') || state?.defaults?.location || '';
    const r = await api('/competitors', { method: 'POST', body: { business_type: q, location: where, business_id: b.id, top_n: 20, country: opts.country || undefined, language: opts.language || undefined, radius_km: Number(radiusKm) || undefined } });
    addFound(r.competitors);
    const sm = r.summary || { found: r.count || 0, added: [], added_count: 0, already: 0 };
    setLastFind({ n: 0, at: new Date().toISOString(), ...sm });
    toast(sm.found ? `Google Maps showed ${sm.found} for "${q}". Nothing is saved: tick the ones you want to keep.` : `No businesses found for "${q}" in this area. Try a broader service name or a wider distance.`);
    return r;
  });

  // Choosing another place or distance, or changing what is asked for (category, services, country, language), finds the competitors again by itself once you stop changing it: nothing to press.
  const [lastFind, setLastFind] = useState(null); // {n, at}
  const findKey = useRef(null);
  const findRef = useRef(null);
  findRef.current = findOnMaps;
  const optKeyNow = `${place}|${radiusKm}|${opts.category.trim()}|${opts.services.trim()}|${opts.country}|${opts.language}`;
  const [pendingApply, setPendingApply] = useState(false);
  useEffect(() => {
    if (findKey.current === null) { findKey.current = optKeyNow; return undefined; }
    if (findKey.current === optKeyNow) { setPendingApply(false); return undefined; }
    setPendingApply(true);
    const t = setTimeout(() => { findKey.current = optKeyNow; setPendingApply(false); findRef.current?.().catch(() => { }); }, 1300);
    return () => clearTimeout(t);
  }, [optKeyNow]);


  return {
    place, setPlace, radiusKm, setRadiusKm, opts, setOpts, listOf, found, addFound,
    svc, setSvc, svcOpen, setSvcOpen, svcAt, setSvcAt, svcOptions,
    findOnMaps, findCompetitors, findForService, lastFind, pendingApply,
  };
}
