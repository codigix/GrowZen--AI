import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ExternalLink, Download } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell } from 'recharts';
import { Card, Badge, ErrorNote, SkList } from './SeoUi';
import { useApi, fmt } from './seoApi';
import { downloadCsv, usePager, Pager } from './DataTable';

const AXIS = { fontSize: 11, fill: '#64748b' };
const COUNTRY_CC = { India: 'IN', 'United Kingdom': 'GB', 'United States': 'US', Germany: 'DE', France: 'FR', Australia: 'AU', Canada: 'CA', 'United Arab Emirates': 'AE', Singapore: 'SG', Italy: 'IT', Spain: 'ES', Netherlands: 'NL', Brazil: 'BR', Russia: 'RU', Japan: 'JP', China: 'CN', Pakistan: 'PK', Bangladesh: 'BD', Indonesia: 'ID', Turkey: 'TR', Mexico: 'MX', 'South Africa': 'ZA', Nigeria: 'NG', Kenya: 'KE', Malaysia: 'MY', Philippines: 'PH', Poland: 'PL', Sweden: 'SE', Switzerland: 'CH' };
const TLD_OF = { 'United Kingdom': '.uk', India: '.in', 'United States': '.us', Germany: '.de', France: '.fr', Australia: '.au', Canada: '.ca', 'United Arab Emirates': '.ae', Singapore: '.sg', Italy: '.it', Spain: '.es', Netherlands: '.nl', Brazil: '.br', Russia: '.ru', Japan: '.jp', China: '.cn', Pakistan: '.pk', Bangladesh: '.bd', Indonesia: '.id', Turkey: '.tr', Mexico: '.mx', 'South Africa': '.za', Nigeria: '.ng', Kenya: '.ke', Malaysia: '.my', Philippines: '.ph', Poland: '.pl', Sweden: '.se', Switzerland: '.ch' };
const flag = (name) => { const cc = COUNTRY_CC[name]; return cc ? String.fromCodePoint(...[...cc].map(c => 127397 + c.charCodeAt(0))) : '🌐'; };
const day = (iso) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
const pct = (v, tot) => (tot ? `${Math.round((v * 1000) / tot) / 10}%` : '0%');

function Head({ b, title, subtitle, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><Link to="/backlinks/overview" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline"><ArrowLeft size={13} />Overview</Link>
        <h2 className="text-18 font-semibold text-slate-900 leading-tight mt-0.5">{title}</h2>{subtitle && <p className="text-13 text-slate-500">{subtitle}</p>}</div>
      {children}
    </div>
  );
}

