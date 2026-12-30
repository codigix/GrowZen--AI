import React from 'react';
import { Link } from 'react-router-dom';
import { Check, AlertTriangle } from 'lucide-react';
import { Card, Badge } from './SeoUi';

const link = 'text-indigo-700 font-semibold hover:underline';

// The setup steps in order, then what is happening now. p is the profile's portfolio row, d its autopilot data (null until loaded, or when not connected).
export default function GmbAutomationFlow({ p, d }) {
  const linked = Boolean(p.google?.linked);
  const s = d?.settings;
  const missing = [
    [!p.category, 'category'], [!p.hours, 'opening hours'], [!p.phone, 'phone'], [!p.address, 'address'], [!p.profile?.services, 'services'],
  ].filter(x => x[0]).map(x => x[1]);
  const prepared = s ? [s.posts_per_week > 0 && 'posts', s.replies && 'review replies', s.photos_per_week > 0 && 'photos', s.profile && 'profile fixes', s.keywords && 'keywords'].filter(Boolean) : [];
  const auto = s ? [s.auto_posts && 'routine posts', s.auto_replies && '5★ replies'].filter(Boolean) : [];

  const steps = [
    { title: 'Connect Google', done: linked, text: linked ? `Connected${p.google.email ? ` with ${p.google.email}` : ''}` : 'Sign in with Google and pick this location.', action: !linked && <Link to="/gmb-profile/onboarding" className={link}>Connect</Link> },
    { title: 'Check the profile basics', done: linked && !missing.length, text: missing.length ? `Missing: ${missing.join(', ')}.` : 'Category, hours, phone, address and services are filled in.', action: missing.length > 0 && <Link to="/gmb-profile/profile" className={link}>Fix</Link> },
    { title: 'Choose what gets prepared', done: prepared.length > 0, text: prepared.length ? `Prepared for you: ${prepared.join(', ')}.` : 'Nothing is chosen yet. Use the switches below.' },
    { title: 'Decide what publishes by itself', done: Boolean(s), optional: true, text: d?.auto_blocked || (auto.length ? `Publishes without asking: ${auto.join(' and ')}. Everything else waits for you.` : 'Everything waits for your approval.') },
    { title: 'Switch automation on', done: Boolean(s?.enabled), text: s?.enabled ? 'Running every day.' : 'Turn it on with the switch below.' },
  ];
  const next = steps.findIndex(x => !x.done);
  const sent = d ? Object.values(d.results?.sent || {}).reduce((a, b) => a + b, 0) : 0;
  const now = d ? [
    ['Waiting for you', d.counts.inbox, '/google-posts'],
    ['Scheduled', d.counts.scheduled, '/google-posts'],
    ['Could not be sent', (d.failed || []).length, '/reviews'],
    ['Sent in 30 days', sent, '/gmb-profile/sync'],
  ] : [];

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-15 font-semibold text-slate-900">Set up automation for {p.name}</div>
        <Badge tone={next === -1 ? 'green' : 'amber'}>{next === -1 ? 'All steps done' : `Step ${next + 1} of ${steps.length}`}</Badge>
      </div>
      <ol className="mt-4 space-y-3">
        {steps.map((x, i) => (
          <li key={x.title} className="flex items-start gap-3">
            <span className={`w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-12 font-bold ${x.done ? 'bg-emerald-500 text-white' : i === next ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{x.done ? <Check size={14} aria-label="Done" /> : i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="text-13 font-semibold text-slate-900">{x.title}{x.optional && <span className="ml-1.5 font-normal text-slate-400">optional</span>}</div>
              <div className="text-12 text-slate-600">{x.text}</div>
            </div>
            {x.action && <span className="text-12.5">{x.action}</span>}
          </li>
        ))}
      </ol>
      {d && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="text-13 font-semibold text-slate-900">Every day: read reviews → prepare drafts → approve → publish → log</div>
          <div className="mt-3 grid grid-cols-2 lg:grid-cols-4 gap-3">
            {now.map(([label, value, to]) => (
              <Link key={label} to={to} className="rounded-lg ring-1 ring-slate-200 px-3.5 py-2.5 hover:ring-indigo-300">
                <div className={`text-20 font-bold ${label === 'Could not be sent' && value ? 'text-red-600' : 'text-slate-900'}`}>{value}</div>
                <div className="text-12 text-slate-500 flex items-center gap-1">{label === 'Could not be sent' && value > 0 && <AlertTriangle size={12} className="text-red-600" />}{label}</div>
              </Link>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}
