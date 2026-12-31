import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calendar, Check, Eye, EyeOff, Globe, Loader2, Lock, Mail, MapPin, MessageCircle, Plus, Rocket, Store } from 'lucide-react';
import { api } from '../platform/seoApi';
import { chosenProjectId, refreshBusinesses, SeoShell, useSeoBusiness } from '../platform/SeoUi';
import { LocationPicker } from '../platform/GbpConnect';
import { LiveSummary, SideSteps, StepPanel } from './OnboardingViews';
import { ActivateStep, AnalysisStep, DetailsStep, GoogleStep, IntegrationsStep } from './OnboardingSteps';
import { AUTOMATIONS, CATEGORIES, CHECKS, complete, GMB_CHECKS, GOALS, goToGoogle, input, label, ONBOARDING_FLAG, readAnalysis, RETURN_STEP, startAnalysis } from './onboardingShared';

/**
 * bevisibe business onboarding: from sign up to automated growth in five steps.
 * All five steps are on screen (one below the other on a phone); only the current one can be used.
 * Where the person is comes from what the server holds (account, business, Google link, audits, automation), so a reload or another device carries on.
 */

const PROGRESS = ['Start', 'Account Created', 'Business Setup', 'Integrations Connected', 'AI Analysis Completed', 'Growth Plan Generated', 'Automation Configured', 'Business Live'];
const primary = 'w-full inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 py-2.5 text-13 font-semibold text-white hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
const secondary = 'w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-13 font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 cursor-pointer';

const stored = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
const store = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* private window */ } };

const Problem = ({ text }) => (text ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-12 text-rose-700">{text}</p> : null);

function AccountStep({ onSignedIn }) {
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [options, setOptions] = useState(null);
  const nameRef = useRef(null);
  const done = useRef('');

  useEffect(() => { api('/auth/signup/options').then(setOptions).catch((e) => setError(e.message)); }, []);

  // Back from the emailed link (?verify=) or from Google (?google=): finish the account. Once only.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const verify = q.get('verify');
    const google = q.get('google');
    if (q.get('auth_error')) setError('Google sign-in did not finish. Try again.');
    const key = verify || google;
    if (!key || done.current === key) return;
    done.current = key;
    setBusy('finish');
    api(verify ? '/auth/signup/verify' : '/auth/signup/google/complete', { method: 'POST', body: verify ? { token: verify } : { pending: google } })
      .then(async () => { window.history.replaceState({}, '', '/get-started'); await onSignedIn(); })
      .catch((e) => { setError(e.message); setBusy(''); window.history.replaceState({}, '', '/get-started'); });
  }, [onSignedIn]);

  const google = async () => {
    setBusy('google'); setError('');
    try { window.location.assign((await api('/auth/signup/google/start')).url); } catch (e) { setError(e.message); setBusy(''); }
  };
  const submit = async (e) => {
    e.preventDefault();
    setBusy('email'); setError('');
    try { setSent((await api('/auth/signup', { method: 'POST', body: form })).message); } catch (err) { setError(err.message); } finally { setBusy(''); }
  };
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  if (busy === 'finish') return <p className="flex items-center gap-2 text-13 text-slate-600"><Loader2 size={15} className="animate-spin" /> Creating your account…</p>;
  if (sent) return (
    <div className="space-y-3 text-center">
      <Mail className="mx-auto text-violet-600" size={28} />
      <p className="text-13 text-slate-700">{sent}</p>
      <button type="button" className={secondary} onClick={() => setSent('')}>Use a different email</button>
    </div>
  );
  return (
    <div className="space-y-3">
      <button type="button" className={secondary} onClick={google} disabled={!options?.google || Boolean(busy)}>
        <span className="font-bold text-blue-600">G</span> Continue with Google
      </button>
      <button type="button" className={secondary} onClick={() => nameRef.current?.focus()} disabled={!options?.email}><Mail size={14} /> Continue with Email</button>
      <div className="flex items-center gap-2 text-11 text-slate-400"><span className="h-px flex-1 bg-slate-200" />or<span className="h-px flex-1 bg-slate-200" /></div>
      <form onSubmit={submit} className="space-y-2.5">
        <div><label className={label} htmlFor="su-name">Full Name</label><input id="su-name" ref={nameRef} className={input} value={form.name} onChange={set('name')} required minLength={2} autoComplete="name" /></div>
        <div><label className={label} htmlFor="su-email">Business Email</label><input id="su-email" type="email" className={input} value={form.email} onChange={set('email')} required autoComplete="email" /></div>
        <div>
          <label className={label} htmlFor="su-pass">Password</label>
          <div className="relative">
            <input id="su-pass" type={show ? 'text' : 'password'} className={`${input} pr-9`} value={form.password} onChange={set('password')} required minLength={10} autoComplete="new-password" />
            <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
              {show ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
          <p className="mt-1 text-11 text-slate-500">At least 10 characters.</p>
        </div>
        <Problem text={error} />
        {options && !options.email && <p className="text-12 text-amber-700">Sign-up by email is not available on this server yet.</p>}
        <button className={primary} disabled={!options?.email || Boolean(busy)}>{busy === 'email' && <Loader2 size={14} className="animate-spin" />}Create Account <ArrowRight size={14} /></button>
      </form>
      <p className="text-center text-12 text-slate-500">Already have an account? <a className="font-semibold text-violet-700" href="/dashboard">Sign in</a></p>
    </div>
  );
}

