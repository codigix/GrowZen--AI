import React from 'react';
import { useNavigate } from 'react-router-dom';
import { PlugZap, Search, ShieldCheck, Pencil, Image, MessageSquare, TrendingUp, ArrowRight, Store, Building2, MapPinned, Sparkles } from 'lucide-react';
import { Card, Button } from './SeoUi';

/**
 * The GMB onboarding process every project follows, whatever the business.
 * Static guidance: it holds no project data. `projects` / `connected` only colour the first two stages.
 */
const STAGES = [
  { icon: PlugZap, title: 'Connect Google', text: 'Sign in with the Google account that manages the profile and allow access.', to: '/gmb-profile/onboarding', cta: 'Start onboarding' },
  { icon: Search, title: 'Add the business', text: 'Pick the profile from the account, find it by email, or create a new one.', to: '/gmb-profile/onboarding', cta: 'Choose business' },
  { icon: ShieldCheck, title: 'Audit & verify', text: 'Check verification, categories, NAP details and what is missing.', to: '/gmb-profile/gmb-audit', cta: 'Run audit' },
  { icon: Pencil, title: 'Optimise profile', text: 'Complete description, services, hours, attributes and Q&A.', to: '/gmb-profile/profile', cta: 'Edit profile' },
  { icon: Image, title: 'Photos & posts', text: 'Add logo, cover and photos, then keep a regular posting rhythm.', to: '/gmb-profile/photos', cta: 'Add media' },
  { icon: MessageSquare, title: 'Reviews & reputation', text: 'Reply to reviews and set up a simple review-request routine.', to: '/gmb-profile/reviews', cta: 'Open reviews' },
  { icon: TrendingUp, title: 'Track & report', text: 'Follow calls, directions, views and local rankings month by month.', to: '/gmb-profile/reports', cta: 'See reports' },
];

const TYPES = [
  { icon: Store, title: 'Single location', text: 'Shops, clinics, salons, restaurants with one address.' },
  { icon: Building2, title: 'Multi-location', text: 'Chains and branches: onboard each location as its own project.' },
  { icon: MapPinned, title: 'Service-area business', text: 'Plumbers, agencies, home services with no public address.' },
  { icon: Sparkles, title: 'New or unverified', text: 'No profile yet: create it, then complete verification.' },
];

export default function GmbProcessOverview({ projects = 0, connected = 0 }) {
  const navigate = useNavigate();
  const stat = (i) => (i === 0 || i === 1) && projects ? `${connected} of ${projects} projects connected` : null;
  return (
    <Card title="GMB onboarding process" subtitle="The same steps for every project, whatever type of business it is. Pick a project from the table to work on it.">
      <ol className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {STAGES.map(({ icon: Icon, title, text, to, cta }, i) => (
          <li key={title} className="relative flex flex-col rounded-xl bg-white ring-1 ring-slate-200 p-4 hover:ring-indigo-300 hover:shadow-sm transition">
            <div className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-lg bg-indigo-50 text-indigo-700"><Icon size={17} /></span>
              <span className="text-11.5 font-bold uppercase tracking-wide text-slate-400">Step {i + 1}</span>
            </div>
            <h3 className="mt-2.5 text-14 font-semibold text-slate-900">{title}</h3>
            <p className="mt-1 text-12.5 leading-relaxed text-slate-600 flex-1">{text}</p>
            {stat(i) && <p className="mt-2 text-11.5 font-semibold text-emerald-700">{stat(i)}</p>}
            <button type="button" onClick={() => navigate(to)} className="mt-3 inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer">{cta}<ArrowRight size={13} /></button>
          </li>
        ))}
        <li className="flex flex-col justify-center rounded-xl bg-indigo-600 p-4 text-white">
          <h3 className="text-14 font-semibold">Ready to add a business?</h3>
          <p className="mt-1 text-12.5 text-indigo-100">Start with step 1. Each business is synced and audited when added.</p>
          <div className="mt-3"><Button size="sm" icon={PlugZap} onClick={() => navigate('/gmb-profile/onboarding')}>Start onboarding</Button></div>
        </li>
      </ol>
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="text-12 font-bold uppercase tracking-wide text-slate-500 mb-2.5">Works for every type of project</div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {TYPES.map(({ icon: Icon, title, text }) => (
            <div key={title} className="flex gap-3 rounded-lg bg-slate-50 px-3.5 py-3">
              <Icon size={17} className="mt-0.5 shrink-0 text-slate-500" />
              <div><div className="text-13 font-semibold text-slate-800">{title}</div><div className="text-12 text-slate-500 leading-snug">{text}</div></div>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}
