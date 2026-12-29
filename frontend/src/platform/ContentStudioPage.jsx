import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DataTable, { downloadCsv, IntentPill, KdDot } from './DataTable';
import { Link } from 'react-router-dom';
import { Sparkles, Check, ChevronRight, Globe, ShieldCheck, AlertTriangle, RefreshCw, FileText, Plus, CalendarDays, TrendingUp, TrendingDown, Search, Clock, ArrowUpRight, CheckCircle2, Send, ExternalLink, Layers, Code, Eye, Download, Megaphone, ClipboardPaste } from 'lucide-react';
import { SeoShell, Card, Tabs, Badge, Button, Field, inputCls, areaCls, useToast, useAction, useUrlTab, useDoubleConfirm, ErrorNote } from './SeoUi';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip } from 'recharts';
import { api, fmt, useApi, usePoll } from './seoApi';
import SitePublishPanel, { postStatusOf, canDeletePost, useDeleteWebsitePost } from './SitePublishPanel';
import FeaturedImageField, { featuredOf } from './FeaturedImageField';
import BlogImageAnalysis from './BlogImageAnalysis';
import SeoChecklist from './SeoChecklist';
import { ResearchBriefStep, WorkflowPanel, runResearch } from './SeoWorkflow';
import ReactSitePanel from './ReactSitePanel';
import HtmlSitePanel from './HtmlSitePanel';
import { DEVICES, ScaledSiteFrame, widthOf } from './FinalReview';
import NextSitePanel from './NextSitePanel';
import RegenerateContent, { SeoField, AiFieldButton } from './RegenerateContent';
import { PUB_STATUS, PublishingCalendar, ScheduleModal, cancelSchedule, retrySchedule, scheduleText } from './ArticleScheduling';
import PostedBlogs from './PostedBlogs';
import { LayoutCheckCard, ResumeCard, ArticleDownloads } from './BlogFlow';
import PromoteBlogs from './PromoteBlogs';
import ManualBlogModal from './ManualBlogModal';
import { slugify, highlightHtml, splitKeywords, crumb, MARK_STYLE, paragraphCoverage, brandOf } from './keywordHighlight';
import Select from '../components/Select';


const STEPS = ['Topic & Intent', 'AI Draft', 'Images & Analysis', 'Real Details', 'Quality Checks', 'Publish & Schedule'];
const PUBLISH_STEP = STEPS.length - 1;

