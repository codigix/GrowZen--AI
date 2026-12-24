import React, { useRef, useState } from 'react';
import { RefreshCw, Sparkles } from 'lucide-react';
import { Button, Modal, Field, ErrorNote, inputCls, useAction } from './SeoUi';
import { api } from './seoApi';
import { slugify } from './keywordHighlight';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BLOCK = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'DIV', 'TABLE', 'TR', 'SECTION', 'ARTICLE', 'MAIN']);
const SKIP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'IMG', 'SVG', 'FIGURE', 'IFRAME', 'OBJECT', 'TITLE']);
const bold = (el) => { const w = el.style?.fontWeight; return w === 'bold' || Number(w) >= 600; };

/** The pasted blog as clean HTML: headings, paragraphs, lists, tables, links, bold and italic are kept; styles and images are dropped.
 *  (Google Docs wraps the whole paste in <b style="font-weight:normal">: that is not bold.) */
export function cleanPasted(root) {
  const walk = (n) => {
    if (n.nodeType === 3) return esc(n.nodeValue.replace(/\u00a0/g, ' '));
    if (n.nodeType !== 1 || SKIP.has(n.tagName)) return '';
    const inner = () => Array.from(n.childNodes).map(walk).join('');
    const t = n.tagName;
    if (t === 'BR') return '<br>';
    if (/^H[1-6]$/.test(t)) { const s = inner().replace(/<\/?(strong|em|br)>/g, ' ').trim(); return s ? `<${t === 'H1' ? 'h1' : t === 'H2' ? 'h2' : t === 'H3' ? 'h3' : 'h4'}>${s}</${t === 'H1' ? 'h1' : t === 'H2' ? 'h2' : t === 'H3' ? 'h3' : 'h4'}>\n` : ''; }
    if (t === 'P' || t === 'BLOCKQUOTE' || t === 'LI') { const s = inner().trim(); const tag = t.toLowerCase(); return s ? `<${tag}>${s}</${tag}>\n` : ''; }
    if (t === 'UL' || t === 'OL') { const s = inner().trim(); return s ? `<${t.toLowerCase()}>\n${s}</${t.toLowerCase()}>\n` : ''; }
    if (t === 'TABLE') { const s = inner().trim(); return s ? `<table>\n${s}\n</table>\n` : ''; }
    if (t === 'TR') return `<tr>${Array.from(n.children).map(walk).join('')}</tr>\n`;
    if (t === 'TD' || t === 'TH') {
      const span = ['colspan', 'rowspan'].map(k => (Number(n.getAttribute(k)) > 1 ? ` ${k}="${Number(n.getAttribute(k))}"` : '')).join('');
      const align = /^(center|right)$/.exec(n.style?.textAlign || n.getAttribute('align') || '');
      return `<${t.toLowerCase()}${span}${align ? ` align="${align[1]}"` : ''}>${inner().trim()}</${t.toLowerCase()}>`;
    }
    if (t === 'A') { const s = inner(), href = n.getAttribute('href') || ''; return s.trim() && !/<(p|h\d|ul|ol|table)\b/.test(s) && /^(https?:\/\/|mailto:|tel:)/i.test(href) ? `<a href="${esc(href).replace(/"/g, '&quot;')}">${s}</a>` : s; }
    if (t === 'DIV') { const hasBlock = Array.from(n.children).some(c => BLOCK.has(c.tagName)); const s = inner().trim(); return !s ? '' : hasBlock ? `${s}\n` : `<p>${s}</p>\n`; }
    if (t === 'B' || t === 'STRONG') { const s = inner(); return n.style?.fontWeight && !bold(n) ? s : s.trim() ? `<strong>${s}</strong>` : s; }
    if (t === 'I' || t === 'EM') { const s = inner(); return s.trim() ? `<em>${s}</em>` : s; }
    if (t === 'SPAN') { let s = inner(); if (s.trim() && n.style?.fontStyle === 'italic') s = `<em>${s}</em>`; if (s.trim() && bold(n)) s = `<strong>${s}</strong>`; return s; }
    return inner();  // sections, table groups...: what is in them is kept
  };
  // text typed or pasted straight into the box (not inside a block) becomes its own paragraphs
  let out = '', loose = '';
  const flush = () => { const s = loose.trim(); if (s) out += s.split(/(?:<br>\s*){2,}/).map(p => p.replace(/^(<br>\s*)+|(<br>\s*)+$/g, '').trim()).filter(Boolean).map(p => `<p>${p}</p>\n`).join(''); loose = ''; };
  for (const c of Array.from(root.childNodes)) {
    if (c.nodeType === 1 && (BLOCK.has(c.tagName) || c.querySelector('p,h1,h2,h3,h4,h5,h6,ul,ol,table,div'))) { flush(); out += walk(c); } else loose += walk(c);
  }
  flush();
  return out.trim();
}

