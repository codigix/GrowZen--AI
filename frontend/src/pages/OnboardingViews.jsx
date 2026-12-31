import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, Globe, ListChecks, Lock, MapPin, Plus, Rocket, Sparkles, Store } from 'lucide-react';
import AnalysisReport from './OnboardingReport';

/** The look of onboarding inside the app: the steps down the left, one panel for the step in use, and an overview once the business is live. */

const card = 'rounded-2xl border border-slate-200 bg-white shadow-sm';

/**
 * The left column: the five steps (each one opens).
 * `states[i]`: 'done', 'todo' or 'locked' (needs a business first); `notes[i]`: what is still missing.
 */
export function SideSteps({ titles, subtitles, shown, states, notes, onOpen, onOverview }) {
  return (
    <aside className={`${card} overflow-hidden lg:sticky lg:top-4`}>
      <nav aria-label="Onboarding steps">
        <ol className="flex overflow-x-auto p-2 lg:block lg:space-y-1">
          {titles.map((title, i) => {
            const n = i + 1;
            const current = n === shown;
            const state = states[i];
            const note = notes[i];
            const ok = state === 'done';
            const dot = current ? 'bg-violet-600 text-white' : ok ? 'bg-emerald-500 text-white' : note ? 'bg-amber-100 text-amber-700 ring-1 ring-amber-300' : 'bg-slate-100 text-slate-500';
            return (
              <li key={title} className="min-w-[190px] lg:min-w-0">
                <button type="button" onClick={() => onOpen(n)} aria-current={current ? 'step' : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${current ? 'bg-violet-50 ring-1 ring-inset ring-violet-200' : 'hover:bg-slate-50'}`}>
                  <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-12 font-bold ${dot}`}>{ok && !current ? <Check size={15} /> : state === 'locked' ? <Lock size={13} /> : n}</span>
                  <span className="min-w-0">
                    <span className={`block text-13 leading-tight ${current ? 'font-bold text-slate-900' : 'font-semibold text-slate-700'}`}>{title}</span>
                    <span className="mt-0.5 block text-11 leading-snug text-slate-500">{subtitles[i]}</span>
                    {(note || ok) && <span className={`mt-0.5 block text-11 font-semibold ${note ? 'text-amber-700' : 'text-emerald-700'}`}>{note || 'Done'}</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>
      {onOverview && (
        <div className="border-t border-slate-100 p-2">
          <button type="button" onClick={onOverview} aria-current={shown === null ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left text-13 font-semibold cursor-pointer ${shown === null ? 'bg-violet-50 text-violet-900 ring-1 ring-inset ring-violet-200' : 'text-slate-700 hover:bg-slate-50'}`}>
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet-100 text-violet-700"><Rocket size={15} /></span> Overview
          </button>
        </div>
      )}
    </aside>
  );
}

export function StepPanel({ step, title, about, children }) {
  return (
    <section className={`${card} overflow-hidden`}>
      <header className="border-b border-slate-100 px-6 py-4">
        <p className="text-11 font-bold uppercase tracking-wide text-violet-600">Step {step} of 5</p>
        <h2 className="text-lg font-extrabold text-slate-900">{title}</h2>
        <p className="text-13 text-slate-500">{about}</p>
      </header>
      <div className="px-6 py-6">{children}</div>
    </section>
  );
}

const Row = ({ icon: Icon, title, detail, action }) => (
  <li className="flex flex-wrap items-center gap-3 px-5 py-3.5">
    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-50 text-amber-600"><Icon size={17} /></span>
    <div className="min-w-0 flex-1">
      <div className="text-13 font-bold text-slate-900">{title}</div>
      <div className="break-words text-12 text-slate-500">{detail}</div>
    </div>
    <button type="button" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-12 font-semibold text-amber-800 hover:bg-amber-100 cursor-pointer" onClick={action.run}>{action.label}</button>
  </li>
);

export function LiveSummary({ business, settings, checks, goTo, onConnect }) {
  const paused = Boolean(settings?.paused);
  const finished = checks.filter((c) => c.ok).length;
  const audit = finished === checks.length;
  const rows = [
    { icon: Store, title: 'Google Business Profile', ok: Boolean(business.gbp_location), detail: business.gbp_location ? 'Connected' : 'Not connected: nothing can be published yet', action: { label: 'Connect', run: () => goTo(1) } },
    { icon: Globe, title: 'Website', ok: Boolean(business.website), detail: business.website || 'No website added', action: { label: 'Add website', run: () => goTo(3) } },
    { icon: Sparkles, title: 'AI analysis and growth plan', ok: audit, detail: audit ? 'All checks finished' : `${finished} of ${checks.length} checks finished. Still to do: ${checks.filter((c) => !c.ok).map((c) => c.short).join(', ')}`, action: { label: 'Finish analysis', run: () => goTo(4) } }
  ];
  const todo = rows.filter((r) => !r.ok);
  const open = todo.length;
  const runs = [
    ['Google posts', settings?.posts_per_week ? `${settings.posts_per_week} a week` : null],
    ['Review replies', settings?.replies ? 'On' : null],
    ['Profile improvements', settings?.profile ? 'On' : null],
    ['Local keywords', settings?.keywords ? 'On' : null],
    ['Photos', settings?.photos_per_week ? `${settings.photos_per_week} a week` : null]
  ];
  const asks = !(settings?.auto_posts || settings?.auto_replies);
  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-wrap items-center gap-4 px-5 py-4`}>
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-violet-50 text-violet-600"><Rocket size={22} /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-lg font-extrabold text-slate-900">{business.name}</h2>
            <span className={`rounded-full px-2.5 py-0.5 text-11 font-bold ${paused ? 'bg-slate-100 text-slate-600' : 'bg-emerald-100 text-emerald-800'}`}>{paused ? 'Paused' : 'Live'}</span>
            {open > 0 && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-11 font-bold text-amber-800">{open} to finish</span>}
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-12 text-slate-500"><MapPin size={12} />{[business.primary_category, business.city].filter(Boolean).join(' · ') || 'No category or city yet'}</p>
        </div>
        {onConnect && <button type="button" onClick={onConnect} className="inline-flex items-center gap-2 rounded-lg border border-violet-300 bg-white px-4 py-2.5 text-13 font-semibold text-violet-700 hover:bg-violet-50 cursor-pointer"><Plus size={14} /> Connect another Google account</button>}
        <Link to="/gmb-automation" className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-4 py-2.5 text-13 font-semibold text-white hover:bg-violet-700">Open automation <ArrowRight size={14} /></Link>
      </div>

      {open > 0 && (
        <section className={card}>
          <h3 className="flex items-center gap-2 border-b border-slate-100 px-5 py-3.5 text-13 font-bold text-slate-900"><ListChecks size={15} className="text-violet-600" /> Left to finish</h3>
          <ul className="divide-y divide-slate-100">{todo.map((r) => <Row key={r.title} {...r} />)}</ul>
        </section>
      )}

      <section className={card}>
        <h3 className="border-b border-slate-100 px-5 py-3.5 text-13 font-bold text-slate-900">What runs for you</h3>
        <dl className="flex flex-wrap gap-2 px-5 py-4">
          {runs.map(([name, value]) => (
            <div key={name} className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-12 ${value ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-slate-50'}`}><dt className="text-slate-600">{name}</dt><dd className={value ? 'font-bold text-emerald-800' : 'text-slate-400'}>{value || 'Off'}</dd></div>
          ))}
        </dl>
        <p className="px-5 pb-4 text-11 text-slate-500">{asks ? 'Nothing is published on Google until you approve it.' : 'Some routine items are published without asking. Everything else waits for you.'}</p>
      </section>

      <AnalysisReport business={business} onRun={() => goTo(4)} />
    </div>
  );
}
