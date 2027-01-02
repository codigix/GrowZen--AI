import React from 'react';
import { Search, Loader2, Settings2, Download } from 'lucide-react';
import { Button } from './SeoUi';
import { fmtDateTime } from './seoApi';
import PlacePicker from './PlacePicker';
import Select from '../components/Select';
import MorePanel from './MorePanel';
import { downloadFile } from './DataTable';
import { slugOf, today, researchMd, isRunning } from './competitorShared';

/** The card at the top of Find Competitors: what to search (a service and a place), the buttons the table puts here, and the More panel (last research and the discovery options). */
export function CompetitorSearchBar({ b, busy, current, defaults, findCompetitors, lastFind, mapsBusy, opts, findOnMaps, place, result, s, setActionsHost, setOpts, setPlace, setSettings, setSvc, setSvcAt, setSvcOpen, state, svc, svcAt, svcOpen, svcOptions, tab }) {
  return (
      <div className="rounded-xl bg-white ring-1 ring-slate-200 shadow-sm">
        <form onSubmit={e => { e.preventDefault(); findCompetitors(); }} className="flex flex-wrap items-center gap-2.5 border-b border-slate-100 px-4 py-2">
          <div className="relative min-w-0 flex-1 basis-72">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={svc} onChange={e => { setSvc(e.target.value); setSvcOpen(true); setSvcAt(-1); }} onFocus={() => setSvcOpen(true)} onBlur={() => setTimeout(() => setSvcOpen(false), 120)}
              onKeyDown={e => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setSvcOpen(true); setSvcAt(i => Math.min(svcOptions.length - 1, i + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setSvcAt(i => Math.max(-1, i - 1)); }
                else if (e.key === 'Enter' && svcOpen && svcAt >= 0 && svcOptions[svcAt]) { e.preventDefault(); setSvc(svcOptions[svcAt]); setSvcOpen(false); }
                else if (e.key === 'Escape') setSvcOpen(false);
              }}
              role="combobox" aria-expanded={svcOpen && svcOptions.length > 0} aria-controls="svc-suggest" aria-autocomplete="list" autoComplete="off"
              placeholder="Search a service to find its competitors, e.g. saree rental" aria-label="Service to find competitors for"
              className="h-10 w-full rounded-lg bg-white pl-9 pr-3 text-14 text-slate-900 ring-1 ring-inset ring-slate-300 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500" />
            {svcOpen && svcOptions.length > 0 && (
              <ul id="svc-suggest" role="listbox" className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg bg-white py-1 shadow-xl ring-1 ring-slate-200">
                {svcOptions.map((o, i) => (
                  <li key={o} role="option" aria-selected={i === svcAt}>
                    <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setSvc(o); setSvcOpen(false); }} onMouseEnter={() => setSvcAt(i)}
                      className={`flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left text-13.5 ${i === svcAt ? 'bg-indigo-50 text-indigo-800' : 'text-slate-700 hover:bg-slate-50'}`}><Search size={13} className="shrink-0 text-slate-400" /><span className="truncate">{o}</span></button>
                  </li>))}
              </ul>)}
          </div>
          <PlacePicker b={b} value={place} onChange={(v) => setPlace(v)} width={220} canSave={false} places={[{ name: state?.defaults?.location || [b.area, b.city].filter(Boolean).join(', ') || 'Project area', kind: 'project area' }, ...(b.target_areas || []).map(n => ({ name: n, kind: 'area' }))]} />
          <Button variant="primary" icon={Search} type="submit" busy={mapsBusy === 'maps' || busy === 'start' || isRunning(current)} disabled={svc.trim().length < 2 || isRunning(current)} title="Finds the businesses Google Maps shows for this service in the place chosen, then reads Google's results for the same search">Find competitors</Button>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2.5">
            {tab === 'competitors' && <div ref={setActionsHost} className="flex items-center gap-2" />}
            <MorePanel label="More" title="Research details and discovery options">
              <div className="space-y-5">
                <section className="rounded-xl ring-1 ring-slate-200 p-4">
                  <h3 className="text-15 font-semibold text-slate-900">Last research</h3>
                  {result ? <>
                    <p className="text-12.5 text-slate-500 mt-0.5">{fmtDateTime(result.analysed_at)} · {result.location || 'India'} · {result.keywords.length} keyword{result.keywords.length === 1 ? '' : 's'}</p>
                    <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
                      {[
                        ['Google visibility', s.keywords_ranked ? `${s.visibility}%` : '—', s.keywords_ranked ? `${s.keywords_ranked} of ${s.keywords_total} keywords shown` : 'Link Search Console to see it', s.keywords_ranked ? (s.visibility >= (s.leader?.visibility || 0) ? 'text-emerald-600' : 'text-amber-600') : 'text-slate-400'],
                        ['Maps visibility', `${s.local_visibility}%`, `In Maps for ${s.local_ranked} of ${s.keywords_total} searches`, 'text-slate-900'],
                        ['Competitors in this research', s.competitors, s.local_leader ? `Leader: ${s.local_leader.name}` : 'found', 'text-slate-900'],
                      ].map(([l, v, sub, cls]) => <div key={l} className="rounded-xl bg-slate-50 px-3.5 py-2.5 min-w-0"><div className="text-12 font-medium text-slate-500">{l}</div><div className={`text-22 font-bold tabular-nums leading-tight ${cls}`}>{v}</div><div className="text-12 text-slate-500 truncate" title={sub}>{sub}</div></div>)}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button size="sm" icon={Settings2} onClick={() => setSettings(true)}>Keywords & settings</Button>
                      <Button size="sm" icon={Download} onClick={() => downloadFile(`competitor-research-${slugOf(b.name)}-${today()}.md`, researchMd(result), 'text/markdown')}>Download the report</Button>
                    </div>
                  </> : <p className="text-13 text-slate-600 mt-1">No research has been run yet. Press “Research this place” to find who outranks you on Google and Maps, then see their keywords and the gap.</p>}
                </section>
                <section className="rounded-xl ring-1 ring-slate-200 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-15 font-semibold text-slate-900">Discovery options</h3>
                    <span className={`inline-flex items-center gap-1.5 text-12 rounded-full px-2.5 py-0.5 ${mapsBusy === 'maps' ? 'bg-indigo-50 text-indigo-700' : lastFind ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`} aria-live="polite">
                      {mapsBusy === 'maps' ? <><Loader2 size={12} className="animate-spin" />Searching…</> : lastFind ? (lastFind.found ? `${lastFind.found} found, none saved` : 'None found') : 'Not searched yet'}
                    </span>
                  </div>
                  {lastFind && mapsBusy !== 'maps' && (lastFind.found > 0
                    ? <div role="status" className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-13 text-emerald-800 ring-1 ring-emerald-200"><b>{lastFind.found} found.</b> Only the ones you tick are saved.{lastFind.already ? ` ${lastFind.already} already in your list.` : ''}</div>
                    : lastFind.found
                      ? <div role="status" className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-13 text-amber-800 ring-1 ring-amber-200"><b>No new competitors.</b> Google Maps returned {lastFind.found}, and {lastFind.already ? `${lastFind.already} ${lastFind.already === 1 ? 'is' : 'are'} already in your list` : 'none could be added'}{lastFind.skipped ? `; ${lastFind.skipped} left out (no website, or not a competitor)` : ''}. Try another category, service or a wider distance.</div>
                      : <div role="status" className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-13 text-rose-800 ring-1 ring-rose-200"><b>No competitors found.</b> Google Maps returned nothing for this category and place. Try a broader category, another place or a wider distance.</div>)}
                  <p className="text-12.5 text-slate-500 mt-0.5">What Google Maps is asked for and from where. Nothing is searched until you press the button below. The seed keywords are used when you run the research.</p>
                  <div className="mt-3 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
                    <label className="block text-12.5 text-slate-600">Business category<input value={opts.category} onChange={e => setOpts({ category: e.target.value })} placeholder={b.primaryCategory || 'e.g. clothing rental'} className="mt-1 h-9 w-full rounded-lg ring-1 ring-inset ring-slate-300 px-2.5 text-13" /><span className="text-11.5 text-slate-400">What Google Maps is asked for. Empty = the project's category.</span></label>
                    <label className="block text-12.5 text-slate-600">Primary services (up to 3, comma separated)<input value={opts.services} onChange={e => setOpts({ services: e.target.value })} placeholder="e.g. saree rental, lehenga rental" className="mt-1 h-9 w-full rounded-lg ring-1 ring-inset ring-slate-300 px-2.5 text-13" /><span className="text-11.5 text-slate-400">Each one is searched too: one extra Google request each.</span></label>
                    <label className="block text-12.5 text-slate-600">Seed keywords for the research run<input value={opts.seeds} onChange={e => setOpts({ seeds: e.target.value })} placeholder={(defaults.keywords || []).slice(0, 2).join(', ') || 'comma separated'} className="mt-1 h-9 w-full rounded-lg ring-1 ring-inset ring-slate-300 px-2.5 text-13" /><span className="text-11.5 text-slate-400">Empty = the project's keywords.</span></label>
                    <label className="block text-12.5 text-slate-600">Country
                      <Select value={opts.country} onChange={e => setOpts({ country: e.target.value })} aria-label="Country" className="mt-1 h-9 w-full rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2.5 text-13 text-left"><option value="">Project's country</option>{Object.entries({ IN: 'India', US: 'United States', GB: 'United Kingdom', CA: 'Canada', AU: 'Australia', AE: 'United Arab Emirates', DE: 'Germany', FR: 'France', SG: 'Singapore' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
                    <label className="block text-12.5 text-slate-600">Language of the Google results
                      <Select value={opts.language} onChange={e => setOpts({ language: e.target.value })} aria-label="Language" className="mt-1 h-9 w-full rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2.5 text-13 text-left">{Object.entries({ en: 'English', hi: 'Hindi', mr: 'Marathi', gu: 'Gujarati', ta: 'Tamil', te: 'Telugu', bn: 'Bengali', es: 'Spanish', fr: 'French', de: 'German', ar: 'Arabic' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></label>
                  </div>
                  <div className="mt-3"><Button size="sm" icon={Search} busy={mapsBusy === 'maps'} onClick={() => findOnMaps().catch(() => { })}>Search Google Maps</Button></div>
                  <p className="mt-2 text-11.5 text-slate-500">Distance (above) limits the Maps search to that circle. Maps discovery finds local businesses; whether one is a competitor for organic search is for you to judge: mark it Direct or Indirect in the table. Saved on this device for this project.</p>
                </section>
              </div>
            </MorePanel>
          </div>
        </form>
      </div>
  );
}
