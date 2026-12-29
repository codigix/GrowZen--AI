import React, { useState } from 'react';
import { Download, Check, Undo2, X, RefreshCw, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, SkList, inputCls } from './SeoUi';
import { api, useApi } from './seoApi';

const HEAD_LABEL = { canonical: 'Canonical address', og_title: 'Share title', og_description: 'Share description', og_type: 'Share type', og_url: 'Share address', og_site_name: 'Share site name', og_image: 'Share image', twitter_card: 'Twitter card', twitter_title: 'Twitter title', twitter_description: 'Twitter description', twitter_image: 'Twitter image', jsonld: 'Structured data', analytics_id: 'Google Analytics tag' };
const ST = { pending: ['Waiting', 'amber'], applied: ['Applied', 'sky'], verified: ['Live and confirmed', 'green'], failed: ['Not working', 'red'], reverted: ['Undone', 'gray'], rejected: ['Rejected', 'gray'], manual: ['Paste needed', 'amber'] };
const METHOD = { wordpress: 'WordPress', git: 'the site files', manual: 'copy and paste' };

function Pair({ label, before, after }) {
  if (!after) return null;
  return (
    <div className="grid gap-2 sm:grid-cols-2 text-13">
      <div className="rounded-lg bg-slate-50 px-3 py-2 ring-1 ring-slate-200"><div className="text-11.5 font-semibold uppercase tracking-wide text-slate-500">{label}: now</div><div className="mt-0.5 text-slate-700 break-words">{before || <span className="text-slate-400">empty</span>}</div></div>
      <div className="rounded-lg bg-emerald-50 px-3 py-2 ring-1 ring-emerald-200"><div className="text-11.5 font-semibold uppercase tracking-wide text-emerald-700">{label}: new</div><div className="mt-0.5 text-slate-900 break-words">{after}</div></div>
    </div>
  );
}

