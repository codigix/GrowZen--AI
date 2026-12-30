import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { RefreshCw, CheckCircle2, Circle, PlugZap, Search, Sparkles, Plus, Trash2, Pencil, ExternalLink, Image as ImageIcon, Send, Copy, Phone, Globe, MapPin, Save, Store, FileText, ListChecks, Tags, Navigation, CalendarCheck, Clock, ChevronDown, Upload, LayoutDashboard, ShieldCheck, Star, Smartphone, Monitor, Eye } from 'lucide-react';
import { Segmented, SeoShell, Drawer, Card, Tabs, LinkTabs, ScoreRing, Meter, StatusPill, Badge, Button, Modal, Field, inputCls, areaCls, ChartTooltip, Legend, ErrorNote, SERIES, INK, scoreWord, useToast, useAction, useDoubleConfirm, useSeoBusiness, refreshBusinesses, useUrlTab, SkChart, SkList, SkLines, SkScore, SkCard } from './SeoUi';
import GbpLive from './GbpLive';
import { QuickTiles } from './GbpOverviewExtras';
import GbpAudit from './GbpAudit';
import { AutopilotPanel, ItemCard, waitingFor } from './AutopilotPanels';
import { BusinessTraffic } from './TrafficPage';
import AccessGate from './AccessGate';
import { CategoryEditor, AddressEditor, AttributesEditor, MediaManager, LivePostEditor, isLinked, readBase64 } from './GbpEditors';
import DataTable from './DataTable';
import SyncNote from './SyncNote';
import GbpPortfolio from './GbpPortfolio';
import { Act } from './TableBits';
import { MarketCard } from './Market';
import GbpPublicReport from './GbpPublicReport';
import PublicReviews from './PublicReviews';
import { GbpAccounts, GoogleSignIn, ListingStatus } from './GbpAccounts';
import { hoursFrom, hoursTo, isAllDay, WeekEditor, StatusCard, MoreHoursCard, QuickHoursActions, LabelsField, ServiceAreaCard } from './GbpLocationExtras';
import CreateOnGoogle from './GbpCreate';
import CompetitorSection from './GbpCompetitors';
import LocalSeoSection from './GbpLocalSeo';
import GbpReportsSection from './GbpReports';
import { viewPath } from './tabPages';
import { api, useApi, fmtDate, fmtDateTime, SEO_API } from './seoApi';
import { useCountries } from './countries';
import { BusinessAvatar, SECTION_IDS, TAB_ALIAS, TRAFFIC_VIEWS, SectionHead, ClientBar, OverviewSection, PerformanceMetrics, ReviewsSection, ToolSection, TasksSection, SyncSection, SettingsSection } from './GbpWorkspace';
import Select from '../components/Select';

const CTA = { BOOK: 'Book', ORDER: 'Order online', LEARN_MORE: 'Learn more', SIGN_UP: 'Sign up', CALL: 'Call now' };
const DAYS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const pushedMsg = (r, base = 'Saved') => {
  if (r?.action_links_error) return `${base}. The booking or order link is saved here, but it is not on Google: ${r.action_links_error}`;
  if (!r?.pushed_to_google?.length) return `${base}. Not sent to Google: connect this client's Google account to publish changes there.`;
  const bad = r.not_confirmed_on_google || [];
  if (bad.length) return `${base} and sent to Google, but Google does not show ${bad.join(', ')} yet. Wait a few minutes and sync again.`;
  if (r.google_reviewing) return `${base} and received by Google. Google is reviewing the edit before it shows on Search and Maps: this can take a few hours, sometimes up to 3 days.`;
  return `${base} and confirmed on your Google Business Profile. Google Search and Maps can take a few minutes to show it.`;
};
const STUFFED = /[|]|\s-\s|\bbest\b|\bcheap\b|no\.?\s?1|\btop\s/i;

function AuditTab({ b, onEditProfile }) {
  const s = useApi(`/businesses/${b.id}/gbp/score`);
  if (!s.data) return s.error ? <ErrorNote>{s.error.message}</ErrorNote> : <div className="grid grid-cols-1 xl:grid-cols-3 gap-4"><SkCard title="Profile score" subtitle="Google ranks local results on relevance, distance and prominence"><SkScore /></SkCard><SkCard title="Profile checklist" subtitle="Sorted by impact: category, reviews, proximity, website, then activity." className="xl:col-span-2"><SkLines n={6} /></SkCard></div>;
  const d = s.data;
  const gain = (i) => i.weight * (1 - i.score);
  const todo = d.items.filter(i => !i.ok).sort((x, y) => gain(y) - gain(x));
  const done = d.items.filter(i => i.ok);
  const maxGain = Math.max(1, ...todo.map(gain));
  const pts = Math.round(todo.reduce((t, i) => t + gain(i), 0));
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-col md:flex-row md:items-center gap-6">
          <ScoreRing score={d.score} label={scoreWord(d.score)} />
          <div className="flex-1 min-w-0">
            <h3 className="text-16 font-semibold text-slate-900">{todo.length ? `${todo.length} thing${todo.length === 1 ? '' : 's'} to fix: up to ${pts} points to gain` : 'Everything on the checklist is done'}</h3>
            <p className="text-12.5 text-slate-500 mt-0.5">Google ranks local results on relevance, distance and prominence. {done.length} of {d.items.length} checks pass.</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
              {[['Relevance', d.factors.relevance, 'Category, services, description'], ['Distance', d.factors.distance, 'Address and service area'], ['Prominence', d.factors.prominence, 'Reviews, photos, activity']].map(([n, v, h], i) => (
                <div key={n}><div className="flex justify-between text-12.5 mb-1"><span className="font-medium text-slate-700">{n}</span><span className="tabular-nums text-slate-600">{v}/100</span></div><Meter value={v} color={SERIES[i]} /><div className="text-11.5 text-slate-400 mt-1">{h}</div></div>
              ))}
            </div>
          </div>
        </div>
      </Card>
      {d.alerts.length > 0 && (
        <div className="rounded-lg ring-1 ring-amber-200 bg-amber-50 px-4 py-3 space-y-1.5">{d.alerts.map(a => <div key={a.text} className="text-12.5 text-amber-900 flex items-start gap-2"><StatusPill level={a.level}>{a.level === 'critical' ? 'Critical' : 'Warning'}</StatusPill><span>{a.text}</span></div>)}</div>
      )}
      <Card title="Fix these first" subtitle="Biggest gain first" action={<Button size="sm" onClick={onEditProfile}>Edit profile</Button>}>
        {!todo.length ? <p className="text-13 text-slate-500 py-3">Nothing left to fix.</p> : (
          <ol className="divide-y divide-slate-100">
            {todo.map((i, n) => (
              <li key={i.key} className="flex items-start gap-3 py-3">
                <span className="w-6 h-6 rounded-full bg-indigo-50 text-indigo-700 text-12 font-semibold flex items-center justify-center shrink-0">{n + 1}</span>
                <div className="flex-1 min-w-0"><div className="text-13 font-medium text-slate-900">{i.label}</div><div className="text-12.5 text-slate-500 mt-0.5">{i.fix}</div>
                  <div className="h-1 rounded-full bg-slate-100 mt-2 max-w-[220px]"><div className="h-1 rounded-full bg-indigo-400" style={{ width: `${Math.max(8, gain(i) / maxGain * 100)}%` }} /></div></div>
                <div className="text-right shrink-0"><Badge tone="gray">{i.factor}</Badge><div className="text-12 tabular-nums text-emerald-700 font-medium mt-1">+{Number(gain(i).toFixed(1))} pts</div></div>
              </li>
            ))}
          </ol>
        )}
      </Card>
      {done.length > 0 && (
        <Card title={`Already done (${done.length})`}>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
            {done.map(i => <div key={i.key} className="flex items-center gap-2 text-13 text-slate-700"><CheckCircle2 size={15} className="text-emerald-600 shrink-0" /><span className="flex-1 min-w-0 truncate">{i.label}</span><span className="text-11.5 text-slate-400">{i.factor}</span></div>)}
          </div>
        </Card>
      )}
    </div>
  );
}

const ACTION_TYPES = { ONLINE_APPOINTMENT: 'Book online', FOOD_ORDERING: 'Order food', DINING_RESERVATION: 'Reserve a table', FOOD_DELIVERY: 'Food delivery', FOOD_TAKEOUT: 'Takeaway', SHOP_ONLINE: 'Shop online' };
const usedTypes = (p) => new Set(p.action_links.map(x => x.type));

