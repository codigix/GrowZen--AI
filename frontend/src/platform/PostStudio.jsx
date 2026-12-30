import React, { useRef, useState } from 'react';
import { Sparkles, ImagePlus, RefreshCw } from 'lucide-react';
import { Card, Button, ErrorNote, inputCls, useAction, useToast } from './SeoUi';
import { api, useApi, SEO_API } from './seoApi';
import { readBase64 } from './GbpEditors';

// An uploaded picture is saved with its public address; it is shown from this server so it loads here too.
const localPic = (u) => { const m = String(u || '').match(/\/public\/gbp-post-image\/.*$/); return m ? `${SEO_API}${m[0]}` : u; };

const uploadPhoto = async (businessId, file) => {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP photo.');
  if (file.size > 25 * 1024 * 1024) throw new Error('Photos must be under 25 MB.');
  const r = await api(`/businesses/${businessId}/gbp/post-picture`, { method: 'POST', body: { data_base64: await readBase64(file), name: file.name } });
  return r.url;
};

function FileInput({ inputRef, onFile }) {
  return <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />;
}

/** A new post from a topic (suggested or typed) or from the person's own photo. It waits for approval like every other post. */
export function PostCreator({ business, onCreated }) {
  const topics = useApi(`/businesses/${business.id}/posts/topics`);
  const [topic, setTopic] = useState('');
  const [photo, setPhoto] = useState('');
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const fileRef = useRef(null);

  const create = () => run('create', async () => {
    const r = await api(`/businesses/${business.id}/posts/from-idea`, { method: 'POST', body: { topic, image_url: photo }, timeout: 240000 });
    setTopic(''); setPhoto('');
    await onCreated();
    toast(r.note || 'Post added below. Check it, then approve.');
  });

  return (
    <Card title="Create a Google post" subtitle="Pick a topic, or add your photo and the post is written about what it shows">
      <div className="space-y-3">
        {(topics.data?.topics || []).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {topics.data.topics.map(x => (
              <button key={x} type="button" onClick={() => setTopic(x)} className={`text-12 px-2.5 py-1 rounded-lg border cursor-pointer ${topic === x ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'}`}>{x}</button>
            ))}
          </div>
        )}
        <input className={inputCls} value={topic} onChange={e => setTopic(e.target.value)} placeholder="Or type your own topic" aria-label="Post topic" />
        <div className="flex flex-wrap items-center gap-3">
          {photo && <img src={localPic(photo)} alt="Your photo" className="h-16 rounded border border-slate-200" />}
          <Button size="sm" variant="secondary" icon={ImagePlus} busy={busy === 'up'} onClick={() => fileRef.current?.click()}>{photo ? 'Change photo' : 'Add my photo'}</Button>
          {photo && <Button size="sm" variant="ghost" onClick={() => setPhoto('')}>Remove photo</Button>}
          <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'create'} disabled={!topic.trim() && !photo} onClick={create}>Create post</Button>
          <FileInput inputRef={fileRef} onFile={f => run('up', async () => setPhoto(await uploadPhoto(business.id, f)))} />
        </div>
        <ErrorNote>{error}</ErrorNote>
      </div>
      {toastNode}
    </Card>
  );
}

/** The picture a waiting post will go out with, and the ways to change it. */
export function PostPicture({ post, onChanged }) {
  const [busy, error, run] = useAction();
  const drawFile = useRef(null);
  const writeFile = useRef(null);
  const bid = post.business_id;
  const change = async (body) => { await api(`/businesses/${bid}/posts/${post.id}/picture`, { method: 'POST', body, timeout: 240000 }); await onChanged(); };
  const withFile = (key, write_text) => (f) => run(key, async () => change({ image_url: await uploadPhoto(bid, f), write_text }));

  return (
    <div className="mt-3.5 space-y-2">
      {post.image_url
        ? <img src={localPic(post.image_url)} alt={post.title || 'Post picture'} className="max-h-64 rounded border border-slate-200" />
        : <p className="text-12 text-amber-700">No picture yet.</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" icon={RefreshCw} busy={busy === 'ai'} disabled={!!busy} onClick={() => run('ai', () => change({}))}>Draw new picture</Button>
        <Button size="sm" variant="secondary" icon={ImagePlus} busy={busy === 'photo'} disabled={!!busy} onClick={() => drawFile.current?.click()}>Use my photo</Button>
        <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'write'} disabled={!!busy} onClick={() => writeFile.current?.click()}>Write post from my photo</Button>
      </div>
      <FileInput inputRef={drawFile} onFile={withFile('photo', false)} />
      <FileInput inputRef={writeFile} onFile={withFile('write', true)} />
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
