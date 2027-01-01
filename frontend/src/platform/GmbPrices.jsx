import React, { useEffect, useState } from 'react';
import { Button, ErrorNote, inputCls, useAction } from './SeoUi';
import { api } from './seoApi';

function Product({ b, p, onSaved }) {
  const [value, setValue] = useState(p.price ? String(p.price) : '');
  const [label, setLabel] = useState(p.label || 'Rent');
  const [busy, error, run] = useAction();
  const own = p.price && !p.typed;
  const fresh = value !== (p.price ? String(p.price) : '') || (value && p.typed && label !== p.label);
  const save = (e) => { e.preventDefault(); run('save', async () => { await api(`/businesses/${b.id}/autopilot/product-price`, { method: 'PUT', body: { page: p.page, amount: Number(value) || 0, label } }); onSaved({ ...p, price: Number(value) || null, label, typed: true }); }); };
  return (
    <li className="px-3 py-2.5">
      <form onSubmit={save} className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 flex-1 basis-44 break-words text-13 text-slate-900">{p.name}</span>
        {own ? <span className="text-13 sm:text-right"><b className="font-semibold tabular-nums text-slate-900">₹{p.price.toLocaleString('en-IN')}</b><span className="block text-12.5 text-slate-600">From your website</span></span> : (
          <span className="flex items-center gap-2"><select aria-label={`Kind of price for ${p.name}`} value={label} onChange={e => setLabel(e.target.value)} className={`${inputCls} !w-auto`}><option value="Rent">Rent ₹</option><option value="Price">Price ₹</option></select>
            <input aria-label={`Price of ${p.name}`} inputMode="numeric" value={value} placeholder="Add price" onChange={e => setValue(e.target.value.replace(/\D/g, '').slice(0, 8))} className={`${inputCls} !w-28`} />
            <Button size="sm" type="submit" busy={Boolean(busy)} disabled={!fresh}>Save</Button></span>)}
      </form><ErrorNote>{error}</ErrorNote></li>);
}

/** The products of the website with their prices. Where the page shows none, it is typed in here. */
export default function GmbPrices({ b }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { let on = true; api(`/businesses/${b.id}/autopilot/products`, { timeout: 120000 }).then(r => on && setRows([...r.products].sort((x, y) => Boolean(x.price && !x.typed) - Boolean(y.price && !y.typed)))).catch(e => on && setError(e.message)); return () => { on = false; }; }, [b.id]);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!rows) return <p role="status" className="mt-2 text-13 text-slate-600 sm:ml-12">Reading the prices on your website…</p>;
  if (!rows.length) return <p className="mt-2 text-13 text-slate-700 sm:ml-12">No products with a page of their own were found on your website. You can add a price to each post under Approvals.</p>;
  return <ul className="mt-2 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200 sm:ml-12">{rows.map(p => <Product key={p.page} b={b} p={p} onSaved={(x) => setRows(r => r.map(y => (y.page === x.page ? x : y)))} />)}</ul>;
}
