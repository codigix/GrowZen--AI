import React, { useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Download, Loader2, RefreshCw, XCircle, CheckCircle2 } from 'lucide-react';
import { Badge, Button, ErrorNote, inputCls } from './SeoUi';
import { api } from './seoApi';
import { WAYS } from './SiteChangesPanel';

/** The ways a website can be reached. `steps` are the instructions shown while the person fills in the login; `fields` are [key, label, type]. */
const METHODS = {
  ...WAYS,
  wordpress: { ...WAYS.wordpress, kind: 'wordpress', steps: ['Sign in to WordPress as an administrator.', 'Users, then Profile, then Application Passwords.', 'Type GrowZen as the name and press Add New Application Password.', 'Copy the password shown (it is shown once) and paste it below.'] },
  github: { ...WAYS.github, kind: 'files', recommended: true, steps: ['On GitHub open Settings, Developer settings, Fine-grained tokens.', 'Choose the website repository and give Contents: Read and write.', 'Copy the token and paste it below with the repository name (owner/name).'] },
  gitlab: { ...WAYS.gitlab, kind: 'files', steps: ['In the GitLab project open Settings, Access tokens.', 'Create a token with the write_repository scope and a Developer role or higher.', 'Paste it below with the project (group/name).'] },
  netlify: { ...WAYS.netlify, kind: 'files', steps: ['Netlify, User settings, Applications, New access token.', 'Paste it below. Leave the site empty to use the site with this address.'] },
  ftp: { ...WAYS.ftp, kind: 'files', steps: ['In the hosting panel open FTP Accounts and note the host, user and password.', 'The website folder is usually public_html.'] },
  sftp: { ...WAYS.sftp, kind: 'files', steps: ['Use the SSH/SFTP login of the hosting.', 'The server key is saved the first time, so later connections are checked against it.'] },
  shopify: { label: 'Shopify', kind: 'site', help: 'A custom app token lets GrowZen publish blog posts.', steps: ['Shopify admin, Settings, Apps and sales channels, Develop apps.', 'Create an app, give it the Content (blog and articles) access, install it.', 'Copy the Admin API access token and paste it below with the store address.'], fields: [['url', 'Store address (yourstore.myshopify.com)'], ['secret', 'Admin API access token', 'password']] },
  webflow: { label: 'Webflow', kind: 'site', help: 'An API token lets GrowZen write page titles and descriptions and publish the site.', steps: ['Webflow, open the site, Site settings, Apps & integrations, API access.', 'Generate an API token with Pages and Sites read and write.', 'Copy the token and paste it below with the site address.'], fields: [['url', 'Site address (https://yoursite.com)'], ['secret', 'API token', 'password']] },
  ghost: { label: 'Ghost', kind: 'site', help: 'An Admin API key lets GrowZen publish blog posts.', steps: ['Ghost admin, Settings, Integrations, Add custom integration.', 'Copy the Admin API key and paste it below.'], fields: [['url', 'Site address'], ['secret', 'Admin API key', 'password']] },
};

const STEPS = ['Your website', 'How to reach it', 'Login', 'Test', 'Finish'];

