import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { ArrowRight, Check, ChevronLeft, ChevronRight, Copy, Download, ExternalLink, Mail, PenLine, Sparkles, Star } from 'lucide-react';
import { Button, ErrorNote, Modal, PageTools, Segmented, SkPage, areaCls, inputCls, useAction } from './SeoUi';
import { api, useApi, fmt, fmtDate, fmtDateTime } from './seoApi';
import { AreasTable, areasNote } from './ClientReportPage';

/**
 * Reports: one month of the Google profile, exactly as it goes out. The page, the PDF, the CSV, the email and the client's link all show the same figures and the same text,
 * so what is checked here is what the client gets.
 */

const card = 'overflow-hidden rounded-xl bg-white ring-1 ring-slate-200';
const METRICS = [['views', 'Profile views'], ['calls', 'Calls'], ['directions', 'Direction requests'], ['website_clicks', 'Website clicks']];
const FIRST = 8;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const pad = (n) => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const dateOf = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1); };
const shift = (m, n) => { const d = dateOf(m); d.setMonth(d.getMonth() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
const monthName = (m) => dateOf(m).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const shortMonth = (m) => dateOf(m).toLocaleDateString('en-GB', { month: 'short', year: '2-digit' });

const Title = ({ children, note, right }) => <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"><div className={`min-w-0 flex-1 ${note ? 'basis-56' : ''}`}><h2 className="text-16 font-bold text-slate-900">{children}</h2>{note && <p className="text-12.5 text-slate-600">{note}</p>}</div>{right}</div>;

function Change({ m }) {
  if (m.before == null) return <div className="text-12 text-slate-500">Nothing earlier to compare</div>;
  const d = m.now - m.before;
  return <div className="text-12 text-slate-600"><span className={d > 0 ? 'font-semibold text-emerald-700' : d < 0 ? 'font-semibold text-rose-700' : ''}>{d === 0 ? 'No change' : `${fmt(Math.abs(d))} ${d > 0 ? 'more' : 'fewer'}`}</span>{d !== 0 && `, was ${fmt(m.before)}`}</div>;
}

/** The month in words: made from the figures, written by the AI, or by the person. This exact text is in the PDF, the email and the client's page. */
function Words({ r, aiReady, busy, onAi, onSave }) {
  const [edit, setEdit] = useState(null);
  useEffect(() => { setEdit(null); }, [r.month, r.words]);
  const by = { ai: 'Written by AI from the figures on this page', person: 'Your own text', figures: 'Made from the figures' }[r.words_by];
  return (
    <section aria-label="Summary" className={card}>
      <Title note={`${by}. It goes out with the report.`} right={edit == null && <div className="flex flex-wrap gap-2">
        {aiReady && <Button size="sm" variant="ai" icon={Sparkles} busy={busy === 'ai'} disabled={!!busy || !r.has_data} onClick={onAi}>{r.words_by === 'ai' ? 'Write again' : 'Write with AI'}</Button>}
        <Button size="sm" icon={PenLine} disabled={!!busy} onClick={() => setEdit(r.words)}>Edit</Button></div>}>The month in short</Title>
      <div className="border-t border-slate-100 px-4 py-3">
        {edit == null ? <p className="max-w-3xl text-14 leading-relaxed text-slate-800">{r.words}</p> : (
          <><textarea autoFocus value={edit} maxLength={1500} rows={6} onChange={e => setEdit(e.target.value)} aria-label="Summary text" className={`${areaCls} text-14 leading-relaxed`} />
            <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" busy={busy === 'words'} disabled={!edit.trim() || edit.trim() === r.words} onClick={() => onSave(edit)}>Save text</Button><Button size="sm" onClick={() => setEdit(null)}>Cancel</Button></div></>)}
        {edit == null && r.words_by !== 'figures' && <p className={`mt-2 text-12.5 ${r.words_old ? 'text-amber-800' : 'text-slate-600'}`}>{r.words_old ? 'The figures have changed since this was written. ' : ''}<button type="button" disabled={!!busy} onClick={() => onSave('')} className="font-semibold text-indigo-600 hover:underline cursor-pointer">Use the text made from the figures</button></p>}
      </div>
    </section>);
}

function Searches({ r }) {
  const [all, setAll] = useState(false);
  const rows = all ? r.searches : r.searches.slice(0, FIRST);
  const when = r.search_months && `${new Date(r.search_months.from).toLocaleDateString('en-GB', { month: 'long' })} to ${new Date(r.search_months.to).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}`;
  return (
    <section aria-label="Searches" className={card}>
      <Title note={when ? `Reported by Google for ${when}. Google does not split them by month.` : 'Google reports them after a sync.'} right={<Link to="/gmb-profile/local-seo" className="text-12.5 font-semibold text-indigo-600 hover:underline">Check positions</Link>}>Searches that showed your profile</Title>
      {!rows.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">No searches to show yet. They appear once enough people have seen the profile.</p> : (
        <table className="w-full text-13"><thead className="border-y border-slate-100 bg-slate-50 text-12 text-slate-600"><tr><th className="w-full px-4 py-2 text-left font-semibold">Search</th><th className="whitespace-nowrap px-2 py-2 text-right font-semibold">Times shown</th><th className="whitespace-nowrap px-4 py-2 text-right font-semibold">Google Maps</th></tr></thead>
          <tbody className="divide-y divide-slate-100">{rows.map(s => (
            <tr key={s.keyword}><td className="px-4 py-2.5 font-semibold text-slate-900"><span className="break-words">{s.keyword}</span></td><td className="whitespace-nowrap px-2 py-2.5 text-right tabular-nums text-slate-900">{s.impressions != null ? fmt(s.impressions) : s.below ? `Under ${s.below}` : '—'}</td>
              <td className="whitespace-nowrap px-4 py-2.5 text-right text-slate-700" title={s.maps ? `Checked ${fmtDate(s.maps.at)}` : undefined}>{!s.maps ? 'Not checked' : s.maps.position ? `Number ${s.maps.position}` : 'Not in first 20'}</td></tr>))}</tbody></table>)}
      {r.searches.length > FIRST && <button type="button" onClick={() => setAll(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{all ? 'Show fewer' : `Show all ${r.searches.length}`}</button>}
    </section>);
}

/** One figure over the months. The chosen month is dark; a month still running is said to be so. */
function Months({ rows, month, onMonth }) {
  const [k, setK] = useState('views');
  const [table, setTable] = useState(false);
  const data = rows.slice(-18).map(x => ({ ...x, name: shortMonth(x.month) }));
  const label = METRICS.find(m => m[0] === k)[1];
  if (rows.length < 2) return null;
  return (
    <section aria-label="Month by month" className={card}>
      <Title note="Press a month to open its report." right={<div className="max-w-full overflow-x-auto"><Segmented size="sm" label="Figure" value={k} onChange={setK} options={METRICS.map(([id, l]) => ({ id, label: l.replace('Direction requests', 'Directions') }))} /></div>}>Month by month</Title>
      <div className="h-56 px-2 pb-2"><ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid stroke="#e2e8f0" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} /><YAxis tick={{ fontSize: 12, fill: '#475569' }} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip cursor={{ fill: 'rgba(15,23,42,0.05)' }} formatter={v => [fmt(v), label]} labelFormatter={(_, p) => (p?.[0] ? `${monthName(p[0].payload.month)}${p[0].payload.month === thisMonth() ? ' (not finished)' : ''}` : '')} />
          <Bar dataKey={k} radius={[4, 4, 0, 0]} maxBarSize={44} isAnimationActive={false} onClick={x => onMonth((x.payload || x).month)} className="cursor-pointer">{data.map(x => <Cell key={x.month} fill={x.month === month ? '#4f46e5' : '#c7d2fe'} />)}</Bar>
        </BarChart></ResponsiveContainer></div>
      <button type="button" aria-expanded={table} onClick={() => setTable(v => !v)} className="w-full border-t border-slate-100 px-4 py-2 text-left text-12.5 font-semibold text-indigo-600 hover:underline cursor-pointer">{table ? 'Hide the numbers' : 'Show the numbers'}</button>
      {table && <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-13"><thead className="border-y border-slate-100 bg-slate-50 text-12 text-slate-600"><tr><th className="px-4 py-2 text-left font-semibold">Month</th>{METRICS.map(([id, l]) => <th key={id} className="px-3 py-2 text-right font-semibold">{l}</th>)}<th className="px-3 py-2 text-right font-semibold">New reviews</th><th className="px-4 py-2 text-right font-semibold">Posts</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{[...rows].reverse().map(x => <tr key={x.month} className={x.month === month ? 'bg-indigo-50' : ''}><td className="whitespace-nowrap px-4 py-2"><button type="button" onClick={() => onMonth(x.month)} className="font-semibold text-slate-900 hover:text-indigo-700 cursor-pointer">{monthName(x.month)}</button></td>{METRICS.map(([id]) => <td key={id} className="px-3 py-2 text-right tabular-nums">{fmt(x[id])}</td>)}<td className="px-3 py-2 text-right tabular-nums">{x.new_reviews}</td><td className="px-4 py-2 text-right tabular-nums">{x.posts}</td></tr>)}</tbody></table></div>}
    </section>);
}

/** The client's own page: an address that opens these results without a sign-in. It can be replaced (the old one stops) or switched off. */
function ClientLink({ b, toast }) {
  const path = `/businesses/${b.id}/gbp/reports/share`;
  const st = useApi(path);
  const [busy, error, run] = useAction();
  const [ask, setAsk] = useState(null);
  const d = st.data;
  const act = (method, said) => run(method, async () => { await api(path, { method }); await st.reload(true); setAsk(null); toast(said); });
  const url = d?.enabled ? (d.public ? d.url : `${window.location.origin}${d.path}`) : null;
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { toast('Select the link and copy it'); } };
  return (
    <section aria-label="Client link" className={card}>
      <Title note="Your client opens it without signing in and always sees the newest figures.">Link for your client</Title>
      <div className="border-t border-slate-100 px-4 py-3">
        {!d ? <p className="text-13 text-slate-600">{st.error ? st.error.message : 'Loading'}</p> : !d.enabled ? <Button busy={busy === 'POST'} onClick={() => act('POST', 'Client link made')}>Make a link</Button> : (
          <><input readOnly value={url} onFocus={e => e.target.select()} aria-label="Client link" className={`${inputCls} text-12.5`} />
            <div className="mt-2 flex flex-wrap items-center gap-2"><Button size="sm" icon={Copy} onClick={copy}>Copy</Button><a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex h-[30px] items-center gap-1.5 rounded-lg px-2 text-12.5 font-semibold text-indigo-600 hover:underline"><ExternalLink size={14} />Open</a></div>
            {!d.public && <p className="mt-2 text-12.5 text-amber-800">This address works only on this computer. Make the link on your live site to send it to a client.</p>}
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-12.5 font-semibold text-slate-600"><button type="button" onClick={() => setAsk('new')} className="hover:underline cursor-pointer">Replace the link</button><button type="button" onClick={() => setAsk('off')} className="hover:text-rose-700 hover:underline cursor-pointer">Switch it off</button></div></>)}
        {!ask && <ErrorNote>{error}</ErrorNote>}
      </div>
      <Modal open={Boolean(ask)} onClose={() => !busy && setAsk(null)} width="max-w-md" title={ask === 'off' ? 'Switch off the client link?' : 'Replace the client link?'} footer={<><Button disabled={!!busy} onClick={() => setAsk(null)}>Cancel</Button><Button variant="primary" busy={!!busy} onClick={() => (ask === 'off' ? act('DELETE', 'Client link switched off') : act('POST', 'New link made'))}>{ask === 'off' ? 'Switch off' : 'Replace'}</Button></>}>
        <p className="text-13 text-slate-700">The address you already sent stops working at once.</p><ErrorNote>{error}</ErrorNote>
      </Modal>
    </section>);
}

export default function GbpReportsSection({ b, toast }) {
  const say = toast || (() => {});
  const base = `/businesses/${b.id}/gbp/reports`;
  const [month, setMonth] = useState(null); // until one is chosen, the server opens the newest month with figures
  const data = useApi(`${base}/overview${month ? `?month=${month}` : ''}`);
  const grow = useApi(`${base}/growth?month=${thisMonth()}&months=36`);
  const [fresh, setFresh] = useState(null);
  const [busy, error, run, setError] = useAction();
  const [to, setTo] = useState(null);
  useEffect(() => { setMonth(null); setFresh(null); setTo(null); }, [b.id]);
  const d = data.data;
  const failed = data.error && <ErrorNote>{data.error.message || String(data.error)}</ErrorNote>;
  if (!d) return failed || <SkPage header={false} />;
  const r = fresh && fresh.month === d.report.month ? fresh : d.report;
  const go = (m) => { setError(''); setFresh(null); setMonth(m); };
  const file = (kind) => run(kind, async () => {
    const blob = await (await api(`${base}/file.${kind}?month=${r.month}`, { raw: true })).blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${b.name}-${r.month}.${kind}`; a.click(); URL.revokeObjectURL(a.href);
  });
  const write = () => run('ai', async () => { setFresh(await api(`${base}/words/ai`, { method: 'POST', body: { month: r.month }, timeout: 120000 })); say('Text written'); });
  const save = (text) => run('words', async () => { setFresh(await api(`${base}/words`, { method: 'PUT', body: { month: r.month, text } })); say(text ? 'Text saved' : 'Text made from the figures'); });
  const send = (e) => { e.preventDefault(); return run('send', async () => { const x = await api(`${base}/send`, { method: 'POST', body: { month: r.month, to: to.trim() }, timeout: 90000 }); setTo(null); say(`Report sent to ${x.to}`); await data.reload(true); }); };
  const rv = r.reviews;
  const arrow = 'flex h-[30px] w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 cursor-pointer disabled:opacity-30 disabled:cursor-default';

  return (
    <div className="min-w-0 space-y-4">
      <PageTools>
        <Button size="sm" icon={Download} busy={busy === 'csv'} disabled={!!busy} onClick={() => file('csv')} title="Opens in Excel and Google Sheets">CSV</Button>
        <Button size="sm" icon={Mail} disabled={!!busy || !d.can_email} title={d.can_email ? undefined : 'Email is not set up on the server'} onClick={() => { setError(''); setTo(d.recipient || ''); }}>Email</Button>
        <Button size="sm" variant="primary" icon={Download} busy={busy === 'pdf'} disabled={!!busy} onClick={() => file('pdf')}>Download PDF</Button>
      </PageTools>
      {to == null && <ErrorNote>{error}</ErrorNote>}{failed}

      <section aria-label="Figures" className={card}>
        <Title note={r.has_data ? `${r.dates.from} to ${r.dates.to}${r.compared ? `, compared with ${r.dates.before_from} to ${r.dates.before_to}` : ''}.${r.running ? ' Google gives figures two or three days late.' : ''}` : 'Google has no figures for this month yet.'}
          right={<div className="flex items-center"><button type="button" onClick={() => go(shift(r.month, -1))} aria-label="Previous month" className={arrow}><ChevronLeft size={17} /></button><input type="month" value={r.month} max={thisMonth()} onChange={e => /^\d{4}-\d\d$/.test(e.target.value) && go(e.target.value)} aria-label="Month of the report" className={`${inputCls} !h-[34px] !w-44`} /><button type="button" onClick={() => go(shift(r.month, 1))} disabled={r.month >= thisMonth()} aria-label="Next month" className={arrow}><ChevronRight size={17} /></button></div>}>{r.title}{r.running && <span className="ml-2 text-13 font-medium text-slate-500">so far</span>}</Title>
        {!d.linked && <p className="border-t border-slate-100 px-4 py-2.5 text-13 text-amber-800">No Google profile is connected, so there are no figures. <Link to="/gmb-profile/settings" className="font-semibold text-indigo-600 hover:underline">Connect Google</Link></p>}
        <div className="grid grid-cols-2 gap-px border-t border-slate-100 bg-slate-100 lg:grid-cols-4">{METRICS.map(([k, label]) => <div key={k} className="bg-white px-4 py-3"><div className="text-12 font-medium text-slate-500">{label}</div><div className="text-26 font-bold leading-tight tabular-nums text-slate-900">{r.has_data ? fmt(r.metrics[k].now) : '—'}</div>{r.has_data && <Change m={r.metrics[k]} />}</div>)}</div>
      </section>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Words r={r} aiReady={d.ai_ready} busy={busy} onAi={write} onSave={save} />
          <Searches r={r} />
          {r.areas?.rows.length > 0 && <section aria-label="Areas" className={card}><Title note={areasNote(r.areas)} right={<Link to="/gmb-automation?tab=strategy" className="text-12.5 font-semibold text-indigo-600 hover:underline">Open the strategy</Link>}>Your areas on Google Maps</Title><AreasTable areas={r.areas} /></section>}
          {grow.error ? <ErrorNote>{grow.error.message}</ErrorNote> : grow.data && <Months rows={grow.data.months || []} month={r.month} onMonth={go} />}
        </div>
        <div className="min-w-0 space-y-4">
          <section aria-label="Reviews" className={card}>
            <Title right={<Link to="/reviews" className="text-12.5 font-semibold text-indigo-600 hover:underline">Open reviews</Link>}>Reviews</Title>
            <dl className="grid grid-cols-3 gap-px border-t border-slate-100 bg-slate-100">{[['New', rv.new], ['Rating', rv.rating ?? '—'], ['In all', fmt(rv.total)]].map(([l, v]) => <div key={l} className="bg-white px-4 py-2.5"><dt className="text-12 text-slate-500">{l}</dt><dd className="text-18 font-bold tabular-nums text-slate-900">{v}</dd></div>)}</dl>
            {rv.latest.length > 0 && <ul className="divide-y divide-slate-100 border-t border-slate-100">{rv.latest.map((x, i) => <li key={i} className="px-4 py-2.5"><p className="flex items-center gap-1.5 text-13 font-semibold text-slate-900"><span className="min-w-0 truncate">{x.author || 'A customer'}</span><Star size={13} className="shrink-0 text-amber-500" fill="currentColor" aria-hidden="true" /><span className="tabular-nums">{x.rating}</span></p>{x.body && <p className="line-clamp-3 break-words text-13 text-slate-700">{x.body}</p>}</li>)}</ul>}
            {rv.waiting > 0 && <p className="border-t border-slate-100 px-4 py-2.5 text-12.5 text-amber-800">{plural(rv.waiting, 'review')} without a reply right now.</p>}
          </section>
          <section aria-label="What was done" className={card}><Title>What was done</Title>
            {!r.done.length ? <p className="border-t border-slate-100 px-4 py-3 text-13 text-slate-700">No posts, replies or changes in {r.title}.</p> : <ul className="space-y-1.5 border-t border-slate-100 px-4 py-3">{r.done.map(x => <li key={x} className="flex items-center gap-2 text-13 text-slate-900"><Check size={15} strokeWidth={2.5} className="shrink-0 text-emerald-700" />{x}</li>)}</ul>}</section>
          {r.next.length > 0 && <section aria-label="Next steps" className={card}><Title note={`Your profile score is ${r.score} of 100 today.`}>Next steps</Title>
            <ul className="divide-y divide-slate-100 border-t border-slate-100">{r.next.map(n => <li key={n.title}><Link to={n.to} title={n.fix} className="group flex items-center gap-3 px-4 py-2.5 text-13 font-medium text-slate-900 hover:bg-slate-50 hover:text-indigo-700"><span className="min-w-0 flex-1">{n.title}</span><ArrowRight size={14} className="shrink-0 text-slate-400 group-hover:text-indigo-600" /></Link></li>)}</ul></section>}
          <ClientLink b={b} toast={say} />
          {d.history.length > 0 && <section aria-label="Reports sent" className={card}><Title>Reports sent</Title><ul className="divide-y divide-slate-100 border-t border-slate-100">{d.history.map((h, i) => <li key={i} className="px-4 py-2.5 text-13"><p className="font-medium text-slate-900">{h.month ? monthName(h.month) : 'Report'}</p><p className="break-words text-12.5 text-slate-600">{h.emailed ? `To ${h.to || 'the client'}` : 'Made, not emailed'}, {fmtDateTime(h.at)}</p></li>)}</ul></section>}
        </div>
      </div>

      <Modal open={to != null} onClose={() => !busy && setTo(null)} width="max-w-md" title="Email this report" footer={<><Button disabled={!!busy} onClick={() => setTo(null)}>Cancel</Button><Button type="submit" form="send-report" variant="primary" icon={Mail} busy={busy === 'send'} disabled={!EMAIL.test((to || '').trim())}>Send report</Button></>}>
        <form id="send-report" onSubmit={send}><p className="text-13 text-slate-700">The {r.title} report of {b.name} goes out as a PDF, with “The month in short” as the message.</p>
          <label className="mt-3 block text-12.5 font-semibold text-slate-700">Send to<input type="email" autoFocus value={to || ''} onChange={e => setTo(e.target.value)} placeholder="client@example.com" className={`${inputCls} mt-1 font-normal`} /></label></form>
        <ErrorNote>{error}</ErrorNote>
      </Modal>
    </div>);
}
