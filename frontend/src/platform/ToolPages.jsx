import React, { useMemo, useState } from 'react';
import { Link, useParams, Navigate } from 'react-router-dom';
import { Copy, Check, Plus, Sparkles, ArrowRight, PlugZap, Download } from 'lucide-react';
import { SeoShell, Card, Badge, Button, ErrorNote, Field, inputCls, areaCls, useAction, useToast, Empty } from './SeoUi';
import { api, useApi } from './seoApi';
import { FEATURES } from '../components/featureCatalog';
import Select from '../components/Select';
import { downloadFile } from './DataTable';
import OwnTraffic, { TRAFFIC_VIEWS } from './OwnTraffic';

const sel = 'h-10 px-3 text-13 rounded border border-slate-200 bg-white text-slate-700 cursor-pointer';

function CopyBtn({ text, label = 'Copy' }) {
  const [done, setDone] = useState(false);
  const copy = () => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1400); });
  return <Button size="sm" icon={done ? Check : Copy} onClick={copy}>{done ? 'Copied' : label}</Button>;
}

const List = ({ items, empty }) => (items?.length ? <ul className="space-y-1.5 text-13 text-slate-700 list-disc pl-5 marker:text-indigo-300">{items.map((x, i) => <li key={i}>{typeof x === 'string' ? x : JSON.stringify(x)}</li>)}</ul> : <p className="text-13 text-slate-400">{empty || 'None.'}</p>);

