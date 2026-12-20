import React, { useState } from 'react';
import { Check, X, Sparkles, Loader2, Unplug, Send, ExternalLink } from 'lucide-react';
import { Card, Button, Badge, ErrorNote, SkList, inputCls } from './SeoUi';
import { api, useApi } from './seoApi';

const ST = { draft: ['Draft: needs your approval', 'amber'], scheduled: ['Approved', 'sky'], posted: ['Posted', 'green'], failed: ['Failed', 'red'], rejected: ['Rejected', 'gray'] };
const when = (iso) => { const t = new Date(iso); return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); };

function Network({ b, n, onDone }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [eid, setEid] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const a = n.account;
  const save = async () => { setBusy(true); setErr(''); try { await api(`/businesses/${b.id}/social/accounts/${n.key}`, { method: 'PUT', body: { token, external_id: eid || null } }); setToken(''); setOpen(false); await onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const drop = async () => { setBusy(true); try { await api(`/businesses/${b.id}/social/accounts/${n.key}`, { method: 'DELETE' }); await onDone(); } finally { setBusy(false); } };
  return (
    <div className="rounded-lg ring-1 ring-slate-200 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-14 font-semibold text-slate-900">{n.label}</span>
        {a ? <Badge tone={a.status === 'connected' ? 'green' : 'red'}>{a.status === 'connected' ? `Connected: ${a.label}` : 'Needs a new token'}</Badge> : <Badge tone="gray">Not connected</Badge>}
        <span className="flex-1" />
        {a && <Button size="sm" icon={Unplug} disabled={busy} onClick={drop}>Disconnect</Button>}
        <Button size="sm" onClick={() => setOpen(o => !o)}>{open ? 'Close' : a ? 'Replace the token' : 'Connect'}</Button>
      </div>
      {a?.error && <p className="text-12.5 text-red-700">{a.error}</p>}
      {open && <div className="space-y-2">
        <p className="text-12.5 text-slate-600">{n.how}</p>
        {n.id_label && <input value={eid} onChange={e => setEid(e.target.value)} placeholder={n.id_label} aria-label={n.id_label} className={inputCls} />}
        <input value={token} onChange={e => setToken(e.target.value)} placeholder="Access token" type="password" autoComplete="off" aria-label="Access token" className={inputCls} />
        <div className="flex items-center gap-2"><Button size="sm" variant="primary" busy={busy} disabled={token.length < 10} onClick={save}>Check and save</Button><span className="text-12 text-slate-500">The network is asked first. The token is kept encrypted and never shown again.</span></div>
        <ErrorNote>{err}</ErrorNote>
      </div>}
    </div>
  );
}

function Post({ b, p, onDone }) {
  const [text, setText] = useState(p.text);
  const [img, setImg] = useState(p.image_url || '');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const editable = ['draft', 'failed'].includes(p.status);
  const dirty = text !== p.text || (img || '') !== (p.image_url || '');
  const call = async (path, method, body, key) => { setBusy(key); setErr(''); try { await api(`/businesses/${b.id}/social/posts/${p.id}${path}`, { method, body }); await onDone(); } catch (e) { setErr(e.message); } finally { setBusy(''); } };
  const [lab, tone] = ST[p.status] || ST.draft;
  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-13">
        <Badge tone="gray">{p.network}</Badge><Badge tone={tone}>{lab}</Badge>
        {p.due_at && p.status === 'scheduled' && <span className="text-slate-500">goes out {when(p.due_at)}</span>}
        {p.posted_at && <span className="text-slate-500">posted {when(p.posted_at)}</span>}
        {p.post_url && <a href={p.post_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-indigo-700 hover:underline">Open<ExternalLink size={12} /></a>}
        {p.source === 'autopilot' && <span className="text-slate-400">written by the autopilot</span>}
      </div>
      {editable ? <>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={4} className={`${inputCls} !h-auto py-2`} aria-label="Post text" />
        <div className="flex flex-wrap items-center gap-2"><span className={`text-11.5 tabular-nums ${text.length > p.limit ? 'text-red-600' : 'text-slate-500'}`}>{text.length} / {p.limit}</span>
          <input value={img} onChange={e => setImg(e.target.value)} placeholder={p.network === 'instagram' ? 'Public image address (required)' : 'Public image address (optional)'} aria-label="Image address" className={`${inputCls} !w-72`} /></div>
      </> : <p className="whitespace-pre-wrap text-13 text-slate-700">{p.text}</p>}
      {p.error && <p className="text-12.5 text-red-700">{p.error}</p>}
      <ErrorNote>{err}</ErrorNote>
      <div className="flex flex-wrap gap-2">
        {editable && dirty && <Button size="sm" busy={busy === 'save'} onClick={() => call('', 'PATCH', { text, image_url: img }, 'save')}>Save changes</Button>}
        {editable && <>
          <Button size="sm" variant="primary" icon={Check} busy={busy === 'ok'} disabled={dirty} title={dirty ? 'Save your changes first' : ''} onClick={() => call('/approve', 'POST', {}, 'ok')}>Approve for the next slot</Button>
          <Button size="sm" icon={Send} busy={busy === 'now'} disabled={dirty} onClick={() => call('/approve', 'POST', { now: true }, 'now')}>Approve and post now</Button>
          <Button size="sm" icon={X} busy={busy === 'no'} onClick={() => call('/reject', 'POST', {}, 'no')}>Reject</Button></>}
        {p.status === 'scheduled' && <Button size="sm" icon={X} busy={busy === 'no'} onClick={() => call('/reject', 'POST', {}, 'no')}>Cancel</Button>}
      </div>
    </li>
  );
}

/** Social networks of the project: connect, have posts written, approve, and see what went out. Nothing is posted without an approval (or the autopilot's Automatic policy). */
export default function SocialPanel({ b }) {
  const o = useApi(`/businesses/${b.id}/social`);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [topic, setTopic] = useState('');
  if (o.error) return <Card title="Social networks"><ErrorNote>{o.error.message}</ErrorNote></Card>;
  if (!o.data) return <Card title="Social networks"><SkList rows={3} /></Card>;
  const connected = o.data.networks.filter(n => n.account?.status === 'connected').map(n => n.key);
  const write = async () => { setBusy(true); setErr(''); try { await api(`/businesses/${b.id}/social/posts/draft`, { method: 'POST', body: { networks: connected, topic: topic || null }, timeout: 180000 }); setTopic(''); await o.reload(true); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Card title="Social networks" subtitle="Posts are written from your real profile and latest blog post. Nothing is posted until you approve it, unless the autopilot's social policy is Automatic.">
      <div className="grid gap-3 lg:grid-cols-2">{o.data.networks.map(n => <Network key={n.key} b={b} n={n} onDone={() => o.reload(true)} />)}</div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input value={topic} onChange={e => setTopic(e.target.value)} placeholder="Topic (optional): leave empty and it chooses from your profile" aria-label="Topic" className={`${inputCls} !w-96`} />
        <Button size="sm" variant="primary" icon={busy ? Loader2 : Sparkles} disabled={busy || !connected.length} title={connected.length ? '' : 'Connect a network first'} onClick={write}>Write posts for {connected.length ? connected.join(', ') : 'the connected networks'}</Button>
      </div>
      <ErrorNote>{err}</ErrorNote>
      <div className="mt-3">
        {!o.data.posts.length ? <p className="text-13 text-slate-500">No posts yet.</p> : <ul className="divide-y divide-slate-100">{o.data.posts.map(p => <Post key={`${p.id}-${p.status}`} b={b} p={p} onDone={() => o.reload(true)} />)}</ul>}
      </div>
    </Card>
  );
}
