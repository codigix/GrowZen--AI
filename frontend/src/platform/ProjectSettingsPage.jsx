import React, { useState, lazy, Suspense } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { SeoShell, Badge, Button, ErrorNote, SkList, useToast } from './SeoUi';
import { api, useApi } from './seoApi';
import Select from '../components/Select';
import ConnectWizard from './ConnectWizard';

const PublishingSetup = lazy(() => import('./ContentStudioPage').then(m => ({ default: m.PublishingSetup })));
const SEL = 'h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-13 text-slate-800 hover:border-slate-400';
const STAGES = [['auto', 'Worked out from the site'], ['new', 'New website: 3 a week'], ['growing', 'Growing website: 3 a week'], ['established', 'Established website: 2 a week'], ['competitive', 'Competitive industry: 4 a week']];

/** An on/off choice. */
function Switch({ on, onChange, busy, label, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy || disabled} onClick={() => onChange(!on)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:cursor-default disabled:opacity-50 ${on ? 'bg-emerald-500' : 'bg-slate-300'}`}>
      <span className={`pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

/** A form section: a heading and a plain list of rows. */
function Section({ title, hint, children }) {
  return (
    <section>
      <h2 className="text-16 font-semibold text-slate-900">{title}</h2>
      {hint && <p className="mt-0.5 text-13 text-slate-500">{hint}</p>}
      <div className="mt-3 divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200">{children}</div>
    </section>
  );
}

/** Whether a setting has to be done before the agent can post, or can be left as it is. */
const Need = ({ k }) => <span className={`rounded px-1.5 py-0.5 text-11 font-semibold ${k === 'required' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-500'}`}>{k === 'required' ? 'Required' : 'Optional'}</span>;

/** One row: the question and its explanation on the left, the answer on the right. */
function Row({ label, hint, need, children }) {
  return (
    <div className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-center">
      <div className="min-w-0"><div className="flex items-center gap-2 text-14 font-medium text-slate-900">{label}{need && <Need k={need} />}</div>{hint && <div className="mt-0.5 text-12.5 leading-5 text-slate-500">{hint}</div>}</div>
      <div className="flex min-w-0 items-center gap-2 sm:justify-end">{children}</div>
    </div>
  );
}

const CONF = { high: ['green', 'Sure'], medium: ['amber', 'Likely'], low: ['amber', 'Unsure'], none: ['gray', 'Not recognised'] };
/** What the connection means for each kind of website (the plan group the detected stack falls in). */
const KIND = {
  wordpress: ['WordPress login + Bridge plugin', 'Titles, descriptions and text are written through the Bridge plugin, aware of Rank Math and Yoast.'],
  code: ['Code repository or file host', 'Changes are committed to the code (GitHub or GitLab), one commit per run that you can undo, and the host rebuilds the site.'],
  shopify: ['Shopify Admin API token', 'Blog posts are published through the token. Product and page SEO text is prepared for you to paste.'],
  ghost: ['Ghost Admin API key', 'Blog posts are published through the key. Page SEO fields are prepared for you to paste.'],
  builder: ['No connector yet', 'This site builder has no connector yet: every change is prepared for you to paste, then the live page is checked.'],
  other: ['No connector yet', 'The stack is not recognised, so every change is prepared for you to paste, then the live page is checked.'],
};
const TABS = [['site', 'Website automation'], ['blogs', 'Blogs'], ['other', 'Other connections']];
const STATUS = { ok: ['green', 'Done'], warn: ['amber', 'Check'], todo: ['gray', 'To do'] };
const Status = ({ s }) => <Badge tone={STATUS[s.status][0]}>{STATUS[s.status][1]}</Badge>;

/** Steps whose value is only read from the project (nothing to choose): the answer is its state, with a link when something is missing. */
function ReadOnly({ s }) {
  return (
    <Row label={s.title} hint={s.detail}>
      {s.to && s.status !== 'ok' && <Link to={s.to} className="text-13 font-semibold text-indigo-700 hover:underline">Open</Link>}
      <Status s={s} />
    </Row>
  );
}

function Body({ b }) {
  const setup = useApi(`/businesses/${b.id}/setup`);
  const auto = useApi(`/businesses/${b.id}/seo-autopilot`);
  const blog = useApi('/blog-publishing');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [params] = useSearchParams();
  const [wizard, setWizard] = useState(() => params.get('connect') === '1'); // the autopilot sends people here when a fix needs the site connected
  const [tab, setTab] = useState('site');
  const toast = useToast();
  const s = setup.data; const a = auto.data;
  const me = blog.data?.projects.find(p => p.id === b.id);
  if (setup.error || auto.error) return <ErrorNote>{(setup.error || auto.error).message}</ErrorNote>;
  if (!s || !a) return <SkList rows={10} />;

  const save = async (key, body, ok) => { setBusy(key); setErr(''); try { await api(`/businesses/${b.id}/seo-autopilot`, { method: 'PUT', body }); toast(ok); await Promise.all([auto.reload(true), blog.reload(true)]); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const pickStep = (act, on) => save(act.key, { policy: { [act.key]: on ? (a.policy[act.key] === 'never' ? act.modes.find(m => m === 'auto') || act.modes[0] : a.policy[act.key]) : 'never' } }, `${act.label}: ${on ? 'on' : 'off'}.`);
  const master = (on) => {
    if (on && !window.confirm(`Switch the SEO Autopilot on for ${b.name}? It will then run every day on ${b.website || 'its website'} as far as the settings below allow.`)) return;
    save('on', { enabled: on }, on ? 'SEO Autopilot switched on.' : 'SEO Autopilot switched off.');
  };
  const blogPolicy = a.policy.blog_publish;
  const setBlog = (m) => {
    if (m === 'auto' && !window.confirm(`Let the agent write and publish blog posts for ${b.name} by itself? Posts go live on ${b.website || 'its website'} without a person approving each one.`)) return;
    save('blog', { policy: { blog_publish: m } }, `Blog posts: ${m === 'never' ? 'off' : m === 'auto' ? 'written and published by itself' : 'written, waiting for approval'}.`);
  };
  const by = Object.fromEntries(a.actions.map(x => [x.key, x]));
  const group = (g) => s.steps.filter(x => x.group === g);
  const conn = s.capabilities.can_apply;
  const blogStep = s.steps.find(x => x.title === 'Blog publishing');
  // Steps that write to the site are only shown for the kind of site they work on; when nothing is connected they say so.
  const WRITES = ['website_changes', 'page_copy', 'code_fixes', 'ai_pages'];
  const scoped = (act) => !(act.key === 'code_fixes' && s.plan.group !== 'code');
  const note = (act) => (WRITES.includes(act.key) && !conn ? ' Not connected yet: changes are prepared for you to paste.' : '');

  return (
    <div className={`mx-auto space-y-8 ${tab === 'blogs' ? 'max-w-5xl' : 'max-w-5xl'}`}>
      <p className="text-13 text-slate-600"><b className="text-slate-900">{s.done} of {s.total}</b> set up{s.next ? <> · next: <b className="text-slate-900">{s.steps.find(x => x.key === s.next)?.title}</b></> : ' · everything is set up'}. Changes save as you make them, for this project only.</p>
      <div role="tablist" className="flex gap-1 border-b border-slate-200">
        {TABS.map(([k, v]) => <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
          className={`-mb-px border-b-2 px-4 py-2 text-14 font-medium ${tab === k ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>{v}</button>)}
      </div>
      <ErrorNote>{err}</ErrorNote>

      {tab === 'site' && <>
        <Section title="Website" hint="What the software found, and how it reaches your site to apply changes.">
          <Row label="Address" hint={b.name}><a href={b.website} target="_blank" rel="noreferrer" className="truncate text-14 font-medium text-indigo-700 hover:underline">{(b.website || '').replace(/^https?:\/\//, '').replace(/\/$/, '') || 'not set'}</a></Row>
          <Row label="Tech stack" hint={s.stack.detected ? (s.stack.evidence[0] || s.plan.title) : 'Not detected yet. Open Connect and press Detect.'}>
            <Badge tone={CONF[s.stack.confidence]?.[0] || 'gray'}>{s.stack.label}{s.stack.version ? ` ${s.stack.version}` : ''} · {CONF[s.stack.confidence]?.[1] || 'Not recognised'}</Badge></Row>
          {s.stack.technologies.length > 0 && <Row label="Technologies found" hint="Read from the live site's pages and headers."><div className="flex flex-wrap gap-1.5 sm:justify-end">{s.stack.technologies.map(t => <Badge key={t} tone="gray">{t}</Badge>)}</div></Row>}
          <Row label="Connects through" hint={(KIND[s.plan.group] || KIND.other)[1]}><Badge tone={s.plan.status === 'ready' ? 'green' : s.plan.status === 'partial' ? 'amber' : 'gray'}>{(KIND[s.plan.group] || KIND.other)[0]}</Badge></Row>
          <Row label="Connection" hint={conn ? `Changes are applied through ${s.capabilities.method}${s.capabilities.adapter ? ` (${s.capabilities.adapter})` : ''}.` : (s.capabilities.needs || []).join(' ') || 'Not connected: changes are prepared for you to paste.'}>
            <Badge tone={conn ? 'green' : 'amber'}>{conn ? 'Connected' : 'Not connected'}</Badge>
            {s.plan.methods.length > 0 && <Button size="sm" onClick={() => setWizard(v => !v)}>{wizard ? 'Close' : conn ? 'Change' : 'Connect'}</Button>}
          </Row>
          {wizard && <div className="bg-slate-50/60 px-4 py-4"><ConnectWizard b={b} d={s} caps={{ ...s.capabilities, website: b.website }} onDone={() => setup.reload(true)} onClose={() => setWizard(false)} /></div>}
          <Row label="The software does by itself" hint={s.plan.automates.join(' · ')} />
          <Row label="A person still does" hint={s.plan.manual.join(' · ')} />
        </Section>

      </>}

      {tab === 'other' && <>
        <Section title="Data connections" hint="Google accounts the research and reports read from.">
          {group('Data and publishing').filter(x => x.title !== 'Blog publishing').map(x => <ReadOnly key={x.title} s={x} />)}
        </Section>
        <Section title="Project details" hint="Read from the project. Nothing here is guessed.">
          {[...group('Basics').filter(x => x.title !== 'Website address'), ...group('Research')].map(x => <ReadOnly key={x.title} s={x} />)}
        </Section>
      </>}

      {tab === 'blogs' && <>
        <section>
          <h2 className="flex items-center gap-2 text-16 font-semibold text-slate-900">Publishing connection <Need k="required" /></h2>
          <p className="mt-0.5 mb-3 text-13 text-slate-500">Choose where posts go (WordPress, React.js, Next.js or HTML website) and connect it once. Nothing can be posted until one destination shows Connected. Used by the agent and by posts you publish yourself.</p>
          <Suspense fallback={<SkList rows={4} />}><PublishingSetup b={b} toast={toast} bare /></Suspense>
        </section>

        <Section title="Blog publishing rules" hint="Whether the agent writes posts, and whether it publishes them by itself.">
          <Row label="Publishes to" need="required" hint={me?.destination.connected ? (me.destination.default_status ? `New posts are saved as ${me.destination.default_status}.` : null) : (me?.destination.error || 'Connect the website first.')}>
            <Badge tone={me?.destination.connected ? 'green' : 'amber'}>{me?.destination.connected ? me.destination.label : 'Not connected'}</Badge></Row>
          <Row label="Post from the admin panel" need="optional" hint={blogStep?.status === 'ok' ? 'Write or paste a post yourself, then publish it or schedule it to the connected blog. Works alongside the agent.' : 'Connect the blog above first: posts are published to that connection.'}>
            <Link to="/ai-content-generation/blog" className="text-13 font-semibold text-indigo-700 hover:underline">Write a post</Link>
            <Link to="/ai-content-generation/articles" className="text-13 font-semibold text-indigo-700 hover:underline">Drafts</Link>
            <Link to="/ai-content-generation/calendar" className="text-13 font-semibold text-indigo-700 hover:underline">Schedule</Link>
          </Row>
          <Row label="Write blog posts" need="optional" hint="The agent writes the next post from the content plan, at the pace below.">
            {busy === 'blog' && <Loader2 size={14} className="animate-spin text-slate-400" />}
            <Switch on={blogPolicy !== 'never'} busy={!!busy} disabled={!me?.destination.connected} label="Write blog posts" onChange={on => setBlog(on ? 'ask' : 'never')} /></Row>
          <Row label="Publishing" need="optional" hint="Publish by itself, or keep each post as a draft until a person approves it. Left alone, posts wait for your approval.">
            <Select aria-label="Publishing" className={SEL} value={blogPolicy === 'never' ? 'ask' : blogPolicy} disabled={!!busy || blogPolicy === 'never'} onChange={e => setBlog(e.target.value)}>
              <option value="ask">Wait for my approval</option><option value="auto">Publish by itself</option></Select></Row>
          <Row label="Posts a week" need="optional" hint={me?.stage ? `Now ${me.stage.per_week} a week (${me.stage.label.toLowerCase()}).` : 'not measured'}>
            <Select aria-label="Posts a week" className={SEL} value={me?.stage?.auto === false ? me.stage.key : 'auto'} disabled={!!busy} onChange={e => save('stage', { blog_stage: e.target.value }, 'Pace saved.')}>{STAGES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Row>
        </Section>
      </>}

      {tab === 'site' && <>
        <Section title="Automation" hint="The agent audits the site, researches and updates it every day. Turn each step on or off.">
          <Row label="SEO Autopilot" hint={a.enabled ? 'On: runs every day. Turn it off and nothing runs, whatever the steps below say.' : 'Off: nothing runs until you turn it on.'}>
            {busy === 'on' && <Loader2 size={14} className="animate-spin text-slate-400" />}<Switch on={a.enabled} busy={!!busy} label="SEO Autopilot" onChange={master} /></Row>
          <Row label="Page head extras" hint="Canonical address, share tags, Twitter card and structured data on the pages the agent changes.">
            <Select aria-label="Page head extras" className={SEL} value={a.head_changes} disabled={!!busy} onChange={e => save('head', { head_changes: e.target.value }, 'Saved.')}><option value="auto">Automatic</option><option value="ask">Ask me first</option></Select></Row>
        </Section>

        {a.phases.map(ph => {
          const items = ph.actions.filter(k => k !== 'blog_publish').map(k => by[k]).filter(Boolean).filter(scoped); // blog posting has its own section above
          if (!items.length) return null;
          return (
            <Section key={ph.key} title={ph.title} hint={ph.sub}>
              {items.map(act => {
                const mode = a.policy[act.key]; const on = mode !== 'never';
                return (
                  <Row key={act.key} label={act.label} hint={(act.why.length > 170 ? `${act.why.slice(0, 167)}…` : act.why) + note(act)}>
                    {!act.live ? <Badge tone="gray">Coming</Badge> : <>
                      {busy === act.key && <Loader2 size={14} className="animate-spin text-slate-400" />}
                      {act.modes.includes('ask') && on && <Select aria-label={`${act.label}: how`} className={`${SEL} !w-40`} value={mode} disabled={!!busy} onChange={e => save(act.key, { policy: { [act.key]: e.target.value } }, `${act.label}: saved.`)}><option value="auto">Automatic</option><option value="ask">Ask me first</option></Select>}
                      <Switch on={on} busy={!!busy} label={act.label} onChange={v => pickStep(act, v)} />
                    </>}
                  </Row>);
              })}
            </Section>);
        })}
      </>}
    </div>
  );
}

export default function ProjectSettingsPage() {
  return <SeoShell title="Project settings" subtitle="One form for the whole project: the website connection, blog publishing and the automation." hideTitle={false}>{(b) => <Body key={b.id} b={b} />}</SeoShell>;
}
