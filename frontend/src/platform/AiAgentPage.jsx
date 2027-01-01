import OutcomesPanel from './OutcomesPanel';
import GmbAutomationBoard from './GmbAutomationBoard';
import GmbPlan from './GmbPlan';
import GmbQueue from './GmbQueue';
import GmbStrategy from './GmbStrategy';
import GetReviews from './GetReviews';
import React, { useState } from 'react';
import { Bot, Check, CornerDownRight, Eye, Loader2, RefreshCw, Star, Target } from 'lucide-react';
import { SeoShell, useSeoBusiness, useUrlTab, Card, Tabs, Badge, Button, ErrorNote, useBusinesses } from './SeoUi';
import { useApi, fmtDateTime } from './seoApi';

const GMB_AGENTS = 'gbp,review';
// How publishing to Google is decided, by risk. Only the two "Publish without asking" switches (Settings tab) change any of it.
const PUBLISH_RULES = [
  ['Low risk', 'Can be approved together', [
    ['Posts with no price, offer, link, claim or repeat of a recent post', 'Asks you, or by itself if you allow it', 'green'],
    ['Replies to new 5★ reviews with no complaint', 'Asks you, or by itself if you allow it', 'green'],
    ['Replies to 4★ reviews with no complaint', 'Asks you', 'amber'],
    ['Photos for the gallery', 'Asks you', 'amber']]],
  ['High risk', 'Always read and approved by a person, one at a time', [
    ['Replies to 1★ to 3★ reviews, complaints, and anything about safety, money or law', 'Asks you', 'red'],
    ['Offers, events, prices, and claims such as “best” or “guaranteed”', 'Asks you', 'red'],
    ['Posts that say you have a shop or office in an area you only serve', 'Asks you', 'red'],
    ['Profile description, services, cover photo and logo', 'Asks you', 'red'],
    ['Every item of a health business', 'Asks you', 'red'],
    ['Name, address, phone, category and hours', 'Only you change them', 'red'],
    ['Messages that ask a customer for a review', 'You press send in WhatsApp', 'red']]],
  ['Refused', 'Never queued or sent', [
    ['The website, phone number or pictures of another of your projects', 'Refused', 'red'],
    ['Replies with a phone number or email that is not this business’s own', 'Refused', 'red'],
    ['Offers and events that have ended', 'Refused', 'red']]]
];

