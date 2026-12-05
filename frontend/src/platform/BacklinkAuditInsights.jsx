import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Flame, Settings2, Upload, XCircle } from 'lucide-react';
import { Button, ErrorNote, Modal, useAction } from './SeoUi';
import Tip from './Tip';
import { api, useApi } from './seoApi';

const SCHEDULES = [[360, 'Every 6 hours'], [720, 'Every 12 hours'], [1440, 'Every day']];
const label = (min) => (SCHEDULES.find(s => s[0] === min) || [0, min >= 1440 ? 'Every day' : `Every ${Math.round(min / 60)} hours`])[1];
const dark = 'inline-flex items-center rounded-md bg-slate-900 px-2.5 py-1 text-12 font-semibold text-white hover:bg-slate-700 cursor-pointer disabled:opacity-60';
const field = 'h-9 w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 text-13 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100';

const About = ({ text }) => <Tip text={text} wide><span className="cursor-help border-b border-dotted border-slate-400 text-12.5 text-slate-500">About</span></Tip>;

// ---------------------------------------------------------------------------------------------------------------------- reading a CSV file
/** A small CSV reader: quoted fields, doubled quotes, commas, semicolons or tabs between columns, Windows or Unix line ends. */
export function parseCsv(text) {
  const src = String(text || '').replace(/^﻿/, '');
  const first = src.split(/\r?\n/, 1)[0] || '';
  const sep = [',', ';', '\t'].map(c => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 1; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ''; } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some(c => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(c => c.trim())) rows.push(row);
  return rows;
}

const ALIASES = {
  source_url: ['source url', 'source', 'source page', 'source page url', 'referring page', 'referring page url', 'referring url', 'page url', 'from', 'url from', 'backlink', 'backlink url', 'linking page', 'linking url'],
  target_url: ['target url', 'target', 'target page', 'target page url', 'destination', 'destination url', 'link url', 'to', 'url to', 'linked url'],
  anchor: ['anchor', 'anchor text', 'link text', 'text', 'anchor_text'],
  rel: ['rel', 'attribute', 'link attribute', 'nofollow', 'follow', 'link type'],
  first_seen: ['first seen', 'first_seen', 'first found', 'found', 'date', 'activity date', 'discovered']
};
const norm = (h) => String(h || '').trim().toLowerCase().replace(/[_-]+/g, ' ');

// A link log kept by hand has other column names: the page where the link was posted is "URL", the page of yours it points to is "Link".
const LOG_SOURCE = ['url', 'urls', 'backlink url', 'posted url', 'live url', 'submitted url', 'page', 'site', 'website'];
const LOG_TARGET = ['link', 'links', 'your link', 'your page', 'your url', 'target link', 'landing page', 'money url', 'money page'];
const isUrl = (u) => /^https?:\/\//i.test(u);
/** "2-Sep-2026", "07 Sep 2026", "2026-09-02" and so on to an ISO date; anything else is left out. */
const toIso = (v) => { const t = String(v || '').trim(); if (!t) return ''; if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t; const d = new Date(/^\d{1,2}-[A-Za-z]{3,9}-\d{4}$/.test(t) ? t.replace(/-/g, ' ') : t); return Number.isNaN(d.getTime()) ? '' : new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString(); };

/**
 * The links in a CSV. The columns are found by their names (Source URL, Target URL, Anchor, Rel, First seen); a hand-kept log with URL (where the link was posted) and
 * Link (your page) works too, and a row with no page of yours uses `defaultTarget`, the home page. Without a header row the first columns are used in that order.
 */
