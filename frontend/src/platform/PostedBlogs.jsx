import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, Plus, Trash2, PenLine, EyeOff, RefreshCw, RotateCcw, CheckCircle2, FileText, Globe, Archive, Loader2 } from 'lucide-react';
import { Card, Badge, Button, Modal, Field, ErrorNote, inputCls, useAction, useDoubleConfirm, SkList } from './SeoUi';
import { Act } from './TableBits';
import DataTable from './DataTable';
import { api, useApi } from './seoApi';
import FinalReview, { publishReviewed } from './FinalReview';

const urlOf = (a) => a.wp_url || a.react_url || a.view_url || '';  // view_url: the blog's own page, worked out from the site's blog address and its slug
const where = (a) => ({ wordpress: 'WordPress', react: 'React website', existing: 'Added by you', ghost: 'Ghost', shopify: 'Shopify', github: 'GitHub', webhook: 'Webhook' }[a.publish_method] || (a.react_status === 'publish' ? 'React website' : 'Website'));

/** Every blog that is posted on the website: open it, add one that is already live, take one down from the website, or remove it from the list. */
const fmtAmPm = (iso) => (iso ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\b(am|pm)\b/, m => m.toUpperCase()) : '—');

export default function PostedBlogs({ b, toast, onWrite, onOpenArticle }) {
  const list = useApi(`/businesses/${b.id}/articles`);
  const [busy, error, run] = useAction();
  const [ask, confirmNode] = useDoubleConfirm();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: '', url: '', keyword: '' });
  const [only, setOnly] = useState('live');
  const site = useApi(`/businesses/${b.id}/articles/site-blogs`); // read once when the page opens (the website's post list or sitemap), so the "Found on my website" tile has its count
  const [picked, setPicked] = useState([]);
  const [sel, setSel] = useState([]);  // ticked blogs of the list on screen (ids)
  const all = list.data?.articles || [];
  const live = useMemo(() => all.filter(a => a.wp_status === 'publish' || a.react_status === 'publish'), [all]);
  const removed = useMemo(() => all.filter(a => a.wp_status === 'deleted' || a.react_status === 'deleted'), [all]);
  const drafts = useMemo(() => all.filter(a => a.status === 'completed' && a.wp_status !== 'publish' && a.react_status !== 'publish' && a.wp_status !== 'deleted' && a.react_status !== 'deleted'), [all]);
  const found = site.data?.blogs || [];
  const rows = only === 'live' ? live : only === 'drafts' ? drafts : only === 'removed' ? removed : found;
  const say = toast || (() => { });
  const [note, setNote] = useState('');
  // The connected WordPress site's posts are fetched into the list (WordPress does not say which tool made a post, so all of them come in): on the first visit, when the list is empty, and then on the button.
  const fetchPosted = (quiet) => run('sync', async () => {
    try {
      const r = await api(`/businesses/${b.id}/articles/sync-from-website`, { method: 'POST', timeout: 90000 });
      setNote(`${r.found} blog${r.found === 1 ? '' : 's'} found on your WordPress website${r.added ? `, ${r.added} new in the list` : ', all already in the list'}.`);
      if (r.added || r.linked) { if (!quiet) say(`${r.added} added${r.linked ? `, ${r.linked} linked to their website post` : ''}`); await list.reload(true); site.reload(true); } else if (!quiet) say('Already up to date');
    } catch (e) { setNote(e.message || 'Could not fetch the blogs from your website.'); }
  });
  const first = useRef(false);
  useEffect(() => { if (list.data && !first.current) { first.current = true; if (!(list.data.articles || []).some(a => a.wp_status === 'publish' || a.react_status === 'publish')) fetchPosted(true); } }, [list.data]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the list first loads empty

  const add = () => run('add', async () => {
    await api(`/businesses/${b.id}/articles/existing`, { method: 'POST', body: { title: form.title.trim(), url: form.url.trim(), keyword: form.keyword.trim() || null } });
    setAdding(false); setForm({ title: '', url: '', keyword: '' }); say('Blog added to the list'); list.reload(true); site.reload(true);
  });
  const addPicked = (urls) => run('bulk', async () => {
    const titles = Object.fromEntries(found.filter(x => urls.includes(x.url) && x.title).map(x => [x.url, x.title]));  // the titles the website's own list gave
    const r = await api(`/businesses/${b.id}/articles/existing/bulk`, { method: 'POST', body: { urls, titles }, timeout: 120000 });
    setPicked([]); say(`${r.added} blog${r.added === 1 ? '' : 's'} added to the list`); await list.reload(true); site.reload(true);
  });
  const takeDown = (a) => ask({
    what: 'this blog from your website', effect: 'It is deleted from your website, so visitors can no longer read it. The text stays in bevisibe and you can post it again.', onConfirm: () => run(`d${a.id}`, async () => {
      await api(`/businesses/${b.id}/articles/${a.id}/${a.react_status === 'publish' && a.wp_status !== 'publish' ? 'react-post' : 'website-post'}`, { method: 'DELETE' });
      say('Unpublished: removed from your website, the text is kept here'); list.reload(true);
    })
  });
  // A blog that was taken down keeps its text here: it can be posted again to the connected website (a React.js post goes back through the React.js connection).
  // Each one goes through the final review; several selected blogs are reviewed one after the other.
  const [queue, setQueue] = useState([]);  // [{ a, destination }]
  const repost = (items) => run('repost', async () => {
    const { destinations } = await api(`/businesses/${b.id}/articles/destinations`);
    const next = items.map(a => ({ a, destination: destinations.find(d => (a.react_status === 'deleted' && a.wp_status !== 'deleted' ? d.id === 'react' : !['react', 'html'].includes(d.id)))?.id }));
    if (next.some(x => !x.destination)) throw new Error('The website this blog was posted on is not connected any more. Connect it in Publishing Setup first.');
    setQueue(next);
  });
  const nextInQueue = () => { setQueue(q => q.slice(1)); setSel(s => s.filter(id => id !== queue[0]?.a.id)); };
  const isLive = (a) => a.wp_status === 'publish' || a.react_status === 'publish';
  const remove = (a) => ask({
    what: isLive(a) ? 'this blog from your website and from the list' : 'this blog from the list', effect: isLive(a) ? 'It is deleted from your connected website, so visitors can no longer read it, and it is removed from this list. This cannot be undone.' : 'The saved text and its history are removed from bevisibe.', onConfirm: () => run(`r${a.id}`, async () => {
      const r = await api(`/businesses/${b.id}/articles/${a.id}/with-website`, { method: 'DELETE' }); say(r.from_website ? 'Deleted from your website and from the list' : 'Removed from the list'); list.reload(true);
    })
  });
  const removeListOnly = (a) => ask({
    what: 'this blog from the list only', effect: 'It stays live on your website. Only the list in bevisibe changes.', onConfirm: () => run(`l${a.id}`, async () => {
      await api(`/businesses/${b.id}/articles/${a.id}/with-website?list_only=true`, { method: 'DELETE' }); say('Removed from the list'); list.reload(true);
    })
  });
  useEffect(() => { setSel([]); }, [only]);
  const chosen = rows.filter(a => sel.includes(a.id));
  const bulk = (label, effect, pick, call, after) => ask({
    what: `${chosen.filter(pick).length} selected blog${chosen.filter(pick).length === 1 ? '' : 's'}: ${label}`, effect,
    onConfirm: () => run('bulkSel', async () => {
      const todo = chosen.filter(pick); const failed = [];
      for (const a of todo) { try { await call(a); } catch (e) { failed.push(`${(a.title || a.keyword || '').slice(0, 40)}: ${e.message}`); } }
      setSel(failed.length ? todo.filter(a => failed.some(f => f.startsWith((a.title || a.keyword || '').slice(0, 40)))).map(a => a.id) : []);
      say(failed.length ? `${todo.length - failed.length} done, ${failed.length} failed` : `${todo.length} done`); if (failed.length) setNote(failed.slice(0, 4).join(' · '));
      await list.reload(true); after?.();
    }),
  });
  const del = (a) => api(`/businesses/${b.id}/articles/${a.id}/with-website`, { method: 'DELETE' });
  const bulkBar = chosen.length > 0 && (
    <div className="mx-5 mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-13" data-testid="bulk-bar">
      <b className="text-indigo-900">{chosen.length} selected</b>
      {only === 'live' && <Button size="sm" icon={EyeOff} busy={busy === 'bulkSel'} onClick={() => bulk('take down from your website, text kept', 'They are deleted from your website, so visitors can no longer read them. The text stays in bevisibe and you can post them again.', canTakeDown,
        a => api(`/businesses/${b.id}/articles/${a.id}/${a.react_status === 'publish' && a.wp_status !== 'publish' ? 'react-post' : 'website-post'}`, { method: 'DELETE' }))}>Unpublish</Button>}
      {only === 'live' && <Button size="sm" icon={Trash2} busy={busy === 'bulkSel'} onClick={() => bulk('delete everywhere', 'They are deleted from your connected website and removed from this list. This cannot be undone.', () => true, del)}>Delete everywhere</Button>}
      {only === 'live' && <Button size="sm" busy={busy === 'bulkSel'} onClick={() => bulk('remove from the list only', 'They stay live on your website. Only the list in bevisibe changes.', () => true, a => api(`/businesses/${b.id}/articles/${a.id}/with-website?list_only=true`, { method: 'DELETE' }))}>Remove from list only</Button>}
      {only === 'removed' && <Button size="sm" icon={RotateCcw} busy={busy === 'repost'} disabled={!chosen.some(a => a.status === 'completed')} onClick={() => repost(chosen.filter(a => a.status === 'completed'))}>Post again</Button>}
      {(only === 'drafts' || only === 'removed') && <Button size="sm" icon={Trash2} busy={busy === 'bulkSel'} onClick={() => bulk('delete from the list', 'They are removed from this list. This cannot be undone.', () => true, del)}>Delete from the list</Button>}
      <button type="button" onClick={() => setSel([])} className="ml-auto text-12.5 text-slate-600 hover:text-slate-900 underline cursor-pointer">Clear selection</button>
    </div>);
  const canTakeDown = (a) => ['wordpress', 'webhook', 'existing'].includes(a.publish_method || 'wordpress') && a.wp_status === 'publish' ? true : a.react_status === 'publish';

  return (
    <div className="space-y-3">
      {confirmNode}
      {queue[0] && <FinalReview key={queue[0].a.id} b={b} article={queue[0].a} destination={queue[0].destination}
        publish={(version) => publishReviewed(b, queue[0].a.id, queue[0].destination, version).then(r => { list.reload(true); return { url: r.url || r.article?.wp_url || r.article?.react_url, steps: r.steps }; })}
        onBack={() => { const id = queue[0].a.id; setQueue([]); onOpenArticle?.(id); }} onClose={nextInQueue} />}
      <ErrorNote>{error || list.error?.message}</ErrorNote>
      {note && <p className="text-12.5 text-slate-600">{note}</p>}
      <Card pad={false} title={`Posted blogs (${live.length})`} subtitle="Every blog that is live on your website. Unpublish removes it from your website only; Delete everywhere removes it from your website and from this list."
        action={<div className="flex flex-wrap items-center gap-2">
          <Button size="sm" icon={RefreshCw} busy={busy === 'sync'} onClick={() => fetchPosted(false)} title="Fetch the posts of your connected WordPress website into this list">Fetch from my website</Button>
          <Button size="sm" icon={Plus} onClick={() => setAdding(true)}>Add a blog already on my site</Button>
          <Button size="sm" variant="primary" icon={PenLine} onClick={onWrite}>Write a new blog</Button>
        </div>}>
        {/* what to show: one tile per list, with its count */}
        <div className="px-5 pt-4 pb-3 grid grid-cols-2 lg:grid-cols-4 gap-3" role="tablist" aria-label="Show" data-testid="posted-tiles">
          {[
            ['live', 'Live on my website', live.length, CheckCircle2, 'emerald'],
            ['drafts', 'Not posted yet', drafts.length, FileText, 'amber'],
            ['site', 'Found on my website', site.data ? found.length : null, Globe, 'indigo'],
            ['removed', 'Removed', removed.length, Archive, 'slate'],
          ].map(([id, label, count, Icon, c]) => {
            const on = only === id;
            const tone = { emerald: 'bg-emerald-50 text-emerald-700', amber: 'bg-amber-50 text-amber-700', indigo: 'bg-indigo-50 text-indigo-700', slate: 'bg-slate-100 text-slate-600' }[c];
            return (
              <button key={id} type="button" role="tab" aria-selected={on} onClick={() => setOnly(id)}
                className={`flex items-center gap-3 rounded-xl border p-3 text-left cursor-pointer transition-all ${on ? 'border-indigo-500 ring-1 ring-indigo-500 bg-indigo-50/40 shadow-sm' : 'border-slate-200 bg-white hover:border-indigo-300'}`}>
                <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={17} /></span>
                <span className="min-w-0">
                  <span className="block text-[20px] font-bold leading-6 text-slate-900 tabular-nums" title={id === 'site' && site.error ? site.error.message : undefined}>
                    {count ?? (id === 'site' && !site.error ? <Loader2 size={17} className="my-0.5 animate-spin text-slate-400" aria-label="Reading your website" /> : '—')}
                  </span>
                  <span className={`block text-[12px] font-semibold truncate ${on ? 'text-indigo-700' : 'text-slate-600'}`}>{label}</span>
                </span>
              </button>
            );
          })}
        </div>
        {only === 'site' && (
          <div className="px-5 pb-3">
            {site.error ? <ErrorNote>{site.error.message}</ErrorNote> : !site.data ? (
              <p className="text-13 text-slate-500 flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 p-3"><Loader2 size={14} className="animate-spin" />Reading your website for its blogs…</p>
            ) : (
              /* what was found, and adding them: one clear bar above the table */
              <div className="flex flex-wrap items-center gap-3 rounded-xl border border-indigo-200 bg-indigo-50/50 p-3" data-testid="site-bar">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white text-indigo-600 ring-1 ring-indigo-200"><Globe size={17} /></span>
                <div className="min-w-[220px] flex-1">
                  <div className="text-13 font-semibold text-slate-900">{found.length ? `${found.length} blog${found.length === 1 ? ' is' : 's are'} on your website but not in this list yet` : 'Every blog on your website is already in this list'}</div>
                  <div className="text-12 text-slate-500">{found.length ? `Read from ${site.data.source === 'react' ? "your website's own blog list" : site.data.source === 'wordpress' ? 'your WordPress posts' : 'your sitemap'}. Adding only lists them here; nothing changes on your website.` : 'Nothing to add.'}</div>
                </div>
                {found.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {picked.length > 0 && <button type="button" className="text-12 font-semibold text-slate-500 hover:text-slate-800 cursor-pointer" onClick={() => setPicked([])}>Clear</button>}
                    <Button size="sm" busy={busy === 'bulk'} onClick={() => addPicked(found.slice(0, 40).map(x => x.url))}>Add all{found.length > 40 ? ' (first 40)' : ` ${found.length}`}</Button>
                    <Button size="sm" variant="primary" icon={Plus} busy={busy === 'bulk'} disabled={!picked.length} onClick={() => addPicked(picked)}>{picked.length ? `Add ${picked.length} ticked` : 'Tick blogs to add'}</Button>
                  </div>
                )}
              </div>
            )}
          </div>)}
        {!list.data ? <div className="px-5 pb-4"><SkList rows={4} avatar={false} /></div> : only === 'site' ? (() => {
          const pickable = found.slice(0, 40).map(x => x.url);  // the website takes 40 at a time
          const allTicked = pickable.length > 0 && pickable.every(u => picked.includes(u));
          const hasDates = found.some(x => x.lastmod);
          return (
            <DataTable bare rows={found} rowKey={x => x.url} pageSize={10} sizes={[10, 25, 50]} exportName="blogs-on-website" label="blogs" searchPlaceholder="Search blogs" minWidth={700} columnsMenu={false} headClass="bg-slate-100 text-slate-700" empty={site.data ? 'Nothing new was found on your website.' : 'Reading your website…'}
              columns={[
                { id: 'pick', header: <input type="checkbox" checked={allTicked} onChange={e => setPicked(e.target.checked ? pickable : [])} aria-label="Tick all" title={found.length > 40 ? 'Tick the first 40' : 'Tick all'} />, csv: false, className: 'pl-4 pr-1 py-2 w-8', thClass: 'pl-4 pr-1 py-2.5 w-8', cell: x => <input type="checkbox" checked={picked.includes(x.url)} onChange={e => setPicked(p => (e.target.checked ? [...p, x.url] : p.filter(u => u !== x.url)))} aria-label={`Select ${x.title}`} /> },
                { id: 'title', header: 'Blog', value: x => x.title, className: 'px-3 py-2.5 min-w-[260px]', cell: x => (
                  <div className="min-w-0"><div className="text-13 font-semibold text-slate-900">{x.title}</div>
                    <a href={x.url} target="_blank" rel="noreferrer noopener" className="mt-0.5 inline-flex max-w-full items-center gap-1 text-11.5 text-indigo-600 hover:underline" title={x.url}><Globe size={11} className="shrink-0" /><span className="truncate max-w-[520px]">{x.url.replace(/^https?:\/\/(www\.)?/, '')}</span></a></div>) },
                ...(hasDates ? [{ id: 'lastmod', header: 'Date', first: 'desc', value: x => Date.parse(x.lastmod) || null, className: 'px-3 py-2.5 whitespace-nowrap text-12 text-slate-500', cell: x => (x.lastmod ? new Date(`${String(x.lastmod).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—') }] : []),
                { id: 'add', header: 'Action', csv: false, right: true, className: 'px-3 py-2.5 text-right', thClass: 'px-3 py-2.5', cell: x => <Act icon={Plus} tone="indigo" busy={busy === 'bulk'} tip="Add this blog to the list." onClick={() => addPicked([x.url])}>Add</Act> },
              ]} />
          );
        })() : (<>
          {bulkBar}
          <DataTable bare rows={rows} rowKey={a => a.id} pageSize={10} sizes={[10, 25, 50]} exportName="posted-blogs" label="blogs" searchPlaceholder="Search blogs" minWidth={900} columnsMenu={false} headClass="bg-slate-100 text-slate-700"
            empty={only === 'live' ? 'No blog is posted yet. Write one, or press Found on my website to add the ones already there.' : only === 'drafts' ? 'No written blog is waiting to be posted.' : 'Nothing was taken down.'}
            columns={[
              { id: 'pick', header: <input type="checkbox" checked={rows.length > 0 && rows.every(a => sel.includes(a.id))} onChange={e => setSel(e.target.checked ? rows.map(a => a.id) : [])} aria-label="Select all" title="Select all blogs in this list" />, csv: false, className: 'pl-4 pr-1 py-2 w-8', thClass: 'pl-4 pr-1 py-2.5 w-8', cell: a => <input type="checkbox" checked={sel.includes(a.id)} onChange={e => setSel(p => (e.target.checked ? [...p, a.id] : p.filter(i => i !== a.id)))} aria-label={`Select ${a.title || a.keyword}`} /> },
              {
                id: 'title', header: 'Blog', value: a => a.title || a.keyword, className: 'px-3 py-2.5 min-w-[260px] max-w-[420px]', cell: a => (
                  <div className="min-w-0"><div className="text-13 font-semibold text-slate-900 truncate" title={a.title || a.keyword}>{a.title || a.keyword}</div>
                    {urlOf(a) && <a href={urlOf(a)} target="_blank" rel="noreferrer noopener" className="mt-0.5 inline-flex max-w-full items-center gap-1 text-11.5 text-indigo-600 hover:underline" title={urlOf(a)}><Globe size={11} className="shrink-0" /><span className="truncate">{urlOf(a).replace(/^https?:\/\/(www\.)?/, '')}</span></a>}</div>)
              },
              { id: 'keyword', header: 'Keyword', value: a => a.keyword || '', className: 'px-3 py-2.5 max-w-[200px]', cell: a => (a.keyword ? <span className="inline-block max-w-full truncate rounded-full bg-slate-100 px-2.5 py-0.5 text-12 font-medium text-slate-700 align-middle" title={a.keyword}>{a.keyword}</span> : '—') },
              { id: 'where', header: only === 'drafts' ? 'Status' : 'Posted on', value: a => (only === 'drafts' ? (a.publishing_status || 'draft') : where(a)), className: 'px-3 py-2.5 whitespace-nowrap', cell: a => (only === 'drafts' ? <Badge tone="amber">{a.publishing_status === 'scheduled' ? 'Scheduled' : a.publishing_status === 'failed' ? 'Failed' : 'Written, not posted'}</Badge> : <Badge tone={a.publish_method === 'existing' ? 'gray' : 'blue'}>{where(a)}</Badge>) },
              { id: 'words', header: 'Words', right: true, first: 'desc', value: a => (a.body ? a.body.split(/\s+/).length : (a.stats?.words ?? null)), className: 'px-3 py-2.5 tabular-nums text-12.5 font-semibold text-slate-700', cell: a => (a.stats?.words != null ? Number(a.stats.words).toLocaleString('en-IN') : '—') },
              { id: 'added', header: 'Added', first: 'desc', value: a => Date.parse(a.created_at) || null, className: 'px-3 py-2.5 whitespace-nowrap text-12 text-slate-500', cell: a => fmtAmPm(a.created_at) },
              {
                id: 'actions', header: 'Actions', csv: false, right: true, className: 'px-3 py-2.5 text-right whitespace-nowrap', thClass: 'px-3 py-2.5', cell: a => (
                  <span className="inline-flex gap-1.5">
                    {urlOf(a) && <a href={urlOf(a)} target="_blank" rel="noreferrer noopener"><Act icon={ExternalLink} tone="sky" tip="Open the blog on your website.">Open</Act></a>}
                    {only === 'removed' && a.status === 'completed' && <Act icon={RotateCcw} tone="green" busy={busy === 'repost'} tip="Post again: publish it to your connected website again. The text is kept here." onClick={() => repost([a])}>Post again</Act>}
                    {only === 'live' && canTakeDown(a) && <Act icon={EyeOff} tone="amber" busy={busy === `d${a.id}`} tip="Unpublish: delete it from your website but keep the text here, so you can post it again." onClick={() => takeDown(a)}>Unpublish</Act>}
                    <Act icon={Trash2} tone="rose" busy={busy === `r${a.id}`} tip={isLive(a) ? 'Delete everywhere: removes it from your connected website and from this list.' : 'Delete from the list.'} onClick={() => remove(a)}>{isLive(a) ? 'Delete everywhere' : 'Delete'}</Act>
                    {isLive(a) && <button type="button" onClick={() => removeListOnly(a)} disabled={busy === `l${a.id}`} title="Remove it from this list only. It stays live on your website." className="text-11.5 text-slate-500 hover:text-slate-800 underline cursor-pointer px-1 whitespace-nowrap">Remove from list</button>}
                  </span>)
              },
            ]} />
        </>)}
      </Card>
      <Modal open={adding} title="Add a blog that is already on my site" onClose={() => setAdding(false)} width="max-w-lg"
        footer={<><Button onClick={() => setAdding(false)}>Cancel</Button><Button variant="primary" busy={busy === 'add'} disabled={form.title.trim().length < 3 || !/^https?:\/\//i.test(form.url.trim())} onClick={add}>Add to the list</Button></>}>
        <div className="space-y-3">
          <p className="text-13 text-slate-600">Use this for a blog that was posted outside bevisibe. Nothing is changed on your website: it is only listed here.</p>
          <Field label="Blog title"><input className={inputCls} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} placeholder="How to choose a clinic marketing agency" autoFocus /></Field>
          <Field label="Address of the blog"><input className={inputCls} value={form.url} onChange={e => setForm(f => ({ ...f, url: e.target.value }))} placeholder="https://yoursite.com/blog/..." /></Field>
          <Field label="Main keyword (optional)"><input className={inputCls} value={form.keyword} onChange={e => setForm(f => ({ ...f, keyword: e.target.value }))} /></Field>
          <ErrorNote>{error}</ErrorNote>
        </div>
      </Modal>
    </div>
  );
}
