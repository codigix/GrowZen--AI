import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Rocket, TrendingUp } from 'lucide-react';
import { Card } from './SeoUi';

const T = (tab) => `/geo-optimization/${tab}`;
/** [title, why, route, link label] */
const S = (t, why, to, label) => ({ t, why, to, label });

/** What to do on each GEO page: the first steps while nothing is measured, then fixes chosen from the figures on screen. */
function build(tab, { b, d, f }) {
  const connected = (d.engines || []).filter(e => e.connected).length;
  const prompts = d.prompts.length;
  const ran = f.ran;
  const named = new Set(f.named.map(r => r.prompt_id));
  const unwon = d.prompts.filter(p => (f.byPrompt[p.id] || []).length && !named.has(p.id)).length;
  const weakest = [...f.perEngine].sort((a, z) => a.share - z.share)[0];
  const top = f.competitors[0];
  const start = [
    !connected && S('Connect an AI engine', 'Add at least one engine key (OpenAI, Gemini, Perplexity, Claude or DeepSeek) so prompts can be asked for real.', null, null),
    S('Add the questions customers ask', `Aim for 30 to 100 prompts, like “best ${String(b.primaryCategory || b.primary_category || 'business').toLowerCase()} near ${b.area || b.city || 'me'}”.`, T('prompts'), 'Add prompts'),
    S('Press “Run now”', 'Each prompt is asked to every connected engine. It takes about a minute.', null, null),
    S('Read the first results', 'See which engines name you, then follow the steps that appear here.', T('visibility'), 'Open AI Visibility'),
  ].filter(Boolean);

  const IM = {
    overview: [
      f.score < 50 && S('Write a page that answers each prompt you lose', 'Engines quote pages that answer the question in the first lines, then give facts and proof.', '/ai-content-generation/blog', 'Write content'),
      !f.ownCites && S('Get your own site cited', 'Add clear facts, figures with sources and an FAQ to key pages, then run Page X-Ray on them.', T('content'), 'Check pages'),
      top && (f.sov ?? 0) < 50 && S(`Find out why ${top[0]} is named more`, 'Compare how often each brand appears, then match their coverage.', T('competitors'), 'Competitor analysis'),
      prompts < 30 && S('Track more prompts', `You track ${prompts}. More prompts give a steadier score and show topics you are missing.`, T('prompts'), 'Add prompts'),
      S('Complete the facts engines read', 'Name, services, address and phone must match everywhere so engines trust them.', T('entity'), 'Entity analysis'),
    ],
    visibility: [
      weakest && S(`Lift ${weakest.engine} first (${weakest.share}%)`, 'It is your weakest engine. Read its answers on Brand Mentions to see what it prefers.', T('mentions'), 'Brand mentions'),
      unwon > 0 && S(`Win the ${unwon} prompt${unwon === 1 ? '' : 's'} nobody names you for`, 'Publish one focused page per prompt: a direct answer, then details, then proof.', '/ai-content-generation/blog', 'Write content'),
      S('Add facts engines can quote', 'Numbers, prices, years of experience and named credentials make you easier to cite.', T('content'), 'Check pages'),
      S('Re-run every week', 'The trend line needs regular checks. A rise after a change shows it worked.', null, null),
    ],
    prompts: [
      prompts < 30 && S('Reach 30 prompts', 'Cover services, problems, prices, comparisons and “near me” questions.', null, null),
      S('Use real customer wording', 'Copy questions from reviews, calls and the Search Insights page, not marketing phrases.', '/search-insights', 'Search insights'),
      unwon > 0 && S('Fix the prompts marked Not mentioned', 'Each one is a page to write or improve.', '/ai-content-generation/blog', 'Write content'),
      S('Mix the intent', 'Include “best”, “cost”, “how to” and “vs” prompts. Each tests a different kind of answer.', null, null),
    ],
    mentions: [
      !f.named.length && S('Make the business easy to name', 'Add an About section and service pages that state who you are, where, and what you do.', T('entity'), 'Entity analysis'),
      S('Read what the AI says', 'Check each snippet is accurate. Wrong facts come from outdated pages or listings: fix the source.', null, null),
      f.named.some(r => r.sentiment === 'negative') && S('Answer the negative mentions', 'Find the review or page behind them and respond or correct it.', '/reviews', 'Reviews'),
      S('Earn mentions on trusted sites', 'Engines repeat what directories, news and review sites say about you.', T('sources'), 'Cited sources'),
    ],
    sources: [
      !f.ownCites && S('Give engines a page worth linking', 'A page with original data, a clear answer and sources gets cited far more than a sales page.', T('content'), 'Check pages'),
      S('Get listed where engines look', 'The sources table shows sites the AI already trusts. Earn a mention or listing on them.', null, null),
      S('Publish an llms.txt file', 'A short guide to your site for AI crawlers. Also allow their bots in robots.txt.', T('files'), 'llms.txt'),
      S('Keep key pages fast and readable', 'Pages that load slowly or hide text behind scripts are skipped.', '/website-audit', 'Site audit'),
    ],
    competitors: [
      top && S(`Study ${top[0]}`, 'Search the same prompts and note which pages and sources the AI shows for them.', T('prompts'), 'Prompt tracking'),
      S('Cover the topics they win', 'Write the pages they have and you do not. Be more specific, current and well sourced.', '/ai-content-generation/blog', 'Write content'),
      S('Match their citations', 'Get listed on the same sources the AI cites for them.', T('sources'), 'Cited sources'),
      S('Track the gap weekly', 'Aim to close the visibility gap by a few points a month.', null, null),
    ],
    content: [
      S('Run Page X-Ray on your key pages', 'Home, each service page and your top blog posts. Only analysed pages appear here.', '/page-xray', 'Open Page X-Ray'),
      S('Lead with the answer', 'Put a 40 to 60 word direct answer under every question heading.', null, null),
      S('Add facts, sources and dates', 'Verified numbers with a source and a date beside them are what AI engines quote.', null, null),
      S('Add FAQ and structured data', 'FAQ blocks and schema markup help engines read who you are and what you offer.', '/page-xray', 'Open Page X-Ray'),
    ],
    entity: [
      S('Fill every missing item', 'Add the missing facts to the business profile first, then to the website.', '/gmb-profile/profile', 'Edit profile'),
      S('List each service by name', 'One clear entry per service, with a short description, lets engines match you to questions.', '/gmb-profile/profile', 'Edit profile'),
      S('Keep name, address and phone identical', 'Differences across listings make engines doubt which facts are right.', '/off-page-seo/citations', 'Listings'),
      S('Repeat the facts on your site', 'Put the same name, place and services in the footer, About page and schema.', T('content'), 'Check pages'),
    ],
    audit: [
      S('Fix the weakest area first', 'The lowest bar in the summary moves the overall score the most.', null, null),
      S('Work the open GEO fixes', 'Each fix in the list below is also a task in the growth plan.', '/plan/geo', 'Growth plan'),
      S('Re-measure after changes', 'Run the AI check and Page X-Ray again, then compare the score.', null, null),
    ],
  };
  return { start, improve: (IM[tab] || []).filter(Boolean), ran };
}

