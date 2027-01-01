import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Users, Loader2 } from 'lucide-react';
import { SeoShell, Card, Button, Drawer, Tabs, Modal, ErrorNote, useToast, useAction, Sk, SkTable, SkCard } from './SeoUi';
import { api, usePoll } from './seoApi';
import PaidServicesNotice from './PaidServicesNotice';
import MyCompetitors from './MyCompetitors';
import { AutoNotices, BacklinkTab, CompetitorsPanel, TopPagesTab, TrafficTab, recordMetrics, useAnalysis, useAutoAnalysis } from './CompetitorAnalysis';
import { CompetitorKeywordsTab, KeywordGapTab } from './CompetitorKeywordTabs';
import ResearchTab from './CompetitorResearch';
import CompetitorMaps from './CompetitorMaps';

import { isRunning, running, hostOf, Words } from './competitorShared';
import { Overview, KeywordsTab, MapsTab } from './CompetitorViews';
import { SetupForm } from './CompetitorSetup';
import { useCompetitorTable } from './useCompetitorTable';
import { useCompetitorDiscovery } from './useCompetitorDiscovery';
import { CompetitorSearchBar } from './CompetitorSearchBar';
import { ProfileModal, KeywordModal, IdeasModal } from './CompetitorModals';

function Research({ b }) {
  const [toast, toastNode] = useToast();
  const [busy, error, run] = useAction();
  const [mapsBusy, mapsError, runMaps] = useAction();
  const [addBusy, addError, runAdd] = useAction();
  const [state, setState] = useState(null); // { run, defaults, setup }
  const [loadError, setLoadError] = useState('');
  const [params] = useSearchParams();
  const [tab, setTab] = useState(() => (['competitors', 'gap', 'keywords', 'traffic', 'pages', 'backlinks', 'maps', 'research'].includes(params.get('tab')) ? params.get('tab') : ['overview', 'rankings'].includes(params.get('tab')) ? 'research' : 'competitors'));
  const [focus, setFocus] = useState({ host: '', band: '' }); // the competitor (and ranking band) a table cell sent you to
  const goTo = (t, host = '', band = '') => { setFocus({ host, band }); setTab(t); };
  const [settings, setSettings] = useState(false);
  const { place, setPlace, radiusKm, setRadiusKm, opts, setOpts, listOf, found, addFound, svc, setSvc, svcOpen, setSvcOpen, svcAt, setSvcAt, svcOptions, findOnMaps, findCompetitors, lastFind, pendingApply } = useCompetitorDiscovery({ b, state, runMaps, toast, later: () => ({ start, defaults }) });
  const [actionsHost, setActionsHost] = useState(null); // the top bar's slot for the table's own buttons (Bulk analyze, Add competitor)
  const [scope, setScope] = useState('near'); // the place searched: competitors from earlier searches in other places stay out of the list until "Any distance" is picked
  const [researchView, setResearchView] = useState('overview');
  const [detail, setDetail] = useState(null);
  const [serp, setSerp] = useState(null);
  const [ideas, setIdeas] = useState(false);
  const [compare, setCompare] = useState(null); // { competitor, loading, result, error }
  const [registered, setRegistered] = useState([]); // competitors registered for audits (Google Maps)
  const [auditMap, setAuditMap] = useState({}); // { [competitorId]: { id, status } }
  const [ourAudit, setOurAudit] = useState(null);
  const [strategy, setStrategy] = useState('mobile');
  const [comparing, setComparing] = useState(null);
  const [panel, setPanel] = useState(false); // the My competitors sidebar
  const [auditsLoaded, setAuditsLoaded] = useState(false);

  const load = async () => {
    try { setState(await api(`/businesses/${b.id}/competitor-research`)); setLoadError(''); } catch (e) { setLoadError(e.message); }
  };
  const loadRegistered = async () => {
    const list = await api(`/competitors?business_id=${b.id}`).catch(() => []);
    setRegistered(list);
    const hist = await api(`/audit/competitors?business_id=${b.id}&limit=200&slim=true`).catch(() => []);
    const by = {};
    for (const a of hist) if (a.competitor_id && !by[a.competitor_id]) by[a.competitor_id] = { id: a.id, status: a.status };
    for (const c of list) if (c.listing_done && !c.website && !by[c.id]) by[c.id] = { id: null, status: 'done', listing: true, score: c.listing_score };
    setAuditMap(m => ({ ...by, ...m }));
    setAuditsLoaded(true);
    refreshTable(); // a competitor was added, chosen or removed: the finished list is made again
    return list;
  };
  const loadOurAudit = async () => {
    if (!b.website) return;
    const [latest] = await api(`/website-audits?url=${encodeURIComponent(b.website)}&limit=1&slim=true`, { quiet: true }).catch(() => []);
    if (latest) setOurAudit({ id: latest.id, status: latest.status });
  };
  useEffect(() => { load(); loadRegistered(); loadOurAudit(); }, [b.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A finished research run saves every competitor it found, so the saved list is read again then (not only when the page opens).
  const doneRun = state?.run?.status === 'done' ? state.run.id : state?.last_done?.id;
  const prevDoneRun = useRef(undefined);
  useEffect(() => { if (prevDoneRun.current !== undefined && doneRun && doneRun !== prevDoneRun.current) loadRegistered(); prevDoneRun.current = doneRun; }, [doneRun]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = state?.run;
  usePoll(async () => {
    const r = await api(`/competitor-research/${current.id}`).catch(() => null);
    if (r) setState(s => ({ ...s, run: r }));
    if (r?.status === 'done') toast('Competitor research is ready.');
  }, isRunning(current), 2500);

  const pending = Object.entries(auditMap).filter(([, v]) => running(v.status) && v.id);
  usePoll(async () => {
    const ups = await Promise.all(pending.map(([cid, v]) => api(`/audit/competitors/${v.id}`).then(a => [cid, a]).catch(() => null)));
    setAuditMap(m => { const n = { ...m }; for (const u of ups) if (u) n[u[0]] = { id: u[1].id, status: u[1].status }; return n; });
  }, pending.length > 0, 2500);
  usePoll(async () => {
    const a = await api(`/website-audits/${ourAudit.id}`).catch(() => null);
    if (a) setOurAudit({ id: a.id, status: a.status });
  }, running(ourAudit?.status), 2500);

  const auditCompetitor = async (c) => {
    if (!c?.website) return;
    try {
      const [{ id, status }] = await api('/audit/competitors', { method: 'POST', body: { urls: [c.website], business_id: b.id, competitor_id: c.id, strategy } });
      setAuditMap(m => ({ ...m, [c.id]: { id, status } }));
    } catch (e) { setAuditMap(m => ({ ...m, [c.id]: { id: null, status: 'failed' } })); toast(`Audit failed: ${e.message}`); }
  };
  const auditOurSite = async () => {
    if (!b.website) return;
    try { const r = await api('/website-audits', { method: 'POST', body: { url: b.website, business_id: b.id, strategy } }); setOurAudit({ id: r.id, status: 'queued' }); } catch { /* shown when Compare fails */ }
  };

  const addManual = (url, name) => runAdd('add', async () => {
    const c = await api('/competitors/manual', { method: 'POST', body: { business_id: b.id, url, name } });
    await loadRegistered();
    toast(`${c.name} added as a competitor.`);
    return c;
  });

  // A competitor with no website: its Google Maps listing is read, scored, and the AI works out its services and keywords (one request, nothing to wait for)
  const auditListing = async (c) => {
    setAuditMap(m => ({ ...m, [c.id]: { id: null, status: 'running', listing: true } }));
    try {
      const r = await api(`/competitors/${c.id}/listing-audit`, { method: 'POST' });
      setAuditMap(m => ({ ...m, [c.id]: { id: null, status: 'done', listing: true, score: r.score } }));
      await loadRegistered();
    } catch (e) { setAuditMap(m => ({ ...m, [c.id]: { id: null, status: 'failed', listing: true } })); toast(`Could not read ${c.name}'s Google listing: ${e.message}`); }
  };
  // A chosen competitor with no website is read through its Google Maps / Business Profile listing by itself (once each): rating, reviews, phone, hours, and the services and keywords the AI finds in it
  const listingTried = useRef(new Set());
  useEffect(() => {
    for (const c of registered) {
      if (c.website || c.selected === false || c.listing_done || listingTried.current.has(c.id)) continue;
      listingTried.current.add(c.id);
      auditListing(c);
    }
  }, [registered.map(c => `${c.id}:${c.selected}:${c.listing_done}`).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps
  // A business found on Maps is saved through its Google listing: used when it has no website, and when the "website" is an Instagram or Google business page (the server refuses those as a competitor's own site).
  const foundOf = (m) => (m ? { address: m.address, phone: m.phone || m.phoneNumber, rating: m.rating, reviews: m.reviews, maps_link: m.maps_link, place_id: m.cid, lat: m.lat, lng: m.lng, maps_rank: m.rank, found_for: m.found_for, found_by: m.found_by_all } : undefined);
  const saveFromMaps = (m) => api('/competitors/maps', { method: 'POST', body: { business_id: b.id, name: m.name, address: m.address, cid: m.cid, phone: m.phone, rating: m.rating, reviews: m.reviews, found: foundOf(m) } });
  const notItsOwnSite = (e) => /social network or directory/i.test(e?.message || '');
  // A business found on Maps or in the Google results is saved as a competitor first (by its website, else through its Google listing); a saved one is used as it is.
  const ensureSaved = async (c) => {
    if (c?.id) { // an audited or compared business is a competitor you are working with: a saved one that was left unchosen is chosen now
      if (c.selected === false) {
        try { await api(`/competitors/${c.id}`, { method: 'PATCH', body: { selected: true } }); await loadRegistered(); } catch (e) { toast(e.message); }
      }
      return c;
    }
    const m = c?.maps || c;
    if (!m?.name) return null;
    let made;
    if (m.website) {
      try { made = await api('/competitors/manual', { method: 'POST', body: { business_id: b.id, url: m.website, name: m.name, found: foundOf(m) } }); }
      catch (e) { if (!(m.cid && notItsOwnSite(e))) throw e; made = await saveFromMaps(m); }
    } else made = await saveFromMaps(m);
    await loadRegistered();
    return made;
  };
  // Audit reads every source the competitor has: its website (speed and a crawl) and its Google listing. With no website, the listing alone.
  const auditRow = async (c) => {
    const name = (c?.maps || c)?.name;
    try {
      const made = await ensureSaved(c);
      if (!made) return;
      if (made.website) {
        await auditCompetitor(made);
        api(`/competitors/${made.id}/listing-audit`, { method: 'POST' }).then(loadRegistered).catch(() => { }); // its Google listing too, when Google has one
      } else await auditListing(made);
    } catch (e) { toast(`Could not audit ${name}: ${e.message}`); }
  };
  // The Maps competitors: audit your own site and each of them in one go, then compare every finished audit with yours at once.
  const [scorecard, setScorecard] = useState(null); // { loading, items, error }
  const auditAllMaps = () => {
    const sites = result?.local_competitors || [];
    if (b.website && (!ourAudit || ourAudit.status === 'failed')) auditOurSite();
    let n = 0;
    for (const e of sites) {
      const reg = registered.find(c => (e.website ? hostOf(c.website) === (e.domain || hostOf(e.website)) : (c.place_id && c.place_id === e.cid) || (!c.website && c.name === e.name)));
      if (reg && (running(auditMap[reg.id]?.status) || auditMap[reg.id]?.status === 'done')) continue;
      n += 1;
      auditRow(reg || e);
    }
    toast(n ? `Auditing ${b.website ? 'your site and ' : ''}${n} competitor${n === 1 ? '' : 's'}. Website audits take a few minutes; Google listings are read straight away.` : 'Every competitor is already audited or being audited.');
  };
  const compareAllMaps = async () => {
    const regs = (result?.local_competitors || []).map(e => registered.find(c => hostOf(c.website) === (e.domain || hostOf(e.website)))).filter(c => c && auditMap[c.id]?.status === 'done');
    if (!regs.length) return;
    setScorecard({ loading: true });
    try {
      const out = await api('/audit/competitors/compare', { method: 'POST', body: { business_id: b.id, competitor_ids: regs.map(c => c.id), strategy } });
      const items = (out.comparisons || []).filter(x => !x.error);
      setScorecard(items.length ? { items } : { error: 'Nothing to compare yet: audit your site and the competitors first.' });
    } catch (e) { setScorecard({ error: e.message }); }
  };

  // Choosing: a found competitor is used by nothing until it is chosen. One found only by the Google results (not saved yet) is saved as chosen.
  const chooseCompetitor = async (c, on) => {
    try {
      if (c.id) await api(`/competitors/${c.id}`, { method: 'PATCH', body: { selected: on } });
      else if (on && c.website) {
        try { await api('/competitors/manual', { method: 'POST', body: { business_id: b.id, url: c.website, name: c.name || '', found: foundOf(c.maps) } }); }
        catch (e) { if (!(c.maps && notItsOwnSite(e))) throw e; await saveFromMaps({ ...c.maps, name: c.maps.name || c.name }); } // its "website" is an Instagram or Google page: saved through its Google listing
      } else if (on) { // a business found on Google Maps that has no website: it is saved through its Google listing instead
        const m = c.maps || c;
        await saveFromMaps({ ...m, name: m.name || c.name || 'Competitor' });
      }
      await loadRegistered();
      toast(on ? `${c.name} chosen: Competitor Watch will follow it` : `${c.name} left out`);
    } catch (e) { toast(e.message); }
  };

  const removeCompetitor = async (c) => {
    try { await api(`/competitors/${c.id}`, { method: 'DELETE' }); await loadRegistered(); toast(`${c.name} removed`); } catch (e) { toast(`Could not remove it: ${e.message}`); }
  };

  const start = (keywords, location) => run('start', async () => {
    const r = await api(`/businesses/${b.id}/competitor-research`, { method: 'POST', body: { keywords, location: place || location, radius_km: Number(radiusKm) || undefined } });
    setState(s => ({ ...s, run: r }));
    setSettings(false);
    if (!registered.length) findOnMaps().catch(() => { }); // the first run also registers the Maps competitors for audits
  });

  // Compare reads what the competitor has and compares each source with yours: its website against yours, its Google listing against yours, or both.
  // Nothing has to be audited first: what is missing is read now (a Google listing takes seconds) or started (a website audit takes a few minutes).
  const doCompare = async (row) => {
    if (!row) return;
    setComparing(row.id ?? `new:${(row.maps || row).name}`);
    setCompare({ competitor: { name: (row.maps || row).name || row.name }, loading: true });
    const notes = [];
    let comp = row, result = null, listing = null, error = '';
    try {
      comp = await ensureSaved(row);
      if (!comp) throw new Error('This competitor has no name to look up.');
      setCompare({ competitor: comp, loading: true });
      try {
        listing = await api(`/competitors/${comp.id}/listing-compare`, { method: 'POST' });
        loadRegistered();
      } catch (e) { notes.push(comp.website ? 'Its Google listing could not be read, so only the websites are compared.' : `Its Google listing could not be read: ${e.message}`); }
      if (comp.website) {
        if (!b.website) notes.push('Your business has no website yet, so the websites cannot be compared. Your Google listing is compared instead.');
        else {
          const a = auditMap[comp.id];
          const mine = ourAudit?.status === 'done';
          if (a?.status === 'done' && mine) {
            try { const r = await api('/audit/competitors/compare', { method: 'POST', body: { business_id: b.id, competitor_ids: [comp.id], strategy } }); result = r.comparisons?.[0] || null; } catch (e) { notes.push(`The website comparison failed: ${e.message}`); }
            if (!result) notes.push('The website comparison has no data yet.');
          } else {
            if (!running(a?.status) && a?.status !== 'done') auditCompetitor(comp);
            if (!mine && !running(ourAudit?.status)) auditOurSite();
            notes.push('The websites are being audited now (a few minutes). Press Compare again when it finishes to add the website comparison.');
          }
        }
      }
      if (!result && !listing) error = 'There is no data to compare yet: ' + (comp.website ? 'its website audit is running and its Google listing could not be read.' : 'this business has no website and Google has no readable listing for it.');
    } catch (e) { error = e.message; }
    setCompare({ competitor: comp, result, listing, notes, error });
    setComparing(null);
  };

  // Opened from Competitor Watch with ?compare=domain: open that competitor's comparison straight away.
  const compareHost = (params.get('compare') || '').replace(/^www\./, '').toLowerCase();
  const compareDone = useRef('');
  useEffect(() => {
    if (!compareHost || compareDone.current === compareHost || !auditsLoaded) return;
    compareDone.current = compareHost;
    const c = registered.find(x => hostOf(x.website) === compareHost);
    if (!c) { toast(`${compareHost} is not saved as a competitor yet. Add it in the list on the right, then compare.`); return; }
    const a = auditMap[c.id];
    if (a?.status === 'done') { doCompare(c); return; }
    setTab('competitors');
    if (!a) auditCompetitor(c);
    toast(`${c.name}'s site is being audited first. When it finishes, press Compare on its row.`);
  }, [registered, auditsLoaded, compareHost]); // eslint-disable-line react-hooks/exhaustive-deps

  const mapsKit = { registered, auditMap, ourAudit, hasSite: Boolean(b.website), onAudit: auditRow, onAuditAll: auditAllMaps, onCompare: doCompare, comparing, scorecard, onScorecard: compareAllMaps };
  const chosenTotal = registered.filter(c => c.selected !== false).length;
  const result = current?.status === 'done' ? current.result : state?.last_done?.status === 'done' ? state.last_done.result : null;
  const defaults = useMemo(() => (current?.result?.keywords && !result ? { ...state?.defaults, keywords: current.result.keywords }
    : result ? { keywords: result.keywords, location: result.location || state?.defaults?.location } : state?.defaults || { keywords: [], location: '' }), [current, result, state?.defaults]);

  const needsTable = ['competitors', 'maps'].includes(tab) || !tableData;
  const needsRating = tab === 'competitors';
  const { tableData, rating, tableRows, isChosenRow, radius, nearRows, poolRows, chosenPool, refreshTable } = useCompetitorTable({ b, state, place, doneRun, found, scope, radiusKm, skipRating: !needsRating });
  const needsAnalysis = ['competitors', 'traffic', 'backlinks'].includes(tab);
  const live = useAnalysis(b, tableRows.map(c => c.host).filter(Boolean), { ready: tableData != null && needsAnalysis });
  const analysis = useMemo(() => { // what the request brought, else the figures kept on the competitor itself
    const metrics = { ...live.metrics };
    for (const c of tableRows) { const kept = recordMetrics(c.reg); if (c.host && kept && (!metrics[c.host] || metrics[c.host].status === 'pending')) metrics[c.host] = { ...(metrics[c.host] || {}), ...kept }; }
    return { ...live, metrics };
  }, [live, tableRows]);
  const statusOf = (c) => analysis.metrics[c.host]?.status || 'pending';
  // the competitors around the place that are not analyzed yet are analyzed by themselves
  const pendingHosts = chosenPool.filter(c => c.host && statusOf(c) !== 'analyzed').map(c => c.host); // only the chosen competitors are analyzed by themselves: the others cost nothing until chosen
  const auto = useAutoAnalysis(b, analysis, pendingHosts);

  if (!state) return loadError ? <ErrorNote>{loadError}</ErrorNote> : <div className="flex items-center justify-center gap-2 py-20 text-13 text-slate-500"><Loader2 size={16} className="animate-spin" />Loading competitor research…</div>;
  const p = current?.result?.progress;
  const s = result?.summary;

  return (
    <div className="space-y-3">
      {toastNode}


      {/* Two slim rows keep the table on the screen: what to search and run, then the numbers and the automatic analysis. The rest is under "More". */}
      <CompetitorSearchBar {...{ b, busy, current, defaults, findCompetitors, lastFind, mapsBusy, opts, pendingApply, place, result, s, setActionsHost, setOpts, setPlace, setSettings, setSvc, setSvcAt, setSvcOpen, state, svc, svcAt, svcOpen, svcOptions, tab }} />
      <AutoNotices auto={auto} />
      {current?.status === 'failed' && <ErrorNote>{current.error || 'The research failed.'}</ErrorNote>}

      <div className="grid gap-3 items-start">
        <div className="min-w-0 space-y-3">
          <PaidServicesNotice />
          {tab === 'competitors' && <Words />}
          {!result && !isRunning(current) && <Card title="Research your competitors" subtitle="Add the searches your customers type, then run it. The Maps competitors are registered for site audits at the same time."><SetupForm b={b} defaults={defaults} onStart={start} busy={busy === 'start'} error={error} setupInfo={state.setup} hasRun={false} /></Card>}

          {(result || registered.length > 0) && (
            <div className={isRunning(current) ? 'space-y-3 opacity-60 pointer-events-none select-none' : 'space-y-3'} aria-busy={isRunning(current)}>
              <div>
                <Tabs compact value={tab} onChange={(t) => goTo(t)} tabs={[
                  { id: 'competitors', label: 'Competitors', count: poolRows.length },
                  { id: 'gap', label: 'Keyword gap' },
                  { id: 'keywords', label: 'Competitor keywords' },
                  { id: 'traffic', label: 'Traffic comparison' },
                  { id: 'pages', label: 'Top pages' },
                  { id: 'backlinks', label: 'Backlink comparison' },
                  { id: 'maps', label: 'Google Maps', count: tableRows.filter(c => c.maps).length },
                  { id: 'research', label: 'Research' }
                ]} />
                {tab === 'competitors' && !tableData && <div className="flex items-center justify-center gap-2 bg-white py-14 text-13 text-slate-500 ring-1 ring-slate-200"><Loader2 size={16} className="animate-spin" />Loading your competitors…</div>}
                {tab === 'competitors' && tableData && <>
                  <CompetitorsPanel b={b} auto={auto} rating={rating} onListing={auditListing} rows={poolRows} scope={scope} setScope={setScope} nearCount={nearRows.length} allCount={tableRows.length} radius={radius} placeName={(result?.location || place || state?.defaults?.location || '').split(',')[0]}
                    isChosen={isChosenRow} metrics={analysis.metrics} reload={analysis.reload} onChoose={chooseCompetitor} onRemove={removeCompetitor} onAdd={addManual} onDetail={setDetail} onGo={goTo}
                    addBusy={addBusy === 'add'} addError={addError} onFindMaps={findOnMaps} findBusy={mapsBusy === 'maps'} actionsHost={actionsHost} />
                  <ErrorNote>{mapsError}</ErrorNote>
                </>}
                {['gap', 'keywords', 'traffic', 'pages', 'backlinks'].includes(tab) && (
                  <div className="space-y-3  bg-white p-3 ring-1 ring-slate-200">
                    {['gap', 'keywords', 'traffic', 'pages', 'backlinks'].includes(tab) && chosenPool.length > 0 && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-emerald-50 ring-1 ring-emerald-200 px-3 py-1 text-12 text-emerald-900" role="note">
                        <b>Only your {chosenPool.length} chosen competitor{chosenPool.length === 1 ? '' : 's'}:</b>
                        <span className="truncate">{chosenPool.map(c => c.host).join(', ')}</span>
                        <button type="button" onClick={() => goTo('competitors')} className="ml-auto font-semibold text-emerald-800 hover:underline cursor-pointer">Change the choice</button>
                      </div>
                    )}
                    {chosenPool.length > 0 && (() => {
                      const stuck = chosenPool.filter(c => ['retry', 'failed'].includes(statusOf(c)) && analysis.metrics[c.host]?.last_run?.error);
                      if (!stuck.length) return null;
                      const why = analysis.metrics[stuck[0].host].last_run.error;
                      const quota = /quota|rate limit|paused/i.test(why);
                      return <div role="alert" className="rounded-lg bg-amber-50 ring-1 ring-amber-200 px-3 py-2 text-13 text-amber-900"><b>{quota ? 'Reading is paused: ' : 'Could not read '}{stuck.length} of your {chosenPool.length} chosen competitors{quota ? '.' : ':'}</b> {quota ? 'The data provider (Apify) reported a quota or rate limit, so their keywords and authority are not read yet. ' : ''}<span className="text-amber-800">{why.split(';')[0].replace(/^(authority|keywords): /, '')}.</span> {quota ? 'It tries again by itself after the pause; check the Apify credit or limit if it stays like this.' : 'It is tried again by itself.'}</div>;
                    })()}
                    {['gap', 'keywords', 'traffic', 'pages', 'backlinks'].includes(tab) && chosenPool.length === 0 && (
                      <div className="rounded-xl bg-white ring-1 ring-slate-200 px-6 py-10 text-center">
                        <div className="mx-auto w-11 h-11 rounded-full bg-indigo-50 text-indigo-600 inline-flex items-center justify-center"><Users size={20} /></div>
                        <h3 className="mt-3 text-15 font-semibold text-slate-900">Please select a competitor first</h3>
                        <p className="mt-1 text-13 text-slate-600 max-w-md mx-auto">This tab shows the data of the competitors you have chosen. {tableRows.length ? 'Tick the checkbox of the competitors you want to compare yourself with on the Competitors tab.' : 'Find competitors first, then tick the ones you want.'}</p>
                        <div className="mt-4"><Button variant="primary" onClick={() => goTo('competitors')}>Go to Competitors</Button></div>
                      </div>
                    )}
                    {chosenPool.length > 0 && tab === 'gap' && <KeywordGapTab key={focus.host} b={b} focus={focus.host} />}
                    {chosenPool.length > 0 && tab === 'keywords' && <CompetitorKeywordsTab key={`${focus.host}|${focus.band}`} b={b} focus={focus.host} band={focus.band} />}
                    {chosenPool.length > 0 && tab === 'traffic' && <TrafficTab key={focus.host} b={b} rows={chosenPool} analysis={analysis} focus={focus.host} />}
                    {chosenPool.length > 0 && tab === 'pages' && <TopPagesTab key={focus.host} b={b} rows={chosenPool} focus={focus.host} />}
                    {chosenPool.length > 0 && tab === 'backlinks' && <BacklinkTab key={focus.host} rows={chosenPool} analysis={analysis} focus={focus.host} />}
                  </div>
                )}
                {tab === 'maps' && <CompetitorMaps key={b.id} b={b} rows={tableRows} legacy={result ? <MapsTab r={result} kit={null} /> : null} />}
                {tab === 'research' && <ResearchTab key={b.id} b={b} legacy={result ? (
                  <div className="space-y-3">
                    <div className="inline-flex rounded-lg ring-1 ring-inset ring-slate-300 overflow-hidden bg-white" role="group" aria-label="Research">{[['overview', 'Overview'], ['rankings', 'Rankings on your keywords']].map(([k, l]) => <button key={k} type="button" aria-pressed={researchView === k} onClick={() => setResearchView(k)} className={`h-9 px-3.5 text-13 font-medium cursor-pointer ${researchView === k ? 'bg-indigo-50 text-indigo-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>{l}</button>)}</div>
                    {researchView === 'overview' ? <Overview r={result} goto={(id) => (id === 'keywords' ? setResearchView('rankings') : setTab(id === 'competitors' ? 'competitors' : id))} /> : <KeywordsTab r={result} onKeyword={setSerp} onIdeas={() => setIdeas(true)} />}
                  </div>
                ) : null} />}
              </div>
            </div>
          )}
        </div>
        <Drawer open={panel} onClose={() => setPanel(false)} width="max-w-md" title="My competitors" subtitle="Choose 3 to 5 that really compete with you. Only the chosen ones are watched.">
          <MyCompetitors list={registered} auditMap={{}} onAdd={addManual} onFind={findOnMaps} onAudit={() => { }} onRemove={removeCompetitor} onChoose={chooseCompetitor} addBusy={addBusy} addError={addError} findBusy={mapsBusy} findError={mapsError} running={isRunning(current)} />
        </Drawer>
      </div>

      <Modal open={settings} onClose={() => setSettings(false)} width="max-w-2xl" title="Keywords & research settings">
        <SetupForm b={b} defaults={defaults} onStart={start} busy={busy === 'start' || isRunning(current)} error={error} setupInfo={state.setup} hasRun={Boolean(result)} />
      </Modal>
      {result && <ProfileModal c={detail} r={result} onClose={() => setDetail(null)} onAudit={() => { }} onCompare={() => { }} auditMap={{}} />}
      {result && <KeywordModal s={serp} onClose={() => setSerp(null)} />}
      {result && <IdeasModal open={ideas} r={result} onClose={() => setIdeas(false)} />}
    </div>
  );
}

export default function CompetitorFinderPage() {
  return (
    <SeoShell step="competitors" title="Competitors" subtitle="Who outranks you on Google and Maps, side by side with you, the keywords you are missing, and what to do about it: one research, one place">
      {(b) => <Research key={b.id} b={b} />}
    </SeoShell>
  );
}