// ---------------------------------------------------------------- SEO brief
function Brief({ b }) {
  const [keyword, setKeyword] = useState('');
  const [busy, error, run] = useAction();
  const [res, setRes] = useState(null);
  const go = (e) => { e.preventDefault(); run('brief', async () => setRes(await api(`/businesses/${b.id}/tools/seo-brief`, { method: 'POST', body: { keyword } }))); };
  const x = res?.brief;
  const asText = x ? [`SEO brief: ${res.keyword}`, `Title: ${x.title_tag}`, `Meta: ${x.meta_description}`, `Intent: ${x.search_intent}`, `Target words: ${x.target_words}`, '', ...(x.outline || []).flatMap(o => [`## ${o.h2}`, ...(o.points || []).map(p => `- ${p}`), ...(o.h3 || []).map(h => `### ${h}`)]), '', 'Questions to answer:', ...(x.questions_to_answer || []).map(q => `- ${q}`)].join('\n') : '';
  // The whole brief as a file: Markdown for editors and writers, a web page (HTML) for sending or printing.
  const item = (v) => (typeof v === 'string' ? v : JSON.stringify(v));
  const briefParts = () => ({
    facts: [['Title tag', x.title_tag], ['Meta description', x.meta_description], ['Search intent', x.search_intent], ['Target length', x.target_words ? `${x.target_words} words` : '']].filter(([, v]) => v),
    outline: x.outline || [],
    lists: [['How to beat the pages that rank', (x.how_to_beat_the_top_results || []).map(item)], ['Questions to answer', (x.questions_to_answer || []).map(item)], ['Terms to include', x.terms_to_include || []], ['Internal link ideas', (x.internal_link_ideas || []).map(item)]],
    ranking: res.ranking_now || []
  });
  const briefName = (ext) => `seo-brief-${String(res.keyword || 'keyword').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50)}-${String(b?.website || b?.name || 'site').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '')}-${new Date().toISOString().slice(0, 10)}.${ext}`;
  const saveBriefMd = () => {
    const p = briefParts();
    downloadFile(briefName('md'), [`# SEO brief: ${res.keyword}`, '', ...p.facts.map(([k, v]) => `- ${k}: ${v}`), '', '## Outline', '',
      ...p.outline.flatMap(o => [`### ${o.h2}`, '', ...(o.points || []).map(t => `- ${t}`), ...(o.h3?.length ? ['', `Sub-headings (H3): ${o.h3.join(' · ')}`] : []), '']),
      ...p.lists.flatMap(([t, l]) => [`## ${t}`, '', ...(l.length ? (t === 'Terms to include' ? [l.join(', ')] : l.map(v => `- ${v}`)) : ['None.']), '']),
      '## Ranking now', '', ...(p.ranking.length ? p.ranking.map(r => `${r.position}. [${r.title}](${r.url})`) : ['Not available.']), ''].join('\n'), 'text/markdown');
  };
  const saveBriefHtml = () => {
    const p = briefParts();
    const e = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const ul = (l) => (l.length ? `<ul>${l.map(v => `<li>${e(v)}</li>`).join('')}</ul>` : '<p>None.</p>');
    const body = [`<h1>SEO brief: ${e(res.keyword)}</h1>`, `<table>${p.facts.map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`).join('')}</table>`, '<h2>Outline</h2>',
      ...p.outline.map(o => `<h3>${e(o.h2)}</h3>${ul(o.points || [])}${o.h3?.length ? `<p><em>Sub-headings (H3): ${e(o.h3.join(' · '))}</em></p>` : ''}`),
      ...p.lists.map(([t, l]) => `<h2>${e(t)}</h2>${t === 'Terms to include' ? `<p>${e(l.join(', ') || 'None.')}</p>` : ul(l)}`),
      '<h2>Ranking now</h2>', p.ranking.length ? `<ol>${p.ranking.map(r => `<li><a href="${e(r.url)}">${e(r.title)}</a></li>`).join('')}</ol>` : '<p>Not available.</p>'].join('\n');
    downloadFile(briefName('html'), `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>SEO brief: ${e(res.keyword)}</title><style>body{font-family:system-ui,sans-serif;max-width:48rem;margin:2rem auto;padding:0 1rem;line-height:1.55;color:#1e293b}h1,h2,h3{line-height:1.25}th{text-align:left;padding-right:1rem;vertical-align:top}td{padding:.15rem 0}</style></head>\n<body>\n${body}\n</body></html>\n`, 'text/html');
  };
  return (
    <div className="space-y-4">
      <Card title="Write a brief for a keyword" subtitle="Reads what ranks on Google now, the questions people ask, and builds an outline to beat it">
        <form onSubmit={go} className="flex flex-col sm:flex-row gap-2.5">
          <input className={inputCls} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder="e.g. best dental clinic in Pune" aria-label="Keyword" />
          <Button type="submit" variant="primary" icon={Sparkles} busy={busy === 'brief'} disabled={keyword.trim().length < 2}>Generate brief</Button>
        </form>
        <ErrorNote>{error}</ErrorNote>
      </Card>
      {x && (
        <>
          <div className="flex flex-wrap justify-end gap-2"><CopyBtn text={asText} label="Copy brief" />
            <Button size="sm" icon={Download} onClick={saveBriefMd} title="Download the whole brief as a Markdown (.md) file">Download .md</Button>
            <Button size="sm" icon={Download} onClick={saveBriefHtml} title="Download the whole brief as a document (.html) you can open, send or print">Download document</Button></div>
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 items-start">
            <div className="xl:col-span-2 space-y-4">
              <Card title="Title and description" subtitle={res.live_results ? 'Based on live Google results' : 'Written by the AI model from your business details and the questions Google Keyword Planner shows'}>
                <Field label={`Title tag (${x.title_tag.length}/60)`}><div className="text-14 text-slate-900 font-semibold">{x.title_tag}</div></Field>
                <div className="mt-3"><Field label={`Meta description (${x.meta_description.length}/155)`}><div className="text-13 text-slate-700">{x.meta_description}</div></Field></div>
                <div className="mt-3 flex flex-wrap gap-2 text-12"><Badge tone="violet">{x.search_intent}</Badge>{x.target_words && <Badge>{x.target_words} words</Badge>}</div>
              </Card>
              <Card title="Outline">
                <div className="space-y-4">{(x.outline || []).map((o, i) => (
                  <div key={i}><div className="text-14 font-semibold text-slate-900">H2: {o.h2}</div><List items={o.points} />{o.h3?.length > 0 && <div className="mt-1.5 text-12.5 text-slate-500">H3: {o.h3.join(' · ')}</div>}</div>))}</div>
              </Card>
              <Card title="How to beat the pages that rank"><List items={x.how_to_beat_the_top_results} /></Card>
            </div>
            <div className="space-y-4">
              <Card title="Questions to answer"><List items={x.questions_to_answer} /></Card>
              <Card title="Terms to include">{x.terms_to_include?.length ? <div className="flex flex-wrap gap-1.5">{x.terms_to_include.map(t => <Badge key={t}>{t}</Badge>)}</div> : <p className="text-13 text-slate-400">None.</p>}</Card>
              <Card title="Internal link ideas"><List items={x.internal_link_ideas} /></Card>
              <Card title="Ranking now" subtitle="The top results this brief was built from">
                {res.ranking_now.length ? <ol className="space-y-2 text-12.5">{res.ranking_now.map(r => <li key={r.url}><a href={r.url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline font-medium">{r.position}. {r.title}</a></li>)}</ol> : <p className="text-13 text-slate-400">Not available.</p>}
              </Card>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Social poster
const PLATFORMS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['x', 'X'], ['linkedin', 'LinkedIn'], ['gbp', 'Google Business post']];
function Social({ b }) {
  const [topic, setTopic] = useState('');
  const [tone, setTone] = useState('friendly');
  const [picked, setPicked] = useState(['facebook', 'instagram', 'x']);
  const [busy, error, run] = useAction();
  const [res, setRes] = useState(null);
  const go = (e) => { e.preventDefault(); run('posts', async () => setRes(await api(`/businesses/${b.id}/tools/social-posts`, { method: 'POST', body: { topic, tone, platforms: picked } }))); };
  const toggle = (id) => setPicked(p => (p.includes(id) ? p.filter(x => x !== id) : [...p, id]));
  return (
    <div className="space-y-4">
      <Card title="Draft posts for your networks" subtitle="One draft per network, within its length limit. Nothing is posted: copy a draft and publish it yourself">
        <form onSubmit={go} className="grid gap-3">
          <Field label="What is the post about?"><textarea className={areaCls} rows={2} value={topic} onChange={e => setTopic(e.target.value)} placeholder="e.g. Free dental check-up camp this Saturday in Pimpri" /></Field>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex flex-wrap gap-3">{PLATFORMS.map(([id, l]) => <label key={id} className="inline-flex items-center gap-1.5 text-13 text-slate-700 cursor-pointer"><input type="checkbox" checked={picked.includes(id)} onChange={() => toggle(id)} />{l}</label>)}</div>
            <Select className={sel} value={tone} onChange={e => setTone(e.target.value)} aria-label="Tone">{['friendly', 'professional', 'playful', 'urgent'].map(t => <option key={t}>{t}</option>)}</Select>
            <Button type="submit" variant="primary" icon={Sparkles} busy={busy === 'posts'} disabled={topic.trim().length < 3 || !picked.length}>Write posts</Button>
          </div>
        </form>
        <ErrorNote>{error}</ErrorNote>
      </Card>
      {res && <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-start">{res.posts.map(p => (
        <Card key={p.platform} title={PLATFORMS.find(x => x[0] === p.platform)?.[1] || p.platform} action={<CopyBtn text={p.text} />}>
          <p className="text-13 text-slate-800 whitespace-pre-line">{p.text}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-12"><Badge tone={p.trimmed ? 'amber' : 'gray'}>{p.length}/{p.limit} characters{p.trimmed ? ' (trimmed)' : ''}</Badge>{p.call_to_action && <Badge tone="green">CTA: {p.call_to_action}</Badge>}</div>
          {p.image_idea && <p className="mt-2 text-12 text-slate-500"><b>Image idea:</b> {p.image_idea}</p>}
        </Card>))}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- Ads plan
function Ads({ b }) {
  const [goal, setGoal] = useState('leads');
  const [budget, setBudget] = useState('');
  const [busy, error, run] = useAction();
  const [res, setRes] = useState(null);
  const go = (e) => { e.preventDefault(); run('ads', async () => setRes(await api(`/businesses/${b.id}/tools/ads-plan`, { method: 'POST', body: { goal, daily_budget: budget ? Number(budget) : null } }))); };
  const p = res?.plan;
  return (
    <div className="space-y-4">
      <Card title="Plan a Google Ads search campaign" subtitle="Ad groups, keywords and responsive search ads for your business, within Google's character limits. Nothing is created or spent: you build it in Google Ads">
        <form onSubmit={go} className="flex flex-wrap items-end gap-3">
          <Field label="Goal"><Select className={sel} value={goal} onChange={e => setGoal(e.target.value)}>{[['leads', 'Leads'], ['calls', 'Phone calls'], ['bookings', 'Bookings'], ['visits', 'Website visits']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Daily budget (optional)"><input className={`${inputCls} w-40`} type="number" min="1" value={budget} onChange={e => setBudget(e.target.value)} placeholder="e.g. 500" /></Field>
          <Button type="submit" variant="primary" icon={Sparkles} busy={busy === 'ads'}>Plan campaign</Button>
        </form>
        <ErrorNote>{error}</ErrorNote>
      </Card>
      {p && (
        <>
          <Card title={p.campaign_name || 'Campaign'} subtitle={p.bidding}>
            {res.dropped_over_limit > 0 && <p className="text-12 text-amber-700 mb-2">{res.dropped_over_limit} headline{res.dropped_over_limit !== 1 ? 's' : ''} or description{res.dropped_over_limit !== 1 ? 's' : ''} were longer than Google allows ({res.limits.headline} and {res.limits.description} characters) and were left out.</p>}
            <p className="text-12 text-slate-500">Built from your tracked keywords: {res.seeded_from.slice(0, 6).join(', ')}{res.seeded_from.length > 6 ? '…' : ''}</p>
          </Card>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            {(p.ad_groups || []).map((g, i) => (
              <Card key={i} title={g.name} action={<CopyBtn text={[`Ad group: ${g.name}`, 'Keywords:', ...(g.keywords || []).map(k => `${k.match === 'exact' ? '[' : '"'}${k.text}${k.match === 'exact' ? ']' : '"'}`), 'Headlines:', ...g.headlines, 'Descriptions:', ...g.descriptions].join('\n')} label="Copy group" />}>
                <div className="text-12 font-semibold text-slate-500 mb-1">Keywords</div>
                <div className="flex flex-wrap gap-1.5 mb-3">{(g.keywords || []).map((k, j) => <Badge key={j}>{k.match === 'exact' ? `[${k.text}]` : `"${k.text}"`}</Badge>)}</div>
                {g.negative_keywords?.length > 0 && <><div className="text-12 font-semibold text-slate-500 mb-1">Negative keywords</div><div className="flex flex-wrap gap-1.5 mb-3">{g.negative_keywords.map(k => <Badge key={k} tone="red">{k}</Badge>)}</div></>}
                <div className="text-12 font-semibold text-slate-500 mb-1">Headlines ({g.headlines.length}/15)</div>
                <ul className="text-13 text-slate-800 mb-3 space-y-0.5">{g.headlines.map(h => <li key={h} className="flex justify-between gap-3"><span>{h}</span><span className="text-11 text-slate-400 tabular-nums">{h.length}/30</span></li>)}</ul>
                <div className="text-12 font-semibold text-slate-500 mb-1">Descriptions ({g.descriptions.length}/4)</div>
                <ul className="text-13 text-slate-800 space-y-1">{g.descriptions.map(d => <li key={d} className="flex justify-between gap-3"><span>{d}</span><span className="text-11 text-slate-400 tabular-nums">{d.length}/90</span></li>)}</ul>
              </Card>))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card title="Extensions to add"><List items={p.extensions} /></Card>
            <Card title="Before you launch"><List items={p.checklist} /></Card>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Questions / prompt research
function Questions({ b }) {
  const [busy, error, run] = useAction();
  const saved = useApi(`/businesses/${b.id}/tools/questions/saved`);
  const geo = useApi(`/businesses/${b.id}/geo`);
  const [fresh, setFresh] = useState(null);
  const [added, setAdded] = useState(() => new Set());
  const [toast, toastNode] = useToast();
  const res = fresh || saved.data;
  const tracked = useMemo(() => new Set([...(geo.data?.prompts || []).map(p => String(p.prompt).toLowerCase()), ...[...added].map(x => x.toLowerCase())]), [geo.data, added]);
  const has = Boolean(res?.items?.length);
  const go = () => run('q', async () => setFresh(await api(`/businesses/${b.id}/tools/questions`, { method: 'POST', body: {} })));
  const track = (q) => run(`t${q}`, async () => { await api(`/businesses/${b.id}/geo/prompts`, { method: 'POST', body: { prompt: q } }); setAdded(s => new Set(s).add(q)); toast('Added to AI Search Visibility prompts'); });
  const when = res?.fetched_at ? new Date(res.fetched_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  return (
    <div className="space-y-4">
      <Card title="What people ask about your business" subtitle="Questions and related searches Google shows for your tracked keywords. Answer them on your site, and track them as prompts in AI answers"
        action={<Button variant="primary" icon={Sparkles} busy={busy === 'q'} onClick={go}>{has ? 'Find new questions' : 'Find questions'}</Button>}>
        <p className="text-12.5 text-slate-500">{has ? `Saved ${when ? `on ${when}` : ''}: this list opens every time without searching. A new search adds only the questions you do not have yet.` : 'Uses one Google search credit per keyword (up to five keywords). Results are saved, so you only search once.'}</p>
        <ErrorNote>{error}</ErrorNote>
      </Card>
      {!saved.data && !fresh && !saved.error && <div className="h-32 animate-pulse rounded-xl bg-slate-100" />}
      {res && (saved.data || fresh) && (
        <Card title={`${res.items.length} questions and searches`} subtitle={res.keywords?.length ? `From: ${res.keywords.join(', ')}` : ''} pad={false}>
          {res.items.length ? (
            <ul className="divide-y divide-slate-100">{res.items.map(i => (
              <li key={i.question} className="px-5 py-3 flex flex-wrap items-center gap-3 text-13">
                <span className="flex-1 min-w-[240px] text-slate-900">{i.question}<span className="block text-11.5 text-slate-400">{i.kind} · for “{i.keyword}”</span></span>
                {tracked.has(i.question.toLowerCase()) ? <Badge tone="green"><Check size={11} /> Tracking</Badge> : <Button size="sm" icon={Plus} busy={busy === `t${i.question}`} onClick={() => track(i.question)}>Track in AI answers</Button>}
              </li>))}</ul>
          ) : <Empty>{fresh ? 'Google showed no questions for these keywords.' : 'No questions saved yet. Press “Find questions”.'}</Empty>}
        </Card>
      )}
      {toastNode}
    </div>
  );
}

const shell = (title, subtitle, Body, step) => function ToolPage() { return <SeoShell step={step} title={title} subtitle={subtitle}>{(b) => <Body key={b.id} b={b} />}</SeoShell>; };
export const SeoBriefPage = shell('SEO Brief Generator', 'A content brief for any keyword: what ranks, what people ask, and an outline to beat it', Brief, 'content');
export const SocialPosterPage = shell('Social Poster', 'Draft posts for each network from one idea, kept inside every network\'s length limit', Social);
export const AdsAssistantPage = shell('Ads Launch Assistant', 'A Google Ads search campaign plan for your business: ad groups, keywords and ads to review and build', Ads);
export const AiQuestionsPage = shell('Prompt Research', 'The questions people ask Google about your business, to answer on your site and track in AI assistants', Questions);

/** A page the layout lists that needs an outside data source: says what it will do, what it needs, and where to go meanwhile. */
export function FeaturePage() {
  const { slug } = useParams();
  const f = FEATURES[slug];
  if (!f) return <Navigate to="/dashboard" replace />;
  if (TRAFFIC_VIEWS[slug]) return <SeoShell title={f.title} subtitle={f.does}>{(b) => <OwnTraffic b={b} slug={slug} />}</SeoShell>;
  return (
    <SeoShell title={f.title} subtitle={f.does} needsBusiness={false}>
      <Card>
        <div className="flex items-start gap-4">
          <span className="w-11 h-11 rounded-full bg-indigo-50 text-indigo-500 flex items-center justify-center shrink-0"><PlugZap size={20} /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><h2 className="text-16 font-semibold text-slate-900">Not connected yet</h2><Badge tone="amber">Needs a data source</Badge></div>
            <p className="text-13 text-slate-600 mt-1">{f.does}</p>
            <div className="mt-4 rounded bg-slate-50 px-4 py-3 text-13 text-slate-700"><b className="text-slate-900">What it needs: </b>{f.needs}</div>
            <p className="text-12.5 text-slate-500 mt-3">Nothing is estimated here: a figure appears only when a real source supplies it.</p>
            <Link to={f.alt.to} className="mt-4 h-10 px-4 rounded inline-flex items-center gap-2 text-13 font-semibold bg-indigo-500 text-white hover:bg-indigo-600">Use {f.alt.label} meanwhile <ArrowRight size={14} /></Link>
          </div>
        </div>
      </Card>
    </SeoShell>
  );
}
