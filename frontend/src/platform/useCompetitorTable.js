import { useEffect, useMemo, useState } from 'react';
import { api, cached } from './seoApi';
import { baseSite, cleanName, hostOf } from './competitorShared';

/** The competitor list of the Find Competitors page.
 *
 *  One row per competitor is made by the server (research + saved competitors + the distance and match for the place searched: backend competitors/table.py).
 *  The only thing added here is what a search just showed and nobody saved (`found`): it is held by the page and nowhere else.
 *  Row: { key, host, name, website, profile, maps, reg }   reg = the saved competitor; reg.selected !== false means it is chosen.
 *
 *  Returns the rows in the shapes the page needs: all, the ones near the place (chosen ones always stay), the pool shown by `scope`, and the chosen ones. */
export function useCompetitorTable({ b, state, place, doneRun, found, scope, radiusKm, skipRating = false }) {
  const where = place || state?.defaults?.location || '';
  const [tableData, setTableData] = useState(null);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const loaded = Boolean(state);

  useEffect(() => {
    if (!loaded) return undefined;
    let on = true;
    setBusy(true);
    // The rows come at once; the distance and match scores (slow the first time) follow and are filled in.
    const quickPath = `/businesses/${b.id}/competitor-table?rate=false&place=${encodeURIComponent(where)}`;
    const hit = cached(quickPath);
    if (hit) { setTableData(d => (d?.rating?.centre !== undefined ? d : hit)); }
    else api(quickPath, { timeout: 60000 })
      .then(r => { if (on) setTableData(d => (d?.rating?.centre !== undefined ? d : r)); })
      .catch(() => { if (on) setTableData(d => d || { rows: [], rating: { by_id: {} }, failed: true }); });
    // quiet: non-essential follow-up (ratings/distance); must not hold the global page overlay
    if (!skipRating) {
      api(`/businesses/${b.id}/competitor-table?place=${encodeURIComponent(where)}`, { timeout: 180000, quiet: true })
        .then(r => { if (on) setTableData(r); })
        .catch(() => { /* the quick rows stay */ })
        .finally(() => { if (on) setBusy(false); });
    } else {
      setBusy(false);
    }
    return () => { on = false; };
  }, [b.id, where, tick, doneRun, loaded, skipRating]);

  const rating = useMemo(() => ({ ...(tableData?.rating || { by_id: {} }), loading: busy }), [tableData, busy]);

  const tableRows = useMemo(() => {
    const base = tableData?.rows || [];
    const nameKey = (s) => cleanName(s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const rows = base.map(r => ({ ...r }));
    const byKey = new Map(rows.map(r => [r.key, r]));
    const byName = new Map(rows.map(r => [nameKey(r.name), r]));
    const added = [];
    for (const f of found) {
      const host = f.domain ? baseSite(f.domain) : hostOf(f.website) || `maps:${f.name}`;
      const e = { name: f.name, website: f.website || '', domain: f.domain || hostOf(f.website) || '', cid: f.place_id, address: f.address, phoneNumber: f.phone, rating: f.rating, reviews: f.reviews, maps_link: f.maps_link, distance_m: f.distance_m, lat: f.lat, lng: f.lng, category: f.category, rank: f.best_rank, found_for: f.appearances, found_by_all: f.found_by_all };
      const hit = byKey.get(host) || byName.get(nameKey(f.name));
      if (hit) { if (!hit.maps) hit.maps = e; continue; }
      const row = { key: host, host: /^maps:/.test(host) ? '' : host, name: cleanName(f.name), website: f.website || null, profile: null, maps: e, reg: null };
      byKey.set(host, row); byName.set(nameKey(row.name), row); added.push(row);
    }
    return added.length ? [...rows, ...added] : rows;
  }, [tableData, found]);

  const isChosenRow = (c) => Boolean(c.reg) && c.reg.selected !== false;
  const radius = Number(radiusKm) * 1000 || 5000; // the distance chosen next to the place
  const isNearRow = (c) => isChosenRow(c) || (c.maps ? (c.maps.distance_m == null || c.maps.distance_m <= radius) : false);
  const nearRows = useMemo(() => tableRows.filter(isNearRow), [tableRows, radius]); // eslint-disable-line react-hooks/exhaustive-deps
  const poolRows = scope === 'near' ? nearRows : tableRows;
  const chosenPool = useMemo(() => tableRows.filter(c => isChosenRow(c) && c.host), [tableRows]); // the tabs after Competitors use only the chosen ones

  return { tableData, rating, tableRows, isChosenRow, radius, nearRows, poolRows, chosenPool, refreshTable: () => setTick(t => t + 1) };
}
