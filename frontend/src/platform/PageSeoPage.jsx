import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Sparkles, Save, Copy, Check, ExternalLink, Loader2, RefreshCw, Download, CheckCircle2, XCircle, AlertTriangle, Search } from 'lucide-react';
import { SeoShell, Card, Button, ErrorNote, useToast, inputCls } from './SeoUi';
import { api, useApi } from './seoApi';
import { downloadCsv } from './DataTable';

const T = [30, 62], D = [70, 160];  // the limits the autopilot uses: a page outside them is rewritten by it
const vol = (v) => (v == null ? 'not measured' : Number(v).toLocaleString('en-US'));
const inRange = (n, [lo, hi]) => n >= lo && n <= hi;
const cut = (s, n) => (s && s.length > n ? `${s.slice(0, n - 1)}…` : s || '');

/** The three things Google shows for a page. `soon` marks the preview of the planned text. */
function Snippet({ url, title, description, tag }) {
  return (
    <div className="rounded-lg bg-white px-4 py-3 ring-1 ring-slate-200">
      {tag && <div className="mb-1 text-11 font-semibold uppercase tracking-wide text-slate-500">{tag}</div>}
      <div className="truncate text-12 text-emerald-800">{url}</div>
      <div className="mt-0.5 text-[17px] leading-snug text-blue-700">{cut(title, 60) || <span className="text-red-600">No title</span>}</div>
      <div className="mt-0.5 text-13 leading-snug text-slate-600">{cut(description, 160) || <span className="text-red-600">No meta description: Google picks any text from the page</span>}</div>
    </div>
  );
}

// Titles and descriptions used by more than one checked page: set by the page list each time it renders.
let DUP = { t: new Map(), d: new Map() };
const norm = (x) => String(x || '').trim().toLowerCase().replace(/\s+/g, ' ');
const dupOf = (map, v) => { const k = norm(v); return k && (map.get(k) || 0) > 1 ? map.get(k) : 0; };
function checks(p) {
  const pk = p.plan?.primary;
  const pkw = typeof pk === 'string' ? pk : pk?.keyword || pk?.text || '';
  const kw = String(pkw).toLowerCase();
  return [
    { ok: p.status === 200, label: 'Page loads', value: `HTTP ${p.status || '?'}`, fix: 'Fix the page or redirect it (301) to the closest live page.' },
    { ok: !p.noindex, label: 'Can be indexed', value: p.noindex ? 'noindex is set' : 'Allowed', fix: 'Remove the noindex tag if this page should rank.' },
    { ok: !p.js_only, label: 'Text is in the HTML', value: p.js_only ? 'Empty without JavaScript' : 'Yes', fix: 'Server-render or pre-render the page so Google sees the title, headings and text without running JavaScript.' },
    { ok: inRange(p.title_length, T), label: 'Title length', value: p.title_length ? `${p.title_length} characters` : 'Missing', fix: 'Write a unique title of 30–62 characters with the main keyword near the start.' },
    { ok: inRange(p.description_length, D), label: 'Meta description', value: p.description_length ? `${p.description_length} characters` : 'Missing', fix: 'Write 70–160 characters with the keyword and a reason to click.' },
    { ok: !dupOf(DUP.t, p.title), label: 'Unique title', value: dupOf(DUP.t, p.title) ? `Same title on ${dupOf(DUP.t, p.title)} pages` : 'Unique', fix: 'Give every page its own title: two pages with one title compete with each other.' },
    { ok: !dupOf(DUP.d, p.description), label: 'Unique description', value: dupOf(DUP.d, p.description) ? `Same description on ${dupOf(DUP.d, p.description)} pages` : 'Unique', fix: 'Write a different description for each page.', soft: true },
    { ok: p.h1_count === 1, label: 'One H1', value: `${p.h1_count ?? 0} H1`, fix: 'Use exactly one H1 that says what the page is about.' },
    { ok: (p.h2_count || 0) > 0, label: 'Sub-headings (H2)', value: `${p.h2_count ?? 0} H2`, fix: 'Break the text into sections with H2 headings: they help readers, Google and AI answers.', soft: true },
    { ok: Boolean(p.lang), label: 'Language set', value: p.lang || 'Missing', fix: 'Add lang="en" (or your language) to the <html> tag.', soft: true },
    ...(kw ? [{ ok: norm(p.title).includes(kw), label: 'Main keyword in title', value: norm(p.title).includes(kw) ? `“${pkw}” is in the title` : `“${pkw}” is not in the title`, fix: 'Put the main keyword of the plan near the start of the title.', soft: true }] : []),
    { ok: Boolean(p.canonical), label: 'Canonical URL', value: p.canonical ? 'Set' : 'Not set', fix: 'Add <link rel="canonical"> pointing to this page.', soft: true },
    { ok: Boolean(p.og_title), label: 'Share tags (Open Graph title)', value: p.og_title ? 'Set' : 'Missing', fix: 'Add og:title, og:description and the Twitter card so links look right when shared.', soft: true },
    { ok: p.schema.length > 0, label: 'Structured data', value: p.schema.join(', ') || 'None', fix: 'Add schema (LocalBusiness, Product, Article…) that matches the page.', soft: true },
    { ok: p.og_image, label: 'Share image (Open Graph)', value: p.og_image ? 'Set' : 'Missing', fix: 'Add og:image so links look right on WhatsApp, Facebook and LinkedIn.', soft: true },
    { ok: !p.images_missing_alt, label: 'Image alt text', value: p.images_missing_alt ? `${p.images_missing_alt} images without` : 'All have alt text', fix: 'Describe each image in its alt attribute.', soft: true },
    { ok: p.viewport, label: 'Mobile viewport', value: p.viewport ? 'Set' : 'Missing', fix: 'Add <meta name="viewport" content="width=device-width, initial-scale=1">.' },
    { ok: (p.words || 0) >= 300, label: 'Content depth', value: `${p.words ?? 0} words`, fix: 'Add useful text: aim for 300+ words on pages that should rank.', soft: true },
  ];
}
const health = (p) => { const c = checks(p); return { bad: c.filter(x => !x.ok && !x.soft).length, warn: c.filter(x => !x.ok && x.soft).length }; };

