import KeywordWorkspace from './KeywordWorkspace';
import { usePager, Pager, useSorted, SortTh, downloadCsv } from './DataTable';
import KeywordMappingTab from './KeywordMappingTab';
import { UseKeywordsModal } from './KeywordPlacement';
import { Act } from './TableBits';
import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, Sparkles, FileText, CheckCircle2, AlertTriangle, Pencil, PenLine, Eye, TrendingUp, TrendingDown, Download } from 'lucide-react';
import { SeoShell, Card, Button, inputCls, ErrorNote, useToast, useAction, useUrlTab, SkTable, SkCard, Segmented } from './SeoUi';
import { api, useApi, fmt } from './seoApi';
import { pathOnly as pathOf } from './siteUtils';
import Select from '../components/Select';
import KeywordStatus from './KeywordStatus';

/**
 * Keyword intelligence for the selected business. Discovery starts from what the platform knows
 * (category, services, area + nearby localities, the website audit, competitors) and pulls real
 * searches from Google Autocomplete; volumes need the Google Ads Keyword Planner API.
 */

function Change({ v }) {
  if (v == null) return <span className="text-slate-300">—</span>;
  if (v === 0) return <span className="text-11.5 tabular-nums text-slate-500">0%</span>;
  const up = v > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-11.5 font-semibold tabular-nums ${up ? 'text-emerald-700' : 'text-red-600'}`}>
      {up ? <TrendingUp size={11} /> : <TrendingDown size={11} />}{Math.abs(Math.round(v))}%
    </span>
  );
}

const NOT_GROUPED = 'Not grouped';

/** Topics: the saved keywords grouped by what they are about, one page per topic. Each card shows the topic's lead keyword, its searches, where it ranks and the page it is on, with the next step for it. */
function Topics({ b, kw }) {
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [q, setQ] = useState('');
  const [view, setView] = useState('all');
  const [useIds, setUseIds] = useState(null);
  const [renaming, setRenaming] = useState(null);
  const [name, setName] = useState('');
  const tracked = kw.data?.keywords || [];
  const cluster = () => run('cluster', async () => { const r = await api(`/businesses/${b.id}/keywords/cluster`, { method: 'POST' }); kw.reload(true); toast(`${r.updated} keywords grouped into topics`); });
  const topics = useMemo(() => {
    const m = new Map();
    for (const k of tracked) {
      const key = k.cluster || NOT_GROUPED;
      if (!m.has(key)) m.set(key, []);
      m.get(key).push(k);
    }
    return [...m.entries()].map(([topic, list]) => {
      const sorted = [...list].sort((x, y) => (y.volume || 0) - (x.volume || 0) || x.keyword.localeCompare(y.keyword));
      const ranks = list.map(k => k.rank).filter(Boolean);
      const pages = [...new Set(list.map(k => k.target_url).filter(Boolean))];
      return {
        topic, list: sorted, lead: sorted.find(k => k.role === 'primary') || sorted[0], volume: list.reduce((n, k) => n + (k.volume || 0), 0),
        best: ranks.length ? Math.min(...ranks) : null, ranking: ranks.length, pages, mapped: list.filter(k => k.target_url).length
      };
    }).sort((x, y) => (x.topic === NOT_GROUPED) - (y.topic === NOT_GROUPED) || y.volume - x.volume);
  }, [tracked]);
  const names = topics.map(x => x.topic).filter(x => x !== NOT_GROUPED);
  const needle = q.trim().toLowerCase();
  const shown = topics.filter(x => (!needle || x.topic.toLowerCase().includes(needle) || x.list.some(k => k.keyword.includes(needle)))
    && (view === 'all' || (view === 'nopage' && x.mapped < x.list.length) || (view === 'split' && x.pages.length > 1) || (view === 'ungrouped' && x.topic === NOT_GROUPED) || (view === 'ranking' && x.ranking)));
  const stats = {
    topics: names.length, keywords: tracked.length, loose: topics.find(x => x.topic === NOT_GROUPED)?.list.length || 0,
    nopage: topics.filter(x => x.topic !== NOT_GROUPED && x.mapped < x.list.length).length, volume: tracked.reduce((n, k) => n + (k.volume || 0), 0)
  };
  const move = (k, to) => run(`m${k.id}`, async () => {
    const out = await api(`/businesses/${b.id}/keywords/${k.id}`, { method: 'PATCH', body: { keyword: k.keyword, cluster: to === NOT_GROUPED ? '' : to } });
    kw.setData(d => ({ ...d, keywords: d.keywords.map(x => (x.id === k.id ? out : x)) }));
    kw.reload(true);
    toast(`"${k.keyword}" moved to ${to}`);
  });
  const rename = (x) => {
    const to = name.trim();
    setRenaming(null);
    if (!to || to === x.topic) return undefined;
    return run(`r${x.topic}`, async () => { for (const k of x.list) await api(`/businesses/${b.id}/keywords/${k.id}`, { method: 'PATCH', body: { keyword: k.keyword, cluster: to } }); kw.reload(true); toast(`Topic renamed to ${to}`); });
  };
  const pageOf = (u) => pathOf(u) || u;
  const Stat = ({ label, value, tone = 'text-slate-900', hint }) => <div className="rounded-xl bg-white ring-1 ring-slate-200 px-4 py-3" title={hint}><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{label}</div><div className={`text-22 font-semibold tabular-nums ${tone}`}>{value}</div></div>;
  const VIEWS = [['all', 'All topics'], ['nopage', 'Missing a page'], ['split', 'On more than one page'], ['ranking', 'Ranking on Google'], ['ungrouped', 'Not grouped']];
  return (
    <div className="space-y-4">
      {kw.data && tracked.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Stat label="Topics" value={stats.topics} hint="Groups of keywords about the same thing: each should get one page" />
          <Stat label="Keywords" value={stats.keywords} hint="Saved keywords" />
          <Stat label="Searches / month" value={fmt(stats.volume)} hint="All the saved keywords together, from Google Ads" />
          <Stat label="Topics missing a page" value={stats.nopage} tone={stats.nopage ? 'text-amber-700' : 'text-emerald-700'} hint="A topic with a keyword that has no page chosen yet" />
        </div>)}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a topic or keyword" className={`${inputCls} pl-8 w-64`} aria-label="Find a topic or keyword" /></div>
        <Segmented label="Views" value={view} onChange={setView} options={VIEWS.map(([id, label]) => ({ id, label, count: id === 'ungrouped' && stats.loose ? stats.loose : undefined }))} />
        <div className="ml-auto flex items-center gap-2">
          <Button icon={Download} disabled={!shown.length} onClick={() => downloadCsv(`keyword-topics-${b.name}`, ['Topic', 'Keyword', 'Searches per month', 'Google rank', 'Page'],
            shown.flatMap(x => x.list.map(k => [x.topic === NOT_GROUPED ? 'Not grouped' : x.topic, k.keyword, k.volume ?? '', k.rank ?? '', k.target_url || ''])))} title="Download every keyword of the topics shown, with its topic, searches, rank and page, as a CSV file">Export CSV</Button>
          <Link to="/keyword-management/mapping"><Button icon={FileText}>Choose pages</Button></Link>
          <Button variant="ai" icon={Sparkles} busy={busy === 'cluster'} disabled={!tracked.length} onClick={cluster} title="Let AI put all the saved keywords into topics again. Topics you renamed or moved by hand are replaced.">{stats.topics ? 'Group again with AI' : 'Group into topics with AI'}</Button>
        </div>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!kw.data ? <SkCard title="Topics" subtitle="Keywords grouped into topics, one page per topic"><SkTable headers={["Keyword", "Volume", "Difficulty", "Rank"]} rows={5} bare /></SkCard>
        : !tracked.length ? <Card><div className="py-10 text-center text-13 text-slate-500">Save some keywords first: they are grouped into topics here.<div className="mt-3"><Link to="/keyword-management/workspace"><Button variant="primary" icon={Search}>Find keywords</Button></Link></div></div></Card>
          : !shown.length ? <Card><div className="py-8 text-center text-13 text-slate-500">No topic matches this.</div></Card> : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {shown.map(x => {
                const loose = x.topic === NOT_GROUPED;
                const full = x.mapped === x.list.length;
                return (
                  <section key={x.topic} className={`rounded-xl bg-white ring-1 ${loose ? 'ring-amber-200' : 'ring-slate-200'} overflow-hidden flex flex-col`}>
                    <header className="px-4 pt-3.5 pb-3">
                      <div className="flex items-start gap-2">
                        {renaming === x.topic
                          ? <input autoFocus value={name} onChange={e => setName(e.target.value)} onBlur={() => rename(x)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { setRenaming(null); } }} className={`${inputCls} h-8 flex-1`} aria-label="Topic name" />
                          : <h3 className="flex-1 text-15 font-semibold text-slate-900 capitalize">{x.topic}</h3>}
                        {!loose && renaming !== x.topic && <button type="button" onClick={() => { setName(x.topic); setRenaming(x.topic); }} title="Rename this topic" className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"><Pencil size={14} /></button>}
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-12.5 text-slate-600">
                        <span><b className="text-slate-900">{x.list.length}</b> keywords</span>
                        <span><b className="text-slate-900 tabular-nums">{x.volume ? fmt(x.volume) : '—'}</b> searches/mo</span>
                        <span>{x.best ? <>Best rank <b className="text-slate-900">#{x.best}</b> · {x.ranking} of {x.list.length} on Google</> : 'Not on Google yet'}</span>
                      </div>
                      {loose && <p className="mt-2 text-12.5 text-amber-800 bg-amber-50 rounded px-2.5 py-1.5">These have no topic yet. Use "Group again with AI", or move each one with the list beside it.</p>}
                      {!loose && x.lead && <p className="mt-2 text-12.5 text-slate-600">Lead keyword: <b className="text-slate-900">{x.lead.keyword}</b>{x.lead.role === 'primary' ? ' (main keyword of its page)' : ''}</p>}
                    </header>
                    <ul className="px-4 divide-y divide-slate-100 border-t border-slate-100">
                      {x.list.slice(0, 8).map(k => (
                        <li key={k.id} className="py-1.5 flex items-center gap-2 text-12.5">
                          <span className="flex-1 min-w-0 truncate text-slate-800" title={k.keyword}>{k.keyword}</span>
                          {k.volume ? <span className="tabular-nums text-slate-500 w-14 text-right" title="Searches a month">{fmt(k.volume)}</span> : null}
                          <span className={`tabular-nums w-10 text-right ${k.rank ? 'text-slate-800 font-semibold' : 'text-slate-300'}`} title="Where it ranks on Google">{k.rank ? `#${k.rank}` : '—'}</span>
                          <Select value={loose ? '' : x.topic} disabled={busy === `m${k.id}`} onChange={e => e.target.value && move(k, e.target.value)} aria-label={`Move ${k.keyword} to another topic`} title="Move to another topic" className="h-7 max-w-[8.5rem] rounded border border-slate-200 bg-white text-12 text-slate-600 cursor-pointer">
                            <option value="">{loose ? 'Choose a topic' : 'Move to…'}</option>
                            {names.filter(n => n !== x.topic).map(n => <option key={n} value={n}>{n}</option>)}
                            {!loose && <option value={NOT_GROUPED}>Not grouped</option>}
                          </Select>
                        </li>))}
                    </ul>
                    {x.list.length > 8 && <p className="px-4 pb-1 text-12 text-slate-500">and {x.list.length - 8} more</p>}
                    <footer className="mt-auto px-4 py-3 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center gap-2">
                      <div className="flex-1 min-w-[10rem] text-12.5">
                        {!x.pages.length ? <span className="inline-flex items-center gap-1.5 text-amber-800"><AlertTriangle size={13} />No page chosen yet</span>
                          : <span className="inline-flex items-center gap-1.5 text-slate-700 min-w-0"><FileText size={13} className="text-slate-400 shrink-0" /><span className="truncate" title={x.pages.join('\n')}>{x.pages.length === 1 ? pageOf(x.pages[0]) : `${x.pages.length} different pages`}</span></span>}
                        {x.pages.length > 0 && !full && <span className="block text-11.5 text-amber-700">{x.list.length - x.mapped} of {x.list.length} keywords have no page</span>}
                        {x.pages.length > 1 && <span className="block text-11.5 text-amber-700">One topic should be one page: pick a single page for it.</span>}
                      </div>
                      {!loose && <Act icon={Eye} tone="indigo" tip="Where each keyword of this topic can be used: pages, FAQ, blog, Google posts" onClick={() => setUseIds(x.list.map(k => k.id))}>Where to use</Act>}
                      {!loose && x.lead && <Link to={`/ai-content-generation/blog?keyword=${encodeURIComponent(x.lead.keyword)}`}><Act icon={PenLine} tone="primary" tip={`Write a blog post for "${x.lead.keyword}"`}>Write</Act></Link>}
                      <Link to={`/keyword-management/mapping${x.lead ? `?keyword=${encodeURIComponent(x.lead.keyword)}` : ''}`}><Act icon={FileText} tone="slate" tip="Choose the page for this topic">{x.pages.length ? 'Change page' : 'Choose page'}</Act></Link>
                    </footer>
                  </section>
                );
              })}
            </div>)}
      <UseKeywordsModal b={b} ids={useIds} onClose={() => setUseIds(null)} />
      {toastNode}
    </div>
  );
}