export function linksFromCsv(text, defaultTarget = '') {
  const rows = parseCsv(text);
  if (!rows.length) return { links: [], header: false, total: 0, skipped: 0, defaulted: 0, mapping: null };
  const names = rows[0].map(norm);
  const find = (list) => names.findIndex(n => list.includes(n));
  const idx = Object.fromEntries(Object.entries(ALIASES).map(([k, list]) => [k, find(list)]));
  const hasHeaderRow = !rows[0].some(c => isUrl(String(c).trim()));
  let at, header = idx.source_url >= 0 && idx.target_url >= 0, log = false;
  if (header) at = idx;
  else if (hasHeaderRow) {
    const src = find(LOG_SOURCE), dst = find(LOG_TARGET);
    if (src >= 0 && (dst >= 0 || idx.target_url >= 0 || defaultTarget)) { header = true; log = true; at = { ...idx, source_url: src, target_url: dst >= 0 ? dst : idx.target_url }; }
  }
  if (!at) at = { source_url: 0, target_url: 1, anchor: 2, rel: 3, first_seen: 4 };
  const body = header || hasHeaderRow ? rows.slice(1) : rows;
  const parsed = body.map(r => {
    let rel = at.rel >= 0 ? String(r[at.rel] || '').trim() : '';
    if (/^(false|no|0)$/i.test(rel) && names[at.rel] === 'follow') rel = 'nofollow'; else if (/^(true|yes|1)$/i.test(rel)) rel = names[at.rel] === 'follow' ? '' : 'nofollow'; else if (/^follow$/i.test(rel)) rel = '';
    rel = rel.split(/[\s,;|]+/).map(x => x.toLowerCase()).filter(x => ['nofollow', 'sponsored', 'ugc'].includes(x)).join(' '); // "Unknown", "follow" and the like say nothing about a rel attribute
    let target = at.target_url >= 0 ? String(r[at.target_url] || '').trim() : '';
    let usedHome = false;
    if (!isUrl(target) && defaultTarget) { target = defaultTarget; usedHome = true; }
    const when = at.first_seen >= 0 ? String(r[at.first_seen] || '').trim() : '';
    return { usedHome, source_url: String(r[at.source_url] || '').trim(), target_url: target, anchor: at.anchor >= 0 ? String(r[at.anchor] || '').trim() : '', rel, first_seen: toIso(when) };
  });
  const links = body.length ? parsed.filter(l => isUrl(l.source_url) && isUrl(l.target_url)) : [];
  const defaulted = links.filter(l => l.usedHome).length;
  const used = header ? { source: rows[0][at.source_url], target: at.target_url >= 0 ? rows[0][at.target_url] : null, date: at.first_seen >= 0 ? rows[0][at.first_seen] : null, log } : null;
  return { links, header, total: body.length, skipped: body.length - links.length, defaulted, mapping: used };
}

/**
 * The Profile Insights strip at the top of every tab of the Backlink Audit: what needs attention, and the steps that make the audit better
 * (connect Search Console and Analytics, add categories, import backlinks, connect an email, schedule a rerun). Every card is worked out from real data; a step already done is not shown.
 */
