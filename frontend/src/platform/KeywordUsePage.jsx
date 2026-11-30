import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { SeoShell, Card, Badge, Button, ErrorNote, SkList } from './SeoUi';
import { api, useApi } from './seoApi';
import Select from '../components/Select';

/**
 * One keyword, used for one purpose, on its own page: /keyword-management/use/<tab>?keyword=...
 * The tabs are the purposes (Page, FAQ, Meta data, Blog, Google post, Google profile, AI questions). Each tab shows the exact text for that purpose, written from the
 * keyword and the business's own facts, with where it goes, Copy buttons, and the button that opens the tool where it is used (with the text carried over).
 */
const TABS = [
  ['page', 'Page', 'website', 'The page for this keyword: address, title, heading, description, first paragraph, sections and FAQ.'],
  ['faq', 'FAQ', 'aeo', 'A question people ask and its answer, for the page, with FAQ schema.'],
  ['meta', 'Meta data', 'meta', 'The page title and the meta description Google shows.'],
  ['blog', 'Blog', 'blog', 'A blog post on it: title and outline.'],
  ['post', 'Google post', 'gmb_post', 'A post for your Google Business Profile.'],
  ['profile', 'Google profile', 'gbp_profile', 'A sentence for the profile description and the service to add.'],
  ['ai', 'AI questions', 'geo', 'The question AI assistants are asked about it.'],
];
const BY_TAB = Object.fromEntries(TABS.map(t => [t[0], t]));

function Body({ b }) {
  const { purpose = 'page' } = useParams();
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const tab = BY_TAB[purpose] ? purpose : 'page';
  const keyword = sp.get('keyword') || '';
  const list = useApi(`/businesses/${b.id}/keyword-placement`);
  const items = list.data?.keywords || [];
  const item = items.find(k => k.keyword === keyword) || null;
  const [res, setRes] = useState(null);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState('');
  const key = BY_TAB[tab][2];
  useEffect(() => {
    if (!keyword) return undefined;
    let live = true;
    setRes(null); setErr('');
    api(`/businesses/${b.id}/keyword-placement/prepare`, { method: 'POST', body: { keyword, purpose: key } }).then(r => { if (live) setRes(r); }).catch(e => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [b.id, keyword, key]);
  const copy = async (text, id) => { try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(''), 1800); } catch { /* the text is shown */ } };
  const all = (res?.blocks || []).map(x => `${x.label}:\n${x.text}`).join('\n\n');
  const page = item?.meant_for || null;
  const purpose_ = item?.purposes?.find(p => p.key === key);
  const q = encodeURIComponent(keyword);

  // the tool where this purpose is used, with the prepared text carried over
  const open = useMemo(() => {
    if (!keyword) return null;
    const first = (label) => (res?.blocks || []).find(x => x.label.startsWith(label))?.text || '';
    if (tab === 'blog') return { to: `/ai-content-generation/blog?keyword=${q}`, label: 'Write the post with the writer' };
    if (tab === 'page') return { to: `/ai-content-generation/blog?keyword=${q}`, label: 'Write the whole page with the writer' };
    if (tab === 'post') return { to: `/google-posts?topic=${encodeURIComponent(res?.topic || keyword)}`, label: 'Open Google Posts with this topic' };
    if (tab === 'profile') return { to: `/gmb-profile/profile?sub=edit&step=about&kw=${q}&service=${encodeURIComponent(first('Service to add'))}&suggest=${encodeURIComponent(first('A sentence'))}`, label: 'Open the profile About step with this sentence' };
    if (tab === 'ai') return { to: '/ai-questions', label: 'Open the AI questions tracker' };
    if (tab === 'faq' || tab === 'meta') {
      const fit = page || item?.other_fits?.[0] || null; // the page this keyword is meant for, else the page where it fits best
      if (fit?.url) return { href: fit.url, label: `Open ${fit.path || 'the page'} to add the ${tab === 'faq' ? 'FAQ' : 'title and description'}` };
      return { tab: 'page', label: 'No page yet: create the page first' };
    }
    return null;
  }, [tab, keyword, res, q, page, item]);

  const go = (t) => navigate(`/keyword-management/use/${t}?keyword=${q}`);
  return (
    <div className="space-y-3">
      <div className="rounded-xl bg-white ring-1 ring-slate-200 px-3 py-2 flex flex-wrap items-center gap-3">
        <span className="text-12.5 font-semibold text-slate-500">Keyword</span>
        {items.length > 0 ? (
          <Select value={keyword} onChange={e => setSp({ keyword: e.target.value })} aria-label="Keyword" className="h-8 min-w-[16rem] rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2.5 text-13 text-left">
            {!item && keyword && <option value={keyword}>{keyword}</option>}
            {items.map(k => <option key={k.id} value={k.keyword}>{k.keyword}</option>)}
          </Select>
        ) : <span className="text-13 font-semibold text-slate-900">{keyword || 'none picked'}</span>}
        {item && <span className="text-12.5 text-slate-500">{item.volume != null ? `${Number(item.volume).toLocaleString('en-US')} searches a month · ` : ''}{page ? <>meant for <Link className="font-semibold text-indigo-700 hover:underline" to={`/keyword-management/mapping?view=keywords`}>{page.path}</Link></> : <span className="text-amber-700">no page yet</span>}</span>}
        <Link to="/keyword-management/mapping?view=keywords" className="ml-auto text-12.5 font-semibold text-indigo-700 hover:underline">Back to the Use grid</Link>
      </div>

      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-white ring-1 ring-slate-200" role="tablist" aria-label="What to use it for">
        {TABS.map(([id, label, k2]) => {
          const p = item?.purposes?.find(x => x.key === k2);
          return (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => go(id)} className={`h-8 px-3 rounded-lg text-13 font-medium cursor-pointer inline-flex items-center gap-1.5 ${tab === id ? 'bg-indigo-600 text-white' : 'text-slate-700 hover:bg-slate-50'}`}>
              {label}{p?.used && <Check size={13} className={tab === id ? 'text-white' : 'text-emerald-600'} />}{!p?.used && p?.planned && <span className={`w-1.5 h-1.5 rounded-full ${tab === id ? 'bg-white' : 'bg-indigo-500'}`} />}
            </button>
          );
        })}
      </div>

      {!keyword && <Card><p className="text-13 text-slate-600">Pick a keyword in the <Link className="text-indigo-700 font-semibold hover:underline" to="/keyword-management/mapping?view=keywords">Use grid</Link> to prepare it.</p></Card>}
      {err && <ErrorNote>{err}</ErrorNote>}
      {keyword && !res && !err && <SkList rows={3} />}
      {keyword && res && (
        <Card title={BY_TAB[tab][1]} subtitle={BY_TAB[tab][3]}
          action={<span className="flex items-center gap-2">{purpose_?.used && <Badge tone="green">Already used</Badge>}{!purpose_?.used && purpose_?.planned && <Badge tone="blue">Planned</Badge>}</span>}>
          <div className="space-y-3">
            <p className="text-12.5 text-slate-600">
              {tab === 'faq' || tab === 'meta' ? (page ? <>For the page <b>{page.path}</b>, the page this keyword is meant for. </> : item?.other_fits?.[0] ? <>This keyword is not mapped yet; it fits <b>{item.other_fits[0].path}</b> best. Map it in the Use grid to be sure. </> : <>This keyword has <b>no page yet</b>: create the page first (Page tab), then add this. </>) : null}
              Written only from what is known about your business ({[res.facts_used?.name && 'name', res.facts_used?.place && 'place', res.facts_used?.services?.length ? 'services' : null, res.facts_used?.phone && 'phone'].filter(Boolean).join(', ') || 'the keyword'}): read each line and change it to be true to you.
            </p>
            {res.warning && <p className="text-12.5 text-amber-900 bg-amber-50 rounded px-3 py-1.5">{res.warning}</p>}
            {res.blocks.map((x, i) => (
              <div key={i} className="rounded-lg ring-1 ring-slate-200 px-3 py-2">
                <div className="flex items-center justify-between gap-2"><span className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{x.label}</span>
                  <button type="button" onClick={() => copy(x.text, `b${i}`)} className="inline-flex items-center gap-1 text-12 font-semibold text-indigo-700 hover:underline cursor-pointer">{copied === `b${i}` ? <Check size={13} /> : <Copy size={13} />}{copied === `b${i}` ? 'Copied' : 'Copy'}</button></div>
                <pre className="mt-1 whitespace-pre-wrap text-13 text-slate-800 font-sans">{x.text}</pre>
              </div>
            ))}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button onClick={() => copy(all, 'all')} icon={copied === 'all' ? Check : Copy}>{copied === 'all' ? 'All copied' : 'Copy everything'}</Button>
              {open?.to && <Link to={open.to}><Button variant="primary" icon={ExternalLink}>{open.label}</Button></Link>}
              {open?.href && <a href={open.href} target="_blank" rel="noopener noreferrer"><Button variant="primary" icon={ExternalLink}>{open.label}</Button></a>}
              {open?.tab && <Button variant="primary" icon={ExternalLink} onClick={() => go(open.tab)}>{open.label}</Button>}
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}

export function KeywordUsePage() {
  return <SeoShell title="Use a keyword" subtitle="The exact text to use one keyword in the right place: a page, an FAQ, meta data, a blog post, a Google post, your Google profile or AI questions">{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
