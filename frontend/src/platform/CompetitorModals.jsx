import React from 'react';
import { Link } from 'react-router-dom';
import { Search, MapPin, ExternalLink, AlertTriangle, Lightbulb, Link2, CheckCircle2, Layers, ArrowRight, HelpCircle, Sparkles, Download } from 'lucide-react';
import { Button, Modal } from './SeoUi';
import { fmt } from './seoApi';

import { downloadCsv, downloadFile } from './DataTable';
import { slugOf, today, csvBtn, baseSite, Pos, Stars, Chips, Label } from './competitorShared';
import { Tile } from './CompetitorViews';

export function ProfileModal({ c, r, onClose, onAudit, onCompare, auditMap }) {
  const p = c?.profile;
  const site = p?.site || {};
  const mine = r.you.site;
  const myServices = [...(mine?.services || [])].map(s => s.toLowerCase());
  const hasService = (s) => myServices.some(m => m.includes(s.toLowerCase()) || s.toLowerCase().includes(m));
  const a = auditMap[c?.reg?.id];
  return (
    <Modal open={Boolean(c)} onClose={onClose} width="max-w-5xl" title={c ? <span className="inline-flex items-center gap-2">{c.name}<span className="text-12 font-normal text-slate-500">{c.host}</span></span> : ''}
      footer={c && <>
        {c.website && <a href={c.website} target="_blank" rel="noreferrer" className="mr-auto inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline"><ExternalLink size={13} /> Visit site</a>}
        {p && <Button icon={Download} onClick={() => downloadFile(`competitor-profile-${slugOf(c.name)}-${today()}.md`, [`# Competitor profile: ${c.name}`, '', c.website || c.host || '', '', `- Google visibility: ${p.visibility}%`, `- Keywords on page 1: ${Object.keys(p.positions).length} of ${r.keywords.length}`, p.local ? `- Google Maps: best position #${p.local.best}, rating ${p.local.rating ?? 'n/a'} (${p.local.reviews ?? 0} reviews)` : '- Google Maps: not in the results', site.scanned ? `- Words per page: ${site.avg_words}` : '- Its site could not be read', '', '## Their strategy', '', ...p.strategy.map(x => `- ${x}`), '', '## Rankings', '', ...r.keywords.map(k => `- ${k}: ${p.positions[k] ? `#${p.positions[k]}` : 'not in the results'}`), '', '## Service pages', '', ...((site.services || []).length ? site.services.map(x => `- ${x}`) : ['- None found.']), '', '## Listed or linked on', '', ...(p.link_sources.length ? p.link_sources.map(x => `- ${baseSite(x.domain)}: ${x.url}`) : ['- None found.']), ''].join('\n'), 'text/markdown')}>Download profile</Button>}
      </>}>
      {c && !p && (() => {
        const m = c.maps || {}, g = c.reg || {};
        const rows = [
          ['Address', m.address || g.address], ['Phone', m.phoneNumber || m.phone || g.phone], ['Category', m.category],
          ['Google rating', (m.rating ?? g.rating) != null ? `★ ${m.rating ?? g.rating}${(m.reviews ?? g.reviews) != null ? ` (${m.reviews ?? g.reviews} reviews)` : ''}` : null],
          ['Google Maps rank', (g.maps_rank ?? m.rank) ? `#${g.maps_rank ?? m.rank}${(g.found_for ?? m.found_for) > 1 ? ` · shown for ${g.found_for ?? m.found_for} of your searches` : ''}` : null],
          ['Shown for', (g.found_by || m.found_by_all || []).join(', ') || null],
          ['Distance', m.distance_m != null ? (m.distance_m < 1000 ? `${m.distance_m} m` : `${(m.distance_m / 1000).toFixed(1)} km`) : null],
          ['Match to your business', m.relevance?.score != null ? `${m.relevance.score}/100 (${m.relevance.label_text || m.relevance.label})` : null],
        ].filter(r => r[1]);
        return (
          <div className="space-y-3">
            {rows.length ? <dl className="grid grid-cols-[170px_1fr] gap-x-4 gap-y-2 text-13">{rows.map(([k, v]) => <React.Fragment key={k}><dt className="text-slate-500">{k}</dt><dd className="text-slate-900 min-w-0 break-words">{v}</dd></React.Fragment>)}</dl> : <p className="text-13 text-slate-600">Google Maps gave no details for this business.</p>}
            <p className="text-12.5 text-slate-500">Ranking data (keywords it ranks for, visibility) comes from a research run, and this business was not in the last one. {c.reg ? 'Run the research again to include it.' : 'Tick it as a competitor, then run the research to include it.'}</p>
            {m.maps_link && <a href={m.maps_link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline"><MapPin size={13} /> Open on Google Maps</a>}
          </div>);
      })()}
      {c && p && (
        <div className="max-h-[68vh] overflow-y-auto pr-1">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mb-5">
            <Tile label="Google visibility" value={`${p.visibility}%`} sub={`${Object.keys(p.positions).length} of ${r.keywords.length} keywords on page 1`} />
            <Tile label="Maps" value={p.local ? `#${p.local.best}` : '—'} sub={p.local ? `${p.local.appearances} result list${p.local.appearances === 1 ? '' : 's'} · ${p.local.rating ?? '—'}★ (${fmt(p.local.reviews)})` : 'Not in Maps results'} />
            <Tile label="Words / page" value={site.scanned ? fmt(site.avg_words) : '—'} sub={mine?.scanned ? `you: ${fmt(mine.avg_words)}` : ''} />
            <Tile label="Blog · Schema" value={site.scanned ? `${site.blog ? 'Yes' : 'No'} · ${(site.schema || []).length}` : '—'} sub={mine?.scanned ? `you: ${mine.blog ? 'yes' : 'no'} · ${(mine.schema || []).length}` : ''} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="space-y-5">
              <div>
                <Label icon={Lightbulb}>Their strategy</Label>
                <ul className="space-y-1.5">{p.strategy.map((line, k) => <li key={k} className="flex gap-2 text-13 leading-relaxed text-slate-700"><CheckCircle2 size={14} className="text-indigo-500 mt-0.5 shrink-0" />{line}</li>)}</ul>
                {!site.scanned && <p className="mt-3 text-12.5 text-amber-700 flex items-center gap-1.5"><AlertTriangle size={13} /> Their site could not be read: {site.error || 'it did not load'}.</p>}
              </div>
              <div>
                <Label>Rankings</Label>
                <div className="flex flex-wrap gap-1.5">{r.keywords.map(k => <span key={k} className="inline-flex items-center gap-1.5 text-12 text-slate-700 bg-slate-50 border border-slate-200 rounded-lg pl-2 pr-1 py-0.5">{k}<Pos value={p.positions[k]} /></span>)}</div>
              </div>
            </div>
            <div className="space-y-5">
              {site.services?.length > 0 && (
                <div>
                  <Label icon={Layers}>Service pages {mine?.scanned && <span className="normal-case font-normal">(red = you have no page)</span>}</Label>
                  <div className="flex flex-wrap gap-1.5">{site.services.map(s => <span key={s} className={`px-2 py-0.5 rounded-md text-12 border ${mine?.scanned && !hasService(s) ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-slate-50 text-slate-700 border-slate-200'}`}>{s}</span>)}</div>
                </div>
              )}
              {site.location_pages?.length > 0 && <div><Label icon={MapPin}>Area pages</Label><Chips items={site.location_pages} /></div>}
              {p.link_sources.length > 0 && (
                <div>
                  <Label icon={Link2}>Listed / linked on</Label>
                  <div className="flex flex-wrap gap-1.5">{p.link_sources.map(s => <a key={s.domain} href={s.url} target="_blank" rel="noreferrer" className="px-2 py-0.5 rounded-md text-12 border bg-white text-slate-700 border-slate-200 hover:border-indigo-300 hover:text-indigo-700">{baseSite(s.domain)}</a>)}</div>
                </div>
              )}
              {p.backlinks && <p className="text-12.5 text-slate-600">Backlinks: <b>{fmt(p.backlinks.backlinks)}</b> from <b>{fmt(p.backlinks.referring_domains)}</b> sites.</p>}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function KeywordModal({ s, onClose }) {
  return (
    <Modal open={Boolean(s)} onClose={onClose} width="max-w-4xl" title={s ? `“${s.keyword}”` : ''}
      footer={s && csvBtn(() => downloadCsv(`google-results-${slugOf(s.keyword)}`, ['Source', 'Position', 'Title or business', 'Address', 'Rating', 'Reviews', 'You'], [...s.organic.map(o => ['Google', o.position, o.title || o.domain, o.url, '', '', o.mine ? 'yes' : 'no']), ...s.local.map(x => ['Google Maps', x.position, x.name, '', x.rating ?? '', x.reviews ?? '', x.mine ? 'yes' : 'no']), ...(s.questions || []).map(q => ['People also ask', '', q, '', '', '', ''])]))}>
      {s && (
        <div className="max-h-[68vh] overflow-y-auto pr-1 grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div>
            <Label>Google top 10</Label>
            <ol className="space-y-1.5">
              {s.organic.map(o => (
                <li key={`${o.position}-${o.url}`} className={`flex items-start gap-2 rounded-lg px-2 py-1.5 ${o.mine ? 'bg-emerald-50' : ''}`}>
                  <Pos value={o.position} />
                  <div className="min-w-0">
                    <a href={o.url} target="_blank" rel="noreferrer" className="block text-13 font-medium text-slate-900 hover:text-indigo-700 truncate">{o.title || o.domain}</a>
                    <span className="text-12 text-slate-500">{o.domain}{o.type === 'directory' ? ' · listing site' : ''}{o.mine ? ' · you' : ''}</span>
                  </div>
                </li>
              ))}
              {!s.organic.length && <li className="text-12.5 text-slate-500">No results.</li>}
            </ol>
          </div>
          <div>
            <Label>Google Maps</Label>
            <ol className="space-y-1.5">
              {s.local.slice(0, 10).map(p => (
                <li key={`${p.position}-${p.name}`} className={`flex items-center gap-2 rounded-lg px-2 py-1.5 ${p.mine ? 'bg-emerald-50' : ''}`}>
                  <Pos value={p.position} maps /><span className="flex-1 min-w-0 text-13 text-slate-900 truncate">{p.name}{p.mine ? ' (you)' : ''}</span><Stars rating={p.rating} reviews={p.reviews} />
                </li>
              ))}
              {!s.local.length && <li className="text-12.5 text-slate-500">No Maps results.</li>}
            </ol>
            {s.questions?.length > 0 && <div className="mt-5"><Label icon={HelpCircle}>People also ask</Label><ul className="space-y-1.5">{s.questions.map(q => <li key={q} className="text-13 text-slate-700 flex gap-2"><HelpCircle size={13} className="text-violet-500 mt-0.5 shrink-0" />{q}</li>)}</ul></div>}
          </div>
        </div>
      )}
    </Modal>
  );
}

export function IdeasModal({ open, r, onClose }) {
  return (
    <Modal open={open} onClose={onClose} width="max-w-3xl" title="Keyword ideas from the research"
      footer={<>{csvBtn(() => downloadCsv(`keyword-ideas-${slugOf(r.business?.name)}`, ['Type', 'Idea'], [...r.ideas.competitor_keywords.map(x => ['Keyword competitors target', x]), ...r.ideas.questions.map(x => ['Question people ask', x]), ...r.ideas.related.map(x => ['Related search', x])]))}<Link to="/keyword-management" className="inline-flex items-center gap-1.5 text-13 font-semibold text-indigo-700 hover:underline">Step 2: find keywords <ArrowRight size={14} /></Link></>}>
      <div className="max-h-[66vh] overflow-y-auto pr-1 space-y-5">
        <div><Label icon={Search}>Keywords competitors target</Label><Chips items={r.ideas.competitor_keywords} empty="None found." /></div>
        <div><Label icon={HelpCircle}>Questions people ask</Label>{r.ideas.questions.length ? <ul className="space-y-1.5">{r.ideas.questions.map(q => <li key={q} className="flex gap-2 text-13 text-slate-700"><HelpCircle size={14} className="text-violet-500 mt-0.5 shrink-0" />{q}</li>)}</ul> : <p className="text-13 text-slate-500">Google showed no questions for these searches.</p>}</div>
        <div><Label icon={Sparkles}>Related searches</Label><Chips items={r.ideas.related} empty="Google showed no related searches." /></div>
      </div>
    </Modal>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */
