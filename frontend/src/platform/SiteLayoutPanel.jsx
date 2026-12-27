import React from 'react';

const pathOf = (u) => String(u || '').replace(/^https?:\/\/[^/]+/, '') || '/';
const KIND = { hero: 'Hero', cards: 'Cards', list: 'List', faq: 'FAQ', cta: 'Call to action', form: 'Form', media: 'Picture + text', text: 'Text', banner: 'Banner' };

/** The look and structure the autopilot read from the live site ("Learn the site's look and layout" step). Nothing here is changed on the site. */
export default function SiteLayoutPanel({ layout }) {
  if (!layout) return <div className="rounded-xl bg-white p-5 ring-1 ring-slate-200 text-13 text-slate-500">Nothing yet. The “Learn the site's look and layout” step reads the live pages after the audit: run the autopilot once.</div>;
  const t = layout.theme || {};
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <div className="flex flex-wrap items-baseline gap-x-4"><h3 className="text-15 font-semibold text-slate-900">Theme</h3><span className="text-12 text-slate-500">Read from {layout.pages_read} live pages on {new Date(layout.at).toLocaleDateString()}. Nothing is changed on the site.</span></div>
        <div className="mt-3 grid gap-4 md:grid-cols-3">
          <div><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Colours in use</div>
            <div className="mt-1.5 flex flex-wrap gap-2">{(t.colours || []).length ? t.colours.map(c => <span key={c.hex} className="inline-flex items-center gap-1.5 text-12 text-slate-700"><span className="h-4 w-4 rounded ring-1 ring-slate-300" style={{ background: c.hex }} />{c.hex}</span>) : <span className="text-13 text-slate-500">none found</span>}</div></div>
          <div><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Fonts</div><div className="mt-1.5 text-13 text-slate-800">{(t.fonts || []).join(', ') || 'none found'}</div></div>
          <div><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">Built with</div><div className="mt-1.5 text-13 text-slate-800">{t.framework || 'not recognised'}{t.tailwind ? ' · Tailwind classes' : ''}</div></div>
        </div>
      </div>
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-200">
        <h3 className="text-15 font-semibold text-slate-900">How the pages are built</h3>
        <ul className="mt-2 space-y-1 text-13 text-slate-700">
          {(layout.patterns || []).map(([sig, n]) => <li key={sig}><b>{n}</b> page{n !== 1 ? 's' : ''}: {sig.split(' > ').map(k => KIND[k] || k).join(' → ')}</li>)}
          {layout.cta_wording?.length > 0 && <li>Call-to-action wording: {layout.cta_wording.map(w => `“${w}”`).join(', ')}</li>}
          {layout.paragraph_words != null && <li>Average paragraph: {layout.paragraph_words} words</li>}
          {layout.nav?.length > 0 && <li>Menu: {layout.nav.join(' · ')}</li>}
        </ul>
        <p className="mt-2 text-12 text-slate-500">The steps that write text for the site read this, so added content follows the site's own style.</p>
      </div>
      <div className="rounded-xl bg-white ring-1 ring-slate-200">
        <div className="border-b border-slate-100 px-4 py-2.5 text-13 font-semibold text-slate-900">Sections most pages have, that these pages lack</div>
        {(layout.section_gaps || []).length === 0 ? <p className="px-4 py-3 text-13 text-emerald-700">Every page read has the sections most pages share.</p> : (
          <ul className="divide-y divide-slate-100">{layout.section_gaps.map(g => <li key={g.url} className="flex flex-wrap items-center gap-2 px-4 py-2 text-13"><span className="min-w-0 flex-1 truncate font-medium text-slate-900">{pathOf(g.url)}</span>{g.missing.map(k => <span key={k} className="rounded bg-amber-50 px-1.5 py-0.5 text-12 font-semibold text-amber-800">{KIND[k] || k}</span>)}</li>)}</ul>)}
      </div>
    </div>
  );
}