function useOv(b) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/overview?months=0`);
  return r;
}
const Gate = ({ r, children }) => (r.error ? <Card><ErrorNote>{r.error.message}</ErrorNote></Card> : !r.data ? <SkList rows={5} /> : r.data.state === 'no_target' ? <Card><p className="py-8 text-center text-13 text-slate-500">Add the project's website first, so there is a site to read the links of.</p></Card> : children);

/** The Authority Score report: the score, what it is made of, how it moved, and the authority of the sites that link to you. */
export function AuthorityTab({ b }) {
  const r = useOv(b);
  const h = useApi(`/businesses/${b.id}/backlink-hub/authority-history`);
  const d = r.data, a = d?.authority;
  const points = (h.data?.points || []).map(x => ({ ...x, label: day(x.date) }));
  const parts = a ? [
    ['Link power', a.radar.link_power, `Domain Authority ${a.da ?? '—'} and ${fmt(a.rd ?? d.totals.referring_domains)} referring domains.`, 'How strong the sites that link to you are, and how many.'],
    ['Organic traffic', a.radar.organic_traffic, a.ranking_keywords != null ? `${fmt(a.ranking_keywords)} keywords rank on Google.` : `${d.totals.organic_clicks_28d != null ? fmt(d.totals.organic_clicks_28d) : 'No'} Google clicks in 28 days.`, 'How much visibility the site earns on Google.'],
    ['Natural profile', a.radar.natural_profile, `Follow share ${d.follow.follow_share ?? '—'}%, spam score ${a.spam ?? '—'}.`, 'Whether the links look earned: not all follow, not all one keyword, not spammy.'],
  ] : [];
  return (
    <Gate r={r}>{d && d.state === 'ok' && (
      <div className="space-y-4">
        <Head b={b} title="Authority score" subtitle={`How reputable ${d.domain} looks, 0 to 100: its Moz Domain Authority, referring domains, ranking keywords and spam score together.`} />
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-3">
          <Card>
            <div className="flex items-baseline gap-2"><span className="text-34 font-bold tabular-nums text-slate-900 leading-none">{a.score ?? '—'}</span><span className="text-14 text-slate-500">/100</span>
              {a.change != null && <span className={`text-13 font-semibold ${a.change >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{a.change > 0 ? '+' : ''}{a.change} pts in a month</span>}</div>
            {a.verdict && <div className="mt-2"><Badge tone={a.verdict === 'Balanced' ? 'green' : 'blue'}>{a.verdict}</Badge></div>}
            <dl className="mt-4 grid grid-cols-[1fr_auto] gap-y-1.5 text-13"><dt className="text-slate-500">Domain Authority</dt><dd className="tabular-nums font-medium">{a.da ?? '—'}</dd><dt className="text-slate-500">Referring domains (Moz)</dt><dd className="tabular-nums font-medium">{fmt(a.rd ?? d.totals.referring_domains)}</dd><dt className="text-slate-500">Ranking keywords</dt><dd className="tabular-nums font-medium">{a.ranking_keywords != null ? fmt(a.ranking_keywords) : '—'}</dd><dt className="text-slate-500">Spam score</dt><dd className="tabular-nums font-medium">{a.spam ?? '—'}</dd></dl>
          </Card>
          <Card title="History" subtitle="One reading a day from the day this report was first opened. A past score cannot be rebuilt, so the line grows from here.">
            {points.length < 2 ? <p className="py-10 text-center text-13 text-slate-500">{points.length === 1 ? <>First reading kept today: <b className="text-slate-800">{points[0].score}</b>. The line appears after the next day's reading.</> : 'No readings yet.'}</p> : (
              <div className="h-56"><ResponsiveContainer width="100%" height="100%"><AreaChart data={points} margin={{ left: 0, right: 12, top: 10, bottom: 0 }}><defs><linearGradient id="authG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#6366f1" stopOpacity={0.3} /><stop offset="100%" stopColor="#6366f1" stopOpacity={0.02} /></linearGradient></defs>
                <CartesianGrid stroke="#eef2f7" vertical={false} /><XAxis dataKey="label" tick={AXIS} minTickGap={30} /><YAxis tick={AXIS} width={30} domain={[0, 100]} /><Tooltip /><Area type="monotone" dataKey="score" name="Authority score" stroke="#6366f1" strokeWidth={2.5} fill="url(#authG)" dot={{ r: 3 }} /></AreaChart></ResponsiveContainer></div>)}
          </Card>
        </div>
        <Card title="What it is made of" subtitle="Three parts, each out of 100. The weakest one is what to improve first.">
          <ul className="space-y-4">{parts.map(([name, v, detail, what]) => (
            <li key={name} className="grid grid-cols-1 md:grid-cols-[180px_1fr_60px] items-center gap-3 text-13"><div><div className="font-semibold text-slate-900">{name}</div><div className="text-12 text-slate-500">{what}</div></div>
              <div><div className="h-3 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${v}%`, backgroundColor: v >= 60 ? '#10b981' : v >= 30 ? '#f59e0b' : '#ef4444' }} /></div><div className="mt-1 text-12 text-slate-500">{detail}</div></div>
              <div className="tabular-nums text-18 font-bold text-slate-900 md:text-right">{v}</div></li>))}</ul>
        </Card>
        <Card title="Authority of the sites that link to you" subtitle={`${fmt(d.authority_known)} linking sites have a Domain Authority figure${d.authority_unknown ? `; ${d.authority_unknown} have none yet` : ''}.`}>
          <ul className="space-y-2">{d.by_authority.map(x => (
            <li key={x.range} className="grid grid-cols-[72px_1fr_46px_40px] items-center gap-2 text-13">{x.domains ? <Link to={`/backlinks/domains?da=${x.range.replace(/\s/g, '')}`} className="text-slate-800 hover:text-indigo-700 hover:underline">{x.range}</Link> : <span className="text-slate-800">{x.range}</span>}
              <div className="h-2.5 rounded bg-slate-100 overflow-hidden"><div className="h-full bg-indigo-300" style={{ width: `${(x.domains * 100) / Math.max(1, d.authority_known)}%` }} /></div><span className="tabular-nums text-slate-500 text-right">{pct(x.domains, d.authority_known)}</span><span className="tabular-nums text-indigo-700 text-right">{x.domains}</span></li>))}</ul>
        </Card>
      </div>)}
    </Gate>
  );
}

