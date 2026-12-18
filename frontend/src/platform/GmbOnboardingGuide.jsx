import React, { useEffect, useState } from 'react';
import { Check, AlertTriangle, PlugZap, Search, Plus, MapPin, ArrowRight, ArrowLeft, LayoutDashboard } from 'lucide-react';
import { Button, ErrorNote, useAction, refreshBusinesses } from './SeoUi';
import { api, useApi } from './seoApi';
import { VerifyPill } from './GbpAccounts';

/**
 * Connecting Google accounts, step by step: check setup, sign in, allow access, add new businesses, finish.
 * Every value comes from the backend (/connections/google/setup, /connections, /connections/{id}/locations).
 * Nothing here is example data.
 */

// Other Google services the same sign-in covers (backend `permissions` of GET /connections).
const OTHERS = [
  ['search_console', 'Google Search Console', 'Search queries, clicks and positions of the website.'],
  ['analytics', 'Google Analytics', 'Website traffic for the Traffic & Market pages.'],
  ['google_ads', 'Google Ads', 'Ad account data for the Ad pages.'],
  ['send_email', 'Gmail', 'Sending email from the connected account.']
];
const STEPS = [
  ['Connect Google account', 'The account that manages the profile'],
  ['Choose business', 'Pick which profiles to onboard'],
  ['Other connections', 'Search Console, Analytics and more'],
  ['Finish', 'What was onboarded']
];