const USE_LABEL = { blog: 'Blog', gmb_post: 'Google posts', aeo: 'AEO answers', geo: 'AI search (GEO)', chatgpt: 'ChatGPT', website: 'Website' };
const AREA_ORDER = ['website', 'blog', 'aeo', 'geo', 'chatgpt']; // Google posts belong to GMB, not to this SEO table
const AREA_HELP = {
  website: 'The keyword appears in your page titles, headings or services.',
  blog: 'A blog article uses the keyword.',
  gmb_post: 'A published Google Business Profile post uses it.',
  aeo: 'A question heading on your site or in a blog article answers it (answer engines quote these).',
  geo: 'It is asked to the AI engines in the GEO tracker.',
  chatgpt: 'Your ChatGPT business profile, policies or feed mention it.'
};

const useItValue = (i, key) => {
  if (key === 'keyword') return i.keyword;
  if (key === 'plan') return i.planned.length;
  const a = key.slice(2);
  return i.used[a] === true ? 2 : i.planned.includes(a) ? 1 : i.used[a] === null ? null : 0;
};

function UseIt({ b, kw }) {
  const usage = useApi(`/businesses/${b.id}/keywords/usage`);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [useQ, setUseQ] = useState('');
  const d = usage.data;
  const useRows = useMemo(() => {
    const needle = useQ.trim().toLowerCase();
    return (d?.items || []).filter(i => (!onlyOpen || AREA_ORDER.some(a => i.planned.includes(a) && i.used[a] === false)) && (!needle || String(i.keyword).toLowerCase().includes(needle) || String(i.cluster || '').toLowerCase().includes(needle)));
  }, [d, onlyOpen, useQ]);
  const { sorted: useSortedRows, sort: useSort, onSort: onUseSort } = useSorted(useRows, useItValue);
  const usePage = usePager(useSortedRows, { size: 25, resetKey: `${onlyOpen}|${useQ}` });
  const addQuestion = (k) => run(`g${k.id}`, async () => { const r = await api(`/businesses/${b.id}/keywords/${k.id}/geo-prompt`, { method: 'POST', body: {} }); usage.reload(true); kw.reload(true); toast(r.added ? `Added to AI search: “${r.prompt}”` : 'That question is already tracked in AI search.'); });
  const setUses = (k, uses) => run(`u${k.id}`, async () => { await api(`/businesses/${b.id}/keywords/${k.id}`, { method: 'PATCH', body: { keyword: k.keyword, uses } }); usage.reload(true); kw.reload(true); });
  if (!d) return usage.error ? <ErrorNote>{usage.error.message}</ErrorNote> : <SkCard title="Keyword Usage" pad={false}><SkTable headers={['Keyword', 'Website', 'Blog', 'AEO', 'AI search', 'ChatGPT']} rows={6} bare /></SkCard>;
  if (!d.total) return <Card><p className="py-10 text-center text-13 text-slate-500">Save some keywords first: find them in <Link to="/keyword-management/workspace" className="font-semibold text-indigo-600 hover:underline">Find Keywords</Link>, then come back to put them to work.</p></Card>;
  const rows = usePage.rows;
  const link = (a, i) => ({
    blog: `/ai-content-generation/blog?topic=${encodeURIComponent(i.keyword)}`,
    aeo: '/website-audit?tab=schema', chatgpt: '/chatgpt-business/profile', website: '/website-audit?tab=report'
  }[a]);
  const Cell = ({ a, i }) => {
    const used = i.used[a], planned = i.planned.includes(a);
    if (used === true) return <span className="inline-flex items-center gap-1 text-12 font-semibold text-emerald-700"><CheckCircle2 size={14} /> Used</span>;
    const action = a === 'geo'
      ? <button type="button" onClick={() => addQuestion(i)} disabled={busy === `g${i.id}`} className="text-12 font-semibold text-indigo-700 hover:underline cursor-pointer">{busy === `g${i.id}` ? 'Adding…' : 'Ask AI engines'}</button>
      : <Link to={link(a, i)} className="text-12 font-semibold text-indigo-700 hover:underline">{a === 'blog' ? 'Write article' : a === 'aeo' ? 'Add answer' : a === 'chatgpt' ? 'Open profile' : 'See pages'}</Link>;
    return (
      <span className="flex flex-col items-start gap-0.5">
        <span className={`text-11 font-semibold ${planned ? 'text-indigo-700' : 'text-slate-400'}`}>{planned ? 'Planned' : used === null ? '—' : 'Not yet'}</span>
        {(planned || a === 'geo') && action}
      </span>
    );
  };
  return (
    <div className="space-y-5">
      {toastNode}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {AREA_ORDER.map(a => (
          <div key={a} className="ai-glass-card rounded px-4 py-3.5" title={AREA_HELP[a]}>
            <div className="text-12 font-semibold text-slate-500">{USE_LABEL[a]}</div>
            <div className="text-22 font-bold text-slate-900 tabular-nums mt-0.5">{d.areas[a].used}<span className="text-13 font-medium text-slate-400"> of {d.total} used</span></div>
            <div className="text-11.5 text-indigo-700">{d.areas[a].planned} planned</div>
          </div>
        ))}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <Card pad={false} title="Put your keywords to work" subtitle="For every saved keyword: where it already appears, and where it is meant to be used. Each button opens the right place with the keyword ready."
        action={<span className="inline-flex flex-wrap items-center gap-3"><label className="inline-flex items-center gap-2 text-12.5 text-slate-600 cursor-pointer"><input type="checkbox" checked={onlyOpen} onChange={e => setOnlyOpen(e.target.checked)} />Only what is planned but not done</label>
          <Button size="sm" icon={Download} disabled={!useSortedRows.length} title="Download all the keywords listed, with where each is used or planned, as a CSV file"
            onClick={() => downloadCsv(`keyword-usage-${b.name}`, ['Keyword', 'Topic', 'Google rank', ...AREA_ORDER.map(a => USE_LABEL[a]), 'Planned areas'],
              useSortedRows.map(i => [i.keyword, i.cluster || '', i.rank ?? '', ...AREA_ORDER.map(a => (i.used[a] === true ? 'Used' : i.planned.includes(a) ? 'Planned' : i.used[a] === null ? 'Not checked' : 'Not yet')), i.planned.map(a => USE_LABEL[a] || a).join(', ')]))}>Export CSV</Button></span>}>
        {d.items.length > 10 && <div className="px-4 py-3 border-b border-slate-100"><input value={useQ} onChange={e => setUseQ(e.target.value)} placeholder="Search keywords" aria-label="Search keywords" className="h-8 w-full max-w-xs px-3 text-13 rounded-md border border-slate-200 bg-white focus:border-indigo-400 outline-none" /></div>}
        <div className="overflow-x-auto">
          <table className="w-full text-13 min-w-[860px]">
            <thead className="bg-slate-50 text-11.5 text-slate-500"><tr><SortTh id="keyword" sort={useSort} onSort={onUseSort} className="p-3">Keyword</SortTh>{AREA_ORDER.map(a => <SortTh key={a} id={`a:${a}`} sort={useSort} onSort={onUseSort} first="desc" className="p-3" title={AREA_HELP[a]}>{USE_LABEL[a]}</SortTh>)}<SortTh id="plan" sort={useSort} onSort={onUseSort} first="desc" className="p-3">Plan</SortTh></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(i => (
                <tr key={i.id} className="align-top hover:bg-slate-50">
                  <td className="p-3"><div className="font-semibold text-slate-900">{i.keyword}</div><div className="text-11.5 text-slate-500">{i.cluster || 'No topic yet'}{i.rank ? ` · ranks #${i.rank}` : ''}</div></td>
                  {AREA_ORDER.map(a => <td key={a} className="p-3"><Cell a={a} i={i} /></td>)}
                  <td className="p-3">
                    <Select className="h-8 px-2 text-12 rounded-lg bg-white ring-1 ring-inset ring-slate-200" value="" onChange={e => { const v = e.target.value; if (v) setUses(i, i.planned.includes(v) ? i.planned.filter(x => x !== v) : [...i.planned, v]); }} aria-label={`Plan where to use ${i.keyword}`}>
                      <option value="">{i.planned.length ? `${i.planned.length} planned` : 'Choose areas'}</option>
                      {AREA_ORDER.map(a => <option key={a} value={a}>{i.planned.includes(a) ? '✓ ' : ''}{USE_LABEL[a]}</option>)}
                    </Select>
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="p-8 text-center text-slate-500">Nothing planned is left to do.</td></tr>}
            </tbody>
          </table>
        </div>
        <Pager p={usePage} label="keywords" />
      </Card>
      <p className="text-11.5 text-slate-400">“Used” is read from your real content: the website crawl and profile, published posts, blog articles, question headings (AEO), tracked AI questions (GEO) and the ChatGPT profile and feed. A keyword counts as used only when all its words appear together.</p>
    </div>
  );
}

/** The views of Saved Keywords' siblings that are still tabs of this page. (The four ways of finding keywords are in Find Keywords, the workspace tab.) */
function Keywords({ b, tab, kw }) {
  return (
    <>
      {tab === 'topics' && <Topics b={b} kw={kw} />}
      {tab === 'use' && <UseIt b={b} kw={kw} />}
      {tab === 'status' && <KeywordStatus b={b} />}
    </>
  );
}

function KeywordPath({ b, tab, setTab }) {
  const kw = useApi(tab === 'topics' || tab === 'use' ? `/businesses/${b.id}/keywords` : null); // the only tabs that list them; the rows are large
  const refresh = { ...kw, reload: (q) => { kw.reload(q); } };
  if (tab === 'mapping') return <KeywordMappingTab b={b} />;
  if (tab === 'workspace') return <KeywordWorkspace b={b} onUse={setTab} />;
  return <Keywords b={b} tab={tab} kw={refresh} />;
}

export default function KeywordResearchPage() {
  const [tab, setTab] = useUrlTab('workspace', ['workspace', 'mapping', 'topics', 'use', 'status']);
  const HEAD = {
    workspace: ['Find Keywords', 'One list of keywords from Google Keyword Planner, your website, Search Console, your Google listing and competitors; AI suggestions on request. Compare them, then pick'],
    topics: ['Keyword Strategy Builder', 'Group your saved keywords into topics, see the lead keyword of each topic and which page it still needs'],
    use: ['Where to Use Keywords', 'Put each saved keyword into your blog, posts, website and AI answers'],
    mapping: ['Keyword Mapping', 'Choose the page that targets each keyword and fix keywords that compete for one page'],
    status: ['Keyword Status', 'How each saved keyword is doing and what to do next'],
  }[tab] || ['Keywords', 'Find, choose, use and track your keywords'];
  return (
    <SeoShell step={tab === 'mapping' ? 'mapping' : tab === 'status' ? 'track' : 'keywords'} title={HEAD[0]} subtitle={HEAD[1]}>
      {(b) => <KeywordPath key={b.id} b={b} tab={tab} setTab={setTab} />}
    </SeoShell>
  );
}
