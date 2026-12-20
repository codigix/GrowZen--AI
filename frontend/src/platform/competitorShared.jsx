import React from 'react';
import { Search, Star, Download } from 'lucide-react';
import { Button } from './SeoUi';
import { fmt } from './seoApi';



export const slugOf = (t) => String(t || 'project').toLowerCase().replace(/^https?:\/\//, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const today = () => new Date().toISOString().slice(0, 10);
export const csvBtn = (onClick, label = 'Export CSV') => <Button size="sm" icon={Download} onClick={onClick}>{label}</Button>;
/** The whole research as one readable document: what was found, who competes, where you stand and what to do. */
export function researchMd(r) {
  const s = r.summary || {};
  const list = (items) => (items && items.length ? items.map(x => `- ${x}`) : ['- None.']);
  return [`# Competitor research: ${r.business?.name || 'project'}`, '', `Researched ${r.analysed_at ? String(r.analysed_at).slice(0, 10) : today()} · ${r.location || ''} · ${r.keywords.length} keywords`, '',
    '## Where you stand', '', `- Google visibility: ${s.keywords_ranked ? `${s.visibility}%` : 'not available (link Search Console)'}`, `- Google Maps visibility: ${s.local_visibility}%`, `- Competitors found: ${s.competitors}`, '',
    '## What to do first', '', ...(r.actions.length ? r.actions.map((a, i) => `${i + 1}. **${a.title}** (${(PRIORITY[a.priority] || PRIORITY.low)[1]}): ${a.why}`) : ['No gaps found for these keywords.']), '',
    '## Keywords where competitors are on page 1 and you are not', '', ...(r.gaps.keywords.length ? r.gaps.keywords.map(g => `- ${g.keyword}: ${g.competitors.map(c => `${c.domain} (#${c.position})`).join(', ')}`) : ['None.']), '',
    '## Competitors on Google', '', ...(r.organic_competitors.length ? r.organic_competitors.map(d => `- ${d.domain}${d.type === 'directory' ? ' (listing site)' : ''}: ${d.visibility}% visibility, ${d.keywords_top10} keywords on page 1`) : ['None.']), '',
    '## Competitors on Google Maps', '', ...(r.local_competitors.length ? r.local_competitors.map(e => `- ${e.name}: ${e.visibility}% visibility, rating ${e.rating ?? 'n/a'} (${e.reviews ?? 0} reviews)${e.website ? `, ${e.website}` : ''}`) : ['None.']), '',
    '## Keywords researched', '', ...list(r.keywords), '',
    '## Keyword ideas', '', '### Keywords competitors target', ...list(r.ideas?.competitor_keywords), '', '### Questions people ask', ...list(r.ideas?.questions), '', '### Related searches', ...list(r.ideas?.related), ''].join('\n');
}

/**
 * Competitor research for the selected business, from live Google data, in one place: who ranks on Google
 * and in Google Maps for its keywords, each competitor's visibility, what they do on their sites, where
 * they are listed, the business's own gaps with a plan, and a website-vs-competitor audit (PageSpeed,
 * Lighthouse SEO, on-page content) per competitor. Tables hold the data; details open in modals.
 * Server: /businesses/{id}/competitor-research, /competitor-research/{run}, /competitors, /audit/competitors.
 */

export const MAX_KEYWORDS = 10;
export const isRunning = (r) => r && (r.status === 'queued' || r.status === 'running');
export const running = (s) => s === 'queued' || s === 'running';
export const baseSite = (d) => String(d || '').replace(/^(www|in|en|m)\./, '');
/** The business's own name from a Maps title full of keywords: "Name | Best Digital Marketing" and "Name - Digital Marketing Agency" become "Name". */
export const cleanName = (s) => { const n = String(s || '').trim(); const first = n.split(/\s*[|\u2022\u00b7\ufffd]\s*|\s+[-\u2013\u2014]\s+/).map(x => x.trim().replace(/^[\s,.-]+|[\s,.-]+$/g, '')).find(Boolean); return (first && first.length >= 2 ? first : n).slice(0, 90); };
export const hostOf = (u) => { if (!u) return ''; try { return baseSite(new URL(/^https?:\/\//.test(u) ? u : `https://${u}`).hostname); } catch (e) { return ''; } };
export const PRIORITY = { high: ['red', 'Do first'], medium: ['amber', 'Next'], low: ['gray', 'Later'] };

/** A Google position as a chip: the number is always shown, colour only backs it up. */
export const Pos = ({ value, maps }) => {
  if (!value) return <span className="inline-flex items-center justify-center w-9 h-6 rounded-md text-12 text-slate-400 bg-slate-50 border border-slate-200" title="Not in the results">—</span>;
  const cls = value <= 3 ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : value <= 10 ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-50 text-slate-600 border-slate-200';
  return <span className={`inline-flex items-center justify-center min-w-9 h-6 px-1.5 rounded-md text-12 font-bold tabular-nums border ${cls}`} title={`${maps ? 'Google Maps' : 'Google'} position ${value}`}>#{value}</span>;
};

export const Stars = ({ rating, reviews }) => (
  <span className="inline-flex items-center gap-1 text-12.5 text-slate-700 whitespace-nowrap">
    <Star size={12} className={rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'} />
    <b className="text-slate-900">{rating ? Number(rating).toFixed(1) : '—'}</b>
    {reviews != null && <span className="text-slate-500">({fmt(reviews)})</span>}
  </span>
);

export const Chips = ({ items, empty, tone = 'slate' }) => (
  items && items.length ? (
    <div className="flex flex-wrap gap-1.5">
      {items.map(k => <span key={k} className={`px-2.5 py-1 rounded-full text-12.5 border ${tone === 'rose' ? 'bg-rose-50 text-rose-800 border-rose-200' : 'bg-slate-100 text-slate-700 border-slate-200'}`}>{k}</span>)}
    </div>
  ) : <p className="text-13 text-slate-500">{empty}</p>
);

export const Label = ({ icon: Icon, children }) => <div className="text-12 font-semibold  tracking-wide text-slate-500 mb-2 flex items-center gap-1.5">{Icon && <Icon size={13} />}{children}</div>;

/** Horizontal visibility bars: one hue, the business itself picked out, value labelled on every bar. */
/** The three words used for competitors, defined once. Found = a search showed it (kept only in memory). Saved = in your list in the database. Chosen = a saved competitor you follow and compare against. */
export const WORDS = [
  ['Found', 'A search showed it. Nothing is stored until you save it.'],
  ['Saved', 'It is in your competitor list.'],
  ['Chosen', 'A saved competitor you ticked: it is followed in Competitor Watch and used for keywords.'],
];
export function Words() {
  return <p className="text-12 text-slate-500">{WORDS.map(([w, d], i) => <span key={w}>{i > 0 && ' · '}<b className="text-slate-700">{w}</b>: {d}</span>)}</p>;
}
