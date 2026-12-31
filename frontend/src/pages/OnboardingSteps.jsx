import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, BarChart3, Camera, Check, ChevronDown, Globe, Loader2, Lock, Mail, MapPin, Megaphone, MessageCircle, Plus, Rocket, Search, Store } from 'lucide-react';
import { api } from '../platform/seoApi';
import { refreshBusinesses, useSeoBusiness, useToast } from '../platform/SeoUi';
import { GbpAccounts, VerifyPill } from '../platform/GbpAccounts';
import CreateOnGoogle from '../platform/GbpCreate';
import { CATEGORIES, GMB_CHECKS, GOALS, GOOGLE_SERVICES, goToGoogle, input, label, ONBOARDING_FLAG, planFromChecks, readAnalysis, startGmbAnalysis } from './onboardingShared';

/** The five steps inside the app. Each is one list or form, then one footer: Back on the left, the way forward on the right. */

const main = 'inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-13 font-semibold text-white hover:bg-violet-700 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
const plain = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-13 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer';
const textLink = 'font-semibold text-violet-700 hover:underline cursor-pointer';
const list = 'divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200';

const Problem = ({ text }) => (text ? <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-12 text-rose-700">{text}</p> : null);
const Warning = ({ children }) => <p className="rounded-lg bg-amber-50 px-3 py-2 text-12 text-amber-800">{children}</p>;
const Busy = () => <p className="flex justify-center py-6"><Loader2 className="animate-spin text-violet-600" /></p>;

function Footer({ onBack, note, children }) {
  return (
    <div className="-mx-6 !-mb-6 !mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/60 px-6 py-4">
      {onBack ? <button type="button" className="inline-flex items-center gap-1 text-13 font-semibold text-slate-600 hover:text-violet-700 cursor-pointer" onClick={onBack}><ArrowLeft size={14} /> Back</button> : <span />}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
        {note && <span className="text-12 text-slate-500">{note}</span>}
        {children}
      </div>
    </div>
  );
}

const Item = ({ icon: Icon, title, text, tone = 'violet', children }) => (
  <li className="flex flex-wrap items-center gap-3 px-4 py-3">
    <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tone === 'green' ? 'bg-emerald-50 text-emerald-600' : tone === 'gray' ? 'bg-slate-100 text-slate-400' : 'bg-violet-50 text-violet-600'}`}><Icon size={17} /></span>
    <div className="min-w-0 flex-1">
      <div className="text-13 font-semibold text-slate-900">{title}</div>
      <div className="break-words text-12 text-slate-500">{text}</div>
    </div>
    {children}
  </li>
);

const Connected = ({ text = 'Connected' }) => <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-11 font-bold text-emerald-700"><Check size={12} />{text}</span>;
const Muted = ({ text }) => <span className="rounded-full bg-slate-100 px-2.5 py-1 text-11 font-semibold text-slate-500">{text}</span>;

/* ---------- 1. Google profile ---------- */

// Only the accounts signed in to during this onboarding are shown: a new visit starts again at "Connect with Google".
// (The server keeps each connection, because posting and review replies use it.)
function connectedNow() {
  const key = `${ONBOARDING_FLAG}:accounts`;
  const id = Number(new URLSearchParams(window.location.search).get('connection'));
  try {
    if (!id) { sessionStorage.removeItem(key); return []; }
    const ids = [...new Set([...JSON.parse(sessionStorage.getItem(key) || '[]'), id])];
    sessionStorage.setItem(key, JSON.stringify(ids));
    return ids;
  } catch (e) { return id ? [id] : []; }
}

/**
 * Connect Google, then one list of every Business Profile the connected accounts own or manage.
 * With a `business` that has no profile yet, the chosen one is linked to it. `single` accounts pick one; others may add several.
 */
export function GoogleStep({ business, single, canAdd, onAdded, onOpen, onManual, onNew, onNext }) {
  const [connected] = useState(connectedNow);
  const [accounts, setAccounts] = useState(null);
  const [profiles, setProfiles] = useState(null);
  const [picked, setPicked] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [finding, setFinding] = useState(false);
  const [creating, setCreating] = useState(false);
  const [toast, toastNode] = useToast();
  const linked = Boolean(business?.gbp_location);
  const one = single || Boolean(business);

  const read = useCallback(async () => {
    try {
      const all = (await api('/connections')).filter((c) => connected.includes(c.id) && c.status === 'active' && c.permissions?.business_profile);
      setAccounts(all);
      // one account Google refuses must not hide the others
      const results = await Promise.allSettled(all.map((c) => api(`/connections/${c.id}/locations`).then((rows) => rows.map((l) => ({ ...l, account: c.id })))));
      const failed = results.map((r, i) => (r.status === 'rejected' ? `${all[i].email}: ${r.reason.message}` : null)).filter(Boolean);
      const seen = new Set(); // one profile can be reachable from several accounts
      setProfiles(results.flatMap((r) => r.value || []).filter((l) => !seen.has(l.gbp_location) && seen.add(l.gbp_location)));
      setError(failed.join(' '));
    } catch (e) { setError(e.message); setAccounts((a) => a || []); setProfiles([]); }
  }, [connected]);
  useEffect(() => { if (!linked) read(); }, [read, linked]);

  if (linked) return (
    <div>
      <ul className={list}>
        <Item icon={Store} tone="green" title={business.name} text={business.address || business.city || 'Service-area business'}><Connected /></Item>
      </ul>
      <Footer>
        {canAdd && <button type="button" className={plain} onClick={onNew}><Plus size={14} /> Onboard another business</button>}
        <button type="button" className={main} onClick={onNext}>Continue <ArrowRight size={14} /></button>
      </Footer>
    </div>
  );

  const connect = async () => {
    setBusy('google'); setError('');
    try { await goToGoogle(1); } catch (e) { setError(e.message); setBusy(''); }
  };
  if (!accounts) return <Busy />;

  const fresh = (profiles || []).filter((l) => !l.imported);
  const ordered = [...fresh, ...(profiles || []).filter((l) => l.imported && l.business_id), ...(profiles || []).filter((l) => l.imported && !l.business_id)];
  const toggle = (id) => setPicked((p) => (one ? [id] : p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const add = async () => {
    setBusy('add'); setError('');
    try {
      const ids = [];
      for (const account of accounts) {
        const locations = fresh.filter((l) => l.account === account.id && picked.includes(l.gbp_location)).map((l) => l.gbp_location);
        if (!locations.length) continue;
        const out = await api(`/connections/${account.id}/import`, { method: 'POST', body: { locations, business_id: business?.id || null } });
        out.forEach((b) => ids.push(b.id));
      }
      if (!ids.length) throw new Error('Nothing was added: the chosen profile may already belong to another account.');
      await refreshBusinesses();
      window.history.replaceState({}, '', window.location.pathname);
      await onAdded(ids);
    } catch (e) { setError(e.message); setBusy(''); }
  };
  const other = [
    ['Find by email', () => setFinding((f) => !f)],
    business && ['Create it on Google', () => setCreating(true)],
    onManual && ['Add by hand', onManual]
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      {business && <p className="rounded-lg bg-violet-50 px-3 py-2 text-13 text-violet-900">Choose the Google profile that belongs to <b>{business.name}</b>.</p>}

      {accounts.length === 0 ? (
        <div className="space-y-3 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <Store size={30} className="mx-auto text-violet-600" />
          <p className="mx-auto max-w-md text-13 text-slate-600">Connect the Google account that manages your Business Profile. The businesses it can access are listed here to choose from.</p>
          <button type="button" className={main} onClick={connect} disabled={Boolean(busy)}>{busy === 'google' && <Loader2 size={14} className="animate-spin" />}Connect with Google</button>
          <p className="text-12 text-slate-500">On Google's screen, tick every permission, so you connect only once.</p>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {accounts.map((c) => <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-12 text-slate-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{c.email}</span>)}
            <button type="button" className="inline-flex items-center gap-1 rounded-full border border-dashed border-violet-300 px-3 py-1 text-12 font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer" onClick={connect} disabled={Boolean(busy)}>
              {busy === 'google' ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add Google account
            </button>
          </div>

          {!profiles ? <Busy /> : (
            <>
              <p className="text-13 text-slate-600">
                {fresh.length ? <><b className="text-slate-900">{fresh.length}</b> ready to onboard{fresh.length > 1 && !one && <button type="button" className={`${textLink} ml-3`} onClick={() => setPicked(picked.length === fresh.length ? [] : fresh.map((l) => l.gbp_location))}>{picked.length === fresh.length ? 'Clear' : 'Select all'}</button>}</>
                  : ordered.length ? 'Every profile on these accounts is already added. Add another Google account to onboard a new business.'
                    : 'These accounts do not own or manage any Business Profile.'}
              </p>
              {ordered.length > 0 && (
                <ul className={list}>
                  {ordered.map((l) => {
                    const open = !l.imported;
                    const on = picked.includes(l.gbp_location);
                    const Tag = open ? 'label' : 'div';
                    return (
                      <li key={l.gbp_location}>
                        <Tag className={`flex flex-wrap items-center gap-3 px-4 py-3 ${open ? `cursor-pointer ${on ? 'bg-violet-50' : 'hover:bg-slate-50'}` : ''}`}>
                          {open && <input type={one ? 'radio' : 'checkbox'} name="profile" className="h-4 w-4 accent-violet-600" checked={on} onChange={() => toggle(l.gbp_location)} />}
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg text-14 font-bold ${l.imported && !l.business_id ? 'bg-slate-100 text-slate-400' : 'bg-violet-50 text-violet-700'}`}>{(l.name || '?').trim().charAt(0).toUpperCase()}</span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-13 font-semibold text-slate-900">{l.name}</div>
                            <div className="flex items-center gap-1 truncate text-12 text-slate-500"><MapPin size={11} className="shrink-0" /><span className="truncate">{[l.address || 'Service-area business', l.primary_category].filter(Boolean).join(' · ')}</span></div>
                          </div>
                          {open && <VerifyPill state={l.verification} />}
                          {l.imported && (l.business_id
                            ? <button type="button" className="rounded-lg border border-violet-300 px-3 py-1.5 text-12 font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer" onClick={async () => { await refreshBusinesses(); onOpen(l.business_id); }}>Open setup</button>
                            : <span title="Added by another account. Ask your admin for access." className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-11 font-semibold text-slate-500"><Lock size={11} /> Ask admin for access</span>)}
                        </Tag>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}

      <Problem text={error} />
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-12 text-slate-500">Not listed? {other.map(([text, run]) => <button key={text} type="button" className={textLink} onClick={run}>{text}</button>)}</p>
      <GbpAccounts business={business} toast={toast} open={finding} onToggle={() => setFinding(false)} onOpenBusiness={onOpen} />
      {business && creating && <CreateOnGoogle b={business} open onClose={() => { setCreating(false); read(); }} toast={toast} newOnly />}
      {toastNode}

      {(fresh.length > 0 || business) && (
        <Footer>
          {business && <button type="button" className={plain} onClick={onNext}>Skip for now</button>}
          {fresh.length > 0 && <button type="button" className={main} onClick={add} disabled={!picked.length || Boolean(busy)}>{busy === 'add' && <Loader2 size={14} className="animate-spin" />}{business ? 'Connect this profile' : picked.length > 1 ? `Add ${picked.length} businesses` : 'Set up this business'} <ArrowRight size={14} /></button>}
        </Footer>
      )}
    </div>
  );
}

