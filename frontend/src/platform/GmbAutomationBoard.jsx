import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles, MessageSquare, Image as ImageIcon, Newspaper, UserCog, KeyRound, Play, ChevronDown, Clock, PlugZap, Star } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, SkList, useAction } from './SeoUi';
import { api, useApi, fmtDateTime } from './seoApi';
import { BusinessAvatar } from './GbpWorkspace';

const DAYS = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const dayText = (l) => (l || []).map(d => DAYS.find(x => x[0] === d)?.[1] || d).join(', ');

function Switch({ on, onChange, busy, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy || disabled} onClick={() => onChange(!on)}
      className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-default ${on ? 'bg-emerald-500' : 'bg-slate-300'}`}>
      <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

function ProfileAutomation({ p, projects, onLoaded }) {
  const ap = useApi(`/businesses/${p.id}/autopilot`);
  const [busy, error, run] = useAction();
  const [open, setOpen] = useState(false);
  const d = ap.data;
  React.useEffect(() => { if (d) onLoaded?.(p.id, d); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = d?.settings;
  const pauseAll = (paused) => run('pauseall', async () => {
    const failed = [];
    for (const x of projects) {
      try { await api(`/businesses/${x.id}/autopilot/settings`, { method: 'PUT', body: { paused } }); } catch { failed.push(x.name); }
    }
    await ap.reload(true);
    if (failed.length) throw new Error(`${paused ? 'Not paused' : 'Not resumed'}: ${failed.join(', ')}. Try again.`);
  });
  const save = (key, patch) => run(key, async () => { await api(`/businesses/${p.id}/autopilot/settings`, { method: 'PUT', body: patch }); await ap.reload(true); });
  const generate = () => run('gen', async () => { await api(`/businesses/${p.id}/autopilot/generate`, { method: 'POST', body: { what: 'all' } }); await ap.reload(true); });
  const toggleDay = (field, day) => { const cur = s[field] || []; save(field, { [field]: cur.includes(day) ? cur.filter(x => x !== day) : [...cur, day] }); };
  const rows = s && [
    { k: 'posts', icon: Newspaper, title: 'Google posts', on: s.posts_per_week > 0, set: (v) => save('posts', { posts_per_week: v ? 2 : 0 }), line: s.posts_per_week > 0 ? `${s.posts_per_week} a week: ${dayText(s.post_days) || 'no days chosen'} at ${s.post_time}` : 'Off', note: 'AI writes post drafts with a picture' },
    { k: 'replies', icon: MessageSquare, title: 'Review replies', on: s.replies, set: (v) => save('replies', { replies: v }), line: s.replies ? 'A reply is drafted for every new review' : 'Off', note: 'Written in the business voice' },
    { k: 'photos', icon: ImageIcon, title: 'Photos', on: s.photos_per_week > 0, set: (v) => save('photos', { photos_per_week: v ? 2 : 0 }), line: s.photos_per_week > 0 ? `${s.photos_per_week} a week: ${dayText(s.photo_days) || 'no days chosen'} at ${s.photo_time}` : 'Off', note: 'From a phone link, your website or your uploads' },
    { k: 'profile', icon: UserCog, title: 'Profile improvements', on: s.profile, set: (v) => save('profile', { profile: v }), line: s.profile ? 'Missing or weak details are proposed as fixes' : 'Off', note: 'Description, services, hours' },
    { k: 'keywords', icon: KeyRound, title: 'Keyword tracking', on: s.keywords, set: (v) => save('keywords', { keywords: v }), line: s.keywords ? 'New local searches are suggested to track' : 'Off', note: 'Checked against Google Maps' },
    { k: 'ask', icon: Star, title: 'Review requests', on: d.ask.on, set: (v) => run('ask', async () => { await api(`/businesses/${p.id}/review-requests/settings`, { method: 'PUT', body: { on: v }, repeat: true }); await ap.reload(true); }), line: d.ask.on ? `${d.ask.pace} customers a day, ${d.ask.days === 0 ? 'the same day' : d.ask.days === 1 ? 'the day after the order' : `${d.ask.days} days after the order`}` : 'Off', note: 'You press send in WhatsApp' },
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-3">
        <BusinessAvatar name={p.name} src={p.logo} size="w-10 h-10" />
        <div className="min-w-0 flex-1"><div className="text-14 font-semibold text-slate-900 truncate">{p.name}</div><div className="text-12 text-slate-500 truncate">{[p.category, p.city].filter(Boolean).join(' · ') || '—'}</div></div>
        {d && <div className="flex items-center gap-2 text-12 text-slate-500">
          {d.counts.inbox > 0 && <Badge tone="amber">{d.counts.inbox} waiting for you</Badge>}
          {d.counts.scheduled > 0 && <Badge tone="blue">{d.counts.scheduled} scheduled</Badge>}
        </div>}
        {d && <div className="flex items-center gap-2"><span className={`text-12.5 font-semibold ${s.enabled ? 'text-emerald-700' : 'text-slate-500'}`}>{s.enabled ? 'Automation on' : 'Automation off'}</span><Switch on={s.enabled} busy={busy === 'enabled'} label={`Automation for ${p.name}`} onChange={(v) => save('enabled', { enabled: v })} /></div>}
      </div>
      <ErrorNote>{error || ap.error?.message}</ErrorNote>
      {s && (
        <div className={`mt-3 rounded-lg ring-1 px-3.5 py-2.5 flex flex-wrap items-center gap-3 ${s.paused ? 'bg-rose-50 ring-rose-200' : 'ring-slate-200'}`}>
          <div className="min-w-0 flex-1 text-12.5">
            <div className={`font-semibold ${s.paused ? 'text-rose-800' : 'text-slate-800'}`}>{s.paused ? 'Sending to Google is paused' : 'Pause sending to Google'}</div>
            <div className="text-11.5 text-slate-500">{s.paused ? 'Scheduled posts and photos are held. Any whose time passes will ask for approval again.' : 'Holds scheduled posts and photos and stops publishing without asking. Buttons you press yourself still work.'}</div>
          </div>
          <Button size="sm" variant={s.paused ? 'primary' : 'danger'} busy={busy === 'paused'} onClick={() => save('paused', { paused: !s.paused })}>{s.paused ? 'Resume' : 'Pause'}</Button>
          <Button size="sm" variant="secondary" busy={busy === 'pauseall'} onClick={() => pauseAll(!s.paused)}>{s.paused ? 'Resume all businesses' : 'Pause all businesses'}</Button>
        </div>
      )}
      {!d ? (ap.error ? null : <div className="mt-3"><SkList rows={2} avatar={false} /></div>) : (
        <>
          <div className={`mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 ${s.enabled ? '' : 'opacity-60'}`}>
            {rows.map(r => (
              <div key={r.k} className="rounded-lg ring-1 ring-slate-200 px-3.5 py-3 flex items-start gap-3">
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${r.on ? 'bg-indigo-50 text-indigo-600' : 'bg-slate-100 text-slate-400'}`}><r.icon size={15} /></span>
                <div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">{r.title}</div><div className="text-12 text-slate-600 mt-0.5">{r.line}</div><div className="text-11.5 text-slate-400">{r.note}</div></div>
                <Switch on={r.on} busy={busy === r.k} label={r.title} onChange={r.set} />
              </div>
            ))}
          </div>
          <div className="mt-3 rounded-lg ring-1 ring-slate-200 px-3.5 py-3 space-y-2">
            <div className="text-13 font-semibold text-slate-900">Publish without asking</div>
            {d.auto_blocked ? <p className="text-12 text-amber-800">{d.auto_blocked}</p> : <>
              {[['auto_posts', 'Posts', 'Posts with no price, offer, link or number. Each still waits until its scheduled time, so you can take it back.'],
                ['auto_replies', '5★ review replies', 'Only new 5★ reviews with no complaint. Every other review waits for you.']].map(([k, title, note]) => (
                <div key={k} className="flex items-start gap-3">
                  <div className="min-w-0 flex-1"><div className="text-12.5 font-semibold text-slate-800">{title}</div><div className="text-11.5 text-slate-500">{note}</div></div>
                  <Switch on={s[k]} busy={busy === k} disabled={!s[k] && (!s.enabled || !d.linked)} label={`Publish ${title} without asking`}
                    onChange={(v) => { if (!v || window.confirm(`Publish ${title} for ${p.name} without asking you first?`)) save(k, { [k]: v }); }} />
                </div>
              ))}
              <p className="text-11.5 text-slate-400">Switching it off also stops what was scheduled this way.</p>
            </>}
          </div>
          <div className="mt-3 rounded-lg ring-1 ring-slate-200 px-3.5 py-3 flex items-start gap-3">
            <div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">Ask me by email</div>
              <div className="text-11.5 text-slate-500">The project owner gets an email when items wait for a yes, or when there are customers to ask for a review. At most one a day.</div></div>
            <Switch on={s.approval_email} busy={busy === 'approval_email'} label="Email me when items wait for approval" onChange={(v) => save('approval_email', { approval_email: v })} />
          </div>
          <div className="mt-3 rounded-lg ring-1 ring-slate-200 px-3.5 py-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1"><div className="text-13 font-semibold text-slate-900">Tell the client what changed</div>
                <div className="text-11.5 text-slate-500">At most one email a day, listing the changes made on their Google profile.</div></div>
              <Switch on={s.client_notice} busy={busy === 'client_notice'} disabled={!s.client_notice && !d.client_email} label="Email the client about changes" onChange={(v) => save('client_notice', { client_notice: v })} />
            </div>
            <input type="email" key={d.client_email || ''} defaultValue={d.client_email || ''} placeholder="Client's email" aria-label="Client's email"
              onBlur={e => e.target.value.trim() !== (d.client_email || '') && save('client_email', { client_email: e.target.value.trim() })}
              className="mt-2 h-8 w-full max-w-sm rounded-lg ring-1 ring-slate-300 bg-white px-2.5 text-12.5" />
            <p className="mt-1.5 text-11.5 text-slate-500">Whoever signs in to bevisibe with this email can also open this business. They cannot delete the Google profile or change its managers.</p>
            {!d.mail_ready && <p className="mt-1.5 text-11.5 text-amber-800">Email is not set up on this server, so nothing is sent yet.</p>}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-12 text-slate-500">
            <Clock size={13} />{s.enabled ? (d.next_run ? <>Next automatic run {fmtDateTime(d.next_run)} ({d.timezone})</> : 'Runs daily') : 'Switch automation on to start the daily run'}
            <span className="ml-auto flex items-center gap-2">
              <Button size="sm" icon={Play} busy={busy === 'gen'} disabled={!d.linked || !d.ai_ready} title={!d.ai_ready ? 'The AI is not configured' : 'Prepare drafts now instead of waiting for the daily run'} onClick={generate}>Prepare drafts now</Button>
              <Button size="sm" icon={ChevronDown} onClick={() => setOpen(o => !o)}>{open ? 'Hide schedule' : 'Edit schedule'}</Button>
            </span>
          </div>
          {open && (
            <div className="mt-3 rounded-lg bg-slate-50 ring-1 ring-slate-200 p-4 grid grid-cols-1 md:grid-cols-2 gap-5 text-12.5">
              {[['Posts', 'posts_per_week', 'post_days', 'post_time'], ['Photos', 'photos_per_week', 'photo_days', 'photo_time']].map(([t, per, days, time]) => (
                <div key={t} className="space-y-2">
                  <div className="font-semibold text-slate-800">{t} schedule</div>
                  <label className="flex items-center gap-2 text-slate-600">How many a week
                    <select value={s[per]} onChange={e => save(per, { [per]: Number(e.target.value) })} className="h-8 rounded-lg ring-1 ring-slate-300 bg-white px-2 text-13">{[0, 1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></label>
                  <div className="flex flex-wrap gap-1.5">{DAYS.map(([k, l]) => <button key={k} type="button" onClick={() => toggleDay(days, k)} className={`h-8 px-2.5 rounded-full text-12 font-semibold cursor-pointer ${(s[days] || []).includes(k) ? 'bg-indigo-500 text-white' : 'bg-white ring-1 ring-slate-300 text-slate-600'}`}>{l}</button>)}</div>
                  <label className="flex items-center gap-2 text-slate-600">At
                    <input type="time" defaultValue={s[time]} onBlur={e => e.target.value && e.target.value !== s[time] && save(time, { [time]: e.target.value })} className="h-8 rounded-lg ring-1 ring-slate-300 bg-white px-2 text-13" /></label>
                </div>
              ))}
              <div className="md:col-span-2 text-12 text-slate-500">Language of the drafts: <b className="text-slate-700">{s.language}</b>. One or two posts a week are enough: more do not move your place on Google. Three is the most.</div>
            </div>
          )}
        </>
      )}
    </Card>
  );
}

