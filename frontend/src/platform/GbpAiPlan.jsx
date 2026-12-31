import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Camera, Check, CheckCircle2, Copy, PenLine, Sparkles } from 'lucide-react';
import { Button, ErrorNote, Modal, PageTools, SkPage, areaCls, refreshBusinesses, useAction, useToast } from './SeoUi';
import { api, useApi, fmt, fmtDateTime } from './seoApi';

/**
 * AI Recommendations: finished text for the Google profile, written around searches customers really make. The person checks and edits it, and only then is it used.
 * Beside it: the keywords it is written for, and what else is left on the profile checklist (that part is counted, not written by AI).
 */

const MAX = 6;
const LIMIT = 750;
const SOURCES = [['tracked', 'Your keywords'], ['google', 'People searched these'], ['looked_up', 'Looked up on Google Maps'], ['idea', 'Ideas from your services']];
const FACTORS = [['relevance', 'Relevance', 'Category, services, description'], ['distance', 'Distance', 'Address and service area'], ['prominence', 'Prominence', 'Reviews, photos, activity']];
const FIRST = 6;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
const card = 'overflow-hidden rounded-xl bg-white ring-1 ring-slate-200';

/** Which keywords the edited text still has. The words come from the server already shortened to their stem. */
const usedIn = (text, keywords) => {
  const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return keywords.filter(k => k.words.length && k.words.every(w => words.some(x => x.startsWith(w)))).map(k => k.keyword);
};

const Done = ({ children }) => <span className="inline-flex items-center gap-1.5 text-12.5 font-semibold text-emerald-700"><CheckCircle2 size={15} />{children}</span>;

function Head({ title, note, children }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"><div className="min-w-0 flex-1 basis-56"><h2 className="text-16 font-bold text-slate-900">{title}</h2>{note && <p className="text-12.5 text-slate-600">{note}</p>}</div>{children}</div>;
}