function BusinessStep({ onSaved, pickExisting = false }) {
  const [existing, setExisting] = useState([]);
  useEffect(() => { if (pickExisting) api('/businesses').then(setExisting).catch(() => {}); }, [pickExisting]);
  const [same, setSame] = useState(null); // a business of this name that already exists
  const [form, setForm] = useState({ name: '', website: '', category: '', other: '', city: '', goal: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const category = form.category === 'Other' ? form.other.trim() : form.category;
  const submit = async (e) => {
    e.preventDefault();
    if (!category || !form.goal) { setError('Choose a business category and a primary goal.'); return; }
    setBusy(true); setError('');
    const website = form.website.trim();
    try {
      const name = form.name.trim().toLowerCase();
      const found = (await api('/businesses')).find((b) => String(b.name || '').trim().toLowerCase() === name);
      if (found && same?.id !== found.id) { setSame(found); setBusy(false); return; }
      const made = await api('/businesses', { method: 'POST', body: { name: form.name.trim(), primary_category: category, city: form.city.trim(), country: 'IN', website: website ? (/^https?:\/\//i.test(website) ? website : `https://${website}`) : null, goals: [form.goal] } });
      await refreshBusinesses();
      await onSaved(made.id);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-2.5">
      <div className="flex items-center gap-2 text-13 font-bold text-slate-900"><Store size={15} className="text-violet-600" /> Business Information</div>
      {existing.length > 0 && (
        <div>
          <label className={label} htmlFor="b-old">Continue with a business you already added</label>
          <select id="b-old" className={input} value="" onChange={(e) => e.target.value && onSaved(Number(e.target.value))}>
            <option value="">Choose a business, or add a new one below</option>
            {existing.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
      )}
      <div><label className={label} htmlFor="b-name">Business Name *</label><input id="b-name" className={input} value={form.name} onChange={set('name')} required maxLength={255} /></div>
      <div><label className={label} htmlFor="b-site">Website (Optional)</label><input id="b-site" className={input} value={form.website} onChange={set('website')} placeholder="yourbusiness.com" /></div>
      <div>
        <label className={label} htmlFor="b-cat">Business Category *</label>
        <select id="b-cat" className={input} value={form.category} onChange={set('category')} required>
          <option value="">Select a category</option>
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          <option>Other</option>
        </select>
        {form.category === 'Other' && <input className={`${input} mt-1.5`} value={form.other} onChange={set('other')} placeholder="Type your category" aria-label="Your category" required />}
      </div>
      <div>
        <label className={label} htmlFor="b-city">Location *</label>
        <div className="relative"><MapPin size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input id="b-city" className={`${input} pl-8`} value={form.city} onChange={set('city')} placeholder="City" required /></div>
      </div>
      <fieldset>
        <legend className={label}>Primary Goal *</legend>
        <div className="grid grid-cols-2 gap-2">
          {GOALS.map(([value, text, Icon]) => (
            <button type="button" key={value} aria-pressed={form.goal === value} onClick={() => setForm((f) => ({ ...f, goal: value }))}
              className={`flex flex-col items-center gap-1 rounded-lg border p-2 text-11 font-semibold cursor-pointer ${form.goal === value ? 'border-violet-600 bg-violet-50 text-violet-800' : 'border-slate-200 text-slate-600 hover:border-violet-300'}`}>
              <Icon size={16} />{text}
            </button>
          ))}
        </div>
      </fieldset>
      {same && (
        <div className="rounded-lg bg-amber-50 px-3 py-2 text-12 text-amber-800">
          “{same.name}” is already added. <button type="button" className="font-bold underline cursor-pointer" onClick={() => onSaved(same.id)}>Continue with it</button>, or press Continue to add another with this name.
        </div>
      )}
      <Problem text={error} />
      <div><button className={primary} disabled={busy}>{busy && <Loader2 size={14} className="animate-spin" />}Continue <ArrowRight size={14} /></button></div>
    </form>
  );
}

function IntegrationCard({ icon: Icon, title, tag, text, children }) {
  return (
    <div className="rounded-lg border border-slate-200 p-2.5">
      <div className="flex items-start gap-2">
        <Icon size={18} className="mt-0.5 shrink-0 text-violet-600" />
        <div className="min-w-0 flex-1">
          <div className="text-12 font-bold text-slate-900">{title} <span className="font-medium text-slate-400">({tag})</span></div>
          <p className="text-11 text-slate-500">{text}</p>
          <div className="mt-1.5">{children}</div>
        </div>
      </div>
    </div>
  );
}

function ConnectStep({ business, onChanged, onDone }) {
  const connection = new URLSearchParams(window.location.search).get('connection');
  const [picking, setPicking] = useState(Boolean(connection) && !business.gbp_location);
  const [site, setSite] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const connect = async () => {
    setBusy('google'); setError('');
    try { await goToGoogle(3); } catch (e) { setError(e.message); setBusy(''); }
  };
  const addSite = async (e) => {
    e.preventDefault();
    const url = site.trim();
    setBusy('site'); setError('');
    try {
      await api(`/businesses/${business.id}`, { method: 'PATCH', body: { website: /^https?:\/\//i.test(url) ? url : `https://${url}` } });
      await onChanged();
    } catch (err) { setError(err.message); } finally { setBusy(''); }
  };
  return (
    <div className="space-y-2.5">
      <IntegrationCard icon={Store} title="Google Business Profile" tag="Recommended" text="Manage your profile, posts, reviews and insights">
        {business.gbp_location ? <span className="inline-flex items-center gap-1 text-12 font-semibold text-emerald-700"><Check size={13} /> Connected</span>
          : picking ? <LocationPicker single businessId={business.id} connectionId={connection} onImported={async () => { setPicking(false); window.history.replaceState({}, '', window.location.pathname); await onChanged(); }} />
            : <button type="button" className={secondary} onClick={connect} disabled={Boolean(busy)}>{busy === 'google' && <Loader2 size={13} className="animate-spin" />}Connect</button>}
      </IntegrationCard>
      <IntegrationCard icon={Globe} title="Website" tag="Optional" text="Analyse your website, SEO and content">
        {business.website ? <span className="inline-flex items-center gap-1 text-12 font-semibold text-emerald-700 break-all"><Check size={13} /> {business.website}</span> : (
          <form onSubmit={addSite} className="space-y-1.5">
            <input className={input} value={site} onChange={(e) => setSite(e.target.value)} placeholder="yourbusiness.com" aria-label="Website address" required />
            <button className={secondary} disabled={Boolean(busy)}>Connect</button>
          </form>
        )}
      </IntegrationCard>
      <IntegrationCard icon={MessageCircle} title="WhatsApp Business" tag="Optional" text="Automate customer chats, leads and campaigns">
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-11 font-semibold text-slate-500">Coming soon</span>
      </IntegrationCard>
      <Problem text={error} />
      <div><button type="button" className={primary} onClick={onDone}>{business.gbp_location ? 'Continue' : 'Skip for now'} <ArrowRight size={14} /></button></div>
    </div>
  );
}

function AnalysisCard({ business, onDone }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [asked, setAsked] = useState(false); // started here: the first records take a moment to appear
  const load = useCallback(async () => {
    try {
      setData(await readAnalysis(business.id));
      setError('');
    } catch (e) { setError(e.message); }
  }, [business.id]);
  useEffect(() => { load(); const timer = setInterval(load, 5000); return () => clearInterval(timer); }, [load]);

  const done = data ? CHECKS.filter(([, ready]) => ready(data)).length : 0;
  const percent = Math.round((done / CHECKS.length) * 100);
  const all = done === CHECKS.length;
  const running = !all && (asked || Boolean(data?.running));
  const start = async () => {
    setStarting(true); setError('');
    try {
      await startAnalysis(business.id, data);
      setAsked(true);
      await load();
    } catch (e) { setError(e.message); } finally { setStarting(false); }
  };
  return (
    <div className="space-y-3">
      <div className="space-y-3 text-center">
        <p className="text-13 font-bold text-slate-900">{all ? 'AI Business Audit complete' : running ? 'AI Business Audit in Progress…' : 'AI Business Audit'}</p>
        <div className="mx-auto grid h-28 w-28 place-items-center rounded-full" style={{ background: `conic-gradient(#7c3aed ${percent * 3.6}deg, #ede9fe 0deg)` }} role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <span className="grid h-[92px] w-[92px] place-items-center rounded-full bg-white text-xl font-extrabold text-violet-700">{percent}%</span>
        </div>
      </div>
      <div className="space-y-3">
        <ul className="space-y-2">
          {CHECKS.map(([text, ready]) => {
            const ok = data && ready(data);
            return (
              <li key={text} className={`flex items-center gap-2 text-13 ${ok ? 'text-slate-900' : 'text-slate-500'}`}>
                {ok ? <Check size={15} className="text-emerald-600" /> : running ? <Loader2 size={15} className="animate-spin text-violet-500" /> : <span className="mx-0.5 h-2.5 w-2.5 rounded-full border-2 border-slate-300" />}{text}
              </li>
            );
          })}
        </ul>
        <p className="text-12 text-slate-500">{all ? 'Your personalised growth plan is ready.' : running ? 'AI is preparing your personalised growth plan…' : data?.any ? 'Some checks have not run yet.' : 'The analysis has not started yet.'}</p>
        <Problem text={error} />
        {data && !all && !running && <button type="button" className={data.any ? secondary : primary} onClick={start} disabled={starting}>{starting && <Loader2 size={13} className="animate-spin" />}{data.any ? 'Run the missing checks' : 'Start the analysis'}</button>}
        <button type="button" className={data?.any || running ? primary : secondary} onClick={onDone} disabled={!data}>{all ? 'See my growth plan' : running ? 'Continue while it runs' : data?.any ? 'Continue' : 'Skip for now'} <ArrowRight size={14} /></button>
      </div>
    </div>
  );
}

function ActivateCard({ business, ready, current, onDone }) {
  // Already running (the steps gone through again): start from what is set now, so activating never changes a setting nobody touched.
  const running = current?.enabled ? current : null;
  const [on, setOn] = useState(() => (running ? { profile: running.profile, posts: running.posts_per_week > 0, replies: running.replies, keywords: running.keywords } : { profile: true, posts: true, replies: true, keywords: true }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const activate = async () => {
    setBusy(true); setError('');
    try {
      await api(`/businesses/${business.id}/autopilot/settings`, { method: 'PUT', body: { enabled: true, profile: on.profile, replies: on.replies, keywords: on.keywords, posts_per_week: on.posts ? running?.posts_per_week || 1 : 0, photos_per_week: running ? undefined : 0 } });
      await onDone();
    } catch (e) { setError(e.message); setBusy(false); }
  };
  return (
    <div className="space-y-3">
      <p className="text-center text-13 font-bold text-slate-900">{running ? 'Automation is on. Change what runs for you.' : ready ? 'Your Growth Plan is Ready!' : 'Your growth plan is still being prepared'}</p>
      <div className="space-y-2">
        {AUTOMATIONS.map(([key, text, what]) => (
          <label key={key} className={`flex items-start gap-2.5 rounded-xl border p-3 cursor-pointer ${on[key] ? 'border-violet-400 bg-violet-50' : 'border-slate-200'}`}>
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-600" checked={on[key]} onChange={() => setOn((s) => ({ ...s, [key]: !s[key] }))} />
            <span><span className="block text-13 font-semibold text-slate-900">{text}</span><span className="block text-11 text-slate-500">{what}</span></span>
          </label>
        ))}
      </div>
      <p className="text-11 text-slate-500">Nothing is published on Google until you approve it. Competitor Watch is in your dashboard.</p>
      <Problem text={error} />
      <button type="button" className={primary} onClick={activate} disabled={busy || !Object.values(on).some(Boolean)}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : null}{running ? 'Save changes' : 'Activate Automation'} <Rocket size={14} />
      </button>
    </div>
  );
}

const TITLES = ['Create Account', 'Business Setup', 'Connect & Integrate', 'AI Analysis & Growth Plan', 'Activate Automation'];
const ABOUT = ['Sign up with Google or your email', 'Tell us about your business', 'Link your Google profile and website', 'We audit and plan your growth', 'Choose what runs for you'];

export default function GetStartedPage({ user, onSignedIn, onLogout, embedded = false }) {
  const account = user && String(user.role || '').toLowerCase() !== 'free' ? user : null;
  const [business, setBusiness] = useState(undefined); // undefined = still asking; null = none yet
  const [live, setLive] = useState(false);
  const [automation, setAutomation] = useState(null); // its settings as saved now
  const [analysis, setAnalysis] = useState(null); // what the server has finished, whatever step the person is on
  const [mark, setMark] = useState(0); // the furthest of steps 3 and 4 the person has moved past
  const [error, setError] = useState('');
  const [picked, choose] = useSeoBusiness();
  // A self-signed-up account has one business. A team member adds many: the one being set up is remembered here.
  const many = embedded && !account?.self_signup;
  const [owns, setOwns] = useState(true); // a self-signed-up account that owns none may still see businesses shared with it
  // the step the person opened by hand (null = where they are); coming back from Google opens step 3, live or not
  const [view, setView] = useState(() => {
    if (!new URLSearchParams(window.location.search).get('connection')) return null;
    try { return Number(sessionStorage.getItem(RETURN_STEP)) || 3; } catch (e) { return 3; }
  });
  const currentKey = `${ONBOARDING_FLAG}:current:${account?.id}`;
  const [queue, setQueue] = useState([]); // added together with the one being set up, not set up yet
  const [finished, setFinished] = useState(null); // the business just fully onboarded, when the page has moved on to the next one

  const load = useCallback(async () => {
    if (!account) return;
    try {
      const list = await api('/businesses');
      // a self-signed-up account's business is the one it OWNS; one merely shared with it is not it (unless picked on step 2)
      const mine = many ? null : list.find((b) => String(b.owner_id) === String(account.id));
      setOwns(Boolean(mine));
      // inside the app the page works on the project chosen in the switcher, except right after Google sent the person back or while a new one is added
      const back = new URLSearchParams(window.location.search).get('connection');
      if (many && stored(currentKey) && !back && list.some((b) => b.id === chosenProjectId())) store(currentKey, String(chosenProjectId()));
      const first = mine || list.find((b) => String(b.id) === stored(currentKey));
      if (!first) { setBusiness(null); setLive(false); setAnalysis(null); setMark(0); return null; }
      const [full, saved] = await Promise.all([api(`/businesses/${first.id}`), api(`/businesses/${first.id}/autopilot`)]);
      setLive(Boolean(saved.settings?.enabled));
      setAutomation(saved.settings);
      setMark(Number(stored(`${ONBOARDING_FLAG}:${first.id}`)) || 0);
      setBusiness(full);
      const read = await readAnalysis(first.id);
      setAnalysis(read);
      setError('');
      // Fully onboarded = Google connected, every check finished and automation on (website and WhatsApp are optional)
      return { id: full.id, name: full.name, done: Boolean(saved.settings?.enabled && full.gbp_location && complete(read, embedded ? GMB_CHECKS : CHECKS)), canAdd: many || !mine };
    } catch (e) { setError(e.message); }
  }, [account?.id, many]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = async (id) => {
    store(currentKey, String(id));
    setQueue((q) => q.filter((b) => b.id !== id));
    setView(null);
    setFinished(null);
    if (embedded && (await choose(id)) === false) return; // the sidebar follows the business being set up; without the switch code nothing changes
    await load();
  };
  const another = () => { store(currentKey, ''); setView(null); setFinished(null); setBusiness(undefined); load(); };
  // Inside the app, a fully onboarded business leaves the page ready for the next one (where the account may add one).
  const moveOn = (state) => {
    if (!embedded || !state?.done || !state.canAdd) return;
    another();
    setFinished({ id: state.id, name: state.name });
  };
  useEffect(() => {
    const back = new URLSearchParams(window.location.search).get('connection'); // just back from Google: stay on this business
    load().then((state) => { if (!back) moveOn(state); });
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (many && picked && business && picked.id !== business.id) { setView(null); load(); } }, [picked?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const analysed = Boolean(analysis && complete(analysis, embedded ? GMB_CHECKS : CHECKS));
  const canAdd = many || !owns; // a team member adds any number; a self-signed-up account only its first

  const passed = (n) => { const m = Math.max(mark, n); store(`${ONBOARDING_FLAG}:${business.id}`, String(m)); setMark(m); load(); };
  // The step in use, 1 to 5; 6 = live.
  const step = !account ? 1 : !business ? 2 : live ? 6 : mark >= 4 ? 5 : mark >= 3 ? 4 : embedded && !business.goals?.length ? 2 : 3;
  // A tick means it happened: a skipped connection or an analysis still running is not ticked.
  const connected = Boolean(business?.gbp_location);
  const reached = [true, step > 1, step > 2, step > 3 && connected, step > 3 && analysed, step > 3 && analysed, step > 5, step > 5];

  // Inside the app every step can be opened. After its Continue: the next one, while still behind where the person is.
  const after = (n) => setView(n + 1 < step ? n + 1 : null);
  // Several profiles added at once: set up the first now, keep the rest listed to do after it.
  const added = async ([first, ...rest]) => {
    const list = rest.length ? await api('/businesses').catch(() => []) : [];
    setQueue(list.filter((b) => rest.includes(b.id)));
    await saved(first);
    setView(2);
  };
  // the public page: the card of the current step
  const body = (n) => {
    if (n === 1) return <AccountStep onSignedIn={onSignedIn} />;
    if (n === 2) return <BusinessStep onSaved={saved} pickExisting={canAdd} />;
    if (n === 3) return <ConnectStep business={business} onChanged={load} onDone={() => passed(3)} />;
    if (n === 4) return <AnalysisCard business={business} onDone={() => passed(4)} />;
    return <ActivateCard business={business} current={automation} ready={analysed} onDone={load} />;
  };
  // inside the app: any step can be opened
  const appBody = (n) => {
    const back = n > 1 ? () => setView(n - 1) : null;
    if (n === 1) return <GoogleStep business={business} single={!many} canAdd={canAdd} onAdded={added} onOpen={saved} onNew={another} onNext={() => after(1)} onManual={business ? null : () => setView(2)} />;
    if (!business) return n === 2 ? <BusinessStep onSaved={saved} /> : (
      <div className="space-y-3 py-6 text-center">
        <Lock size={22} className="mx-auto text-slate-400" />
        <p className="text-13 text-slate-600">Add your business first. This step works on that business.</p>
        <button type="button" className="text-13 font-semibold text-violet-700 hover:underline cursor-pointer" onClick={() => setView(1)}>Go to Google Profile</button>
      </div>
    );
    if (n === 2) return <DetailsStep business={business} onSaved={load} onNext={() => after(2)} onBack={back} />;
    if (n === 3) return <IntegrationsStep business={business} onChanged={load} onGoogle={() => setView(1)} onNext={() => { passed(3); after(3); }} onBack={back} />;
    if (n === 4) return <AnalysisStep business={business} onNext={() => { passed(4); after(4); }} onBack={back} />;
    return <ActivateStep business={business} onBack={back} onDone={async () => { const first = !live; const state = await load(); setView(null); if (first) moveOn(state); }} />;
  };

  const home = step === 6 ? null : business ? step : 1; // where the person is: a new business starts from Google
  const shown = view ?? home; // null = the live summary
  const titles = ['Google Profile', 'Business Details', 'Website & Integrations', 'AI Analysis', 'Automation'];
  const about = ['Connect Google and choose your business', 'Check the details and pick your main goal', 'Add your website and see what else is connected', 'We check your Google Business Profile and plan its growth', ABOUT[4]];
  const states = [connected, Boolean(business?.goals?.length), Boolean(business) && (mark >= 3 || live), analysed, live].map((done, i) => (done ? 'done' : i > 1 && !business ? 'locked' : 'todo'));
  const notes = [business && !connected ? 'Not connected' : null, business && !business.goals?.length ? 'Choose a goal' : null, null, business && !analysed && step > 4 ? 'Not finished' : null, null];

  const steps = (
    <>
      <Problem text={error} />

      {account && business === undefined ? <p className="flex justify-center"><Loader2 className="animate-spin text-violet-600" /></p> : step === 6 ? (
        <div className="mx-auto max-w-md rounded-2xl border border-emerald-200 bg-white p-6 text-center shadow-sm">
          <Rocket className="mx-auto text-emerald-600" size={36} />
          <h2 className="mt-2 text-lg font-extrabold">Your business is live</h2>
          <p className="mt-1 text-13 text-slate-600">Automation is on for {business.name}. New drafts appear in your approval queue.</p>
          <Link className={`${primary} mt-4`} to="/gmb-automation">Open my dashboard <ArrowRight size={14} /></Link>
          {canAdd && <button type="button" className={`${secondary} mt-2`} onClick={another}>Set up another business</button>}
        </div>
      ) : (
        <ol className="mx-auto grid max-w-[1500px] items-start gap-3 lg:grid-cols-5">
          {TITLES.map((title, i) => {
            const n = i + 1;
            const current = n === step;
            const note = n === 3 && !connected ? 'Google not connected' : n === 4 && !analysed ? 'Still running' : null; // passed, but not finished
            return (
              <li key={title} aria-current={current ? 'step' : undefined} className={`rounded-2xl border bg-white p-3.5 ${current ? 'border-violet-500 shadow-lg shadow-violet-200/60' : 'hidden border-slate-200 lg:block'}`}>
                <div className="mb-3 flex items-center gap-2">
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-12 font-bold ${n < step && !note ? 'bg-emerald-500 text-white' : current ? 'bg-violet-600 text-white' : 'bg-violet-100 text-violet-500'}`}>{n < step && !note ? <Check size={15} /> : `0${n}`}</span>
                  <h2 className="text-13 font-bold leading-tight">{title}</h2>
                </div>
                {current ? body(n) : (
                  <div className="space-y-2 py-4 text-center text-12 text-slate-400">
                    {n < step ? <p className={`font-semibold ${note ? 'text-amber-700' : 'text-emerald-700'}`}>{note || 'Done'}</p> : <><Lock size={16} className="mx-auto" /><p>{ABOUT[i]}</p></>}
                  </div>
                )}
                {n === 3 && current && <div className="mt-3 flex items-center justify-center gap-3 text-11 text-slate-400"><span className="font-bold">G</span><span>WordPress</span><MessageCircle size={13} /><Calendar size={13} /><span className="inline-flex items-center"><Plus size={11} />More</span></div>}
              </li>
            );
          })}
        </ol>
      )}

      <ol className="mx-auto mt-6 flex max-w-[1500px] items-start overflow-x-auto pb-2" aria-label="Progress">
        {PROGRESS.map((name, i) => (
          <li key={name} className="relative min-w-[92px] flex-1 text-center">
            {i > 0 && <span className={`absolute right-1/2 top-2.5 h-0.5 w-full ${reached[i] ? 'bg-violet-500' : 'bg-slate-200'}`} />}
            <span className={`relative z-10 mx-auto grid h-5 w-5 place-items-center rounded-full ${reached[i] ? 'bg-violet-600 text-white' : 'border-2 border-slate-200 bg-white'}`}>{reached[i] && <Check size={11} />}</span>
            <span className={`mt-1 block text-11 ${reached[i] ? 'font-semibold text-slate-800' : 'text-slate-400'}`}>{name}</span>
          </li>
        ))}
      </ol>
    </>
  );

  if (embedded) return (
    <SeoShell portfolio hideSwitcher needsBusiness={false} title="GMB Onboarding" subtitle="Connect a business, check it and switch on automation.">
      {business === undefined ? (
        <div className="space-y-3 py-10 text-center">
          {error ? (<><Problem text={error} /><button type="button" className="text-13 font-semibold text-violet-700 hover:underline cursor-pointer" onClick={() => { setError(''); load(); }}>Try again</button></>)
            : <Loader2 className="mx-auto animate-spin text-violet-600" />}
        </div>
      ) : (
        <div className="mx-auto max-w-[1180px] space-y-4">
          <Problem text={error} />
          {finished && !business && (
            <div role="status" className="flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-3.5">
              <Check size={18} className="shrink-0 text-emerald-600" />
              <p className="min-w-0 flex-1 text-13 text-emerald-900"><b>{finished.name}</b> is fully onboarded. You can add your next business below.</p>
              <button type="button" className="text-12 font-semibold text-emerald-800 hover:underline cursor-pointer" onClick={() => saved(finished.id)}>View {finished.name}</button>
              <Link className="text-12 font-semibold text-emerald-800 hover:underline" to="/gmb-automation?tab=queue">Open approval queue</Link>
            </div>
          )}
          {queue.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl border border-violet-200 bg-violet-50 px-5 py-3 text-12 text-violet-900">
              <span className="font-bold">Also added, to set up next:</span>
              {queue.map((b) => <button key={b.id} type="button" className="font-semibold underline cursor-pointer" onClick={() => saved(b.id)}>{b.name}</button>)}
            </div>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-[270px_minmax(0,1fr)]">
            <SideSteps titles={titles} subtitles={about} shown={shown} states={states} notes={notes} onOpen={setView} onOverview={step === 6 ? () => setView(null) : null} />
            <div className="min-w-0">
              {shown === null ? (
                <LiveSummary business={business} settings={automation} goTo={setView}
                  onConnect={canAdd ? async () => { store(currentKey, ''); try { await goToGoogle(1); } catch (e) { setError(e.message); } } : null}
                  checks={GMB_CHECKS.map(([, ready, short]) => ({ short, ok: Boolean(analysis && ready(analysis)) }))} />
              ) : (
                <StepPanel key={`${business?.id || 'new'}-${shown}`} step={shown} title={titles[shown - 1]} about={about[shown - 1]}>{appBody(shown)}</StepPanel>
              )}
            </div>
          </div>
        </div>
      )}
    </SeoShell>
  );

  return (
    <div className="min-h-screen bg-gradient-to-b from-violet-50 to-white px-3 py-6 text-slate-900">
      <header className="mx-auto mb-5 max-w-[1500px] text-center">
        <div className="mb-2 flex items-center justify-center gap-2">
          <img src="/bevisibe-mark.png" alt="" className="h-9 w-9 object-contain" />
          <span className="text-xl font-extrabold">bevisibe</span>
        </div>
        <h1 className="text-2xl font-extrabold">Business Onboarding Process</h1>
        <p className="text-13 text-slate-600">From Sign Up to Automated Growth in 5 Simple Steps</p>
        <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-violet-100 px-3 py-1 text-12 font-semibold text-violet-800"><Rocket size={13} /> Get Your Business Live in Minutes</span>
        {account && <p className="mt-2 text-12 text-slate-500">Signed in as {account.email} · <button type="button" className="font-semibold text-violet-700 cursor-pointer" onClick={onLogout}>Sign out</button></p>}
      </header>

      {steps}
      {account && step < 6 && <p className="mt-3 text-center text-12"><Link className="text-slate-500 hover:text-violet-700" to="/dashboard">Go to dashboard</Link></p>}
    </div>
  );
}