function Stepper({ at }) {
  return (
    <ol className="flex items-center" aria-label="Connection steps">{STEPS.map((s, i) => (
      <li key={s} className="flex min-w-0 flex-1 items-center last:flex-none" aria-current={i === at ? 'step' : undefined}>
        <span className="flex items-center gap-2"><span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-12 font-semibold ${i < at ? 'bg-emerald-500 text-white' : i === at ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'}`}>{i < at ? <Check size={13} /> : i + 1}</span>
          <span className={`hidden text-12.5 sm:inline ${i === at ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{s}</span></span>
        {i < STEPS.length - 1 && <span className={`mx-2 h-px flex-1 ${i < at ? 'bg-emerald-400' : 'bg-slate-200'}`} />}
      </li>))}</ol>
  );
}

/** Connect the website in five steps: confirm the site type, choose how to reach it, give the login, test it, finish. The login is tested before it is saved and stored encrypted. */
export default function ConnectWizard({ b, d, caps, onDone, onClose }) {
  const offered = d.plan.methods.map(m => m.key).filter(k => METHODS[k]);
  const [at, setAt] = useState(0);
  const [way, setWay] = useState(offered[0] || '');
  const [f, setF] = useState({});
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [res, setRes] = useState(null); // {ok, message, checks}
  const [bridge, setBridge] = useState(null);
  const m = METHODS[way];
  const run = async (what, fn) => { setBusy(what); setErr(''); try { return await fn(); } catch (e) { setErr(e.message || 'Failed'); return null; } finally { setBusy(''); } };
  const detect = () => run('detect', async () => { await api(`/businesses/${b.id}/site-integration/detect`, { method: 'POST', body: {}, timeout: 60000 }); await onDone(); });
  const test = () => run('test', async () => {
    setRes(null);
    let out;
    if (m.kind === 'wordpress') {
      const r = await api(`/businesses/${b.id}/site-integration/connect`, { method: 'POST', body: { method: 'wordpress', url: b.website, username: f.username || '', secret: f.secret || '', save: true }, timeout: 90000 });
      out = { ok: !!r.ok, message: r.ok ? 'WordPress accepted the login.' : ((r.steps || []).find(x => !x.ok)?.detail || 'WordPress did not accept this login.'), checks: (r.steps || []).map(x => ({ ok: x.ok, text: x.detail || x.step || x.name })) };
    } else if (m.kind === 'site') {
      const r = await api(`/businesses/${b.id}/site-integration/connect`, { method: 'POST', body: { method: way, url: f.url || b.website, secret: f.secret || '', save: true }, timeout: 90000 });
      out = { ok: !!r.ok, message: r.ok ? `${m.label} accepted the login.` : ((r.steps || []).find(x => !x.ok)?.detail || `${m.label} did not accept this login.`), checks: (r.steps || []).map(x => ({ ok: x.ok, text: x.detail || x.step || x.name })) };
    } else {
      const r = await api(`/businesses/${b.id}/site-changes/connect-files`, { method: 'POST', body: { adapter: way, fields: f }, timeout: 120000 });
      out = { ok: true, message: r.message || 'Connected.', checks: [] };
    }
    setRes(out); setAt(out.ok ? 4 : 3);
    if (out.ok) await onDone();
  });
  const dlBridge = () => run('bridge', async () => { const r = await api(`/businesses/${b.id}/site-changes/bridge-plugin`, { raw: true }); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'growzen-seo-bridge.zip'; a.click(); });
  const chkBridge = () => run('bcheck', async () => setBridge(await api(`/businesses/${b.id}/site-changes/bridge-check`, { method: 'POST' })));
  const missing = m ? m.fields.filter(([k]) => !(f[k] || '').trim() && !['port', 'branch', 'site', 'base_url', 'root', 'tls'].includes(k) && !(['url'].includes(k))) : [];
  return (
    <div className="space-y-5">
      <Stepper at={at} />
      <div className="min-h-[11rem]">
        {at === 0 && (
          <div className="space-y-3 text-13">
            <div><div className="text-12 font-semibold uppercase tracking-wide text-slate-500">Website</div><div className="mt-0.5 text-15 font-semibold text-slate-900">{b.website || 'not set'}</div></div>
            <div className="flex flex-wrap items-center gap-2"><span className="text-slate-600">Detected as</span><b className="text-slate-900">{d.plan.title}</b><Badge tone={d.plan.status === 'ready' ? 'green' : d.plan.status === 'partial' ? 'amber' : 'gray'}>{d.plan.status === 'ready' ? 'Connection works today' : d.plan.status === 'partial' ? 'Partly built' : 'Connector planned'}</Badge>
              <Button size="sm" icon={busy === 'detect' ? Loader2 : RefreshCw} disabled={!!busy || !b.website} onClick={detect}>Detect again</Button></div>
            {!offered.length && <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900 ring-1 ring-amber-200">There is no way to connect this kind of website yet. The agent prepares each change and checks the live page after you paste it.</p>}
          </div>)}
        {at === 1 && (
          <div className="space-y-2" role="radiogroup" aria-label="How to reach the website">{offered.map(k => (
            <label key={k} className={`flex cursor-pointer items-start gap-3 rounded-xl px-4 py-3 ring-1 ${way === k ? 'bg-indigo-50 ring-indigo-400' : 'bg-white ring-slate-200 hover:bg-slate-50'}`}>
              <input type="radio" name="way" className="mt-1 accent-indigo-600" checked={way === k} onChange={() => { setWay(k); setF({}); setErr(''); }} />
              <span className="min-w-0"><span className="flex items-center gap-2 text-13.5 font-semibold text-slate-900">{METHODS[k].label}{METHODS[k].recommended && <Badge tone="green">recommended</Badge>}</span><span className="block text-12.5 text-slate-600">{METHODS[k].help}</span></span>
            </label>))}</div>)}
        {at === 2 && m && (
          <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <div><div className="text-13 font-semibold text-slate-900">Get the login from {m.label}</div>
              <ol className="mt-2 space-y-1.5 text-13 text-slate-700">{(m.steps || [m.help]).map((s, i) => <li key={i} className="flex gap-2"><span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-slate-100 text-11 font-semibold text-slate-600">{i + 1}</span>{s}</li>)}</ol></div>
            <div className="space-y-2"><div className="text-13 font-semibold text-slate-900">Paste it here</div>
              {m.fields.map(([k, lab, type]) => <input key={k} type={type || 'text'} autoComplete="off" placeholder={lab} aria-label={lab} value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })} className={inputCls} />)}
              {way === 'ftp' && <label className="inline-flex items-center gap-2 text-12.5 text-slate-600"><input type="checkbox" checked={!!f.tls} onChange={e => setF({ ...f, tls: e.target.checked })} />Use FTPS (encrypted)</label>}
              <p className="text-12 text-slate-500">Stored encrypted. It is tested before it is saved, and never shown again.</p></div>
          </div>)}
        {at === 3 && (
          <div className="space-y-3 text-13">
            {busy === 'test' ? <div className="flex items-center gap-2 text-slate-700"><Loader2 size={16} className="animate-spin" />Testing the login on {b.website}…</div>
              : res && !res.ok ? <div className="space-y-2"><div className="flex items-start gap-2 font-semibold text-red-700"><XCircle size={16} className="mt-0.5 shrink-0" />{res.message}</div>
                {res.checks.length > 0 && <ul className="space-y-1">{res.checks.map((c, i) => <li key={i} className="flex gap-2 text-slate-700">{c.ok ? <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" /> : <XCircle size={14} className="mt-0.5 shrink-0 text-red-500" />}{c.text}</li>)}</ul>}
                <p className="text-slate-600">Go back, correct the login and test again. Nothing was saved.</p></div>
                : <p className="text-slate-700">Ready to test the {m?.label} login against {b.website}. The software only reads and checks; it saves the login only if the test passes.</p>}
          </div>)}
        {at === 4 && res && (
          <div className="space-y-3 text-13">
            <div className="flex items-start gap-2 font-semibold text-emerald-700"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{res.message}</div>
            {res.checks.length > 0 && <ul className="space-y-1">{res.checks.map((c, i) => <li key={i} className="flex gap-2 text-slate-700"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-emerald-600" />{c.text}</li>)}</ul>}
            {m?.kind === 'wordpress' ? (
              <div className="rounded-xl bg-slate-50 p-3 ring-1 ring-slate-200"><div className="font-semibold text-slate-900">One more thing: the GrowZen SEO Bridge plugin</div>
                <p className="mt-1 text-slate-600">It lets the login set SEO titles, descriptions, text and redirects, and every change can be undone. Download it, then in WordPress: Plugins, Add New, Upload Plugin, Activate.</p>
                <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" icon={busy === 'bridge' ? Loader2 : Download} disabled={!!busy} onClick={dlBridge}>Download the plugin</Button><Button size="sm" icon={busy === 'bcheck' ? Loader2 : Check} disabled={!!busy} onClick={chkBridge}>Check it is installed</Button></div>
                {bridge && <p className={`mt-2 font-semibold ${bridge.ok ? 'text-emerald-700' : 'text-amber-800'}`}>{bridge.message}</p>}</div>
            ) : <p className="text-slate-600">Changes now reach the site through {m?.label}. A change is one commit or upload, and Undo restores the earlier file.</p>}
          </div>)}
      </div>
      <ErrorNote>{err}</ErrorNote>
      <div className="flex items-center justify-between border-t border-slate-100 pt-3">
        <Button size="sm" icon={ChevronLeft} disabled={at === 0 || at === 4 || !!busy} onClick={() => { setAt(at - 1); setErr(''); }}>Back</Button>
        {at < 2 && <Button size="sm" variant="primary" disabled={(at === 0 && !offered.length) || (at === 1 && !way)} onClick={() => setAt(at + 1)}>Next<ChevronRight size={14} /></Button>}
        {at === 2 && <Button size="sm" variant="primary" disabled={missing.length > 0 || !!busy} onClick={() => { setAt(3); test(); }}>Test the login</Button>}
        {at === 3 && <Button size="sm" variant="primary" icon={busy === 'test' ? Loader2 : RefreshCw} disabled={!!busy || missing.length > 0} onClick={test}>Test again</Button>}
        {at === 4 && <Button size="sm" variant="primary" icon={Check} onClick={() => { setAt(0); setRes(null); setF({}); onClose && onClose(); }}>Done</Button>}
      </div>
    </div>
  );
}