/** What Google offers THIS listing as a button, and exactly what the link must be, so a "Book" button is not tried where Google has none. */
function ButtonHelp({ b }) {
  const linked = Boolean(b.gbp_location && b.connection_id);
  const t = useApi(linked ? `/businesses/${b.id}/gbp/action-types` : null);
  const offered = t.data?.offered || [];
  return (
    <div className="mb-3 rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 px-3 py-2.5 text-12.5 text-slate-600 space-y-1.5">
      <p>
        {!linked ? 'Connect the Google account to see which buttons Google offers this business.'
          : !t.data ? 'Asking Google which buttons it offers this business…'
            : t.data.known ? <>Google offers these buttons for <b className="text-slate-800">{t.data.category || 'this category'}</b>: {offered.length ? offered.map(x => <span key={x.type} className="inline-block mr-1 px-1.5 py-0.5 rounded bg-white ring-1 ring-slate-200 text-slate-800 font-medium">{x.name}</span>) : <b className="text-amber-700">none</b>}{!offered.some(x => x.type === 'APPOINTMENT') && <span className="block mt-1 text-amber-700">"Book" is not one of them, so a booking link cannot become a button for this category.</span>}</>
              : 'Google did not say which buttons it offers this business: try saving, and the message will tell you.'}
      </p>
      <p><b className="text-slate-700">The link must</b> start with <span className="font-mono">https://</span> and open the page where people book or order (for example <span className="font-mono">https://yoursite.com/book</span>), not the home page.</p>
      <p>No button for your category? A Google post can carry a <b className="text-slate-700">Book</b> button for any business: <Link to="/google-posts" className="font-semibold text-indigo-700 hover:underline">write a post with a Book button</Link>.</p>
    </div>
  );
}
const phoneProblem = (v) => { const t = String(v || '').trim(); if (!t) return ''; const d = t.replace(/\D/g, ''); return /[^\d+()\-\s.]/.test(t) || d.length < 7 || d.length > 15 ? 'Enter a valid phone number (7 to 15 digits, with the country code if it is not local).' : ''; };
const urlProblem = (v) => { const t = String(v || '').trim(); return !t || /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(t) ? '' : 'Enter a full link that starts with https://'; };
/** What is wrong with the contact fields, before anything is sent to Google. */
function contactProblems(p) {
  const main = String(p.phone || '').trim();
  const extra = p.additional_phones.map((x, i) => phoneProblem(x) || (x.trim() && x.trim() === main ? 'This is the same as the main number.' : '') || (x.trim() && p.additional_phones.findIndex(y => y.trim() === x.trim()) !== i ? 'This number is listed twice.' : ''));
  const links = p.action_links.map(l => urlProblem(l.url));
  const out = { phone: phoneProblem(p.phone), website: p.website && p.website.trim() && !/^https?:\/\//i.test(p.website.trim()) ? 'Start the link with https://' : '', booking: urlProblem(p.booking_url), extra, links };
  out.any = Boolean(out.phone || out.website || out.booking || extra.some(Boolean) || links.some(Boolean));
  return out;
}

/** The public Google listing (Places API), for the preview to fill what the project has not saved yet. Null until something was read. */
function usePublicGoogle(b) {
  const on = Boolean(b.place_id);
  const prof = useApi(on ? `/businesses/${b.id}/maps-public/profile` : null);
  const maps = useApi(on ? `/businesses/${b.id}/maps-public` : null);
  const g = prof.data?.state === 'ok' ? prof.data.profile : null;
  const m = maps.data?.state === 'ok' ? maps.data : null;
  if (!g && !m) return null;
  return { g, m, posts: prof.data?.posts || null };
}

/** One step of the profile editor. Defined outside ProfileTab on purpose: inside it, it would be a new component on every keystroke and the inputs would lose focus after each letter. */
function Sect({ sec, id, icon: I, title, hint, children, action }) {
  return (
    <section id={`sec-${id}`} className={`rounded-xl bg-white p-4 ring-1 ring-slate-200 ${sec === id ? '' : 'hidden'}`}>
      <div className="flex items-start gap-3 mb-4">
        <span className="w-9 h-9 rounded-full bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0"><I size={16} /></span>
        <div className="flex-1 min-w-0"><h3 className="text-15 font-semibold text-slate-900">{title}</h3>{hint && <p className="text-12 text-slate-500 mt-0.5">{hint}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ProfileTab({ b, toast, onSync, syncing = false }) {
  const pub = usePublicGoogle(b);
  const countryRows = useCountries();
  const [p, setP] = useState(() => ({ name: b.name, primary_category: b.primary_category || '', secondary_categories: b.secondary_categories || [], phone: b.phone || '', website: b.website || '', address: b.address || '', area: b.area || '', city: b.city || '', country: b.country || 'IN', description: b.description || '', services: b.services || [], attributes: b.attributes || [], booking_url: b.booking_url || '', labels: b.labels || [], additional_phones: b.additional_phones || [], action_links: (b.action_links || []).filter(x => x.type !== 'APPOINTMENT'), lat: b.lat ?? '', lng: b.lng ?? '' }));
  const [attr, setAttr] = useState('');
  const [report, setReport] = useState(null); // what the last save sent: [{label, value}]
  const linked = isLinked(b);
  const gsvc = useApi(b.place_id && !linked ? `/businesses/${b.id}/maps-public/profile` : null);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasted, setPasted] = useState('');
  const [busy, error, run] = useAction();
  const set = (k, v) => setP(x => ({ ...x, [k]: v }));
  const save = () => run('save', async () => {
    const body = { ...p, lat: p.lat === '' ? null : Number(p.lat), lng: p.lng === '' ? null : Number(p.lng), services: p.services.filter(s => s.name), additional_phones: p.additional_phones.map(x => x.trim()).filter(Boolean), action_links: p.action_links.filter(x => x.url.trim()).map(x => ({ type: x.type, url: x.url.trim() })) };
    if (linked) ['primary_category', 'secondary_categories', 'address', 'area', 'city', 'lat', 'lng', 'country'].forEach(k => delete body[k]); // set on Google in the cards below
    const r = await api(`/businesses/${b.id}`, { method: 'PATCH', body });
    await refreshBusinesses();
    toast(pushedMsg(r));
    return true;
  });
  const aiDesc = () => run('ai', async () => { const r = await api(`/businesses/${b.id}/ai/description`, { method: 'POST' }); set('description', r.text); toast('AI draft from your profile: check it, then save'); });
  const problems = contactProblems(p);
  const [rules, setRules] = useState([]); // Google's content rules for what is typed, checked on the server as you type
  useEffect(() => {
    const h = setTimeout(() => {
      api(`/businesses/${b.id}/gbp/rules-check`, { method: 'POST', body: { name: p.name, description: p.description, phone: p.phone, additional_phones: p.additional_phones, website: p.website, booking_url: p.booking_url, action_links: p.action_links, secondary_categories: p.secondary_categories, services: p.services } })
        .then(r => setRules(r.issues || [])).catch(() => setRules([]));
    }, 600);
    return () => clearTimeout(h);
  }, [b.id, p.name, p.description, p.phone, p.additional_phones, p.website, p.booking_url, p.action_links, p.secondary_categories, p.services]);
  const ruleErrors = rules.filter(i => i.level === 'error');
  const [checking, setChecking] = useState(false);
  const ago = (iso) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 2 ? 'just now' : m < 90 ? `${m} minutes ago` : m < 2880 ? `${Math.round(m / 60)} hours ago` : `${Math.round(m / 1440)} days ago`; };
  const checkNow = async () => {
    setChecking(true);
    try {
      const r = await api(`/businesses/${b.id}/gbp/changes-check`, { method: 'POST' });
      await refreshBusinesses();
      toast(r.result === 'live' ? 'Google now shows your changes.' : 'Google is still reviewing the edit. We will tell you when it is live.');
    } catch (e) { toast(e.message); } finally { setChecking(false); }
  };
  const suggestion = useMemo(() => { try { const q = new URLSearchParams(window.location.search); return { keyword: q.get('kw') || '', text: (q.get('suggest') || '').slice(0, 400), service: (q.get('service') || '').slice(0, 80) }; } catch { return { text: '' }; } }, []); // a sentence prepared from a keyword (Keyword Mapping > Use): shown on the About step to add
  const [saved, setSaved] = useState(() => JSON.stringify(p));
  const [sec, setSec] = useState(() => { // ?step=contact (and so on) opens that step, so a link can land on it
    try { const q = new URLSearchParams(window.location.search).get('step'); return ['details', 'contact', 'location', 'about', 'services', 'highlights'].includes(q) ? q : 'details'; } catch { return 'details'; }
  });
  const here = useLocation();
  useEffect(() => { // a tile such as "Edit services" changes ?step= while this page is already open
    const q = new URLSearchParams(here.search).get('step');
    if (['details', 'contact', 'location', 'about', 'services', 'highlights'].includes(q)) { setSec(q); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }, [here.search]);
  const scoreQ = useApi(`/businesses/${b.id}/gbp/score`); const heroScore = scoreQ.data?.score ?? null;
  const [dlg, setDlg] = useState(null);
  const doSave = async () => { const before = JSON.parse(saved); const ok = await save(); if (ok) { setSaved(JSON.stringify(p)); const L = { name: 'Business name', phone: 'Phone', website: 'Website', description: 'Description', services: 'Services', attributes: 'Attributes', booking_url: 'Booking link', labels: 'Labels', additional_phones: 'Other phones', action_links: 'Action links', primary_category: 'Primary category', secondary_categories: 'Additional categories', address: 'Address', area: 'Area', city: 'City', country: 'Country', lat: 'Latitude', lng: 'Longitude' }; const show = (v) => Array.isArray(v) ? (v.map(x => typeof x === 'string' ? x : x?.name || x?.url || x?.label || JSON.stringify(x)).join(', ') || 'none') : (String(v ?? '').trim() || 'cleared'); setReport({ at: new Date(), rows: Object.keys(L).filter(k => !(linked && ['primary_category', 'secondary_categories', 'address', 'area', 'city', 'lat', 'lng', 'country'].includes(k)) && JSON.stringify(before[k]) !== JSON.stringify(p[k])).map(k => ({ label: L[k], value: show(p[k]) })) }); } };
  const goto = (id) => { setSec(id); setTimeout(() => document.getElementById(`sec-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0); };
  const SECS = [
    { id: 'details', label: 'Basics', icon: Store, done: Boolean(p.name && (p.primary_category || linked)) },
    { id: 'contact', label: 'Contact', icon: Phone, done: Boolean(p.phone && p.website) && !problems.any },
    { id: 'location', label: 'Location', icon: MapPin, done: Boolean(p.address || p.city || linked) },
    { id: 'about', label: 'About', icon: FileText, done: p.description.length >= 250 },
    { id: 'services', label: 'Services', icon: ListChecks, done: p.services.some(x => x.name) },
    { id: 'highlights', label: 'Highlights', icon: Tags, done: p.attributes.length > 0 }
  ];
  const doneCount = SECS.filter(x => x.done).length + (b.logo ? 1 : 0) + (b.cover_photo ? 1 : 0);
  const pct = Math.round((doneCount / (SECS.length + 2)) * 100);
  const at = SECS.findIndex(x => x.id === sec);
  const dirty = JSON.stringify(p) !== saved;
  const savedServices = useMemo(() => { try { return JSON.parse(saved).services || []; } catch { return []; } }, [saved]); // what was last saved, to mark each service row
  const stars = (r) => '★★★★★'.slice(0, Math.round(r || 0)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(r || 0));
  const Row = ({ icon: I, children }) => <div className="flex items-start gap-3 text-13 text-slate-700"><I size={16} className="text-blue-600 mt-0.5 shrink-0" /><span className="min-w-0 break-words">{children}</span></div>;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-3 min-w-0">
          <div className="rounded-xl bg-white ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3">
              <div className="relative grid h-[56px] w-[56px] shrink-0 place-items-center">
                <svg viewBox="0 0 36 36" className="absolute inset-0 -rotate-90"><circle cx="18" cy="18" r="15.5" fill="none" stroke="#e2e8f0" strokeWidth="3" /><circle cx="18" cy="18" r="15.5" fill="none" stroke={(heroScore ?? 0) >= 75 ? '#10b981' : (heroScore ?? 0) >= 50 ? '#f59e0b' : '#f43f5e'} strokeWidth="3" strokeLinecap="round" strokeDasharray={`${(heroScore ?? 0) * 0.974} 100`} /></svg>
                <div className="text-center leading-none"><div className="text-16 font-bold text-slate-900">{heroScore ?? '–'}</div><div className="text-10 text-slate-400">/100</div></div>
              </div>
              <div className="min-w-[220px] flex-1 leading-tight">
                <div className="truncate text-15 font-bold text-slate-900">{b.name}</div>
                <div className="mt-0.5 truncate text-12 text-slate-500">{[b.primary_category, b.city].filter(Boolean).join(' · ')}</div>
                <div className="mt-1 text-12.5"><b className={(heroScore ?? 0) >= 75 ? 'text-emerald-600' : (heroScore ?? 0) >= 50 ? 'text-amber-600' : 'text-rose-600'}>{heroScore == null ? 'Checking…' : heroScore >= 80 ? 'Well optimized' : heroScore >= 50 ? 'Getting there' : 'Needs work'}</b></div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {linked && onSync && <Button size="sm" icon={RefreshCw} busy={syncing} disabled={syncing} onClick={onSync}>{syncing ? 'Syncing…' : 'Sync now'}</Button>}
                <a href={`/gmb-profile/gmb-audit?project=${b.id}`} className="inline-flex h-8 items-center rounded-lg bg-white px-3 text-12.5 font-semibold text-indigo-700 no-underline ring-1 ring-slate-200 hover:bg-slate-50">View details →</a>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-1.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1">
                {SECS.map(x => { const on = sec === x.id; return <button key={x.id} type="button" aria-current={on ? 'step' : undefined} onClick={() => setSec(x.id)} className={`flex cursor-pointer items-center gap-1.5 border-b-2 px-2 py-1.5 text-12.5 transition ${on ? 'border-indigo-600 font-bold text-slate-900' : 'border-transparent font-medium text-slate-600 hover:text-slate-900'}`}>{x.done ? <CheckCircle2 size={14} className="text-emerald-500" /> : <span className="h-3.5 w-3.5 rounded-full ring-1 ring-slate-300" />}{x.label}</button>; })}
              </div>
              <div className="flex shrink-0 items-center gap-2 text-12 text-slate-500"><span>{SECS.filter(x => x.done).length} of {SECS.length} steps done</span><span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-100"><span className="block h-full rounded-full bg-emerald-500" style={{ width: `${(SECS.filter(x => x.done).length / SECS.length) * 100}%` }} /></span></div>
            </div>
          </div>

          <div className="rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200">
            <div className="mb-1.5 text-12 font-bold uppercase tracking-wide text-slate-400">Edit &amp; manage</div>
            <QuickTiles b={b} unreplied={b.unreplied_reviews || 0} compact="list" />
          </div>
          <Sect sec={sec} id="details" icon={Store} title="Business details" hint="The real name on your signage. No keywords or city names.">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="md:col-span-2"><Field label="Business name">
                <input className={inputCls} value={p.name} onChange={e => set('name', e.target.value)} />
                {STUFFED.test(p.name) && <div className="mt-1"><StatusPill level="warning">Looks keyword-stuffed: a common cause of suspension</StatusPill></div>}
              </Field></div>
              {!linked && <><Field label="Primary category"><input className={inputCls} value={p.primary_category} onChange={e => set('primary_category', e.target.value)} />
                {gsvc.data?.state === 'ok' && gsvc.data.profile.category && gsvc.data.profile.category.toLowerCase() !== (p.primary_category || '').toLowerCase() && (
                  <button type="button" onClick={() => set('primary_category', gsvc.data.profile.category)} className="mt-1.5 text-12 text-indigo-700 hover:underline cursor-pointer text-left">Google shows “{gsvc.data.profile.category}” as the main category: use it</button>)}</Field>
                <Field label="Secondary categories" hint="Comma separated"><input className={inputCls} value={p.secondary_categories.join(', ')} onChange={e => set('secondary_categories', e.target.value.split(',').map(s => s.trim()).filter(Boolean))} />
                </Field></>}
            </div>
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3"><LabelsField value={p.labels} onChange={v => set('labels', v)} /></div>
            {linked && <p className="mt-3 text-12 text-slate-500">Categories, address and map pin are managed in the Google cards below, because Google needs them in its own format.</p>}
          </Sect>

          <Sect sec={sec} id="contact" icon={Phone} title="Phone, website & booking" hint="These are the Call, Website and Book buttons on Google. Saved changes go to your Google profile.">
            <div className="space-y-5">
              <div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <Field label="Main phone number" hint="With the country code, e.g. +91 98765 43210">
                    <input type="tel" inputMode="tel" className={`${inputCls} ${problems.phone ? '!border-red-300' : ''}`} value={p.phone} onChange={e => set('phone', e.target.value)} placeholder="+91 …" />
                    {problems.phone && <p className="text-12 text-red-600 mt-1">{problems.phone}</p>}
                  </Field>
                  <Field label="Website (landing page)">
                    <input className={`${inputCls} ${problems.website ? '!border-red-300' : ''}`} value={p.website} onChange={e => set('website', e.target.value)} placeholder="https://" />
                    {problems.website && <p className="text-12 text-red-600 mt-1">{problems.website}</p>}
                  </Field>
                </div>
                {p.additional_phones.map((ph, i) => (
                  <div key={i} className="mt-3 flex items-start gap-2">
                    <div className="flex-1">
                      <input type="tel" inputMode="tel" aria-label={`Extra phone number ${i + 1}`} className={`${inputCls} ${problems.extra[i] ? '!border-red-300' : ''}`} value={ph} onChange={e => set('additional_phones', p.additional_phones.map((x, j) => (j === i ? e.target.value : x)))} placeholder="Another number customers can call" />
                      {problems.extra[i] && <p className="text-12 text-red-600 mt-1">{problems.extra[i]}</p>}
                    </div>
                    <button type="button" onClick={() => set('additional_phones', p.additional_phones.filter((_, j) => j !== i))} className="h-9 w-9 flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer" aria-label="Remove this number"><Trash2 size={15} /></button>
                  </div>
                ))}
                {p.additional_phones.length < 2 && <button type="button" onClick={() => set('additional_phones', [...p.additional_phones, ''])} className="mt-2 text-13 font-medium text-indigo-600 hover:underline cursor-pointer inline-flex items-center gap-1"><Plus size={14} />Add another phone number</button>}
              </div>

              <div className="pt-4 border-t border-slate-100">
                <div className="text-13 font-semibold text-slate-800">Booking and order buttons</div>
                <p className="text-12 text-slate-500 mt-0.5 mb-3">Each one becomes a button on your Google profile. Leave a link empty to remove that button.</p>
                <ButtonHelp b={b} />
                <Field label="Book an appointment link">
                  <input className={`${inputCls} ${problems.booking ? '!border-red-300' : ''}`} value={p.booking_url} onChange={e => set('booking_url', e.target.value)} placeholder="https://" />
                  {problems.booking && <p className="text-12 text-red-600 mt-1">{problems.booking}</p>}
                </Field>
                {p.action_links.map((l, i) => (
                  <div key={i} className="mt-3 flex items-start gap-2">
                    <Select className={`${inputCls} w-48 shrink-0`} aria-label="Button type" value={l.type} onChange={e => set('action_links', p.action_links.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}>
                      {Object.entries(ACTION_TYPES).filter(([k]) => k === l.type || !usedTypes(p).has(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </Select>
                    <div className="flex-1">
                      <input className={`${inputCls} ${problems.links[i] ? '!border-red-300' : ''}`} aria-label={`${ACTION_TYPES[l.type]} link`} value={l.url} onChange={e => set('action_links', p.action_links.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} placeholder="https://" />
                      {problems.links[i] && <p className="text-12 text-red-600 mt-1">{problems.links[i]}</p>}
                    </div>
                    <button type="button" onClick={() => set('action_links', p.action_links.filter((_, j) => j !== i))} className="h-9 w-9 flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer" aria-label="Remove this button"><Trash2 size={15} /></button>
                  </div>
                ))}
                {Object.keys(ACTION_TYPES).some(k => !usedTypes(p).has(k)) && <button type="button" onClick={() => set('action_links', [...p.action_links, { type: Object.keys(ACTION_TYPES).find(k => !usedTypes(p).has(k)), url: '' }])} className="mt-2 text-13 font-medium text-indigo-600 hover:underline cursor-pointer inline-flex items-center gap-1"><Plus size={14} />Add another button (order online, reserve a table…)</button>}
                {b.gbp_status?.booking_not_on_google && <p className="mt-3 text-12.5 text-amber-700 bg-amber-50 rounded-lg px-3 py-2">The booking link is saved here, but it is not on Google: {b.gbp_status.booking_not_on_google}</p>}
                {b.gbp_status?.action_links_error && <p className="mt-3 text-12.5 text-amber-700 bg-amber-50 rounded-lg px-3 py-2">Google would not give the booking and order links on the last sync: {b.gbp_status.action_links_error}</p>}
              </div>
            </div>
          </Sect>

          {!linked && (
            <Sect sec={sec} id="location" icon={MapPin} title="Location" hint="Used for local rankings and the map pin.">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="md:col-span-2"><Field label="Address"><input className={inputCls} value={p.address} onChange={e => set('address', e.target.value)} /></Field></div>
                <Field label="Area"><input className={inputCls} value={p.area} onChange={e => set('area', e.target.value)} /></Field>
                <Field label="City"><input className={inputCls} value={p.city} onChange={e => set('city', e.target.value)} /></Field>
                <Field label="Country" hint="Google searches, phone checks and listing sites follow it."><Select className={inputCls} value={p.country} onChange={e => set('country', e.target.value)} aria-label="Country">{countryRows.map(r => <option key={r.code} value={r.code}>{r.name}</option>)}</Select></Field>
                <div className="grid grid-cols-2 gap-2"><Field label="Map pin latitude"><input className={inputCls} value={p.lat} onChange={e => set('lat', e.target.value)} /></Field><Field label="Longitude"><input className={inputCls} value={p.lng} onChange={e => set('lng', e.target.value)} /></Field></div>
              </div>
            </Sect>
          )}

          <Sect sec={sec} id="about" icon={FileText} title="About the business" hint="Aim for 600-750 characters. No URLs, phone numbers or promotions."
            action={<Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'ai'} onClick={aiDesc}>Write with AI</Button>}>
            {suggestion.text && (
              <div className="mb-2 rounded-lg bg-indigo-50/70 ring-1 ring-indigo-200 px-3 py-2 text-13 text-slate-800">
                <div className="text-12 font-semibold text-indigo-800">Prepared for the keyword “{suggestion.keyword}”</div>
                <p className="mt-0.5">{suggestion.text}</p>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  <Button size="sm" variant="primary" disabled={p.description.includes(suggestion.text)} onClick={() => set('description', `${p.description.trim()}${p.description.trim() ? ' ' : ''}${suggestion.text}`.slice(0, 750))}>{p.description.includes(suggestion.text) ? 'Added to the description' : 'Add to the description'}</Button>
                  {suggestion.service && <Button size="sm" disabled={p.services.some(x => (x.name || '').toLowerCase() === suggestion.service.toLowerCase())} onClick={() => set('services', [...p.services.filter(x => x.name), { name: suggestion.service, price: '', description: '' }])}>{p.services.some(x => (x.name || '').toLowerCase() === suggestion.service.toLowerCase()) ? 'Already a service' : `Add “${suggestion.service}” as a service`}</Button>}
                  <span className="text-12 text-slate-500 self-center">Add it only if you really offer it. Never put the keyword in the business name.</span>
                </div>
              </div>
            )}
            <textarea rows={6} className={areaCls} value={p.description} onChange={e => set('description', e.target.value.slice(0, 750))} placeholder="What you do, who you serve and what makes you different." />
            <div className="mt-1.5 flex items-center gap-2">
              <div className="flex-1 h-1 rounded-full bg-slate-100 overflow-hidden"><div className={`h-full ${p.description.length >= 600 ? 'bg-emerald-500' : 'bg-indigo-400'}`} style={{ width: `${Math.min(100, p.description.length / 7.5)}%` }} /></div>
              <span className="text-11.5 text-slate-400 tabular-nums">{p.description.length}/750</span>
            </div>
          </Sect>

          <Sect sec={sec} id="services" icon={ListChecks} title="Services & prices" hint="Shown under the Services section of your Google profile."
            action={<Button size="sm" icon={Plus} onClick={() => set('services', [...p.services, { name: '', price: '', description: '' }])}>Add service</Button>}>
            {gsvc.data?.state === 'ok' && !gsvc.data.profile.services.length && (
              <p className="mb-3 rounded-lg bg-slate-50 px-3.5 py-3 text-13 text-slate-600">Google does not share a business's services list with other tools. Paste it below, or connect the Google account to read it and publish changes.</p>
            )}
            <div className="mb-3 text-13">
              <button type="button" onClick={() => setPasteOpen(v => !v)} className="font-semibold text-indigo-600 hover:underline cursor-pointer">{pasteOpen ? 'Hide' : 'Paste the services list from Google'}</button>
              <span className="ml-2 text-12 text-slate-500">Google does not share this list with other tools. Open the business on Google, copy the names under Services, and paste them here (one per line).</span>
              {pasteOpen && (
                <div className="mt-2 grid gap-2">
                  <textarea rows={6} className={areaCls} value={pasted} onChange={e => setPasted(e.target.value)} placeholder="Aromatherapy, Head Massage, Self Saree Draping Workshop (one per line)" aria-label="Services pasted from Google" />
                  <div><Button size="sm" variant="primary" disabled={!pasted.trim()} onClick={() => {
                    const have = new Set(p.services.map(x => (x.name || '').trim().toLowerCase()));
                    const names = [...new Set(pasted.split(String.fromCharCode(10)).map(x => x.trim().replace(/^[-•*\d.)\s]+/, '').slice(0, 140)).filter(Boolean))].filter(n => !have.has(n.toLowerCase()));
                    set('services', [...p.services.filter(x => x.name), ...names.map(name => ({ name, price: '', description: '' }))]); setPasted(''); setPasteOpen(false); toast(`${names.length} service${names.length === 1 ? '' : 's'} added: add a price and description, then save`);
                  }}>Add these services</Button></div>
                </div>
              )}
            </div>
            {p.services.length === 0 && <p className="text-13 text-slate-400">No services yet. Add the main things customers book or buy.</p>}
            <div className="space-y-2">
              {p.services.map((s, i) => (
                <div key={i} className="grid grid-cols-12 gap-2">
                  <input className={`${inputCls} col-span-12 sm:col-span-4`} placeholder="Service" value={s.name || ''} onChange={e => set('services', p.services.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                  <input className={`${inputCls} col-span-5 sm:col-span-2`} placeholder="Price" value={s.price || ''} onChange={e => set('services', p.services.map((x, j) => j === i ? { ...x, price: e.target.value } : x))} />
                  <textarea rows={2} maxLength={300} className={`${areaCls} col-span-6 sm:col-span-5 resize-none`} placeholder="Short description (up to 300 characters)" value={s.description || ''} onChange={e => set('services', p.services.map((x, j) => j === i ? { ...x, description: e.target.value } : x))} />
                  <button onClick={() => set('services', p.services.filter((_, j) => j !== i))} className="col-span-1 flex items-center justify-center text-slate-400 hover:text-red-600 cursor-pointer" aria-label="Remove"><Trash2 size={14} /></button>
                  {(() => {
                    const was = savedServices.find(x => (x.name || '').trim() && (x.name || '').trim() === (s.name || '').trim());
                    if (!(s.name || '').trim()) return null;
                    const same = was && (was.price || '') === (s.price || '') && (was.description || '') === (s.description || '');
                    return <div className={`col-span-12 -mt-1 text-12 font-medium inline-flex items-center gap-1.5 ${same ? 'text-emerald-700' : 'text-amber-700'}`}>{same ? <><CheckCircle2 size={13} />Saved{linked ? ' and live on your Google profile' : ''}</> : <>{was ? 'Changed: click Save changes to update it' : 'Not saved yet: click Save changes'}</>}</div>;
                  })()}
                </div>
              ))}
            </div>
          </Sect>

          <Sect sec={sec} id="highlights" icon={Tags} title="Highlights" hint="Short tags such as “Wheelchair accessible” or “Free Wi-Fi”.">
            <div className="flex flex-wrap gap-1.5">
              {p.attributes.map(a => <span key={a} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-12 text-slate-700">{a}<button onClick={() => set('attributes', p.attributes.filter(x => x !== a))} className="text-slate-400 hover:text-red-600 cursor-pointer" aria-label={`Remove ${a}`}>×</button></span>)}
              <input className="h-7 px-3 text-12 border border-dashed border-slate-300 rounded-full outline-none w-48 focus:border-indigo-400" placeholder="Add highlight + Enter" value={attr} onChange={e => setAttr(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && attr.trim()) { set('attributes', [...p.attributes, attr.trim()]); setAttr(''); } }} />
            </div>
          </Sect>

          <ErrorNote>{error}</ErrorNote>

          {sec === 'details' && <div className="space-y-2"><div className="text-12 font-semibold uppercase tracking-wide text-slate-400 px-1">Categories on Google</div><CategoryEditor b={b} toast={toast} /></div>}
          {sec === 'location' && <div className="space-y-2"><div className="text-12 font-semibold uppercase tracking-wide text-slate-400 px-1">Address and map pin on Google</div><AddressEditor b={b} toast={toast} /></div>}
          {sec === 'location' && <ServiceAreaCard key={b.id} b={b} toast={toast} />}
          {sec === 'highlights' && <div className="space-y-2"><div className="text-12 font-semibold uppercase tracking-wide text-slate-400 px-1">Attributes on Google</div><AttributesEditor b={b} toast={toast} /></div>}

          <div className="flex items-center justify-between">
            <Button disabled={at <= 0} onClick={() => setSec(SECS[at - 1].id)}>Back</Button>
            <span className="text-12 text-slate-400">Step {at + 1} of {SECS.length}</span>
            <Button variant="primary" disabled={at >= SECS.length - 1} onClick={() => setSec(SECS[at + 1].id)}>Next</Button>
          </div>
          {b.google_watch && (
            <div className="rounded-lg bg-sky-50 ring-1 ring-sky-100 px-4 py-3 flex flex-wrap items-center gap-3" role="status">
              <span className="w-2 h-2 rounded-full bg-sky-500 animate-pulse" />
              <div className="flex-1 min-w-[220px] text-13 text-slate-700">
                <b className="font-semibold text-slate-900">Waiting for Google to show your changes.</b> Sent {ago(b.google_watch.since)}. Google reviews every edit first (a few hours, sometimes up to 3 days). We check every 10 minutes and will notify you here and by email when it is live.
              </div>
              <Button size="sm" busy={checking} onClick={checkNow}>Check now</Button>
            </div>
          )}
          {rules.length > 0 && (
            <div className="ai-glass-card rounded p-4 space-y-2" role="status">
              <div className="text-13 font-semibold text-slate-900">Google's rules for this profile</div>
              <ul className="space-y-1.5">
                {[...rules].sort((a, c) => (a.level === 'error' ? 0 : 1) - (c.level === 'error' ? 0 : 1)).map((i, n) => (
                  <li key={n} className={`flex items-start gap-2 text-12.5 ${i.level === 'error' ? 'text-red-700' : 'text-amber-800'}`}>
                    <span className="mt-0.5 shrink-0 font-bold">{i.level === 'error' ? '✕' : '!'}</span>
                    <span><b className="font-semibold capitalize">{String(i.field).replace(/_/g, ' ')}:</b> {i.message}</span>
                  </li>
                ))}
              </ul>
              <p className="text-11.5 text-slate-500">A red item must be fixed before saving. An amber item is allowed, but it goes against Google's guidelines and may be removed or hurt the profile.</p>
            </div>
          )}
          {report && <div className="rounded-lg bg-emerald-50 ring-1 ring-emerald-200 px-4 py-3 text-13 text-emerald-900"><div className="flex items-center gap-2 font-semibold"><CheckCircle2 size={14} />Saved{linked ? ' and sent to Google' : ''}: {report.rows.length ? `${report.rows.length} ${report.rows.length === 1 ? 'detail' : 'details'} updated` : 'nothing changed'}<button type="button" onClick={() => setReport(null)} className="ml-auto text-emerald-700 hover:underline text-12 cursor-pointer">Dismiss</button></div>{report.rows.length > 0 && <ul className="mt-1.5 space-y-0.5">{report.rows.map(r => <li key={r.label}><span className="font-medium">{r.label}:</span> <span className="break-words">{r.value.length > 160 ? r.value.slice(0, 160) + '…' : r.value}</span></li>)}</ul>}</div>}
          <div className={`sticky bottom-3 z-10 rounded-lg px-4 py-3 flex items-center gap-3 shadow-lg ring-1 transition-colors ${dirty ? 'bg-white ring-indigo-200' : 'bg-white/80 ring-slate-200'}`}>
            <span className={`w-2 h-2 rounded-full ${dirty ? 'bg-amber-500' : 'bg-emerald-500'}`} />
            <span className="flex-1 text-13 text-slate-600">{problems.any || ruleErrors.length ? <span className="text-red-600">Fix the highlighted fields to save</span> : dirty ? 'You have unsaved changes' : 'All changes saved'}</span>
            <Button disabled={!dirty} onClick={() => setP(JSON.parse(saved))}>Discard</Button>
            <Button variant="primary" icon={Save} busy={busy === 'save'} disabled={!dirty || problems.any || ruleErrors.length > 0} onClick={doSave}>Save changes</Button>
          </div>
        </div>

        <aside className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-12 font-semibold uppercase tracking-wide text-slate-400">How it looks on Google</span>
            <span className="text-11 text-emerald-600 font-medium inline-flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />Live preview</span>
          </div>
          <GooglePreview b={b} p={p} stars={stars} pub={pub} />
          {(() => {
            const hours = (b.hours?.periods || []).length > 0;
            const rows = [
              ['Business name', Boolean(p.name?.trim()), 'details'],
              ['Primary category', Boolean(p.primary_category || linked), 'details'],
              ['Phone number', Boolean(p.phone?.trim()), 'contact'],
              ['Website', Boolean(p.website?.trim()), 'contact'],
              ['Booking link', Boolean(p.booking_url?.trim() || p.action_links.some(x => x.url?.trim())), 'contact'],
              ['Address', Boolean(p.address || p.city || linked), 'location'],
              ['Opening hours', hours, null],
              ['Description (250+ characters)', (p.description || '').length >= 250, 'about'],
              ['Services listed', p.services.some(x => x.name), 'services'],
              ['Highlights / attributes', p.attributes.length > 0, 'highlights'],
              ['Logo', Boolean(b.logo), null],
              ['Cover photo', Boolean(b.cover_photo), null]
            ];
            const done = rows.filter(r => r[1]).length;
            return (
              <div className="rounded-xl bg-white ring-1 ring-slate-200 p-4">
                <div className="flex items-baseline justify-between gap-2"><div className="text-13 font-semibold text-slate-900">What customers will see</div><span className="text-12 text-slate-500 tabular-nums">{done} of {rows.length} filled in</span></div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / rows.length) * 100}%` }} /></div>
                <ul className="mt-3 grid grid-cols-1 gap-y-1">
                  {rows.map(([label, ok, step]) => (
                    <li key={label} className="flex items-center gap-2 text-12.5">
                      {ok ? <CheckCircle2 size={14} className="text-emerald-500 shrink-0" /> : <Circle size={14} className="text-slate-300 shrink-0" />}
                      <span className={ok ? 'text-slate-600' : 'text-slate-900'}>{label}</span>
                      {!ok && step && <button type="button" onClick={() => setSec(step)} className="ml-auto text-12 font-semibold text-indigo-600 hover:underline cursor-pointer">Add</button>}
                      {!ok && !step && <span className="ml-auto text-11.5 text-slate-400">{label === 'Opening hours' ? 'Hours tab' : 'Photos & Media'}</span>}
                    </li>))}
                </ul>
              </div>);
          })()}
          <p className="text-11.5 text-slate-400 px-1">Built from the details you are editing; anything still empty is filled from the public Google listing. The buttons and tabs work like the real listing.</p>
        </aside>
      </div>
    </div>
  );
}