function Change({ b, c, onDone, checked, onToggle, locked }) {
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const act = async (what) => { setBusy(what); setErr(''); try { await api(`/businesses/${b.id}/site-changes/${c.id}/${what}`, { method: 'POST', timeout: 180000 }); await onDone(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const [lab, tone] = ST[c.status] || ST.pending;
  const off = !!busy || locked;
  const extra = Object.entries(c.fields || {}).filter(([k, v]) => !['title', 'description', 'focus_keyword'].includes(k) && v && (!Array.isArray(v) || v.length));
  const code = c.snippet || `<title>${c.fields?.title || ''}</title>\n<meta name="description" content="${c.fields?.description || ''}">`;
  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {onToggle && <input type="checkbox" className="h-4 w-4 cursor-pointer accent-indigo-600" checked={checked} onChange={() => onToggle(c.id)} aria-label={`Select ${new URL(c.url).pathname}`} />}
        <a href={c.url} target="_blank" rel="noreferrer" className="text-13.5 font-semibold text-indigo-700 hover:underline inline-flex items-center gap-1 break-all">{new URL(c.url).pathname}<ExternalLink size={12} /></a>
        <Badge tone={tone}>{lab}</Badge>
        {c.method && <span className="text-12 text-slate-500">via {METHOD[c.method] || c.method}</span>}
        <span className="flex-1" />
        {['pending', 'manual', 'failed'].includes(c.status) && <Button size="sm" variant="primary" icon={busy === 'apply' ? Loader2 : Check} disabled={off} onClick={() => act('apply')}>Apply to the website</Button>}
        {['applied', 'failed', 'manual'].includes(c.status) && <Button size="sm" icon={busy === 'verify' ? Loader2 : RefreshCw} disabled={off} onClick={() => act('verify')} title="Read the live page again">Check the live page</Button>}
        {['applied', 'verified', 'failed'].includes(c.status) && c.method && c.method !== 'manual' && <Button size="sm" icon={Undo2} disabled={off} onClick={() => act('revert')}>Undo</Button>}
        {['pending', 'manual', 'failed'].includes(c.status) && <Button size="sm" icon={X} disabled={off} onClick={() => act('reject')}>Reject</Button>}
      </div>
      <Pair label="Title" before={c.before?.title} after={c.fields?.title} />
      <Pair label="Description" before={c.before?.description} after={c.fields?.description} />
      {extra.length > 0 && (
        <details className="rounded-lg bg-slate-50 px-3 py-2 text-12.5 ring-1 ring-slate-200">
          <summary className="cursor-pointer font-semibold text-slate-700">Also added to the page head ({extra.length}): {extra.map(([k]) => HEAD_LABEL[k] || k).join(', ')}</summary>
          <ul className="mt-1.5 space-y-1">{extra.map(([k, v]) => <li key={k} className="break-all"><span className="font-semibold text-slate-600">{HEAD_LABEL[k] || k}: </span><span className="text-slate-700">{k === 'jsonld' ? (v || []).map(n => n['@type']).join(', ') : String(v)}</span></li>)}</ul>
        </details>)}
      {c.result && (
        <div className="rounded-lg bg-emerald-50 px-3 py-2 text-12.5 ring-1 ring-emerald-200">
          <div className="font-semibold text-emerald-900">Page SEO re-checked after the change: {c.result.fixed.length ? `${c.result.fixed.length} check${c.result.fixed.length === 1 ? '' : 's'} turned green` : 'no check changed'} · must-fix items {c.result.red_before} → {c.result.red_after}</div>
          {c.result.fixed.length > 0 && <div className="text-emerald-800">Now passing: {c.result.fixed.join(', ')}</div>}
          {c.result.worse.length > 0 && <div className="font-semibold text-red-700">Got worse: {c.result.worse.join(', ')}</div>}
          {c.result.still.length > 0 && <div className="text-slate-600">Still open: {c.result.still.map(x => `${x.check} (${x.level === 'red' ? 'must fix' : 'recommended'}: ${x.value})`).join(' · ')}</div>}
        </div>)}
      {c.impact && <div className="rounded-lg bg-sky-50 px-3 py-2 text-12.5 text-sky-900 ring-1 ring-sky-200"><span className="font-semibold">Search results after the change: </span>{c.impact.ready ? c.impact.verdict : c.impact.note}</div>}
      {c.note && <p className="text-12.5 text-slate-600">{c.note}</p>}
      {c.status === 'manual' && <button type="button" onClick={() => navigator.clipboard?.writeText(code)} className="inline-flex cursor-pointer items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline"><Copy size={12} />Copy all the head tags to paste</button>}
      <ErrorNote>{err}</ErrorNote>
    </li>
  );
}


export const WAYS = {
  wordpress: { label: 'WordPress', help: 'In WordPress: Users, Profile, Application Passwords, add one named GrowZen, and paste it here.', fields: [['username', 'WordPress username'], ['secret', 'Application password', 'password']] },
  github: { label: 'GitHub', help: 'Create a fine-grained token for this repository with Contents: Read and write.', fields: [['repo', 'Repository (owner/name)'], ['branch', 'Branch (optional)'], ['token', 'Access token', 'password']] },
  gitlab: { label: 'GitLab', help: 'Create a project access token with the write_repository scope (Developer role or higher).', fields: [['project', 'Project (group/name)'], ['branch', 'Branch (optional)'], ['base_url', 'GitLab address (only if self-hosted)'], ['token', 'Access token', 'password']] },
  netlify: { label: 'Netlify', help: 'Netlify, User settings, Applications, New access token.', fields: [['site', 'Site name or id (optional)'], ['token', 'Access token', 'password']] },
  ftp: { label: 'FTP / FTPS', help: 'The FTP login from your hosting panel. Leave the folder empty to use the login folder.', fields: [['host', 'Host'], ['port', 'Port (21)'], ['user', 'Username'], ['root', 'Website folder (for example public_html)'], ['password', 'Password', 'password']] },
  sftp: { label: 'SFTP', help: 'The SSH/SFTP login of your hosting. The server key is saved on the first connection.', fields: [['host', 'Host'], ['port', 'Port (22)'], ['user', 'Username'], ['root', 'Website folder (for example public_html)'], ['password', 'Password', 'password']] },
};

export function Connect({ b, c, onDone, only }) {
  const ways = Object.entries(WAYS).filter(([k]) => !only?.length || only.includes(k));
  const [way, setWay] = useState(() => (ways.some(([k]) => k === (c.platform === 'wordpress' ? 'wordpress' : 'github')) ? (c.platform === 'wordpress' ? 'wordpress' : 'github') : (ways[0] || ['github'])[0]));
  const [f, setF] = useState({});
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const w = WAYS[way];
  const run = async (what, fn) => { setBusy(what); setErr(''); setOk(''); try { await fn(); await onDone(); } catch (e) { setErr(e.message || 'Failed'); } finally { setBusy(''); } };
  const detect = () => run('detect', async () => { await api(`/businesses/${b.id}/site-integration/detect`, { method: 'POST', body: {}, timeout: 60000 }); setOk('The website was checked again.'); });
  const connect = () => run('connect', async () => {
    if (way === 'wordpress') {
      const r = await api(`/businesses/${b.id}/site-integration/connect`, { method: 'POST', body: { method: 'wordpress', url: c.website, username: f.username || '', secret: f.secret || '', save: true }, timeout: 90000 });
      if (!r.ok) throw new Error((r.steps || []).find(x => !x.ok)?.detail || 'WordPress did not accept this login.');
      setOk('WordPress is connected.');
    } else {
      const r = await api(`/businesses/${b.id}/site-changes/connect-files`, { method: 'POST', body: { adapter: way, fields: f }, timeout: 120000 });
      setOk(r.message || 'Connected.');
    }
    setF({});
  });
  return (
    <div className="mt-3 rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200 space-y-3">
      <div className="text-13.5 font-semibold text-slate-900">Connect this website so changes can be applied</div>
      <ol className="space-y-3 text-13">
        <li className="space-y-1.5">
          <div className="font-semibold text-slate-800">1. What is the site built with?</div>
          <div className="flex flex-wrap items-center gap-2 text-slate-600">
            <Badge tone="gray">{c.platform}</Badge>{c.detected?.cms && <span>{String(c.detected.cms)}</span>}
            <Button size="sm" icon={busy === 'detect' ? Loader2 : RefreshCw} disabled={!!busy || !c.website} onClick={detect}>Detect again</Button>
            <span className="text-12.5 text-slate-500">WordPress sites need a login. Other sites need access to their files (GitHub, GitLab, Netlify, FTP or SFTP).</span>
          </div>
        </li>
        <li className="space-y-2">
          <div className="font-semibold text-slate-800">2. How can GrowZen reach it?</div>
          <div className="flex flex-wrap gap-1.5">{ways.map(([k, v]) => (
            <button key={k} type="button" onClick={() => { setWay(k); setF({}); setErr(''); setOk(''); }} className={`cursor-pointer rounded-full px-3 py-1 text-12.5 font-semibold ring-1 ${way === k ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-100'}`}>{v.label}{c.adapter === k || (k === 'wordpress' && c.method === 'wordpress' && c.can_apply) ? ' ✓' : ''}</button>))}</div>
          <p className="text-12.5 text-slate-600">{w.help}</p>
          <div className="grid gap-2 sm:grid-cols-2">{w.fields.map(([k, lab, type]) => (
            <input key={k} type={type || 'text'} autoComplete="off" placeholder={lab} aria-label={lab} value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })} className={inputCls} />))}</div>
          {way === 'ftp' && <label className="inline-flex items-center gap-2 text-12.5 text-slate-600"><input type="checkbox" checked={!!f.tls} onChange={e => setF({ ...f, tls: e.target.checked })} />Use FTPS (encrypted)</label>}
          <div><Button variant="primary" size="sm" icon={busy === 'connect' ? Loader2 : Check} disabled={!!busy || !c.website} onClick={connect}>Test and save the connection</Button></div>
        </li>
        <li className="text-slate-600"><span className="font-semibold text-slate-800">3. </span>{way === 'wordpress' ? 'Install the GrowZen SEO Bridge on the site (download below), then press Refresh. It lets the login set the SEO title and description.' : 'Nothing to install: a change is one commit or upload of the page file, and Undo restores the earlier file.'}</li>
      </ol>
      {ok && <p className="text-13 font-semibold text-emerald-700">{ok}</p>}
      <ErrorNote>{err}</ErrorNote>
    </div>
  );
}