const words = (html) => html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length;

const FIELDS = ['title', 'blog_title', 'keyword', 'secondary', 'meta', 'slug'];
const EMPTY = { title: '', blog_title: '', keyword: '', secondary: '', meta: '', slug: '' };

/** "Paste my own blog": the blog is pasted first; its title, keywords, meta description and slug are read from it (labelled lines and the H1
 *  as written, the rest suggested by AI) and filled in above, all editable. The blog text is never rewritten. Saved as a draft and opened in
 *  the editor, where the existing steps (images, checks, publish, schedule) are used. */
export default function ManualBlogModal({ b, open, onClose, onSaved }) {
  const box = useRef(null);
  const [form, setForm] = useState(EMPTY);
  const [touched, setTouched] = useState({});  // fields the user changed: a new detection leaves them alone
  const [found, setFound] = useState(null);    // the last detection: which fields were in the text, and whether the AI helped
  const [count, setCount] = useState(0);
  const [busy, error, run] = useAction();
  const [detecting, setDetecting] = useState(false);
  const [detectError, setDetectError] = useState('');
  const lastRead = useRef('');
  const set = (k) => (e) => {
    const v = e.target.value;
    setTouched(t => ({ ...t, [k]: true }));
    setForm(f => ({ ...f, [k]: v, ...(k === 'title' && !touched.slug ? { slug: slugify(v, 100) } : {}) }));  // the slug follows the title until it is edited
  };
  const recount = () => setCount(box.current ? words(cleanPasted(box.current)) : 0);
  const ok = form.title.trim().length >= 3 && form.keyword.trim().length >= 2 && count >= 50 && !detecting;

  const detect = async (force) => {
    const body = box.current ? cleanPasted(box.current) : '';
    if (words(body) < 20 || (!force && body === lastRead.current)) return;
    lastRead.current = body;
    setDetecting(true); setDetectError('');
    try {
      const r = await api(`/businesses/${b.id}/articles/manual/extract`, { method: 'POST', timeout: 90000, body: { body } });
      const got = { title: r.title || '', blog_title: r.blog_title || r.title || '', keyword: r.keyword || '', secondary: (r.secondary || []).join(', '), meta: r.meta || '', slug: r.slug || slugify(r.title || '', 100) };
      setForm(f => Object.fromEntries(FIELDS.map(k => [k, force || !touched[k] || !f[k] ? got[k] : f[k]])));
      if (force) setTouched({});
      if (r.body && box.current) {  // only the main content stays in the box: the metadata lines are in the fields now
        box.current.innerHTML = r.body;
        lastRead.current = cleanPasted(box.current);
        recount();
      }
      setFound({ ...(r.found || {}), ai: r.ai, labels: r.labels_removed || 0 });
    } catch (e) {
      setDetectError(`${e.message || 'The blog could not be read.'} Fill the fields in yourself, or press Detect again.`);
    } finally { setDetecting(false); }
  };
  const onPaste = () => setTimeout(() => { recount(); detect(false); }, 0);  // after the browser has put the pasted content in the box

  const save = () => run('save', async () => {
    const body = cleanPasted(box.current);
    const r = await api(`/businesses/${b.id}/articles/manual`, {
      method: 'POST', timeout: 90000, body: {
        title: form.title.trim(), blog_title: form.blog_title.trim() || null, keyword: form.keyword.trim(), meta_description: form.meta.trim() || null, body, slug: form.slug.trim() || null,
        secondary_keywords: form.secondary.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 20),
      }
    });
    onSaved(r);
  });

  const hint = (k) => (!found || !form[k] ? null : found[k]
    ? <span className="ml-1.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-emerald-700">from your blog</span>
    : <span className="ml-1.5 rounded bg-amber-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700" title="Not written in the blog: suggested. Check it and change it if needed.">suggested, check it</span>);
  const label = (text, k) => <span>{text}{hint(k)}</span>;
  const shown = Boolean(found || detecting || detectError || FIELDS.some(k => form[k]));

  return (
    <Modal open={open} title="Paste my own blog" onClose={() => !busy && onClose()} width="max-w-3xl"
      footer={<><Button onClick={onClose} disabled={Boolean(busy)}>Cancel</Button><Button variant="primary" busy={busy === 'save'} disabled={!ok} onClick={save}>Save and open in the editor</Button></>}>
      <div className="space-y-3">
        <p className="text-13 text-slate-600">Paste your complete blog below. The title, keywords, meta description and web address are filled in from it, and you can change any of them. Your text is kept exactly as written: nothing is rewritten.</p>
        {detecting && <div className="flex items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-12.5 font-semibold text-indigo-800" data-testid="manual-detecting"><RefreshCw size={14} className="animate-spin" />Reading your blog: finding the title, keywords and meta description…</div>}
        {detectError && <p className="text-12.5 text-amber-700">{detectError}</p>}
        {shown && <div className="space-y-3" data-testid="manual-fields">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={label('SEO title (shown on Google)', 'title')}><input className={inputCls} value={form.title} onChange={set('title')} disabled={detecting} data-testid="manual-title" /></Field>
            <Field label={label('Blog heading (H1)', 'blog_title')}><input className={inputCls} value={form.blog_title} onChange={set('blog_title')} disabled={detecting} data-testid="manual-h1" /></Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={label('Primary keyword', 'keyword')}><input className={inputCls} value={form.keyword} onChange={set('keyword')} disabled={detecting} data-testid="manual-keyword" /></Field>
            <Field label={label('Secondary keywords (comma separated)', 'secondary')}><input className={inputCls} value={form.secondary} onChange={set('secondary')} disabled={detecting} data-testid="manual-secondary" /></Field>
          </div>
          <Field label={label('Meta description', 'meta')}><input className={inputCls} value={form.meta} onChange={set('meta')} maxLength={500} disabled={detecting} data-testid="manual-meta" />
            {form.meta && <span className={`mt-1 block text-[11px] ${form.meta.length > 160 ? 'text-amber-700' : 'text-slate-500'}`}>{form.meta.length} characters (Google shows about 155)</span>}</Field>
          <Field label="Web address (slug)"><input className={inputCls} value={form.slug} onChange={(e) => { setTouched(t => ({ ...t, slug: true })); setForm(f => ({ ...f, slug: slugify(e.target.value, 100) || e.target.value.toLowerCase() })); }} disabled={detecting} data-testid="manual-slug" />
            <span className="mt-1 block text-[11px] text-slate-500">Made from the SEO title. Follows the title until you change it.</span></Field>
          {found && <p className="text-11.5 text-slate-500 flex items-center gap-1"><Sparkles size={12} className="text-indigo-500" />
            {found.ai ? 'Fields not written in your blog were suggested by AI from its text.' : 'AI was not available: fields not written in your blog were taken from its first heading and paragraph.'}
            {found.labels > 0 ? ` ${found.labels} line${found.labels === 1 ? '' : 's'} like "Meta description: …" went into the fields and were taken out of the blog below.` : ''}</p>}
        </div>}
        <Field label={<span className="flex items-center justify-between gap-2"><span>Your complete blog{count ? ` · ${count} words` : ''}</span>
          {count >= 20 && <button type="button" onClick={() => detect(true)} disabled={detecting} className="text-11.5 font-semibold text-indigo-600 hover:underline cursor-pointer disabled:opacity-50" data-testid="manual-redetect">Detect again</button>}</span>}>
          <div ref={box} contentEditable suppressContentEditableWarning onInput={recount} onBlur={() => { recount(); detect(false); }} onPaste={onPaste} data-testid="manual-body" autoFocus
            className={`${shown ? 'min-h-[200px] max-h-[38vh]' : 'min-h-[340px] max-h-[55vh]'} overflow-auto [&_table]:border-collapse [&_table]:my-2 [&_td]:border [&_td]:border-slate-300 [&_td]:p-1.5 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-50 [&_th]:p-1.5 [&_th]:text-left [&_a]:text-indigo-600 [&_a]:underline rounded-lg border-2 border-dashed border-indigo-200 bg-white px-3 py-2 text-13 text-slate-800 leading-relaxed outline-none focus:border-solid focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 [&_h1]:text-[18px] [&_h1]:font-bold [&_h2]:text-[16px] [&_h2]:font-bold [&_h3]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 empty:before:content-['Paste_your_complete_blog_here_(Ctrl+V)._The_title,_keywords_and_meta_description_are_filled_in_from_it.'] empty:before:text-slate-400`} />
        </Field>
        {count > 0 && count < 50 && <p className="text-12 text-amber-700">The blog needs at least 50 words.</p>}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}