const stripTags = (html) => String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const wordsOf = (t) => (String(t).match(/[\p{L}\p{N}'’-]+/gu) || []);
const digitsOnly = (t) => String(t || '').replace(/\D/g, '');

/**
 * Checks computed from the draft itself (no scores are invented): each one passes or fails on what is in the text right now.
 * `bench` is the real word count of the top Google results (median), when it was fetched.
 */
function qualityChecks({ draft, title, metaDescription, keyword, benchMedian }) {
  const text = stripTags(draft);
  const words = wordsOf(text);
  const kw = String(keyword || '').trim().toLowerCase();
  const has = (hay) => Boolean(kw) && norm(hay).includes(norm(kw));
  const headings = [...String(draft || '').matchAll(/<h[2-3]\b[^>]*>([\s\S]*?)<\/h[2-3]>/gi)].map(m => stripTags(m[1]));
  const mdHeadings = [...String(draft || '').matchAll(/^#{2,3}\s+(.+)$/gm)].map(m => m[1]);
  const heads = [...headings, ...mdHeadings];
  const first100 = words.slice(0, 100).join(' ');
  const sentences = text.split(/(?<=[.!?])\s+/).filter(x => wordsOf(x).length > 2);
  const avgSentence = sentences.length ? Math.round(words.length / sentences.length) : 0;
  const target = benchMedian || 0;
  const lo = target ? Math.round(target * 0.8) : 800;
  const out = [
    { id: 'title-kw', label: 'The keyword is in the SEO title', ok: has(title), fix: 'Put the main keyword in the title, near the start.' },
    { id: 'title-len', label: 'The SEO title is 30 to 60 characters', ok: String(title || '').trim().length >= 30 && String(title || '').trim().length <= 60, detail: `${String(title || '').trim().length} characters`, fix: 'Shorter titles are not cut off in Google results.' },
    { id: 'meta', label: 'The meta description is 70 to 160 characters and has the keyword', ok: String(metaDescription || '').trim().length >= 70 && String(metaDescription || '').trim().length <= 160 && has(metaDescription), detail: `${String(metaDescription || '').trim().length} characters`, fix: 'It is the text under the title in Google.' },
    { id: 'intro-kw', label: 'The keyword is in the first 100 words', ok: has(first100), fix: 'Say what the page is about, using the keyword, in the opening paragraph.' },
    { id: 'head-kw', label: 'The keyword is in at least one heading', ok: heads.some(h => has(h)), fix: 'Use the keyword in one H2 or H3.' },
    { id: 'heads', label: 'There are at least 3 sub-headings', ok: heads.length >= 3, detail: `${heads.length} found`, fix: 'Break the article into sections with H2/H3 headings.' },
    { id: 'length', label: target ? `Length is close to the top Google results (about ${target} words)` : 'The article is at least 800 words', ok: words.length >= lo, detail: `${words.length} words${target ? `, top results: ${target}` : ''}`, fix: target ? 'The pages that rank are about this long.' : 'Longer, useful articles tend to rank better.' },
    { id: 'faq', label: 'There is a FAQ section', ok: /faq|frequently asked|common questions/i.test(`${heads.join(' ')} ${text.slice(0, 4000)}`) || heads.some(h => /\?$/.test(h.trim())), fix: 'Add 3 to 5 real customer questions with short answers.' },
    { id: 'links', label: 'There is a link or a call to action', ok: /<a\s[^>]*href=|\]\(https?:|https?:\/\/|call |contact|book |visit /i.test(draft || ''), fix: 'Tell the reader what to do next: call, book or visit.' },
    { id: 'read', label: 'Sentences are short enough to read easily (about 22 words or fewer on average)', ok: Boolean(avgSentence) && avgSentence <= 22, detail: avgSentence ? `${avgSentence} words per sentence` : 'no text yet', fix: 'Split long sentences.' },
    { id: 'todo', label: 'No unfinished placeholders are left in the text', ok: !/\[(write|add|insert|todo|tbd)[^\]]*\]|lorem ipsum/i.test(draft || ''), fix: 'Replace every [Write about…] or [Add…] note with real details.' }
  ];
  return out;
}

/** The facts the article should use come from the business's own profile: nothing is made up here. */
function realDetailChecks(b, draft) {
  const flat = norm(stripTags(draft));
  const body = digitsOnly(stripTags(draft));
  const inText = (t) => Boolean(t) && flat.includes(norm(t));
  const services = (b.services || []).map(x => x?.name).filter(Boolean);
  const phone = digitsOnly(b.phone).slice(-9);
  const rows = [
    { id: 'name', label: 'The business name is mentioned', value: b.name, ok: inText(b.name) },
    { id: 'place', label: 'The city or area is mentioned', value: [b.area, b.city].filter(Boolean).join(', '), ok: Boolean(b.city) && (inText(b.city) || inText(b.area)) },
    { id: 'phone', label: 'The phone number is in the text', value: b.phone, ok: phone.length >= 7 && body.includes(phone) },
    { id: 'site', label: 'The website address is in the text', value: b.website, ok: Boolean(b.website) && flat.includes(norm(String(b.website).replace(/^https?:\/\//, '').replace(/\/$/, ''))) },
    { id: 'service', label: 'At least one of your services is named', value: services.slice(0, 4).join(', '), ok: services.some(inText) }
  ];
  return rows.filter(r => r.value);
}

// How many times a keyword appears (as a phrase, ignoring case and punctuation) in the title, meta description and body.
const norm = (t) => ` ${(String(t).toLowerCase().match(/\w+/g) || []).join(' ')} `;
const countIn = (text, kw) => { const k = norm(kw); return k.trim() ? norm(text).split(k).length - 1 : 0; };

const ratio = (g) => (/^\+\d+%$/.test(g || '') ? parseInt(g, 10) : null);
/**
 * 1. Trending Topics Discovery Module: Google Ads Keyword Planner ideas, validated by GET /keyword-planner/topics (spam removed, duplicates merged,
 *    relevance to the seed and the business, growth from 3-month averages, a confidence for each trend, intent, paid competition and CPC).
 *    Top = most searched, Rising = grew most. SEO difficulty is checked on request and kept (the same store the other keyword screens use).
 */
// Countries the Keyword Planner lookup supports (same list as the backend's GEO_TARGETS).
const KP_COUNTRIES = { IN: 'India', US: 'United States', GB: 'United Kingdom', AU: 'Australia', CA: 'Canada', AE: 'UAE', SG: 'Singapore', DE: 'Germany', FR: 'France', NZ: 'New Zealand', ZA: 'South Africa', SA: 'Saudi Arabia', NG: 'Nigeria', KE: 'Kenya', PK: 'Pakistan', BD: 'Bangladesh', LK: 'Sri Lanka', MY: 'Malaysia', PH: 'Philippines' };
// Rough spelling closeness (shared letter pairs) for the "Did you mean" hint.
const bigrams = (s) => { const t = s.toLowerCase().replace(/\s+/g, ' '); const m = new Map(); for (let i = 0; i < t.length - 1; i++) m.set(t.slice(i, i + 2), (m.get(t.slice(i, i + 2)) || 0) + 1); return m; };
const similarity = (a, c) => { const x = bigrams(a), y = bigrams(c); let hit = 0, tot = 0; x.forEach((n, k) => { hit += Math.min(n, y.get(k) || 0); tot += n; }); y.forEach(n => { tot += n; }); return tot ? (2 * hit) / tot : 0; };
const INTENT_LABEL = { informational: 'Informational', commercial: 'Commercial', transactional: 'Transactional', navigational: 'Navigational', local: 'Local' };
const CONF = { high: ['High', 'green'], medium: ['Medium', 'amber'], low: ['Low', 'gray'] };
const CONF_RANK = { high: 2, medium: 1, low: 0 };
const CONF_REASON = {
  no_volume: 'No searches recorded',
  low_volume: 'Few searches a month, so percentages swing a lot',
  insufficient_history: 'Not enough monthly history to compare',
  possible_rounding: 'The change is within one of Keyword Planner’s rounding steps'
};
const COMP = { LOW: ['Low', 'green'], MEDIUM: ['Medium', 'amber'], HIGH: ['High', 'red'] };
const SPAM_LABEL = { gambling: 'gambling spam', adult: 'adult spam', piracy: 'piracy spam', spam_code: 'spam site name' };
const rupees = (v) => (v ? `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : null); // Planner bids are in the Ads account's currency (₹), as on Keyword Research
const kwKey = (k) => String(k || '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
// One rule for the trend everywhere (summary badge and the Change column): within ±10% is stable, and a percentage is shown rounded, 0 without a sign.
const trendOf = (v) => (v == null ? null : Math.round(v) >= 10 ? 'rising' : Math.round(v) <= -10 ? 'declining' : 'stable');

function TrendingTopicsTab({ b, onSelectTopic }) {
  const [selected, setSelected] = useState({});  // keyword -> { keyword, rising }
  const pickedCount = Object.keys(selected).length;
  const toggle = (t) => setSelected(m => {
    const n = { ...m };
    if (n[t.title]) delete n[t.title];
    else if (Object.keys(n).length < 10) n[t.title] = { keyword: t.title, rising: t.category === 'rising' || t.category === 'breakout' };
    return n;
  });
  const [typed, setTyped] = useState('');
  const tracked = useApi(`/businesses/${b.id}/keywords`);
  const rawSeeds = useMemo(
    () => [...new Set([...(tracked.data?.keywords || []).map(k => k.keyword), ...(b.seeds || [])].map(s => String(s || '').trim()).filter(Boolean))].slice(0, 24),
    [tracked.data, b.seeds]
  );

  // "Topics for" chips: spam, and keywords unrelated to the business, are held back. Read-only: the tracked keywords themselves are never changed.
  const seedsKey = rawSeeds.join('\n');
  const [screen, setScreen] = useState({ key: null, verdict: {} });
  const [showHiddenSeeds, setShowHiddenSeeds] = useState(false);
  useEffect(() => {
    if (tracked.loading && !tracked.data) return; // wait for the tracked keywords, or the first chip would change under the search
    if (!rawSeeds.length) { setScreen({ key: seedsKey, verdict: {} }); return undefined; }
    let live = true;
    api('/keyword-planner/screen', { method: 'POST', body: { keywords: rawSeeds, business_id: b.id } })
      .then(r => { if (live) setScreen({ key: seedsKey, verdict: Object.fromEntries((r.keywords || []).map(v => [v.keyword, v])) }); })
      .catch(() => { if (live) setScreen({ key: seedsKey, verdict: {} }); }); // screening unavailable: the chips show as before
    return () => { live = false; };
  }, [seedsKey, b.id, tracked.loading]); // eslint-disable-line react-hooks/exhaustive-deps
  const screened = screen.key === seedsKey;
  const verdict = screened ? screen.verdict : {};
  const goodSeeds = rawSeeds.filter(s => !verdict[s]?.hidden);
  const baseSeeds = goodSeeds.length ? goodSeeds : rawSeeds.filter(s => !verdict[s]?.spam); // no chip matched the business: only spam is held back
  const heldSeeds = rawSeeds.filter(s => !baseSeeds.includes(s));
  const seeds = baseSeeds.slice(0, 6);
  const seedTitle = (s) => (verdict[s]?.spam ? `Hidden: looks like ${SPAM_LABEL[verdict[s].reason] || 'spam'}` : verdict[s]?.hidden ? `Hidden: ${verdict[s].business_basis || 'not related to this business'}` : undefined);

  const [picked, setPicked] = useState('');
  const seed = picked || (screened ? seeds[0] || '' : '');
  const doSearch = () => { const q = typed.trim().toLowerCase(); if (q) setPicked(q); };
  const [country, setCountry] = useState(String(b.country || 'IN').toUpperCase()); // search location (Keyword Planner geo target)
  const [range, setRange] = useState(12); // months the average covers; the change is always the last 3 months against the 3 before
  const [showLow, setShowLow] = useState(false); // low-confidence trends (few searches, short history) stay out of Rising until asked for
  const [showWeak, setShowWeak] = useState(false); // ideas unrelated to the seed and the business stay out until asked for
  const places = [b.city, b.area].filter(Boolean).join(',');
  const trend = useApi(seed ? `/keyword-planner/topics?keyword=${encodeURIComponent(seed)}&limit=50&country=${country}&business_id=${b.id}${places ? `&places=${encodeURIComponent(places)}` : ''}` : null);
  const noData = trend.error?.status === 404; // Planner has no ideas for this seed: an empty result, not a failure
  const all = useMemo(() => (!noData && trend.data?.keywords) || [], [noData, trend.data]);
  const ideas = useMemo(() => (showWeak ? all : all.filter(r => !r.hidden_by_default)), [all, showWeak]);
  const weakCount = all.filter(r => r.hidden_by_default).length;
  const seedIdea = all.find(r => kwKey(r.keyword) === kwKey(trend.data?.seed_keyword));

  // SEO difficulty: worked out from the live Google results only when asked (one keyword, or the selected ones), and kept per country.
  const [kd, setKd] = useState({}); // `${country}|${keyword}` -> { state: 'loading' | 'done' | 'error', score }
  const kdBusy = useRef(new Set()); // lookups under way: a second click never sends the same keyword again
  useEffect(() => { // scores already checked for this business arrive with the topics and are shown without a new lookup
    const kept = {};
    all.forEach(r => { if (r.seo_difficulty?.score != null) kept[`${trend.data?.country || country}|${kwKey(r.keyword)}`] = { state: 'done', score: r.seo_difficulty.score }; });
    if (Object.keys(kept).length) setKd(m => ({ ...kept, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v.state !== 'error')) }));
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  const kdOf = (k) => kd[`${country}|${kwKey(k)}`];
  const checkKd = async (keywords) => {
    const c = country;
    const want = [...new Set(keywords.map(kwKey))].filter(k => !kdBusy.current.has(`${c}|${k}`) && kd[`${c}|${k}`]?.state !== 'done');
    if (!want.length) return;
    want.forEach(k => kdBusy.current.add(`${c}|${k}`));
    setKd(m => ({ ...m, ...Object.fromEntries(want.map(k => [`${c}|${k}`, { state: 'loading' }])) }));
    for (let i = 0; i < want.length; i += 6) { // the batch endpoint takes 6 at a time
      const chunk = want.slice(i, i + 6);
      let results = [];
      try { results = (await api(`/businesses/${b.id}/seo/keyword-difficulty/batch`, { method: 'POST', body: { keywords: chunk, country: c }, timeout: 240000 })).results || []; } catch { /* each keyword shows Unavailable with a retry */ }
      const byKw = Object.fromEntries(results.map(r => [kwKey(r.keyword), r]));
      setKd(m => ({ ...m, ...Object.fromEntries(chunk.map(k => [`${c}|${k}`, byKw[k]?.score != null ? { state: 'done', score: byKw[k].score } : { state: 'error' }])) }));
      chunk.forEach(k => kdBusy.current.delete(`${c}|${k}`));
    }
  };

  const pctLabel = (v) => { if (v == null) return null; const n = Math.round(v); return n === 0 ? '0%' : `${n > 0 ? '+' : '−'}${Math.abs(n)}%`; };
  // Average for the chosen period: 12 months is the last year's average; 6 / 3 use only those last months of the monthly history.
  const periodAvg = (r) => {
    const v = (r.monthly_search_volumes || []).slice(-range).map(m => m.monthly_searches);
    return range === 12 || v.length < range || v.some(x => x == null) ? r.avg_monthly_searches : Math.round(v.reduce((s, x) => s + x, 0) / v.length);
  };
  const toTopic = (r, category) => ({
    id: `${category}-${r.keyword}`, title: r.keyword, category, velocity: pctLabel(r.growth_3m), score: periodAvg(r), competition: r.paid_competition,
    intent: INTENT_LABEL[r.intent] || r.intent, source: 'Google Keyword Planner',
    change: r.growth_3m, yoy: r.growth_yoy, confidence: r.confidence, reasons: r.confidence_reasons || [], intentBasis: r.intent_basis, cpcLow: r.cpc_low, cpcHigh: r.cpc_high,
    rawIntent: r.intent, volume: r.avg_monthly_searches
  });
  // Top = most-searched ideas; Rising = ideas whose 3-month average grew most (low-confidence ones only when asked for).
  const topQueries = useMemo(() => [...ideas].sort((a, c) => (periodAvg(c) || 0) - (periodAvg(a) || 0)).slice(0, 20).map(r => toTopic(r, 'top')), [ideas, range]); // eslint-disable-line react-hooks/exhaustive-deps
  const growing = ideas.filter(r => r.growth_3m != null && r.growth_3m > 0);
  const lowRising = growing.filter(r => !r.rising_eligible).length;
  const risingQueries = useMemo(() => growing.filter(r => showLow || r.rising_eligible).sort((a, c) => c.growth_3m - a.growth_3m).slice(0, 20).map(r => toTopic(r, 'rising')), [ideas, range, showLow]); // eslint-disable-line react-hooks/exhaustive-deps
  const topics = [...risingQueries, ...topQueries];

  // Opening the writer: the topic becomes the first target keyword; the Keyword Planner ideas feed the keyword generator.
  const relatedAll = [...new Set(topics.map(t => t.title))];
  const openWriter = (t, others = []) => onSelectTopic({ ...t, related: relatedAll, selected: others });
  const createFromSelection = () => {
    const [first, ...rest] = Object.keys(selected);
    openWriter(topics.find(t => t.title === first) || { title: first }, rest);
  };

  // Save to My Keywords: the same save as the other keyword screens (POST /keywords). Only keywords not saved yet are sent, so a saved keyword's
  // own details are never changed; the list of chips is not reloaded, so the table stays on this search.
  const [savedNow, setSavedNow] = useState({}); // kwKey -> true, saved from this page
  const [saving, setSaving] = useState({});     // kwKey -> true while its save runs
  const [saveNote, setSaveNote] = useState(null); // { ok, text }
  const savedKeys = useMemo(() => new Set((tracked.data?.keywords || []).map(k => kwKey(k.keyword))), [tracked.data]);
  const isSaved = (title) => savedKeys.has(kwKey(title)) || Boolean(savedNow[kwKey(title)]);
  const saveKeywords = async (list) => {
    const todo = [...new Map(list.filter(t => t?.title && !isSaved(t.title) && !saving[kwKey(t.title)]).map(t => [kwKey(t.title), t])).values()];
    if (!todo.length) { setSaveNote({ ok: true, text: 'Already in My Keywords.' }); return; }
    const keys = todo.map(t => kwKey(t.title));
    setSaving(m => ({ ...m, ...Object.fromEntries(keys.map(k => [k, true])) }));
    try {
      const r = await api(`/businesses/${b.id}/keywords`, { method: 'POST', timeout: 120000, body: todo.map(t => ({
        keyword: t.title, volume: t.volume ?? null, intent: t.rawIntent || null, uses: ['blog'],
        source: { kind: 'topic_finder', label: `Topic Finder: ${seed}`, detail: 'Google Keyword Planner idea', at: new Date().toISOString().slice(0, 10) }
      })) });
      setSavedNow(m => ({ ...m, ...Object.fromEntries(keys.map(k => [k, true])) }));
      const n = r?.added ?? todo.length;
      setSaveNote({ ok: true, text: `${n} keyword${n === 1 ? '' : 's'} saved to My Keywords${todo.length > n ? ` (${todo.length - n} already there)` : ''}.` });
    } catch (e) {
      setSaveNote({ ok: false, text: `Not saved: ${e.message || e}` });
    } finally {
      setSaving(m => { const n = { ...m }; keys.forEach(k => delete n[k]); return n; });
    }
  };

  const MON = { JANUARY: 'Jan', FEBRUARY: 'Feb', MARCH: 'Mar', APRIL: 'Apr', MAY: 'May', JUNE: 'Jun', JULY: 'Jul', AUGUST: 'Aug', SEPTEMBER: 'Sep', OCTOBER: 'Oct', NOVEMBER: 'Nov', DECEMBER: 'Dec' };
  const hist = seedIdea?.monthly_search_volumes || [];
  const pts = hist.map(m => ({ date: `${MON[m.month] || String(m.month).slice(0, 3)} '${String(m.year).slice(2)}`, value: m.monthly_searches || 0 }));
  const ch = seedIdea?.growth_3m ?? null;
  const classification = trendOf(ch);
  const reasonsText = (rs) => (rs || []).map(r => CONF_REASON[r] || r).join('; ');
  const tableFor = (rows, id) => (
    <DataTable bare rows={rows} rowKey={x => x.id} pageSize={10} sizes={[10, 20, 50]} exportName={`${id}-queries-${siteStem(b)}`} label="queries" searchPlaceholder="Search queries" minWidth={760} columnsMenu={false}
      initialSort={id === 'rising' ? { key: 'change', dir: 'desc' } : { key: 'searches', dir: 'desc' }}
      rowClass={x => (selected[x.title] ? 'bg-indigo-50' : 'bg-white hover:bg-slate-50')} // solid backgrounds: the sticky Query cell takes its row's colour
      empty={id === 'rising' && lowRising && !showLow
        ? <span>No rising queries with reliable data. <button type="button" onClick={() => setShowLow(true)} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Show {lowRising} low-confidence</button></span>
        : 'Nothing found.'}
      filters={[
        { id: 'intent', label: 'Intent', options: [...new Set(rows.map(x => x.intent).filter(Boolean))].sort().map(x => [x, x]), test: (x, v) => x.intent === v },
        { id: 'change', label: 'Change', options: [['up', 'Growing'], ['30', 'Over +30%']], test: (x, v) => (v === 'up' ? x.change != null && x.change > 0 : x.change != null && x.change >= 30) },
        { id: 'conf', label: 'Confidence', options: [['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].filter(([v]) => rows.some(x => x.confidence === v)), test: (x, v) => x.confidence === v },
        { id: 'comp', label: 'Paid competition', options: [['LOW', 'Low'], ['MEDIUM', 'Medium'], ['HIGH', 'High']], test: (x, v) => x.competition === v }
      ].filter(f => f.options.length > 1)}
      columns={[
        {
          id: 'pick', label: 'Select', csv: false, className: 'pl-4 pr-1 py-2 w-8', thClass: 'pl-4 pr-1 py-2.5 w-8', header: <span className="sr-only">Select</span>,
          cell: x => <input type="checkbox" className="w-4 rounded text-indigo-600 focus:ring-0 cursor-pointer" checked={Boolean(selected[x.title])} onChange={() => toggle(x)} aria-label={`Select ${x.title}`} title="Select to write an article or save to My Keywords (up to 10)" />
        },
        { id: 'query', header: 'Query', value: x => x.title, className: 'px-3 py-2 text-slate-800 sticky left-0 z-[1] bg-inherit min-w-[190px] max-w-[260px] shadow-[inset_-1px_0_0_rgb(241_245_249)]', thClass: 'px-3 py-2 sticky left-0 z-[2] bg-slate-50' },
        { id: 'searches', header: 'Searches / mo', right: true, first: 'desc', value: x => x.score ?? null, className: 'px-2 py-2 tabular-nums text-slate-600 whitespace-nowrap', cell: x => (x.score != null ? fmt(x.score) : <span className="text-slate-300">—</span>) },
        {
          id: 'change', header: 'Change', csv: false, right: true, first: 'desc', value: x => (x.change == null ? null : Math.round(x.change)), className: 'px-2 py-2 text-right whitespace-nowrap',
          tip: { what: 'Average searches of the last 3 months against the 3 months before (within ±10% counts as stable)', from: 'Google Keyword Planner monthly figures' },
          cell: x => {
            if (x.change == null) return <span className="text-slate-300" title="Not enough monthly history to compare">—</span>;
            const t = trendOf(x.change);
            return <span title={`${t === 'stable' ? 'Stable' : t === 'rising' ? 'Rising' : 'Declining'} · year on year: ${x.yoy != null ? pctLabel(x.yoy) : 'not enough history'}`} className={`inline-flex items-center gap-0.5 text-12 font-semibold tabular-nums ${t === 'rising' ? 'text-emerald-700' : t === 'declining' ? 'text-red-600' : 'text-slate-500'}`}>{t === 'rising' ? <TrendingUp size={11} /> : t === 'declining' ? <TrendingDown size={11} /> : null}{pctLabel(x.change)}</span>;
          }
        },
        {
          id: 'conf', header: 'Confidence', csv: false, first: 'desc', value: x => CONF_RANK[x.confidence] ?? null, className: 'px-2 py-2 whitespace-nowrap',
          tip: { what: 'How far the change can be trusted', why: 'Small volumes, short history and Keyword Planner’s rounding steps make percentages unreliable' },
          cell: x => (CONF[x.confidence] ? <span title={reasonsText(x.reasons) || 'Enough searches and history; the change is larger than Planner’s rounding'}><Badge tone={CONF[x.confidence][1]}>{CONF[x.confidence][0]}</Badge></span> : <span className="text-slate-300">—</span>)
        },
        // id is not "intent": DataTable draws a column with that id as a one-letter chip; here the full word shows, with the rule that decided it on hover
        { id: 'search_intent', header: 'Intent', value: x => x.intent || null, className: 'px-2 py-2 whitespace-nowrap', cell: x => (x.intent ? <span title={x.intentBasis ? `${x.intent}: ${x.intentBasis}` : x.intent}><IntentPill value={x.intent} /></span> : <span className="text-slate-300">—</span>) },
        {
          id: 'comp', header: 'Paid competition (Ads)', csv: false, value: x => ({ LOW: 0, MEDIUM: 1, HIGH: 2 })[x.competition] ?? null, className: 'px-2 py-2 whitespace-nowrap',
          tip: { what: 'How many advertisers bid on this search in Google Ads', why: 'It is not how hard it is to rank organically', from: 'Google Keyword Planner' },
          cell: x => (COMP[x.competition] ? <Badge tone={COMP[x.competition][1]}>{COMP[x.competition][0]}</Badge> : <span className="text-slate-300">—</span>)
        },
        {
          id: 'cpc', header: 'CPC (Ads)', csv: false, right: true, first: 'desc', value: x => x.cpcHigh || null, className: 'px-2 py-2 tabular-nums text-12 text-slate-600 whitespace-nowrap',
          tip: { what: 'Top-of-page bid range advertisers pay per click', from: 'Google Keyword Planner' },
          cell: x => (x.cpcHigh ? `${rupees(x.cpcLow) || '₹0'} – ${rupees(x.cpcHigh)}` : <span className="text-slate-300">—</span>)
        },
        { id: 'x_change', header: 'Change over 3 months (%)', hide: true, value: x => (x.change == null ? '' : x.change) },
        { id: 'x_yoy', header: 'Change year on year (%)', hide: true, value: x => (x.yoy == null ? '' : x.yoy) },
        { id: 'x_conf', header: 'Confidence', hide: true, value: x => (CONF[x.confidence] ? CONF[x.confidence][0] : '') },
        { id: 'x_conf_why', header: 'Confidence notes', hide: true, value: x => reasonsText(x.reasons) },
        { id: 'x_comp', header: 'Paid competition (Ads)', hide: true, value: x => (COMP[x.competition] ? COMP[x.competition][0] : '') },
        { id: 'x_cpc_low', header: 'CPC low (₹)', hide: true, value: x => x.cpcLow ?? '' },
        { id: 'x_cpc_high', header: 'CPC high (₹)', hide: true, value: x => x.cpcHigh ?? '' },
        { id: 'draft', header: 'Action', right: true, csv: false, className: 'px-3 py-2  whitespace-nowrap', thClass: 'px-3 py-2.5', cell: x => (
          <span className="inline-flex items-center gap-3">
            {isSaved(x.title)
              ? <span className="text-12 font-semibold text-emerald-700" title="In My Keywords">Saved</span>
              : saving[kwKey(x.title)]
                ? <span className="inline-flex items-center gap-1 text-12 text-slate-500"><RefreshCw size={11} className="animate-spin" />Saving…</span>
                : <button type="button" onClick={() => saveKeywords([x])} title="Save this query to My Keywords" className="text-12 font-semibold text-slate-600 hover:text-indigo-700 hover:underline cursor-pointer">Save</button>}
            <button type="button" onClick={() => openWriter(x)} title="Create the brief and a draft for this query" className="text-12 font-semibold text-indigo-700 hover:underline cursor-pointer">Write it</button>
          </span>
        ) }
      ]} />
  );
  const d = trend.data;
  const spamCount = d?.rejected?.length || 0;
  const selectedUnsaved = Object.keys(selected).filter(k => !isSaved(k));
  return (
    <div className="space-y-3">
      {/* One toolbar: search, the seed keywords, and where the numbers come from */}
      <div className="rounded-xl bg-white ring-1 ring-slate-200 px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <form onSubmit={e => { e.preventDefault(); doSearch(); }} role="search" className="flex gap-2 flex-1 min-w-[260px] max-w-xl">
          <label className="relative flex-1"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input type="text" placeholder="A keyword to find topics for (e.g. wedding dress rental)" aria-label="Keyword to find topics for" value={typed} onChange={e => setTyped(e.target.value)} className="w-full h-9 pl-9 pr-3 text-13 bg-white ring-1 ring-inset ring-slate-300 focus:ring-2 focus:ring-indigo-500 rounded-lg outline-none" /></label>
          <Button type="submit" variant="primary" icon={Search} disabled={!typed.trim()}>Search</Button>
        </form>
        {(seeds.length > 0 || heldSeeds.length > 0) && (
          <div className="flex flex-wrap items-center gap-1.5 text-12"><span className="text-slate-500">Topics for</span>
            {[...seeds, ...(showHiddenSeeds ? heldSeeds.slice(0, 12) : [])].map(x => {
              const held = !seeds.includes(x);
              return <button key={x} type="button" onClick={() => setPicked(x)} aria-pressed={x === seed} title={seedTitle(x)} className={`h-7 px-2.5 rounded-full font-semibold cursor-pointer ring-1 ring-inset ${x === seed ? 'bg-indigo-600 text-white ring-indigo-600' : held ? 'bg-slate-50 text-slate-400 ring-slate-200 border-dashed line-through decoration-slate-300' : 'bg-white text-slate-600 ring-slate-300 hover:bg-slate-50'}`}>{x}</button>;
            })}
            {heldSeeds.length > 0 && <button type="button" onClick={() => setShowHiddenSeeds(v => !v)} title="Spam, or keywords with no word in common with this business. Your tracked keywords are not changed." className="h-7 px-2 text-11.5 font-semibold text-slate-500 hover:text-indigo-700 cursor-pointer">{showHiddenSeeds ? 'Hide hidden' : `Show hidden (${heldSeeds.length})`}</button>}
          </div>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2 text-12 text-slate-600">
          <label className="inline-flex items-center gap-1.5">Location
            <Select value={country} onChange={e => setCountry(e.target.value)} aria-label="Search location" className="h-8 rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2 text-12">
              {Object.entries(KP_COUNTRIES).map(([c, n]) => <option key={c} value={c}>{n}</option>)}
            </Select>
          </label>
          <label className="inline-flex items-center gap-1.5">Period
            <Select value={range} onChange={e => setRange(Number(e.target.value))} aria-label="Period" className="h-8 rounded-lg ring-1 ring-inset ring-slate-300 bg-white px-2 text-12">
              <option value={3}>Last 3 months</option><option value={6}>Last 6 months</option><option value={12}>Last 12 months</option>
            </Select>
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer" title="Trends with few searches, short history or a change within Keyword Planner's rounding are left out of Rising queries unless this is on">
            <input type="checkbox" checked={showLow} onChange={e => setShowLow(e.target.checked)} className="w-3.5 rounded text-indigo-600 focus:ring-0 cursor-pointer" />Show low-confidence
          </label>
          <span className="inline-flex items-center gap-1.5 text-11.5 text-slate-500" title="Google Keyword Planner reports monthly figures, not weekly or daily"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />Google Keyword Planner · monthly data</span>
        </div>
      </div>

      {pickedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-indigo-50 ring-1 ring-indigo-200 text-12.5">
          <span className="text-indigo-900 font-semibold">{pickedCount} selected{pickedCount >= 10 ? ' (the most)' : ''} · starts with “{Object.keys(selected)[0]}”{pickedCount > 1 ? `, also: ${Object.keys(selected).slice(1).join(', ')}` : ''}</span>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setSelected({})}>Clear</Button>
            <Button size="sm" icon={Plus} onClick={() => saveKeywords(Object.keys(selected).map(k => topics.find(t => t.title === k) || { title: k }))} disabled={!selectedUnsaved.length || selectedUnsaved.every(k => saving[kwKey(k)])} title={selectedUnsaved.length ? 'Save the selected queries to My Keywords' : 'All the selected queries are already in My Keywords'}>Save to My Keywords{selectedUnsaved.length ? ` (${selectedUnsaved.length})` : ''}</Button>
            <Button size="sm" variant="ai" icon={Sparkles} onClick={createFromSelection}>Write an article</Button>
          </div>
        </div>
      )}
      {saveNote && <div role="status" className={`flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-12 ${saveNote.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}><span>{saveNote.text}{saveNote.ok && <> <Link to="/keyword-management/tracked" className="font-semibold underline">Open My Keywords</Link></>}</span><button type="button" onClick={() => setSaveNote(null)} aria-label="Close" className="cursor-pointer px-1 text-slate-500 hover:text-slate-800">×</button></div>}

      {!trend.loading && seed && d && !noData && all.length <= 2 && (() => {
        const close = seeds.filter(x => x.toLowerCase() !== seed.toLowerCase() && similarity(x, seed) >= 0.6).slice(0, 3);
        return (
          <div className="px-3 py-2 rounded-xl bg-amber-50 ring-1 ring-amber-200 text-12.5 text-amber-900">
            Very few results for “{seed}”. Check the spelling{close.length ? ' — did you mean ' : '.'}
            {close.map((x, i) => <React.Fragment key={x}>{i > 0 && ', '}<button type="button" onClick={() => { setTyped(x); setPicked(x); }} className="font-semibold underline cursor-pointer">{x}</button></React.Fragment>)}{close.length ? '?' : ''}
          </div>
        );
      })()}

      {trend.error && !noData && !trend.loading && <ErrorNote>Google Keyword Planner is not answering right now ({trend.error.message}). Try again in a minute.</ErrorNote>}

      {d && !noData && !trend.loading && (
        <div className="rounded-xl bg-white ring-1 ring-slate-200 p-4 grid grid-cols-1 md:grid-cols-[minmax(220px,300px)_minmax(0,1fr)] gap-x-6 gap-y-3 items-center">
          <div>
            <div className="flex items-center gap-2 text-14 font-semibold text-slate-900">“{d.seed_keyword}”{classification && <span className={`text-11.5 font-semibold capitalize px-2 py-0.5 rounded-full ${classification === 'rising' ? 'bg-emerald-50 text-emerald-700' : classification === 'declining' ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600'}`}>{classification}</span>}</div>
            <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 text-12">
              {[['Latest month', pts.length ? fmt(pts[pts.length - 1].value) : null], ['Average a month', seedIdea ? fmt(periodAvg(seedIdea)) : null],
                ['3-month change', pctLabel(ch), seedIdea?.growth_3m_note || (seedIdea?.recent_3m_avg != null ? `Average of the last 3 months ${fmt(Math.round(seedIdea.recent_3m_avg))} against ${fmt(Math.round(seedIdea.previous_3m_avg))} in the 3 before` : null)],
                ['Year on year', pctLabel(seedIdea?.growth_yoy), seedIdea?.growth_yoy_note || (seedIdea?.year_ago_3m_avg != null ? `Average of the last 3 months ${fmt(Math.round(seedIdea.recent_3m_avg))} against ${fmt(Math.round(seedIdea.year_ago_3m_avg))} in the same months a year earlier` : null)],
                ['Trend confidence', seedIdea && CONF[seedIdea.confidence] ? CONF[seedIdea.confidence][0] : null, reasonsText(seedIdea?.confidence_reasons)], ['Topics found', relatedAll.length]].map(([l, v, why]) => (
                <div key={l} title={why || undefined}><dt className="text-slate-500">{l}</dt><dd className="text-16 font-semibold tabular-nums text-slate-900">{v ?? '—'}</dd></div>))}
            </dl>
            {seedIdea?.confidence_reasons?.length > 0 && <p className="mt-2 text-11.5 text-slate-500"><span className="font-semibold text-slate-600">Why {CONF[seedIdea.confidence]?.[0].toLowerCase()} confidence:</span> {reasonsText(seedIdea.confidence_reasons)}.</p>}
            {(seedIdea?.growth_3m_note || seedIdea?.growth_yoy_note) && <p className="mt-1 text-11.5 text-slate-500">{[seedIdea.growth_3m_note && `3-month change: ${seedIdea.growth_3m_note}`, seedIdea.growth_yoy_note && `Year on year: ${seedIdea.growth_yoy_note}`].filter(Boolean).join(' · ')}.</p>}
          </div>
          {pts.length > 1 ? (
            <div className="h-36 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={pts} margin={{ top: 5, right: 8, left: -18, bottom: 0 }}>
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} minTickGap={24} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickLine={false} axisLine={false} width={48} tickFormatter={v => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : v)} />
                  <Tooltip formatter={(v) => [fmt(v), 'Searches']} />
                  <Line type="monotone" dataKey="value" name="Searches" stroke="#4f46e5" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : <p className="text-12.5 text-slate-500">No month-by-month figures for this keyword.</p>}
        </div>
      )}

      {d && !noData && !trend.loading && (spamCount > 0 || d.duplicates_merged > 0 || weakCount > 0 || d.history_note) && (
        <p className="px-1 text-12 text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-1">
          <ShieldCheck size={13} className="text-emerald-600" />
          <span>Checked {d.from_planner} Keyword Planner ideas</span>
          {spamCount > 0 && <span title={d.rejected.map(r => `${r.keyword} (${SPAM_LABEL[r.reason] || r.reason})`).join('\n')}>· {spamCount} spam removed</span>}
          {d.duplicates_merged > 0 && <span>· {d.duplicates_merged} duplicate{d.duplicates_merged > 1 ? 's' : ''} merged</span>}
          {weakCount > 0 && <span>· {weakCount} less related {showWeak ? 'shown' : 'hidden'} <button type="button" onClick={() => setShowWeak(v => !v)} className="font-semibold text-indigo-700 hover:underline cursor-pointer">{showWeak ? 'Hide' : 'Show'}</button></span>}
          {d.history_note && <span className="text-amber-700">· {d.history_note}</span>}
        </p>
      )}

      {trend.error && !noData ? (
        <div className="py-10 text-center text-13 text-red-600">{trend.error.message}</div>
      ) : !seed && !screened ? (
        <div className="py-10 text-center text-13 text-slate-500">Loading this business’s keywords…</div>
      ) : !seed ? (
        <div className="py-10 text-center text-13 text-slate-500">Add a primary category, a service or a tracked keyword to this business to load topics.</div>
      ) : trend.loading ? (
        <div className="py-10 text-center text-13 text-slate-500">Fetching and checking Google Keyword Planner ideas for “{seed}”…</div>
      ) : !topics.length ? (
        <div className="py-10 text-center text-13 text-slate-500">
          No topics found for “{seed}”.
          {weakCount > 0 && !showWeak && <> <button type="button" onClick={() => setShowWeak(true)} className="font-semibold text-indigo-700 hover:underline cursor-pointer">Show {weakCount} less related</button></>}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 items-start">{/* one under the other: each table gets the full width, so every column shows without a sideways scroll */}
          <Card pad={false} title={`Top queries (${topQueries.length})`} subtitle="Most searched, by average searches a month">{tableFor(topQueries, 'top')}</Card>
          <Card pad={false} title={`Rising queries (${risingQueries.length})`} subtitle={`Last 3 months against the 3 before${!showLow && lowRising ? ` · ${lowRising} low-confidence hidden` : ''}`}>{tableFor(risingQueries, 'rising')}</Card>
        </div>
      )}
    </div>
  );
}

const siteStem = (b) => String(b?.website || b?.name || 'site').toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '') || 'site';
const ARTICLE_LENGTHS = [
  { id: 'short', label: 'Short', words: '~850 words', time: '~4 min' },
  { id: 'standard', label: 'Standard', words: '~2,000 words', time: '~12–13 min' },
  { id: 'long', label: 'Long', words: '~2,500 words', time: '~15–22 min' }
];
const mins = (sec) => (sec >= 60 ? `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s` : `${Math.round(sec)}s`);
/** "in 38 min", "in 2h 15m", "in 3 days", or "any moment now" for a scheduled publish time (recomputed on every render, so it stays current as the list refreshes). */
const timeUntil = (iso) => {
  const ms = iso ? new Date(iso).getTime() - Date.now() : NaN;
  if (Number.isNaN(ms)) return '';
  if (ms <= 60000) return 'any moment now';
  const totalMin = Math.round(ms / 60000);
  if (totalMin < 60) return `in ${totalMin} min`;
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  if (h < 24) return `in ${h}h${m ? ` ${m}m` : ''}`;
  const d = Math.floor(h / 24), remH = h % 24;
  return `in ${d} day${d === 1 ? '' : 's'}${remH ? ` ${remH}h` : ''}`;
};

const ARTICLE_STATUS = { pending: ['Pending', 'gray'], generating: ['Generating', 'blue'], completed: ['Completed', 'green'], failed: ['Failed', 'red'] };
// Generated articles list: the filter an article falls under, its accent colour, and the filter chips
const listKey = (x) => (x.status === 'completed' ? (x.publishing_status === 'publishing' ? 'scheduled' : x.publishing_status || 'draft') : x.status === 'failed' ? 'failed' : 'writing');
const ACCENT = { draft: 'bg-slate-300', scheduled: 'bg-amber-400', published: 'bg-emerald-500', failed: 'bg-rose-500', writing: 'bg-indigo-400' };
const LIST_FILTERS = [['all', 'All'], ['draft', 'Drafts'], ['scheduled', 'Scheduled'], ['published', 'Published'], ['failed', 'Failed'], ['writing', 'Writing']];
const DEST_NAME = { wordpress: 'WordPress', ghost: 'Ghost', shopify: 'Shopify', github: 'GitHub', webhook: 'Website' };

/**
 * 1b. Articles generated from the selected Google Trends keywords: one Ollama draft per keyword, each saved
 * separately. Opening one loads it into the E-E-A-T pipeline below.
 */
function ArticlesList({ b, articles, reload, openId, onOpen, toast = () => { } }) {
  const working = articles.some(a => a.status === 'pending' || a.status === 'generating');
  const handleOpen = (id) => {
    onOpen(id);
    setTimeout(() => {
      const el = document.getElementById('eeat-pipeline-workspace');
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 350);  // the writer tab opens first, then the article loads
  };
  usePoll(() => reload(true), working, 3000);
  const [busy, error, run] = useAction();
  const [ask, confirmNode] = useDoubleConfirm();
  const retry = (id) => run(`r-${id}`, async () => { await api(`/businesses/${b.id}/articles/${id}/retry`, { method: 'POST' }); reload(true); });
  // A post on the React.js website (the WordPress one has its own Delete post below). Only this post is removed there; the article stays in GrowZen.
  const canDeleteReactPost = (x) => Boolean(x.react_post_id && x.react_status && x.react_status !== 'deleted');
  const delReactPost = (x) => ask({
    what: `the post "${x.title || x.keyword}" on your React.js website`,
    effect: 'Only this post is permanently removed from your website. The article stays in GrowZen, so you can publish it again later.',
    onConfirm: () => run(`p-${x.id}`, async () => {
      const r = await api(`/businesses/${b.id}/articles/${x.id}/react-post`, { method: 'DELETE' });
      setDeletedNote(r.already_gone ? `"${x.title || x.keyword}" was already gone from your website; marked as deleted.` : `"${x.title || x.keyword}" was permanently deleted from your website.`);
      reload(true);
    })
  });
  const del = (x) => {
    const onSite = canDeletePost(x) || canDeleteReactPost(x); // a post that is live on the website is removed from the website too, so deleting here never leaves it behind
    return ask({
      what: 'this article',
      effect: onSite
        ? 'The article is deleted from GrowZen and its post is permanently removed from your website as well. If the website refuses, nothing is deleted and the reason is shown.'
        : 'The article and its generated content are deleted.',
      onConfirm: () => run(`d-${x.id}`, async () => {
        if (onSite) {
          const r = await api(`/businesses/${b.id}/articles/${x.id}/with-website`, { method: 'DELETE' });
          setDeletedNote(r.from_website ? `"${x.title || x.keyword}" was deleted from your website and from GrowZen.` : `"${x.title || x.keyword}" was deleted.`);
        } else await api(`/businesses/${b.id}/articles/${x.id}`, { method: 'DELETE' });
        if (openId === x.id) onOpen(null);
        reload(true);
      })
    });
  };
  const [deletedNote, setDeletedNote] = useState('');
  const [askDeletePost, deletePostNode] = useDeleteWebsitePost(b, (updated, r) => {
    setDeletedNote(r.already_gone ? `"${updated.title || updated.keyword}" was already gone from your website; marked as deleted.` : `"${updated.title || updated.keyword}" was permanently deleted from your website.`);
    reload(true);
  });
  const done = articles.filter(a => a.status === 'completed').length;
  const [scheduling, setScheduling] = useState(null);  // { article, mode: 'schedule' | 'publish' }
  // the backend scheduler publishes; this only refreshes the list so a status change shows up
  usePoll(() => reload(true), articles.some(a => a.publishing_status === 'publishing' || a.publishing_status === 'scheduled'), 30000);
  const cancelSched = (x) => ask({
    what: 'this schedule', effect: 'The article goes back to Draft and will not be published automatically. Nothing on the website changes.',
    onConfirm: () => run(`c-${x.id}`, async () => { await cancelSchedule(b, x.id); toast('Schedule cancelled: the article is a draft again.'); reload(true); })
  });
  const retrySched = (x) => run(`t-${x.id}`, async () => {
    const r = await retrySchedule(b, x.id);
    reload(true);
    if (r.article.publishing_status !== 'published') throw new Error(r.error || 'Publishing failed again: see the error on the article.');
    toast('Published.');
  });

  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const counts = articles.reduce((acc, x) => ({ ...acc, [listKey(x)]: (acc[listKey(x)] || 0) + 1 }), {});
  const q = query.trim().toLowerCase();
  const shown = articles.filter(x => (filter === 'all' || listKey(x) === filter)
    && (!q || [x.title, x.keyword, ...(x.secondary_keywords || [])].some(s => (s || '').toLowerCase().includes(q))));

  return (
    <Card title="Generated articles" subtitle={`${done} of ${articles.length} written by Claude AI. Each article covers all the keywords you selected and is saved separately.`}>
      {confirmNode}
      {deletePostNode}
      {scheduling && <ScheduleModal b={b} article={scheduling.article} mode={scheduling.mode} toast={toast} onClose={() => setScheduling(null)} onDone={() => reload(true)} onEdit={handleOpen} />}
      {deletedNote && <div className="mb-3 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[12px] text-emerald-800 flex items-center gap-2"><CheckCircle2 size={13} /> {deletedNote}<button type="button" className="ml-auto text-emerald-700 hover:underline cursor-pointer" onClick={() => setDeletedNote('')}>Dismiss</button></div>}

      {/* status filters (with counts) + search */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="flex flex-wrap gap-1.5">
          {LIST_FILTERS.filter(([id]) => id === 'all' || counts[id] || filter === id).map(([id, lbl]) => (
            <button key={id} type="button" onClick={() => setFilter(id)}
              className={`h-8 px-3 rounded-full border text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${filter === id ? 'bg-indigo-600 border-indigo-600 text-white shadow-sm' : 'bg-white border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-700'}`}>
              {id !== 'all' && <span className={`w-1.5 h-1.5 rounded-full ${filter === id ? 'bg-white' : ACCENT[id]}`} />}
              {lbl}
              <span className={`min-w-[18px] h-[18px] px-1 rounded-full text-[10.5px] inline-flex items-center justify-center ${filter === id ? 'bg-white/20' : 'bg-slate-100 text-slate-500'}`}>{id === 'all' ? articles.length : counts[id] || 0}</span>
            </button>
          ))}
        </div>
        <label className="relative ml-auto w-full sm:w-64">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-8`} value={query} onChange={e => setQuery(e.target.value)} placeholder="Search title or keyword" />
        </label>
        <Button size="sm" icon={Download} disabled={!shown.length} title={`Download the ${shown.length} article${shown.length === 1 ? '' : 's'} in this list (with the filter and search applied) as a CSV file`}
          onClick={() => downloadCsv(`generated-articles-${siteStem(b)}`, ['Title', 'Primary keyword', 'Other keywords', 'Status', 'Web address slug', 'Words', 'Length', 'Written in (minutes)', 'Created', 'Scheduled for', 'Published address'],
            shown.map(x => {
              const ps = x.status === 'completed' ? x.publishing_status : null; const views = [x.react_url && x.react_status !== 'deleted' && x.react_url, x.wp_url && x.wp_status !== 'deleted' && x.wp_url].filter(Boolean);
              return [x.title || '', x.keyword || '', (x.secondary_keywords || []).join(', '), (ps ? (PUB_STATUS[ps] || PUB_STATUS.draft)[0] : x.status === 'failed' ? 'Writing failed' : (ARTICLE_STATUS[x.status] || ARTICLE_STATUS.pending)[0]), x.slug || '', x.stats?.words ?? '', x.stats ? (ARTICLE_LENGTHS.find(l => l.id === x.stats.length)?.label || 'Standard') : '', x.stats?.total_seconds != null ? Math.round(x.stats.total_seconds / 6) / 10 : '', x.created_at || '', x.schedule?.planned_for || '', views.join('; ')];
            }))}>Export CSV</Button>
      </div>

      <div className="space-y-3">
        {shown.map(x => {
          const key = listKey(x);
          const ps = x.status === 'completed' ? x.publishing_status : null;  // draft | scheduled | publishing | published | failed
          const [label, tone] = ps ? PUB_STATUS[ps] || PUB_STATUS.draft : x.status === 'failed' ? ['Writing failed', 'red'] : ARTICLE_STATUS[x.status] || ARTICLE_STATUS.pending;
          const site = postStatusOf(x);
          const isOpen = openId === x.id;
          const kws = x.secondary_keywords || [];
          const views = [
            x.react_url && x.react_status !== 'deleted' && ['React.js website', x.react_url],
            x.wp_url && x.wp_status !== 'deleted' && [DEST_NAME[x.publish_method] || 'Website', x.wp_url]
          ].filter(Boolean);
          return (
            <article key={x.id} className={`relative rounded-2xl border bg-white overflow-hidden transition-shadow hover:shadow-md ${isOpen ? 'border-indigo-300 ring-2 ring-indigo-100' : 'border-slate-200'}`}>
              <span className={`absolute left-0 inset-y-0 w-1 ${ACCENT[key]}`} aria-hidden="true" />
              <div className="pl-5 pr-4 pt-3.5 pb-3">
                {/* badges + date */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={tone} title={ps ? 'Publishing status in GrowZen' : 'Writing status'}>
                    {(ps === 'publishing' || x.status === 'generating') && <RefreshCw size={11} className="animate-spin" />}{label}
                  </Badge>
                  {site && <Badge tone={site[1]} title={x.wp_post_id ? `Post #${x.wp_post_id}` : undefined}><Globe size={10} /> {DEST_NAME[x.publish_method] || 'WordPress'} · {site[0]}</Badge>}
                  {x.react_status && (() => {
                    const [l, t] = { publish: ['Published', 'green'], draft: ['Draft', 'gray'], scheduled: ['Scheduled', 'amber'], deleted: ['Deleted', 'red'] }[x.react_status] || [x.react_status, 'gray'];
                    return <Badge tone={t} title={`React.js website post ${x.react_post_id}`}><Code size={10} /> React · {l}</Badge>;
                  })()}
                  {isOpen && <Badge tone="blue">Open in the writer</Badge>}
                  <span className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-400"><CalendarDays size={11} /> {x.created_at ? new Date(x.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</span>
                </div>

                {/* title + facts */}
                <h3 className="mt-2 text-[14.5px] font-bold text-slate-900 leading-snug">
                  {x.status === 'completed'
                    ? <button type="button" className="text-left hover:text-indigo-700 cursor-pointer" onClick={() => handleOpen(x.id)}>{x.title || x.keyword}</button>
                    : x.title || x.keyword}
                </h3>
                {x.status === 'completed' && x.stats && (
                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-slate-500" title={(x.stats.steps || []).map(st => `${st.step}: ${mins(st.seconds)}, ${st.calls} call${st.calls === 1 ? '' : 's'}`).join('\n')}>
                    <span className="inline-flex items-center gap-1"><FileText size={12} /> {fmt(x.stats.words)} words</span>
                    <span className="inline-flex items-center gap-1"><Layers size={12} /> {ARTICLE_LENGTHS.find(l => l.id === x.stats.length)?.label || 'Standard'}</span>
                    {Number.isFinite(x.stats.total_seconds) && <span className="inline-flex items-center gap-1"><Clock size={12} /> written in {mins(x.stats.total_seconds)}</span>}
                    <span className="inline-flex items-center gap-1"><Sparkles size={12} /> {x.stats.ollama_calls || x.stats.calls || 1} Claude AI calls</span>
                  </div>
                )}

                {/* keywords */}
                <div className="mt-2.5 flex flex-wrap gap-1.5" title={[x.keyword, ...kws].join(', ')}>
                  <span className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[11px] font-semibold text-indigo-800">{x.keyword}</span>
                  {kws.slice(0, 5).map(k => <span key={k} className="px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[11px] text-slate-600">{k}</span>)}
                  {kws.length > 5 && <span className="px-2 py-0.5 rounded-md text-[11px] text-slate-500">+{kws.length - 5} more</span>}
                </div>

                {/* what is happening with it */}
                {x.status === 'generating' && (
                  <div className="mt-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-indigo-50 border border-indigo-100 text-[12px] text-indigo-800">
                    <RefreshCw size={12} className="animate-spin shrink-0" /> {x.progress ? `${x.progress}…` : 'Claude AI is writing this article…'}
                  </div>
                )}
                {x.status === 'pending' && <div className="mt-3 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-[12px] text-slate-600">Waiting to start writing…</div>}
                {x.status === 'failed' && x.error && <div className="mt-3 flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[12px] text-rose-800"><AlertTriangle size={13} className="shrink-0 mt-0.5" /> {x.error}</div>}
                {x.schedule?.attempts > 0 && x.schedule?.error && ps === 'scheduled' && (
                  <div className="mt-3 flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[12px] text-rose-800">
                    <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                    <span>The scheduled time came{x.schedule.planned_for ? ` (${new Date(x.schedule.planned_for).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })})` : ''} but publishing failed ({x.schedule.attempts} {x.schedule.attempts === 1 ? 'try' : 'tries'}). It tries again at <b>{scheduleText(x.schedule)}</b> <span className="text-[11px] font-medium text-rose-700/80">({timeUntil(x.schedule.due_at)})</span>.<span className="block mt-0.5 text-rose-700/90">{x.schedule.error}</span></span>
                  </div>
                )}
                {x.schedule && (ps === 'scheduled' || ps === 'publishing') && !(x.schedule.attempts > 0 && x.schedule.error) && (
                  <div className="mt-3 flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-[12px] text-amber-900">
                    <Clock size={13} className="shrink-0" />
                    <span>{ps === 'publishing' ? 'Publishing now to ' : 'Publishes automatically: '}<b>{scheduleText(x.schedule)}</b></span>
                    {ps === 'scheduled' && <span className="text-[11px] font-medium text-amber-700/80">({timeUntil(x.schedule.due_at)})</span>}
                  </div>
                )}
                {ps === 'failed' && (
                  <div className="mt-3 flex items-start gap-2 px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-[12px] text-rose-800">
                    <AlertTriangle size={13} className="shrink-0 mt-0.5" />
                    <span>Scheduled publishing failed{x.schedule ? ` (was due ${scheduleText(x.schedule)})` : ''}.{x.schedule?.error ? <span className="block text-rose-700/90 mt-0.5">{x.schedule.error}</span> : null}</span>
                  </div>
                )}
                {ps === 'draft' && <div className="mt-3 text-[11.5px] text-slate-500">Saved in GrowZen only: schedule it or publish it now when it is ready.</div>}
              </div>

              {/* actions */}
              <div className="pl-5 pr-3 py-2.5 border-t border-slate-100 bg-slate-50/60 flex flex-wrap items-center gap-2">
                {x.status === 'completed' && (isOpen
                  ? <span className="h-[30px] px-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-emerald-700"><CheckCircle2 size={13} /> Open in the writer</span>
                  : <Button size="sm" icon={Eye} onClick={() => handleOpen(x.id)}>Review &amp; edit</Button>)}
                {x.status === 'completed' && <ArticleDownloads b={b} article={x} />}
                {ps === 'draft' && <Button size="sm" icon={CalendarDays} onClick={() => setScheduling({ article: x, mode: 'schedule' })}>Schedule</Button>}
                {ps === 'draft' && <Button size="sm" variant="primary" icon={Send} onClick={() => setScheduling({ article: x, mode: 'publish' })}>Publish now</Button>}
                {ps === 'failed' && <Button size="sm" variant="primary" icon={RefreshCw} busy={busy === `t-${x.id}`} onClick={() => retrySched(x)}>Retry now</Button>}
                {(ps === 'scheduled' || ps === 'failed') && <Button size="sm" icon={CalendarDays} onClick={() => setScheduling({ article: x, mode: 'schedule' })}>Reschedule</Button>}
                {(ps === 'scheduled' || ps === 'failed') && <Button size="sm" variant="ghost" busy={busy === `c-${x.id}`} onClick={() => cancelSched(x)}>Cancel schedule</Button>}
                {x.status === 'failed' && <Button size="sm" variant="primary" icon={RefreshCw} busy={busy === `r-${x.id}`} onClick={() => retry(x.id)}>Retry writing</Button>}
                {views.map(([where, url]) => (
                  <a key={url} href={url} target="_blank" rel="noreferrer" title={url}
                    className="h-[30px] px-3 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 text-xs font-semibold inline-flex items-center gap-1.5">
                    <ExternalLink size={12} /> View on {views.length > 1 ? where : 'website'}
                  </a>
                ))}
                <span className="ml-auto flex items-center gap-1">
                  {canDeletePost(x) && <Button size="sm" variant="ghost" className="!text-rose-600" onClick={() => askDeletePost(x)}>Delete post</Button>}
                  {canDeleteReactPost(x) && <Button size="sm" variant="ghost" className="!text-rose-600" busy={busy === `p-${x.id}`} title="Delete this post from the React.js website" onClick={() => delReactPost(x)}>Delete post</Button>}
                  <Button size="sm" variant="ghost" className="!text-slate-500 hover:!text-rose-600" busy={busy === `d-${x.id}`} title="Remove from GrowZen" onClick={() => del(x)}>Delete</Button>
                </span>
              </div>
            </article>
          );
        })}
        {!shown.length && (
          <div className="py-10 text-center rounded-2xl border border-dashed border-slate-200 text-[12.5px] text-slate-500">
            No {filter === 'all' ? '' : `${(LIST_FILTERS.find(([id]) => id === filter) || [])[1]?.toLowerCase()} `}articles{q ? ` match "${query.trim()}"` : ''}.
            {(filter !== 'all' || q) && <button type="button" className="ml-1 font-semibold text-indigo-700 hover:underline cursor-pointer" onClick={() => { setFilter('all'); setQuery(''); }}>Show all</button>}
          </div>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
    </Card>
  );
}

/** "Generated Articles" tab: every article of this account, with its status and actions. */
/** What is written in bevisibe and still to be posted. A blog that is already live is listed once, in Posted Blogs, not here again (it shows only when "All" is chosen). */
function GeneratedArticlesTab({ b, openId, onOpen, onWrite, onShowPosted, toast }) {
  const list = useApi(`/businesses/${b.id}/articles`);
  const [view, setView] = useState('todo');
  const everything = list.data?.articles || [];
  const isLive = (x) => x.publishing_status === 'published' || x.wp_status === 'publish' || x.react_status === 'publish';
  const live = everything.filter(isLive);
  const articles = view === 'all' ? everything : everything.filter(x => !isLive(x));
  if (!list.data && !list.error) return <div className="py-10 text-center text-[13px] text-slate-500"><RefreshCw size={14} className="inline animate-spin mr-1.5" />Loading articles…</div>;
  if (list.error) return <ErrorNote>{list.error.message || String(list.error)}</ErrorNote>;
  if (!everything.length) {
    return (
      <Card title="Generated articles">
        <div className="py-10 text-center">
          <FileText size={28} className="mx-auto text-slate-300" />
          <p className="mt-2 text-[13px] text-slate-600">No articles yet. Write your first blog with Claude AI.</p>
          <div className="mt-3"><Button variant="primary" icon={Sparkles} onClick={onWrite}>Write an article</Button></div>
        </div>
      </Card>
    );
  }
  return (
    <div className="space-y-3">
      {/* what to show: tiles with counts (the same look as Posted Blogs); live blogs are opened in Posted Blogs */}
      <Card title="Written, not posted" subtitle="Blogs written in GrowZen that are not live on your website yet: review them, then schedule or publish."
        action={<Button size="sm" variant="primary" icon={Sparkles} onClick={onWrite}>Write a new blog</Button>}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" data-testid="written-tiles">
          {[
            ['todo', 'Not posted yet', everything.length - live.length, FileText, 'bg-amber-50 text-amber-700'],
            ['all', 'All articles', everything.length, Layers, 'bg-indigo-50 text-indigo-700'],
            ['posted', 'Live on my website', live.length, Globe, 'bg-emerald-50 text-emerald-700'],
          ].map(([k, label, count, Icon, tone]) => {
            const on = view === k;
            return (
              <button key={k} type="button" aria-pressed={k === 'posted' ? undefined : on} onClick={() => (k === 'posted' ? onShowPosted() : setView(k))}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left cursor-pointer transition-all ${on ? 'border-indigo-500 ring-1 ring-indigo-500 bg-indigo-50/40 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-300'}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={17} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[20px] font-bold leading-6 text-slate-900 tabular-nums">{count}</span>
                  <span className={`block text-[12px] font-semibold truncate ${on ? 'text-indigo-700' : 'text-slate-600'}`}>{label}</span>
                </span>
                {k === 'posted' && <span className="text-[11.5px] font-semibold text-indigo-600 inline-flex items-center gap-0.5 shrink-0">Posted Blogs <ChevronRight size={13} /></span>}
              </button>
            );
          })}
        </div>
      </Card>
      {articles.length === 0 ? (
        <Card title="Generated articles"><div className="py-8 text-center"><p className="text-[13px] text-slate-600">Everything you wrote is already posted. Write a new one, or open Posted Blogs.</p><div className="mt-3"><Button variant="primary" icon={Sparkles} onClick={onWrite}>Write an article</Button></div></div></Card>
      ) : <ArticlesList b={b} articles={articles} reload={list.reload} openId={openId} onOpen={onOpen} toast={toast} />}
    </div>
  );
}

/** The time since an article was started. It ticks on its own, so the (large) page around it is not drawn again every second. */
function ElapsedTime({ since }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <>{mins(since ? Math.max(0, (now - new Date(since).getTime()) / 1000) : 0)}</>;
}

/** The single "AI Blog & Article Writer" tab: the generated articles on top, the E-E-A-T pipeline for the open one below. */
function BlogStudioTab({ b, activeTopic, openId, setOpenId, onPickTopic, onScheduled, onShowArticles, toast }) {
  const list = useApi(`/businesses/${b.id}/articles`);
  const articles = list.data?.articles || [];
  const full = useApi(openId ? `/businesses/${b.id}/articles/${openId}` : null);
  const article = openId && full.data?.id === openId ? full.data : null;
  const [pendingId, setPendingId] = useState(null);  // an article started from the writer: opened as soon as it is written
  const [artsOpen, setArtsOpen] = useState(false);  // "N generated articles": the drafts to continue open with the arrow
  const pending = pendingId ? articles.find(x => x.id === pendingId) : null;
  // While an article is being written, one small request a second asks only for what changed (GET .../progress): the text comes back only when it has changed, and the list of
  // articles is refreshed once, when the article is finished, instead of every two seconds.
  const [live, setLive] = useState(null);
  const liveBody = useRef({ id: null, len: 0, text: '' });
  useEffect(() => { liveBody.current = { id: null, len: 0, text: '' }; setLive(null); }, [pendingId]);
  const pollProgress = useCallback(async () => {
    if (!pendingId || document.visibilityState !== 'visible') return;  // a hidden tab asks nothing; the next tick after it is shown catches up
    const have = liveBody.current.id === pendingId ? liveBody.current.len : -1;
    let r;
    try { r = await api(`/businesses/${b.id}/articles/${pendingId}/progress?known_len=${have}`); } catch { return; }
    if (r.body != null) liveBody.current = { id: pendingId, len: r.body_len, text: r.body };
    setLive({ ...r, body: liveBody.current.id === pendingId ? liveBody.current.text : '' });
    if ((r.status === 'completed' || r.status === 'failed') && finishedSeen.current !== pendingId) { finishedSeen.current = pendingId; list.reload(true); }  // the list shows the result and opens the article
  }, [b.id, pendingId, list]);
  const finishedSeen = useRef(null);
  const liveDone = Boolean(live && live.id === pendingId && (live.status === 'completed' || live.status === 'failed'));
  usePoll(pollProgress, Boolean(pendingId) && !liveDone, 1000);  // stops by itself once the article is finished or failed
  usePoll(() => list.reload(true), liveDone, 3000);  // only if the list has not yet caught up with a finished article
  const pendingArticle = pendingId ? (live && live.id === pendingId ? { ...(pending || {}), status: live.status, progress: live.progress, error: live.error, title: live.title || pending?.title, meta_description: live.meta_description || pending?.meta_description, body: live.body } : pending) : null;
  // a scheduled article is published by the server at its time: refresh on our own so the page shows it without F5
  const waiting = s => s === 'scheduled' || s === 'publishing';
  const anyWaiting = articles.some(x => waiting(x.publishing_status)) || waiting(article?.publishing_status);
  usePoll(() => {
    if (document.visibilityState !== 'visible') return;
    list.reload(true);
    if (openId) full.reload(true);
  }, anyWaiting && !pendingId, 30000);
  const pendingLength = ARTICLE_LENGTHS.find(l => l.id === pending?.length) || ARTICLE_LENGTHS[1];
  const preview = pendingArticle?.body || '';

  const generate = async ({ topic, keywords, length, title, blog_title, workflow }) => {
    const r = await api(`/businesses/${b.id}/articles/generate`, { method: 'POST', body: { topic, length, title: title || undefined, blog_title: blog_title || undefined, workflow: workflow || undefined, keywords: keywords.map(k => ({ keyword: k })) } });
    setPendingId(r.articles[0].id);
    setOpenId(null);
    list.reload(true);
  };
  useEffect(() => {
    const a = pendingId && articles.find(x => x.id === pendingId);
    if (!a) return;
    if (a.status === 'completed') { setOpenId(a.id); setPendingId(null); }
    else if (a.status === 'failed') setPendingId(null);
  }, [articles, pendingId, setOpenId]);

  const done = article && article.status === 'completed';
  const showStart = !openId && !pendingId && !activeTopic;
  return (
    <div className="space-y-4">
      {pendingId && (
        <div className="flex items-center gap-2.5 p-3 rounded-xl bg-gradient-to-r from-indigo-50 to-purple-50 border border-indigo-200 text-[12.5px] text-indigo-900 shadow-xs">
          <RefreshCw size={14} className="animate-spin text-indigo-600 shrink-0" />
          <span className="font-bold">AI is writing your blog live with Claude ({pendingLength.label})</span>
          <span className="text-indigo-700 truncate hidden sm:inline">— {pendingArticle?.progress || 'Streaming line by line below…'}</span>
          <span className="ml-auto font-mono text-[11px] font-semibold text-slate-500 shrink-0">Elapsed <ElapsedTime since={pending?.created_at} /></span>
        </div>
      )}
      {!showStart && !pendingId && <div><button type="button" onClick={() => { setOpenId(null); onPickTopic(null); }} className="text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">← Back to my blogs and a new topic</button></div>}
      {/* on "Keywords & topic" the Topic & Intent form is always shown */}
      {openId && !article
        ? <div className="py-10 text-center text-[13px] text-slate-500">Loading the article…</div>
        : <BlogWriterTab key={article ? `a${article.id}` : `t${activeTopic?.title || ''}${activeTopic?.cluster ? `#${activeTopic.cluster.id}` : ''}`} b={b} selectedTopic={activeTopic} selectedArticle={article} pendingArticle={pendingArticle} pendingLength={pendingLength} startedAt={pending?.created_at} onGenerate={generate} generating={Boolean(pendingId)}
          onSaved={() => { full.reload(true); list.reload(true); }} onScheduled={onScheduled} toast={toast}
          onManual={(a) => { list.reload(true); setOpenId(a.id); }} />}

      {done && <LayoutCheckCard b={b} article={article} />}
      {/* promotion now has its own page (Blogs → Promote & Track Links); a shortcut to it for this article */}
      {done && (
        <Link to={`/ai-content-generation/promote?article=${article.id}`} className="flex flex-wrap items-center gap-3 p-4 rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 hover:border-indigo-300 transition-colors">
          <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center"><Megaphone size={17} /></span>
          <span className="flex-1 min-w-[200px]"><span className="block text-[13.5px] font-semibold text-slate-900">Promote this blog and track the links</span>
            <span className="block text-[12px] text-slate-500">Where competitors post, the best blogging platforms and your promotion plan are on their own page now.</span></span>
          <span className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-indigo-700">Open Promote &amp; Track Links<ChevronRight size={14} /></span>
        </Link>
      )}

      {/* the full list lives on the Generated Articles tab; here only a summary with a shortcut */}
      {articles.length > 0 && (() => {
        const c = articles.reduce((acc, x) => ({ ...acc, [listKey(x)]: (acc[listKey(x)] || 0) + 1 }), {});
        // the drafts to carry on with ("Continue where you stopped") open under this summary with the arrow
        const resumable = showStart && articles.some(x => !(x.publishing_status === 'published' || x.wp_status === 'publish' || x.react_status === 'publish'));
        return (
          <div className="rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-3 p-4">
            {resumable && <button type="button" onClick={() => setArtsOpen(o => !o)} aria-expanded={artsOpen} aria-label={artsOpen ? 'Hide the articles to continue' : 'Show the articles to continue'} data-testid="articles-toggle"
              className="w-7 h-7 -ml-1 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 cursor-pointer"><ChevronRight size={17} className={`transition-transform ${artsOpen ? 'rotate-90' : ''}`} /></button>}
            <span className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center"><FileText size={17} /></span>
            <div className={`flex-1 min-w-[200px] ${resumable ? 'cursor-pointer' : ''}`} onClick={resumable ? () => setArtsOpen(o => !o) : undefined}>
              <div className="text-[13px] font-bold text-slate-900">{articles.length} generated article{articles.length === 1 ? '' : 's'}{resumable && <span className="ml-2 text-[11.5px] font-semibold text-indigo-600">{artsOpen ? 'Hide' : 'Continue where you stopped'}</span>}</div>
              <div className="flex flex-wrap gap-x-3 text-[11.5px] text-slate-500 mt-0.5">
                {LIST_FILTERS.filter(([id]) => id !== 'all' && c[id]).map(([id, lbl]) => (
                  <span key={id} className="inline-flex items-center gap-1"><span className={`w-1.5 h-1.5 rounded-full ${ACCENT[id]}`} />{c[id]} {lbl.toLowerCase()}</span>
                ))}
              </div>
            </div>
            {onShowArticles && <Button size="sm" icon={ArrowUpRight} onClick={onShowArticles}>View all articles</Button>}
          </div>
          {resumable && artsOpen && <div className="border-t border-slate-100 p-3 [&>div]:shadow-none [&>div]:border-0" data-testid="articles-resume"><ResumeCard articles={articles} onOpen={setOpenId} /></div>}
          </div>
        );
      })()}
    </div>
  );
}
/**
 * 2. 7-Step AI Blog Writer & E-E-A-T Quality Gate
 */
/** Every blog should have its own title and its own image: say so when another article of this project has the same. */
function DuplicateNotice({ b, article, title, image }) {
  const d = useApi(`/businesses/${b.id}/articles/${article.id}/duplicates`);
  useEffect(() => { d.reload(true); }, [image?.path, image?.url, article.featured_image_path]); // eslint-disable-line react-hooks/exhaustive-deps
  const t = d.data?.same_title || [], im = d.data?.same_image || [];
  const typed = String(title || '').trim().toLowerCase();
  const titleDup = t.length > 0 && typed === String(article.title || '').trim().toLowerCase();
  if (!titleDup && !im.length) return null;
  const names = (l) => l.slice(0, 3).map(x => `#${x.id}`).join(', ');
  return (
    <div className="flex items-start gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900">
      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
      <div className="space-y-0.5">
        {titleDup && <p><b>Same title as another article</b> ({names(t)}). Two posts with one title compete with each other in Google: give this one its own SEO title.</p>}
        {im.length > 0 && <p><b>Same image as another article</b> ({names(im)}). Use a picture that shows this blog's topic.</p>}
      </div>
    </div>
  );
}

/** The secondary keywords without blanks, without the primary keyword and without repeats (case and spacing ignored), in their order. */
const uniqueKeywords = (primary, list) => {
  const seen = new Set([kwKey(primary)]);
  return (list || []).map(k => String(k || '').trim()).filter(k => { const key = kwKey(k); if (!key || seen.has(key)) return false; seen.add(key); return true; });
};

/** The screening verdict under a keyword input of the writer: spam (blocks the next step) or not related to this business (a warning). */
function KwFlag({ flag }) {
  if (flag === 'spam') return <div className="mt-0.5 text-[11px] font-semibold text-rose-700">Spam keyword: remove it. It can't be used for an article.</div>;
  return null; // "not related to this business" is not shown in the writer
}

/** One keyword of a cluster: searches, intent, confidence and SEO difficulty ("Not checked" when it was never worked out: never a made-up 0). */
function ClusterKeyword({ k, role }) {
  const conf = CONF[k.confidence];
  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 py-1 text-12.5">
      <span className={`min-w-0 flex-1 ${role === 'primary' ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{k.keyword}{k.variants?.length > 0 && <span className="ml-1.5 text-11 text-slate-400" title={`Same search, merged: ${k.variants.join(', ')}`}>+{k.variants.length} variant{k.variants.length > 1 ? 's' : ''}</span>}</span>
      <span className="w-16 text-right tabular-nums text-slate-600">{k.volume != null ? fmt(k.volume) : '—'}</span>
      <span className="w-24" title={k.intent_basis || undefined}>{k.intent ? <IntentPill value={k.intent} /> : null}</span>
      <span className="w-16" title={conf ? (k.confidence_reasons?.length ? k.confidence_reasons.map(r => CONF_REASON[r] || r).join('; ') : 'Enough searches a month') : undefined}>{conf ? <Badge tone={conf[1]}>{conf[0]}</Badge> : null}</span>
      <span className="w-20 text-right" title="SEO difficulty (0–100), from a real check of the Google results">{k.seo_difficulty != null ? <KdDot value={k.seo_difficulty} /> : <span className="text-11 text-slate-400">Not checked</span>}</span>
    </li>
  );
}

/** A keyword cluster: one primary keyword, its secondary and long-tail keywords; "use" sends the whole cluster to the writer. */
function ClusterCard({ cluster, onUse, actionLabel = 'Use this cluster', busy = false }) {
  const group = (label, list, role) => list.length > 0 && (
    <div><div className="text-11 font-semibold uppercase tracking-wider text-slate-400">{label} ({list.length})</div><ul className="divide-y divide-slate-100">{list.map(k => <ClusterKeyword key={k.keyword} k={k} role={role} />)}</ul></div>
  );
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-13.5 font-bold text-slate-900">{cluster.name}</span>
        <IntentPill value={cluster.intent} />
        <span className="text-12 text-slate-500 tabular-nums">{fmt(cluster.total_volume)} searches / mo · {cluster.keywords.length} keyword{cluster.keywords.length > 1 ? 's' : ''}</span>
        {onUse && <Button size="sm" variant="primary" icon={Sparkles} className="ml-auto" busy={busy} onClick={() => onUse(cluster)}>{actionLabel}</Button>}
      </div>
      {group('Primary', [cluster.primary], 'primary')}
      {group('Secondary', cluster.secondary, 'secondary')}
      {group('Long-tail', cluster.long_tail, 'long')}
      {cluster.left_out?.length > 0 && <p className="text-11.5 text-slate-500" title={cluster.left_out.join(', ')}>{cluster.left_out.length} more related keyword{cluster.left_out.length > 1 ? 's' : ''} left out: the writer works best with up to 10.</p>}
    </div>
  );
}

/** The keywords this project saved (My Keywords), on the Topic & Intent step: tick some and add them to this blog's keywords, or use a whole cluster.
 *  Validated by the server (GET blog-flow/keyword-clusters): spam and keywords unrelated to the business are hidden and can't be picked (the saved
 *  keywords themselves are not changed); SEO difficulty is shown only where it was really checked. */
function SavedKeywordPicker({ b, inUse, onAdd, onUseCluster }) {
  const kws = useApi(`/businesses/${b.id}/blog-flow/keyword-clusters`);
  const [picked, setPicked] = useState([]);
  const [q, setQ] = useState('');
  const [onlyBlog, setOnlyBlog] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [view, setView] = useState('keywords'); // keywords | clusters
  const [sort, setSort] = useState({ key: 'volume', dir: 'desc' });
  const [all, setAll] = useState(false); // false: the first 8 rows
  const every = kws.data?.keywords || [];
  const hiddenCount = every.filter(k => !k.selectable).length;
  const list = showHidden ? every : every.filter(k => k.selectable);
  const clusters = kws.data?.clusters || [];
  const used = new Set(inUse.map(k => String(k || '').trim().toLowerCase()).filter(Boolean));
  const isUsed = (k) => used.has(k.keyword.toLowerCase());
  const toggle = (k) => setPicked(p => (p.includes(k) ? p.filter(x => x !== k) : [...p, k]));
  const add = () => { onAdd(every.filter(k => k.selectable && picked.includes(k.keyword))); setPicked([]); };
  const needle = q.trim().toLowerCase();
  const val = (r, key) => (key === 'keyword' ? r.keyword : key === 'volume' ? r.volume : key === 'difficulty' ? r.seo_difficulty : key === 'confidence' ? CONF_RANK[r.confidence] : key === 'intent' ? r.intent : r.rank);
  const rows = list.filter(k => (!needle || k.keyword.toLowerCase().includes(needle)) && (!onlyBlog || k.for_blog))
    .sort((x, y) => { const a1 = val(x, sort.key), b1 = val(y, sort.key); if (a1 == null) return 1; if (b1 == null) return -1; const o = typeof a1 === 'string' ? a1.localeCompare(b1) : a1 - b1; return sort.dir === 'asc' ? o : -o; });
  const shown = all ? rows : rows.slice(0, 8);
  const free = shown.filter(k => !isUsed(k) && k.selectable);
  const sortBy = (key, first = 'desc') => setSort(st => ({ key, dir: st.key === key ? (st.dir === 'asc' ? 'desc' : 'asc') : first }));
  const Th = ({ id, children, right, first }) => <th scope="col" className={`px-3 py-2 text-12 font-semibold whitespace-nowrap ${right ? 'text-right' : 'text-left'}`}><button type="button" onClick={() => sortBy(id, first)} className="cursor-pointer hover:text-slate-900">{children}{sort.key === id ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>;
  const maxVol = Math.max(1, ...list.map(k => k.volume || 0));
  const tab = (id, label) => <button type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`h-8 px-3 text-12 font-semibold cursor-pointer ${view === id ? 'bg-indigo-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{label}</button>;
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2"><span className="text-14 font-bold text-slate-900">My saved keywords</span>{list.length > 0 && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-11 font-semibold tabular-nums text-slate-600">{list.length}</span>}</div>
          <div className="mt-0.5 text-12 text-slate-500">{view === 'clusters'
            ? 'Related keywords grouped by topic and search intent: one primary keyword, its secondary and long-tail keywords. Use a cluster to write one article for all of them.'
            : 'Tick the keywords this blog is for, then add them. The first one ticked becomes the primary keyword. Easy ones with real searches win fastest.'}</div>
        </div>
        {list.length > 0 && view === 'keywords' && (
          <div className="flex shrink-0 items-center gap-2">
            {picked.length > 0 && <><span className="text-12 font-semibold tabular-nums text-indigo-700">{picked.length} ticked</span><button type="button" onClick={() => setPicked([])} className="cursor-pointer text-12 font-semibold text-slate-500 hover:underline">Clear</button></>}
            <Button size="sm" variant="primary" icon={Plus} disabled={!picked.length} onClick={add}>Add to this blog</Button>
          </div>
        )}
      </div>
      {!kws.data && !kws.error && <div className="text-12 text-slate-500"><RefreshCw size={12} className="mr-1 inline animate-spin" />Loading and checking your keywords…</div>}
      {kws.error && <ErrorNote>{kws.error.message}</ErrorNote>}
      {kws.data && !every.length && <p className="text-12 text-slate-500">No keywords are saved yet. Save some on <Link to="/keyword-management/workspace" className="text-indigo-600 hover:underline">Find Keywords</Link>, or type the topic above and click Generate Keywords.</p>}
      {every.length > 0 && (<>
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex overflow-hidden rounded-lg ring-1 ring-inset ring-slate-300">{tab('keywords', 'Keywords')}{tab('clusters', `Clusters ${clusters.length}`)}</span>
          {view === 'keywords' && <>
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search my keywords" aria-label="Search my keywords" className="h-8 w-48 rounded-lg px-3 text-13 ring-1 ring-inset ring-slate-300 outline-none focus:ring-2 focus:ring-indigo-500" />
            <button type="button" aria-pressed={onlyBlog} onClick={() => setOnlyBlog(v => !v)} className={`h-8 cursor-pointer rounded-full px-3 text-12 font-semibold ring-1 ring-inset ${onlyBlog ? 'bg-emerald-600 text-white ring-emerald-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>Meant for blogs {list.filter(k => k.for_blog).length}</button>
          </>}
          {hiddenCount > 0 && <button type="button" aria-pressed={showHidden} onClick={() => setShowHidden(v => !v)} title="Spam, or keywords with no word in common with this business. They stay saved; they just can't be used for an article." className="h-8 cursor-pointer px-2 text-12 font-semibold text-slate-500 hover:text-indigo-700">{showHidden ? 'Hide flagged' : `Show hidden (${hiddenCount})`}</button>}
          {view === 'keywords' && <><span className="ml-auto text-12 text-slate-500">{rows.length} shown</span><CsvLink rows={rows} name={`saved-keywords-${siteStem(b)}`} /></>}
        </div>
        {view === 'clusters' ? (
          clusters.length
            ? <div className="space-y-2.5">{clusters.map(c => <ClusterCard key={c.id} cluster={c} onUse={onUseCluster} actionLabel="Use this cluster" />)}</div>
            : <p className="text-12 text-slate-500">No keyword can be used for an article yet.</p>
        ) : (<>
          <div className="overflow-x-auto rounded-lg ring-1 ring-inset ring-slate-200">
            <table className="w-full min-w-[640px] text-13">
              <thead className="bg-slate-50 text-slate-500"><tr>
                <th scope="col" className="w-9 py-2 pl-3 pr-1"><input type="checkbox" aria-label="Select all shown" checked={free.length > 0 && free.every(k => picked.includes(k.keyword))} onChange={() => { const f = free.map(k => k.keyword); const everyOn = f.every(k => picked.includes(k)); setPicked(pk => (everyOn ? pk.filter(k => !f.includes(k)) : [...new Set([...pk, ...f])])); }} className="accent-indigo-600" /></th>
                <Th id="keyword" first="asc">Keyword</Th><Th id="volume" right>Searches / mo</Th><Th id="intent" first="asc">Intent</Th><Th id="confidence">Confidence</Th><Th id="difficulty" right first="asc">SEO difficulty</Th><Th id="rank" right first="asc">Your rank</Th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {shown.map(k => { const u = isUsed(k), on = picked.includes(k.keyword), off = !k.selectable; const conf = CONF[k.confidence]; return (
                  <tr key={k.keyword} className={on ? 'bg-indigo-50' : u || off ? 'opacity-50' : 'hover:bg-slate-50'}>
                    <td className="py-2 pl-3 pr-1"><input type="checkbox" disabled={u || off} checked={on || u} onChange={() => toggle(k.keyword)} aria-label={`Pick ${k.keyword}`} title={off ? `Can't be used: ${k.hidden_reason}` : undefined} className="accent-indigo-600" /></td>
                    <td className="px-3 py-2"><span className={`font-semibold ${off ? 'text-slate-500 line-through decoration-slate-300' : 'text-slate-900'}`}>{k.keyword}</span>
                      <span className="ml-2 inline-flex flex-wrap gap-1 align-middle">{off && <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-11 text-rose-700" title={k.hidden_reason}>{k.spam ? 'spam' : 'not related to this business'}</span>}{u && <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-11 text-indigo-700">added</span>}{k.for_blog && <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-11 text-emerald-700">meant for blogs</span>}{k.used > 0 && <span className="rounded-full bg-amber-50 px-1.5 py-0.5 text-11 text-amber-700">used in {k.used} article{k.used > 1 ? 's' : ''}</span>}</span></td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700"><span className="inline-flex items-center justify-end gap-2"><span className="hidden h-1.5 w-16 rounded-full bg-slate-100 sm:block"><span className="block h-1.5 rounded-full bg-indigo-400" style={{ width: `${Math.max(k.volume ? 3 : 0, ((k.volume || 0) / maxVol) * 100)}%` }} /></span>{k.volume != null ? fmt(k.volume) : <span className="text-slate-300">—</span>}</span></td>
                    <td className="px-3 py-2 whitespace-nowrap" title={k.intent_basis || undefined}>{k.intent ? <IntentPill value={k.intent} /> : <span className="text-slate-300">—</span>}</td>
                    <td className="px-3 py-2" title={k.confidence_reasons?.length ? k.confidence_reasons.map(r => CONF_REASON[r] || r).join('; ') : 'Enough searches a month'}>{conf ? <Badge tone={conf[1]}>{conf[0]}</Badge> : null}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{k.seo_difficulty != null ? <KdDot value={k.seo_difficulty} /> : <span className="text-11.5 text-slate-400" title="SEO difficulty has not been worked out for this keyword yet (Topic Finder or Keyword tools: Check)">Not checked</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-slate-700">{k.rank != null ? <span className={k.rank <= 10 ? 'font-semibold text-emerald-700' : ''}>#{k.rank}</span> : <span className="text-slate-300">not ranking</span>}</td>
                  </tr>); })}
                {!shown.length && <tr><td colSpan={7} className="px-3 py-6 text-center text-slate-500">No keyword matches.</td></tr>}
              </tbody>
            </table>
          </div>
          {rows.length > 8 && <button type="button" onClick={() => setAll(v => !v)} className="cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
        </>)}
      </>)}
    </div>
  );
}

/** A small CSV download of the keywords shown. */
function CsvLink({ rows, name }) {
  const go = () => {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = ['Keyword,Searches per month,Intent,Confidence,SEO difficulty,Rank,Usable for articles', ...rows.map(r => [r.keyword, r.volume, r.intent, CONF[r.confidence]?.[0], r.seo_difficulty ?? 'Not checked', r.rank, r.selectable === false ? `No: ${r.hidden_reason}` : 'Yes'].map(esc).join(','))].join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `${name}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  return <button type="button" onClick={go} className="h-8 cursor-pointer rounded-lg border border-slate-200 bg-white px-3 text-12 font-semibold text-slate-700 hover:bg-slate-50">Export</button>;
}

/* The editor step in numbered cards (Google search result, Keywords, Featured image, Article): layout only, the fields inside are unchanged. */
const SECTION_CLS = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs';
function SectionHead({ n, title, subtitle }) {
  return (
    <div className="flex items-start gap-3 min-w-0">
      <span className="mt-0.5 w-6 h-6 shrink-0 rounded-full bg-indigo-600 text-white text-[11.5px] font-bold flex items-center justify-center">{n}</span>
      <div className="min-w-0">
        <div className="text-[14px] font-bold text-slate-900">{title}</div>
        {subtitle && <div className="text-[11.5px] text-slate-500">{subtitle}</div>}
      </div>
    </div>
  );
}
// One editable title with the other suggestions in a dropdown under it (used by the SEO title and the Blog title on the title step)
function TitlePicker({ value, onChange, options, placeholder, label, testid, min, max, kw }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const len = value.trim().length;
  const hasKw = !kw.trim() || value.toLowerCase().includes(kw.trim().toLowerCase());
  return (
    <div className="space-y-1" ref={box}>
      <div className="relative">
        <input className="w-full pl-3 pr-11 py-2.5 text-[13.5px] font-semibold text-slate-800 border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
          value={value} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }}
          placeholder={placeholder} aria-label={label} data-testid={`${testid}-input`} />
        <button type="button" disabled={!options.length} onClick={() => setOpen(o => !o)} aria-label={`Other ${label} suggestions`} aria-expanded={open} data-testid={`${testid}-toggle`}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-indigo-700 cursor-pointer disabled:opacity-40 disabled:cursor-default">
          <ChevronRight size={16} className={`transition-transform ${open ? '-rotate-90' : 'rotate-90'}`} />
        </button>
        {open && options.length > 0 && (
          <div role="listbox" aria-label={`${label} suggestions`} data-testid={`${testid}-list`}
            className="absolute z-20 left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-lg p-1 max-h-72 overflow-auto">
            {options.map(t => (
              <button key={t} type="button" role="option" aria-selected={t === value} onClick={() => { onChange(t); setOpen(false); }}
                className={`w-full px-3 py-2 rounded-lg flex items-center justify-between gap-3 text-left cursor-pointer ${t === value ? 'bg-indigo-50 text-indigo-800' : 'hover:bg-slate-50 text-slate-800'}`}>
                <span className="text-[13px] font-semibold flex items-center gap-2">{t === value ? <Check size={13} strokeWidth={3} className="text-indigo-600 shrink-0" /> : <span className="w-[13px] shrink-0" />}{t}</span>
                <span className="text-[11px] text-slate-500 shrink-0">{t.length} characters</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11.5px]">
        <span className={`font-semibold tabular-nums ${!len || (len >= min && len <= max) ? 'text-emerald-700' : 'text-amber-700'}`}>{len} / {min}-{max} characters</span>
        {value.trim() && (hasKw ? <span className="text-emerald-700 font-semibold">✓ Has the primary keyword</span> : <span className="text-amber-800">Does not contain the primary keyword “{kw}”</span>)}
        {options.length > 1 && <span className="text-slate-500">{options.length} suggestions: click the arrow to see them</span>}
      </div>
    </div>
  );
}

function EditorSection({ n, title, subtitle, action = null, children }) {  // action: a button on the right of the card's heading
  return (
    <section className={`${SECTION_CLS} space-y-4`}>
      <div className="pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3"><SectionHead n={n} title={title} subtitle={subtitle} />{action}</div>
      {children}
    </section>
  );
}

function BlogWriterTab({ b, selectedTopic, selectedArticle, pendingArticle, pendingLength, startedAt, onGenerate, generating, onSaved, onScheduled, onManual, toast }) {
  const [step, setStep] = useState(selectedArticle ? 1 : 0);
  const [manualOpen, setManualOpen] = useState(false);  // "Paste my own blog"
  const [usageOpen, setUsageOpen] = useState(false);  // "Keyword use in this article": folded, opened with the arrow
  const [checksOpen, setChecksOpen] = useState(false);  // "Checks (updated each time you save)": folded, opened with the arrow
  const urlTopic = React.useMemo(() => (selectedArticle || selectedTopic ? '' : (() => { const q = new URLSearchParams(window.location.search); return (q.get('topic') || q.get('keyword') || '').slice(0, 200); })()), []); // a keyword sent from My Keywords, Keyword Mapping or the usage grid (?keyword= or ?topic=): the writer opens with it ready
  const [kw, setKw] = useState(selectedArticle ? selectedArticle.keyword : selectedTopic ? selectedTopic.title : urlTopic);  // the primary keyword
  const [topicText, setTopicText] = useState(selectedArticle ? selectedArticle.topic || selectedArticle.keyword : selectedTopic ? selectedTopic.title : urlTopic);
  const [secondaryList, setSecondaryList] = useState(selectedArticle ? selectedArticle.secondary_keywords || [] : selectedTopic?.cluster ? selectedTopic.cluster.keywords.slice(1) : selectedTopic?.selected || []);
  // A validated keyword cluster (Topic Finder or My saved keywords) is used as it is: its primary, then its secondary and long-tail keywords.
  const [cluster, setCluster] = useState(selectedArticle ? null : selectedTopic?.cluster || null);
  const longTail = useMemo(() => new Set((cluster?.long_tail || []).map(k => kwKey(k.keyword))), [cluster]);
  const [kwReady, setKwReady] = useState(Boolean(selectedArticle || selectedTopic?.cluster));  // the full blog is only started once there is a keyword set
  const [kwBusy, setKwBusy] = useState(false);
  const [kwError, setKwError] = useState('');
  const clusterNote = (c) => `From the validated keyword cluster “${c.name}”: 1 primary, ${c.secondary.length} secondary and ${c.long_tail.length} long-tail keyword${c.long_tail.length === 1 ? '' : 's'}${c.primary.variants?.length ? ' (duplicates merged)' : ''}. Edit, add or remove them below.`;
  const [kwNote, setKwNote] = useState(selectedTopic?.cluster && !selectedArticle ? clusterNote(selectedTopic.cluster) : '');
  const clusterVolumes = (c) => Object.fromEntries([c.primary, ...c.secondary, ...c.long_tail].filter(k => k.volume != null).map(k => [kwKey(k.keyword), k.volume]));
  const [kwVolumes, setKwVolumes] = useState(() => (selectedTopic?.cluster && !selectedArticle ? clusterVolumes(selectedTopic.cluster) : {})); // keyword -> avg monthly searches (Google Keyword Planner)
  const volOf = (k) => kwVolumes[String(k || '').trim().toLowerCase()];
  const VolTag = ({ k }) => {
    const v = volOf(k);
    if (v === undefined) return null;
    return (
      <span title="Average monthly searches · Google Keyword Planner" className={`shrink-0 h-9 px-2 inline-flex items-center rounded-lg border text-[11px] font-semibold tabular-nums whitespace-nowrap ${v ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-400'}`}>
        {v == null ? '— /mo' : `${fmt(v)}/mo`}
      </span>
    );
  };
  const [intent, setIntent] = useState(selectedTopic?.cluster && !selectedArticle ? selectedTopic.cluster.intent || '' : '');
  const [related, setRelated] = useState(selectedTopic?.related || []);
  const bench = null; // Google gives no list of other sites' rankings, so there is no top-results benchmark


  const [draft, setDraft] = useState(selectedArticle ? selectedArticle.body || '' : '');
  const [bodyTab, setBodyTab] = useState(selectedArticle ? 'preview' : 'editor'); // 'editor' | 'preview': an article opens on its preview
  const caretRef = useRef(null); // the last cursor position in the HTML editor: article images can be placed there
  const [meta, setMeta] = useState({
    keyword: selectedArticle?.keyword || '',
    slug: selectedArticle?.slug || '', // empty = the address follows the primary keyword
    secondary: (selectedArticle?.secondary_keywords || []).join(', '),
    title: selectedArticle?.title || '',
    meta_description: selectedArticle?.meta_description || ''
  });
  const urlBase = useApi(selectedArticle ? `/businesses/${b.id}/articles/url-base` : null).data; // where this site's posts live, learned from the ones already published
  const mark = false; // keywords are bold only, no background color highlights
  const [previewView, setPreviewView] = useState('post'); // standard | post (the site's blog details page, the default) | list (the site's blog page)
  const [device, setDevice] = useState('desktop');
  const [site, setSite] = useState({ busy: false, html: '', error: '', notes: [], ref: '' });
  const siteSeq = useRef(0);
  const refKey = `growzen.layoutpost.${b.id}`;
  const [refUrl, setRefUrl] = useState(() => { try { return localStorage.getItem(refKey) || ''; } catch { return ''; } }); // a post of the site whose design the preview copies ('' = chosen automatically)
  const [refDraft, setRefDraft] = useState('');
  const useRef2 = (v) => { const clean = v.trim(); setRefUrl(clean); try { if (clean) localStorage.setItem(refKey, clean); else localStorage.removeItem(refKey); } catch { /* kept for this page only */ } };
  const [kwBusyP, setKwBusyP] = useState(false);
  const [chunkBusy, setChunkBusy] = useState(false);
  const syncingTo = useRef(null); // a saved body the draft is being loaded from (null once the draft shows it)
  const syncedKey = useRef('');  // the saved content the editor was last filled from
  useEffect(() => {
    if (selectedArticle) {
      // a background refresh (scheduled posts are re-read every 30 s) brings the same saved content again: the edits typed since
      // then (slug, title, text...) must stay, so the editor is only refilled when the SAVED content really changed
      const key = JSON.stringify([selectedArticle.id, selectedArticle.body, selectedArticle.keyword, selectedArticle.secondary_keywords, selectedArticle.title, selectedArticle.meta_description]);
      if (key === syncedKey.current) return;
      syncedKey.current = key;
      if ((selectedArticle.body || '') !== draft) syncingTo.current = selectedArticle.body || '';
      setDraft(selectedArticle.body || '');
      setMeta({
        keyword: selectedArticle.keyword || '',
        slug: selectedArticle.slug || '',
        secondary: (selectedArticle.secondary_keywords || []).join(', '),
        title: selectedArticle.title || '',
        meta_description: selectedArticle.meta_description || ''
      });
    }
  }, [selectedArticle]); // eslint-disable-line react-hooks/exhaustive-deps
  // edits not saved yet are kept in this browser, so leaving the page does not lose them
  const bk = selectedArticle ? `growzen.blogedit.${b.id}.${selectedArticle.id}` : null;
  const [restore, setRestore] = useState(null);
  useEffect(() => {
    if (!bk) return;
    try {
      const v = JSON.parse(localStorage.getItem(bk) || 'null');
      // edits kept before the article was last saved on the server (e.g. an older copy of a just-written article) are never offered back
      const savedAt = Date.parse(selectedArticle.updated_at || '') || 0;
      if (v && savedAt && !(v.at > savedAt)) { localStorage.removeItem(bk); return; }
      if (v && (v.draft !== (selectedArticle.body || '') || v.meta?.title !== (selectedArticle.title || '') || v.meta?.meta_description !== (selectedArticle.meta_description || ''))) setRestore(v);
    } catch { /* nothing kept */ }
  }, [bk]); // eslint-disable-line react-hooks/exhaustive-deps
  // The unsent draft is kept in the browser after a pause in typing (not on every key: the whole article is written each time), and at once when the page is left or closed.
  const backupNow = useRef(null);
  useEffect(() => {
    if (!bk || restore) return undefined;
    // the draft is still being loaded from a newer saved copy (an older cached copy came first): that is not the user's edit, so nothing is kept
    if (syncingTo.current !== null) {
      if (draft !== syncingTo.current) return undefined;
      syncingTo.current = null;
    }
    backupNow.current = null;
    const same = draft === (selectedArticle.body || '') && meta.title === (selectedArticle.title || '') && meta.meta_description === (selectedArticle.meta_description || '');
    if (same) return undefined;
    const save = () => { backupNow.current = null; try { localStorage.setItem(bk, JSON.stringify({ draft, meta, at: Date.now() })); } catch { /* not kept */ } };
    backupNow.current = save;
    const t = setTimeout(save, 800);
    window.addEventListener('pagehide', save);
    return () => { clearTimeout(t); window.removeEventListener('pagehide', save); };
  }, [draft, meta, bk, restore, selectedArticle]);
  useEffect(() => () => { if (backupNow.current) backupNow.current(); }, []);  // leaving the tab keeps what was typed in the last moments
  const isGenerating = Boolean(generating || (pendingArticle && pendingArticle.status === 'generating'));
  const activeArt = selectedArticle || pendingArticle;
  const liveBody = isGenerating ? (activeArt?.body || '') : (draft || activeArt?.body || '');
  const liveTitle = isGenerating ? (activeArt?.title || '') : (meta?.title || activeArt?.title || '');
  const liveMetaDesc = isGenerating ? (activeArt?.meta_description || '') : (meta?.meta_description || activeArt?.meta_description || '');
  const liveProgress = pendingArticle?.progress || (generating ? 'Connecting to Claude AI…' : '');
  const [genBusy, setGenBusy] = useState(false);
  const [genError, setGenError] = useState('');
  const [articleLength, setArticleLength] = useState(() => { try { return localStorage.getItem('growzen.articleLength') || 'standard'; } catch { return 'standard'; } });
  const pickLength = (id) => { setArticleLength(id); try { localStorage.setItem('growzen.articleLength', id); } catch { /* remembered for this page only */ } };

  // Primary + secondary keywords written by Claude AI from Google Keyword Planner ideas; the backend returns each keyword's monthly searches.
  // Manual edits stay until this runs again.
  const kwSeq = useRef(0); // only the latest keyword request may update the form (no races between overlapping calls)
  const kwTopic = useRef(topicText); // the topic the current keywords were made for
  const suggestKeywords = async (regen) => {
    const mine = ++kwSeq.current;
    setKwBusy(true); setKwError(''); setKwNote('');
    const keep = regen ? [] : selectedTopic?.selected || [];
    // The primary keyword is kept (only the secondary keywords are regenerated), unless the Topic field was changed since the keywords
    // were made: then a new primary keyword is written from the topic too.
    const topicChanged = regen && Boolean(topicText.trim()) && kwKey(topicText) !== kwKey(kwTopic.current);
    const lockedPrimary = topicChanged ? '' : kw.trim();
    const usedTopic = topicText.trim();
    try {
      const r = await api(`/businesses/${b.id}/articles/keywords`, {
        method: 'POST',
        body: { topic: topicText.trim(), related: [...(selectedTopic?.selected || []), ...related], avoid: regen ? secondaryList.filter(Boolean) : [], primary: lockedPrimary }
      });
      if (mine !== kwSeq.current) return;
      if (!lockedPrimary) setKw(r.primary || usedTopic.toLowerCase());
      kwTopic.current = usedTopic;
      setSecondaryList([...new Set([...keep, ...r.secondary])].slice(0, 10));
      setIntent(r.intent || '');
      const vols = Object.fromEntries(Object.entries(r.volumes || {}).map(([k, v]) => [k.toLowerCase(), v]));
      setKwVolumes(vols);
      const withVol = Object.values(vols).filter(v => v != null).length;
      setKwNote(r.keywords_by === 'planner_fallback'
        ? `Claude AI didn't answer usably this time, so these keywords are the most-searched Google Keyword Planner ideas for the topic.${withVol ? ` Monthly searches are shown for ${withVol} of them.` : ''} Edit them or click Regenerate Keywords.`
        : r.trends === 'ok' || r.trends === 'cached' || r.trends === 'provided'
          ? `Keywords were written by Claude AI from Google Keyword Planner ideas.${withVol ? ` Monthly searches from Keyword Planner are shown for ${withVol} of them ("— /mo" = no volume data).` : ' Keyword Planner returned no search volumes for these keywords.'}`
          : r.trends === 'not_configured'
            ? 'Google Keyword Planner is not set up on the server, so Claude AI wrote these keywords on its own. They have no verified search volumes.'
            : 'Google Keyword Planner is not available right now, so Claude AI wrote these keywords on its own. They have no verified search volumes.');
    } catch (e) {
      if (mine !== kwSeq.current) return;
      setKwError(`${e.message || e} You can type the keywords yourself below.`);
      if (!kw.trim()) setKw(topicText.trim().toLowerCase());
      if (!secondaryList.length) setSecondaryList(related.slice(0, 6));
    } finally {
      if (mine === kwSeq.current) { setKwReady(true); setKwBusy(false); }
    }
  };
  // Auto-generate once when a topic arrives from the Radar (the ref stops React StrictMode's double effect from sending two requests).
  const autoKw = useRef(false);
  // (not for a keyword cluster: it already is the validated keyword set, and Claude would replace its secondary keywords)
  useEffect(() => { if (selectedTopic && !selectedTopic.cluster && !selectedArticle && !autoKw.current) { autoKw.current = true; suggestKeywords(false); } }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // A whole cluster for this article: its primary keyword, then its secondary and long-tail keywords (no duplicates), as they are.
  const applyCluster = (c) => {
    kwSeq.current++; // a keyword request still running must not overwrite the cluster
    setKwBusy(false); setKwError('');
    setCluster(c);
    setKw(c.primary.keyword);
    if (!topicText.trim()) { setTopicText(c.primary.keyword); kwTopic.current = c.primary.keyword; }
    setSecondaryList(uniqueKeywords(c.primary.keyword, c.keywords.slice(1)));
    setIntent(c.intent || '');
    setKwVolumes(v => ({ ...v, ...clusterVolumes(c) }));
    setKwNote(clusterNote(c));
    setKwReady(true);
    toast(`Cluster “${c.name}” is now this blog's keywords`);
  };

  // Every keyword of this article is checked (Phase 1 screening) once typing pauses: spam blocks the next step, off-topic ones get a warning.
  const [screened, setScreened] = useState({}); // kwKey -> { spam, reason, hidden }
  const kwList = [kw.trim(), ...secondaryList.map(k => k.trim())].filter(Boolean);
  const kwSig = kwList.map(kwKey).join('|');
  useEffect(() => {
    if (!onGenerate || !kwReady || !kwList.length) return undefined;
    const todo = [...new Set(kwList.map(kwKey))].filter(k => !(k in screened));
    if (!todo.length) return undefined;
    const t = setTimeout(() => {
      api('/keyword-planner/screen', { method: 'POST', body: { keywords: todo, business_id: b.id } })
        .then(r => setScreened(s => ({ ...s, ...Object.fromEntries((r.keywords || []).map(x => [kwKey(x.keyword), x])) })))
        .catch(() => { /* the check is advisory: writing still works without it */ });
    }, 500);
    return () => clearTimeout(t);
  }, [kwSig, kwReady]); // eslint-disable-line react-hooks/exhaustive-deps
  const flagOf = (k) => { const s = screened[kwKey(k)]; return !s ? null : s.spam ? 'spam' : s.hidden ? 'off-topic' : null; };
  const spamKeywords = kwList.filter(k => flagOf(k) === 'spam');
  // Secondary keywords unrelated to this business are taken out of the list (not shown, not sent to the writer). The primary keyword is kept.
  useEffect(() => {
    if (!onGenerate || selectedArticle) return;
    setSecondaryList(l => { const keep = l.filter(k => !k.trim() || flagOf(k) !== 'off-topic'); return keep.length === l.length ? l : keep; });
  }, [screened]); // eslint-disable-line react-hooks/exhaustive-deps
  const dupIndex = useMemo(() => { const seen = new Set([kwKey(kw)]); return secondaryList.map(k => { const key = kwKey(k); if (!key) return false; if (seen.has(key)) return true; seen.add(key); return false; }); }, [kw, secondaryList]);

  // Existing articles this one would compete with (same primary keyword, shared keywords or a near-identical topic): a warning, never a block.
  const [overlaps, setOverlaps] = useState([]);
  const overlapSig = `${kwKey(kw)}#${uniqueKeywords(kw, secondaryList).map(kwKey).join('|')}#${kwKey(topicText)}`;
  useEffect(() => {
    if (!onGenerate || !kwReady || !kw.trim()) { setOverlaps([]); return undefined; }
    let live = true;
    const t = setTimeout(() => {
      api(`/businesses/${b.id}/blog-flow/overlap`, { method: 'POST', body: { primary: kw.trim(), secondary: uniqueKeywords(kw, secondaryList).slice(0, 30), topic: topicText.trim() || null, exclude_article_id: selectedArticle?.id || null } })
        .then(r => { if (live) setOverlaps(r.matches || []); })
        .catch(() => { if (live) setOverlaps([]); });
    }, 700);
    return () => { live = false; clearTimeout(t); };
  }, [overlapSig, kwReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // saved keywords (My Keywords) picked on this step: the first fills the primary keyword (and the topic) when empty, the rest become secondary
  const [showSaved, setShowSaved] = useState(true);
  const addSaved = (items) => {
    if (!items.length) return;
    kwSeq.current++; // a keyword request still running must not overwrite what was just added
    setKwBusy(false);
    setKwVolumes(v => ({ ...v, ...Object.fromEntries(items.filter(k => k.volume != null).map(k => [k.keyword.toLowerCase(), k.volume])) }));
    const words = items.filter(k => k.selectable !== false).map(k => k.keyword); // flagged keywords (spam, off-topic) are never added
    if (!words.length) return;
    if (!topicText.trim()) { setTopicText(words[0]); kwTopic.current = words[0]; }
    let rest = words;
    if (!kw.trim()) { setKw(words[0]); rest = words.slice(1); }
    const have = new Set([kw, ...secondaryList].map(k => k.trim().toLowerCase()).filter(Boolean));
    setSecondaryList(l => [...l.filter(k => k.trim()), ...rest.filter(k => !have.has(k.toLowerCase()))].slice(0, 10));
    setKwReady(true);
    toast(`${words.length} keyword${words.length > 1 ? 's' : ''} added to this blog`);
  };

  // Title step (still part of step 0): five SEO title options from the topic and keywords; the user picks one or types their own, then the blog is written for it.
  const [titleStage, setTitleStage] = useState(false);
  const [titleOptions, setTitleOptions] = useState([]);
  const [pickedTitle, setPickedTitle] = useState('');
  const [titleBusy, setTitleBusy] = useState(false);
  const [titleError, setTitleError] = useState('');
  const suggestTitles = async () => {
    setTitleBusy(true); setTitleError('');
    try {
      const r = await api(`/businesses/${b.id}/articles/titles`, { method: 'POST', body: { topic: topicText.trim() || kw.trim(), primary: kw.trim(), secondary: uniqueKeywords(kw, secondaryList), avoid: titleOptions } });
      setTitleOptions(r.titles || []);
      if (!pickedTitle.trim() && r.titles?.length) setPickedTitle(r.titles[0]);
    } catch (e) { setTitleError(`${e.message || e} You can type your own title below.`); }
    finally { setTitleBusy(false); }
  };
  const openTitleStep = () => { setTitleStage(true); setGenError(''); if (!titleOptions.length) suggestTitles(); };
  const h1Asked = useRef(false);  // Blog title (H1) suggestions are asked for once per title step, as soon as an SEO title is picked

  // Blog title (H1): the heading readers see on the page, separate from the SEO title; suggested for the picked SEO title, editable.
  const [blogTitleOptions, setBlogTitleOptions] = useState([]);
  const [pickedBlogTitle, setPickedBlogTitle] = useState('');
  const [blogTitleBusy, setBlogTitleBusy] = useState(false);
  const [blogTitleError, setBlogTitleError] = useState('');
  const suggestBlogTitles = async () => {
    if (!pickedTitle.trim()) return;
    setBlogTitleBusy(true); setBlogTitleError('');
    try {
      const r = await api(`/businesses/${b.id}/articles/titles`, { method: 'POST', body: { kind: 'blog', seo_title: pickedTitle.trim(), topic: topicText.trim() || kw.trim(), primary: kw.trim(), secondary: [], avoid: blogTitleOptions } });
      setBlogTitleOptions(r.titles || []);
      if (!pickedBlogTitle.trim() && r.titles?.length) setPickedBlogTitle(r.titles[0]);
    } catch (e) { setBlogTitleError(`${e.message || e} You can type your own Blog title below, or leave it the same as the SEO title.`); }
    finally { setBlogTitleBusy(false); }
  };
  useEffect(() => {
    if (!titleStage) { h1Asked.current = false; return; }
    if (!h1Asked.current && pickedTitle.trim() && !blogTitleOptions.length && !titleBusy) { h1Asked.current = true; suggestBlogTitles(); }
  }, [titleStage, pickedTitle, titleBusy]);  // eslint-disable-line react-hooks/exhaustive-deps

  // Research & brief (the SEO workflow): after the title, the research stages run and the user confirms the brief; the article is written from it.
  const [briefStage, setBriefStage] = useState(false);
  const workflowInput = () => ({
    title: pickedBlogTitle.trim() || pickedTitle.trim(), primary: kw.trim(), secondary: uniqueKeywords(kw, secondaryList),
    topic: topicText.trim() || kw.trim(), intent: intent || '', length: articleLength, audience: '', instructions: ''
  });

  // "Next: Generate Blog": the research stages and the content brief run in the background (not shown), then the blog is written from them.
  // If research fails, the blog is still written (without research).
  const [researchMsg, setResearchMsg] = useState('');
  const [researchSecs, setResearchSecs] = useState(0); // elapsed time, shown while the topic is researched
  const researchAndGenerate = async () => {
    setGenError(''); setGenBusy(true);
    const started = Date.now();
    setResearchSecs(0);
    const tick = setInterval(() => setResearchSecs(Math.round((Date.now() - started) / 1000)), 1000);
    let wf = null;
    try {
      wf = await runResearch(b, workflowInput(), (label, n, total) => setResearchMsg(`Researching the topic (step ${n} of ${total}): ${label}…`));
    } catch { wf = null; }
    setResearchMsg('Starting to write the blog…');
    try { await generateBlog(wf || undefined); } finally { clearInterval(tick); setResearchMsg(''); }
  };

  const generateBlog = (workflow) => {
    const keywords = [kw.trim(), ...uniqueKeywords(kw, secondaryList)].map(k => k.toLowerCase()).filter(Boolean); // primary first, then each secondary once
    setGenBusy(true); setGenError('');
    // once writing starts, go on to the Write step (AI Draft) and show it from the top
    return onGenerate({ topic: topicText.trim() || kw.trim(), keywords, length: articleLength, title: pickedTitle.trim(), blog_title: pickedBlogTitle.trim() || undefined, workflow: workflow && workflow.brief ? workflow : undefined })
      .then(() => { setStep(1); setTimeout(() => document.getElementById('eeat-pipeline-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50); })
      .catch(e => setGenError(e.message || String(e))).finally(() => setGenBusy(false));
  };

  const articleFields = () => ({
    keyword: meta.keyword, slug: slugify(meta.slug, 100), secondary_keywords: meta.secondary.split(',').map(k => k.trim()).filter(Boolean),
    title: meta.title, meta_description: meta.meta_description, body: draft
  });
  // The web address (slug) saves itself when it is changed (typed and left, written by AI ✨, or reset to the keyword): only the slug is sent,
  // so nothing else typed in the editor is saved or lost. Everything else still needs "Save changes".
  const slugTouched = useRef(false);
  const saveSlug = (raw) => {
    if (!selectedArticle) return Promise.resolve();
    const clean = slugify(raw, 100);
    const next = clean === slugify(meta.keyword) ? '' : clean;  // the keyword's own address is stored as "follow the keyword"
    if (next === (selectedArticle.slug || '') || (!next && !selectedArticle.slug)) return Promise.resolve();
    return api(`/businesses/${b.id}/articles/${selectedArticle.id}`, { method: 'PATCH', body: { slug: next } })
      .then(() => { slugTouched.current = false; toast('✓ Web address saved'); if (onSaved) onSaved(); })
      .catch(e => toast(e.message || String(e)));
  };
  // SEO title / meta description: typed by hand or written by AI (✨); every regeneration uses what is in the boxes now
  const regenRef = useRef(null);
  const [fieldBusy, setFieldBusy] = useState('');
  const h1Raw = (draft.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i) || [])[1];
  const h1Text = h1Raw ? (() => { const t = document.createElement('textarea'); t.innerHTML = h1Raw.replace(/<[^>]+>/g, ''); return t.value.trim(); })() : '';
  const titleNow = meta.title.trim();
  // only when the heading followed the saved SEO title and the SEO title was then changed (a separate Blog title is not a mismatch)
  const h1Differs = Boolean(selectedArticle && h1Text && titleNow && h1Text !== titleNow && h1Text === (selectedArticle.title || '').trim());
  const setBlogTitle = (v) => {
    const esc = v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    setDraft(d => (/<h1\b[^>]*>[\s\S]*?<\/h1>/i.test(d) ? d.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/i, `<h1>${esc}</h1>`) : `<h1>${esc}</h1>\n${d}`));
  };
  const updateH1 = () => {
    const esc = titleNow.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    setDraft(d => d.replace(/<h1\b[^>]*>[\s\S]*?<\/h1>/i, `<h1>${esc}</h1>`));
    toast('The article heading now matches the SEO title. Click "Save changes" to keep it.');
  };
  // Featured image: its own state, saved on its own (uploading never reloads or overwrites the unsaved title/meta/body)
  const [featured, setFeatured] = useState(() => featuredOf(selectedArticle));
  useEffect(() => { setFeatured(featuredOf(selectedArticle)); }, [selectedArticle?.id, selectedArticle?.featured_image_path, selectedArticle?.wp_media_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [saveBusy, setSaveBusy] = useState(false);
  const secondaryNow = meta.secondary.split(',').map(k => k.trim()).filter(Boolean);
  const brand = brandOf(b.name); // the short name readers know: it is written into the article and highlighted like the keywords
  const slugNow = slugify(meta.slug, 100) || slugify(meta.keyword);
  const fullUrl = urlBase?.base ? `${urlBase.base}${slugNow}${urlBase.trailing_slash ? '/' : ''}` : '';
  // is this web address already used by another blog or by a post on the website? (a message only: nothing is blocked)
  const [slugUsed, setSlugUsed] = useState(null);  // { slug, by } when taken
  const slugArticleId = selectedArticle?.id;
  useEffect(() => {
    setSlugUsed(null);
    if (!slugArticleId || !slugNow) return undefined;
    let live = true;
    const t = setTimeout(() => {
      api(`/businesses/${b.id}/articles/${slugArticleId}/slug-check?slug=${encodeURIComponent(slugNow)}`)
        .then(r => { if (live) setSlugUsed(r.used ? { slug: r.slug, by: r.by } : null); })
        .catch(() => { /* the check is only a hint */ });
    }, 500);
    return () => { live = false; clearTimeout(t); };
  }, [b.id, slugArticleId, slugNow]);
  const keywordWords = slugify(meta.keyword).split('-').filter(Boolean);
  const slugHasKeyword = keywordWords.length > 0 && keywordWords.every(w => slugNow.split('-').includes(w));
  // tables typed as Markdown are turned into tables by the server, the same way saving does
  const [rendered, setRendered] = useState({ from: '', body: '' });
  const wantsRender = bodyTab === 'preview' && draft.includes('|');
  useEffect(() => {
    if (!wantsRender || rendered.from === draft) return undefined;
    const t = setTimeout(() => api(`/businesses/${b.id}/articles/render-body`, { method: 'POST', body: { body: draft } }).then(r => setRendered({ from: draft, body: r.body })).catch(() => { }), 400);
    return () => clearTimeout(t);
  }, [wantsRender, draft]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownDraft = wantsRender && rendered.from === draft ? rendered.body : draft;
  const previewHtml = React.useMemo(() => (mark ? highlightHtml(shownDraft, meta.keyword, secondaryNow, { flag: true, brand }) : shownDraft), [shownDraft, mark, meta.keyword, meta.secondary, brand]); // eslint-disable-line react-hooks/exhaustive-deps
  const Marked = ({ text }) => (mark ? splitKeywords(text, meta.keyword, secondaryNow, brand).map((x, i) => (x.kind ? <mark key={i} data-kw={x.kind} style={Object.fromEntries(MARK_STYLE[x.kind].split(';').map(d => d.split(':')).map(([k, v]) => [k.replace(/-([a-z])/g, (_, c) => c.toUpperCase()), v]))}>{x.text}</mark> : <React.Fragment key={i}>{x.text}</React.Fragment>)) : text);
  const bodyText = draft.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
  const renderPreviewHeader = () => (
    <div className="space-y-2.5 mb-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">How it will look in Google</div>
        <div className="text-[12.5px] text-[#4d5156] truncate" title={fullUrl}>{fullUrl ? crumb(fullUrl) : 'Connect the website to see the address'}</div>
        <div className="text-[18px] leading-snug text-[#1a0dab] mt-0.5"><Marked text={meta.title || 'Your SEO title appears here'} /></div>
        <div className="text-[13px] leading-snug text-[#4d5156] mt-1"><Marked text={meta.meta_description || 'Your meta description appears here.'} /></div>
        <div className="mt-3 pt-2.5 border-t border-slate-100 grid gap-1.5 text-[12px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold text-slate-700">Web address:</span>
            {fullUrl ? <a href={fullUrl} target="_blank" rel="noreferrer noopener" className="font-mono text-[11.5px] text-indigo-700 hover:underline break-all"><span className="text-slate-500">{fullUrl.slice(0, fullUrl.length - slugNow.length - (urlBase?.trailing_slash ? 1 : 0))}</span><b>{slugNow}</b>{urlBase?.trailing_slash ? '/' : ''}</a> : <span className="font-mono text-slate-500">/{slugNow}</span>}</div>
          <div className="flex flex-wrap gap-1.5">
            {[[slugHasKeyword, 'The address has the primary keyword', 'The address is missing the primary keyword'], [slugNow.length > 0 && slugNow.length <= 75, `Short enough (${slugNow.length} characters)`, `Too long (${slugNow.length} characters): keep it under 75`], [countIn(meta.title, meta.keyword) > 0, 'The title has the primary keyword', 'The title is missing the primary keyword'],
            [countIn(meta.meta_description, meta.keyword) > 0, 'The description has the primary keyword', 'The description is missing the primary keyword']].map(([ok, yes, no]) => (
              <span key={yes} className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>{ok ? <Check size={11} strokeWidth={3} /> : <AlertTriangle size={11} />}{ok ? yes : no}</span>))}
          </div>
          {urlBase && !urlBase.learned && <div className="text-[11px] text-slate-500">Shown as {urlBase.base}: your site may place posts in another folder. It is learned from the first post you publish.</div>}
        </div>
      </div>
    </div>
  );
  const coverage = React.useMemo(() => paragraphCoverage(draft, meta.keyword, secondaryNow), [draft, meta.keyword, meta.secondary]); // eslint-disable-line react-hooks/exhaustive-deps
  const addKeywordsToParagraphs = () => {
    setKwBusyP(true);
    return api(`/businesses/${b.id}/articles/${selectedArticle.id}/keyword-paragraphs`, { method: 'POST', body: { body: draft, keyword: meta.keyword, secondary_keywords: secondaryNow }, timeout: 170000 })
      .then(r => {
        if (r.changed) setDraft(r.body);
        toast(r.changed ? `${r.changed} paragraph${r.changed === 1 ? '' : 's'} rewritten to carry a keyword${r.missing_after ? `; ${r.missing_after} could not be rewritten faithfully` : ''}. Read them, then Save changes.` : 'No paragraph could be rewritten without changing its meaning: add the keyword by hand.');
      })
      .catch(e => toast(e.message))
      .finally(() => setKwBusyP(false));
  };
  const longParas = React.useMemo(() => { // paragraphs of more than 75 words: they read better in short chunks
    try { const doc = new DOMParser().parseFromString(`<body>${draft || ''}</body>`, 'text/html'); doc.querySelectorAll('script,style').forEach(n => n.remove()); return [...doc.querySelectorAll('p')].filter(p => p.textContent.trim().split(/\s+/).length > 75).length; } catch { return 0; }
  }, [draft]);
  const chunkParagraphs = () => {
    setChunkBusy(true);
    return api(`/businesses/${b.id}/articles/${selectedArticle.id}/chunk-paragraphs`, { method: 'POST', body: { body: draft, keyword: meta.keyword, secondary_keywords: secondaryNow } })
      .then(r => { setDraft(r.body); toast(r.split ? `${r.split} long paragraph${r.split === 1 ? '' : 's'} broken into short chunks. Read them, then Save changes.` : 'Nothing could be split cleanly: the long paragraphs have no sentence breaks to cut at.'); })
      .catch(e => toast(e.message))
      .finally(() => setChunkBusy(false));
  };
  const loadSitePreview = (view) => {
    const mine = ++siteSeq.current;
    setSite(x => ({ ...x, busy: true, error: '' }));
    return api(`/businesses/${b.id}/articles/${selectedArticle.id}/site-preview`, {
      method: 'POST', timeout: 90000,
      body: { view, title: meta.title, meta_description: meta.meta_description, body: draft, slug: slugify(meta.slug, 100), keyword: meta.keyword, secondary_keywords: secondaryNow, highlight: mark, reference_url: refUrl || null }
    })
      .then(r => { if (mine === siteSeq.current) setSite({ busy: false, html: r.html, error: '', notes: r.notes || [], ref: r.reference_url || '', source: r.source || 'copy', info: r.site || null }); })
      .catch(e => { if (mine === siteSeq.current) setSite(x => ({ ...x, busy: false, html: '', error: e.message || 'The preview could not be built.' })); });
  };
  useEffect(() => {
    if (!selectedArticle || bodyTab !== 'preview' || previewView === 'standard') return undefined;
    const t = setTimeout(() => loadSitePreview(previewView), site.html ? 700 : 0); // edits: once typing pauses
    return () => clearTimeout(t);
  }, [previewView, bodyTab, mark, refUrl, draft, meta.title, meta.meta_description, meta.slug, meta.keyword, meta.secondary, featured]); // eslint-disable-line react-hooks/exhaustive-deps
  // Preview: one bar (which page on the left; device and refresh on the right), then one folded "About this preview" line with the site,
  // the post whose design is copied (and "Use another post") and the notes. The same controls as before, placed in order.
  const renderViewSwitch = () => (
    <div className="mb-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200">
        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
          {[['standard', 'Article'], ['post', 'Blog details page'], ['list', 'Blog list']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setPreviewView(id)} className={`px-3 py-1.5 rounded-md text-[12px] font-semibold cursor-pointer ${previewView === id ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>))}
        </div>
        {previewView !== 'standard' && (
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              {DEVICES.map(([id, label]) => <button key={id} type="button" onClick={() => setDevice(id)} className={`px-3 py-1.5 rounded-md text-[12px] font-semibold cursor-pointer ${device === id ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}>{label}</button>)}
            </div>
            <Button size="sm" icon={RefreshCw} busy={site.busy} onClick={() => loadSitePreview(previewView)}>Refresh with my edits</Button>
          </div>
        )}
      </div>
      {previewView !== 'standard' && (site.info?.host || site.html || previewView === 'post') && (
        <details className="group text-[12px] text-slate-600 rounded-xl border border-slate-200 bg-white px-3 py-2" data-testid="preview-about">
          <summary className="list-none flex flex-wrap items-center gap-2 cursor-pointer [&::-webkit-details-marker]:hidden">
            <ChevronRight size={15} className="text-slate-500 shrink-0 transition-transform group-open:rotate-90" />
            <span className="font-semibold text-slate-700">About this preview</span>
            {site.info?.host && <span className="font-mono text-indigo-700">{site.info.host}</span>}
            {site.info?.host && <span className="inline-block px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-semibold">{site.info.from_setup ? `Publishing Setup: ${site.info.label || 'connected website'}` : 'Project website (no publishing website is set up yet)'}</span>}
            {site.source === 'brand' && <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-semibold">Your site’s brand</span>}
          </summary>
          <div className="mt-2 space-y-2 pl-6">
            {site.info?.host && <div><span className="font-semibold text-slate-700">Preview of </span><a href={site.info.site} target="_blank" rel="noreferrer noopener" className="font-mono text-indigo-700 hover:underline">{site.info.host}</a></div>}
            {previewView === 'post' && site.source !== 'brand' && (
              <div>
                <div><span className="font-semibold text-slate-700">Design copied from: </span>{site.ref ? <a href={site.ref} target="_blank" rel="noreferrer noopener" className="text-indigo-700 hover:underline font-mono break-all">{site.ref}</a> : 'a post chosen automatically'}{refUrl ? ' (your choice)' : ''}</div>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <input className={`${inputCls} flex-1 min-w-[260px]`} value={refDraft} onChange={e => setRefDraft(e.target.value)} placeholder={`A post of your site, e.g. ${(b.website || 'https://yoursite.com').replace(/\/$/, '')}/a-post/`} aria-label="Post whose layout to copy" />
                  <Button size="sm" variant="primary" disabled={!/^https?:\/\//i.test(refDraft.trim())} onClick={() => useRef2(refDraft)}>Use another post</Button>
                  {refUrl && <Button size="sm" onClick={() => { useRef2(''); setRefDraft(''); }}>Choose automatically</Button>}
                </div>
                <div className="mt-1 text-[11.5px] text-slate-500">The preview copies this post's design: header, title and date, the picture, the sidebar, the FAQ and the blocks below it. Pick the post you like best.</div>
              </div>
            )}
            {site.html && <div className="text-[11.5px] text-slate-500">{site.notes.join(' ')}{site.source === 'brand' ? '' : ' Scripts on your site are switched off, so sliders and pop-ups do not run.'}</div>}
          </div>
        </details>
      )}
    </div>
  );
  const renderSitePreview = () => (
    <div className="space-y-2">
      {site.error && <div className="flex gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900"><AlertTriangle size={14} className="mt-0.5 shrink-0" /><div>{site.error} <button type="button" className="underline font-semibold cursor-pointer" onClick={() => setPreviewView('standard')}>Show the standard preview</button></div></div>}
      {site.busy && !site.html && <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-[13px] text-slate-500"><RefreshCw size={20} className="animate-spin text-indigo-500 mx-auto mb-2" />Reading your website's {previewView === 'list' ? 'blog page' : 'post design'}…</div>}
      {site.html && (
        <div className="rounded-xl border border-slate-200 bg-slate-100 overflow-hidden relative">
          {site.busy && <div className="absolute inset-0 bg-white/60 z-10 flex items-center justify-center"><RefreshCw size={20} className="animate-spin text-indigo-500" /></div>}
          <ScaledSiteFrame html={site.html} width={widthOf(device)} />
        </div>
      )}
    </div>
  );
  const saveArticle = () => {
    setSaveBusy(true);
    return api(`/businesses/${b.id}/articles/${selectedArticle.id}`, { method: 'PATCH', body: articleFields() })
      .then(() => { try { localStorage.removeItem(bk); } catch { /* nothing */ } toast('✓ Changes saved successfully'); if (onSaved) onSaved(); })
      .catch(e => toast(e.message))
      .finally(() => setSaveBusy(false));
  };
  // the final review shows the saved article: what is typed and not saved yet is saved first (an error stops the review)
  const beforeReview = async () => {
    const f = articleFields(), s = selectedArticle;
    const same = f.body === (s.body || '') && f.title === (s.title || '') && f.meta_description === (s.meta_description || '') && f.keyword === (s.keyword || '') && f.secondary_keywords.join() === (s.secondary_keywords || []).join();
    if (!same) await saveWithBody(draft);
  };
  const reviewProps = { prepare: beforeReview, onEdit: () => setStep(1) };
  // article images placed on the Images & Analysis step: the article is saved with them at once (publishing sends the saved article)
  const saveWithBody = (body) => api(`/businesses/${b.id}/articles/${selectedArticle.id}`, { method: 'PATCH', body: { ...articleFields(), body } })
    .then(() => { try { localStorage.removeItem(bk); } catch { /* nothing */ } if (onSaved) onSaved(); });
  const [scheduledDate] = useState(() => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); });  // right now, local (refreshed again when Schedule is actually picked)

  // Real Details step: "Include" adds one factual sentence (only what the business profile says) to the draft, then the check turns green.
  // Name, place and services go after the introduction's first paragraph; phone and website go at the end, before the schema block.
  const [includeBusy, setIncludeBusy] = useState('');
  const [includeMsg, setIncludeMsg] = useState(null); // { id, ok, text }: shown under the row, so a failure is never missed (a toast is easy to overlook)
  const includeDetail = (id) => {
    setIncludeMsg(null);
    try { includeDetailRun(id); } catch (err) { console.error('Include failed', err); setIncludeBusy(''); setIncludeMsg({ id, ok: false, text: `Could not add it: ${err?.message || err}` }); }
  };
  const includeDetailRun = (id) => {
    const e = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const bn = brandOf(b.name) || b.name;
    const place = [b.area, b.city].filter(Boolean).join(', ');
    const svc = (b.services || []).map(x => x?.name).filter(Boolean).slice(0, 4).join(', ');
    const line = {
      name: `<p>This guide is brought to you by ${e(bn)}.</p>`,
      place: `<p>${e(bn)} is based in ${e(place)}.</p>`,
      service: `<p>${e(bn)} offers ${e(svc)}.</p>`,
      phone: `<p>To talk to ${e(bn)}, call ${e(b.phone || '')}.</p>`,
      site: `<p>Learn more about ${e(bn)} at ${e(String(b.website || '').replace(/^https?:\/\//, '').replace(/\/$/, ''))}.</p>`
    }[id];
    if (!line) return;
    const base = liveBody || '';
    let next;
    if (id === 'phone' || id === 'site') {
      const at = base.search(/<script\b[^>]*application\/ld\+json/i);
      next = at >= 0 ? `${base.slice(0, at)}${line}\n${base.slice(at)}` : `${base}\n${line}`;
    } else {
      const h1End = base.search(/<\/h1>/i);
      const p = base.indexOf('</p>', h1End >= 0 ? h1End : 0);
      next = p >= 0 ? `${base.slice(0, p + 4)}\n${line}${base.slice(p + 4)}` : `${line}\n${base}`;
    }
    setDraft(next);
    // saved at once: the article list reloads the saved article now and then, which would otherwise bring the old text back
    if (selectedArticle) {
      setIncludeBusy(id);
      saveWithBody(next)
        .then(() => setIncludeMsg({ id, ok: true, text: 'Added to the article and saved.' }))
        .catch(err => { console.error('Include save failed', err); setIncludeMsg({ id, ok: false, text: `Added to the draft, but saving failed: ${err?.message || err}` }); })
        .finally(() => setIncludeBusy(''));
    } else setIncludeMsg({ id, ok: true, text: 'Added to the draft.' });
  };

  const next = () => {
    if (step === 0) {
      // Topic & Intent -> write the article for real, then go to the AI Draft
      if (kwReady && kw.trim()) generateBlog().then(() => setStep(1));
      else setGenError('Generate the keywords first: the article is written from them.');
      return;
    }
    if (step === PUBLISH_STEP) return undefined;
    return setStep(s => Math.min(STEPS.length - 1, s + 1));
  };

  return (
    <div id="eeat-pipeline-workspace" className="grid grid-cols-1 xl:grid-cols-4 gap-4 scroll-mt-6">
      {/* Step Navigator: Topic & Intent belongs to "Keywords & topic", so it is shown on its own, full width, without this list */}
      {step > 0 && <Card title="E-E-A-T Content Pipeline" className="xl:col-span-1">
        <ol className="space-y-1.5">
          {STEPS.map((s, i) => i === 0 ? null : (
            <li key={s}>
              <button
                onClick={() => (selectedArticle || i <= step) && setStep(i)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[12px] font-semibold text-left transition-colors cursor-pointer ${i === step
                  ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30'
                  : i < step
                    ? 'text-slate-800 hover:bg-slate-50'
                    : 'text-slate-500'
                  }`}
              >
                <span className={`w-5 h-5 rounded-full text-[10px] flex items-center justify-center font-bold ${i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-white text-blue-600' : 'bg-slate-100 text-slate-500'
                  }`}>
                  {i < step ? <Check size={11} strokeWidth={3} /> : i}
                </span>
                <span className="truncate">{s}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="mt-4 p-3 rounded-xl bg-white border border-slate-200 text-[11px] text-slate-500 leading-relaxed">
          <ShieldCheck size={13} className="text-emerald-700 inline mr-1" />
          The checks on the next steps are computed from your own draft and your business profile. Nothing is assumed or invented.
        </div>
      </Card>}

      {/* Main Step Workspace */}
      <Card
        className={step === 0 ? 'xl:col-span-4' : 'xl:col-span-3'}
        title={STEPS[step]}
        action={(
          <div className="flex items-center gap-2">
            {/* Back: to the previous step of the pipeline (Images & Analysis and later; the AI Draft has "Back to my blogs" above) */}
            {step >= 2 && <Button disabled={genBusy} onClick={() => setStep(s => Math.max(1, s - 1))} data-testid="step-back">
              <ChevronRight size={13} className="rotate-180" />
              Back
            </Button>}
            {step === 0 && !titleStage && onManual && !selectedArticle && <Button icon={ClipboardPaste} onClick={() => setManualOpen(true)}>Paste my own blog</Button>}
            {step === 0 && !titleStage && <Button onClick={() => setShowSaved(s => !s)}>{showSaved ? 'Hide My Keywords' : 'My Keywords'}</Button>}
            {step !== 0 && step !== PUBLISH_STEP && <Button variant="secondary" busy={genBusy} onClick={next}>
              Next Step
              <ChevronRight size={13} />
            </Button>}
          </div>
        )}
      >
        {manualOpen && <ManualBlogModal b={b} open onClose={() => setManualOpen(false)}
          onSaved={(a) => { setManualOpen(false); toast('Your blog is saved as a draft and opened in the editor'); onManual(a); }} />}
        {/* Step 0, part 2: SEO title (pick one of five or type your own), then the blog is written for it */}
        {/* Step 0, part 3: research stages and the content brief (the SEO workflow) */}
        {step === 0 && titleStage && briefStage && (
          <ResearchBriefStep b={b} input={workflowInput()} onBack={() => setBriefStage(false)}
            onGenerate={(wf) => generateBlog(wf)} genBusy={genBusy} generating={generating} genError={genError} />
        )}

        {step === 0 && titleStage && !briefStage && (() => {
          const backToKeywords = () => { setTitleStage(false); setTitleOptions([]); setPickedTitle(''); setBlogTitleOptions([]); setPickedBlogTitle(''); setBlogTitleError(''); };
          const secCount = uniqueKeywords(kw, secondaryList).length;
          const lengthLabel = (ARTICLE_LENGTHS.find(l => l.id === articleLength) || ARTICLE_LENGTHS[1]);
          return (
          <div className="space-y-3">
            <div className="text-[12px] text-slate-500">Step 2 of 3 · Titles. Pick the SEO title and the Blog title. Next, the topic is researched and the blog is written.</div>
            <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-4 items-start">
              <div className="space-y-4 min-w-0">
                {/* 1. SEO title: the picked suggestion, editable; the others in the dropdown */}
                <EditorSection n={1} title="SEO title (shown on Google)" subtitle="Edit it, or click the arrow to pick another suggestion. 30 to 60 characters with the primary keyword works best."
                  action={<Button size="sm" icon={RefreshCw} busy={titleBusy} onClick={suggestTitles}>Regenerate Titles</Button>}>
                  {titleBusy && !titleOptions.length && <div className="text-[11.5px] text-indigo-700 flex items-center gap-1.5"><RefreshCw size={12} className="animate-spin" />Writing SEO titles with Claude AI…</div>}
                  <TitlePicker value={pickedTitle} onChange={setPickedTitle} options={titleOptions} placeholder="Type the SEO title" label="SEO title" testid="seo-title" min={30} max={60} kw={kw} />
                  {titleError && <div className="text-[11.5px] text-amber-800">{titleError}</div>}
                </EditorSection>

                {/* 2. Blog title (H1): the same way, suggested for the SEO title */}
                <EditorSection n={2} title="Blog title (H1)" subtitle="The heading readers see on the blog page. It can be longer and more descriptive than the SEO title."
                  action={<Button size="sm" icon={blogTitleOptions.length ? RefreshCw : Sparkles} busy={blogTitleBusy} disabled={!pickedTitle.trim()} onClick={suggestBlogTitles}>{blogTitleOptions.length ? 'Regenerate' : 'Suggest Blog titles'}</Button>}>
                  {blogTitleBusy && !blogTitleOptions.length && <div className="text-[11.5px] text-indigo-700 flex items-center gap-1.5"><RefreshCw size={12} className="animate-spin" />Writing Blog titles with Claude AI…</div>}
                  <TitlePicker value={pickedBlogTitle} onChange={setPickedBlogTitle} options={blogTitleOptions} placeholder={pickedTitle.trim() ? 'Type the Blog title (empty = same as the SEO title)' : 'Pick an SEO title first'} label="Blog title" testid="h1" min={35} max={90} kw={kw} />
                  {blogTitleError && <div className="text-[11.5px] text-amber-800">{blogTitleError}</div>}
                </EditorSection>
              </div>

              {/* right: what this blog uses, and the buttons, always on screen */}
              <aside className={`${SECTION_CLS} space-y-3 xl:sticky xl:top-4`} aria-label="This blog" data-testid="title-summary">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[14px] font-bold text-slate-900">This blog</div>
                  <button type="button" disabled={genBusy} onClick={backToKeywords} className="text-[12px] font-semibold text-indigo-600 hover:underline cursor-pointer disabled:opacity-50">Change</button>
                </div>
                <Field label="Topic" hint="After changing it, click Regenerate Titles.">
                  <input className={inputCls} value={topicText} onChange={e => setTopicText(e.target.value)} aria-label="Topic" />
                </Field>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[12.5px]">
                  <dt className="text-slate-500">Primary keyword</dt><dd className="font-semibold text-slate-800 truncate" title={kw}>{kw || '—'}</dd>
                  <dt className="text-slate-500">Secondary</dt><dd className="font-semibold text-slate-800">{secCount} keyword{secCount === 1 ? '' : 's'}</dd>
                  <dt className="text-slate-500">Length</dt><dd className="font-semibold text-slate-800">{lengthLabel.label} <span className="font-normal text-slate-500">({lengthLabel.words})</span></dd>
                </dl>
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <Button variant="ai" icon={Sparkles} className="w-full justify-center" busy={genBusy} disabled={!pickedTitle.trim() || titleBusy || generating || genBusy} onClick={researchAndGenerate}>Next: Generate Blog</Button>
                  <Button className="w-full justify-center" disabled={genBusy} onClick={backToKeywords}>Back to keywords</Button>
                  {!pickedTitle.trim() && <div className="text-[11.5px] text-amber-700">Pick or type an SEO title first.</div>}
                  {generating && <div className="text-[11.5px] text-amber-700 font-semibold">An article is being written; wait for it to finish.</div>}
                  {genError && <div className="text-[12px] text-red-600">{genError}</div>}
                  {researchMsg && <div className="text-[11.5px] text-indigo-700 flex items-start gap-1.5"><RefreshCw size={12} className="animate-spin mt-0.5 shrink-0" /><span>{researchMsg}
                    <span className="block text-slate-500 tabular-nums">{Math.floor(researchSecs / 60)}:{String(researchSecs % 60).padStart(2, '0')} elapsed (research usually takes under a minute)</span></span></div>}
                </div>
              </aside>
            </div>
          </div>
          );
        })()}
        {/* Step 0: Keyword & Intent. Two equal halves: the topic (and saved keywords) on the left; the keywords, length and Next on the right */}
        {step === 0 && !titleStage && (
          <div className="space-y-3">
          <div className="text-[12px] text-slate-500">Step 1 of 3 · Topic and keywords. Type the topic and generate the keywords. Next, you choose the SEO title.</div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
            <div className="space-y-4 min-w-0">
              {/* 1. Topic */}
              <EditorSection n={1} title="Topic" subtitle="Picked from Trending Topics Radar, or type your own topic.">
                <input className={inputCls} placeholder="e.g. social media marketing" value={topicText} onChange={e => setTopicText(e.target.value)} aria-label="Topic" />
              </EditorSection>
              {/* 3. My saved keywords (opened with the My Keywords button) */}
              {onGenerate && showSaved && <SavedKeywordPicker b={b} inUse={[kw, ...secondaryList]} onAdd={addSaved} onUseCluster={applyCluster} />}
            </div>
            {/* right: the keywords for this article, then the length and the next button */}
            <div className="space-y-4 min-w-0">
                {/* 2. Keywords for this article */}
                {onGenerate && (
                  <EditorSection n={2} title="Keywords for this article" subtitle="The primary keyword and the secondary keywords the blog is written with."
                    action={<Button size="sm" icon={RefreshCw} busy={kwBusy} disabled={topicText.trim().length < 2} onClick={() => suggestKeywords(kwReady)}>
                        {!kwReady ? 'Generate Keywords' : topicText.trim() && kwKey(topicText) !== kwKey(kwTopic.current) ? 'Regenerate Keywords' : 'Regenerate Secondary Keywords'}
                      </Button>}>
                    {kwBusy && <div className="text-[11.5px] text-indigo-700 flex items-center gap-1.5"><RefreshCw size={12} className="animate-spin" />Writing keywords for “{topicText}” with Claude AI…</div>}
                    {kwError && <div className="text-[11.5px] text-amber-800">{kwError}</div>}
                    {kwReady && !kwBusy && kwNote && <div className="text-[11px] text-slate-500">{kwNote}</div>}
                    {!kwReady && !kwBusy && <div className="text-[11.5px] text-slate-500">Enter a topic and click Generate Keywords. The blog is written after you confirm the keywords.</div>}
                    {kwReady && (
                      <>
                        {intent && <div className="text-[11.5px] text-slate-600">Search intent: <span className="inline-block px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 font-semibold capitalize">{intent}</span></div>}
                        <Field label="Primary keyword" hint="Appears in the title, meta description and introduction">
                          <div className="flex items-center gap-1.5">
                            <input className={inputCls} value={kw} onChange={e => setKw(e.target.value)} />
                            <VolTag k={kw} />
                          </div>
                          <KwFlag flag={flagOf(kw)} />
                          {slugify(kw) && <div className="mt-1 text-[11.5px] text-slate-500 break-all">The article's web address ends with <span className="font-mono font-semibold text-slate-700">/{slugify(kw)}</span> (you can change it after the article is written).</div>}
                        </Field>
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">Secondary keywords <span className="normal-case tracking-normal font-normal text-slate-400">({secondaryList.filter(k => k.trim()).length}, 5 to 10 works best; edit, add or remove)</span></div>
                          <div className="grid grid-cols-1 gap-2">
                            {secondaryList.map((k, i) => (
                              <div key={i}>
                              <div className="flex items-center gap-1.5">
                                <input className={inputCls} value={k} aria-label={`Secondary keyword ${i + 1}`} onChange={e => setSecondaryList(l => l.map((x, j) => (j === i ? e.target.value : x)))} />
                                {longTail.has(kwKey(k)) && <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10.5px] font-semibold text-slate-600" title="Long-tail keyword of the cluster">long-tail</span>}
                                <VolTag k={k} />
                                <button type="button" title="Remove" className="h-9 w-9 shrink-0 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer" onClick={() => setSecondaryList(l => l.filter((_, j) => j !== i))}>×</button>
                              </div>
                              {dupIndex[i] ? <div className="mt-0.5 text-[11px] text-amber-700">Duplicate: already in this article's keywords, it is sent only once.</div> : <KwFlag flag={flagOf(k)} />}
                              </div>
                            ))}
                          </div>
                          <Button size="sm" icon={Plus} className="mt-2" onClick={() => setSecondaryList(l => [...l, ''])}>Add keyword</Button>
                        </div>
                      </>
                    )}
                  </EditorSection>
                )}
              <aside className={`${SECTION_CLS} space-y-3`} aria-label="This article" data-testid="topic-summary">
                <div className="text-[14px] font-bold text-slate-900">Length and next step</div>
                {onGenerate && (
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">Article length</div>
                    <div className="grid grid-cols-1 gap-1.5">
                      {ARTICLE_LENGTHS.map(l => (
                        <button key={l.id} type="button" onClick={() => pickLength(l.id)} aria-pressed={articleLength === l.id}
                          className={`px-3 py-2 rounded-xl border flex items-center justify-between gap-3 text-left cursor-pointer transition-all ${articleLength === l.id ? 'bg-indigo-600 border-indigo-600 text-white shadow-md' : 'bg-white border-slate-200 text-slate-700 hover:border-indigo-300'}`}>
                          <span className="text-[12.5px] font-bold">{l.label}</span>
                          <span className={`text-[11px] ${articleLength === l.id ? 'text-indigo-100' : 'text-slate-500'}`}>{l.words} · {l.time}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {onGenerate && (
                  <div className="space-y-1.5 pt-3 border-t border-slate-100">
                    {kwReady && overlaps.length > 0 && (
                      <div role="status" data-testid="overlap-warning" className={`rounded-xl border p-3 text-[11.5px] ${overlaps.some(m => m.level === 'high') ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-slate-200 bg-white text-slate-700'}`}>
                        <div className="font-bold">{overlaps.some(m => m.level === 'high') ? 'A similar article already exists' : 'Articles on a related topic exist'}</div>
                        <ul className="mt-1 space-y-1">
                          {overlaps.slice(0, 4).map(m => <li key={m.article_id}><span className="font-semibold">“{m.title}”</span> <span className="text-slate-500">({m.publishing_status || m.status}): {m.reason}</span></li>)}
                        </ul>
                        <div className="mt-1 text-slate-600">Two articles on the same keyword compete with each other in Google. Consider updating the existing one, or pick a different primary keyword. You can still continue.</div>
                      </div>
                    )}
                    {kwReady && spamKeywords.length > 0 && <div role="alert" className="text-[11.5px] font-semibold text-rose-700">Remove the spam keyword{spamKeywords.length > 1 ? 's' : ''} first: {spamKeywords.join(', ')}.</div>}
                    <Button variant="ai" icon={Sparkles} className="w-full justify-center" busy={genBusy} disabled={!kwReady || kwBusy || !kw.trim() || generating || spamKeywords.length > 0} onClick={openTitleStep}>Next: Choose SEO Title</Button>
                    {generating && <div className="text-[11.5px] text-amber-700 font-semibold">An article is being written; wait for it to finish.</div>}
                    {!kwReady && !kwBusy && <div className="text-[11.5px] text-amber-700">Generate the keywords first.</div>}
                    <div className="text-[11.5px] text-slate-500">Next you choose the SEO title; then a complete blog (meta description, introduction, H2/H3 sections, FAQs, conclusion) is written with the keywords above and opened for review.</div>
                  </div>
                )}
                {genError && <div className="text-[12px] text-red-600">{genError}</div>}
              </aside>
            </div>
          </div>
          </div>
        )}

        {/* Step 1: AI Draft */}
        {step === 1 && (
          <div className="space-y-4">
            {restore && (
              <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900">
                <span className="flex-1 min-w-[220px]"><b>Unsaved edits found</b> from {new Date(restore.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}: you changed this article and did not press Save.</span>
                <button type="button" className="h-8 px-3 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer" onClick={() => { setDraft(restore.draft); setMeta(restore.meta); setRestore(null); }}>Restore my edits</button>
                <button type="button" className="h-8 px-3 rounded-lg bg-white ring-1 ring-inset ring-amber-300 font-semibold cursor-pointer" onClick={() => { try { localStorage.removeItem(bk); } catch { /* nothing */ } setRestore(null); }}>Discard</button>
              </div>
            )}
            {/* Status indicator bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-gradient-to-r from-indigo-50 via-purple-50 to-pink-50 border border-indigo-200">
              <div className="flex items-center gap-2.5">
                {isGenerating ? (
                  <span className="relative flex h-3 w-3">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
                  </span>
                ) : (
                  <Check size={15} className="text-emerald-600" />
                )}
                <div>
                  <div className="text-[12.5px] font-bold text-indigo-950 flex items-center gap-2">
                    {isGenerating ? 'AI is writing your blog live…' : 'AI Blog Draft Ready'}
                    <span className="text-[10px] uppercase tracking-wider bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full font-semibold">
                      Claude Haiku 5.5
                    </span>
                  </div>
                  <div className="text-[11.5px] text-indigo-700 font-medium">
                    {isGenerating ? (liveProgress || 'Streaming line by line…') : 'Completed and validated. Review and edit below.'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 text-[11px] font-mono text-slate-500">
                <span>{liveBody.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length} words</span>
                {isGenerating && pendingLength && <span>• <ElapsedTime since={startedAt} /></span>}
              </div>
            </div>

            {/* If article completed and selected: show full editor */}
            {selectedArticle && !isGenerating ? (
              <div className="space-y-4">
                {/* 1. What Google shows: SEO title, Blog title (H1), meta description, web address */}
                <EditorSection n={1} title="Google search result" subtitle="The title, heading, description and web address people see on Google and at the top of the blog page.">
                <SeoField kind="title" value={meta.title} onChange={v => setMeta(m => ({ ...m, title: v }))}
                  onRegenerate={selectedArticle ? () => regenRef.current?.run('title') : null} busy={fieldBusy === 'title'} disabled={Boolean(fieldBusy)} />
                {h1Differs && (
                  <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 rounded-xl bg-indigo-50 border border-indigo-200 text-[12px] text-indigo-900">
                    <Sparkles size={13} className="text-indigo-500 shrink-0" />
                    <span className="flex-1 min-w-[220px]">The SEO title changed. The article heading still says <b>“{h1Text}”</b>.</span>
                    <Button size="sm" onClick={updateH1}>Update heading only</Button>
                    <Button size="sm" variant="ai" icon={Sparkles} onClick={() => regenRef.current?.run('full')}>Regenerate article for this title</Button>
                  </div>
                )}
                <Field label="Blog title (H1)" hint="The heading readers see on the blog page. It can differ from the SEO title (which is shown in Google).">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input className={`${inputCls} pr-11`} value={h1Text} onChange={e => setBlogTitle(e.target.value)} placeholder="The article's main heading" />
                      <span className="absolute right-1.5 top-1/2 -translate-y-1/2"><AiFieldButton busy={fieldBusy === 'h1'} disabled={Boolean(fieldBusy)} title="Write a new Blog title (H1) with AI" onClick={() => regenRef.current?.run('h1')} /></span>
                    </div>
                    <span className={`text-[11.5px] font-semibold shrink-0 tabular-nums ${h1Text.length >= 35 && h1Text.length <= 90 ? 'text-emerald-700' : 'text-amber-700'}`}>{h1Text.length} / 35-90</span>
                  </div>
                  {h1Text && meta.keyword.trim() && !h1Text.toLowerCase().includes(meta.keyword.trim().toLowerCase()) && <div className="mt-1 text-[11.5px] text-amber-800">The Blog title does not contain the primary keyword “{meta.keyword}”.</div>}
                </Field>
                <SeoField kind="meta" value={meta.meta_description} onChange={v => setMeta(m => ({ ...m, meta_description: v }))}
                  onRegenerate={selectedArticle ? () => regenRef.current?.run('meta') : null} busy={fieldBusy === 'meta'} disabled={Boolean(fieldBusy)} />
                <Field label="Web address (slug)" hint={slugUsed ? undefined : meta.slug.trim() ? 'Your own words. Click “Use the primary keyword” to follow the keyword again.' : 'Follows the primary keyword: change the keyword and this changes with it. Type here to set your own.'}>
                  <div className="flex flex-wrap items-center gap-2">
                    <div className={`flex items-center min-w-0 flex-1 rounded-lg border bg-white overflow-hidden focus-within:ring-2 ${slugUsed ? 'border-rose-400 focus-within:ring-rose-300' : 'border-slate-300 focus-within:ring-indigo-500'}`}>
                      <span className="px-2.5 py-2 bg-slate-50 text-[12px] text-slate-500 border-r border-slate-200 whitespace-nowrap max-w-[55%] truncate" title={urlBase?.base}>{urlBase?.base ? urlBase.base.replace(/^https?:\/\//, '') : '/'}</span>
                      <input className="flex-1 min-w-0 px-2.5 py-2 text-[13px] font-mono outline-none" value={meta.slug.trim() ? meta.slug : slugify(meta.keyword)} aria-label="Web address slug" maxLength={100}
                        onChange={e => { slugTouched.current = true; setMeta(m => ({ ...m, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-\s]+/g, '').replace(/\s+/g, '-') })); }}
                        onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                        onBlur={() => {
                          setMeta(m => ({ ...m, slug: slugify(m.slug, 100) === slugify(m.keyword) ? '' : slugify(m.slug, 100) }));
                          if (slugTouched.current) saveSlug(meta.slug);
                        }} />
                      <AiFieldButton busy={fieldBusy === 'slug'} disabled={Boolean(fieldBusy)} title="Write a new web address with AI (keeps the primary keyword)" onClick={() => regenRef.current?.run('slug')} />
                    </div>
                    {meta.slug.trim() && slugify(meta.slug, 100) !== slugify(meta.keyword) && <Button size="sm" onClick={() => { setMeta(m => ({ ...m, slug: '' })); saveSlug(''); }}>Use the primary keyword</Button>}
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-semibold ${slugHasKeyword ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-amber-50 border-amber-200 text-amber-800'}`}>{slugHasKeyword ? <Check size={11} strokeWidth={3} /> : <AlertTriangle size={11} />}{slugHasKeyword ? 'Has the primary keyword' : 'Without the primary keyword'}</span>
                  </div>
                  {slugUsed && (
                    <div className="mt-1.5 flex items-center gap-1.5 text-[12px] font-semibold text-rose-700" role="alert">
                      <AlertTriangle size={13} className="shrink-0" />
                      <span><span className="font-mono">{slugUsed.slug}</span> is already taken ({slugUsed.by}). Try another web address.</span>
                    </div>
                  )}
                  {fullUrl && <div className="mt-1 text-[11.5px] text-slate-500 break-all">Full address: <span className="font-mono">{fullUrl}</span></div>}
                </Field>
                </EditorSection>
                {/* 2. Keywords: the keywords and how often the article uses them */}
                <EditorSection n={2} title="Keywords" subtitle="The words this article is written for. The counts below update as you edit.">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field label="Primary keyword" hint="Must appear in the title, meta description and introduction"><input className={inputCls} value={meta.keyword} onChange={e => setMeta(m => ({ ...m, keyword: e.target.value }))} /></Field>
                  <Field label="Secondary keywords" hint="Comma separated; each should appear in the article"><input className={inputCls} value={meta.secondary} onChange={e => setMeta(m => ({ ...m, secondary: e.target.value }))} /></Field>
                </div>
                {(() => {
                  const text = `${meta.title} ${meta.meta_description} ${draft.replace(/<[^>]+>/g, ' ')}`;
                  const secondary = meta.secondary.split(',').map(k => k.trim()).filter(Boolean);
                  const chip = (k, primary) => {
                    const n = countIn(text, k);
                    return (
                      <span key={k} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] font-semibold ${n ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}
                        title={n ? `Used ${n} time${n > 1 ? 's' : ''} in the title, meta description and article` : 'Not used yet: add it to the article'}>
                        {n ? <Check size={11} strokeWidth={3} /> : <AlertTriangle size={11} />}
                        {primary && <span className="text-[10px] uppercase tracking-wide opacity-70">Primary</span>}
                        {k}<span className="font-mono opacity-70">{n ? `×${n}` : 'missing'}</span>
                      </span>
                    );
                  };
                  const all = [meta.keyword.trim(), ...secondary].filter(Boolean);
                  const used = all.filter(k => countIn(text, k) > 0).length;
                  return (
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                      <button type="button" onClick={() => setUsageOpen(o => !o)} aria-expanded={usageOpen} data-testid="usage-toggle"
                        className="w-full flex flex-wrap items-center gap-x-2 gap-y-1 text-left cursor-pointer">
                        <ChevronRight size={15} className={`text-slate-500 shrink-0 transition-transform ${usageOpen ? 'rotate-90' : ''}`} />
                        <span className="text-[11.5px] font-semibold text-slate-700">Keyword use in this article</span>
                        <span className={`text-[11.5px] font-semibold ${used === all.length ? 'text-emerald-700' : 'text-amber-700'}`}>{used} of {all.length} keywords used</span>
                        {coverage.total > 0 && coverage.missing.length > 0 && <span className="text-[11.5px] font-semibold text-amber-700">· {coverage.missing.length} of {coverage.total} paragraphs have no keyword</span>}
                        {longParas > 0 && <span className="text-[11.5px] font-semibold text-amber-700">· {longParas} long paragraph{longParas === 1 ? '' : 's'}</span>}
                        <span className="ml-auto text-[11px] font-semibold text-indigo-600">{usageOpen ? 'Hide' : 'Show'}</span>
                      </button>
                      {usageOpen && (<>
                      <div className="flex flex-wrap items-center gap-2 text-[12px]">
                        {longParas > 0 && (<>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border bg-amber-50 border-amber-200 text-amber-900 font-semibold"><AlertTriangle size={12} />{longParas} long paragraph{longParas === 1 ? '' : 's'}</span>
                          <Button size="sm" busy={chunkBusy} onClick={chunkParagraphs}>Break into short chunks</Button>
                        </>)}
                        {coverage.total > 0 && (coverage.missing.length === 0
                          ? <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold"><Check size={12} strokeWidth={3} />Every paragraph ({coverage.total}) has a keyword</span>
                          : <>
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border bg-amber-50 border-amber-200 text-amber-900 font-semibold" title={`Paragraphs without a keyword: ${coverage.missing.join(', ')}`}><AlertTriangle size={12} />{coverage.missing.length} of {coverage.total} paragraphs have no keyword</span>
                            <Button size="sm" variant="ai" icon={Sparkles} busy={kwBusyP} onClick={addKeywordsToParagraphs}>Add a keyword to those paragraphs</Button>
                          </>)}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {meta.keyword.trim() && chip(meta.keyword.trim(), true)}
                        {secondary.map(k => chip(k, false))}
                        {brand && (() => {
                          const n = countIn(text, brand); return (
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11.5px] font-semibold ${n >= 2 ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`} title={n >= 2 ? `Your brand name is used ${n} times` : 'Mention your brand name a few times'}>
                              {n >= 2 ? <Check size={11} strokeWidth={3} /> : <AlertTriangle size={11} />}<span className="text-[10px] uppercase tracking-wide opacity-70">Brand</span>{brand}<span className="font-mono opacity-70">×{n}</span>
                            </span>);
                        })()}
                        {!secondary.length && <span className="text-[11.5px] text-slate-500">No secondary keywords. Add some above, separated by commas.</span>}
                      </div>
                      </>)}
                    </div>
                  );
                })()}
                </EditorSection>
                {/* 3. Featured image */}
                {selectedArticle && <EditorSection n={3} title="Featured image" subtitle="Shown on the blog list card and at the top of the post.">
                {selectedArticle && <DuplicateNotice b={b} article={selectedArticle} title={meta.title} image={featured} />}
                {selectedArticle && <FeaturedImageField b={b} article={selectedArticle} value={featured} onChange={setFeatured} toast={toast} hideTitle />}
                </EditorSection>}
                {/* 4. Article Body: HTML Editor & Live Preview */}
                <div className={`${SECTION_CLS} space-y-3`}>
                  {/* row 1: the title, and the switch between editing and previewing */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                    <SectionHead n={selectedArticle ? 4 : 3} title="Article" subtitle="Edit the HTML, or switch to Preview to see the blog as it will look." />
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
                        <button
                          type="button"
                          onClick={() => setBodyTab('editor')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold transition-all cursor-pointer ${bodyTab === 'editor'
                            ? 'bg-white text-indigo-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                            }`}
                        >
                          <Code size={13} />
                          HTML Editor
                        </button>
                        <button
                          type="button"
                          onClick={() => setBodyTab('preview')}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-[12px] font-semibold transition-all cursor-pointer ${bodyTab === 'preview'
                            ? 'bg-white text-indigo-700 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/50'
                            }`}
                        >
                          <Eye size={13} />
                          Preview
                        </button>
                      </div>
                  </div>
                  {/* row 2: the tools, on the right: downloads, then Regenerate Content */}
                  {selectedArticle && (
                    <div className="flex flex-wrap-reverse items-center justify-end gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="order-2 flex flex-wrap items-center gap-2">
                      {selectedArticle && <RegenerateContent ref={regenRef} b={b} article={selectedArticle} body={draft} onAccept={setDraft} toast={toast} onFieldBusy={setFieldBusy}
                        fields={{ title: meta.title, meta_description: meta.meta_description, keyword: meta.keyword, secondary_keywords: meta.secondary.split(',').map(k => k.trim()).filter(Boolean), slug: meta.slug.trim() || slugify(meta.keyword) }}
                        onField={(field, value) => { if (field === 'h1') setBlogTitle(value); else { setMeta(m => ({ ...m, [field]: value })); if (field === 'slug') saveSlug(value); } }} />}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                      {selectedArticle && <ArticleDownloads b={b} article={{ ...selectedArticle, body: draft, title: meta.title, meta_description: meta.meta_description, keyword: meta.keyword, slug: meta.slug.trim() || slugify(meta.keyword), secondary_keywords: secondaryNow }} />}
                      </div>
                    </div>
                  )}

                  {bodyTab === 'editor' ? (
                    <div>
                      <textarea
                        rows={18}
                        className={`${areaCls} font-mono text-[12px] leading-relaxed`}
                        value={draft}
                        onChange={e => setDraft(e.target.value)}
                        onSelect={e => { caretRef.current = e.target.selectionStart; }}
                        placeholder="<h2>Introduction</h2><p>Article body HTML content...</p>"
                      />
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>Direct HTML edit mode: preserves &lt;h1&gt;, &lt;h2&gt;, &lt;h3&gt;, &lt;p&gt;, lists, FAQs, schema, and links.</span>
                        <span>{draft.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(Boolean).length} words</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      {renderViewSwitch()}
                      {previewView !== 'standard' ? renderSitePreview() : (<>
                        {renderPreviewHeader()}
                        <div className="rounded-xl border border-slate-200 bg-white p-6 min-h-[380px] shadow-xs">{/* the whole article, no inner scroll box (a long article looked cut off half way) */}
                          {draft && draft.trim() ? (
                            <article
                              className="blog-preview-article text-[13.5px] text-slate-800 leading-relaxed space-y-4
                            [&_h1]:text-[22px] [&_h1]:font-extrabold [&_h1]:text-slate-900 [&_h1]:mt-2 [&_h1]:mb-3 [&_h1]:leading-tight
                            [&_h2]:text-[17px] [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-6 [&_h2]:mb-2.5 [&_h2]:border-b [&_h2]:border-slate-100 [&_h2]:pb-1.5
                            [&_h3]:text-[14.5px] [&_h3]:font-semibold [&_h3]:text-slate-800 [&_h3]:mt-4 [&_h3]:mb-2
                            [&_h4]:text-[13px] [&_h4]:font-semibold [&_h4]:text-slate-800 [&_h4]:mt-3 [&_h4]:mb-1
                            [&_p]:text-slate-700 [&_p]:leading-relaxed [&_p]:my-2.5
                            [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1.5 [&_ul]:my-3
                            [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1.5 [&_ol]:my-3
                            [&_li]:text-slate-700 [&_li]:leading-relaxed
                            [&_strong]:font-bold [&_strong]:text-slate-950
                            [&_em]:italic [&_em]:text-slate-700
                            [&_blockquote]:border-l-4 [&_blockquote]:border-indigo-500 [&_blockquote]:bg-slate-50/60 [&_blockquote]:p-3.5 [&_blockquote]:my-3.5 [&_blockquote]:italic [&_blockquote]:text-slate-700 [&_blockquote]:rounded-r-lg
                            [&_a]:text-indigo-600 [&_a]:underline [&_a]:hover:text-indigo-800
                            [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_table]:border-collapse [&_table]:my-4 [&_table]:text-[12.5px]
                            [&_th]:border [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:p-2.5 [&_th]:text-left [&_th]:font-semibold
                            [&_td]:border [&_td]:border-slate-200 [&_td]:p-2.5
                            [&_figure]:my-4 [&_img]:max-w-full [&_img]:h-auto [&_img]:rounded-lg
                            [&_.faq]:p-4 [&_.faq]:rounded-xl [&_.faq]:bg-slate-50 [&_.faq]:border [&_.faq]:border-slate-200 [&_.faq]:my-3
                            [&_.cta]:p-5 [&_.cta]:rounded-xl [&_.cta]:bg-gradient-to-r [&_.cta]:from-indigo-50 [&_.cta]:to-purple-50 [&_.cta]:border [&_.cta]:border-indigo-100 [&_.cta]:text-center [&_.cta]:my-4"
                              dangerouslySetInnerHTML={{ __html: previewHtml }}
                            />
                          ) : (
                            <div className="flex flex-col items-center justify-center py-16 text-center text-slate-400">
                              <Eye size={28} className="opacity-40 mb-2" />
                              <div className="text-[13px] font-semibold text-slate-600">Draft is empty</div>
                              <div className="text-[11.5px] text-slate-400">Switch to the HTML Editor tab to add content or generate a new article.</div>
                            </div>
                          )}
                        </div>
                      </>)}
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-slate-600">
                  <span>{(selectedArticle.suggested_keywords || []).length > 0 && <><span className="text-slate-500">Suggested tags:</span> {selectedArticle.suggested_keywords.join(', ')}</>}</span>
                  {/* (Save changes is in the bar at the bottom of the step, next to "Next Step") */}
                </div>
                {(selectedArticle.warnings || []).length > 0 && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <button type="button" onClick={() => setChecksOpen(o => !o)} aria-expanded={checksOpen} data-testid="checks-toggle"
                      className="w-full flex flex-wrap items-center gap-x-2 gap-y-1 text-left cursor-pointer">
                      <ChevronRight size={15} className={`text-slate-500 shrink-0 transition-transform ${checksOpen ? 'rotate-90' : ''}`} />
                      <span className="text-[11.5px] font-semibold text-slate-700">Checks (updated each time you save)</span>
                      <span className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-amber-700"><AlertTriangle size={12} />{selectedArticle.warnings.length} to fix</span>
                      <span className="ml-auto text-[11px] font-semibold text-indigo-600">{checksOpen ? 'Hide' : 'Show'}</span>
                    </button>
                    {checksOpen && selectedArticle.warnings.map((w, i) => <div key={i} className="flex gap-1.5 p-2 rounded-lg bg-amber-50 border border-amber-200 text-[11px] text-amber-900"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{w}</div>)}
                  </div>
                )}
              </div>
            ) : (isGenerating || liveBody) ? (
              /* ChatGPT-Style Live Streaming View */
              <div className="space-y-3">
                {(liveTitle || liveMetaDesc) && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    {liveTitle && (
                      <div>
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">SEO Title</span>
                        <div className="text-[13.5px] font-bold text-slate-900">{liveTitle}</div>
                      </div>
                    )}
                    {liveMetaDesc && (
                      <div>
                        <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400 block mb-0.5">Meta Description</span>
                        <div className="text-[12px] text-slate-600 leading-normal">{liveMetaDesc}</div>
                      </div>
                    )}
                  </div>
                )}
                <div className="rounded-xl border border-slate-200 bg-white p-5 min-h-[300px] max-h-[500px] overflow-auto shadow-xs">
                  {liveBody ? (
                    <div>
                      <div
                        className="text-[13px] text-slate-800 leading-relaxed space-y-3 [&_h2]:text-[15px] [&_h2]:font-bold [&_h2]:text-slate-900 [&_h2]:mt-4 [&_h2]:mb-2 [&_h2]:border-b [&_h2]:border-slate-100 [&_h2]:pb-1 [&_h3]:text-[13.5px] [&_h3]:font-semibold [&_h3]:text-slate-800 [&_h3]:mt-3 [&_p]:mt-2 [&_p]:text-slate-700 [&_ul]:list-disc [&_ul]:pl-5 [&_li]:mt-1 [&_strong]:font-bold [&_strong]:text-slate-950 [&_figure]:hidden [&_img]:hidden"
                        dangerouslySetInnerHTML={{ __html: liveBody }}
                      />
                      {isGenerating && (
                        <div className="mt-3 flex items-center gap-1.5 text-indigo-600 font-mono text-[11.5px]">
                          <span className="inline-block w-2 h-4 bg-indigo-600 animate-pulse rounded-xs" />
                          <span className="text-[11px] text-slate-400">writing next line…</span>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-16 text-center space-y-2">
                      <RefreshCw size={22} className="animate-spin text-indigo-500 opacity-60" />
                      <div className="text-[13px] font-bold text-slate-700">Connecting to Claude AI…</div>
                      <div className="text-[11.5px] text-slate-400 max-w-sm">
                        Title, meta description and introductory paragraphs will begin streaming here in a few moments.
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Idle state: no article and not generating */
              <div className="rounded-xl border border-dashed border-indigo-200 bg-indigo-50/40 p-8 text-center space-y-2">
                <Sparkles size={24} className="text-indigo-400 mx-auto" />
                <div className="text-[13.5px] font-bold text-indigo-900">No draft yet</div>
                <div className="text-[12px] text-indigo-600 max-w-md mx-auto">
                  Click <strong>Generate Blog</strong> on the <strong>Topic &amp; Intent</strong> tab to start writing. You will see the AI write your article line by line in real time.
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 2: Images & Analysis (article images + analysis; the featured image upload stays on the AI Draft step) */}
        {step === 2 && (selectedArticle && !isGenerating ? (
          <BlogImageAnalysis b={b} article={selectedArticle} featured={featured} onFeaturedChange={setFeatured}
            draft={draft} onDraftChange={setDraft} saved={selectedArticle.body} onSave={saveArticle} onInsertSave={saveWithBody} saveBusy={saveBusy} caret={caretRef.current} toast={toast} />
        ) : (
          <div className="text-[12px] text-slate-500 p-3 rounded-xl bg-slate-50 border border-slate-200">The images are listed once the article is written.</div>
        ))}

        {step === 3 && (() => {
          const rows = realDetailChecks(b, liveBody);
          return (
            <div className="space-y-3 max-w-2xl">
              <p className="text-[12px] text-slate-700">Real details make an article trustworthy to readers and to Google. These come from your business profile, and each is checked against the draft. Add what is missing by editing the draft, never by guessing.</p>
              {rows.length === 0 ? <div className="text-[12px] text-slate-500 p-3 rounded-xl bg-slate-50 border border-slate-200">The business profile has no name, city, phone, website or services yet. Add them under GBP Optimization, then they are checked here.</div> : rows.map(r => (
                <div key={r.id} className="flex items-start gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-[12px]">
                  {r.ok ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" /> : <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />}
                  <div className="min-w-0"><div className="font-semibold text-slate-800">{r.label}</div><div className="text-slate-500 break-words">{r.value}</div></div>
                  <span className={`ml-auto shrink-0 flex items-center gap-2 font-semibold ${r.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {r.ok ? 'Included' : 'Not in the draft'}
                    {!r.ok && !isGenerating && liveBody.trim() && <button type="button" disabled={Boolean(includeBusy)} onClick={() => includeDetail(r.id)} className="h-9 px-5 rounded-lg bg-indigo-600 text-white text-[13px] font-semibold cursor-pointer hover:bg-indigo-700 disabled:opacity-60">{includeBusy === r.id ? 'Adding…' : 'Include'}</button>}
                  </span>
                  {includeMsg?.id === r.id && <div className={`basis-full text-[11.5px] font-semibold ${includeMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{includeMsg.text}</div>}
                </div>
              ))}
              {(b.services || []).some(x => x?.price) && <div className="text-[11.5px] text-slate-500">Prices in your services list: {(b.services || []).filter(x => x?.price).map(x => `${x.name} ${x.price}`).join(' · ')}. Only quote prices you have listed.</div>}
            </div>
          );
        })()}

        {step === 4 && (() => {
          const list = qualityChecks({ draft: liveBody, title: liveTitle, metaDescription: liveMetaDesc, keyword: kw || activeArt?.keyword, benchMedian: bench?.median_words });
          const passed = list.filter(c => c.ok).length;
          return (
            <div className="space-y-3 max-w-2xl">
              <div className="flex items-center gap-3"><span className="text-[22px] font-bold text-slate-900 tabular-nums">{passed} of {list.length}</span><span className="text-[12px] text-slate-500">checks passed on the draft as it is now. Each one is computed from the text, not estimated.</span></div>
              {!liveBody.trim() && <div className="text-[12px] text-amber-800 bg-amber-50 rounded-lg px-3 py-2">There is no draft to check yet. Generate the article first.</div>}
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {list.map(c => (
                  <li key={c.id} className="flex items-start gap-3 px-3 py-2.5 text-[12px]">
                    {c.ok ? <CheckCircle2 size={16} className="text-emerald-600 shrink-0 mt-0.5" /> : <AlertTriangle size={16} className="text-amber-500 shrink-0 mt-0.5" />}
                    <div className="min-w-0"><div className="font-semibold text-slate-800">{c.label}</div>{(c.detail || !c.ok) && <div className="text-slate-500">{c.detail}{c.detail && !c.ok ? ' · ' : ''}{!c.ok ? c.fix : ''}</div>}</div>
                  </li>
                ))}
              </ul>
              {false && <div className="text-[11.5px] text-slate-500">Tip: on the Topic & Intent step, “Check top results” gives the real target length from Google.</div>}
              {selectedArticle && !isGenerating && (
                <WorkflowPanel b={b} articleId={selectedArticle.id} savedAt={`${selectedArticle.updated_at || ''}|${(selectedArticle.body || '').length}`} onChanged={onSaved} />
              )}
              {selectedArticle && !isGenerating && (
                <SeoChecklist b={b} articleId={selectedArticle.id} savedAt={`${selectedArticle.updated_at || ''}|${(selectedArticle.body || '').length}`}
                  unsaved={draft !== (selectedArticle.body || '') || meta.title !== (selectedArticle.title || '') || meta.meta_description !== (selectedArticle.meta_description || '')} />
              )}
            </div>
          );
        })()}

        {/* Step 4: Publish & Schedule */}
        {step === PUBLISH_STEP && selectedArticle && draft !== (selectedArticle.body || '') && (
          <div className="mb-3 flex flex-wrap items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[12.5px] text-amber-900">
            <AlertTriangle size={14} className="shrink-0" />
            <span className="flex-1 min-w-[220px]"><b>The article has changes that are not saved</b> (for example images you placed). They are saved when you open the final review; a website draft sends the saved article, so save first.</span>
            <Button size="sm" busy={saveBusy} onClick={saveArticle}>Save changes</Button>
          </div>
        )}
        {step === PUBLISH_STEP && (
          <PublishDestinations key={b.id} b={b}>
            {(dest, setReactConn, setHtmlConn, nx) => dest === 'html' ? (
              <HtmlSitePanel {...reviewProps} b={b} article={selectedArticle} toast={toast} defaultWhen={scheduledDate}
                onChanged={() => { if (onSaved) onSaved(); }} onConnection={setHtmlConn} />
            ) : dest === 'next' ? (
              <NextSitePanel {...reviewProps} b={b} article={selectedArticle} featured={featured} toast={toast} defaultWhen={scheduledDate} {...nx}
                onChanged={() => { if (onSaved) onSaved(); }} onConnection={setReactConn} />
            ) : dest === 'react' ? (
              <ReactSitePanel {...reviewProps} b={b} article={selectedArticle} featured={featured} toast={toast} defaultWhen={scheduledDate}
                onChanged={() => { if (onSaved) onSaved(); }} onConnection={setReactConn} />
            ) : (
              <SitePublishPanel
                {...reviewProps}
                b={b}
                article={selectedArticle}
                featured={featured}
                toast={toast}
                defaultWhen={scheduledDate}
                onChanged={() => { if (onSaved) onSaved(); }}
                onPublished={(r, mode, when) => {
                  if (mode === 'schedule' && onScheduled) {
                    onScheduled({
                      title: kw,
                      slug: kw.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
                      cms: 'Your website',
                      date: when,
                      status: 'Scheduled'
                    });
                  }
                  if (onSaved) onSaved();
                }}
              />
            )}
          </PublishDestinations>
        )}
        {/* the same "Next Step" as at the top of the card, so a long page does not need scrolling back up */}
        {step !== 0 && step !== PUBLISH_STEP && (
          <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-end gap-2">
            {selectedArticle && draft !== (selectedArticle.body || '') && <span className="text-[11.5px] text-amber-800 mr-auto">Changes not saved yet</span>}
            {selectedArticle && <Button size="sm" busy={saveBusy} onClick={saveArticle}>Save changes</Button>}
            <Button variant="primary" size="sm" busy={genBusy} onClick={() => {
              next();
              // the next step opens at its top, not at the bottom where this button is
              requestAnimationFrame(() => document.getElementById('eeat-pipeline-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
            }}>
              Next Step: {STEPS[step + 1]}
              <ChevronRight size={13} />
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}

/** "Select Blog Publishing Destination": WordPress (the existing flow, unchanged) or the React.js website. */
function PublishDestinations({ b, children }) {
  const wp = useApi(`/businesses/${b.id}/site-integration`);
  const react = useApi(`/businesses/${b.id}/react-site`);
  const html = useApi(`/businesses/${b.id}/html-site`);
  const setReactConn = useCallback((c) => { if (c) react.setData(c); }, [react.setData]); // eslint-disable-line react-hooks/exhaustive-deps
  const setHtmlConn = useCallback((c) => { if (c) html.setData(c); }, [html.setData]); // eslint-disable-line react-hooks/exhaustive-deps
  const [dest, setDest] = useState(() => { try { return localStorage.getItem(`growzen.dest.${b.id}`) || ''; } catch { return ''; } });
  const hookOn = wp.data?.status === 'connected' && wp.data?.method === 'webhook';  // a Next.js site without an admin panel
  const wpOn = wp.data?.status === 'connected' && !hookOn;
  const nextOn = hookOn;
  const reactOn = react.data?.status === 'connected';
  const chosen = dest || (!wpOn && reactOn ? 'react' : 'wordpress');
  const pick = (d) => { setDest(d); try { localStorage.setItem(`growzen.dest.${b.id}`, d); } catch { /* this page only */ } };
  const cards = [
    { id: 'wordpress', title: 'WordPress', on: wpOn, loading: !wp.data && !wp.error, target: wp.data?.base_url || b.website },
    { id: 'react', title: 'React.js Website', on: reactOn, loading: !react.data && !react.error, failed: react.data?.status === 'failed', target: react.data?.blog_url || react.data?.website_url },
    { id: 'next', title: 'Next.js Website', on: nextOn, loading: (!wp.data && !wp.error) || (!react.data && !react.error), target: wp.data?.method === 'webhook' ? wp.data?.base_url : (react.data?.blog_url || react.data?.website_url) },
    { id: 'html', title: 'HTML Website', on: Boolean(html.data?.ready), loading: !html.data && !html.error, failed: html.data?.status === 'error', target: html.data?.website_url }
  ];
  return (
    <div className="space-y-4">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">Select blog publishing destination</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 max-w-6xl">
          {cards.map(c => (
            <button key={c.id} type="button" onClick={() => pick(c.id)}
              className={`text-left p-3 rounded-xl border cursor-pointer transition-colors ${chosen === c.id ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
              <span className="flex items-center gap-2">
                <span className="font-bold text-slate-900 text-[13px]">{c.title}</span>
                {c.loading ? <RefreshCw size={11} className="animate-spin text-slate-400" />
                  : <Badge tone={c.on ? 'green' : c.failed ? 'red' : 'gray'}>{c.on ? 'Connected' : c.failed ? (c.id === 'react' ? 'Authentication Failed' : c.id === 'html' ? 'Check failed' : 'Failed') : 'Not connected'}</Badge>}
              </span>
              <span className="block text-[11px] text-slate-500 font-mono truncate mt-0.5">{c.target ? `Target: ${c.target.replace(/^https?:\/\//, '')}` : 'Not set up yet'}</span>
            </button>
          ))}
        </div>
      </div>
      {children(chosen, setReactConn, setHtmlConn, { adminConnected: reactOn, webhookConnected: hookOn })}
    </div>
  );
}

/** Blog publishing setup, on its own: connect the website (WordPress, React or HTML) once, any time after the business is added. */
export function PublishingSetup({ b, toast = window.__seoToast || console.log, bare = false }) {
  return (
    <div className="space-y-4">
      {!bare && <Card>
        <h2 className="text-18 font-semibold text-slate-900">Blog publishing setup</h2>
        <p className="text-13 text-slate-600 mt-1 max-w-2xl">Choose where articles for <b>{b.name}</b> are published and connect it once. After that, every article you write can be sent to the website as a draft, published now or scheduled. You can change or disconnect this at any time.</p>
      </Card>}
      <Card>
        <PublishDestinations key={b.id} b={b}>
          {(dest, setReactConn, setHtmlConn, nx) => dest === 'html' ? (
            <HtmlSitePanel b={b} article={null} toast={toast} onConnection={setHtmlConn} />
          ) : dest === 'next' ? (
            <NextSitePanel b={b} article={null} featured={null} toast={toast} {...nx} onConnection={setReactConn} />
          ) : dest === 'react' ? (
            <ReactSitePanel b={b} article={null} featured={null} toast={toast} onConnection={setReactConn} />
          ) : (
            <SitePublishPanel b={b} article={null} featured={null} toast={toast} />
          )}
        </PublishDestinations>
      </Card>
    </div>
  );
}

const TOPIC_HANDOFF = 'growzen.writerTopic';

/**
 * Main AI Content Studio Component
 */
export default function ContentStudioPage() {
  const [tab, setTab] = useUrlTab('trends', ['trends', 'blog', 'articles', 'posted', 'promote', 'calendar', 'publishing']);
  const openInWriter = (id) => { if (!id) { setOpenArticleId(null); return; } setActiveTopic(null); setOpenArticleId(id); setTab('blog'); };
  // Moving from /trends to /blog remounts this page (the layout resets on every address), so a topic picked in
  // Topic Finder is handed over through sessionStorage and taken once here.
  const [activeTopic, setActiveTopic] = useState(() => {
    try {
      const raw = sessionStorage.getItem(TOPIC_HANDOFF);
      sessionStorage.removeItem(TOPIC_HANDOFF);
      return raw && tab === 'blog' ? JSON.parse(raw) : null;
    } catch { return null; }
  });
  // the page's own toast (shown at the bottom of the screen): "Changes saved successfully", errors, etc. (window.__seoToast is never set, so messages only reached the console)
  const [toast, toastNode] = useToast();
  const [openArticleId, setOpenArticleId] = useState(() => { const n = Number(new URLSearchParams(window.location.search).get('article')); return Number.isInteger(n) && n > 0 ? n : null; }); // a Growth task links to one article

  const handleSelectTopic = (topic) => {
    try { if (topic && tab !== 'blog') sessionStorage.setItem(TOPIC_HANDOFF, JSON.stringify(topic)); } catch { /* storage blocked: the topic is still set below */ }
    setActiveTopic(topic);
    setOpenArticleId(null);
    setTab('blog');
  };

  return (
    <SeoShell step="content"
      title="AI Blog Studio & Autonomous Content Engine"
      subtitle="Find topics people search for, write articles from real keywords, check them against the top Google results, and publish them to your website"
    >
      {(b) => (
        <div className="space-y-5 animate-in fade-in duration-200">
          <Tabs
            value={tab}
            onChange={Object.assign((t) => { if (t === 'blog' && tab !== 'blog') { setOpenArticleId(null); setActiveTopic(null); } setTab(t); }, { locked: setTab.locked })}
            tabs={[
              { id: 'trends', label: 'Trending Topics Radar' },
              { id: 'blog', label: 'AI Blog & Article Writer' },
              { id: 'articles', label: 'Written, not posted' },
              { id: 'posted', label: 'Posted Blogs' },
              { id: 'promote', label: 'Promote & Track Links' },
              { id: 'calendar', label: 'Publishing Calendar & CMS Queue' }
            ]}
          />

          {tab === 'trends' && <TrendingTopicsTab b={b} onSelectTopic={handleSelectTopic} />}
          {tab === 'blog' && <BlogStudioTab b={b} activeTopic={activeTopic} openId={openArticleId} setOpenId={setOpenArticleId} onPickTopic={handleSelectTopic} onShowArticles={() => setTab('articles')} toast={toast} />}
          {tab === 'articles' && <GeneratedArticlesTab b={b} openId={openArticleId} onOpen={openInWriter} toast={toast}
            onWrite={() => { setOpenArticleId(null); setActiveTopic(null); setTab('blog'); }} onShowPosted={() => setTab('posted')} />}
          {tab === 'posted' && <PostedBlogs b={b} toast={toast} onOpenArticle={openInWriter} onWrite={() => { setOpenArticleId(null); setActiveTopic(null); setTab('blog'); }} />}
          {tab === 'promote' && <PromoteBlogs b={b} onShowPosted={() => setTab('posted')} />}
          {tab === 'calendar' && <PublishingCalendar b={b} toast={toast} onOpenArticle={openInWriter} />}
          {tab === 'publishing' && <PublishingSetup b={b} toast={toast} />}
          {toastNode}
        </div>
      )}
    </SeoShell>
  );
}
