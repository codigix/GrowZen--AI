import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Button, ErrorNote, Modal, Segmented, inputCls, useAction } from './SeoUi';
import { Head, card, day, link } from './GmbLive';
import { api } from './seoApi';

const FESTIVALS = ['Makar Sankranti', 'Valentine’s Day', 'Holi', 'Gudi Padwa', 'Eid', 'Akshaya Tritiya', 'Raksha Bandhan', 'Ganesh Chaturthi', 'Navratri', 'Dussehra', 'Diwali', 'Christmas', 'Wedding Season'];
const rupees = (n) => `₹${Number(n).toLocaleString('en-IN')}`;
const off = (o) => (o.percent ? `${o.percent}% off` : `${rupees(o.amount)} off`);
const reduced = (price, o) => (o.percent ? Math.round(price * (100 - o.percent) / 100) : price - o.amount);
const EMPTY = { name: '', kind: 'percent', value: '', starts_on: '', ends_on: '', code: '', terms: '', some: false, pages: [] };
const SAID = { scheduled: 'Goes out', pending: 'Waits for you', applied: 'Sent', failed: 'Not sent' };

function Field({ label, children }) {
  return <label className="block min-w-0 text-13 font-bold text-slate-900">{label}<span className="mt-1 block font-normal">{children}</span></label>;
}

/** What is asked once for an offer. Saving it is the yes for its posts. */
function OfferForm({ b, busy, error, onSave, preset }) {
  const [f, setF] = useState({ ...EMPTY, ...preset });
  const [products, setProducts] = useState(null);
  const [failed, setFailed] = useState('');
  useEffect(() => { let on = true; api(`/businesses/${b.id}/autopilot/products`, { timeout: 120000 }).then(r => on && setProducts(r.products)).catch(e => on && setFailed(e.message)); return () => { on = false; }; }, [b.id]);
  const set = (patch) => setF(x => ({ ...x, ...patch }));
  const deal = { [f.kind]: Number(f.value) || 0 };
  const priced = (products || []).filter(p => p.price);
  const shown = priced.filter(p => !f.some || f.pages.includes(p.page));
  const wrong = deal.amount && shown.find(p => p.price <= deal.amount);
  const ready = f.name.trim() && Number(f.value) > 0 && f.starts_on && f.ends_on && f.ends_on >= f.starts_on && shown.length > 0 && !wrong;
  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); onSave({ name: f.name.trim(), ...deal, starts_on: f.starts_on, ends_on: f.ends_on, code: f.code.trim(), terms: f.terms.trim(), pages: f.some ? f.pages : [] }); }}>
      <Field label="Festival"><input list="festivals" maxLength={30} value={f.name} onChange={e => set({ name: e.target.value })} placeholder="Diwali" className={inputCls} /></Field>
      <datalist id="festivals">{FESTIVALS.map(x => <option key={x} value={x} />)}</datalist>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><p className="mb-1 text-13 font-bold text-slate-900">Discount in</p><Segmented label="Discount in" value={f.kind} onChange={kind => set({ kind })} options={[{ id: 'percent', label: 'Percent', icon: false }, { id: 'amount', label: 'Rupees', icon: false }]} /></div>
        <Field label={f.kind === 'percent' ? 'Percent off' : 'Rupees off'}><input type="number" inputMode="numeric" min={1} max={f.kind === 'percent' ? 90 : undefined} step={1} value={f.value} onChange={e => set({ value: e.target.value })} className={inputCls} /></Field>
        <Field label="First day"><input type="date" value={f.starts_on} onChange={e => set({ starts_on: e.target.value })} className={inputCls} /></Field>
        <Field label="Last day"><input type="date" min={f.starts_on} value={f.ends_on} onChange={e => set({ ends_on: e.target.value })} className={inputCls} /></Field>
        <Field label="Code (if you have one)"><input maxLength={58} value={f.code} onChange={e => set({ code: e.target.value })} className={inputCls} /></Field>
        <Field label="Conditions (if any)"><input maxLength={300} value={f.terms} onChange={e => set({ terms: e.target.value })} placeholder="Not with other offers" className={inputCls} /></Field>
      </div>
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-13 font-bold text-slate-900">Products</p><Segmented label="Products" value={f.some ? 'some' : 'all'} onChange={v => set({ some: v === 'some' })} options={[{ id: 'all', label: 'All', icon: false }, { id: 'some', label: 'Only some', icon: false }]} /></div>
        {failed ? <ErrorNote>{failed}</ErrorNote> : !products ? <p role="status" className="mt-2 text-13 text-slate-600">Reading the prices on your website…</p> : !priced.length ? <p className="mt-2 text-13 text-amber-800">No product with a clear price was found on your website.</p> : (
          <ul className="mt-2 max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-lg ring-1 ring-slate-200">{priced.map(p => (
            <li key={p.page}><label className={`flex items-center gap-3 px-3 py-2 text-13 ${f.some ? 'cursor-pointer' : ''}`}>{f.some && <input type="checkbox" checked={f.pages.includes(p.page)} onChange={e => set({ pages: e.target.checked ? [...f.pages, p.page] : f.pages.filter(x => x !== p.page) })} className="h-4 w-4 shrink-0 accent-indigo-600" />}
              <span className="min-w-0 flex-1 break-words text-slate-900">{p.name}</span>
              <span className="shrink-0 text-right tabular-nums">{Number(f.value) > 0 && reduced(p.price, deal) > 0 && (!f.some || f.pages.includes(p.page)) ? <><span className="text-slate-500 line-through">{rupees(p.price)}</span> <b className="font-semibold text-emerald-700">{rupees(reduced(p.price, deal))}</b></> : rupees(p.price)}</span></label></li>))}</ul>)}
        {wrong && <p className="mt-1.5 text-12.5 font-semibold text-rose-700">{rupees(deal.amount)} off is not less than the price of “{wrong.name}”.</p>}
      </div>
      <p className="text-13 text-slate-700">Saving is your yes: its posts are written from this and go to Google on their days. Your website’s own prices are not changed.</p>
      <ErrorNote>{error}</ErrorNote>
      <Button type="submit" variant="primary" busy={busy} disabled={!ready || busy}>Save the offer</Button>
    </form>);
}