/** The country report: every country the linking sites belong to by their ending, with sites, links, shares and authority. */
export function CountriesTab({ b }) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/domains?limit=300&sort=links`);
  const d = r.data;
  const rows = useMemo(() => {
    if (!d?.domains) return [];
    const m = new Map();
    for (const x of d.domains) {
      if (!(x.live > 0)) continue;
      const c = x.country || 'Other (no country ending)';
      const e = m.get(c) || { country: c, domains: 0, links: 0, follow: 0, da: [] };
      e.domains += 1; e.links += x.live; e.follow += x.dofollow || 0;
      if (x.metrics?.da != null) e.da.push(x.metrics.da);
      m.set(c, e);
    }
    return [...m.values()].sort((x, y) => (x.country.startsWith('Other') ? 1 : y.country.startsWith('Other') ? -1 : y.domains - x.domains));
  }, [d]);
  const tot = rows.reduce((n, x) => n + x.domains, 0), totLinks = rows.reduce((n, x) => n + x.links, 0);
  const pager = usePager(rows, { size: 25, resetKey: 'countries' });
  return (
    <Gate r={r}>{d && d.state === 'ok' && (
      <div className="space-y-4">
        <Head b={b} title="Referring domains by country" subtitle="The country comes from the ending of the linking site's address (.in, .uk). A general ending such as .com names no country, so those sites are grouped as Other." />
        <Card pad={false}>
          {rows.length === 0 ? <p className="py-10 text-center text-13 text-slate-500">No linking sites yet.</p> : (<>
            <div className="overflow-x-auto"><table className="w-full text-13 min-w-[720px]"><thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-2.5 text-left font-medium">Country</th><th className="px-3 py-2.5 text-right font-medium">Referring domains</th><th className="px-3 py-2.5 text-left font-medium w-48">Share</th><th className="px-3 py-2.5 text-right font-medium">Backlinks</th><th className="px-3 py-2.5 text-right font-medium">Follow</th><th className="px-3 py-2.5 text-right font-medium">Avg. authority</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{pager.rows.map(x => { const other = x.country.startsWith('Other'); return (
                <tr key={x.country} className="hover:bg-slate-50"><td className="px-5 py-2.5"><Link to={other ? '/backlinks/domains' : `/backlinks/domains?q=${encodeURIComponent(TLD_OF[x.country] || x.country)}`} className="inline-flex items-center gap-2 text-slate-900 hover:text-indigo-700 hover:underline"><span className="text-16">{other ? '🌐' : flag(x.country)}</span>{x.country}</Link></td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-indigo-700">{x.domains}</td>
                  <td className="px-3 py-2.5"><span className="flex items-center gap-2"><span className="w-12 tabular-nums text-slate-600">{pct(x.domains, tot)}</span><span className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden"><span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(x.domains * 100) / Math.max(1, tot)}%` }} /></span></span></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{x.links}<span className="text-slate-400 text-11.5"> ({pct(x.links, totLinks)})</span></td><td className="px-3 py-2.5 text-right tabular-nums">{x.follow}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{x.da.length ? Math.round(x.da.reduce((n, v) => n + v, 0) / x.da.length) : '—'}</td></tr>); })}</tbody></table></div>
            <div className="border-t border-slate-100 flex items-center justify-between pr-4"><Pager p={pager} label="countries" />
              <button type="button" onClick={() => downloadCsv('referring-domains-by-country', ['Country', 'Referring domains', 'Backlinks', 'Follow', 'Avg authority'], rows.map(x => [x.country, x.domains, x.links, x.follow, x.da.length ? Math.round(x.da.reduce((n, v) => n + v, 0) / x.da.length) : '']))} className="text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer inline-flex items-center gap-1"><Download size={13} />Export CSV</button></div></>)}
        </Card>
        {d.total > d.domains.length && <p className="text-12 text-slate-500">Counted from the {d.domains.length} linking sites with the most links (of {d.total}).</p>}
      </div>)}
    </Gate>
  );
}