function Rail({ current, done, onPick }) {
  return (
    <ol className="space-y-1">
      {STEPS.map(([label, hint], i) => {
        const cur = i === current;
        return (
          <li key={label}>
            <button type="button" onClick={() => onPick(i)} className={`w-full flex items-center gap-3 rounded px-3 py-2.5 text-left cursor-pointer ${cur ? 'bg-indigo-50 ring-1 ring-inset ring-indigo-200' : 'hover:bg-slate-50'}`}>
              <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-12 font-semibold ring-1 ring-inset ${cur ? 'bg-indigo-600 text-white ring-indigo-600' : done[i] ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-white text-slate-400 ring-slate-300'}`}>{done[i] && !cur ? <Check size={14} /> : i + 1}</span>
              <span className="min-w-0"><span className={`block text-13 ${cur ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{label}</span><span className="block text-11.5 text-slate-500 truncate">{hint}</span></span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const SkList = () => <p className="text-13 text-slate-500">Loading from Google…</p>; // the shared skeleton draws nothing, so say what is happening
const ROLE = { PRIMARY_OWNER: 'Primary owner', OWNER: 'Owner', MANAGER: 'Manager', SITE_MANAGER: 'Site manager' };

/** Every Business Profile the connected Google accounts can access, in one list. Not-onboarded ones come first and can be ticked; the onboarded ones are folded away. */
function Locations({ connections, onAdded, toast, onConnect, onDone }) {
  const [state, setState] = useState({ loading: true, error: '', items: [] });
  const [sel, setSel] = useState([]);
  const [busy, error, run] = useAction();
  const ids = connections.map(c => c.id).join(',');
  const load = async () => {
    try {
      const lists = await Promise.all(connections.map(c => api(`/connections/${c.id}/locations`).then(rows => rows.map(l => ({ ...l, _conn: c.id })))));
      const seen = new Set();
      const items = lists.flat().filter(l => (seen.has(l.gbp_location) ? false : (seen.add(l.gbp_location), true))); // the same profile can be reachable from several accounts
      setState({ loading: false, error: '', items });
    } catch (e) { setState({ loading: false, error: e.message || 'Could not read the Business Profiles from Google.', items: [] }); }
  };
  useEffect(() => { setState(s => ({ ...s, loading: true })); load(); }, [ids]); // eslint-disable-line react-hooks/exhaustive-deps
  if (state.loading && !state.items.length) return <SkList />;
  if (state.error) return <ErrorNote>{state.error}</ErrorNote>;
  const fresh = state.items.filter(l => !l.imported);
  const toggle = (id) => setSel(x => (x.includes(id) ? x.filter(y => y !== id) : [...x, id]));
  const add = () => run('import', async () => {
    const byConn = {};
    state.items.filter(l => sel.includes(l.gbp_location)).forEach(l => { (byConn[l._conn] = byConn[l._conn] || []).push(l.gbp_location); });
    let count = 0;
    for (const [cid, locations] of Object.entries(byConn)) {
      const out = await api(`/connections/${cid}/import`, { method: 'POST', body: { locations } });
      out.forEach(o => { count += 1; if (o.name) onAdded(o.name); });
    }
    await refreshBusinesses(); setSel([]); await load();
    toast(`${count} business${count === 1 ? '' : 'es'} onboarded: synced and audited`);
    if (count) onDone();
  });
  const Row = ({ l }) => {
    const on = sel.includes(l.gbp_location);
    return (
      <label className={`group flex items-center gap-4 rounded-xl p-4 ring-1 ring-inset cursor-pointer transition ${on ? 'bg-indigo-50/70 ring-indigo-400 shadow-sm' : 'bg-white ring-slate-200 hover:ring-indigo-300 hover:shadow-sm'}`}>
        <input type="checkbox" className="sr-only" checked={on} onChange={() => toggle(l.gbp_location)} />
        <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl text-16 font-bold ${on ? 'bg-indigo-600 text-white' : 'bg-indigo-50 text-indigo-700'}`}>{(l.name || '?').trim().charAt(0).toUpperCase()}</span>
        <div className="flex-1 min-w-0">
          <div className="text-15 font-semibold text-slate-900 truncate">{l.name}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-12.5 text-slate-500 min-w-0"><MapPin size={13} className="shrink-0 text-slate-400" /><span className="truncate">{l.address || 'Service-area business (no street address)'}</span></div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {l.primary_category && <span className="text-11.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{l.primary_category}</span>}
            {(ROLE[l.account_role] || l.account_role) && <span className="text-11.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{ROLE[l.account_role] || l.account_role}</span>}
            <VerifyPill state={l.verification} />
          </div>
        </div>
        <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full ring-2 ring-inset ${on ? 'bg-indigo-600 ring-indigo-600 text-white' : 'bg-white ring-slate-300 text-transparent group-hover:ring-indigo-300'}`}><Check size={14} /></span>
      </label>
    );
  };
  return (
    <div>
      {!state.items.length ? <p className="text-13 text-slate-600">No Business Profile found on the connected Google account{connections.length === 1 ? '' : 's'}.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <span className="text-13 text-slate-600 mr-auto">{fresh.length ? <><b className="text-slate-900">{fresh.length}</b> business{fresh.length === 1 ? '' : 'es'} ready to onboard</> : 'Nothing new to onboard'}</span>
            {fresh.length > 1 && <button type="button" onClick={() => setSel(sel.length === fresh.length ? [] : fresh.map(l => l.gbp_location))} className="text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer">{sel.length === fresh.length ? 'Clear selection' : 'Select all'}</button>}
          </div>
          {fresh.length > 0 ? <div className="space-y-2">{fresh.map(l => <Row key={l.gbp_location} l={l} />)}</div> : (
            <div className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 px-5 py-6 text-center">
              <div className="text-14 font-semibold text-slate-800">No new business to onboard</div>
              <p className="mt-1 text-12.5 text-slate-500">The businesses on your connected Google accounts are already in the dashboard. To onboard another one, connect the Google account that manages it.</p>
              <div className="mt-3"><Button icon={PlugZap} onClick={onConnect}>Connect another Google account</Button></div>
            </div>
          )}
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
      {fresh.length > 0 && <div className="mt-5 flex flex-wrap items-center gap-3"><Button variant="primary" icon={Plus} busy={busy === 'import'} disabled={!sel.length} onClick={add}>{sel.length ? `Onboard ${sel.length} business${sel.length === 1 ? '' : 'es'}` : 'Select a business to onboard'}</Button><span className="text-12 text-slate-500">Each is synced from Google and audited when added.</span></div>}
    </div>
  );
}

function Title({ children, sub }) {
  return <div className="mb-5"><h2 className="text-18 font-semibold text-slate-900">{children}</h2>{sub && <p className="mt-1 text-13 text-slate-600">{sub}</p>}</div>;
}

export default function GmbOnboardingGuide({ onConnect, onFind, onCreate, canCreate, onDashboard, toast }) {
  const conns = useApi('/connections');
  const [picked, setPicked] = useState(null);
  const [newlyAdded, setNewlyAdded] = useState([]);

  if (!conns.data && !conns.error) return <div className="ai-glass-card rounded p-6"><SkList rows={4} /></div>;
  if (conns.error) return <div className="ai-glass-card rounded p-6 text-13 text-red-700">{conns.error.message}</div>;

  const active = (conns.data || []).filter(c => c.status === 'active');
  const withProfile = active.filter(c => c.permissions?.business_profile);
  const missing = OTHERS.filter(([k]) => !active.some(c => c.permissions?.[k]));
  const done = [withProfile.length > 0, newlyAdded.length > 0, newlyAdded.length > 0 && missing.length === 0, newlyAdded.length > 0];
  const current = picked ?? (withProfile.length ? 1 : 0);
  const go = (i) => setPicked(Math.max(0, Math.min(STEPS.length - 1, i)));
  const Nav = ({ next, nextLabel = 'Continue', nextDisabled }) => (
    <div className="mt-7 pt-5 border-t border-slate-100 flex items-center gap-3">
      {current > 0 && <Button icon={ArrowLeft} onClick={() => go(current - 1)}>Back</Button>}
      {next && <Button variant="primary" icon={ArrowRight} disabled={nextDisabled} onClick={() => go(current + 1)}>{nextLabel}</Button>}
    </div>
  );

  return (
    <div className="ai-glass-card rounded overflow-hidden grid grid-cols-1 lg:grid-cols-[280px_1fr]">
      <div className="p-4 lg:border-r border-b lg:border-b-0 border-slate-100 bg-slate-50/60"><Rail current={current} done={done} onPick={go} /></div>

      <div className="p-6 lg:p-8 min-h-[420px]">
        {current === 0 && (
          <div>
            <Title sub="Sign in with the Google account that owns or manages the business's Google Business Profile. Google opens, you allow access, and you come back here.">Connect Google account</Title>
            <Button variant="primary" icon={PlugZap} onClick={onConnect}>Connect Google account</Button>
            <p className="mt-3 text-12.5 text-slate-500">On Google's screen, tick every permission. They cover the Business Profile, Search Console, Analytics, Ads and Gmail, so you connect once.</p>
            <div className="mt-5 flex flex-wrap gap-x-5 gap-y-1 text-12.5 text-slate-500">
              <span>No Google sign-in yet?</span>
              <button type="button" onClick={onFind} className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline cursor-pointer"><Search size={12} /> Find a profile by email (public data only)</button>
              <button type="button" disabled={!canCreate} onClick={onCreate} title={canCreate ? undefined : 'Pick or add a project first'} className="inline-flex items-center gap-1 font-semibold text-indigo-700 hover:underline cursor-pointer disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"><Plus size={12} /> Create a new profile</button>
            </div>
            <Nav next nextDisabled={!withProfile.length} />
          </div>
        )}

        {current === 1 && (
          <div>
            <Title sub="Pick the Business Profiles from your connected Google accounts that you want to manage here.">Choose businesses to onboard</Title>
            {!withProfile.length ? <p className="text-13 text-slate-500">Connect a Google account first (step 1).</p> : (
              <div className="space-y-3">
                <Locations connections={withProfile} toast={toast} onConnect={onConnect} onDone={() => go(2)} onAdded={(n) => setNewlyAdded(a => [...a, n])} />
              </div>
            )}
            <Nav />
          </div>
        )}

        {current === 2 && (
          <div>
            <Title sub="Checks which other Google services the connected account has allowed. Anything not connected can be added by connecting the account again.">Other connections</Title>
            {!active.length ? <p className="text-13 text-slate-500">Connect a Google account first (step 1).</p> : (
              <div className="space-y-4">
                <ul className="rounded ring-1 ring-inset ring-slate-200 bg-white divide-y divide-slate-100">
                  {[['business_profile', 'Google Business Profile', 'Reviews, posts, photos and profile details.'], ...OTHERS].map(([k, label, why]) => (
                    <li key={k} className="flex items-center gap-3 px-4 py-2.5">
                      <div className="flex-1 min-w-0"><div className="text-13 font-semibold text-slate-900">{label}</div><div className="text-12 text-slate-500">{why}</div></div>
                      {active.some(c => c.permissions?.[k])
                        ? <span className="inline-flex items-center gap-1 text-12.5 font-semibold text-emerald-700"><Check size={14} />Connected</span>
                        : <span className="inline-flex items-center gap-1 text-12.5 font-semibold text-amber-700"><AlertTriangle size={14} />Not connected</span>}
                    </li>
                  ))}
                </ul>
                {missing.length > 0 && <div className="flex flex-wrap items-center gap-3"><Button icon={PlugZap} onClick={onConnect}>Connect the missing ones</Button><span className="text-12 text-slate-500">Sign in again and tick every box on Google's screen.</span></div>}
              </div>
            )}
            <Nav next nextLabel={missing.length ? 'Skip for now' : 'Continue'} />
          </div>
        )}

        {current === 3 && (
          <div>
            <Title sub={newlyAdded.length ? 'Reviews, posts, photos and performance now load from Google.' : 'Onboard a business in step 2 to finish.'}>{newlyAdded.length ? `${newlyAdded.length} new business${newlyAdded.length === 1 ? '' : 'es'} onboarded` : 'No new business added yet'}</Title>
            {newlyAdded.length > 0 && (
              <>
                <ul className="text-13 text-slate-800 space-y-1">{newlyAdded.map((n, i) => <li key={i} className="flex items-center gap-2"><Check size={14} className="text-emerald-600" />{n}</li>)}</ul>
                <p className="mt-4 text-12.5 text-slate-500">A profile you created yourself stays hidden on Google Search and Maps until verified (postcard, phone, email or video). Do that in the project's Settings.</p>
                <div className="mt-6 flex flex-wrap gap-3"><Button variant="primary" icon={LayoutDashboard} onClick={onDashboard}>Open GMB Dashboard</Button><Button icon={Plus} onClick={() => go(1)}>Add another</Button></div>
              </>
            )}
            {!newlyAdded.length && <Nav />}
          </div>
        )}
      </div>
    </div>
  );
}