function Mark({ ok, soft }) {
  return ok ? <CheckCircle2 size={15} className="shrink-0 text-emerald-600" /> : soft ? <AlertTriangle size={15} className="shrink-0 text-amber-600" /> : <XCircle size={15} className="shrink-0 text-red-600" />;
}

function Field({ label, value, onChange, rows, range }) {
  const [copied, setCopied] = useState(false);
  const n = (value || '').length;
  const copy = () => { navigator.clipboard?.writeText(value || ''); setCopied(true); setTimeout(() => setCopied(false), 1200); };
  return (
    <div>
      <div className="flex items-center justify-between"><span className="text-12.5 font-semibold text-slate-700">{label}</span>
        <button type="button" onClick={copy} className="inline-flex cursor-pointer items-center gap-1 text-11.5 font-medium text-indigo-600 hover:underline">{copied ? <Check size={12} /> : <Copy size={12} />}{copied ? 'Copied' : 'Copy'}</button></div>
      {rows ? <textarea rows={rows} value={value} onChange={e => onChange(e.target.value)} className={`${inputCls} !h-auto py-2`} /> : <input value={value} onChange={e => onChange(e.target.value)} className={inputCls} />}
      {range && <span className={`text-11.5 tabular-nums ${inRange(n, range) ? 'text-emerald-700' : 'text-amber-700'}`}>{n} characters · aim for {range[0]}–{range[1]}</span>}
    </div>
  );
}

const tone = (n) => (n >= 80 ? 'bg-emerald-100 text-emerald-800' : n >= 60 ? 'bg-amber-100 text-amber-800' : 'bg-red-100 text-red-800');
function ScoreChip({ n }) { return <span className={`inline-block min-w-[2.25rem] rounded-full px-2 py-0.5 text-center text-12 font-bold tabular-nums ${n == null ? 'bg-slate-100 text-slate-400' : tone(n)}`}>{n ?? '–'}</span>; }