const TYPE_OF = (x) => (x.anchor_type === 'naked' ? 'Web address' : x.anchor_type === 'empty' ? 'No text' : 'Text');
const FOLLOW_L = { dofollow: 'Follow', nofollow: 'Nofollow', sponsored: 'Sponsored', ugc: 'UGC' };

/** Backlink types (Text, Web address, No text) or Link attributes (Follow, Nofollow, Sponsored, UGC): the split, then the links of each. */
function LinkReport({ b, mode }) {
  const ov = useOv(b);
  const r = useApi(`/businesses/${b.id}/backlink-hub/links?status=live&sort=first&limit=200&sort=recent`);
  const [tab, setTab] = useState('all');
  const d = ov.data, links = r.data?.links || [];
  const isType = mode === 'type';
  const groups = useMemo(() => {
    if (!d) return [];
    if (isType) {
      const at = d.anchor_types || {}, naked = at.naked || 0, none = at.empty || 0;
      return [['Text', Math.max(0, d.totals.backlinks - naked - none), '#2563eb'], ['Web address', naked, '#60a5fa'], ['No text', none, '#c4b5fd']];
    }
    const f = d.follow;
    return [['Follow', f.follow, '#22c55e', 'dofollow'], ['Nofollow', f.nofollow, '#3b82f6', 'nofollow'], ['Sponsored', f.sponsored, '#a78bfa', 'sponsored'], ['UGC', f.ugc, '#a78bfa', 'ugc']];
  }, [d, isType]);
  const shown = useMemo(() => links.filter(x => tab === 'all' || (isType ? TYPE_OF(x) === tab : x.follow === tab)), [links, tab, isType]);
  const pager = usePager(shown, { size: 25, resetKey: `${mode}|${tab}` });
  const total = d?.totals.backlinks || 0;
  return (
    <Gate r={ov}>{d && d.state === 'ok' && (
      <div className="space-y-4">
        <Head b={b} title={isType ? 'Backlink types' : 'Link attributes'} subtitle={isType ? 'What the links are made of, read from the anchor: words, a plain web address, or no text at all (an image or icon).' : 'How the links are marked. Follow links pass ranking value; nofollow, sponsored and UGC links pass little or none.'} />
        <Card>
          <div className="grid grid-cols-1 md:grid-cols-[180px_1fr] items-center gap-5">
            {isType ? <div className="relative h-40"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={groups.filter(g => g[1] > 0).map(([n, v]) => ({ n, v }))} dataKey="v" nameKey="n" innerRadius={52} outerRadius={74} paddingAngle={1} stroke="none">{groups.filter(g => g[1] > 0).map(g => <Cell key={g[0]} fill={g[2]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div><div className="text-20 font-bold tabular-nums text-slate-900 leading-none">{fmt(total)}</div><div className="text-11 text-slate-500">Backlinks</div></div></div></div>
              : <div className="text-center"><div className="text-34 font-bold tabular-nums text-slate-900 leading-none">{fmt(total)}</div><div className="text-12 text-slate-500">live backlinks</div></div>}
            <ul className="space-y-3">{groups.map(([name, v, color]) => (
              <li key={name} className="grid grid-cols-[110px_1fr_56px_44px] items-center gap-2 text-13"><button type="button" onClick={() => setTab(isType ? name : groups.find(g => g[0] === name)[3])} className="text-left text-slate-800 hover:text-indigo-700 hover:underline cursor-pointer">{name}</button>
                <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden"><div className="h-full rounded-full" style={{ width: `${total ? (v * 100) / total : 0}%`, backgroundColor: color }} /></div><span className="tabular-nums text-slate-500 text-right">{pct(v, total)}</span><span className="tabular-nums text-indigo-700 text-right">{fmt(v)}</span></li>))}</ul>
          </div>
        </Card>
        <Card pad={false} title="The links" subtitle={r.data && r.data.total > links.length ? `The ${links.length} newest of ${fmt(r.data.total)} live links.` : undefined}>
          <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-slate-100" role="tablist">
            {[['all', 'All links', total], ...groups.map(g => [isType ? g[0] : g[3], g[0], g[1]])].map(([k, l, n]) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`h-8 px-3 rounded-lg text-13 cursor-pointer ring-1 ring-inset ${tab === k ? 'bg-indigo-50 text-indigo-700 font-semibold ring-indigo-200' : 'bg-white text-slate-700 ring-slate-300 hover:bg-slate-50'}`}>{l} <span className="tabular-nums text-slate-500">{fmt(n)}</span></button>))}
            <button type="button" onClick={() => downloadCsv(`backlinks-${mode}-${tab}`, ['Source URL', 'Target URL', 'Type', 'Attribute', 'Authority', 'First seen'], shown.map(x => [x.source_url, x.target_url, TYPE_OF(x), FOLLOW_L[x.follow] || x.follow, x.authority ?? '', x.first_seen || '']))} className="ml-auto text-12.5 font-semibold text-indigo-700 hover:underline cursor-pointer inline-flex items-center gap-1"><Download size={13} />Export CSV</button>
          </div>
          {r.error ? <div className="p-5"><ErrorNote>{r.error.message}</ErrorNote></div> : !r.data ? <SkList rows={4} /> : shown.length === 0 ? <p className="py-10 text-center text-13 text-slate-500">No links of this kind among those loaded.</p> : (<>
            <div className="overflow-x-auto"><table className="w-full text-13 min-w-[860px]"><thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr><th className="px-5 py-2.5 text-left font-medium">Source URL</th><th className="px-3 py-2.5 text-left font-medium">Target URL</th><th className="px-3 py-2.5 text-left font-medium">Type</th><th className="px-3 py-2.5 text-left font-medium">Attr.</th><th className="px-3 py-2.5 text-right font-medium">Authority</th><th className="px-3 py-2.5 text-left font-medium">First seen</th></tr></thead>
              <tbody className="divide-y divide-slate-100">{pager.rows.map(x => (
                <tr key={x.id} className="hover:bg-slate-50"><td className="px-5 py-2.5 max-w-[320px]"><a href={x.source_url} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline inline-flex items-center gap-1 max-w-full" title={x.source_url}><span className="truncate">{x.source_url}</span><ExternalLink size={11} className="shrink-0 text-slate-400" /></a></td>
                  <td className="px-3 py-2.5 max-w-[220px] truncate text-slate-600" title={x.target_url}>{x.target_url}</td><td className="px-3 py-2.5">{TYPE_OF(x)}</td><td className="px-3 py-2.5"><Badge tone={x.follow === 'dofollow' ? 'green' : 'gray'}>{FOLLOW_L[x.follow] || x.follow}</Badge></td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{x.authority ?? '—'}</td><td className="px-3 py-2.5 whitespace-nowrap text-slate-600">{day(x.first_seen)}</td></tr>))}</tbody></table></div>
            <Pager p={pager} label="links" /></>)}
          <div className="px-5 py-3 border-t border-slate-100"><Link to="/backlinks/links" className="inline-flex items-center gap-1 text-13 font-semibold text-indigo-700 hover:underline">Open the full Backlinks list<ArrowRight size={13} /></Link></div>
        </Card>
      </div>)}
    </Gate>
  );
}

export const TypesTab = ({ b }) => <LinkReport b={b} mode="type" />;
export const AttributesTab = ({ b }) => <LinkReport b={b} mode="attr" />;