/* ---------- 2. Business details ---------- */

/**
 * A change to the name, category, city or website of a Google-connected business is also sent to the live listing,
 * so those are only shown here and edited in the profile editor; the goal is bevisibe's own.
 */
export function DetailsStep({ business, onSaved, onNext, onBack }) {
  const [, choose] = useSeoBusiness();
  const linked = Boolean(business.gbp_location);
  const before = { name: business.name || '', website: business.website || '', primary_category: business.primary_category || '', city: business.city || '', goal: business.goals?.[0] || '' };
  const [form, setForm] = useState(before);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changes = {};
  for (const k of ['name', 'website', 'primary_category', 'city']) {
    let v = form[k].trim();
    if (k === 'website' && v && !/^https?:\/\//i.test(v)) v = `https://${v}`;
    if (!linked && form[k] !== before[k]) changes[k] = v;
  }
  if (form.goal !== before.goal) changes.goals = [form.goal, ...(business.goals || []).slice(1).filter((g) => g !== form.goal)];
  const dirty = Object.keys(changes).length > 0;
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      if (dirty) {
        await api(`/businesses/${business.id}`, { method: 'PATCH', body: changes });
        await refreshBusinesses();
        await onSaved();
      }
      setBusy(false);
      onNext();
    } catch (err) { setError(err.message); setBusy(false); }
  };
  const field = (k, text, extra) => <div><label className={label} htmlFor={`d-${k}`}>{text}</label><input id={`d-${k}`} className={input} value={form[k]} onChange={(e) => setForm((f) => ({ ...f, [k]: e.target.value }))} {...extra} /></div>;
  return (
    <form onSubmit={submit} className="space-y-5">
      {linked ? (
        <div className={list}>
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-4 py-2.5">
            <span className="text-12 font-semibold text-slate-600">From your Google profile</span>
            <Link className={`text-12 ${textLink}`} to="/gmb-profile/profile?sub=edit" onClick={() => choose(business.id)}>Edit in profile editor</Link>
          </div>
          {[['Business name', business.name], ['Category', business.primary_category], ['Location', business.city], ['Website', business.website]].map(([name, value]) => (
            <div key={name} className="grid gap-1 px-4 py-2.5 sm:grid-cols-[160px_1fr]"><span className="text-12 text-slate-500">{name}</span><span className={`break-words text-13 ${value ? 'font-semibold text-slate-900' : 'text-slate-400'}`}>{value || 'Not added'}</span></div>
          ))}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {field('name', 'Business Name *', { required: true, maxLength: 255 })}
          {field('website', 'Website (Optional)', { placeholder: 'yourbusiness.com' })}
          {field('primary_category', 'Business Category *', { required: true, list: 'd-categories' })}
          <datalist id="d-categories">{CATEGORIES.map((c) => <option key={c} value={c} />)}</datalist>
          {field('city', 'Location *', { required: true, placeholder: 'City' })}
        </div>
      )}
      <fieldset>
        <legend className="mb-2 text-13 font-bold text-slate-900">What do you want most?</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {GOALS.map(([value, text, Icon, about]) => {
            const on = form.goal === value;
            return (
              <button type="button" key={value} aria-pressed={on} onClick={() => setForm((f) => ({ ...f, goal: value }))}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left cursor-pointer ${on ? 'border-violet-600 bg-violet-50 ring-1 ring-violet-600' : 'border-slate-200 hover:border-violet-300'}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-violet-600 text-white' : 'bg-slate-100 text-slate-500'}`}><Icon size={17} /></span>
                <span><span className="block text-13 font-semibold text-slate-900">{text}</span><span className="block text-12 text-slate-500">{about}</span></span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <Problem text={error} />
      <Footer onBack={onBack} note={form.goal ? null : 'Choose a goal to continue'}>
        <button className={main} disabled={busy || !form.goal}>{busy && <Loader2 size={14} className="animate-spin" />}{dirty ? 'Save and continue' : 'Continue'} <ArrowRight size={14} /></button>
      </Footer>
    </form>
  );
}

/* ---------- 3. Website and integrations ---------- */

const SERVICE_ICONS = { search_console: Search, analytics: BarChart3, google_ads: Megaphone, send_email: Mail };

export function IntegrationsStep({ business, onChanged, onGoogle, onNext, onBack }) {
  const [accounts, setAccounts] = useState(null);
  const [site, setSite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api('/connections').then((all) => setAccounts(all.filter((c) => c.status === 'active'))).catch((e) => setError(e.message)); }, []);
  const has = (key) => Boolean(accounts?.some((c) => c.permissions?.[key]));
  const missing = accounts && GOOGLE_SERVICES.some(([key]) => !has(key));
  const addSite = async (e) => {
    e.preventDefault();
    const url = site.trim();
    setBusy(true); setError('');
    try {
      await api(`/businesses/${business.id}`, { method: 'PATCH', body: { website: /^https?:\/\//i.test(url) ? url : `https://${url}` } });
      await onChanged();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <ul className={list}>
        <Item icon={Globe} tone={business.website ? 'green' : 'violet'} title="Website" text={business.website || 'Lets bevisibe audit your pages and content'}>
          {business.website ? <Connected text="Added" /> : (
            <form onSubmit={addSite} className="flex w-full gap-2 sm:w-auto">
              <input className={`${input} sm:w-56`} value={site} onChange={(e) => setSite(e.target.value)} placeholder="yourbusiness.com" aria-label="Website address" required />
              <button className={plain} disabled={busy}>{busy && <Loader2 size={13} className="animate-spin" />}Add</button>
            </form>
          )}
        </Item>
        {!business.gbp_location && (
          <Item icon={Store} title="Google Business Profile" text="Needed before anything can be published">
            <button type="button" className={plain} onClick={onGoogle}>Connect</button>
          </Item>
        )}
        <Item icon={MessageCircle} tone="gray" title="WhatsApp Business" text="Customer chats, leads and campaigns"><Muted text="Coming soon" /></Item>
      </ul>

      <div>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-13 font-bold text-slate-900">Google services <span className="font-medium text-slate-400">(optional)</span></h3>
          {missing && <button type="button" className={`text-12 ${textLink}`} onClick={() => goToGoogle(3).catch((e) => setError(e.message))}>Connect the missing ones</button>}
        </div>
        <ul className={list}>
          {GOOGLE_SERVICES.map(([key, name, why]) => (
            <Item key={key} icon={SERVICE_ICONS[key]} tone={has(key) ? 'green' : 'gray'} title={name} text={why}>
              {has(key) ? <Connected /> : <Muted text={accounts ? 'Not connected' : 'Checking…'} />}
            </Item>
          ))}
        </ul>
      </div>
      <Problem text={error} />
      <Footer onBack={onBack}>
        <button type="button" className={main} onClick={onNext}>Continue <ArrowRight size={14} /></button>
      </Footer>
    </div>
  );
}

/* ---------- 4. AI analysis ---------- */

export function AnalysisStep({ business, onNext, onBack }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [asked, setAsked] = useState(false); // started here: the first records take a moment to appear
  const load = useCallback(async () => {
    try { setData(await readAnalysis(business.id)); setError(''); } catch (e) { setError(e.message); }
  }, [business.id]);
  useEffect(() => { load(); const timer = setInterval(load, 5000); return () => clearInterval(timer); }, [load]);

  // The plan is built from what the checks found, so it is (re)built once they have all finished.
  const planned = useRef(false);
  const audited = Boolean(data) && GMB_CHECKS.slice(0, -1).every(([, ready]) => ready(data));
  useEffect(() => {
    if (!audited || planned.current || !(asked || !data.tasks)) return;
    planned.current = true;
    planFromChecks(business.id).then(load).catch((e) => setError(e.message));
  }, [audited, asked, data, business.id, load]);

  const done = data ? GMB_CHECKS.filter(([, ready]) => ready(data)).length : 0;
  const all = done === GMB_CHECKS.length;
  const running = !all && (asked || Boolean(data?.gmbRunning));
  const start = async () => {
    setStarting(true); setError('');
    try { planned.current = false; await startGmbAnalysis(business.id, data); setAsked(true); await load(); } catch (e) { setError(e.message); } finally { setStarting(false); }
  };
  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1.5 flex items-baseline justify-between gap-3">
          <p className="text-13 font-bold text-slate-900">{all ? 'Your growth plan is ready' : running ? 'Analysis is running' : data?.gmbAny ? 'Some checks have not run yet' : 'Not started yet'}</p>
          <span className="text-12 text-slate-500">{done} of {GMB_CHECKS.length} checks</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Analysis progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={GMB_CHECKS.length}>
          <div className="h-full rounded-full bg-violet-600 transition-all" style={{ width: `${(done / GMB_CHECKS.length) * 100}%` }} />
        </div>
      </div>
      <ul className={list}>
        {GMB_CHECKS.map(([text, ready]) => {
          const ok = data && ready(data);
          return (
            <li key={text} className="flex items-center gap-3 px-4 py-3">
              {ok ? <span className="grid h-6 w-6 place-items-center rounded-full bg-emerald-500 text-white"><Check size={13} /></span>
                : running ? <Loader2 size={24} className="animate-spin text-violet-500" /> : <span className="h-6 w-6 rounded-full border-2 border-slate-200" />}
              <span className={`flex-1 text-13 ${ok ? 'font-semibold text-slate-900' : 'text-slate-600'}`}>{text}</span>
              <span className={`text-12 ${ok ? 'text-emerald-700' : 'text-slate-400'}`}>{ok ? 'Done' : running ? 'Working' : 'Waiting'}</span>
            </li>
          );
        })}
      </ul>
      <Problem text={error} />
      <Footer onBack={onBack}>
        {!data ? <Loader2 size={16} className="animate-spin text-violet-600" /> : all || running ? (
          <button type="button" className={main} onClick={onNext}>{running ? 'Continue while it runs' : 'Continue'} <ArrowRight size={14} /></button>
        ) : (
          <>
            <button type="button" className={plain} onClick={onNext}>{data.gmbAny ? 'Continue without them' : 'Skip for now'}</button>
            <button type="button" className={main} onClick={start} disabled={starting}>{starting && <Loader2 size={14} className="animate-spin" />}{data.gmbAny ? 'Run the missing checks' : 'Start the analysis'}</button>
          </>
        )}
      </Footer>
    </div>
  );
}

/* ---------- 5. Activate automation ---------- */

const WEEK = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];

function Switch({ name, checked, onChange }) {
  return (
    <label className="relative inline-flex shrink-0 cursor-pointer">
      <input type="checkbox" role="switch" aria-label={name} className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span aria-hidden="true" className="h-6 w-11 rounded-full bg-slate-300 transition peer-checked:bg-violet-600 peer-focus-visible:ring-2 peer-focus-visible:ring-violet-400" />
      <span aria-hidden="true" className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
    </label>
  );
}

/** One row per automation: what it does, what it is set to, who approves it. Its settings open on demand. */
function Automation({ icon: Icon, name, what, summary, badge, auto, on, onToggle, children }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="px-4 py-3">
      <div className="flex items-center gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${on ? 'bg-violet-50 text-violet-600' : 'bg-slate-100 text-slate-400'}`}><Icon size={17} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-13 font-semibold text-slate-900">{name}</span>
            {on && badge && <span className={`rounded-full px-2 py-0.5 text-11 font-semibold ${auto ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{badge}</span>}
          </div>
          <p className="text-12 text-slate-500">{what}</p>
          {on && (summary || children) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-12 text-slate-700">
              {summary && <span>{summary}</span>}
              {children && <button type="button" className={`${textLink} inline-flex items-center gap-0.5`} aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Close' : 'Change'} <ChevronDown size={12} className={open ? 'rotate-180' : ''} /></button>}
            </div>
          )}
        </div>
        <Switch name={name} checked={on} onChange={(v) => { onToggle(v); if (!v) setOpen(false); }} />
      </div>
      {on && open && children && <div className="ml-12 mt-3 space-y-3 rounded-lg bg-slate-50 p-3">{children}</div>}
    </li>
  );
}

function Plan({ perWeek, days, time, onChange }) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col text-12 font-semibold text-slate-700">Per week
          <select className={`${input} mt-1 !w-24`} value={perWeek} onChange={(e) => onChange({ perWeek: Number(e.target.value) })}>{[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
        <label className="flex flex-col text-12 font-semibold text-slate-700">Time
          <input type="time" className={`${input} mt-1 !w-32`} value={time} onChange={(e) => onChange({ time: e.target.value })} />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {WEEK.map(([v, text]) => (
          <button key={v} type="button" aria-pressed={days.includes(v)} onClick={() => onChange({ days: days.includes(v) ? days.filter((d) => d !== v) : [...days, v] })}
            className={`rounded-full border px-3 py-1 text-12 cursor-pointer ${days.includes(v) ? 'border-violet-500 bg-violet-50 font-semibold text-violet-700' : 'border-slate-200 bg-white text-slate-600'}`}>{text}</button>
        ))}
      </div>
    </>
  );
}

const Allow = ({ checked, onChange, title, rule }) => (
  <label className="flex cursor-pointer items-start gap-2.5">
    <input type="checkbox" className="mt-0.5 h-4 w-4 accent-violet-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    <span><span className="block text-12 font-semibold text-slate-800">{title}</span><span className="block text-12 text-slate-500">{rule}</span></span>
  </label>
);

const Heading = ({ children }) => <h3 className="text-12 font-bold uppercase tracking-wide text-slate-500">{children}</h3>;

export function ActivateStep({ business, onDone, onBack }) {
  const [info, setInfo] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const d = await api(`/businesses/${business.id}/autopilot`);
      const s = d.settings;
      // Already running: show what is set now. First time: one post a week, no photos, and nothing published without approval.
      const first = !s.enabled;
      setInfo(d);
      setF({ posts: first || s.posts_per_week > 0, postsPerWeek: first ? 1 : s.posts_per_week || 1, post_days: s.post_days, post_time: s.post_time, auto_posts: s.auto_posts,
        replies: s.replies, language: s.language, auto_replies: s.auto_replies,
        photos: !first && s.photos_per_week > 0, photosPerWeek: first ? 1 : s.photos_per_week || 1, photo_days: s.photo_days, photo_time: s.photo_time,
        profile: s.profile, keywords: s.keywords, client_notice: s.client_notice, client_email: d.client_email || '' });
      setError('');
    } catch (e) { setError(e.message); }
  }, [business.id]);
  useEffect(() => { load(); }, [load]);

  if (!f) return <div className="space-y-4"><Problem text={error} />{!error && <Busy />}<Footer onBack={onBack}>{error && <button type="button" className={plain} onClick={load}>Try again</button>}</Footer></div>;

  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  const running = info.settings.enabled;
  const connected = Boolean(business.gbp_location);
  const blocked = info.auto_blocked;
  const autoPosts = !blocked && f.posts && f.auto_posts;
  const autoReplies = !blocked && f.replies && f.auto_replies;
  const missingDay = (f.posts && !f.post_days.length) || (f.photos && !f.photo_days.length);
  const nothing = !(f.posts || f.replies || f.photos || f.profile || f.keywords);
  const activate = async () => {
    setBusy(true); setError('');
    try {
      await api(`/businesses/${business.id}/autopilot/settings`, { method: 'PUT', body: {
        enabled: true,
        posts_per_week: f.posts ? f.postsPerWeek : 0, post_days: f.post_days, post_time: f.post_time, auto_posts: autoPosts,
        replies: f.replies, language: f.language, auto_replies: autoReplies,
        photos_per_week: f.photos ? f.photosPerWeek : 0, photo_days: f.photo_days, photo_time: f.photo_time,
        profile: f.profile, keywords: f.keywords, client_notice: f.client_notice,
        ...(f.client_notice ? { client_email: f.client_email.trim() } : {}) // sent only when used: it is also saved as the business's contact email
      } });
      await onDone();
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const timing = (perWeek, days, time) => `${perWeek} a week · ${WEEK.filter(([v]) => days.includes(v)).map(([, t]) => t).join(', ') || 'no day picked'} · ${time}`;

  return (
    <div className="space-y-4">
      <p className={`flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-12 ${connected ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
        {connected ? <><Check size={14} className="shrink-0" /><span><b>Google Business Profile access allowed.</b> bevisibe reads reviews and performance, and publishes only what you allow here.</span></>
          : <><Lock size={14} className="shrink-0" /><span><b>Google Business Profile is not connected.</b> Nothing can be read or published until you connect it in step 1.</span></>}
      </p>

      {info.settings.paused && <Warning>Automation is paused for this business. Saving here does not resume it: resume it on the <Link className={textLink} to="/gmb-automation">GMB Automation</Link> page.</Warning>}

      <section className="space-y-2">
        <Heading>What runs for you</Heading>
        <ul className={list}>
          <Automation icon={Megaphone} name="Google posts" what="Writes posts about your services and proposes when to publish them." summary={timing(f.postsPerWeek, f.post_days, f.post_time)}
            badge={autoPosts ? 'Routine posts go out by themselves' : 'You approve'} auto={autoPosts} on={f.posts} onToggle={(posts) => set({ posts })}>
            <Plan perWeek={f.postsPerWeek} days={f.post_days} time={f.post_time} onChange={(p) => set({ ...(p.perWeek && { postsPerWeek: p.perWeek }), ...(p.days && { post_days: p.days }), ...(p.time !== undefined && { post_time: p.time }) })} />
            <p className="text-12 text-slate-500">Times are in {info.timezone}.</p>
            {!blocked && <Allow checked={f.auto_posts} onChange={(auto_posts) => set({ auto_posts })} title="Publish routine posts without asking me"
              rule="Only new posts with no price, offer, link or number in them. You can take one back until its time." />}
          </Automation>
          <Automation icon={MessageCircle} name="Review replies" what="Writes a reply for each review that waits. Checked every day." summary={`Replies in ${f.language || 'English'}`}
            badge={autoReplies ? 'Simple 5-star replies go out by themselves' : 'You approve'} auto={autoReplies} on={f.replies} onToggle={(replies) => set({ replies })}>
            <label className="flex flex-col items-start gap-1 text-12 font-semibold text-slate-700">Reply language
              <input className={`${input} !w-48`} value={f.language} maxLength={30} onChange={(e) => set({ language: e.target.value })} />
            </label>
            {!blocked && <Allow checked={f.auto_replies} onChange={(auto_replies) => set({ auto_replies })} title="Send replies to simple 5-star reviews without asking me"
              rule="Only new 5-star reviews with no complaint in them. A sent reply is public." />}
          </Automation>
          <Automation icon={Camera} name="Photo uploads" what="Spreads the photos you add on the Photos page over the coming weeks." summary={timing(f.photosPerWeek, f.photo_days, f.photo_time)}
            badge="You approve" on={f.photos} onToggle={(photos) => set({ photos })}>
            <Plan perWeek={f.photosPerWeek} days={f.photo_days} time={f.photo_time} onChange={(p) => set({ ...(p.perWeek && { photosPerWeek: p.perWeek }), ...(p.days && { photo_days: p.days }), ...(p.time !== undefined && { photo_time: p.time }) })} />
          </Automation>
          <Automation icon={Store} name="Profile improvements" what="Once a month, suggests a better description and extra services. Yours are never removed." badge="You approve" on={f.profile} onToggle={(profile) => set({ profile })} />
          <Automation icon={Search} name="Local keyword ideas" what="Every week, suggests local searches to track. Changes nothing on Google." badge="You approve" on={f.keywords} onToggle={(keywords) => set({ keywords })} />
        </ul>
        {blocked && <p className="text-12 text-slate-500">Publishing without asking is not available here. {blocked}</p>}
      </section>

      <section className="space-y-2">
        <Heading>Updates to the business owner</Heading>
        <ul className={list}>
          <Automation icon={Mail} name="Email updates" what="Emails the owner what was published or changed on the profile." summary={f.client_email || 'No email added yet'}
            on={f.client_notice} onToggle={(client_notice) => set({ client_notice })}>
            <label className="flex flex-col gap-1 text-12 font-semibold text-slate-700">Owner's email
              <input type="email" className={input} value={f.client_email} onChange={(e) => set({ client_email: e.target.value })} />
            </label>
            <p className="text-12 text-slate-500">Whoever signs in to bevisibe with this email can also open this business.</p>
            {!info.mail_ready && <Warning>Email sending is not set up on this server, so no update will arrive yet.</Warning>}
          </Automation>
        </ul>
        {f.client_notice && !f.client_email.trim() && <Warning>Press Change on Email updates and add the owner's email, or switch it off.</Warning>}
      </section>

      <p className="text-12 text-slate-500">{autoPosts || autoReplies ? 'You are allowing some items to be published without your approval. You can switch this off at any time.' : 'Nothing is published on Google until you approve it.'} Reading reviews and checking rankings also run on a schedule; they change nothing on Google.</p>
      {!info.ai_ready && <Warning>AI is not set up on this server, so no drafts can be written yet.</Warning>}
      <Problem text={error} />
      <Footer onBack={onBack} note={missingDay ? 'Pick at least one day.' : ''}>
        <button type="button" className={main} onClick={activate} disabled={busy || nothing || missingDay || (f.client_notice && !f.client_email.trim())}>
          {busy && <Loader2 size={14} className="animate-spin" />}{running ? 'Save changes' : 'Activate Automation'} <Rocket size={14} />
        </button>
      </Footer>
    </div>
  );
}