/** Festival offers: filled in once, then posted by themselves when they start and before they end. */
export default function GmbOffers({ b, start, preset, onChange }) {
  const [rows, setRows] = useState(null);
  const [adding, setAdding] = useState(Boolean(start));
  const [first, setFirst] = useState(null);
  useEffect(() => { if (preset) { setFirst(preset); setNote(''); setAdding(true); } }, [preset]); // a festival was chosen in the list above
  const [leaving, setLeaving] = useState(null);
  const [note, setNote] = useState('');
  const [busy, error, run, setError] = useAction();
  const url = `/businesses/${b.id}/autopilot/offers`;
  useEffect(() => { let on = true; api(url).then(r => on && setRows(r.offers)).catch(e => on && setError(e.message)); return () => { on = false; }; }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = (body) => run('save', async () => { const r = await api(url, { method: 'POST', body, timeout: 240000 }); setRows(r.offers); setAdding(false); setNote('Saved.'); onChange(); });
  const remove = (o) => run('remove', async () => { const r = await api(`${url}/${o.id}`, { method: 'DELETE' }); setRows(r.offers); setLeaving(null); setNote(r.sent ? 'Removed. Its post is on Google already: delete it there too.' : 'Removed. Nothing of it will be sent.'); onChange(); });
  return (
    <section aria-label="Festival offers" className={card}>
      <Head title="Festival offers" note="One post when it starts, and one 2 days before it ends." />
      <div className="border-t border-slate-100">
        {rows?.length > 0 && <ul className="divide-y divide-slate-100">{rows.map(o => (
          <li key={o.id} className="flex items-start gap-3 px-4 py-3"><div className="min-w-0 flex-1"><p className="break-words text-14 font-semibold text-slate-900">{o.name}: {off(o)}</p>
            <p className="text-12.5 text-slate-600">{day(`${o.starts_on}T00:00`)} to {day(`${o.ends_on}T00:00`)}, {o.pages.length ? `${o.pages.length} product${o.pages.length === 1 ? '' : 's'}` : 'all products'}{o.code ? `, code ${o.code}` : ''}</p>
            <p className="text-12.5 text-slate-600">{o.posts.filter(p => SAID[p.status]).map(p => `${SAID[p.status]} ${p.at ? day(p.at) : ''}`.trim()).join(', ') || 'Its post is written up to 10 days before it starts.'}</p></div>
            <button type="button" aria-label={`Remove ${o.name}`} onClick={() => { setError(''); setLeaving(o); }} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer"><Trash2 size={16} aria-hidden="true" /></button></li>))}</ul>}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"><Button size="sm" icon={Plus} onClick={() => { setError(''); setNote(''); setFirst(null); setAdding(true); }}>Add an offer</Button>{note && <p role="status" className="text-13 font-semibold text-emerald-800">{note}{rows?.some(o => o.posts.length) && note === 'Saved.' && <> <a href="/gmb-automation?tab=queue&show=approved" className={link}>See its post</a></>}</p>}</div>
        {!adding && !leaving && error && <div className="px-4 pb-3"><ErrorNote>{error}</ErrorNote></div>}
      </div>
      <Modal open={adding} title="Festival offer" onClose={() => setAdding(false)}>{adding && <OfferForm b={b} preset={first} busy={busy === 'save'} error={error} onSave={save} />}</Modal>
      <Modal open={Boolean(leaving)} title="Remove this offer?" onClose={() => setLeaving(null)} width="max-w-md" footer={<><Button onClick={() => setLeaving(null)}>Keep it</Button><Button variant="primary" busy={busy === 'remove'} onClick={() => remove(leaving)}>Remove</Button></>}>
        <p className="text-13.5 text-slate-800">{leaving?.name}: its posts that are not sent yet are stopped.</p><ErrorNote>{error}</ErrorNote></Modal>
    </section>);
}