const WEEK = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const clock = (t) => { const h = t?.hours ?? 0, m = t?.minutes ?? 0; return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 && h < 24 ? 'PM' : 'AM'}`; };
const hoursByDay = (hours) => WEEK.map(d => ({ day: d, spans: (hours?.periods || []).filter(x => x.openDay === d).map(x => (isAllDay(x) ? '24 hours' : `${clock(x.openTime)} – ${clock(x.closeTime)}`)) }));
const asUrl = (u) => (u ? (/^https?:\/\//i.test(u) ? u : `https://${u}`) : null);

/** The business as it appears on Google: working buttons (maps, call, website, booking) and the Overview / Reviews / Photos / About tabs, from the details being edited. */
function GooglePreview({ b, p, stars, pub }) {
  const g = pub?.g, m = pub?.m, mb = m?.basics || {};
  const [tab, setTab] = useState('overview');
  const [weekOpen, setWeekOpen] = useState(false);
  const reviews = useApi(tab === 'reviews' ? `/businesses/${b.id}/reviews` : null);
  const live = useApi(tab === 'photos' && isLinked(b) ? `/businesses/${b.id}/gbp/live` : null);
  const own = hoursByDay(b.hours);
  const pubLines = (g?.hours?.length ? g.hours : m?.hours) || [];
  const fromPub = !own.some(d => d.spans.length) && pubLines.length > 0;
  const cap = (t) => t.charAt(0) + t.slice(1).toLowerCase();
  const week = fromPub ? pubLines.map(l => { const i = l.indexOf(':'); const t = l.slice(i + 1).trim(); return { day: l.slice(0, i), spans: /closed/i.test(t) ? [] : [t] }; }) : own.map(d => ({ day: cap(d.day), spans: d.spans }));
  const hasHours = week.some(d => d.spans.length);
  const today = week.find(d => d.day === ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][new Date().getDay()]) || week[0];
  const rating = b.rating || g?.rating || m?.reputation?.rating;
  const count = b.reviewCount || g?.votes || m?.reputation?.count || 0;
  const category = p.primary_category || g?.category || mb.category;
  const description = p.description || g?.description || mb.summary || '';
  const address = p.address || mb.address || g?.address;
  const phone = p.phone || g?.phone || mb.phone;
  const websiteRaw = p.website || g?.website || mb.website;
  const cover = b.cover_photo || g?.image;
  const logo = b.logo || g?.logo;
  const also = (p.secondary_categories || []).length ? p.secondary_categories : (g?.additional_categories || []);
  const usedPub = fromPub || (!p.description && description) || (!p.primary_category && category) || (!b.rating && rating) || (!p.address && address) || (!b.cover_photo && cover);
  const mapsQuery = [p.name, address || [p.area, p.city].filter(Boolean).join(', ')].filter(Boolean).join(' ');
  const lat = b.lat ?? mb.lat, lng = b.lng ?? mb.lng;
  const mapsUrl = m?.maps_url || (lat != null && lng != null ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapsQuery)}`);
  const web = asUrl(websiteRaw);
  const book = asUrl(p.booking_url || g?.book_url);
  const extraPhones = (p.additional_phones || []).filter(x => x && x.trim());
  const otherLinks = (p.action_links || []).filter(x => x.url && x.url.trim());
  const actions = [['Directions', Navigation, mapsUrl, true], ['Call', Phone, phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null], ['Website', Globe, web], ['Book', CalendarCheck, book]];
  const photos = (live.data?.live?.media || []).filter(m => m.type !== 'VIDEO' && m.url);
  const gallery = photos.length ? photos : [cover, logo].filter(Boolean).map(url => ({ url }));
  const own_services = p.services.filter(s => s.name);
  const services = own_services.length ? own_services : (g?.services || []).map(x => (typeof x === 'string' ? { name: x } : { name: x.name || x.title, price: x.price, description: x.description })).filter(x => x.name);
  const attrs = p.attributes.length ? p.attributes : [...(g?.attributes || []).map(x => x.split(': ').pop()), ...(m?.features || [])];
  const posts = pub?.posts || [];
  const shownReviews = (reviews.data?.reviews || []).length ? reviews.data.reviews : (m?.reputation?.reviews || []).map((x, i) => ({ id: `g${i}`, author: x.author, rating: x.rating, body: x.text, when: x.when }));
  const Line = ({ icon: I, children }) => <div className="flex items-start gap-3.5 text-13 text-slate-700"><I size={17} className="text-blue-600 mt-0.5 shrink-0" /><div className="min-w-0 break-words flex-1">{children}</div></div>;
  return (
    <div className="bg-white rounded-2xl ring-1 ring-slate-200 shadow-sm overflow-hidden">
      {cover
        ? <img src={cover} alt="" className="h-44 w-full object-cover" />
        : <div className="h-44 bg-gradient-to-br from-sky-100 via-indigo-50 to-emerald-100 flex flex-col items-center justify-center gap-2 text-slate-400">
          <BusinessAvatar name={p.name} src={logo} size="w-16 h-16" className="shadow-sm text-24" />
          <span className="text-12">Add a cover photo in Photos &amp; Media</span>
        </div>}
      <div className="px-5 pt-4 pb-5">
        <div className="text-16 text-slate-900 leading-snug" style={{ fontFamily: 'Google Sans, Roboto, Arial, sans-serif' }}>{p.name || 'Business name'}</div>
        <div className="flex flex-wrap items-center gap-x-1.5 text-13 text-slate-600 mt-1">
          {rating ? <><span className="text-slate-800">{rating}</span><span className="text-amber-400 tracking-tight">{stars(rating)}</span><button type="button" onClick={() => setTab('reviews')} className="text-blue-700 hover:underline cursor-pointer">({count})</button></> : <span className="text-slate-400">No reviews yet</span>}
          <span className="text-slate-300">·</span><span>{category || 'Add a category'}</span>
        </div>
        {hasHours && <div className="text-13 mt-1"><span className={today.spans.length ? 'text-emerald-700 font-medium' : 'text-red-600 font-medium'}>{today.spans.length ? 'Open today' : 'Closed today'}</span>{today.spans.length ? <span className="text-slate-500"> · {today.spans.join(', ')}</span> : null}</div>}
        <div className="grid grid-cols-4 gap-1 mt-5">
          {actions.map(([l, I, href, main]) => (href
            ? <a key={l} href={href} target={href.startsWith('tel:') ? undefined : '_blank'} rel="noreferrer" className="group flex flex-col items-center gap-1.5 cursor-pointer">
              <span className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${main ? 'bg-blue-600 text-white group-hover:bg-blue-700' : 'ring-1 ring-slate-300 text-blue-700 group-hover:bg-blue-50'}`}><I size={17} /></span>
              <span className="text-12 text-blue-700">{l}</span>
            </a>
            : <div key={l} className="flex flex-col items-center gap-1.5" title={`Add ${l === 'Book' ? 'a booking link' : l === 'Call' ? 'a phone number' : 'a website'} to turn this on`}>
              <span className="w-10 h-10 rounded-full flex items-center justify-center ring-1 ring-dashed ring-slate-300 text-slate-400"><I size={16} /></span>
              <span className="text-12 text-slate-400">{l}</span>
            </div>))}
        </div>
        <div role="tablist" aria-label="Google Business Profile" className="mt-5 -mx-5 px-5 grid grid-cols-4 border-b border-slate-200">
          {[['overview', 'Overview', LayoutDashboard], ['reviews', 'Reviews', Star], ['photos', 'Photos', ImageIcon], ['about', 'About', FileText]].map(([id, label, I]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={`flex items-center justify-center gap-1.5 py-2.5 text-13 font-medium border-b-2 -mb-px cursor-pointer transition-colors ${tab === id ? 'border-blue-600 text-blue-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}><I size={14} />{label}</button>))}
        </div>

        {tab === 'overview' && (
          <div className="mt-4 divide-y divide-slate-100">
            <div className="space-y-3 pb-4">
              <Line icon={MapPin}>{address || [p.area, p.city].filter(Boolean).join(', ') || <span className="text-slate-400">Add the address, or mark as a service-area business</span>}</Line>
              {hasHours && (
                <Line icon={Clock}>
                  <button type="button" onClick={() => setWeekOpen(o => !o)} className="text-left cursor-pointer w-full flex items-center justify-between gap-2"><span>{today.spans.length ? <>Open · {today.spans.join(', ')}</> : 'Closed today'}</span><ChevronDown size={15} className={`text-slate-400 transition-transform ${weekOpen ? 'rotate-180' : ''}`} /></button>
                  {weekOpen && <div className="mt-2 space-y-1">{week.map(d => <div key={d.day} className={`flex justify-between gap-3 text-12.5 ${d.day === today.day ? 'font-semibold text-slate-900' : 'text-slate-600'}`}><span>{d.day.charAt(0) + d.day.slice(1).toLowerCase()}</span><span>{d.spans.join(', ') || 'Closed'}</span></div>)}</div>}
                </Line>
              )}
              <Line icon={Globe}>{web ? <a href={web} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{websiteRaw.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a> : <span className="text-slate-400">Add a website</span>}</Line>
              <Line icon={Phone}>{phone ? <a href={`tel:${phone.replace(/[^\d+]/g, '')}`} className="hover:underline">{phone}</a> : <span className="text-slate-400">Add a phone number</span>}{extraPhones.map(x => <div key={x}><a href={`tel:${x.replace(/[^\d+]/g, '')}`} className="hover:underline">{x}</a></div>)}</Line>
              {(book || otherLinks.length > 0) && <Line icon={CalendarCheck}><div className="flex flex-wrap gap-x-3 gap-y-1">{book && <a href={book} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">Book an appointment</a>}{otherLinks.map(x => <a key={x.type} href={asUrl(x.url)} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">{ACTION_TYPES[x.type] || x.type}</a>)}</div></Line>}
            </div>
            <div className="py-4">
              <div className="text-14 font-medium text-slate-900 mb-1">From the business</div>
              <p className="text-13 text-slate-600 leading-relaxed line-clamp-4">{description || <span className="text-slate-400">Write a short description so customers know what you offer.</span>}</p>
              {description.length > 200 && <button type="button" onClick={() => setTab('about')} className="text-13 text-blue-700 mt-1 hover:underline cursor-pointer">More</button>}
            </div>
            {services.length > 0 && (
              <div className="py-4">
                <div className="text-14 font-medium text-slate-900 mb-2">Services</div>
                {services.slice(0, 4).map((s, i) => <div key={i} className="flex justify-between gap-3 text-13 text-slate-600 py-1"><span className="truncate">{s.name}</span><span className="text-slate-500 shrink-0">{s.price}</span></div>)}
                {services.length > 4 && <button type="button" onClick={() => setTab('about')} className="text-13 text-blue-700 mt-1 hover:underline cursor-pointer">All {services.length} services</button>}
              </div>
            )}
            {posts.length > 0 && (
              <div className="py-4">
                <div className="text-14 font-medium text-slate-900 mb-2">Updates from the business</div>
                <ul className="grid gap-2">{posts.slice(0, 3).map((x, i) => <li key={i} className="rounded-lg bg-slate-50 px-3 py-2"><span className="text-12 text-slate-500">{x.date}</span><p className="text-13 text-slate-700 line-clamp-3">{x.text}</p></li>)}</ul>
              </div>
            )}
          </div>
        )}

        {tab === 'reviews' && (
          <div className="mt-4">
            {!reviews.data ? (reviews.error ? <div className="text-13 text-red-600">{reviews.error.message}</div> : <SkList rows={3} />) : (
              <>
                <div className="flex items-center gap-4 pb-3 border-b border-slate-100">
                  <div className="text-34 leading-none text-slate-900">{rating || '–'}</div>
                  <div><div className="text-amber-400 tracking-tight">{stars(rating)}</div><div className="text-12 text-slate-500">{count} reviews</div></div>
                </div>
                {shownReviews.length === 0 && <p className="text-13 text-slate-400 py-4">No reviews yet. Ask happy customers to leave one.</p>}
                <ul className="divide-y divide-slate-100">
                  {shownReviews.slice(0, 5).map(r => (
                    <li key={r.id} className="py-3">
                      <div className="flex items-center gap-2"><span className="w-7 h-7 rounded-full bg-indigo-100 text-indigo-700 text-12 font-semibold flex items-center justify-center">{(r.author || '?').charAt(0).toUpperCase()}</span><span className="text-13 font-medium text-slate-800">{r.author || 'Google user'}</span></div>
                      <div className="mt-1 text-12 text-slate-500"><span className="text-amber-400 tracking-tight">{stars(r.rating)}</span> {r.when || (r.review_at ? new Date(r.review_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }) : r.review_date ? fmtDate(r.review_date) : '')}</div>
                      {r.body && <p className="text-13 text-slate-600 mt-1 line-clamp-4">{r.body}</p>}
                      {r.reply_text && <div className="mt-2 ml-3 pl-3 border-l-2 border-slate-200 text-12.5 text-slate-600"><span className="font-medium text-slate-700">Response from the owner</span><p className="mt-0.5 line-clamp-3">{r.reply_text}</p></div>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
        )}

        {tab === 'photos' && (
          <div className="mt-4">
            {live.loading && !live.data ? <SkList rows={2} /> : gallery.length === 0
              ? <p className="text-13 text-slate-400 py-4">No photos yet. Add some in Photos &amp; Media so customers can see the place and the work.</p>
              : <div className="grid grid-cols-3 gap-1.5">{gallery.slice(0, 9).map((m, i) => <a key={m.url + i} href={m.url} target="_blank" rel="noreferrer" className={`overflow-hidden rounded-lg bg-slate-100 ${i === 0 ? 'col-span-2 row-span-2' : ''}`}><img src={m.url} alt="" className="w-full h-full aspect-square object-cover hover:scale-105 transition-transform" loading="lazy" /></a>)}</div>}
            {(g?.photos || m?.reputation?.photos) ? <p className="text-12 text-slate-500 mt-2">{g?.photos || m.reputation.photos} photos on the Google listing{m?.maps_url ? <> · <a href={m.maps_url} target="_blank" rel="noreferrer" className="text-blue-700 hover:underline">see them on Maps</a></> : null}</p> : null}
          </div>
        )}

        {tab === 'about' && (
          <div className="mt-4 space-y-5">
            <div>
              <div className="text-14 font-medium text-slate-900 mb-1">From the business</div>
              <p className="text-13 text-slate-600 leading-relaxed whitespace-pre-line">{description || <span className="text-slate-400">No description yet.</span>}</p>
            </div>
            {services.length > 0 && <div><div className="text-14 font-medium text-slate-900 mb-1.5">Services</div>{services.map((s, i) => <div key={i} className="py-1.5 border-b border-slate-100 last:border-0"><div className="flex justify-between gap-3 text-13 text-slate-800"><span>{s.name}</span><span className="text-slate-500 shrink-0">{s.price}</span></div>{s.description && <div className="text-12 text-slate-500">{s.description}</div>}</div>)}</div>}
            {attrs.length > 0 && <div><div className="text-14 font-medium text-slate-900 mb-1.5">Highlights</div><div className="flex flex-wrap gap-1.5">{attrs.map(a => <span key={a} className="text-12 text-slate-600 ring-1 ring-slate-200 rounded-full px-2.5 py-0.5">{a}</span>)}</div></div>}
            {also.length > 0 && <div><div className="text-14 font-medium text-slate-900 mb-1.5">Also listed as</div><div className="text-13 text-slate-600">{also.join(', ')}</div></div>}
            {(g?.topics || []).length > 0 && <div><div className="text-14 font-medium text-slate-900 mb-1.5">Customers often mention</div><div className="flex flex-wrap gap-1.5">{g.topics.slice(0, 10).map(t => <span key={t.topic} className="text-12 text-slate-600 ring-1 ring-slate-200 rounded-full px-2.5 py-0.5">{t.topic} · {t.mentions}</span>)}</div></div>}
          </div>
        )}
        {usedPub && <p className="text-11.5 text-slate-400 mt-4 pt-3 border-t border-slate-100">Details you have not saved yet are shown from the public Google listing.</p>}
      </div>
    </div>
  );
}

/** A picture uploaded to this server is saved with its public address (the tunnel Google reaches it by). When that address is down or unknown to this browser the picture does not load, so it is shown from this server's own address instead. */
const localPic = (u) => { const m = String(u || '').match(/\/public\/gbp-post-image\/.*$/); return m ? `${SEO_API}${m[0]}` : u; };
const cleanTag = (t) => { const s = String(t).replace(/[^\p{L}\p{N}_]/gu, ''); return s ? `#${s}` : ''; };
const dayStr = (offset = 0) => { const d = new Date(); d.setDate(d.getDate() + offset); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const shortDay = (iso) => (iso ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
/** What is wrong with an Offer or Event, checked before it is sent: the same rules the server and Google apply. */
/** When a new post goes live: one of three fixed choices. Only "schedule" has a time, and the post goes live at that time and not before. */
const TIMING = [['draft', 'Save as draft', 'Kept here, nothing is sent. Share it or schedule it later.'], ['now', 'Post now', 'Goes live on Google at once.'], ['schedule', 'Schedule', 'Goes live at the date and time you choose, and not before.']];
const tomorrow9 = () => ({ date: dayStr(1), time: '09:00' });
const whenOf = (e) => (e.sched_date && e.sched_time ? new Date(`${e.sched_date}T${e.sched_time}`) : null);
const timingProblem = (e, linked) => {
  if (e.timing === 'draft') return '';
  if (!linked) return 'Link the Google Business Profile first: a post cannot be shared or scheduled without it.';
  if (e.timing === 'now') return '';
  const w = whenOf(e);
  if (!w || Number.isNaN(w.getTime())) return 'Choose the date and time it should go live.';
  if (w.getTime() < Date.now() + 5 * 60000) return 'Choose a time at least 5 minutes from now, or use Post now.';
  return '';
};
const postProblem = (e) => {
  if (e.post_type === 'Update') return '';
  const kind = e.post_type === 'Event' ? 'event' : 'offer';
  if (!e.title.trim()) return `Give the ${kind} a title.`;
  if (e.post_type === 'Event' && !(e.starts_on && e.ends_on)) return 'An event needs a start date and an end date.';
  if (e.starts_on && e.ends_on && e.ends_on < e.starts_on) return 'The end date cannot be before the start date.';
  if (e.ends_on && e.ends_on < dayStr()) return 'The end date is already in the past.';
  if (e.post_type === 'Event' && e.starts_on && e.starts_on === e.ends_on && e.start_time && e.end_time && e.end_time <= e.start_time) return 'On a one-day event the end time must be after the start time.';
  if (e.redeem_url && !/^https?:\/\/[^\s/]+\.[^\s]+$/i.test(e.redeem_url.trim())) return 'The redeem link must start with https://';
  return '';
};
/** The request body for a new post: only the details that belong to its type. */
const cleanPost = (e) => {
  const offer = e.post_type === 'Offer', event = e.post_type === 'Event';
  return {
    post_type: e.post_type, title: e.title.trim() || null, body: postText(e), cta_type: e.cta_type, cta_url: e.cta_type === 'CALL' ? null : e.cta_url || null, image_url: e.image_url || null,
    scheduled_for: e.timing === 'schedule' && whenOf(e) ? whenOf(e).toISOString() : null, // the exact moment, with its time zone: the server sends it then
    starts_on: (offer || event) && e.starts_on ? e.starts_on : null, ends_on: (offer || event) && e.ends_on ? e.ends_on : null,
    start_time: event && e.start_time ? e.start_time : null, end_time: event && e.end_time ? e.end_time : null,
    coupon_code: offer && e.coupon_code.trim() ? e.coupon_code.trim() : null, redeem_url: offer && e.redeem_url.trim() ? e.redeem_url.trim() : null, terms: offer && e.terms.trim() ? e.terms.trim() : null
  };
};
const postText = (e) => `${e.body.trim()}${e.tags?.length ? `\n\n${e.tags.join(' ')}` : ''}`;

/** The New post form: picture, text and hashtags on the left, how the post will look on Google on the right. */
function PostEditor({ b, edit, setEdit, toast, error }) {
  const [view, setView] = useState('mobile');
  const linked = isLinked(b);
  const live = useApi(linked ? `/businesses/${b.id}/gbp/live` : null);
  const photos = (live.data?.live?.media || []).filter(m => m.type !== 'VIDEO' && m.url).slice(0, 12);
  const [busy, , run] = useAction();
  const [tag, setTag] = useState('');
  const [topic, setTopic] = useState(() => (new URLSearchParams(window.location.search).get('topic') || '').slice(0, 200)); // a keyword from My Keywords
  const [pick, setPick] = useState(false);
  const [broken, setBroken] = useState(false);
  const fileRef = useRef(null);
  const [card, setCard] = useState(null);   // the picture made from the post's words, shown before it is used: { image_base64, style, styles }
  const set = (patch) => setEdit(e => ({ ...e, ...patch }));
  const total = postText(edit).length;
  const addTags = (raw) => { const add = String(raw).split(/[\s,]+/).map(cleanTag).filter(Boolean); if (add.length) set({ tags: [...new Set([...(edit.tags || []), ...add])].slice(0, 10) }); setTag(''); };
  const upload = (file) => file && run('up', async () => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP photo.');
    if (file.size > 25 * 1024 * 1024) throw new Error('Photos must be under 25 MB.');
    // Kept for this post only: it is not added to the profile's Photos.
    const r = await api(`/businesses/${b.id}/gbp/post-picture`, { method: 'POST', body: { data_base64: await readBase64(file), name: file.name } });
    setBroken(false); set({ image_url: r.url }); toast('Picture attached to this post'); autoWrite({ image_url: r.url });
  });
  // Every press makes a different design: the colours and the layout change unless one was picked (never the one just shown).
  const makeCard = (style, ai = false, layout = null, text = null) => run(ai ? 'cardai' : 'card', async () => {
    const r = await api(`/businesses/${b.id}/posts/image`, {
      method: 'POST', body: {
        layout, avoid_layout: card?.layout || null, avoid_style: card?.style || null,
        title: (text ? text.title : edit.title) || null, body: text ? text.body : edit.body, post_type: edit.post_type, style: style || null, coupon_code: edit.coupon_code || null,
        starts_on: edit.starts_on || null, ends_on: edit.ends_on || null, start_time: edit.start_time || null, ai_photo: ai
      }, timeout: 150000
    });
    setCard(r);
  });
  // Topic first: the AI writes the heading, text and hashtags for the topic, then designs a picture for it.
  const fromTopic = () => run('topic', async () => {
    const r = await api(`/businesses/${b.id}/posts/compose`, { method: 'POST', timeout: 90000, body: { topic, post_type: edit.post_type, title: '', image_url: '' } });
    set({ body: r.body, tags: r.hashtags, ...(r.title ? { title: r.title } : {}) });
    const text = { title: r.title || '', body: r.body };
    let pic;
    try { pic = await api(`/businesses/${b.id}/posts/image`, { method: 'POST', timeout: 150000, body: { title: text.title || null, body: text.body, post_type: edit.post_type, ai_photo: true, avoid_layout: card?.layout || null, avoid_style: card?.style || null } }); }
    catch { pic = await api(`/businesses/${b.id}/posts/image`, { method: 'POST', timeout: 60000, body: { title: text.title || null, body: text.body, post_type: edit.post_type, avoid_layout: card?.layout || null, avoid_style: card?.style || null } }); }
    setCard(pic);
    toast('Post and picture ready: read the text, then press "Use this picture"');
  });
  // A live post keeps the address it was written with: rewrite its text from the business's current details and draw a new picture, then attach it.
  const refreshLive = () => run('refresh', async () => {
    const r = await api(`/businesses/${b.id}/posts/compose`, { method: 'POST', timeout: 90000, body: { topic: `Rewrite this post, keeping its subject: ${edit.body.slice(0, 260)}`, post_type: edit.post_type, title: edit.title || '', image_url: '' } });
    const text = { title: r.title || edit.title || '', body: r.body };
    let pic;
    try { pic = await api(`/businesses/${b.id}/posts/image`, { method: 'POST', timeout: 150000, body: { title: text.title || null, body: text.body, post_type: edit.post_type, avoid_layout: null, avoid_style: null } }); } catch { pic = null; }
    let url = edit.image_url;
    if (pic) { const up = await api(`/businesses/${b.id}/gbp/post-picture`, { method: 'POST', body: { data_base64: pic.image_base64 } }); url = up.url; setBroken(false); }
    set({ body: r.body, tags: r.hashtags, ...(r.title ? { title: r.title } : {}), image_url: url, ...(pic ? { timing: 'now' } : {}) });
    toast(pic ? 'Text and picture rewritten with the current address. Google cannot swap a live post\'s picture, so "Repost now" is selected: read them, then save' : 'Text rewritten, but the new picture could not be drawn: try again');
  });
  const useCard = () => card && run('up', async () => {
    const r = await api(`/businesses/${b.id}/gbp/post-picture`, { method: 'POST', body: { data_base64: card.image_base64 } });
    setBroken(false); set({ image_url: r.url }); setCard(null); toast('Picture attached to this post');
  });
  // The heading, the picture and the topic the person already gave steer the text; with a picture and no heading, the heading is written too.
  const compose = (tagsOnly, over = {}) => run('ai', async () => {
    const image = over.image_url !== undefined ? over.image_url : edit.image_url;
    const title = over.title !== undefined ? over.title : edit.title;
    const r = await api(`/businesses/${b.id}/posts/compose`, { method: 'POST', timeout: 90000, body: { topic: tagsOnly ? (edit.body || topic).slice(0, 300) : topic, post_type: edit.post_type, title: tagsOnly ? '' : title || '', image_url: tagsOnly ? '' : image || '' } });
    set(tagsOnly ? { tags: r.hashtags } : { body: r.body, tags: r.hashtags, ...(r.title ? { title: r.title } : {}) });
    toast(tagsOnly ? 'Hashtags suggested' : r.used_picture ? 'Heading and text written from your picture: read them and change anything you like' : 'AI draft ready: read it and change anything you like');
  });
  // Choosing a picture, or typing a heading, writes the rest straight away when the text is still empty: never over text the person wrote.
  const autoWrite = (over) => { if (!edit.body.trim()) compose(false, over); };
  const [over, setOver] = useState(false);
  const dropped = (e) => { e.preventDefault(); setOver(false); const f = [...(e.dataTransfer?.files || [])].find(x => x.type.startsWith('image/')); if (f) upload(f); };
  const pasted = (e) => { const f = [...(e.clipboardData?.files || [])].find(x => x.type.startsWith('image/')); if (f) { e.preventDefault(); upload(f); } };
  const img = edit.image_url && !broken ? edit.image_url : null;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-6">
      <div className="space-y-5 min-w-0">
        {edit.live && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-amber-50 ring-1 ring-amber-200 p-3">
            {edit.image_url ? <img src={localPic(edit.image_url)} alt="" referrerPolicy="no-referrer" className="w-16 h-16 rounded-md object-cover bg-slate-100" /> : null}
            <div className="min-w-0 flex-1 text-12.5 text-amber-900"><b>Editing a live post.</b> Choose below whether to update it in place, repost it now, or schedule the updated post. You can rewrite the text and replace the picture (press <b>Replace picture</b>, then upload one, draw one from the post or pick a profile photo). The post type and publish time cannot change on a live post. If your address or details changed since it was written, press <b>Refresh with current address</b>.</div>
            <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'refresh'} onClick={refreshLive}>Refresh with current address</Button>
          </div>)}
        <div className="rounded-xl bg-gradient-to-r from-indigo-50 to-violet-50 ring-1 ring-indigo-100 p-4">
          <div className="text-13 font-semibold text-slate-800 flex items-center gap-1.5"><Sparkles size={14} className="text-indigo-600" />Start from a topic</div>
          <p className="text-12 text-slate-500 mt-0.5 mb-2.5">Give a topic. The AI writes the post for it and designs a picture, with a different layout and colours every time.</p>
          <div className="flex flex-wrap gap-2">
            <input className={`${inputCls} flex-1 min-w-[220px]`} value={topic} onChange={e => setTopic(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && topic.trim()) fromTopic(); }} placeholder="e.g. bridal makeup for the wedding season" />
            <Button variant="ai" icon={Sparkles} busy={busy === 'topic'} disabled={!topic.trim()} onClick={fromTopic}>Create post and picture</Button>
          </div>
        </div>
        <div style={edit.live ? { display: 'none' } : undefined} className="flex gap-1 p-1 bg-slate-100 rounded-lg w-fit">{['Update', 'Offer', 'Event'].map(t => <button key={t} type="button" onClick={() => set({ post_type: t })} className={`h-8 px-4 text-13 rounded-md cursor-pointer font-medium ${edit.post_type === t ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>{t === 'Update' ? 'What’s new' : t}</button>)}</div>

        <section>
          <div className="text-13 font-semibold text-slate-800 mb-2">1 · Picture <span className="font-normal text-12 text-slate-500">Needed to post or schedule; a draft can wait. 1200 × 900 px is Google's recommended size.</span></div>
          {img ? (
            <div className="flex items-center gap-3 p-2 rounded-lg ring-1 ring-slate-200">
              <img src={localPic(img)} alt="" referrerPolicy="no-referrer" className="w-20 h-20 rounded-md object-cover bg-slate-100" onError={() => setBroken(true)} />
              <div className="flex-1 min-w-0 text-12 text-slate-500 truncate">{edit.image_url}</div>
              <Button size="sm" onClick={() => set({ image_url: '' })}>{edit.live ? 'Replace picture' : 'Remove'}</Button>
            </div>
          ) : (
            <div onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={dropped} onPaste={pasted} className={`rounded-lg border border-dashed p-4 transition-colors ${over ? 'border-indigo-500 bg-indigo-50' : 'border-slate-300'}`}>
              <p className="mb-2 text-12.5 text-slate-600">{over ? 'Drop the picture here' : 'Drag a picture here, paste one (Ctrl+V), or choose one below.'}</p>
              {broken && edit.image_url && <div className="text-12 text-red-600 mb-2">That picture could not be loaded. Use a public JPG or PNG link, or upload one.</div>}
              <div className="flex flex-wrap items-center gap-2">
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => { upload(e.target.files?.[0]); e.target.value = ''; }} />
                <Button icon={Upload} busy={busy === 'up'} onClick={() => fileRef.current?.click()}>Upload photo</Button>
                {linked && <Button icon={ImageIcon} onClick={() => setPick(v => !v)}>{pick ? 'Hide profile photos' : 'Profile photos'}</Button>}
                <input className={`${inputCls} flex-1 min-w-[180px]`} placeholder="or paste a public image link (https://…)" value={broken ? '' : edit.image_url || ''} onChange={e => { setBroken(false); set({ image_url: e.target.value.trim() }); }} onBlur={e => { const u = e.target.value.trim(); if (/^https?:\/\//i.test(u)) autoWrite({ image_url: u }); }} />
              </div>

              {pick && (photos.length === 0 ? <p className="text-12 text-slate-400 mt-3">No photos on the profile yet.</p> : (
                <div className="grid grid-cols-4 sm:grid-cols-6 gap-1.5 mt-3">{photos.map(m => <button key={m.id} type="button" onClick={() => { setBroken(false); set({ image_url: m.url }); setPick(false); autoWrite({ image_url: m.url }); }} className="aspect-square rounded-md overflow-hidden ring-1 ring-slate-200 hover:ring-2 hover:ring-indigo-400 cursor-pointer"><img src={m.thumb || m.url} alt="" className="w-full h-full object-cover" loading="lazy" /></button>)}</div>
              ))}
              <p className="text-11.5 text-slate-400 mt-2">Best: a clear JPG, PNG or WebP, 1200 × 900 px or larger, no phone numbers or links on it.</p>
              <div className="mt-3 pt-3 border-t border-slate-200">
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="ai" icon={Sparkles} busy={busy === 'card'} disabled={!edit.body.trim() && !edit.title.trim()} title={edit.body.trim() || edit.title.trim() ? '' : 'Write the post first: the picture is made from its words'} onClick={() => makeCard(null, Boolean(card?.ai_photo))}>{card ? 'Another design' : 'Create a picture from this post'}</Button>
                  <Button icon={Sparkles} busy={busy === 'cardai'} disabled={!edit.body.trim() && !edit.title.trim()} title="NVIDIA draws a photo for this post; the headline is printed on it" onClick={() => makeCard(null, true)}>{card?.ai_photo ? 'Draw another photo' : 'Draw a photo with AI'}</Button>
                  <span className="text-12 text-slate-500">A 1200 × 900 card with the post's headline and your business name. Nothing is added that the post does not say. "Draw a photo with AI" adds a photo drawn by NVIDIA behind the words (takes up to a minute).</span>
                </div>
                {card && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,340px)_1fr]">
                    <img src={`data:image/jpeg;base64,${card.image_base64}`} alt="Picture made from the post" className="w-full aspect-[4/3] rounded-lg ring-1 ring-slate-200" />
                    <div className="space-y-2">
                      <div className="text-12 font-semibold text-slate-600">Layout</div>
                      <div className="flex flex-wrap gap-1.5">{(card.ai_photo ? ['left', 'right', 'bottom', 'split', 'center'] : ['left', 'center']).map(l => <button key={l} type="button" onClick={() => makeCard(card.ai_photo ? null : card.style, card.ai_photo, l)} aria-pressed={card.layout === l} className={`h-8 px-3 rounded-full text-12 capitalize cursor-pointer ring-1 ring-inset ${card.layout === l ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l === 'left' ? 'Text left' : l === 'right' ? 'Text right' : l === 'bottom' ? 'Text below' : l === 'split' ? 'Split' : 'Centred'}</button>)}</div>
                      {!card.ai_photo && <div className="text-12 font-semibold text-slate-600">Colours</div>}
                      {card.ai_photo && <div className="text-12 text-slate-600">A photo drawn by AI. It is not a photo of your real studio, so check it fits before you use it.</div>}
                      <div className="flex flex-wrap gap-1.5">{!card.ai_photo && card.styles.map(st => <button key={st} type="button" onClick={() => makeCard(st, false, card.layout)} aria-pressed={card.style === st} className={`h-8 px-3 rounded-full text-12 capitalize cursor-pointer ring-1 ring-inset ${card.style === st ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{st}</button>)}</div>
                      <div className="text-11.5 text-slate-500">{card.width} × {card.height} px · JPG · {Math.round(card.size / 1024)} KB</div>
                      <div className="flex gap-2 pt-1"><Button variant="primary" icon={Upload} busy={busy === 'up'} onClick={useCard}>Use this picture</Button><Button onClick={() => setCard(null)}>Discard</Button></div>

                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-13 font-semibold text-slate-800">2 · Description</div>
            <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'ai'} onClick={() => compose(false)}>Write with AI</Button>
          </div>
          <Field label={edit.post_type === 'Update' ? 'Heading (optional: written for you from the picture, and used on a picture made from the post)' : `Title (required for an ${edit.post_type.toLowerCase()})`}><input className={inputCls} value={edit.title} onChange={e => set({ title: e.target.value.slice(0, 58) })} onBlur={e => { if (e.target.value.trim()) autoWrite({ title: e.target.value.trim() }); }} placeholder={edit.post_type === 'Offer' ? 'e.g. 20% off this weekend' : edit.post_type === 'Event' ? 'e.g. Open day' : 'e.g. Wedding season is here'} /></Field>
          <textarea rows={7} className={areaCls} value={edit.body} onChange={e => set({ body: e.target.value.slice(0, 1400) })} placeholder="Tell customers what is new, what you offer, and what to do next." aria-label="Post description" />
          <p className="text-11.5 text-slate-400">No phone numbers or links in the text: the button below carries the link.</p>
        </section>

        <section>
          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="text-13 font-semibold text-slate-800">3 · Hashtags</div>
            <Button size="sm" icon={Sparkles} busy={busy === 'ai'} onClick={() => compose(true)}>Suggest hashtags</Button>
          </div>
          <div className="flex flex-wrap gap-1.5 items-center rounded-lg ring-1 ring-slate-200 p-2 focus-within:ring-2 focus-within:ring-indigo-300">
            {(edit.tags || []).map(t => <span key={t} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-50 text-12 text-indigo-700">{t}<button type="button" onClick={() => set({ tags: edit.tags.filter(x => x !== t) })} className="text-indigo-300 hover:text-red-600 cursor-pointer" aria-label={`Remove ${t}`}>×</button></span>)}
            <input className="flex-1 min-w-[140px] h-7 text-13 outline-none bg-transparent" value={tag} placeholder={(edit.tags || []).length ? 'Add another…' : 'Type a hashtag and press Enter'} onChange={e => setTag(e.target.value)}
              onKeyDown={e => { if (['Enter', ',', ' '].includes(e.key) && tag.trim()) { e.preventDefault(); addTags(tag); } else if (e.key === 'Backspace' && !tag && (edit.tags || []).length) set({ tags: edit.tags.slice(0, -1) }); }} onBlur={() => tag.trim() && addTags(tag)} />
          </div>
          <p className="text-11.5 text-slate-400 mt-1">3 to 8 tags is plenty. They are added to the end of the post.</p>
        </section>

        <section className="space-y-3">
          <div className="text-13 font-semibold text-slate-800">4 · Button and timing</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Button"><Select className={inputCls} value={edit.cta_type} onChange={e => set({ cta_type: e.target.value })}>{Object.entries(CTA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          </div>
          <div style={edit.live ? { display: 'none' } : undefined}>
            <div className="text-12.5 font-semibold text-slate-700 mb-1.5">When should it go live?</div>
            <div role="radiogroup" aria-label="When it goes live" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {TIMING.map(([id, label, hint]) => {
                const off = id !== 'draft' && !linked;
                return (
                  <button key={id} type="button" role="radio" aria-checked={edit.timing === id} disabled={off} onClick={() => set({ timing: id })} title={off ? 'Link the Google Business Profile first' : undefined}
                    className={`text-left rounded-lg px-3 py-2.5 ring-1 ring-inset cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${edit.timing === id ? 'bg-indigo-50 ring-indigo-400' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
                    <span className={`block text-13 font-semibold ${edit.timing === id ? 'text-indigo-900' : 'text-slate-900'}`}>{label}</span>
                    <span className="block text-11.5 text-slate-500 mt-0.5 leading-snug">{hint}</span>
                  </button>);
              })}
            </div>
            {edit.timing === 'schedule' && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                <Field label="Date"><input type="date" className={inputCls} min={dayStr()} max={dayStr(180)} value={edit.sched_date} onChange={e => set({ sched_date: e.target.value })} /></Field>
                <Field label="Time"><input type="time" className={inputCls} value={edit.sched_time} onChange={e => set({ sched_time: e.target.value })} /></Field>
                <p className="sm:col-span-2 text-11.5 text-slate-500">In your device's time ({Intl.DateTimeFormat().resolvedOptions().timeZone}). It is sent by the scheduler within a minute of this time, and never earlier.{timingProblem(edit, linked) && <span className="block text-red-600 mt-1">{timingProblem(edit, linked)}</span>}</p>
              </div>)}
          </div>
          {edit.live && (
            <div>
              <div className="text-12.5 font-semibold text-slate-700 mb-1.5">After you save</div>
              <div role="radiogroup" aria-label="What to do with the live post" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[['draft', 'Update this post', 'Changes the text and button in place. A new picture cannot be swapped this way: it is reposted.'], ['now', 'Repost now', 'Publishes the updated post as a new post and takes the old one down.'], ['schedule', 'Schedule it', 'Takes the old one down and publishes the updated post at the time you choose.']].map(([id, label, hint]) => (
                  <button key={id} type="button" role="radio" aria-checked={edit.timing === id} onClick={() => set({ timing: id })}
                    className={`text-left rounded-lg px-3 py-2.5 ring-1 ring-inset cursor-pointer ${edit.timing === id ? 'bg-indigo-50 ring-indigo-400' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
                    <span className={`block text-13 font-semibold ${edit.timing === id ? 'text-indigo-900' : 'text-slate-900'}`}>{label}</span>
                    <span className="block text-11.5 text-slate-500 mt-0.5 leading-snug">{hint}</span>
                  </button>))}
              </div>
              {edit.timing === 'schedule' && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                  <Field label="Date"><input type="date" className={inputCls} min={dayStr()} max={dayStr(180)} value={edit.sched_date} onChange={e => set({ sched_date: e.target.value })} /></Field>
                  <Field label="Time"><input type="time" className={inputCls} value={edit.sched_time} onChange={e => set({ sched_time: e.target.value })} /></Field>
                  <p className="sm:col-span-2 text-11.5 text-slate-500">The current live post is taken down when you save; the updated one goes live at this time ({Intl.DateTimeFormat().resolvedOptions().timeZone}).{timingProblem(edit, linked) ? ` ${timingProblem(edit, linked)}` : ''}</p>
                </div>)}
              {edit.timing === 'now' && <p className="mt-2 text-11.5 text-slate-500">Use this if Google will not accept a change to the live post: the updated post is published first, then the old one is deleted. The old post's likes and views are not carried over.</p>}
            </div>)}
          {edit.cta_type !== 'CALL' && <Field label="Button link"><input className={inputCls} value={edit.cta_url} onChange={e => set({ cta_url: e.target.value })} placeholder="https://" /></Field>}
        </section>

        {edit.post_type !== 'Update' && (
          <section className="space-y-3 rounded-lg ring-1 ring-slate-200 p-4">
            <div className="text-13 font-semibold text-slate-800">{edit.post_type === 'Event' ? 'When the event happens' : 'How long the offer runs'}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={edit.post_type === 'Event' ? 'Starts on' : 'Starts on (optional)'}><input type="date" className={inputCls} min={dayStr()} max={dayStr(365)} value={edit.starts_on} onChange={e => set({ starts_on: e.target.value, ends_on: edit.ends_on && edit.ends_on < e.target.value ? e.target.value : edit.ends_on })} /></Field>
              <Field label={edit.post_type === 'Event' ? 'Ends on' : 'Ends on (optional)'}><input type="date" className={inputCls} min={edit.starts_on || dayStr()} max={dayStr(365)} value={edit.ends_on} onChange={e => set({ ends_on: e.target.value })} /></Field>
              {edit.post_type === 'Event' && <>
                <Field label="Start time (optional)"><input type="time" className={inputCls} value={edit.start_time} onChange={e => set({ start_time: e.target.value })} /></Field>
                <Field label="End time (optional)"><input type="time" className={inputCls} value={edit.end_time} onChange={e => set({ end_time: e.target.value })} /></Field>
              </>}
            </div>
            {edit.post_type === 'Offer' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Coupon code (optional)"><input className={inputCls} value={edit.coupon_code} maxLength={60} onChange={e => set({ coupon_code: e.target.value })} placeholder="e.g. WEEKEND20" /></Field>
                <Field label="Redeem online link (optional)"><input className={inputCls} value={edit.redeem_url} onChange={e => set({ redeem_url: e.target.value })} placeholder="https://" /></Field>
                <div className="sm:col-span-2"><Field label="Terms and conditions (optional)"><input className={inputCls} value={edit.terms} maxLength={500} onChange={e => set({ terms: e.target.value })} placeholder="e.g. One per customer. Not valid with other offers." /></Field></div>
              </div>
            )}
            {edit.post_type === 'Offer' && !edit.starts_on && !edit.ends_on && <p className="text-11.5 text-slate-400">With no dates the offer runs for 7 days from today.</p>}
            {postProblem(edit) && <p className="text-12.5 text-red-600">{postProblem(edit)}</p>}
          </section>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>

      <aside className="lg:sticky lg:top-0 self-start space-y-2">
        {!edit.image_url && <div className="text-12 text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">This post has no picture yet. You can save it as a draft, but add one (or create one from the post) before you post it or schedule it.</div>}
        <div className="flex items-center justify-between gap-2">
          <div className="text-12 font-semibold uppercase tracking-wide text-slate-400">How it will look on Google</div>
          <div role="group" aria-label="Preview size" className="inline-flex rounded-lg bg-slate-100 p-0.5">
            {[['mobile', 'Mobile', Smartphone], ['desktop', 'Desktop', Monitor]].map(([id, label, I]) => (
              <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)} className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-12 font-semibold cursor-pointer ${view === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}><I size={13} />{label}</button>))}
          </div>
        </div>
        <div className={`bg-white rounded-2xl ring-1 ring-slate-200 shadow-sm overflow-hidden mx-auto w-full ${view === 'mobile' ? 'max-w-[340px]' : 'max-w-none'}`}>
          <div className="flex items-center gap-2.5 p-3"><BusinessAvatar name={b.name} src={b.logo} size="w-9 h-9" /><div className="min-w-0"><div className="text-13 font-medium text-slate-900 truncate">{b.name}</div><div className="text-11.5 text-slate-500">Just now · {edit.post_type === 'Update' ? 'Update' : edit.post_type}</div></div></div>
          {img ? <img src={localPic(img)} alt="" referrerPolicy="no-referrer" className="w-full aspect-[4/3] object-cover bg-slate-100" onError={() => setBroken(true)} /> : <div className="w-full aspect-[4/3] bg-gradient-to-br from-sky-100 to-emerald-100 flex flex-col items-center justify-center gap-1 text-slate-400"><ImageIcon size={28} /><span className="text-12">Add a picture</span></div>}
          <div className="p-3.5">
            {edit.title && edit.post_type !== 'Update' && <div className="text-14 font-medium text-slate-900 mb-1">{edit.title}</div>}
            {edit.post_type !== 'Update' && (edit.starts_on || edit.ends_on) && <div className="text-12.5 text-slate-500 mb-1.5">{shortDay(edit.starts_on)}{edit.start_time && edit.post_type === 'Event' ? `, ${edit.start_time}` : ''}{edit.ends_on && edit.ends_on !== edit.starts_on ? ` – ${shortDay(edit.ends_on)}` : ''}{edit.end_time && edit.post_type === 'Event' ? `${edit.ends_on && edit.ends_on !== edit.starts_on ? ', ' : ' – '}${edit.end_time}` : ''}</div>}
            <p className="text-13 text-slate-700 whitespace-pre-line break-words">{edit.body || <span className="text-slate-400">Your description appears here.</span>}</p>
            {(edit.tags || []).length > 0 && <p className="text-13 text-blue-700 mt-2 break-words">{edit.tags.join(' ')}</p>}
            {edit.post_type === 'Offer' && edit.coupon_code.trim() && <div className="mt-3 inline-block rounded-lg border border-dashed border-slate-300 bg-slate-50 px-3 py-1.5 text-12.5"><span className="text-slate-500">Use code </span><span className="font-mono font-semibold text-slate-900">{edit.coupon_code.trim()}</span></div>}
            {edit.post_type === 'Offer' && edit.terms.trim() && <p className="text-11.5 text-slate-400 mt-2">{edit.terms.trim()}</p>}
            {edit.cta_type && <div className="mt-3 flex flex-wrap gap-2"><span className="inline-flex h-8 px-4 items-center rounded-full ring-1 ring-slate-300 text-13 font-medium text-blue-700">{CTA[edit.cta_type]}</span>{edit.post_type === 'Offer' && edit.redeem_url.trim() && <span className="inline-flex h-8 px-4 items-center rounded-full bg-blue-600 text-13 font-medium text-white">Redeem online</span>}</div>}
          </div>
        </div>
        <div className={`text-12  tabular-nums ${total > 1500 ? 'text-red-600' : 'text-slate-400'}`}>{total}/1500 characters</div>
      </aside>
    </div>
  );
}

/** Clicks are counted from the campaign tag on the button link: a post published before the tag existed has no count. */
const TAGGED_FROM = '2026-11-23';
const POST_LOOK = { live: ['#10b981', 'bg-emerald-50/50 hover:bg-emerald-50', 'Live'], scheduled: ['#6366f1', 'bg-indigo-50/50 hover:bg-indigo-50', 'Scheduled'], draft: ['#f59e0b', 'bg-amber-50/40 hover:bg-amber-50', 'Drafts'], failed: ['#ef4444', 'bg-rose-50/60 hover:bg-rose-50', 'Failed'] };
const headingOf = (p) => (p.title || String(p.body || p.summary || '').split(/[\n.!?]/)[0]).trim().slice(0, 80) || 'Post';

function PostsTab({ b, toast }) {
  const posts = useApi(`/businesses/${b.id}/posts`);
  const linkedProfile = isLinked(b);
  const live = useApi(linkedProfile ? `/businesses/${b.id}/gbp/live` : null);
  const clicks = useApi(linkedProfile ? `/businesses/${b.id}/posts/clicks` : null);
  const [liveEdit, setLiveEdit] = useState(null);
  const [preview, setPreview] = useState(null); // a row of the table being previewed
  const [pView, setPView] = useState('mobile');
  const auto = useApi(`/businesses/${b.id}/autopilot`); // the drafts the software prepared (and the ones approved for a time): each is a row of the table, edited in a window
  const [review, setReview] = useState(null);
  const taskOf = useMemo(() => Object.fromEntries([...(auto.data?.inbox || []), ...(auto.data?.scheduled || [])].filter(i => i.kind === 'gbp_post' && i.post_id != null).map(i => [String(i.post_id), i])), [auto.data]);
  const [edit, setEdit] = useState(null);
  const [busy, error, run, setError] = useAction();
  const openedFromKeyword = React.useRef(false);
  const open = () => { setError(''); setEdit({ post_type: 'Update', title: '', body: '', tags: [], image_url: '', cta_type: b.booking_url ? 'BOOK' : 'LEARN_MORE', cta_url: b.booking_url || b.website || '', timing: 'draft', sched_date: tomorrow9().date, sched_time: tomorrow9().time, starts_on: '', ends_on: '', start_time: '', end_time: '', coupon_code: '', redeem_url: '', terms: '' }); };
  const splitTags = (text) => { // the hashtags at the end of a live post become the hashtag chips again, so they can be changed and are saved with the post
    const m = String(text || '').match(/^([\s\S]*?)\s*((?:#[\p{L}\p{N}_]+\s*)+)$/u);
    return m ? { body: m[1].trim(), tags: [...new Set(m[2].trim().split(/\s+/))].slice(0, 10) } : { body: String(text || ''), tags: [] };
  };
  const editLive = (lp) => { setError(''); setEdit({ live: true, live_id: lp.id, live_image: lp.image || '', post_type: { OFFER: 'Offer', EVENT: 'Event' }[lp.type] || 'Update', title: lp.title || '', ...splitTags(lp.summary), image_url: lp.image || '', cta_type: lp.cta || '', cta_url: lp.cta_url || '', timing: 'draft', sched_date: tomorrow9().date, sched_time: tomorrow9().time, starts_on: lp.starts_on || '', ends_on: lp.ends_on || '', start_time: lp.start_time || '', end_time: lp.end_time || '', coupon_code: '', redeem_url: '', terms: '' }); };
  const editDraft = (l) => { setError(''); setEdit({ id: l.id, post_type: l.post_type || 'Update', title: l.title || '', body: l.body || '', tags: [], image_url: l.image_url || '', cta_type: l.cta_type || '', cta_url: l.cta_url || '', timing: 'draft', sched_date: tomorrow9().date, sched_time: tomorrow9().time, starts_on: l.starts_on || '', ends_on: l.ends_on || '', start_time: l.start_time || '', end_time: l.end_time || '', coupon_code: l.coupon_code || '', redeem_url: l.redeem_url || '', terms: l.terms || '' }); };
  useEffect(() => { if (!openedFromKeyword.current && new URLSearchParams(window.location.search).get('topic')) { openedFromKeyword.current = true; open(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => run('save', async () => {
    const picChanged = !!(edit.live && edit.image_url && edit.image_url !== edit.live_image);
    if (edit.live && picChanged && edit.timing === 'draft') edit.timing = 'now'; // Google will not swap the picture of a live post in place, so a new picture is always a repost
    if (edit.live && edit.timing !== 'draft') { // repost or reschedule: the updated post is made as a new post, and the old live one is taken down once the new one is safely queued or live
      const made = await api(`/businesses/${b.id}/posts`, { method: 'POST', body: cleanPost(edit) });
      if (edit.timing === 'now') await api(`/businesses/${b.id}/gbp/posts/${made.id}/publish`, { method: 'POST' });
      await api(`/businesses/${b.id}/gbp/live-post?name=${encodeURIComponent(edit.live_id)}`, { method: 'DELETE' });
      setEdit(null); live.reload(true); posts.reload(true);
      toast(edit.timing === 'now' ? 'Reposted: the updated post is live and the old one is removed' : `Scheduled: the old post is removed and the updated one goes live on Google on ${fmtDateTime(made.scheduled_for)}`);
      return;
    }
    if (edit.live) { // a post that is already live: the changes go straight to Google
      const dated = edit.post_type !== 'Update', ev = edit.post_type === 'Event';
      const body = { name: edit.live_id, summary: postText(edit).trim(), ...(edit.image_url && edit.image_url !== edit.live_image ? { image_url: edit.image_url } : {}), cta_type: edit.cta_type || null, cta_url: edit.cta_type && edit.cta_type !== 'CALL' ? (edit.cta_url || '').trim() : null };
      if (dated && (edit.starts_on || edit.ends_on)) Object.assign(body, { title: (edit.title || '').trim(), starts_on: edit.starts_on || null, ends_on: edit.ends_on || null, ...(ev ? { start_time: edit.start_time || null, end_time: edit.end_time || null } : {}) });
      const res = await api(`/businesses/${b.id}/gbp/live-post`, { method: 'PATCH', body });
      setEdit(null); live.reload(true);
      toast(res?.picture_error ? 'Text and button saved. Google refused the new picture for this live post, so the old one stays. To change the picture, delete the post and make a new one.' : 'Post updated on Google');
      return;
    }
    const mode = edit.timing;
    let made;
    if (edit.id) { // a draft being changed: save the new details, then post or schedule it if that was chosen
      const body = cleanPost(edit);
      made = await api(`/businesses/${b.id}/posts/${edit.id}`, { method: 'PUT', body });
      if (mode === 'schedule' && body.scheduled_for) made = await api(`/businesses/${b.id}/posts/${edit.id}/schedule`, { method: 'POST', body: { scheduled_for: body.scheduled_for } });
    } else made = await api(`/businesses/${b.id}/posts`, { method: 'POST', body: cleanPost(edit) }); // a scheduled one is accepted for its time here, the server sends it then
    if (mode === 'now') await api(`/businesses/${b.id}/gbp/posts/${made.id}/publish`, { method: 'POST' });
    setEdit(null); posts.reload(true);
    toast(edit.id && mode === 'draft' ? 'Draft updated' : mode === 'now' ? 'Shared on your Google Business Profile' : mode === 'schedule' ? `Scheduled: it goes live on Google on ${fmtDateTime(made.scheduled_for)}, and not before` : 'Draft saved: share it or schedule it from the list');
  });
  const publish = (id) => run(`p${id}`, async () => { await api(`/businesses/${b.id}/gbp/posts/${id}/publish`, { method: 'POST' }); posts.reload(true); toast('Published on your Google Business Profile'); });
  const [reschedule, setReschedule] = useState(null); // an existing post being given a time: { id, date, time }
  const unschedule = (id) => run(`u${id}`, async () => { await api(`/businesses/${b.id}/posts/${id}/unschedule`, { method: 'POST' }); posts.reload(true); toast('Taken back: it is a draft again and nothing will be sent'); });
  const setTime = () => run('sched', async () => {
    const w = new Date(`${reschedule.date}T${reschedule.time}`);
    const out = await api(`/businesses/${b.id}/posts/${reschedule.id}/schedule`, { method: 'POST', body: { scheduled_for: w.toISOString() } });
    setReschedule(null); posts.reload(true); toast(`Scheduled: it goes live on Google on ${fmtDateTime(out.scheduled_for)}, and not before`);
  });
  const [pics, setPics] = useState(null); // progress of "Create pictures for the drafts": { made, left, error }
  const draftPics = async (redo = false) => {
    setPics({ made: 0, left: null, error: '' });
    let made = 0;
    try {
      for (let i = 0; i < 20; i++) {
        const r = await api(`/businesses/${b.id}/posts/draft-images`, { method: 'POST', body: { redo: redo && i === 0 }, timeout: 300000 });
        made += r.made.length;
        setPics({ made, left: r.left, error: r.failed[0]?.error || '' });
        await posts.reload(true);
        if (r.failed.length || !r.left || !r.made.length) break;
      }
    } catch (e) { setPics(x => ({ ...(x || { made }), error: e.message })); }
    posts.reload(true);
  };
  const aiDraft = () => run('draft', async () => { await api(`/businesses/${b.id}/posts/draft`, { method: 'POST' }); posts.reload(true); toast('AI drafted this week\'s post (in the approval queue)'); });
  const tableRows = useMemo(() => {
    const local = posts.data || [];
    const byExt = new Map(local.filter(p => p.external_id).map(p => [p.external_id, p]));
    const seen = new Set();
    const out = [];
    for (const lp of live.data?.live?.posts || []) {
      const mine = byExt.get(lp.id);
      if (mine) seen.add(mine.id);
      const c = mine ? clicks.data?.by_post?.[String(mine.id)] : null;
      const ok = Boolean(clicks.data?.available);
      const tracked = mine && (c || (ok && String(mine.published_at || lp.created || '').slice(0, 10) >= TAGGED_FROM));
      out.push({
        key: lp.id, live: lp, local: mine, url: lp.url, image: lp.image, heading: headingOf({ title: lp.title || mine?.title, summary: lp.summary }), text: lp.summary || mine?.body, type: String(lp.type || mine?.post_type || 'update').toLowerCase().replace('standard', 'update'),
        status: 'live', when: lp.created || mine?.published_at, cta: lp.cta || mine?.cta_type, ctaUrl: lp.cta_url || mine?.cta_url, clicks: tracked ? (c?.visits ?? 0) : null, users: c?.users ?? null,
        clickNote: !mine ? 'Made outside this software: its button link has no tag, so its clicks cannot be counted.' : !ok ? (clicks.data?.reason || 'Clicks are not available.') : 'Published before clicks were counted: its link has no tag.'
      });
    }
    for (const p of local) {
      if (seen.has(p.id) || (p.status === 'published' && p.external_id && live.data && Date.now() - Date.parse(p.published_at || 0) > 6 * 3600 * 1000)) continue; // just published: Google's list can take a while to show it, so it stays as a Live row meanwhile // a published post whose live copy is above (or was removed on Google) is not listed twice
      const status = p.status === 'published' ? 'live' : p.status;
      const c = clicks.data?.by_post?.[String(p.id)];
      out.push({
        key: `p${p.id}`, local: p, task: taskOf[String(p.id)]?.source === 'autopilot' ? taskOf[String(p.id)] : null, image: p.image_url, heading: headingOf(p), text: p.body, type: String(p.post_type || 'update').toLowerCase(), status, when: p.status === 'published' ? p.published_at : p.status === 'scheduled' ? p.scheduled_for : p.created_at, cta: p.cta_type, ctaUrl: p.cta_url,
        clicks: c ? c.visits : null, users: c?.users ?? null, clickNote: status === 'live' ? 'No visits counted for this post yet.' : 'Not posted yet, so there are no clicks.'
      });
    }
    return out;
  }, [posts.data, live.data, clicks.data, taskOf]);
  const delLive = (p) => ask({ what: 'this post', effect: 'It is removed from your Google Business Profile, so customers will no longer see it.', onConfirm: () => run(`d${p.id}`, async () => { await api(`/businesses/${b.id}/gbp/live-post?name=${encodeURIComponent(p.id)}`, { method: 'DELETE' }); toast('Post deleted from Google'); live.reload(true); posts.reload(true); }) });
  const [ask, confirmNode] = useDoubleConfirm();
  const del = (id) => ask({ what: 'this post', effect: 'The draft or scheduled post is deleted and will not be published.', onConfirm: () => run(`d${id}`, async () => { await api(`/businesses/${b.id}/posts/${id}`, { method: 'DELETE' }); posts.reload(true); }) });
  return (
    <>
      {confirmNode}
      <div className="mb-2"><AutopilotPanel bid={b.id} feature="posts" hideItems onChanged={() => { auto.reload(true); posts.reload(true); }} /></div>
      <Card pad={false} title={`Posts (${tableRows.length})`}
        action={<div className="flex gap-2"><Button icon={Sparkles} busy={pics && !pics.error && pics.left !== 0} disabled={Boolean(pics && !pics.error && pics.left !== 0)} title="Draws a picture for each draft that has none, from what that post says. Nothing is sent to Google." onClick={() => draftPics()}>Pictures for drafts</Button><Button variant="ai" icon={Sparkles} busy={busy === 'draft'} onClick={aiDraft}>AI draft</Button><Button variant="primary" icon={Plus} onClick={open}>New post</Button></div>}>
        <ErrorNote>{!edit && error}</ErrorNote>
        {pics && <p className={`px-5 pb-2 text-12.5 ${pics.error ? 'text-red-700' : 'text-slate-600'}`} role="status">{pics.error ? `Pictures stopped: ${pics.error}` : pics.left === 0 ? (pics.made ? `Done: ${pics.made} picture${pics.made === 1 ? '' : 's'} made. Open a draft's Edit to see or change it.` : 'Every draft already has a picture.') : `Drawing pictures… ${pics.made} made${pics.left != null ? `, ${pics.left} to go` : ''}. Each takes about half a minute.`}</p>}
        {clicks.data && !clicks.data.available && <p className="px-5 pb-2 text-12 text-amber-800">{clicks.data.reason}</p>}
        {!posts.data ? <div className="px-5 pb-4"><SkList rows={4} thumb /></div> : (
          <DataTable bare rows={tableRows} rowKey={r => r.key} initialSort={{ key: 'date', dir: 'desc' }} pageSize={10} sizes={[10, 25, 50]} exportName="google-posts" label="posts" searchPlaceholder="Search posts" minWidth={980} columnsMenu={false}
            headClass="bg-slate-100 text-slate-700" rowClass={r => (POST_LOOK[r.status] || POST_LOOK.draft)[1]}
            empty="No posts yet. Press New post."
            filters={[{ id: 'status', label: 'Status', options: [['live', 'Live'], ['scheduled', 'Scheduled'], ['draft', 'Draft'], ['failed', 'Failed']], test: (r, v) => r.status === v }]}
            columns={[
              {
                id: 'heading', header: 'Heading and text', value: r => r.heading, className: 'px-3 py-2.5 min-w-[280px] max-w-[420px]', thClass: 'px-3 py-2.5',
                cell: r => <div className="flex gap-3 border-l-4 pl-3 -ml-1" style={{ borderColor: (POST_LOOK[r.status] || POST_LOOK.draft)[0] }}>{r.image && <img src={localPic(r.image)} alt="" referrerPolicy="no-referrer" className="w-12 h-12 rounded object-cover shrink-0 bg-slate-100" />}<div className="min-w-0"><div className="text-13 font-semibold text-slate-900 truncate" title={r.heading}>{r.heading}</div><p className="text-12 text-slate-500 line-clamp-2" title={r.text}>{r.text}</p></div></div>
              },
              { id: 'type', header: 'Type', value: r => r.type, className: 'px-3 py-2.5 whitespace-nowrap', cell: r => <Badge tone={r.type === 'offer' ? 'orange' : r.type === 'event' ? 'violet' : 'blue'}>{r.type}</Badge> },
              {
                id: 'status', header: 'Status', value: r => r.status, className: 'px-3 py-2.5 whitespace-nowrap',
                cell: r => <StatusPill level={r.status === 'live' ? 'good' : r.status === 'failed' ? 'critical' : r.status === 'scheduled' ? 'info' : 'warning'}>{r.status === 'live' ? 'Live' : r.status === 'failed' ? 'Failed' : r.status === 'scheduled' ? 'Scheduled' : 'Draft'}</StatusPill>
              },
              {
                id: 'date', header: 'Date', first: 'desc', value: r => (r.when ? Date.parse(r.when) : null), className: 'px-3 py-2.5 whitespace-nowrap text-12.5 text-slate-600',
                cell: r => (r.when ? <>{fmtDateTime(r.when)}<span className="block text-11 text-slate-400">{r.status === 'scheduled' ? 'goes live' : r.status === 'live' ? 'posted' : 'created'}</span></> : '—')
              },
              {
                id: 'button', header: 'Button', value: r => r.cta || '', className: 'px-3 py-2.5 text-12.5 max-w-[180px]',
                cell: r => (r.cta ? <><span className="font-medium text-slate-700">{CTA[r.cta] || r.cta}</span>{r.ctaUrl && <a href={r.ctaUrl} target="_blank" rel="noreferrer noopener" title={r.ctaUrl} className="block text-11.5 text-indigo-600 hover:underline truncate">{String(r.ctaUrl).replace(/^https?:\/\/(www\.)?/, '').replace(/\?.*$/, '')}</a>}</> : <span className="text-slate-300">none</span>)
              },
              {
                id: 'clicks', header: 'Clicks', right: true, first: 'desc', value: r => r.clicks ?? null, className: 'px-3 py-2.5  tabular-nums',
                cell: r => (r.clicks != null ? <span title={`${r.clicks} visit${r.clicks === 1 ? '' : 's'} to the button link counted by Google Analytics${r.users != null ? `, ${r.users} people` : ''}`} className={`inline-block min-w-[2rem] text-center rounded-md px-2 py-0.5 font-bold ${r.clicks ? 'bg-indigo-100 text-indigo-800' : 'bg-slate-100 text-slate-400'}`}>{r.clicks}</span> : <span className="text-slate-300" title={r.clickNote}>—</span>)
              },
              {
                id: 'actions', header: 'Actions', right: true, className: 'px-3 py-2.5 text-right whitespace-nowrap', thClass: 'px-3 py-2.5',
                cell: r => (
                  <span className="inline-flex flex-wrap justify-end gap-1.5">
                    <Act icon={Eye} tone="slate" tip="Preview: see how this post looks on Google, on a phone or a computer." onClick={() => setPreview(r)}>Preview</Act>
                    {r.url && <a href={r.url} target="_blank" rel="noreferrer noopener"><Act icon={ExternalLink} tone="sky" tip="Open on Google: see the post as customers see it." /></a>}
                    {(r.live || (r.status === 'live' && r.local?.external_id)) && <Act icon={Pencil} tone="indigo" tip="Edit: change this live post on Google." onClick={() => editLive(r.live || { id: r.local.external_id, summary: r.local.body, cta: r.local.cta_type, cta_url: r.local.cta_url, title: r.local.title, type: String(r.local.post_type || 'STANDARD').toUpperCase() })} />}
                    {r.local && !r.task && !r.live && r.status !== 'live' && r.status !== 'scheduled' && <Act icon={Pencil} tone="indigo" tip="Edit: change the text, picture, button or type of this draft." onClick={() => editDraft(r.local)} />}
                    {r.task && <Act icon={Pencil} tone="violet" tip={r.status === 'scheduled' ? 'Open: see or change the text, picture and time of this scheduled post.' : 'Edit and approve: change the text, picture or time, then approve it for its time or publish it.'} onClick={() => setReview(r.task)}>{r.status === 'scheduled' ? 'Open' : 'Edit & approve'}</Act>}
                    {r.local && r.status !== 'live' && linkedProfile && <Act tone="green" busy={busy === `p${r.local.id}`} tip={r.status === 'scheduled' ? 'Post now: send it at once instead of at the scheduled time.' : 'Post now: put it on Google at once.'} onClick={() => publish(r.local.id)}>Post now</Act>}
                    {r.local && r.status !== 'live' && linkedProfile && <Act tone="indigo" tip={r.status === 'scheduled' ? 'Change time: move the time it goes live.' : 'Schedule: choose when it goes live.'} onClick={() => setReschedule({ id: r.local.id, date: dayStr(1), time: '09:00' })}>{r.status === 'scheduled' ? 'Change time' : 'Schedule'}</Act>}
                    {r.status === 'scheduled' && <Act tone="amber" busy={busy === `u${r.local.id}`} tip="Unschedule: take it back to a draft; nothing is sent." onClick={() => unschedule(r.local.id)}>Unschedule</Act>}
                    {r.live ? <Act icon={Trash2} tone="rose" busy={busy === `d${r.live.id}`} tip="Delete: remove this post from your Google profile." onClick={() => delLive(r.live)} />
                      : r.local && <Act icon={Trash2} tone="rose" tip="Delete: remove this post." onClick={() => del(r.local.id)} />}
                  </span>)
              }
            ]} />
        )}
      </Card>
      <Modal open={Boolean(review)} title="Review post" onClose={() => setReview(null)} width="max-w-3xl">
        {review && <ItemCard key={review.id} it={review} bid={b.id} onChanged={async () => { setReview(null); await Promise.all([auto.reload(true), posts.reload(true), live.reload(true)]); }} />}
      </Modal>
      <Modal open={Boolean(preview)} title="Post preview" onClose={() => setPreview(null)} width="max-w-xl">
        {preview && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-12 text-slate-500">How this post looks on Google{preview.status !== 'live' ? ' once it is posted' : ''}.</div>
              <div role="group" aria-label="Preview size" className="inline-flex rounded-lg bg-slate-100 p-0.5">
                {[['mobile', 'Mobile', Smartphone], ['desktop', 'Desktop', Monitor]].map(([id, label, I]) => (
                  <button key={id} type="button" aria-pressed={pView === id} onClick={() => setPView(id)} className={`h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-12 font-semibold cursor-pointer ${pView === id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}><I size={13} />{label}</button>))}
              </div>
            </div>
            <div className="rounded-xl bg-slate-100 p-4">
              <div className={`bg-white rounded-2xl ring-1 ring-slate-200 shadow-sm overflow-hidden mx-auto w-full ${pView === 'mobile' ? 'max-w-[340px]' : 'max-w-none'}`}>
                <div className="flex items-center gap-2.5 p-3"><BusinessAvatar name={b.name} src={b.logo} size="w-9 h-9" /><div className="min-w-0"><div className="text-13 font-medium text-slate-900 truncate">{b.name}</div><div className="text-11.5 text-slate-500">{preview.when ? fmtDateTime(preview.when) : 'Just now'} · {preview.type}</div></div></div>
                {preview.image ? <img src={localPic(preview.image)} alt="" referrerPolicy="no-referrer" className="w-full aspect-[4/3] object-cover bg-slate-100" /> : <div className="w-full aspect-[4/3] bg-gradient-to-br from-sky-100 to-emerald-100 flex items-center justify-center text-12 text-slate-400">No picture on this post</div>}
                <div className="p-3.5">
                  <p className="text-13 text-slate-700 whitespace-pre-line break-words">{preview.text || <span className="text-slate-400">No text.</span>}</p>
                  {preview.cta && <div className="mt-3"><span className="inline-flex h-8 px-4 items-center rounded-full ring-1 ring-slate-300 text-13 font-medium text-blue-700">{CTA[preview.cta] || preview.cta}</span></div>}
                </div>
              </div>
            </div>
          </div>)}
      </Modal>
      {liveEdit && <LivePostEditor b={b} post={liveEdit} onClose={() => setLiveEdit(null)} onSaved={() => { setLiveEdit(null); toast('Post updated on Google'); live.reload(true); }} />}
      <Modal open={Boolean(edit)} title={edit?.live ? 'Edit live post on Google' : edit?.id ? 'Edit post' : 'New post'} onClose={() => setEdit(null)} width="max-w-5xl" footer={<><Button onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" icon={Send} busy={busy === 'save'} disabled={!edit?.body.trim() || (edit?.timing !== 'draft' && !edit?.image_url) || postText(edit).length > 1500 || Boolean(postProblem(edit)) || Boolean(timingProblem(edit, isLinked(b)))} title={edit?.timing !== 'draft' && !edit?.image_url ? 'Add a picture to post it or schedule it' : timingProblem(edit, isLinked(b)) || ''} onClick={() => save()}>{edit?.live ? (edit.timing === 'now' ? 'Repost now' : edit.timing === 'schedule' ? 'Schedule updated post' : 'Save to Google') : edit?.timing === 'now' ? 'Post now' : edit?.timing === 'schedule' ? 'Schedule post' : edit?.id ? 'Save changes' : 'Save draft'}</Button></>}>
        {edit && <PostEditor b={b} edit={edit} setEdit={setEdit} toast={toast} error={error} />}
      </Modal>
      <Modal open={Boolean(reschedule)} title="When should it go live?" onClose={() => setReschedule(null)} width="max-w-sm"
        footer={<><Button onClick={() => setReschedule(null)}>Cancel</Button><Button variant="primary" busy={busy === 'sched'} disabled={!reschedule || new Date(`${reschedule.date}T${reschedule.time}`).getTime() < Date.now() + 5 * 60000} onClick={setTime}>Schedule post</Button></>}>
        {reschedule && <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Date"><input type="date" className={inputCls} min={dayStr()} max={dayStr(180)} value={reschedule.date} onChange={e => setReschedule(r => ({ ...r, date: e.target.value }))} /></Field>
            <Field label="Time"><input type="time" className={inputCls} value={reschedule.time} onChange={e => setReschedule(r => ({ ...r, time: e.target.value }))} /></Field>
          </div>
          <p className="text-12 text-slate-500">In your device's time. It goes live on Google at this time, and not before. Choose a time at least 5 minutes from now.</p>
          <ErrorNote>{error}</ErrorNote>
        </div>}
      </Modal>
    </>
  );
}

function PhotosTab({ b, toast, onQueued }) {
  const [cover, setCover] = useState(b.cover_photo || '');
  const [logo, setLogo] = useState(b.logo || '');
  const [busy, error, run] = useAction();
  const save = () => run('save', async () => { await api(`/businesses/${b.id}`, { method: 'PATCH', body: { cover_photo: cover || null, logo: logo || null } }); await refreshBusinesses(); toast('Saved'); });
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_300px] gap-3 items-start">
      <MediaManager b={b} toast={toast} onQueued={onQueued} />
      <div className="space-y-3">
        <Card title="Photo checklist" subtitle="What Google likes to see">
          <div className="flex items-baseline gap-2"><span className="text-3xl font-semibold text-slate-900 tabular-nums">{b.photo_count ?? '—'}</span><span className="text-12 text-slate-500">{b.photo_count == null ? 'Connect Google to count photos.' : 'photos on Google'}</span></div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${Math.min(100, ((b.photo_count || 0) / 10) * 100)}%` }} /></div>
          <div className="text-12 text-slate-500 mt-1.5">{(b.photo_count || 0) >= 10 ? 'Good: keep adding real photos weekly.' : 'Aim for 10 or more real photos: outside, inside, team, work. No stock images.'}</div>
          <div className="mt-3 space-y-1.5 text-13">
            {[['10 or more photos', (b.photo_count || 0) >= 10], ['Cover photo set', Boolean(b.cover_photo)], ['Logo set', Boolean(b.logo)]].map(([l, ok]) => <div key={l} className="flex items-center gap-2">{ok ? <CheckCircle2 size={15} className="text-emerald-600" /> : <Circle size={15} className="text-slate-300" />}<span className={ok ? 'text-slate-700' : 'text-slate-500'}>{l}</span></div>)}
          </div>
          <p className="text-11.5 text-slate-500 mt-3">Name files with the place, e.g. {`${(b.primaryCategory || 'business').toLowerCase().replace(/\s/g, '-')}-${(b.area || 'area').toLowerCase()}.webp`}.</p>
        </Card>
        {!isLinked(b) && <Card title="Cover photo and logo">
          <div className="space-y-3">
            <Field label="Cover photo URL"><input className={inputCls} value={cover} onChange={e => setCover(e.target.value)} placeholder="https://" /></Field>
            <Field label="Logo URL"><input className={inputCls} value={logo} onChange={e => setLogo(e.target.value)} placeholder="https://" /></Field>
            <ErrorNote>{error}</ErrorNote>
            <Button variant="primary" icon={Save} busy={busy === 'save'} onClick={save}>Save</Button>
          </div>
        </Card>}
      </div>
    </div>
  );
}

function HoursTab({ b, toast }) {
  const [rows, setRows] = useState(() => hoursFrom(b.hours));
  const [special, setSpecial] = useState(() => b.special_hours || []);
  const [status, setStatus] = useState(() => ({ open_status: b.open_status || 'OPEN', opening_date: b.opening_date || '' }));
  const [more, setMore] = useState(() => Object.entries(b.more_hours || {}).map(([type, periods]) => ({ type, rows: hoursFrom({ periods }) })));
  const [busy, error, run] = useAction();
  const save = () => run('save', async () => {
    const moreBody = Object.fromEntries(more.map(m => [m.type, hoursTo(m.rows).periods]));
    const body = { hours: hoursTo(rows), special_hours: special };
    if (status.open_status !== (b.open_status || 'OPEN')) body.open_status = status.open_status;
    if (status.opening_date !== (b.opening_date || '')) body.opening_date = status.opening_date || null;
    if (JSON.stringify(moreBody) !== JSON.stringify(b.more_hours || {})) body.more_hours = moreBody;
    const r = await api(`/businesses/${b.id}`, { method: 'PATCH', body });
    await refreshBusinesses();
    toast(pushedMsg(r, 'Hours saved'));
  });
  return (
    <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-4 items-start">
      <div className="xl:col-span-2"><StatusCard value={status} onChange={setStatus} /></div>
      <Card title="Opening hours">
        <QuickHoursActions setRows={setRows} />
        <WeekEditor rows={rows} setRows={setRows} />
      </Card>
      <Card title="Special hours" subtitle="Festivals and holidays" action={<Button size="sm" icon={Plus} onClick={() => setSpecial(s => [...s, { date: new Date().toISOString().slice(0, 10), name: 'Holiday', closed: true }])}>Add day</Button>}>
        {special.length === 0 ? <div className="text-13 text-gray-500 py-4">None yet.</div> : (
          <div className="divide-y divide-gray-100">
            {special.map((s, i) => (
              <div key={i} className="flex flex-wrap items-center gap-2 py-2">
                <input type="date" className={`${inputCls} w-36`} value={s.date} onChange={e => setSpecial(l => l.map((x, j) => j === i ? { ...x, date: e.target.value } : x))} />
                <input className={`${inputCls} flex-1 min-w-[140px]`} value={s.name} onChange={e => setSpecial(l => l.map((x, j) => j === i ? { ...x, name: e.target.value } : x))} />
                <Select className={`${inputCls} w-28`} value={s.closed ? 'closed' : 'open'} onChange={e => setSpecial(l => l.map((x, j) => j === i ? { ...x, closed: e.target.value === 'closed', open: x.open || '10:00', close: x.close || '14:00' } : x))}><option value="closed">Closed</option><option value="open">Open</option></Select>
                {!s.closed && <><input type="time" className={`${inputCls} w-24`} value={s.open || '10:00'} onChange={e => setSpecial(l => l.map((x, j) => j === i ? { ...x, open: e.target.value } : x))} /><input type="time" className={`${inputCls} w-24`} value={s.close || '14:00'} onChange={e => setSpecial(l => l.map((x, j) => j === i ? { ...x, close: e.target.value } : x))} /></>}
                <button onClick={() => setSpecial(l => l.filter((_, j) => j !== i))} className="text-gray-400 hover:text-red-600 cursor-pointer" aria-label="Remove"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
        )}
      </Card>
      <div className="xl:col-span-2"><MoreHoursCard value={more} onChange={setMore} /></div>
      <div className="xl:col-span-2"><ErrorNote>{error}</ErrorNote><div className="sticky bottom-3 z-10 flex items-center gap-3 rounded-xl bg-white/95 p-3 shadow-card ring-1 ring-slate-200 backdrop-blur"><Button variant="primary" icon={Save} busy={busy === 'save'} onClick={save}>Save hours</Button><span className="text-12 text-slate-500">Changes go to Google when you save.</span></div></div>
    </div>
  );
}

function FaqTab({ b, toast }) {
  const [faqs, setFaqs] = useState(() => (b.faqs && b.faqs.length ? b.faqs : [{ q: '', a: '' }]));
  const [busy, error, run] = useAction();
  const save = () => run('save', async () => { await api(`/businesses/${b.id}`, { method: 'PATCH', body: { faqs: faqs.filter(f => f.q.trim() && f.a.trim()) } }); await refreshBusinesses(); toast('FAQs saved'); });
  const schema = JSON.stringify({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.filter(f => f.q && f.a).map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }, null, 2);
  const copy = () => { navigator.clipboard?.writeText(`<script type="application/ld+json">\n${schema}\n</script>`).then(() => toast('FAQ schema copied'), () => toast('Copy not allowed by the browser')); };
  return (
    <Card title="Questions & answers" subtitle="Google is replacing public Q&A with AI answers drawn from the profile, so put these answers in the description, services and the website FAQ too."
      action={<div className="flex gap-2"><Button icon={Plus} onClick={() => setFaqs(f => [...f, { q: '', a: '' }])}>Add</Button><Button icon={Copy} onClick={copy}>Copy FAQ schema</Button></div>}>
      <div className="divide-y divide-gray-100">
        {faqs.map((f, i) => (
          <div key={i} className="py-3 grid grid-cols-1 md:grid-cols-2 gap-2">
            <input className={inputCls} placeholder="Question" value={f.q} onChange={e => setFaqs(l => l.map((x, j) => j === i ? { ...x, q: e.target.value } : x))} />
            <div className="flex gap-2"><input className={inputCls} placeholder="Answer (real facts only)" value={f.a} onChange={e => setFaqs(l => l.map((x, j) => j === i ? { ...x, a: e.target.value } : x))} /><button onClick={() => setFaqs(l => l.filter((_, j) => j !== i))} className="text-gray-400 hover:text-red-600 cursor-pointer" aria-label="Remove"><Trash2 size={14} /></button></div>
          </div>
        ))}
      </div>
      <ErrorNote>{error}</ErrorNote>
      <Button className="mt-3" variant="primary" icon={Save} busy={busy === 'save'} onClick={save}>Save FAQs</Button>
    </Card>
  );
}

function InsightsTab({ b }) {
  const ins = useApi(`/businesses/${b.id}/insights?days=84`);
  const weekly = useMemo(() => {
    const days = ins.data || [];
    const out = [];
    for (let i = 0; i < days.length; i += 7) {
      const wk = days.slice(i, i + 7);
      out.push({ week: wk[0].day.slice(5), Search: wk.reduce((s, d) => s + d.views_search, 0), Maps: wk.reduce((s, d) => s + d.views_maps, 0), Calls: wk.reduce((s, d) => s + d.calls, 0) });
    }
    return out;
  }, [ins.data]);
  return (
    <Card title="Profile views per week" subtitle="From the Business Profile Performance API (synced daily)" action={<Legend items={[['Google Search', SERIES[0]], ['Google Maps', SERIES[1]]]} />}>
      {!ins.data ? <SkChart h="h-56" /> : weekly.length === 0 ? <div className="py-12 text-center text-13 text-gray-500">No insights yet: they arrive once the Google profile is connected and synced.</div> : (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={weekly} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
              <CartesianGrid stroke={INK.grid} vertical={false} />
              <XAxis dataKey="week" tick={{ fontSize: 11, fill: INK.muted }} tickLine={false} axisLine={{ stroke: INK.axis }} />
              <YAxis tick={{ fontSize: 11, fill: INK.muted }} tickLine={false} axisLine={false} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: '#f3f4f6' }} />
              <Bar dataKey="Search" name="Google Search" stackId="v" fill={SERIES[0]} stroke="#fff" strokeWidth={2} />
              <Bar dataKey="Maps" name="Google Maps" stackId="v" fill={SERIES[1]} radius={[4, 4, 0, 0]} stroke="#fff" strokeWidth={2} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

/** Everything around the editor, in one tabbed block under it so the profile form stays at the top of the page. */
function EditExtras({ b }) {
  const [tab, setTab] = useState(null);
  const ap = useApi(`/businesses/${b.id}/autopilot`);
  const waiting = ap.data ? waitingFor(ap.data, 'profile') : 0;
  const current = tab || (waiting > 0 ? 'autopilot' : 'report'); // drafts waiting for approval open first
  return (
    <div className="space-y-3">
      <Tabs value={current} onChange={setTab} tabs={[{ id: 'report', label: 'Google report' }, { id: 'autopilot', label: waiting ? `Autopilot · ${waiting} waiting` : 'Autopilot' }, { id: 'market', label: 'Target market' }]} />
      {current === 'report' && <GbpPublicReport b={b} />}
      {current === 'autopilot' && <AutopilotPanel bid={b.id} feature="profile" />}
      {current === 'market' && <MarketCard b={b} />}
    </div>
  );
}

function Manager({ b, tab, setTab, toast, onConnect, onCreate }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const rawSection = TAB_ALIAS[tab] || tab;
  const section = rawSection === 'traffic' ? 'overview' : rawSection; // website traffic is an SEO page: the profile manager never shows it or sends you there
  const sub = params.get('sub') || (tab === 'hours' || tab === 'faq' ? tab : 'live');
  const setSub = (v) => { const n = new URLSearchParams(params); n.delete('tab'); n.set('sub', v); navigate(`${viewPath(location.pathname, 'profile')}?${n.toString()}`, { replace: true }); };
  const trafficView = TRAFFIC_VIEWS.some(v => v.id === params.get('view')) ? params.get('view') : 'overview';
  const go = (id, s) => { if (id === 'profile' && s) setSub(s); else setTab(id); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  const allProjects = section === 'overview' && tab !== 'project' && !params.get('project'); // the sidebar's Overview is every project on one page; a project opens with ?project=<id>
  const [, pickBusiness] = useSeoBusiness();
  const openProject = (id) => { pickBusiness(id); navigate(`${location.pathname}?project=${id}`); window.scrollTo({ top: 0 }); };
  const [syncing, setSyncing] = useState(false);
  const [panel, setPanel] = useState(null); // an edit panel that opens on this page, so nothing navigates away
  const [version, setVersion] = useState(0); // bumped after a save or sync: the sections reload their Google data in place
  const closePanel = () => { setPanel(null); setVersion(v => v + 1); };
  const sync = async () => {
    setSyncing(true);
    try { const r = await api(`/businesses/${b.id}/sync`, { method: 'POST' }); toast(`Synced from Google: ${r.reviews} reviews, ${r.photos ?? 0} photos`); await refreshBusinesses(); setVersion(v => v + 1); } catch (e) { toast(e.message || 'Sync failed'); } finally { setSyncing(false); }
  };
  if (allProjects) return <GbpPortfolio onOpen={openProject} />;
  return (
    <div className="space-y-4">
      {section === 'overview' && <button type="button" onClick={() => navigate('/gmb-profile/overview')} className="text-13 font-semibold text-indigo-600 hover:underline cursor-pointer inline-flex items-center gap-1">← All projects</button>}
      {!(section === 'profile' && sub === 'edit') && <ClientBar b={b} onConnect={onConnect} onSync={sync} syncing={syncing} version={version} onCreate={isLinked(b) ? onCreate : undefined} />}
      <SyncNote business={b} />
      {!(b.gbp_location && b.connection_id) && <ListingStatus b={b} toast={toast} onFind={() => { onConnect('email'); setTimeout(() => document.querySelector('input[aria-label="Business email"]')?.focus(), 400); }} />}
      <div className="grid grid-cols-1 gap-5 items-start">
        <div className="min-w-0" key={version}>
          {['overview', 'gmb-audit', 'profile'].includes(section) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <LinkTabs className="min-w-0 flex-1" label="Project overview" compact tabs={[{ id: 'overview', label: 'Overview', to: `/gmb-profile/project${location.search}`, icon: LayoutDashboard }, { id: 'gmb-audit', label: 'GMB Audit', to: `/gmb-profile/gmb-audit${location.search}`, icon: ShieldCheck }, { id: 'profile', label: 'Profile & optimization', to: `/gmb-profile/profile${location.search}`, icon: Pencil }]} active={section} />
              {section === 'profile' && <Segmented label="Profile view" size="sm" value={sub} onChange={setSub} options={[{ id: 'live', label: 'Live from Google', icon: Eye }, { id: 'edit', label: 'Edit profile', icon: Pencil }].concat(sub === 'hours' ? [{ id: 'hours', label: 'Hours', icon: Clock }] : sub === 'faq' ? [{ id: 'faq', label: 'Q&A / FAQs', icon: FileText }] : [])} />}
            </div>
          )}
          {section === 'overview' && <AccessGate b={b} kind="gmb"><OverviewSection b={b} go={go} onOpen={setPanel} /></AccessGate>}
          {section === 'profile' && (
            <div className="mt-3 space-y-3">
              {sub === 'live' && <AccessGate b={b} kind="gmb"><GbpLive b={b} toast={toast} onConnect={onConnect} /></AccessGate>}
              {sub === 'edit' && <div className="space-y-3"><ProfileTab b={b} toast={toast} onSync={sync} syncing={syncing} /><EditExtras b={b} /></div>}
              {sub === 'hours' && <HoursTab b={b} toast={toast} />}
              {sub === 'faq' && <FaqTab b={b} toast={toast} />}
            </div>
          )}
          {section === 'performance' && (
            <>
              <SectionHead title="Performance" subtitle="How customers find and act on the profile" sources={['google']} />
              <AccessGate b={b} kind="gmb"><PerformanceMetrics b={b}><InsightsTab b={b} /></PerformanceMetrics></AccessGate>
            </>
          )}
          {section === 'traffic' && (
            <>
              <SectionHead title="Website traffic" subtitle="Visitors, sessions, channels and pages from Google Analytics 4" />
              <BusinessTraffic b={b} initialView={trafficView} />
            </>
          )}
          {section === 'reviews' && !(b.gbp_location && b.connection_id) && <PublicReviews b={b} />}
          {section === 'reviews' && (b.gbp_location && b.connection_id) && <AccessGate b={b} kind="gmb"><div className="space-y-5"><AutopilotPanel bid={b.id} feature="replies" /><ReviewsSection b={b} toast={toast} /></div></AccessGate>}
          {section === 'posts' && <><AccessGate b={b} kind="gmb"><div className="space-y-5"><PostsTab b={b} toast={toast} /></div></AccessGate></>}
          {section === 'photos' && <><SectionHead title="Photos & Media" subtitle="Logo, cover, photos and missing-media checks" sources={['google', 'calc']} /><AccessGate b={b} kind="gmb"><div className="space-y-5"><AutopilotPanel key={`ph${version}`} bid={b.id} feature="photos" /><PhotosTab b={b} toast={toast} onQueued={() => setVersion(v => v + 1)} /></div></AccessGate></>}
          {section === 'competitors' && <CompetitorSection b={b} />}
          {section === 'gmb-audit' && <><AccessGate b={b} kind="gmb"><GbpAudit b={b} /></AccessGate></>}
          {section === 'local-seo' && <LocalSeoSection b={b} />}
          {section === 'reports' && <GbpReportsSection b={b} toast={toast} />}
          {['aeo', 'geo'].includes(section) && <ToolSection id={section} go={go} />}
          {section === 'ai' && <><SectionHead title="AI Recommendations" subtitle="Profile audit, health score and what to fix first" sources={['calc', 'ai']} /><AuditTab b={b} onEditProfile={() => go('profile', 'edit')} /></>}
          {section === 'tasks' && <TasksSection b={b} />}
          {section === 'sync' && <SyncSection b={b} onSync={sync} syncing={syncing} />}
          {section === 'settings' && <SettingsSection b={b} onConnect={onConnect} toast={toast} />}
        </div>
      </div>
      <Drawer open={panel === 'profile'} onClose={closePanel} width="max-w-4xl" title="Edit profile and hours" subtitle="Saved changes are sent straight to your Google Business Profile">
        <div className="gbp-compact space-y-4"><ProfileTab b={b} toast={toast} /><HoursTab b={b} toast={toast} /></div>
      </Drawer>
      <Drawer open={panel === 'posts'} onClose={closePanel} width="max-w-3xl" title="Posts" subtitle="Write a post and publish it to Google, or send it for approval">
        <div className="gbp-compact"><PostsTab b={b} toast={toast} /></div>
      </Drawer>
      <Drawer open={panel === 'photos'} onClose={closePanel} width="max-w-4xl" title="Photos and media" subtitle="Uploads go straight to your Google Business Profile">
        <div className="gbp-compact"><MediaManager b={b} toast={toast} /></div>
      </Drawer>
      <Drawer open={panel === 'reviews'} onClose={closePanel} width="max-w-4xl" title="Reviews" subtitle="Replies you post here appear on Google">
        <div className="gbp-compact"><ReviewsSection b={b} toast={toast} /></div>
      </Drawer>
    </div>
  );
}

/** The create-profile window for the project in the header (rendered outside the page body, so it reads the selected project itself). */
function SeoBusinessCreate({ open, onClose, toast }) {
  const [b] = useSeoBusiness();
  return b ? <CreateOnGoogle b={b} open={open} onClose={onClose} toast={toast} /> : null;
}

export default function GbpManagerPage({ initialTab = 'overview' }) {
  const [tab, setTab] = useUrlTab(initialTab, [...SECTION_IDS, ...Object.keys(TAB_ALIAS)]);
  const [, setBusiness] = useSeoBusiness();
  const location = useLocation();
  const navigate = useNavigate();
  const [sp] = useSearchParams();
  const allProjectsView = (TAB_ALIAS[tab] || tab) === 'overview' && !sp.get('project'); // the all-projects dashboard has no single project in its header
  const [addOpen, setAddOpen] = useState(false); // find by email (public Maps data)
  const [createOpen, setCreateOpen] = useState(false); // create a new Google profile from the project's details
  const addRef = useRef(null);
  const openAdd = () => { setAddOpen(true); setTimeout(() => addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); };
  const [toast, toastNode] = useToast();
  // ?connect=1 (from the business switcher) opens the Google accounts window.
  useEffect(() => {
    if (new URLSearchParams(location.search).get('connect')) navigate('/gmb-profile/onboarding', { replace: true });
  }, [location.search, location.pathname, navigate]);
  const account = Number(new URLSearchParams(location.search).get('account')) || null; // just connected (from Google sign-in)
  return (
    <>
      <SeoShell step={["posts", "photos"].includes(tab) ? "publish" : tab === "reviews" ? "reviews" : "google"} title="Google Business Profile" subtitle="Every business linked to Google, with its monthly results and a way into its dashboard, audit and reviews" needsBusiness={false} portfolio={allProjectsView} hideSwitcher={allProjectsView}>
        {(b) => (
          <div className="space-y-5">
            <div ref={addRef} className="scroll-mt-24">
              <GbpAccounts business={b} toast={toast} open={addOpen} onToggle={() => setAddOpen(false)}
                onOpenBusiness={(id) => { setBusiness(id); setTab('overview'); setAddOpen(false); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />
            </div>
            {b && <Manager key={b.id} b={b} tab={tab} setTab={setTab} toast={toast} onCreate={() => setCreateOpen(true)} onConnect={(mode) => (mode === 'email' ? openAdd() : navigate('/gmb-profile/onboarding'))} />}
          </div>
        )}
      </SeoShell>
      <SeoBusinessCreate open={createOpen} onClose={() => setCreateOpen(false)} toast={toast} />
      {toastNode}
    </>
  );
}