/** How changes reach this project's website, and the queue of changes: prepared from the page plans, applied through the site connection, read back from the live page. */
export default function SiteChangesPanel({ b }) {
  const o = useApi(`/businesses/${b.id}/site-changes`);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState(false);
  const [hist, setHist] = useState(false);
  const [chk, setChk] = useState(null); // the answer of "Check the bridge"
  const [checking, setChecking] = useState(false);
  const [sel, setSel] = useState(() => new Set());
  const [bulk, setBulk] = useState('');
  const [bulkMsg, setBulkMsg] = useState('');
  if (o.error) return <Card title="Website changes"><ErrorNote>{o.error.message}</ErrorNote></Card>;
  if (!o.data) return <Card title="Website changes"><SkList rows={3} /></Card>;
  const { capabilities: c, changes } = o.data;
  const hidden = changes.filter(x => ['rejected', 'reverted'].includes(x.status)).length;
  const shown = hist ? changes : changes.filter(x => !['rejected', 'reverted'].includes(x.status));
  const ACTS = { apply: ['pending', 'manual', 'failed'], verify: ['applied', 'failed', 'manual'], revert: ['applied', 'verified', 'failed'], reject: ['pending', 'manual', 'failed'] };
  const pickable = shown.filter(x => Object.values(ACTS).some(s => s.includes(x.status)));
  const chosen = shown.filter(x => sel.has(x.id));
  const can = (a) => chosen.filter(x => ACTS[a].includes(x.status)).length;
  const toggle = (id) => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = pickable.length > 0 && pickable.every(x => sel.has(x.id));
  const runBulk = async (action) => {
    const ids = chosen.filter(x => ACTS[action].includes(x.status)).map(x => x.id);
    if (!ids.length) return;
    setBulk(action); setBulkMsg(''); setErr('');
    try {
      const r = await api(`/businesses/${b.id}/site-changes/bulk`, { method: 'POST', body: { ids, action }, timeout: 900000 });
      const parts = Object.entries(r.summary || {}).map(([s, n]) => `${n} ${(ST[s] || [s])[0].toLowerCase()}`);
      setBulkMsg(`${r.done.length} change${r.done.length === 1 ? '' : 's'} processed${parts.length ? `: ${parts.join(', ')}` : ''}.${r.skipped.length ? ` ${r.skipped.length} skipped (not in a state that allows this).` : ''}`);
      setSel(new Set()); await o.reload(true);
    } catch (e) { setErr(e.message); } finally { setBulk(''); }
  };
  const download = async () => {
    setErr('');
    try {
      const r = await api(`/businesses/${b.id}/site-changes/bridge-plugin`, { raw: true });
      const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = 'growzen-seo-bridge.zip'; a.click();
    } catch (e) { setErr(e.message); }
  };
  const check = async () => {
    setErr(''); setChecking(true); setChk(null);
    try { setChk(await api(`/businesses/${b.id}/site-changes/bridge-check`, { method: 'POST' })); o.reload(true); } catch (e) { setErr(e.message); } finally { setChecking(false); }
  };
  return (
    <Card title="Website changes" subtitle="Title and description from each page plan, set on the live page, read back to prove it worked, and undoable."
      action={<Button size="sm" icon={RefreshCw} onClick={() => o.reload(true)}>Refresh</Button>}>
      <div className="flex flex-wrap items-center gap-2 text-13">
        <span className="text-slate-600">Website: <b className="text-slate-900">{c.website || 'not set'}</b></span>
        <Badge tone="gray">{c.platform}</Badge>
        <Badge tone={c.can_apply ? 'green' : 'amber'}>{c.can_apply ? `Changes can be applied (${METHOD[c.method]})` : 'Copy and paste only for now'}</Badge>
      </div>
      {!c.can_apply && c.website && <Connect b={b} c={c} onDone={() => o.reload(true)} />}
      {c.can_apply && <div className="mt-2"><button type="button" onClick={() => setEdit(!edit)} className="cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">{edit ? 'Hide connection settings' : 'Change the connection'}</button>{edit && <Connect b={b} c={c} onDone={() => o.reload(true)} />}</div>}
      {c.needs?.length > 0 && <ul className="mt-2 list-disc pl-5 space-y-1 text-13 text-amber-800">{c.needs.map(n => <li key={n}>{n}</li>)}</ul>}
      {c.method === 'wordpress' && <div className="mt-3 flex flex-wrap items-center gap-2 text-13 text-slate-600">
        <Button size="sm" icon={Download} onClick={download}>Download the GrowZen SEO Bridge</Button>
        <Button size="sm" icon={Check} busy={checking} onClick={check} title="Asks the site now whether the file is uploaded and up to date. Nothing is changed on the site.">Check the bridge</Button>
        <span>In WordPress: Plugins, Add New, Upload Plugin, choose the zip, Activate. It lets the automation set SEO titles and descriptions, page text, answers and questions, image descriptions, robots.txt, llms.txt and redirects for a logged-in editor, and every change can be undone.</span>
      </div>}
      {chk && <div className={`mt-2 rounded-lg px-3 py-2 text-13 ring-1 ${chk.ok ? 'bg-emerald-50 text-emerald-900 ring-emerald-200' : 'bg-amber-50 text-amber-900 ring-amber-200'}`}><b>{chk.ok ? 'Confirmed. ' : 'Not confirmed. '}</b>{chk.message}</div>}
      <ErrorNote>{err}</ErrorNote>
      <div className="mt-4">
        {!changes.length ? <p className="text-13 text-slate-500">No changes yet. Write a page's SEO plan on the Page SEO page; the autopilot prepares the change from it.</p>
          : <>
            {pickable.length > 1 && (
              <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-13 ring-1 ring-slate-200">
                <label className="inline-flex cursor-pointer items-center gap-2 font-semibold text-slate-700"><input type="checkbox" className="h-4 w-4 cursor-pointer accent-indigo-600" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(pickable.map(x => x.id)))} />Select all ({pickable.length})</label>
                <span className="text-slate-500">{chosen.length ? `${chosen.length} selected` : 'Tick the changes to do together'}</span>
                <span className="flex-1" />
                <Button size="sm" variant="primary" icon={bulk === 'apply' ? Loader2 : Check} disabled={!!bulk || !can('apply')} onClick={() => runBulk('apply')}>Apply selected{can('apply') ? ` (${can('apply')})` : ''}</Button>
                <Button size="sm" icon={bulk === 'verify' ? Loader2 : RefreshCw} disabled={!!bulk || !can('verify')} onClick={() => runBulk('verify')}>Check live pages</Button>
                <Button size="sm" icon={bulk === 'revert' ? Loader2 : Undo2} disabled={!!bulk || !can('revert')} onClick={() => runBulk('revert')}>Undo selected</Button>
                <Button size="sm" icon={bulk === 'reject' ? Loader2 : X} disabled={!!bulk || !can('reject')} onClick={() => runBulk('reject')}>Reject selected</Button>
              </div>)}
            {bulk && <p className="mb-2 text-13 text-slate-600">Working on {chosen.length} changes. This can take a few minutes; keep this page open.</p>}
            {bulkMsg && <p className="mb-2 text-13 font-semibold text-emerald-800">{bulkMsg}</p>}
            <ul className="divide-y divide-slate-100">{shown.map(ch => <Change key={ch.id} b={b} c={ch} onDone={() => o.reload(true)} locked={!!bulk} checked={sel.has(ch.id)} onToggle={pickable.length > 1 && pickable.some(x => x.id === ch.id) ? toggle : null} />)}</ul>
            {!shown.length && <p className="text-13 text-slate-500">Nothing is waiting or live. Rejected and undone changes are hidden.</p>}
            {hidden > 0 && <button type="button" onClick={() => setHist(h => !h)} className="mt-2 cursor-pointer text-12.5 font-semibold text-indigo-700 hover:underline">{hist ? 'Hide' : 'Show'} {hidden} rejected or undone change{hidden === 1 ? '' : 's'} (history)</button>}
          </>}
      </div>
    </Card>
  );
}