function ApprovalHistory({ business }) {
  const h = useApi(`/businesses/${business.id}/autopilot/approvals`);
  const names = { gbp_post: 'Post', gbp_photo: 'Photo', review_reply: 'Review reply', profile_edit: 'Profile change' };
  return (
    <div className="mb-4">
      <Card title="Approvals" subtitle="Who approved exactly what, and when">
        <ErrorNote>{h.error?.message}</ErrorNote>
        {h.data && !h.data.length && <p className="text-12 text-slate-500">No approvals recorded yet.</p>}
        <ul className="divide-y divide-slate-200 max-h-96 overflow-y-auto">
          {(h.data || []).map(a => (
            <li key={a.id} className="py-2.5 text-12.5 text-slate-700">
              <div><b className="text-slate-900">{names[a.kind] || a.kind}</b> approved by {a.approved_by} on {fmtDateTime(a.approved_at)}{a.publish_at ? `, to publish ${fmtDateTime(a.publish_at)}` : ''}</div>
              {a.text && <div className="text-slate-500 mt-0.5 line-clamp-2">{a.text}</div>}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function AutomationPage({ business }) {
  const [tab, setTab] = useUrlTab('plan', ['plan', 'strategy', 'reviews', 'settings', 'queue', 'playbook', 'results', 'log']);
  const [activityFilter, setActivityFilter] = useState('all');

  const { list } = useBusinesses();
  const bq = business ? `business_id=${business.id}&agents=${GMB_AGENTS}` : null; // Google Business Profile work only
  const activity = useApi(tab === 'log' && bq ? `/activity?limit=200&${bq}` : null);
  const nameOf = (id) => list?.find(b => b.id === id)?.name || 'Another project';

  const autopilot = useApi(business ? `/businesses/${business.id}/autopilot` : null); // everything prepared for this profile, its settings and its counts

  return (
    <SeoShell
      title="GMB automation"
      subtitle="What runs by itself on the Google profile, what it did, what comes next and what needs you"
      actions={
        tab === 'log' ? <Button size="sm" variant="secondary" icon={RefreshCw} busy={activity.loading} onClick={() => activity.reload()} className="text-xs">Refresh</Button> : null
      }
    >
      <div className="mb-6">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'plan', label: 'Overview' },
            { id: 'strategy', label: 'Strategy', icon: Target },
            { id: 'reviews', label: 'Get reviews', icon: Star, count: autopilot.data?.counts?.ask || undefined },
            { id: 'settings', label: 'Settings' },
            { id: 'queue', label: 'Approval Queue', count: autopilot.data?.counts?.inbox },
            { id: 'playbook', label: 'Publishing rules' },
            { id: 'results', label: 'What worked' },
            { id: 'log', label: 'Activity log' }
          ]}
        />
      </div>

      {tab === 'plan' && business && <GmbPlan key={business.id} b={business} inbox={autopilot.data?.inbox} onChanged={() => autopilot.reload(true)} />}

      {tab === 'strategy' && business && <GmbStrategy key={business.id} b={business} />}

      {tab === 'reviews' && business && <GetReviews key={business.id} b={business} onCount={(ask) => autopilot.setData(d => (d && d.counts.ask !== ask ? { ...d, counts: { ...d.counts, ask } } : d))} />}

      {tab === 'settings' && <GmbAutomationBoard business={business} onData={autopilot.setData} />}

      {tab === 'queue' && business && <GmbQueue key={business.id} b={business} state={autopilot} />}

      {/* TAB 3: AUTOPILOT PLAYBOOK & SAFETY RULES */}
      {tab === 'playbook' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2">
            <Card title="What publishes, and what waits" subtitle="The same for every business. Only the first two can go out by themselves, if you allow it on the Settings tab">
              <ul className="divide-y divide-slate-200">
                {PUBLISH_RULES.map(([tier, note, rules]) => (
                  <li key={tier} className="py-3"><h3 className="text-14 font-bold text-slate-900">{tier} <span className="text-12.5 font-medium text-slate-600">{note}</span></h3>
                    <ul>{rules.map(([label, mode, tone]) => <li key={label} className="py-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-13 text-slate-800"><span className="min-w-0 flex-1 basis-56">{label}</span><Badge tone={tone}>{mode}</Badge></li>)}</ul></li>
                ))}
              </ul>
              <Button size="sm" variant="primary" className="mt-3" onClick={() => setTab('settings')}>Change what publishes by itself</Button>
            </Card>
          </div>

          {/* What the rules above mean, and what the assistant learnt from the rejections (real data only) */}
          <div className="space-y-4">
            <Card title="Learnt from your rejections" subtitle="The reasons you gave for this project. The AI reads them before it writes the next post, reply or description">
              {autopilot.data?.lessons?.length > 0 ? (
                <div className="space-y-2">
                  {autopilot.data.lessons.map((l, i) => (
                    <div key={i} className="p-3 rounded bg-slate-50 border border-slate-200 text-12">
                      <div className="text-slate-700 font-medium"><span className="text-slate-900">{l.title}</span></div>
                      <div className="text-purple-700 mt-0.5 flex items-start gap-1.5"><CornerDownRight size={13} className="shrink-0 mt-0.5 text-purple-600" /><span>“{l.note}”<span className="text-slate-500 text-10 ml-2">by {l.by || 'a team member'}</span></span></div>
                    </div>
                  ))}
                </div>
              ) : <p className="text-12 text-slate-500 py-2">Nothing yet. Reject an item in the queue with a short reason and it appears here.</p>}
            </Card>
          </div>
        </div>
      )}

      {tab === 'results' && <OutcomesPanel />}

      {tab === 'log' && business && <ApprovalHistory key={business.id} business={business} />}

      {/* TAB 4: LIVE AUDIT & EXECUTION STREAM */}
      {tab === 'log' && (
        <Card
          title="Activity log"
          subtitle="Every action the assistant, the scheduler and your team took, newest first"
        >
          {/* Stream Filter */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              {['all', 'agent', 'admin', 'scheduler'].map(act => (
                <button
                  key={act}
                  onClick={() => setActivityFilter(act)}
                  className={`h-[30px] px-3 rounded-lg text-11 font-semibold transition-all capitalize cursor-pointer ${activityFilter === act
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-500 hover:text-slate-900 border border-slate-200'
                    }`}
                >
                  {act === 'all' ? 'All Events' : `${act} Events`}
                </button>
              ))}
            </div>
            <span className="text-11 text-slate-500 ">
              Displaying {activity.data?.length || 0} recent events
            </span>
          </div>

          {!activity.data ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Loader2 size={20} className="animate-spin text-cyan-700" />
              <span className="text-12">Streaming activity events…</span>
            </div>
          ) : activity.data.length === 0 ? (
            <div className="py-16 text-center text-13 text-slate-500">
              No activity logs recorded yet. Events will appear here as agents execute tasks.
            </div>
          ) : (
            <div className="rounded bg-slate-50 border border-slate-200 divide-y divide-slate-200 overflow-hidden  text-11">
              {activity.data
                .filter(a => {
                  if (activityFilter === 'all') return true;
                  if (activityFilter === 'agent') return /agent|planner|gbp|review|audit|content/.test(a.actor.toLowerCase());
                  if (activityFilter === 'admin') return !/agent|pipeline|scheduler|reporter/.test(a.actor.toLowerCase());
                  if (activityFilter === 'scheduler') return /scheduler|pipeline/.test(a.actor.toLowerCase());
                  return true;
                })
                .map(a => {
                  const isAgent = /agent|pipeline|scheduler|reporter/.test(a.actor.toLowerCase());
                  return (
                    <div key={a.id} className="p-3 hover:bg-slate-100 transition-colors flex flex-wrap items-center gap-3">
                      {/* Timestamp */}
                      <span className="text-slate-500 w-36 shrink-0 text-10">
                        {fmtDateTime(a.created_at)}
                      </span>

                      {/* Actor Pill */}
                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-10 font-bold border ${isAgent
                        ? 'bg-purple-500/15 text-purple-700 border-purple-500/30'
                        : 'bg-indigo-500/15 text-indigo-700 border-indigo-500/30'
                        }`}>
                        {isAgent ? <Bot size={11} /> : <Eye size={11} />}
                        {a.actor}
                      </span>

                      {/* Action */}
                      <span className="font-semibold text-slate-900">
                        {a.action.replace(/_/g, ' ')}
                      </span>

                      {/* Detail info */}
                      <span className="text-slate-500 truncate flex-1 min-w-[200px]">
                        {a.business_id ? `[${nameOf(a.business_id)}] ` : ''}
                        {a.detail?.title || a.detail?.email || JSON.stringify(a.detail || {})}
                      </span>

                      <span className="text-emerald-700 text-10 ml-auto shrink-0 flex items-center gap-1">
                        <Check size={11} /> logged
                      </span>
                    </div>
                  );
                })}
            </div>
          )}
        </Card>
      )}

    </SeoShell>
  );
}

/** The project chosen in the switcher. Another project starts the page again, so the items of one never show under the name of another. */
export default function AiAgentPage() {
  const [business] = useSeoBusiness();
  return <AutomationPage key={business?.id || 'none'} business={business} />;
}
