import React, { useEffect, useState } from 'react';
import { Search, Plus, X, Play } from 'lucide-react';
import { Button, Field, inputCls, ErrorNote } from './SeoUi';
import PlacePicker from './PlacePicker';

import { MAX_KEYWORDS } from './competitorShared';

export function SetupForm({ b, defaults, onStart, busy, error, setupInfo, hasRun, monthlyLimit }) {
  const [keywords, setKeywords] = useState(defaults.keywords || []);
  const [draft, setDraft] = useState('');
  const [location, setLocation] = useState(defaults.location || '');
  useEffect(() => { setKeywords(defaults.keywords || []); setLocation(defaults.location || ''); }, [defaults.keywords, defaults.location]);
  const add = () => {
    const parts = draft.split(',').map(s => s.trim()).filter(s => s.length >= 2);
    if (!parts.length) return;
    setKeywords(k => [...new Set([...k, ...parts])].slice(0, MAX_KEYWORDS));
    setDraft('');
  };
  return (
    <div className="space-y-4">
      {setupInfo.maps_only && (
        <div className="text-13 text-sky-900 bg-sky-50 border border-sky-200 rounded px-4 py-3">Competitors are the businesses <b>Google Maps</b> shows for your keywords (Google Places API), with their ratings, reviews and a scan of their websites. Your own organic position is Google Search Console's figure. Google gives no data on other websites' rankings or listing sites, so those are not shown.</div>
      )}
      {!setupInfo.google_results && (
        <div className="text-13 text-amber-800 bg-amber-50 border border-amber-200 rounded px-4 py-3">
          Competitor research uses the Google Places API. Add <code className="">GOOGLE_PLACES_API_KEY</code> to the SEO backend's <code className="">.env</code> and restart it.
        </div>
      )}
      <Field label={`Keywords (${keywords.length}/${MAX_KEYWORDS})`} hint="The searches your customers type. Put the area in, as customers do.">
        <div className="flex flex-wrap gap-1.5 mb-2">
          {keywords.map(k => (
            <span key={k} className="inline-flex items-center gap-1 pl-2.5 pr-1 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-12.5">
              {k}<button type="button" onClick={() => setKeywords(ks => ks.filter(x => x !== k))} className="p-0.5 rounded-full hover:bg-indigo-100 cursor-pointer" aria-label={`Remove ${k}`}><X size={12} /></button>
            </span>
          ))}
          {!keywords.length && <span className="text-12.5 text-slate-500">Add at least one keyword.</span>}
        </div>
        <div className="flex gap-2">
          <input className={inputCls} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            placeholder={`e.g. ${b.primaryCategory ? `${b.primaryCategory.toLowerCase()} in ${b.area || b.city || 'your area'}` : 'dentist in Baner'}`} disabled={keywords.length >= MAX_KEYWORDS} />
          <Button icon={Plus} onClick={add} disabled={!draft.trim() || keywords.length >= MAX_KEYWORDS}>Add</Button>
        </div>
      </Field>
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
        <Field label="Search from" hint="Competitors are found for this place: search any place or click the map"><PlacePicker b={b} value={location} onChange={(v) => setLocation(v)} width={300} canSave={false} places={[{ name: defaults.location || [b.area, b.city].filter(Boolean).join(', ') || 'Project area', kind: 'project area' }, ...(b.target_areas || []).map(n => ({ name: n, kind: 'area' }))]} /></Field>
        <Button variant="primary" icon={Play} busy={busy} disabled={!keywords.length || !setupInfo.google_results || monthlyLimit?.used} onClick={() => onStart(keywords, location)}>{hasRun ? 'Run research again' : 'Research competitors'}</Button>
      </div>
      {monthlyLimit?.used ? (
        <p className="text-12 text-amber-700 bg-amber-50 border border-amber-200 rounded px-3 py-2">Competitor research has already been completed this month. Next refresh available from <b>{monthlyLimit.next_eligible}</b>.</p>
      ) : (
        <p className="text-11.5 text-slate-500">About a minute. Makes {keywords.length} Google Places request{keywords.length === 1 ? '' : 's'}. Competitors found on Google Maps are also registered for site audits.</p>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