/** How the title and description were chosen: the quality score now and proposed, why each decision was made, the other versions that were tried, and the page's history. */
function MetaInsight({ plan, set }) {
  const q = plan.quality;
  if (!q && !plan.history?.length) return null;
  const row = (label, x) => x && (
    <div className="flex flex-wrap items-center gap-2 text-13">
      <span className="w-24 font-semibold text-slate-700">{label}</span>
      <span className="text-slate-500">now</span><ScoreChip n={x.now} />
      <span className="text-slate-500">proposed</span><ScoreChip n={x.proposed} />
      <span className={`text-12 font-medium ${x.kept_current ? 'text-emerald-700' : 'text-indigo-700'}`}>{x.kept_current ? 'Your current text is as good or better, so it was kept.' : 'The proposal is clearly better.'}</span>
    </div>);
  return (
    <div className="space-y-3 rounded-lg bg-slate-50 p-3 ring-1 ring-slate-200">
      <div className="text-12.5 font-semibold uppercase tracking-wide text-slate-500">Quality check</div>
      {q && <div className="space-y-1.5">{row('Title', q.title)}{row('Description', q.description)}</div>}
      {plan.decisions?.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-12.5 text-slate-600">{plan.decisions.map(d => <li key={d}>{d}</li>)}</ul>}
      {plan.title_options?.length > 0 && (
        <details>
          <summary className="cursor-pointer text-13 font-semibold text-indigo-700">Other titles that were tried ({plan.title_options.length})</summary>
          <ul className="mt-2 divide-y divide-slate-200 rounded-lg bg-white ring-1 ring-slate-200">
            {plan.title_options.map(o => (
              <li key={o.text} className="flex flex-wrap items-center gap-2 px-3 py-2 text-13">
                <ScoreChip n={o.score} /><span className="min-w-0 flex-1 basis-64 font-medium text-slate-900">{o.text}</span>
                <span className="text-11.5 text-slate-400">{o.pixels}px</span>
                {o.notes?.[0] && <span className="basis-full text-12 text-amber-700 sm:basis-auto">{o.notes[0]}</span>}
                <button type="button" onClick={() => set('title', o.text)} className="rounded-md px-2 py-0.5 text-12 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50">Use this</button>
              </li>))}
          </ul>
        </details>)}
      {plan.description_options?.length > 0 && (
        <details>
          <summary className="cursor-pointer text-13 font-semibold text-indigo-700">Other descriptions that were tried ({plan.description_options.length})</summary>
          <ul className="mt-2 divide-y divide-slate-200 rounded-lg bg-white ring-1 ring-slate-200">
            {plan.description_options.map(o => (
              <li key={o.text} className="flex flex-wrap items-start gap-2 px-3 py-2 text-13">
                <ScoreChip n={o.score} /><span className="min-w-0 flex-1 basis-64 text-slate-800">{o.text}</span>
                <button type="button" onClick={() => set('description', o.text)} className="rounded-md px-2 py-0.5 text-12 font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50">Use this</button>
              </li>))}
          </ul>
        </details>)}
      {plan.history?.length > 0 && (
        <details>
          <summary className="cursor-pointer text-13 font-semibold text-slate-700">Earlier versions ({plan.history.length})</summary>
          <ul className="mt-2 space-y-1.5 text-12.5">
            {[...plan.history].reverse().map((h, i) => (
              <li key={i} className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200">
                <div className="flex flex-wrap items-center gap-2 text-11.5 text-slate-500"><span>{h.at ? new Date(h.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}</span><span>·</span><span>{h.source}</span>{h.score != null && <ScoreChip n={h.score} />}</div>
                <div className="font-medium text-slate-900">{h.title}</div>
                {h.description && <div className="text-slate-600">{h.description}</div>}
              </li>))}
          </ul>
        </details>)}
    </div>);
}

function Plan({ b, page, onSaved }) {
  const [toast, toastNode] = useToast();
  const [plan, setPlan] = useState(page.plan || null);
  const [focus, setFocus] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [dirty, setDirty] = useState(false);
  const set = (k, v) => { setPlan(p => ({ ...p, [k]: v })); setDirty(true); };
  const write = async () => {
    setBusy('write'); setError('');
    try { setPlan(await api(`/businesses/${b.id}/page-seo/suggest`, { method: 'POST', body: { url: page.url, focus }, timeout: 180000 })); setDirty(true); }
    catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const save = async (status) => {
    setBusy(status); setError('');
    try { await api(`/businesses/${b.id}/page-seo/plan`, { method: 'PUT', body: { url: page.url, plan, status } }); setDirty(false); toast(status === 'done' ? 'Marked as done' : 'Plan saved'); onSaved(); }
    catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  const keywords = plan ? [plan.primary, ...(plan.secondary || [])].filter(Boolean) : [];
  return (
    <Card title="SEO plan for this page" subtitle="Written by AI from the page's own text and your business profile. Edit anything, then save.">
      {toastNode}
      <div className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="min-w-[220px] flex-1"><span className="text-12.5 font-semibold text-slate-700">Keyword you want this page to win (optional)</span>
            <input className={inputCls} value={focus} onChange={e => setFocus(e.target.value)} placeholder="Empty: AI picks the best one from the page" /></label>
          <Button variant="primary" icon={busy === 'write' ? Loader2 : Sparkles} disabled={Boolean(busy)} onClick={write}>{plan ? 'Write it again' : 'Write SEO plan'}</Button>
        </div>
        <ErrorNote>{error}</ErrorNote>
        {!plan && !busy && <p className="text-13 text-slate-500">No plan yet. It takes up to a minute.</p>}
        {busy === 'write' && <p className="flex items-center gap-2 text-13 text-indigo-700"><Loader2 size={14} className="animate-spin" />Reading the page and writing the plan…</p>}
        {plan && (
          <>
            <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200">
              <table className="w-full text-13"><thead className="bg-slate-50 text-12 text-slate-500"><tr><th className="px-3 py-2 text-left font-semibold">Keywords for this page</th><th className="px-3 py-2 text-right font-semibold">Searches / month</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{keywords.map((k, i) => <tr key={k.keyword}><td className="px-3 py-1.5 font-medium text-slate-900">{k.keyword}{i === 0 && <span className="ml-2 rounded bg-indigo-50 px-1.5 text-11 font-semibold text-indigo-700">main</span>}</td><td className="px-3 py-1.5 text-right tabular-nums text-slate-700">{vol(k.volume)}</td></tr>)}</tbody></table>
            </div>
            {plan.volume_note && <p className="text-12 text-amber-700">{plan.volume_note}</p>}
            <Snippet tag="How it will look on Google" url={page.url} title={plan.title} description={plan.description} />
            <Field label="Title" value={plan.title || ''} onChange={v => set('title', v)} range={T} />
            <Field label="Meta description" value={plan.description || ''} onChange={v => set('description', v)} rows={3} range={D} />
            <Field label="H1 (main heading)" value={plan.h1 || ''} onChange={v => set('h1', v)} range={[10, 70]} />
            <MetaInsight plan={plan} set={set} />
            {plan.notes?.length > 0 && <div><div className="text-12.5 font-semibold text-slate-700">Also do on this page</div><ul className="mt-1 list-disc pl-5 text-13 text-slate-700">{plan.notes.map(n => <li key={n}>{n}</li>)}</ul></div>}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
              <Button variant="primary" icon={Save} busy={busy === 'draft'} disabled={Boolean(busy)} onClick={() => save('draft')}>Save plan</Button>
              <Button icon={Check} busy={busy === 'done'} disabled={Boolean(busy)} onClick={() => save('done')}>Save and mark as done</Button>
              {dirty && <span className="text-12.5 text-amber-700">Not saved yet</span>}
              {!dirty && page.plan_status && <span className="text-12.5 text-emerald-700">{page.plan_status === 'done' ? 'Done: put on the page' : 'Saved as a draft'}</span>}
            </div>
          </>
        )}
      </div>
    </Card>
  );
}

const ST = {
  ok: ['Found', 'text-emerald-700', CheckCircle2], partial: ['Fix', 'text-amber-600', AlertTriangle], missing: ['Missing', 'text-red-600', XCircle],
  optional: ['Optional', 'text-slate-400', XCircle], na: ['Not needed here', 'text-slate-300', XCircle],
};
const PR = { must: ['Must have', 'bg-red-50 text-red-700'], should: ['Recommended', 'bg-amber-50 text-amber-700'], opt: ['Optional', 'bg-slate-100 text-slate-500'], na: ['Not needed', 'bg-slate-100 text-slate-400'] };

function Fix({ text }) {
  const [c, setC] = useState(false);
  return <div className="mt-1.5 flex items-start gap-2 rounded-md bg-slate-900 px-2.5 py-1.5"><code className="min-w-0 flex-1 whitespace-pre-wrap break-all text-11.5 text-slate-100">{text}</code><button type="button" onClick={() => { navigator.clipboard?.writeText(text); setC(true); setTimeout(() => setC(false), 1200); }} className="shrink-0 cursor-pointer text-11.5 font-semibold text-indigo-300 hover:text-white">{c ? 'Copied' : 'Copy'}</button></div>;
}

function Tags({ b, page }) {
  const d = useApi(`/businesses/${b.id}/page-seo/tags?url=${encodeURIComponent(page.url)}&v=${page.plan_status || ''}${page.plan?.title ? page.plan.title.length : ''}`);
  const [g, setG] = useState('basic');
  const [show, setShow] = useState('todo');
  if (d.loading && !d.data) return <Card title="All SEO tags on this page"><p className="py-6 text-center text-13 text-slate-500">Reading the live page and working out what to add…</p></Card>;
  if (d.error && !d.data) return <Card title="All SEO tags on this page"><ErrorNote>{d.error}</ErrorNote></Card>;
  const groups = d.data.groups;
  const cur = groups.find(x => x.id === g) || groups[0];
  const items = show === 'todo' ? cur.items.filter(i => i.status === 'missing' || i.status === 'partial') : show === 'found' ? cur.items.filter(i => i.status === 'ok') : cur.items;
  const sc = d.data.score;
  return (
    <Card title="All SEO tags on this page" subtitle={`${sc.ok} of ${sc.of} tags this page needs are in place. Tags that do not apply to this page are marked Optional or Not needed and are not counted.`}>
      {d.data.empty_shell && <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-13 text-red-800 ring-1 ring-red-200">The HTML of this page is almost empty (the site draws it with JavaScript), so most tags show as missing. Paste the code from the "Code to paste" tab into the page's head so they are in the HTML.</p>}
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        {groups.map(x => <button key={x.id} type="button" onClick={() => setG(x.id)} className={`cursor-pointer rounded-full px-2.5 py-1 text-12.5 font-semibold ring-1 ${cur.id === x.id ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{x.title.split(' (')[0].replace(' meta tags', '').replace(' and indexing directives', '')} {x.todo ? <span className={`ml-0.5 rounded-full px-1.5 text-11 ${cur.id === x.id ? 'bg-white/25' : 'bg-red-100 text-red-700'}`}>{x.todo} to fix</span> : <span className="opacity-60">✓</span>}</button>)}
      </div>
      <div className="mb-2 flex items-center justify-between"><div className="text-12.5 font-semibold text-slate-700">{cur.title}</div>
        <div className="flex gap-1">{[['todo', 'To fix'], ['found', 'Found'], ['all', 'All']].map(([id, l]) => <button key={id} type="button" onClick={() => setShow(id)} className={`cursor-pointer rounded-md px-2 py-0.5 text-12 font-semibold ${show === id ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>)}</div></div>
      <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
        {items.map(i => { const [lab, tone, Icon] = ST[i.status] || ST.optional; const pr = PR[i.priority] || PR.opt; return (
          <li key={i.key} className="px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><Icon size={15} className={`shrink-0 ${tone}`} /><code className="text-12.5 font-semibold text-slate-900">{i.key}</code>
              <span className={`rounded px-1.5 py-0.5 text-11 font-semibold ${pr[1]}`}>{pr[0]}</span><span className={`text-12 font-semibold ${tone}`}>{lab}</span></div>
            {i.present && <div className="mt-1 break-all pl-6 text-13 text-slate-700">{i.value}</div>}
            {i.note && i.present && <div className="pl-6 text-12 text-amber-700">{i.note}</div>}
            <div className="pl-6 text-12.5 text-slate-500">{i.why}</div>
            {i.offenders?.length > 0 && <div className="pl-6 text-12 text-slate-500">For example: {i.offenders.map(o => <span key={o} className="mr-2 break-all text-slate-700">{o.replace(/^https?:\/\/[^/]+/, '')}</span>)}</div>}
            {i.fix && <div className="pl-6"><Fix text={i.fix} /></div>}
            {!i.fix && (i.status === 'missing' || i.status === 'partial') && <div className="pl-6 text-12.5 font-medium text-indigo-700">{i.key.startsWith('img ') ? 'Fix it on each image tag in your site or media library.' : 'Add it in your site\'s head or its SEO settings.'}</div>}
          </li>
        ); })}
        {!items.length && <li className="p-4 text-center text-13 text-slate-500">{show === 'todo' ? 'Nothing to fix in this group.' : 'Nothing to show.'}</li>}
      </ul>
    </Card>
  );
}

function HeadCode({ b, page }) {
  const d = useApi(`/businesses/${b.id}/page-seo/head?url=${encodeURIComponent(page.url)}&v=${page.plan_status || ''}${page.plan?.title ? page.plan.title.length : ''}`);
  const [copied, setCopied] = useState(false);
  const copy = () => { navigator.clipboard?.writeText(d.data.html); setCopied(true); setTimeout(() => setCopied(false), 1500); };
  const [making, setMaking] = useState(false);
  const download = async () => {
    setMaking(true);
    try { const r = await api(`/businesses/${b.id}/page-seo/share-image?url=${encodeURIComponent(page.url)}`, { raw: true, timeout: 60000 }); const blob = await r.blob(); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `share-${(page.path.replace(/\//g, '-').replace(/^-|-$/g, '') || 'home')}.jpg`; a.click(); URL.revokeObjectURL(a.href); }
    finally { setMaking(false); }
  };
  return (
    <Card title="Code to paste in this page's <head>" subtitle={d.data ? (d.data.from_plan ? 'Built from your saved SEO plan and your business details.' : 'Built from what the page has now. Write and save the SEO plan above to use the new title and description.') : ''}
      action={d.data && <Button size="sm" variant="primary" icon={copied ? Check : Copy} onClick={copy}>{copied ? 'Copied' : 'Copy all code'}</Button>}>
      {d.loading && !d.data ? <p className="py-6 text-center text-13 text-slate-500">Building the code…</p> : d.error && !d.data ? <ErrorNote>{d.error}</ErrorNote> : (
        <div className="space-y-3">
          {d.data.needs.length > 0 && <div className="rounded-lg bg-amber-50 px-3 py-2 text-13 text-amber-900 ring-1 ring-amber-200"><b>Still needed from you (not invented):</b><ul className="mt-0.5 list-disc pl-5">{d.data.needs.map(n => <li key={n}>{n}</li>)}</ul></div>}
          {d.data.image_made && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-indigo-50 px-3 py-2 text-13 text-indigo-900 ring-1 ring-indigo-200"><span className="min-w-0 flex-1">No usable share image was found for this page, so one is made from its heading and your business name (1200×630).</span><Button size="sm" variant="primary" icon={making ? Loader2 : Download} disabled={making} onClick={download}>Download share image</Button></div>}
          {!d.data.image_made && d.data.image_from && <p className="text-12.5 text-slate-600">Share image: <b>{d.data.image_from}</b>. <a className="text-blue-700 hover:underline break-all" href={d.data.image} target="_blank" rel="noreferrer">{d.data.image}</a></p>}
          <pre className="max-h-[420px] overflow-auto rounded-lg bg-slate-900 p-3 text-12 leading-relaxed text-slate-100 whitespace-pre-wrap break-all">{d.data.html}</pre>
          <p className="text-12.5 text-slate-500">Paste it inside the page's &lt;head&gt;, replacing the title, description, canonical, Open Graph and Twitter tags that are already there. Use this page's H1: <b className="text-slate-700">{d.data.h1 || '—'}</b></p>
        </div>
      )}
    </Card>
  );
}

const num = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
const SRC_TONE = { 'Google Search Console': 'bg-emerald-50 text-emerald-700', 'SEO plan': 'bg-indigo-50 text-indigo-700', 'Tracked for this page': 'bg-sky-50 text-sky-700', 'Words on the page': 'bg-slate-100 text-slate-600' };
const Used = ({ on, label, n }) => <span title={on ? `Used in the ${label}` : `Not in the ${label}`} className={`rounded px-1.5 py-0.5 text-11 font-semibold ${on ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'}`}>{label}{n != null ? ` ${n}×` : ''}</span>;

function Keywords({ b, page }) {
  const d = useApi(`/businesses/${b.id}/page-seo/keywords?url=${encodeURIComponent(page.url)}&v=${page.plan_status || ''}${page.plan?.title ? page.plan.title.length : ''}`);
  if (d.loading && !d.data) return <Card title="Keywords & visibility"><p className="py-6 text-center text-13 text-slate-500">Reading Search Console, your tracked keywords and the page…</p></Card>;
  if (d.error && !d.data) return <Card title="Keywords & visibility"><ErrorNote>{d.error}</ErrorNote></Card>;
  const { keywords: rows, gsc, ai } = d.data;
  const tile = (l, v, hint) => <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200" title={hint}><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{l}</div><div className="text-18 font-bold tabular-nums text-slate-900">{v}</div></div>;
  return (
    <div className="space-y-3">
      <Card title="Visibility of this page" subtitle="Where this page shows up: on Google, and in AI answers.">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {tile('Google clicks', gsc.totals ? num(gsc.totals.clicks) : 'not measured', `Last ${gsc.days || 90} days, Search Console`)}
          {tile('Google impressions', gsc.totals ? num(gsc.totals.impressions) : 'not measured', `Last ${gsc.days || 90} days, Search Console`)}
          {tile('Searches it appears for', gsc.state === 'ok' ? gsc.queries : 'not measured')}
          {tile('Cited in AI answers', ai.checked_prompts ? `${ai.cited_times}` : 'not checked', ai.checked_prompts ? `Out of the saved AI answers for ${ai.checked_prompts} prompts` : 'Add AI prompts in AI visibility to measure this')}
        </div>
        {gsc.state !== 'ok' && <p className="mt-2 text-12.5 text-amber-700">{gsc.state === 'not_connected' ? `Search Console is not connected for this site, so Google clicks and impressions are not measured. ${gsc.message || ''}` : gsc.state === 'no_website' ? 'Add the project website first.' : `Search Console could not be read: ${gsc.message || ''}`}</p>}
        {gsc.state === 'ok' && !gsc.queries && <p className="mt-2 text-12.5 text-slate-500">Google has not shown this page for any search in the last {gsc.days} days.</p>}
        {ai.engines?.length > 0 && <p className="mt-2 text-12.5 text-slate-600">Cited by: <b>{ai.engines.join(', ')}</b>{ai.prompts.length ? <> · for: {ai.prompts.map(p => p.prompt).filter(Boolean).slice(0, 4).join(' · ')}</> : null}</p>}
      </Card>
      <Card title="Most important keywords for this page" subtitle="Ranked by what Google really shows this page for, then your plan and tracked keywords. Check each one is used in the title, description, H1 and text.">
        {rows.length ? (
          <div className="overflow-x-auto rounded-lg ring-1 ring-slate-200"><table className="w-full text-13">
            <thead className="bg-slate-50 text-12 text-slate-500"><tr><th className="px-3 py-2 text-left font-semibold">Keyword</th><th className="px-3 py-2 text-left font-semibold">From</th><th className="px-3 py-2 text-right font-semibold">Searches / month</th><th className="px-3 py-2 text-right font-semibold">Clicks</th><th className="px-3 py-2 text-right font-semibold">Impressions</th><th className="px-3 py-2 text-right font-semibold">Position</th><th className="px-3 py-2 text-left font-semibold">Used in</th></tr></thead>
            <tbody className="divide-y divide-slate-100">{rows.map(r => (
              <tr key={r.keyword}><td className="px-3 py-1.5 font-medium text-slate-900">{r.keyword}</td>
                <td className="px-3 py-1.5"><span className="flex flex-wrap gap-1">{r.sources.map(x => <span key={x} className={`rounded px-1.5 py-0.5 text-11 font-semibold ${SRC_TONE[x] || 'bg-slate-100 text-slate-600'}`}>{x}</span>)}</span></td>
                <td className="px-3 py-1.5 text-right tabular-nums text-slate-700">{r.volume == null ? <span className="text-slate-400">not measured</span> : num(r.volume)}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">{num(r.clicks)}</td><td className="px-3 py-1.5 text-right tabular-nums">{num(r.impressions)}</td><td className="px-3 py-1.5 text-right tabular-nums">{r.position ?? '—'}</td>
                <td className="px-3 py-1.5"><span className="flex flex-wrap gap-1"><Used on={r.used.title} label="Title" /><Used on={r.used.description} label="Description" /><Used on={r.used.h1} label="H1" /><Used on={r.used.body > 0} label="Text" n={r.used.body} /></span></td></tr>
            ))}</tbody></table></div>
        ) : <p className="py-6 text-center text-13 text-slate-500">No keywords yet. Write the SEO plan for this page, or connect Search Console.</p>}
      </Card>
    </div>
  );
}

function Score({ label, hint, s }) {
  const tone = s.score >= 75 ? 'text-emerald-700' : s.score >= 50 ? 'text-amber-600' : 'text-red-600';
  return <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200" title={hint}><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{label}</div><div className={`text-22 font-bold tabular-nums ${tone}`}>{s.score}<span className="text-13 font-semibold text-slate-400">/100</span></div><div className="text-12 text-slate-500">{s.passed} of {s.total} checks pass</div></div>;
}

function Checklist({ title, sub, s }) {
  return (
    <Card title={title} subtitle={sub}>
      <ul className="divide-y divide-slate-100">{[...s.checks].sort((x, y) => Number(x.passed ?? 0.5) - Number(y.passed ?? 0.5) || y.weight - x.weight).map(c => (
        <li key={c.key} className="flex items-start gap-2.5 py-2">{c.passed == null ? <AlertTriangle size={15} className="shrink-0 text-slate-300" /> : <Mark ok={c.passed} />}<div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-x-3 text-13"><span className="font-medium text-slate-900">{c.label}</span><span className="text-slate-600">{c.detail}</span></div>{c.passed === false && <div className="text-12.5 text-indigo-700">{c.fix}</div>}</div></li>
      ))}</ul>
    </Card>
  );
}

function Ready({ b, page }) {
  const d = useApi(`/businesses/${b.id}/page-seo/readiness?url=${encodeURIComponent(page.url)}`);
  if (d.loading && !d.data) return <Card title="AEO · GEO · SXO"><p className="flex items-center justify-center gap-2 py-8 text-13 text-slate-500"><Loader2 size={14} className="animate-spin" />Reading the live page{page.js_only ? ' in a browser (it needs JavaScript), this can take about half a minute' : ''}…</p></Card>;
  if (d.error && !d.data) return <Card title="AEO · GEO · SXO"><ErrorNote>{d.error}</ErrorNote></Card>;
  const r = d.data;
  return (
    <div className="space-y-3">
      {r.note && <p className="rounded-lg bg-indigo-50 px-3 py-2 text-13 text-indigo-900 ring-1 ring-indigo-200">{r.note}</p>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Score label="SEO" hint="Search engine optimisation: tags, structure, technical" s={{ score: r.seo.score, passed: 0, total: 0 }} />
        <Score label="AEO" hint="Answer engine optimisation: can answer boxes and voice assistants quote this page?" s={r.aeo} />
        <Score label="GEO" hint="Generative engine optimisation: can ChatGPT, Gemini, Perplexity and Claude find, trust and cite this page?" s={r.geo} />
        <Score label="SXO" hint="Search experience optimisation: does a visitor who arrives get what they came for, fast, and know what to do next?" s={r.sxo} />
      </div>
      <Checklist title="AEO · Answer engine optimisation" sub="Be the answer in Google's answer boxes, voice search and AI Overviews." s={r.aeo} />
      <Checklist title="GEO · Generative engine optimisation" sub="Be found, trusted and cited by ChatGPT, Gemini, Perplexity and Claude." s={r.geo} />
      <Checklist title="SXO · Search experience optimisation" sub="Rank, then keep the visitor: speed, mobile, a clear next step, readable content." s={r.sxo} />
      {r.robots_ai?.length > 0 && <Card title="AI crawlers in robots.txt" subtitle="Whether each AI company's crawler is allowed to read your site."><div className="flex flex-wrap gap-2">{r.robots_ai.map(x => <span key={x.bot} className={`rounded-full px-2.5 py-1 text-12.5 font-semibold ring-1 ${x.allowed === false ? 'bg-red-50 text-red-700 ring-red-200' : x.allowed ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-50 text-slate-500 ring-slate-200'}`}>{x.bot}: {x.allowed === false ? 'blocked' : x.allowed ? 'allowed' : 'unknown'}</span>)}<span className={`rounded-full px-2.5 py-1 text-12.5 font-semibold ring-1 ${r.llms?.found ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-amber-50 text-amber-700 ring-amber-200'}`}>llms.txt: {r.llms?.found ? 'found' : 'missing'}</span></div></Card>}
    </div>
  );
}

const DETAIL_TABS = [['overview', 'Overview & checks'], ['keywords', 'Keywords & visibility'], ['ready', 'AEO · GEO · SXO'], ['plan', 'SEO plan'], ['code', 'Code to paste'], ['tags', 'All tags']];

function Detail({ b, page, onSaved, tab, setTab }) {
  const list = useMemo(() => checks(page), [page]);
  const h = health(page);
  return (
    <div className="space-y-3">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0"><h2 className="text-16 font-bold text-slate-900">{page.menu_label || page.path}</h2>
            <a href={page.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-12.5 text-blue-700 hover:underline">{page.url}<ExternalLink size={11} /></a></div>
          <span className={`rounded-full px-2.5 py-0.5 text-12 font-semibold ${page.primary ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-600'}`}>{page.primary ? 'Primary page' : 'Other page'}</span>
        </div>
        {page.js_only && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-13 text-red-800 ring-1 ring-red-200"><b>This page is an empty shell without JavaScript.</b> The title and description below are what the site sends first; Google may not see the real ones. A plan only helps once the site shows its meta tags in the HTML.</p>}
        <div className="mt-3"><Snippet tag="How it looks on Google now" url={page.url} title={page.title} description={page.description} /></div>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-13 sm:grid-cols-2">
          <div><dt className="inline text-slate-500">H1: </dt><dd className="inline text-slate-900">{page.h1 || <span className="text-red-600">Missing</span>}</dd></div>
          <div><dt className="inline text-slate-500">Canonical: </dt><dd className="inline text-slate-900 break-all">{page.canonical || <span className="text-amber-700">Not set</span>}</dd></div>
          <div><dt className="inline text-slate-500">Words the page uses most: </dt><dd className="inline text-slate-900">{page.found_keywords.join(', ') || '—'}</dd></div>
          <div><dt className="inline text-slate-500">Tracked keywords here: </dt><dd className="inline text-slate-900">{page.tracked.map(t => t.keyword).join(', ') || 'none'}</dd></div>
        </dl>
      </Card>
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-white p-1.5 ring-1 ring-slate-200" role="tablist">
        {DETAIL_TABS.map(([id, l]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`cursor-pointer rounded-lg px-3 py-1.5 text-13 font-semibold ${tab === id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}>
            {l}{id === 'overview' && (h.bad || h.warn) ? <span className={`ml-1.5 rounded-full px-1.5 text-11 ${tab === id ? 'bg-white/25' : h.bad ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-700'}`}>{h.bad || h.warn}</span> : null}
            {id === 'plan' && page.plan_status ? <span className={`ml-1.5 rounded-full px-1.5 text-11 ${tab === id ? 'bg-white/25' : 'bg-emerald-100 text-emerald-700'}`}>{page.plan_status === 'done' ? 'done' : 'draft'}</span> : null}
          </button>
        ))}
      </div>
      {tab === 'overview' && <Card title="Technical SEO checks" subtitle="Red must be fixed; amber is recommended.">
        <ul className="divide-y divide-slate-100">
          {list.map(c => (
            <li key={c.label} className="flex items-start gap-2.5 py-2"><Mark ok={c.ok} soft={c.soft} /><div className="min-w-0 flex-1"><div className="flex flex-wrap justify-between gap-x-3 text-13"><span className="font-medium text-slate-900">{c.label}</span><span className="text-slate-600">{c.value}</span></div>{!c.ok && <div className="text-12.5 text-slate-500">{c.fix}</div>}</div></li>
          ))}
        </ul>
      </Card>}
      {tab === 'keywords' && <Keywords key={`k${page.url}`} b={b} page={page} />}
      {tab === 'ready' && <Ready key={`r${page.url}`} b={b} page={page} />}
      {tab === 'plan' && <Plan key={page.url} b={b} page={page} onSaved={onSaved} />}
      {tab === 'code' && <HeadCode key={`h${page.url}`} b={b} page={page} />}
      {tab === 'tags' && <Tags key={`t${page.url}`} b={b} page={page} />}
    </div>
  );
}

function Row({ p, on, onClick }) {
  const h = p.checked === false ? { bad: 0, warn: 0, none: true } : health(p);
  return (
    <button type="button" onClick={onClick} className={`flex w-full cursor-pointer items-center gap-2 border-b border-slate-100 px-3 py-2.5 text-left last:border-0 ${on ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${h.none ? 'bg-slate-300' : h.bad ? 'bg-red-500' : h.warn ? 'bg-amber-400' : 'bg-emerald-500'}`} title={h.none ? 'Not checked yet: open it and press Check this page' : h.bad ? `${h.bad} to fix` : h.warn ? `${h.warn} recommended` : 'All checks pass'} />
      <span className="min-w-0 flex-1"><span className="block truncate text-13 font-semibold text-slate-900">{p.menu_label || p.path}</span><span className="block truncate text-11.5 text-slate-500">{p.path}</span></span>
      <span className={`shrink-0 rounded px-1.5 py-0.5 text-11 font-semibold ${p.plan_status === 'done' ? 'bg-emerald-50 text-emerald-700' : p.plan ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-100 text-slate-500'}`}>{p.plan_status === 'done' ? 'Done' : p.plan ? 'Draft' : 'No plan'}</span>
    </button>
  );
}

function Body({ b }) {
  const d = useApi(`/businesses/${b.id}/page-seo`);
  const [sp, setSp] = useSearchParams();
  const view = ['primary', 'other', 'all'].includes(sp.get('show')) ? sp.get('show') : 'all';
  const sel = sp.get('page');
  const tab = DETAIL_TABS.some(t => t[0] === sp.get('tab')) ? sp.get('tab') : 'overview';
  const put = (o) => setSp(p => { const n = new URLSearchParams(p); Object.entries(o).forEach(([k, v]) => (v ? n.set(k, v) : n.delete(k))); return n; }, { replace: true });
  const setView = (v) => put({ show: v === 'all' ? '' : v, page: '' });
  const setSel = (u) => put({ page: u });
  const setTab = (t) => put({ tab: t === 'overview' ? '' : t });
  const [q, setQ] = useState('');
  const [checked, setChecked] = useState({}); // pages read on request: url -> row
  const [checking, setChecking] = useState('');
  const [only, setOnly] = useState('');
  const [starting, setStarting] = useState(false);
  const crawling = Boolean(d.data?.crawling) || starting;
  useEffect(() => { if (!crawling) return undefined; const t = setInterval(() => { d.reload(true); setStarting(false); }, 8000); return () => clearInterval(t); }, [crawling]); // eslint-disable-line react-hooks/exhaustive-deps
  const crawlAll = async () => { setStarting(true); try { await api(`/businesses/${b.id}/seo/crawl-pages?pages=150`, { method: 'POST' }); } catch { setStarting(false); } };

  const all = (d.data?.pages || []).map(r => checked[r.url] || r);
  { const t = new Map(), de = new Map(); for (const r of all) { if (r.checked === false) continue; const a = norm(r.title), c = norm(r.description); if (a) t.set(a, (t.get(a) || 0) + 1); if (c) de.set(c, (de.get(c) || 0) + 1); } DUP = { t, d: de }; }
  const nPrimary = all.filter(r => r.primary).length;
  const rows = useMemo(() => {
    const base = view === 'primary' ? all.filter(r => r.primary) : view === 'other' ? all.filter(r => !r.primary) : all;
    const f = only === 'noplan' ? base.filter(r => !r.plan) : only === 'fix' ? base.filter(r => health(r).bad > 0) : base;
    const s = q.trim().toLowerCase();
    return s ? f.filter(r => `${r.path} ${r.title} ${r.description} ${r.h1} ${r.menu_label || ''}`.toLowerCase().includes(s)) : f;
  }, [all, view, q, only]);
  const checkOne = async (url) => { setChecking(url); try { const r = await api(`/businesses/${b.id}/page-seo/check?url=${encodeURIComponent(url)}`); setChecked(c => ({ ...c, [url]: r })); } finally { setChecking(''); } };
  const current = rows.find(r => r.url === sel) || all.find(r => r.url === sel) || rows[0] || null;

  if (d.loading && !d.data) return <Card><p className="py-10 text-center text-13 text-slate-500">Reading the pages…</p></Card>;
  if (d.error && !d.data) return <ErrorNote>{d.error}</ErrorNote>;
  if (!all.length) return <Card><div className="py-10 text-center text-13 text-slate-500">No pages have been crawled yet. Crawl the site: it reads the sitemap, then follows links, up to 150 pages.<div className="mt-3"><Button variant="primary" busy={crawling} onClick={crawlAll}>{crawling ? 'Crawling the site…' : 'Crawl every page now'}</Button></div></div></Card>;

  const planned = all.filter(r => r.plan).length;
  const done = all.filter(r => r.plan_status === 'done').length;
  const noMeta = all.filter(r => r.checked !== false && (!r.title || !r.description)).length;
  const jsOnly = all.filter(r => r.js_only).length;
  const headBad = all.filter(r => r.checked !== false && r.status === 200 && !r.noindex && (!inRange(r.title_length, T) || !inRange(r.description_length, D) || !r.canonical || !r.og_title || !r.og_image || !(r.schema || []).length)).length;
  const exportAll = () => downloadCsv('page-seo-plan', ['URL', 'Primary page', 'Current title', 'Current meta description', 'Current H1', 'Main keyword', 'Other keywords', 'New title', 'New meta description', 'New H1', 'Status'],
    all.map(r => [r.url, r.primary ? 'Yes' : 'No', r.title, r.description, r.h1, r.plan?.primary?.keyword || '', (r.plan?.secondary || []).map(k => k.keyword).join(', '), r.plan?.title || '', r.plan?.description || '', r.plan?.h1 || '', r.plan_status || '']));
  const tile = (label, value, tone = 'text-slate-900', hint) => <div className="rounded-lg bg-white px-3 py-2 ring-1 ring-slate-200" title={hint}><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{label}</div><div className={`text-20 font-bold tabular-nums ${tone}`}>{value}</div></div>;

  return (
    <div className="space-y-3">
      {!d.data.ai && <ErrorNote>AI is not set up, so plans cannot be written. The data of each page is still shown.</ErrorNote>}
      {jsOnly > 0 && <p className="rounded-lg bg-red-50 px-3 py-2 text-13 text-red-800 ring-1 ring-red-200"><b>{jsOnly} of {all.length} pages are empty without JavaScript.</b> Google may not see their real titles and descriptions. Plan them anyway, then make the site put the meta tags in its HTML.</p>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {tile('Pages the autopilot checks', `${all.length}/${all.length}`, 'text-indigo-700', 'Every crawled page, not only the header menu. A page whose title, description, canonical or share tags are poor gets a new plan, which the autopilot puts on the site.')}
        {tile('Heads that need work', headBad, headBad ? 'text-amber-600' : 'text-emerald-700', 'Pages with a missing or badly sized title or description, or no canonical or share tags. The autopilot rewrites these.')}
        {tile('Missing title or description', noMeta, noMeta ? 'text-red-600' : 'text-emerald-700')}
        {tile('Plans saved', `${planned}/${all.length}`)}
        {tile('Marked done', done, 'text-emerald-700')}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {[['primary', `Header menu pages (${nPrimary})`, 'The pages in your site menu: Home, Services, About, Contact. Do these first.'], ['other', `Other pages (${all.length - nPrimary})`, 'Blogs and every page added later'], ['all', `All (${all.length})`, 'Every crawled page']].map(([id, l, t]) => (
          <button key={id} type="button" title={t} onClick={() => setView(id)} className={`cursor-pointer rounded-full px-3 py-1 text-13 font-semibold ring-1 ${view === id ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l}</button>
        ))}
        <span className="ml-auto flex gap-2">
          <Button size="sm" icon={crawling ? Loader2 : RefreshCw} disabled={crawling} onClick={crawlAll} title="Read the sitemap and follow links again, up to 150 pages. New blogs and pages appear in Other pages.">{crawling ? 'Crawling…' : 'Crawl again'}</Button>
          <Button size="sm" icon={Download} onClick={exportAll}>Export CSV</Button>
        </span>
      </div>
      {d.data.stale_audit && <p className="text-12.5 text-amber-700">The last site audit was of an earlier address of this website, so none of its pages are listed. Run a new site audit to list the pages of the current address (articles and ?page= / ?tag= views of the blog are not listed as pages of their own).</p>}
      {!d.data.menu_read && <p className="text-12.5 text-amber-700">The site draws its header menu with JavaScript, so it could not be read. The top-level pages (not blog posts or legal pages) are treated as the primary ones.</p>}
      <p className="text-12.5 text-slate-500">From the last site crawl{d.data.crawled_at ? ` (${new Date(d.data.crawled_at).toLocaleDateString()})` : ''}. Green: all checks pass · amber: recommended fixes · red: must fix.</p>

      <div className="grid items-start gap-3 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 lg:sticky lg:top-3">
          <div className="flex gap-1 border-b border-slate-100 px-2 pt-2">{[['', 'Any'], ['fix', 'Needs fixes'], ['noplan', 'No plan']].map(([id, l]) => <button key={id} type="button" onClick={() => setOnly(id)} className={`cursor-pointer rounded-md px-2 py-0.5 text-12 font-semibold ${only === id ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>{l}</button>)}</div>
          <div className="relative border-b border-slate-100 p-2"><Search size={14} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search pages" className={`${inputCls} !pl-8`} /></div>
          <div className="max-h-[70vh] overflow-y-auto">{rows.length ? rows.map(p => <Row key={p.url} p={p} on={current?.url === p.url} onClick={() => setSel(p.url)} />) : <p className="p-4 text-13 text-slate-500">{view === 'other' ? 'No other pages yet. New blogs and pages appear here after Crawl again.' : 'No pages match.'}</p>}</div>
        </div>
        {current ? current.checked === false ? <Card><div className="py-10 text-center"><h2 className="text-16 font-bold text-slate-900">{current.menu_label || current.path}</h2><p className="mt-1 text-13 text-slate-500">The last crawl did not reach this menu page. It is read only when you ask, one page at a time.</p><div className="mt-4"><Button variant="primary" icon={checking === current.url ? Loader2 : Search} disabled={checking === current.url} onClick={() => checkOne(current.url)}>Check this page</Button></div></div></Card> : <Detail b={b} page={current} tab={tab} setTab={setTab} onSaved={() => { d.reload(true); setChecked({}); }} /> : <Card><p className="py-10 text-center text-13 text-slate-500">Pick a page on the left.</p></Card>}
      </div>
    </div>
  );
}

export default function PageSeoPage() {
  return (
    <SeoShell step="pages" title="Page SEO" subtitle="Check each page's title, meta description, H1 and technical SEO, then write and save an SEO plan for it">
      {(b) => <Body key={b.id} b={b} />}
    </SeoShell>
  );
}