/** "How to start" until the first AI check has run, "How to improve" after it. Every step opens the page where it is done. */
export default function GeoGuide({ tab, b, d, f }) {
  const g = build(tab, { b, d, f });
  const starting = !g.ran && tab !== 'content' && tab !== 'entity' && tab !== 'audit';
  const items = starting ? g.start : g.improve;
  if (!items.length) return null;
  return (
    <Card title={starting ? 'How to start' : 'How to improve this score'} subtitle={starting ? 'Nothing has been measured yet. Do these in order.' : 'Chosen from the figures on this page.'}
      action={starting ? <Rocket size={16} className="text-indigo-500" /> : <TrendingUp size={16} className="text-emerald-500" />}>
      <ol className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">{items.slice(0, 4).map((x, i) => (
        <li key={x.t} className="flex gap-3 rounded-xl bg-slate-50 p-3.5 ring-1 ring-inset ring-slate-100">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-indigo-600 text-12.5 font-bold text-white">{i + 1}</span>
          <div className="min-w-0"><div className="text-13.5 font-semibold text-slate-900">{x.t}</div><p className="mt-0.5 text-12.5 leading-relaxed text-slate-600">{x.why}</p>
            {x.to && <Link to={x.to} className="mt-1.5 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline">{x.label}<ArrowRight size={12} /></Link>}</div>
        </li>))}</ol>
    </Card>
  );
}