export default function GmbAutomationBoard({ business, onData }) {
  const port = useApi('/gbp/portfolio');
  const p = (port.data?.projects || []).find(x => x.id === business?.id);
  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-indigo-50/60 ring-1 ring-indigo-100 px-4 py-3 text-13 text-slate-700 flex items-start gap-3">
        <Sparkles size={16} className="text-indigo-600 mt-0.5 shrink-0" />
        <p>What runs <b>by itself</b> for the selected profile: the assistant prepares posts, review replies, photos and profile fixes on the schedule you set. Anything that goes to Google is approved by a person first, in the <b>Approval Queue</b>, unless you allow it under <b>Publish without asking</b>.</p>
      </div>
      <ErrorNote>{port.error?.message}</ErrorNote>
      {!business || !port.data ? <Card><SkList rows={4} /></Card>
        : !p?.google?.linked ? <Card><div className="py-8 text-center text-13 text-slate-500"><PlugZap size={22} className="mx-auto mb-2 text-slate-400" /><b className="text-slate-800">{business.name}</b> is not connected to Google, so nothing can be automated for it. <Link to="/gmb-profile/onboarding" className="text-indigo-700 font-semibold hover:underline">Connect it</Link> or pick another profile in the switcher at the top.</div></Card>
          : <ProfileAutomation key={p.id} p={p} projects={port.data.projects} onLoaded={(id, d) => { if (id === business?.id) onData?.(d); }} />}
    </div>
  );
}