export default function InsightStrip({ b, rep, au, sm, go, toast, onChanged }) {
  const d = rep.data, t = d.summary;
  const traffic = useApi(`/businesses/${b.id}/backlink-hub/traffic`);
  const conn = useApi(`/businesses/${b.id}/connections`);
  const bot = useApi(`/businesses/${b.id}/backlink-intel/bot`);
  const mail = useApi(`/businesses/${b.id}/backlink-hub/audit/mailbox`);
  const [busy, err, run] = useAction();
  const [panel, setPanel] = useState(null); // schedule | import | mail
  const [pick, setPick] = useState(1440);
  const [replyTo, setReplyTo] = useState('');
  const [mailResult, setMailResult] = useState(null);
  const [csv, setCsv] = useState(null); // { name, links, header, total }
  const [importResult, setImportResult] = useState(null);
  const [importJob, setImportJob] = useState(null); // a long file is added in the background: how far it has got
  const [gsc, setGsc] = useState(null); // what the Search Console check found: { state, message, account, property, clicks_28d }
  const themes = useApi(`/businesses/${b.id}/backlink-hub/audit/themes`); // the 25 themes, the ones picked and a suggestion
  const [picked, setPicked] = useState([]);
  const [themesSaved, setThemesSaved] = useState(false);
  const ref = useRef(null);
  const file = useRef(null);
  const scroll = (dir) => ref.current?.scrollBy({ left: dir * 320, behavior: 'smooth' });

  // other parts of the page (the Remove tab) can ask for a panel to open
  useEffect(() => {
    const open = (e) => { setPanel(e.detail); if (e.detail === 'mail') setMailResult(null); if (e.detail === 'google') checkGoogle(); window.scrollTo?.({ top: 0 }); };
    window.addEventListener('audit:open-panel', open);
    return () => window.removeEventListener('audit:open-panel', open);
  }, []);
  useEffect(() => { if (mail.data?.reply_to && !replyTo) setReplyTo(mail.data.reply_to); }, [mail.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const isConnected = (key) => (conn.data?.connections || []).find(c => c.key === key)?.connected;
  const connect = (purpose) => run(`connect-${purpose}`, async () => { const r = await api(`/connections/google/start?purpose=${purpose}`); window.location.href = r.url; });
  const syncedAt = sm.data?.crawler?.last_sync_at;
  const outdated = syncedAt && Date.now() - Date.parse(syncedAt) > 14 * 86400000;
  const organic = traffic.data?.organic;
  const errPages = d.target_pages.filter(p => p.error);
  const mk = Object.fromEntries((d.markers || []).map(m => [m.key, m]));
  const botOn = bot.data?.config?.enabled;
  const judge = () => run('judge', async () => { const r = await api(`/businesses/${b.id}/backlink-intel/scores/run`, { method: 'POST', body: { domain: d.domain, limit: 15 } }); toast(`Judged ${r.scored.length} site${r.scored.length === 1 ? '' : 's'}${r.remaining ? `, ${r.remaining} to go: press again` : ''}`); onChanged(); });
  const rerun = () => run('rerun', async () => { await api(`/businesses/${b.id}/backlink-intel/bot/run`, { method: 'POST' }); toast('Looking for backlinks again. This page updates when it is done.'); setTimeout(onChanged, 4000); });
  const saveSchedule = (minutes) => run('schedule', async () => {
    await api(`/businesses/${b.id}/backlink-intel/bot`, { method: 'PUT', body: minutes ? { enabled: true, interval_minutes: minutes } : { enabled: false } });
    toast(minutes ? `The audit will look for backlinks again ${label(minutes).toLowerCase()}.` : 'Automatic reruns are off.');
    setPanel(null);
    bot.reload(true);
  });
  const chooseFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    setImportResult(null);
    const text = await f.text();
    setCsv({ name: f.name, ...linksFromCsv(text, d.domain ? `https://${d.domain}/` : '') });
  };
  const finishImport = (r) => {
    setImportResult(r); setImportJob(null); setCsv(null);
    toast(`${r.added} backlink${r.added === 1 ? '' : 's'} added${r.updated ? `, ${r.updated} refreshed` : ''}.`);
    onChanged();
  };
  const doImport = () => run('import', async () => {
    const r = await api(`/businesses/${b.id}/backlink-hub/audit/import`, { method: 'POST', body: { rows: csv.links.slice(0, 5000) } });
    if (r.started === undefined) { finishImport(r); return; }  // a short file is answered at once
    setImportJob(r);                                           // a long one is added in the background: the page follows it
  });
  useEffect(() => {
    if (!importJob?.running) return undefined;
    const t = setInterval(async () => {
      try {
        const st = await api(`/businesses/${b.id}/backlink-hub/audit/import/status`);
        setImportJob(st);
        if (!st.running) { clearInterval(t); finishImport(st.result || {}); if (st.error) toast(st.error); }
      } catch { /* the next tick tries again */ }
    }, 1500);
    return () => clearInterval(t);
  }, [importJob?.running]); // eslint-disable-line react-hooks/exhaustive-deps
  const connectMail = () => run('mail', async () => {
    const r = await api(`/businesses/${b.id}/backlink-hub/audit/mailbox`, { method: 'POST', body: { reply_to: replyTo.trim(), test: true } });
    setMailResult(r);
    mail.reload(true);
  });
  const checkGoogle = () => run('gsc-check', async () => { setGsc(await api(`/businesses/${b.id}/backlink-hub/audit/gsc`)); conn.reload(true); });
  const saveThemes = () => run('themes', async () => {
    await api(`/businesses/${b.id}/backlink-hub/audit/themes`, { method: 'PUT', body: { themes: picked } });
    themes.reload(true);
    setThemesSaved(true);
    toast(picked.length ? 'Domain categories saved.' : 'Domain categories cleared.');
  });
  const flipTheme = (t) => setPicked(p => (p.includes(t) ? p.filter(x => x !== t) : [...p, t]));
  const toggle = (name) => { setPanel(p => (p === name ? null : name)); if (name === 'mail') setMailResult(null); if (name === 'google') checkGoogle(); if (name === 'cats') { setPicked(themes.data?.selected || []); setThemesSaved(false); } if (name === 'import') { setCsv(null); setImportResult(null); } };

  const cards = [];
  if (outdated) cards.push({ k: 'outdated', level: 'blue', title: 'Insights are outdated', lines: ['Rerun your project to get relevant recommendations.'], cta: 'Rerun campaign', onClick: rerun, busy: busy === 'rerun' });
  if (organic?.change != null && organic.change <= -10) cards.push({ k: 'drop', level: 'red', border: true, title: 'Organic traffic drop', lines: [<span key="a"><b>{Math.abs(organic.change)}%</b> of organic traffic has been lost in the last 28 days.</span>], cta: 'Clean up profile', onClick: () => go('audit', 'toxic'), about: 'Clicks from Google (Search Console) in the last 28 days against the 28 days before.' });
  if (t.domains_toxic + t.domains_potential > 0) cards.push({ k: 'toxic', level: 'red', border: true, title: 'New toxic domains', lines: [t.toxic_share != null && ['High', 'Medium'].includes(t.risk) ? <span key="s"><b>{t.toxic_share}%</b> of your backlinks · {t.risk} risk</span> : null, <span key="a"><b>{t.domains_toxic}</b> toxic domain{t.domains_toxic === 1 ? '' : 's'}</span>, t.domains_potential ? <span key="b"><b>{t.domains_potential}</b> potentially toxic</span> : null].filter(Boolean), cta: 'Review toxic domains', onClick: () => go('audit', 'toxic'), about: 'A site with a Toxicity Score of 60 or more is toxic, 30 to 59 potentially toxic. Check each one before you act.' });
  const net = [mk.network_ip, mk.sitewide].filter(m => m && m.domains > 0);
  if (net.length) cards.push({ k: 'networks', level: 'orange', title: 'Potential link networks', lines: net.map(m => <span key={m.key}><b>{m.links}</b> {m.label}</span>), cta: 'Review backlinks', onClick: () => go('audit', { marker: net[0].key }), about: net.map(m => `${m.label}: ${m.why}`).join(' ') });
  if (t.domains_lost > 0) cards.push({ k: 'lost', level: 'red', title: 'Domains lost', lines: [<span key="a"><b>{t.domains_lost}</b> domain{t.domains_lost === 1 ? '' : 's'} lost</span>], cta: 'Recover domains', onClick: () => go('lost', { sub: 'lost' }), about: 'Sites that used to link to you and no longer do.' });
  if (errPages.length) cards.push({ k: 'errors', level: 'red', title: 'Errors in target pages', lines: [<span key="a"><b>{errPages.length}</b> page{errPages.length === 1 ? '' : 's'}</span>, <span key="b"><b>{errPages.reduce((n, p) => n + p.broken, 0)}</b> backlinks</span>], cta: 'Fix pages', onClick: () => go('pages'), about: 'Pages of your site that links point to and that do not load. The links give nothing until the page is fixed or redirected.' });
  if (t.domains_unknown) cards.push({ k: 'judge', level: 'blue', title: 'Judge the linking sites', lines: [`${t.domains_unknown} site${t.domains_unknown === 1 ? ' has' : 's have'} no toxicity reading yet.`], cta: 'Judge sites', onClick: judge, busy: busy === 'judge', about: 'Our risk reading looks at how relevant a site is to your business and how spammy it looks. Fifteen sites are judged at a time.' });
  // steps that make the audit better, in the order of the Semrush strip; a step that is done is not shown again
  const gscDone = isConnected('search_console') && (!gsc || gsc.state === 'ok');
  if (conn.data && gscDone) cards.push({ k: 'gsc', done: true, level: 'blue', title: 'Google Search Console connected', lines: [gsc?.property ? `${gsc.property}${gsc.clicks_28d != null ? `: ${Number(gsc.clicks_28d).toLocaleString('en-US')} clicks in 28 days` : ''}` : 'Search data is read from your Google account.'], cta: 'Manage', onClick: () => toggle('google'), about: 'Shows your organic traffic changes. Open it to check the site property or sign in again.' });
  if (conn.data && !gscDone) cards.push({ k: 'gsc', level: 'blue', title: 'Connect Google Search Console', lines: [isConnected('search_console') ? 'Your site is not matched to a Search Console property yet.' : 'You will see organic traffic changes and know your site is verified in Search Console.'], cta: isConnected('search_console') ? 'Check property' : 'Connect GSC', onClick: () => toggle('google'), about: 'You sign in with Google and allow read access. Nothing is changed in your account. Google does not give a list of backlinks through this connection: the backlinks come from our crawler and from the CSV you upload.' });
  const chosen = themes.data?.selected || [];
  if (chosen.length) cards.push({ k: 'cats', done: true, level: 'blue', title: 'Domain categories', lines: [`${chosen.slice(0, 3).join(', ')}${chosen.length > 3 ? ` +${chosen.length - 3} more` : ''}`], cta: 'Edit categories', onClick: () => toggle('cats'), about: 'The audit judges each linking site against these themes to tell which ones are irrelevant.' });
  else cards.push({ k: 'cats', level: 'blue', title: 'Add domain categories', lines: ['You will be able to audit irrelevant domains.'], cta: 'Add categories', onClick: () => toggle('cats'), about: 'Pick the themes your website belongs to. The audit uses them, together with your business profile, to tell which linking sites have nothing to do with you.' });
  if (conn.data && isConnected('analytics')) cards.push({ k: 'ga', done: true, level: 'blue', title: 'Google Analytics connected', lines: ['Website traffic is read from your Google account.'], cta: 'Manage', onClick: () => toggle('google'), about: 'The same Google sign-in covers Search Console and Analytics.' });
  if (conn.data && !isConnected('analytics')) cards.push({ k: 'ga', level: 'blue', title: 'Connect Google Analytics', lines: ['Analyze which domains and pages bring you the most visitors.'], cta: 'Connect GA', onClick: () => toggle('google'), about: 'The same Google sign-in covers Search Console and Analytics, so one connection is enough.' });
  cards.push({ k: 'import', level: 'blue', title: 'Import backlinks', lines: ['Upload a CSV file to audit backlinks found in any other tool.'], cta: 'Upload CSV', onClick: () => toggle('import'), about: 'Needs a Source URL and a Target URL column; Anchor, Rel and First seen are optional. Only links to your website are kept, and they count as unverified until our crawler reads the page.' });
  if (mail.data?.connected) cards.push({ k: 'mail', done: true, level: 'blue', title: 'Mailbox connected', lines: [`Replies go to ${mail.data.reply_to}.`], cta: 'Manage', onClick: () => toggle('mail'), about: 'Removal requests are sent from the Remove tab, from the mail account set up on the server.' });
  if (!mail.data?.connected) cards.push({ k: 'mail', level: 'blue', title: 'Add Mailbox', lines: ['You will be able to send emails to site owners right from the tool.'], cta: 'Connect email', onClick: () => toggle('mail'), about: 'Mail leaves from the mail account set up on the server. Replies come to the address you save here.' });
  cards.push({ k: 'schedule', level: 'blue', title: botOn ? 'Rerun is scheduled' : 'Stay up to date', lines: [botOn ? `${label(bot.data.config.interval_minutes)}${bot.data.last_run_at ? `, last run ${new Date(bot.data.last_run_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}.` : 'Schedule an automatic rerun so the audit stays current.'], cta: botOn ? 'Change schedule' : 'Schedule rerun', onClick: () => { setPick(botOn ? bot.data.config.interval_minutes : 1440); toggle('schedule'); }, about: 'The crawler looks for new and lost backlinks on this schedule. Notifications by email are not sent.' });
  cards.push({ k: 'outreach', level: 'blue', title: 'Build more backlinks', lines: ['Find prospects and contact site owners via Link opportunities.'], cta: 'Start outreach', to: '/backlinks/opportunities', about: 'Websites that link to your competitors but not to you, best first.' });
  for (const i of au.data?.items || []) if (!['risky', 'lost', 'unscored'].includes(i.key)) cards.push({ k: `item-${i.key}`, level: i.severity === 'serious' ? 'red' : i.severity === 'warning' ? 'orange' : 'blue', title: i.title, lines: [i.fix], cta: 'See the links', to: '/backlinks/links', about: i.why });

  // what needs you first: problems (red, then orange), then steps not done yet, and what is already set up last
  const rank = (c) => (c.done ? 3 : c.level === 'red' ? 0 : c.level === 'orange' ? 1 : 2);
  cards.sort((x, y) => rank(x) - rank(y));
  const icon = (c) => (c.done ? <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-emerald-600" /> : c.level === 'blue' ? <Settings2 size={15} className="mt-0.5 shrink-0 text-sky-500" /> : c.level === 'orange' ? <AlertTriangle size={15} className="mt-0.5 shrink-0 text-orange-500" /> : <Flame size={15} className="mt-0.5 shrink-0 text-red-600" />);
  const m = mail.data;
  return (
    <div className="space-y-3">
      <div className="relative">
        <button type="button" onClick={() => scroll(-1)} aria-label="Previous insights" className="absolute -left-3 top-1/2 z-10 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white text-slate-500 shadow ring-1 ring-slate-200 hover:text-slate-900 cursor-pointer"><ChevronLeft size={18} /></button>
        <div ref={ref} className="flex gap-3 overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none]" role="list" aria-label="Profile insights">
          {cards.map((c, n) => (
            <div key={c.k} role="listitem" className={`flex w-[230px] shrink-0 flex-col rounded-lg bg-white p-3 shadow-sm ${c.border ? 'border border-red-500' : c.done ? 'ring-1 ring-emerald-200' : 'ring-1 ring-slate-200'}`}>
              <div className="flex items-start gap-1.5 text-13 font-semibold leading-snug text-slate-900">{icon(c)}<span className="min-w-0 flex-1">{c.title}</span><span className="shrink-0 text-11 font-medium text-slate-400" title="Priority">{c.done ? 'Done' : `#${n + 1}`}</span></div>
              <div className="mt-1 flex-1 pl-[21px] text-12 leading-snug text-slate-700 line-clamp-3">{c.lines.map((l, i) => <div key={i}>{l}</div>)}</div>
              <div className="mt-2 flex items-center gap-2.5 pl-[21px]">
                {c.to ? <Link to={c.to} className={dark}>{c.cta}</Link> : <button type="button" onClick={c.onClick} disabled={c.busy} className={dark}>{c.cta}</button>}
                {c.about && <About text={c.about} />}
              </div>
            </div>))}
        </div>
        <button type="button" onClick={() => scroll(1)} aria-label="Next insights" className="absolute -right-3 top-1/2 z-10 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white text-slate-500 shadow ring-1 ring-slate-200 hover:text-slate-900 cursor-pointer"><ChevronRight size={18} /></button>
      </div>
      {!panel && <ErrorNote>{err}</ErrorNote>}

      {panel === 'google' && (
        <Modal open title="Google Search Console and Analytics" onClose={() => setPanel(null)} width="max-w-xl">
          <div>
          <p className="mt-1 text-13 text-slate-600">One Google sign-in covers both. We only read: nothing in your Google account is changed.</p>
          <ul className="mt-3 space-y-2 text-13">
            {(() => {
              const sc = (conn.data?.connections || []).find(c => c.key === 'search_console');
              const ga = (conn.data?.connections || []).find(c => c.key === 'analytics');
              const row = (ok, title, text) => <li className="flex items-start gap-2">{ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-red-500" />}<span><b className="text-slate-900">{title}</b><span className="block text-slate-600">{text}</span></span></li>;
              return (<>
                {row(Boolean(sc?.connected), 'Search Console permission', sc?.connected ? sc.detail : 'Not granted yet. Sign in with the Google account that owns this site in Search Console.')}
                {row(gsc?.state === 'ok', 'Your site in Search Console', !gsc ? 'Checking…' : gsc.state === 'ok' ? `${gsc.property} (through ${gsc.account}).${gsc.clicks_28d != null ? ` ${Number(gsc.clicks_28d).toLocaleString('en-US')} clicks from Google in the last 28 days.` : ''}` : gsc.message)}
                {row(Boolean(ga?.connected), 'Google Analytics permission', ga?.connected ? ga.detail : 'Not granted yet. The same Google sign-in gives it.')}
              </>);
            })()}
          </ul>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" busy={busy === 'connect-gsc'} onClick={() => connect('gsc')}>{isConnected('search_console') ? 'Sign in again with Google' : 'Sign in with Google'}</Button>
            <Button size="sm" busy={busy === 'gsc-check'} onClick={checkGoogle}>Check again</Button>
            <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer" className="inline-flex h-8 items-center rounded-lg px-3 text-13 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">Open Search Console</a>
            <Link to="/google-integrations" className="inline-flex h-8 items-center rounded-lg px-3 text-13 font-semibold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50">All connections</Link>
            <Button size="sm" onClick={() => setPanel(null)}>Close</Button>
          </div>
            <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
          </div>
        </Modal>)}

      {panel === 'cats' && (
        <Modal open title="Select domain categories" onClose={() => setPanel(null)} width="max-w-3xl">
          <div>
            <p className="text-14 text-slate-700">Select themes your domain is associated with. This data simplifies the process of identifying risky backlinks and allows us to provide more accurate results.</p>
            <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label="Domain categories">
              {(themes.data?.themes || []).map(t => (
                <label key={t} className="inline-flex items-center gap-2.5 text-14 text-slate-800 cursor-pointer"><input type="checkbox" checked={picked.includes(t)} onChange={() => flipTheme(t)} className="h-4 w-4 cursor-pointer rounded border-slate-300" />{t}</label>))}
              {!themes.data && <p className="text-13 text-slate-500" role="status">Loading…</p>}
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!picked.length} onClick={() => setPicked([])}>Clear all</Button>
              <Button size="sm" disabled={!(themes.data?.suggested || []).length || JSON.stringify(picked) === JSON.stringify(themes.data?.suggested)} title="Themes that fit your business name, categories and services" onClick={() => setPicked(themes.data.suggested)}>Restore default</Button>
              <span className="text-12 text-slate-500">{picked.length} selected</span>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-2">
              <Button variant="primary" busy={busy === 'themes'} onClick={saveThemes}>Save categories</Button>
              <Button onClick={() => setPanel(null)}>Close</Button>
            </div>
            {themesSaved && <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-emerald-50 p-3 text-13 text-emerald-800" role="status">Saved. Press “Judge sites” so each linking site is read against these themes.<Button size="sm" busy={busy === 'judge'} onClick={judge}>Judge sites</Button></div>}
            <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
          </div>
        </Modal>)}

      {panel === 'schedule' && (
        <Modal open title="How often should the audit look for backlinks again?" onClose={() => setPanel(null)} width="max-w-lg">
          <div>
          <div className="mt-3 flex flex-wrap gap-4">{SCHEDULES.map(([mins, l]) => <label key={mins} className="inline-flex items-center gap-2 text-14 text-slate-800 cursor-pointer"><input type="radio" name="sched" checked={pick === mins} onChange={() => setPick(mins)} className="h-4 w-4 cursor-pointer" />{l}</label>)}</div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" busy={busy === 'schedule'} onClick={() => saveSchedule(pick)}>Save schedule</Button>
            {botOn && <Button size="sm" onClick={() => saveSchedule(0)}>Turn off</Button>}
            <Button size="sm" onClick={() => setPanel(null)}>Cancel</Button>
            <span className="text-12 text-slate-500">The crawler runs in the background on this schedule. Notifications by email are not sent.</span>
          </div>
            <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
          </div>
        </Modal>)}

      {panel === 'import' && (
        <Modal open title="Import backlinks from another tool" onClose={() => setPanel(null)} width="max-w-xl">
          <div>
          <p className="mt-1 text-13 text-slate-600">Export your backlinks as a CSV file from the other tool and choose it here. The file needs a <b>Source URL</b> column and a <b>Target URL</b> column; <b>Anchor</b>, <b>Rel</b> and <b>First seen</b> are optional. Only links that point to {d.domain} are kept. They count as unverified until our crawler has read the page that carries them.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button size="sm" icon={Upload} onClick={() => file.current?.click()}>Choose CSV file</Button>
            <input ref={file} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={chooseFile} aria-label="Choose a CSV file" />
            {csv && <Button variant="primary" size="sm" busy={busy === 'import'} disabled={!csv.links.length || importJob?.running} onClick={doImport}>Import {csv.links.length} link{csv.links.length === 1 ? '' : 's'}</Button>}
            <Button size="sm" onClick={() => setPanel(null)}>Close</Button>
          </div>
          {csv && (
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-13 text-slate-700" role="status">
              <div><b>{csv.name}</b>: {csv.links.length} row{csv.links.length === 1 ? '' : 's'} read{csv.mapping ? <> (Source URL = “{csv.mapping.source}”{csv.mapping.target ? <>, Target URL = “{csv.mapping.target}”</> : ', Target URL = your home page'}{csv.mapping.date ? <>, First seen = “{csv.mapping.date}”</> : ''})</> : ' (no header row found: the first columns were used as Source URL, Target URL, Anchor)'}.{csv.defaulted > 0 && ` ${csv.defaulted} row${csv.defaulted === 1 ? ' has' : 's have'} no page of yours, so your home page is used.`}{csv.skipped > 0 && ` ${csv.skipped} row${csv.skipped === 1 ? ' was' : 's were'} skipped because they have no web address.`}{csv.links.length > 5000 && ' Only the first 5,000 are imported.'}</div>
              {csv.links.slice(0, 3).map((l, i) => <div key={i} className="mt-1 truncate text-12 text-slate-500">{l.source_url} → {l.target_url}{l.anchor ? ` (“${l.anchor}”)` : ''}</div>)}
              {!csv.links.length && <div className="mt-1 text-red-600">No links were found. Check that the file has Source URL and Target URL columns.</div>}
            </div>)}
          {importJob?.running && (
            <div className="mt-3 rounded-lg bg-indigo-50 p-3 text-13 text-indigo-900" role="status">
              <div>Adding backlinks in the background: <b>{importJob.done}</b> of <b>{importJob.total}</b>. You can close this window; the audit updates when it is done.</div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white" role="progressbar" aria-valuemin={0} aria-valuemax={importJob.total} aria-valuenow={importJob.done}><div className="h-full rounded-full bg-indigo-500" style={{ width: `${importJob.total ? Math.round(100 * importJob.done / importJob.total) : 0}%` }} /></div>
            </div>)}
          {importResult && (
            <div className="mt-3 rounded-lg bg-emerald-50 p-3 text-13 text-emerald-800" role="status">
              <b>{importResult.added}</b> added, <b>{importResult.updated}</b> already known.
              {importResult.not_yours > 0 && ` ${importResult.not_yours} did not point to your website.`}{importResult.own_site > 0 && ` ${importResult.own_site} were links from your own site.`}{importResult.invalid > 0 && ` ${importResult.invalid} had a missing or invalid address.`}{importResult.duplicates > 0 && ` ${importResult.duplicates} were repeated.`}
            </div>)}
          <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
          </div>
        </Modal>)}

      {panel === 'mail' && (
        <Modal open title="Send removal requests from the Remove tab" onClose={() => setPanel(null)} width="max-w-xl">
          <div>
          <ul className="mt-2 space-y-1.5 text-13">
            <li className="flex items-center gap-2">{m?.server_ready ? <CheckCircle2 size={15} className="text-emerald-600" /> : <XCircle size={15} className="text-red-500" />}
              {m?.server_ready ? <span>Mail account on the server: set up (messages leave from <b>{m.from}</b>).</span> : <span>Mail account on the server: <b>not set up</b>. An admin must add SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM to the backend settings.</span>}</li>
            <li className="flex items-center gap-2">{m?.reply_to ? <CheckCircle2 size={15} className="text-emerald-600" /> : <XCircle size={15} className="text-slate-400" />}
              <span>Reply address: {m?.reply_to ? <b>{m.reply_to}</b> : 'not saved yet'}. Site owners answer to this address.</span></li>
          </ul>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="block text-12.5 font-semibold text-slate-700">Your email address<input type="email" value={replyTo} onChange={e => setReplyTo(e.target.value)} placeholder="you@yourcompany.com" aria-label="Your email address" className={`${field} mt-1 block`} /></label>
            <Button variant="primary" size="sm" busy={busy === 'mail'} disabled={!/.+@.+\..+/.test(replyTo)} onClick={connectMail}>Save and send a test email</Button>
            <Button size="sm" onClick={() => setPanel(null)}>Close</Button>
          </div>
          <p className="mt-2 text-12 text-slate-500">We send at most {m?.daily_limit ?? 25} emails a day ({m?.sent_today ?? 0} sent in the last 24 hours), so the mail account is not blocked for spam. This is also the contact address of the project.</p>
          {mailResult && <div className={`mt-3 rounded-lg p-3 text-13 ${mailResult.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`} role="status">{mailResult.message}</div>}
            <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
          </div>
        </Modal>)}
    </div>
  );
}