function Description({ d, current, keywords, chosen, linked, onUse, onCopy }) {
  const [text, setText] = useState(d.text);
  const [old, setOld] = useState(false);
  useEffect(() => { setText(d.text); }, [d.text]);
  const edited = text !== d.text;
  const uses = edited ? usedIn(text, keywords) : d.uses;
  const live = text.trim() === current.description.trim();
  const over = text.length > LIMIT;
  return (
    <section aria-label="Description" className={card}>
      <Head title="Description" note="Shown on your Google profile under “From the business”.">{live && <Done>On your profile</Done>}</Head>
      <div className="border-t border-slate-100 px-4 py-3">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={8} aria-label="New description" className={`${areaCls} resize-y leading-relaxed`} />
        <div className="mt-1.5 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
          <ul aria-label="Keywords in this text" className="flex min-w-0 flex-1 basis-64 flex-wrap gap-1.5">{chosen.map(k => { const on = uses.includes(k); return (
            <li key={k} className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-12 ${on ? 'bg-emerald-50 font-medium text-emerald-800' : 'bg-slate-100 text-slate-600'}`}>{on && <Check size={13} strokeWidth={2.5} />}{k}<span className="sr-only">{on ? ' is in the text' : ' is not in the text'}</span></li>); })}</ul>
          <span className={`text-12 tabular-nums ${over ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>{text.length} of {LIMIT}</span>
        </div>
        {!edited && d.problems.length > 0 && <p className="mt-2 flex items-start gap-1.5 text-12.5 text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{d.problems.join(' ')}</p>}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button variant="primary" disabled={live || over || !text.trim()} onClick={() => onUse(text.trim())}>{linked ? 'Put on Google' : 'Save to profile'}</Button>
          <Button icon={Copy} onClick={() => onCopy(text)}>Copy</Button>
          {edited && <Button variant="ghost" onClick={() => setText(d.text)}>Undo my edits</Button>}
          {current.description && !live && <button type="button" aria-expanded={old} onClick={() => setOld(o => !o)} className="ml-auto text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{old ? 'Hide' : 'Show'} what is there now</button>}
        </div>
        {old && !live && <p className="mt-3 whitespace-pre-line rounded-lg bg-slate-50 px-3.5 py-2.5 text-13 text-slate-700">{current.description}</p>}
      </div>
    </section>);
}

function Service({ s, linked, onUse }) {
  const [text, setText] = useState(s.description);
  const [edit, setEdit] = useState(false);
  useEffect(() => { setText(s.description); setEdit(false); }, [s.description]);
  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-13.5 font-semibold text-slate-900">{s.name}</p>
          {edit && !s.done ? <textarea value={text} maxLength={300} onChange={e => setText(e.target.value)} rows={3} aria-label={`Description of ${s.name}`} className={`${areaCls} mt-1.5`} /> : <p className="text-13 text-slate-700">{text}</p>}
          <p className="mt-0.5 text-12 text-slate-500">{s.new ? `New service, for “${s.keyword}”` : 'You already list this service, without a description'}</p>
        </div>
        {s.done ? <Done>{s.new ? 'Added' : 'Has a description'}</Done> : (
          <div className="flex items-center gap-1.5">
            {!edit && <Button size="sm" variant="ghost" icon={PenLine} onClick={() => setEdit(true)} aria-label={`Edit ${s.name}`}>Edit</Button>}
            <Button size="sm" disabled={!text.trim()} onClick={() => onUse({ ...s, description: text.trim() })} aria-label={`${s.new ? 'Add' : 'Use the description for'} ${s.name}`} title={linked ? 'You confirm before it goes to Google' : undefined}>{s.new ? 'Add service' : 'Use description'}</Button>
          </div>)}
      </div>
    </li>);
}

/** The searches the text is written for. The choice is used the next time the recommendations are written. */
function Keywords({ rows, picked, onPick, written, busy, onWrite, ready }) {
  const [all, setAll] = useState(false);
  const order = [...rows.filter(r => written.includes(r.keyword)), ...rows.filter(r => !written.includes(r.keyword))];
  const shown = all ? order : order.slice(0, Math.max(8, written.length));
  const changed = !same(picked, written);
  return (
    <section aria-label="Keywords" className={card}>
      <Head title={ready ? 'Written for these searches' : 'Searches to write for'} note={`Pick up to ${MAX}. ${picked.length} picked.`} />
      {rows.length === 0 ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">No keywords yet. <Link to="/gmb-profile/local-seo" className="font-semibold text-indigo-600 hover:underline">Add them in Local SEO</Link> or add your services first.</p> : (
        <div className="border-t border-slate-100 pb-2">
          {SOURCES.map(([id, title]) => { const xs = shown.filter(r => r.group === id); return xs.length > 0 && (
            <fieldset key={id} className="px-4 pt-2.5"><legend className="float-left mb-0.5 w-full text-12 font-semibold text-slate-600">{title}</legend>
              {xs.map(r => { const on = picked.includes(r.keyword); return (
                <label key={r.keyword} className={`clear-both flex items-start gap-2.5 py-1.5 text-13 ${!on && picked.length >= MAX ? 'opacity-50' : 'cursor-pointer'}`}>
                  <input type="checkbox" checked={on} disabled={!on && picked.length >= MAX} onChange={() => onPick(on ? picked.filter(k => k !== r.keyword) : [...picked, r.keyword])} className="mt-0.5 h-4 w-4 shrink-0 accent-indigo-600" />
                  <span className="min-w-0 flex-1 break-words text-slate-900">{r.keyword}</span>
                  <span className="shrink-0 text-12 tabular-nums text-slate-500">{r.maps ? (r.maps.position ? `No. ${r.maps.position} on Maps` : 'Not in top 20') : r.impressions != null ? `Shown ${fmt(r.impressions)}×` : ''}</span>
                </label>); })}
            </fieldset>); })}
          {order.length > shown.length || all ? <button type="button" onClick={() => setAll(a => !a)} className="px-4 pt-1 text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{all ? 'Show fewer' : `Show all ${order.length}`}</button> : null}
          {changed && picked.length > 0 && ready && <div className="mt-2 border-t border-slate-100 px-4 pb-1 pt-3"><Button variant="ai" icon={Sparkles} busy={busy} onClick={onWrite} className="w-full">Write for these searches</Button></div>}
        </div>)}
    </section>);
}

export default function GbpAiPlan({ b, savedText }) {
  const base = `/businesses/${b.id}`;
  const data = useApi(`${base}/gbp/ai/plan`);
  const [fresh, setFresh] = useState(null);
  const [picks, setPicks] = useState(null);
  const [ask, setAsk] = useState(null);
  const [saved, setSaved] = useState('');
  const [every, setEvery] = useState(false);
  const [busy, error, run, setError] = useAction();
  const [toast, toastNode] = useToast();
  useEffect(() => { setFresh(null); setPicks(null); setSaved(''); setAsk(null); }, [b.id]);
  const d = fresh || data.data;
  if (!d) return data.error ? <ErrorNote>{data.error.message || String(data.error)}</ErrorNote> : <SkPage header={false} />;

  const { plan, linked } = d;
  const picked = picks || d.chosen;
  const write = () => run('write', async () => { setSaved(''); setFresh(await api(`${base}/gbp/ai/plan`, { method: 'POST', body: { keywords: picked }, timeout: 180000 })); setPicks(null); toast('Recommendations written'); });
  const startWriting = () => (plan ? setAsk({ title: 'Write everything again?', text: 'The text on this page is replaced, with any edits you made here. Your Google profile does not change.', label: 'Write again', go: write }) : write());
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); toast('Copied'); } catch { toast('Copying was blocked. Select the text and copy it.'); } };
  const save = (body) => run('save', async () => {
    const r = await api(base, { method: 'PATCH', body: typeof body === 'function' ? await body() : body, timeout: 90000 });
    setSaved(savedText(r)); setAsk(null);
    setFresh(await api(`${base}/gbp/ai/plan`)); refreshBusinesses();
  });
  const where = linked ? 'This changes your public Google profile.' : 'It is saved in this project only, because no Google profile is connected.';
  const useDescription = (text) => { setError(''); setAsk({ title: linked ? 'Put this description on Google?' : 'Save this description?', text: `${d.current.description ? 'It replaces the description you have now.' : 'You have no description yet.'} ${where}`, label: linked ? 'Put on Google' : 'Save', go: () => save({ description: text }) }); };
  const useService = (s) => { setError(''); setAsk({ title: s.new ? `Add “${s.name}”?` : `Use this description for “${s.name}”?`, text: `${s.new ? 'Add it only if you really offer it. ' : ''}${where}`, label: s.new ? 'Add service' : 'Use description',
    // The list is read again first: a service added elsewhere since this page opened must not be lost
    go: () => save(async () => { const now = (await api(base)).services || []; const is = (x) => x.name.trim().toLowerCase() === s.name.trim().toLowerCase();
      return { services: now.some(is) ? now.map(x => (is(x) ? { ...x, description: s.description } : x)) : [...now, { name: s.name, description: s.description }] }; }) }); };
  const review = plan?.review_request && [plan.review_request, d.review_url].filter(Boolean).join('\n');
  const checks = every ? d.checks : d.checks.slice(0, FIRST);

  return (
    <div className="min-w-0 space-y-4">
      {plan && d.ready && <PageTools><span className="hidden text-12 text-slate-500 md:inline">Written {fmtDateTime(plan.at)}</span><Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'write'} disabled={!!busy || !picked.length} onClick={startWriting}>Write again</Button></PageTools>}
      {!ask && <ErrorNote>{error}</ErrorNote>}
      {saved && <div role="status" className="flex items-start gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-13 text-emerald-900 ring-1 ring-emerald-200"><CheckCircle2 size={16} className="mt-0.5 shrink-0" />{saved}</div>}

      <section aria-label="Profile score" className={card}>
        <div className="grid grid-cols-2 gap-px bg-slate-100 lg:grid-cols-4">
          <div className="bg-white px-4 py-3"><div className="text-12 font-medium text-slate-500">Profile score</div><div className="text-26 font-bold leading-tight tabular-nums text-slate-900">{d.score}<span className="text-13 font-medium text-slate-500"> of 100</span></div><div className="text-11.5 text-slate-600">{d.passed} of {d.total} checks pass</div></div>
          {FACTORS.map(([k, label, note]) => <div key={k} className="bg-white px-4 py-3"><div className="text-12 font-medium text-slate-500">{label}</div><div className="text-20 font-bold leading-tight tabular-nums text-slate-900">{d.factors[k]}</div><div className="text-11.5 text-slate-500">{note}</div></div>)}
        </div>
        {d.alerts.length > 0 && <ul className="space-y-1 border-t border-slate-100 px-4 py-2.5">{d.alerts.map(a => <li key={a.text} className={`flex items-start gap-2 text-12.5 ${a.level === 'critical' ? 'text-rose-800' : 'text-amber-900'}`}><AlertTriangle size={14} className="mt-0.5 shrink-0" />{a.text}</li>)}</ul>}
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {!plan ? (
            <section aria-label="Recommendations" className={`${card} px-5 py-5`}>
              <h2 className="text-16 font-bold text-slate-900">Get text written for your profile</h2>
              <p className="mt-1 max-w-2xl text-13 text-slate-700">The AI reads your services, reviews and recent posts, and writes for the searches picked on this page. You check and edit everything. Nothing goes to Google until you press the button for it.</p>
              <ul className="mt-3 grid gap-x-6 gap-y-1.5 text-13 text-slate-800 sm:grid-cols-2">{['A new description', 'Services your searches are missing', 'Four post ideas', 'Photos to take', 'A message asking for reviews'].map(x => <li key={x} className="flex items-center gap-2"><Check size={15} className="shrink-0 text-emerald-700" />{x}</li>)}</ul>
              <div className="mt-4">{d.ready ? <Button variant="ai" icon={Sparkles} busy={busy === 'write'} disabled={!!busy || !picked.length} onClick={startWriting}>Write my recommendations</Button> : <p className="text-13 text-amber-800">AI is not set up on the server, so nothing can be written yet.</p>}
                {busy === 'write' && <p role="status" className="mt-2 text-12.5 text-slate-600">Writing. This can take up to a minute.</p>}</div>
            </section>
          ) : (
            <>
              {plan.description && <Description d={plan.description} current={d.current} keywords={d.keywords} chosen={plan.keywords} linked={linked} onUse={useDescription} onCopy={copy} />}
              {plan.services.length > 0 && <section aria-label="Services" className={card}><Head title="Services" note="Add a service only if you really offer it."><Link to="/gmb-profile/profile?sub=edit&step=services" className="text-12.5 font-semibold text-indigo-600 hover:underline">All {plural(d.current.services, 'service')}</Link></Head>
                <ul className="divide-y divide-slate-100 border-t border-slate-100">{plan.services.map(s => <Service key={s.name} s={s} linked={linked} onUse={useService} />)}</ul></section>}
              {plan.posts.length > 0 && <section aria-label="Post ideas" className={card}><Head title="Post ideas" note="Subjects your recent posts do not cover." />
                <ul className="divide-y divide-slate-100 border-t border-slate-100">{plan.posts.map(p => (
                  <li key={p.topic} className="flex flex-wrap items-start gap-x-4 gap-y-1.5 px-4 py-3">
                    <div className="min-w-0 flex-1 basis-64"><p className="text-13.5 font-semibold text-slate-900">{p.topic}</p>{p.why && <p className="text-13 text-slate-700">{p.why}</p>}{p.keyword && <p className="mt-0.5 text-12 text-slate-500">For “{p.keyword}”</p>}</div>
                    <Link to={`/google-posts?topic=${encodeURIComponent(p.topic)}`} className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-600 hover:underline">Write this post<span className="sr-only">: {p.topic}</span><ArrowRight size={13} /></Link>
                  </li>))}</ul></section>}
              <div className="grid items-start gap-4 md:grid-cols-2">
                {plan.photos.length > 0 && <section aria-label="Photos to take" className={card}><Head title="Photos to take"><Link to="/media-management" className="text-12.5 font-semibold text-indigo-600 hover:underline">Add photos</Link></Head>
                  <ul className="space-y-2 border-t border-slate-100 px-4 py-3">{plan.photos.map(p => <li key={p} className="flex items-start gap-2 text-13 text-slate-800"><Camera size={15} className="mt-0.5 shrink-0 text-slate-400" />{p}</li>)}</ul></section>}
                {review && <section aria-label="Review request" className={card}><Head title="Ask for a review"><Button size="sm" icon={Copy} onClick={() => copy(review)}>Copy</Button></Head>
                  <div className="border-t border-slate-100 px-4 py-3"><p className="whitespace-pre-line break-words text-13 text-slate-800">{review}</p>{!d.review_url && <p className="mt-2 text-12.5 text-amber-800">Your review link is not known yet, so add it yourself.</p>}</div></section>}
              </div>
            </>)}
        </div>

        <div className="min-w-0 space-y-4">
          <Keywords rows={d.keywords} picked={picked} onPick={setPicks} written={d.chosen} busy={busy === 'write'} onWrite={startWriting} ready={d.ready && !!plan} />
          <section aria-label="Profile checklist" className={card}>
            <Head title="Left on your profile" note={d.checks.length ? 'Biggest gain in your score first.' : null} />
            {!d.checks.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-emerald-800">Every check passes.</p> : <ul className="divide-y divide-slate-100 border-t border-slate-100">{checks.map(c => (
              <li key={c.key}><Link to={c.to} title={c.fix} className="group flex items-start gap-3 px-4 py-2.5 hover:bg-slate-50"><span className="min-w-0 flex-1 text-13 font-medium text-slate-900 group-hover:text-indigo-700">{c.title}</span><span className="shrink-0 text-12 font-semibold tabular-nums text-emerald-700">+{c.points}</span></Link></li>))}</ul>}
            {d.checks.length > FIRST && <button type="button" onClick={() => setEvery(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{every ? 'Show fewer' : `Show all ${d.checks.length}`}</button>}
          </section>
          {d.categories.length > 0 && <section aria-label="Categories others use" className={card}><Head title="Categories others use" note="From businesses found in your Google Maps searches. Add one only if it describes you.">{null}</Head>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">{d.categories.map(c => <li key={c.name} className="flex justify-between gap-3 px-4 py-2 text-13"><span className="text-slate-900">{c.name}</span><span className="shrink-0 text-12 text-slate-500">{plural(c.count, 'business').replace('businesss', 'businesses')}</span></li>)}</ul>
            <Link to="/gmb-profile/profile?sub=edit" className="block border-t border-slate-100 px-4 py-2 text-12.5 font-semibold text-indigo-600 hover:underline">Edit categories</Link></section>}
        </div>
      </div>

      <Modal open={Boolean(ask)} onClose={() => !busy && setAsk(null)} title={ask?.title} width="max-w-md" footer={<><Button disabled={!!busy} onClick={() => setAsk(null)}>Cancel</Button><Button variant="primary" busy={!!busy} onClick={async () => { const go = ask.go; if (go === write) setAsk(null); await go(); }}>{ask?.label}</Button></>}>
        <p className="text-13 text-slate-700">{ask?.text}</p>
        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      </Modal>
      {toastNode}
    </div>);
}
