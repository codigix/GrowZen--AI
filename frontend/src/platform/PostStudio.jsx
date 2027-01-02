import React, { useRef, useState } from 'react';
import { ImagePlus, Loader2, Sparkles } from 'lucide-react';
import { Button, ErrorNote, inputCls, useAction } from './SeoUi';
import { api, useApi, SEO_API } from './seoApi';
import { readBase64 } from './GbpEditors';

const localPic = (u) => { const m = String(u || '').match(/\/public\/gbp-post-image\/.*$/); return m ? `${SEO_API}${m[0]}` : u; };

/** A post's picture: read from this server first, then from its own address (it was made on another server, or that address is a tunnel that is down). When it is at neither, `children` show instead and `onError` is told. */
export function PostImg({ src, onError, children = null, ...rest }) {
  const [missing, setMissing] = useState([]);
  const at = [localPic(src), src].find(u => u && !missing.includes(u));
  return at ? <img alt="" {...rest} src={at} referrerPolicy="no-referrer" onError={() => { setMissing([...missing, at]); if (at === src) onError?.(); }} /> : children;
}

export const uploadPhoto = async (businessId, file) => {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP photo.');
  if (file.size > 25 * 1024 * 1024) throw new Error('Photos must be under 25 MB.');
  const r = await api(`/businesses/${businessId}/gbp/post-picture`, { method: 'POST', body: { data_base64: await readBase64(file), name: file.name } });
  return r.url;
};

export function FileInput({ inputRef, onFile }) {
  return <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />;
}

/** A new post from a topic (suggested or typed) or from the person's own photo. It waits for approval like every other post. */
export function PostCreator({ business, busy: wait, error, onCreate }) {
  const topics = useApi(`/businesses/${business.id}/posts/topics`);
  const [topic, setTopic] = useState('');
  const [photo, setPhoto] = useState('');
  const [uploading, uploadError, run] = useAction();
  const fileRef = useRef(null);

  return (
    <div className="space-y-4">
      <div>
        <label htmlFor="post-topic" className="mb-1.5 block text-13 font-bold text-slate-900">What is it about?</label>
        <input id="post-topic" className={inputCls} value={topic} disabled={wait} onChange={e => setTopic(e.target.value)} placeholder={photo ? 'Leave empty to write about your photo' : 'For example: what to bring to a fitting'} />
        {(topics.data?.topics || []).length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">{topics.data.topics.map(x => <button key={x} type="button" aria-pressed={topic === x} disabled={wait} onClick={() => setTopic(topic === x ? '' : x)} className={`rounded-full px-3 py-1 text-12.5 font-semibold ring-1 cursor-pointer disabled:cursor-default ${topic === x ? 'bg-indigo-600 text-white ring-indigo-600' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-100'}`}>{x}</button>)}</div>)}
      </div>
      <div>
        <p className="mb-1.5 text-13 font-bold text-slate-900">Picture</p>
        <div className="flex flex-wrap items-center gap-3">
          <PostImg src={photo} alt="Your photo" className="h-16 w-16 rounded-lg object-cover ring-1 ring-slate-200" />
          <Button size="sm" icon={ImagePlus} busy={Boolean(uploading)} disabled={wait} onClick={() => fileRef.current?.click()}>{photo ? 'Change photo' : 'Add my photo'}</Button>
          {photo && <Button size="sm" variant="ghost" disabled={wait} onClick={() => setPhoto('')}>Remove photo</Button>}
          {!photo && <span className="text-13 text-slate-600">Without one, a photo from your website is used if it fits, or one is drawn.</span>}
          <FileInput inputRef={fileRef} onFile={f => run('up', async () => setPhoto(await uploadPhoto(business.id, f)))} />
        </div>
      </div>
      <ErrorNote>{uploadError || error}</ErrorNote>
      {wait ? <p role="status" className="flex items-center gap-2 rounded-lg bg-indigo-50 px-3 py-2.5 text-13 font-semibold text-indigo-900"><Loader2 size={16} aria-hidden="true" className="shrink-0 motion-safe:animate-spin" />{photo ? 'Writing the post about your photo.' : 'Writing the text, then making the picture. This takes about a minute. You can close this window.'}</p>
        : <Button variant="primary" icon={Sparkles} disabled={(!topic.trim() && !photo) || Boolean(uploading)} onClick={() => onCreate({ topic, image_url: photo })}>Write the post</Button>}
      <p className="text-12.5 text-slate-600">It waits for your approval like every other post.</p>
    </div>
  );
}
