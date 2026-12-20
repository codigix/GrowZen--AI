import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, Search } from 'lucide-react';
import { Card, Badge, ErrorNote, SkList } from './SeoUi';
import { useApi } from './seoApi';
import { downloadCsv, usePager, Pager, useSorted, SortTh } from './DataTable';

/**
 * DR tab: the Domain Rating of every website that links to you, read from our backlink crawler, set beside the Domain Authority (Moz) of the same site and the link counts
 * of both sources. Nothing is estimated: a site the crawler has not rated shows "—". The cross-check lists where the two sources disagree, so the data can be verified.
 */
const BUCKETS = [[0, 9], [10, 19], [20, 29], [30, 39], [40, 49], [50, 59], [60, 69], [70, 79], [80, 100]];
const num = (v) => (v == null ? '—' : Number(v).toLocaleString());
const drOf = (x) => (x.crawler_rd?.domain_rating == null ? null : Math.round(Number(x.crawler_rd.domain_rating)));
const daOf = (x) => (x.metrics?.da == null ? null : Math.round(Number(x.metrics.da)));

/** How the link count of our list compares with what the crawler counts for the same site. */
function linkCheck(x) {
  if (!x.crawler_rd || x.crawler_rd.backlinks == null) return ['none', 'Not in crawler', 'gray'];
  const a = Number(x.live || 0), c = Number(x.crawler_rd.backlinks || 0);
  return Math.abs(a - c) <= Math.max(1, Math.round(Math.max(a, c) * 0.1)) ? ['match', 'Matches', 'green'] : ['differs', 'Differs', 'amber'];
}

const tone = (v) => (v == null ? 'text-slate-400' : v >= 50 ? 'text-emerald-700' : v >= 30 ? 'text-amber-700' : 'text-slate-700');

export default function DrTab({ b }) {
  const r = useApi(`/businesses/${b.id}/backlink-hub/domains?limit=300&sort=links`);
  const [only, setOnly] = useState('all'); // all | differs | far | norating
  const [q, setQ] = useState('');
  const d = r.data;
  const rows = useMemo(() => (d?.domains || []).filter(x => x.live > 0).map(x => {
    const dr = drOf(x), da = daOf(x), [ck, ckLabel, ckTone] = linkCheck(x);
    return { x, domain: x.domain, dr, da, gap: dr != null && da != null ? dr - da : null, ours: x.live, theirs: x.crawler_rd?.backlinks ?? null, ck, ckLabel, ckTone };
  }), [d]);
  const rated = rows.filter(v => v.dr != null);
  const avg = rated.length ? Math.round(rated.reduce((n, v) => n + v.dr, 0) / rated.length) : null;
  const strong = rated.filter(v => v.dr >= 50).length;
  const far = rows.filter(v => v.gap != null && Math.abs(v.gap) >= 20).length;
  const differs = rows.filter(v => v.ck === 'differs').length;
  const matches = rows.filter(v => v.ck === 'match').length;
  const needle = q.trim().toLowerCase();
  const filtered = rows.filter(v => (only === 'all' || (only === 'differs' && v.ck === 'differs') || (only === 'far' && v.gap != null && Math.abs(v.gap) >= 20) || (only === 'norating' && v.dr == null)) && (!needle || v.domain.toLowerCase().includes(needle)));
  const { sorted: shown, sort, onSort } = useSorted(filtered, (v, k) => (k === 'domain' ? v.domain : k === 'dr' ? v.dr : k === 'da' ? v.da : k === 'gap' ? v.gap : k === 'ours' ? v.ours : k === 'theirs' ? v.theirs : v.ckLabel), { key: 'dr', dir: 'desc' });
  const pager = usePager(shown, { size: 25, resetKey: `${only}-${rows.length}-${needle}-${sort?.key}-${sort?.dir}` });
  const biggest = Math.max(1, ...BUCKETS.map(([lo, hi]) => rated.filter(v => v.dr >= lo && v.dr <= hi).length));

  if (r.error) return <Card><ErrorNote>{r.error.message}</ErrorNote></Card>;
  if (!d) return <SkList rows={5} />;
  if (d.state && d.state !== 'ok') return <Card><p className="py-8 text-center text-13 text-slate-500">{d.message || 'Add the website of this project and run a backlink sync to see its Domain Rating report.'}</p></Card>;

  return (
    <div className="space-y-4">
      <div>
        <Link to="/backlinks/overview" className="inline-flex items-center gap-1 text-12.5 font-semibold text-indigo-700 hover:underline"><ArrowLeft size={13} />Overview</Link>
        <h2 className="text-18 font-semibold text-slate-900 leading-tight mt-0.5">Domain Rating (DR)</h2>
        <p className="text-13 text-slate-500">The Domain Rating our crawler gives each website that links to you, checked against its Domain Authority (Moz) and against the number of links each source holds.</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[['Linking sites', rows.length, 'with a live link'], ['Rated by the crawler', rated.length, `${rows.length - rated.length} without a DR`], ['Average DR', avg ?? '—', 'of the rated sites'], ['Strong sites (DR 50+)', strong, rated.length ? `${Math.round((strong * 100) / rated.length)}% of rated` : 'none rated yet'], ['Link counts that match', matches, `${differs} differ`]].map(([l, v, s]) => (
          <div key={l} className="ai-glass-card rounded p-4"><div className="text-12 text-slate-500">{l}</div><div className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{v}</div><div className="text-12 text-slate-500">{s}</div></div>))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Sites by DR" subtitle="How many of your linking sites fall in each Domain Rating band">
          {!rated.length ? <p className="py-6 text-center text-13 text-slate-500">The crawler has not rated any of these sites yet.</p> : (
            <ul className="space-y-1.5">{BUCKETS.map(([lo, hi]) => { const n = rated.filter(v => v.dr >= lo && v.dr <= hi).length; return (
              <li key={lo} className="grid grid-cols-[64px_1fr_40px] items-center gap-2 text-13"><span className="text-slate-700">{lo}–{hi}</span>
                <span className="h-2.5 rounded bg-slate-100 overflow-hidden"><span className="block h-full bg-indigo-400" style={{ width: `${(n * 100) / biggest}%` }} /></span><span className="tabular-nums text-right text-slate-600">{n}</span></li>); })}</ul>)}
        </Card>
        <Card title="How to read this" subtitle="DR is our crawler's rating; Domain Authority is Moz's">
          <ul className="space-y-2 text-13 text-slate-700">
            <li>The two are different scales built from different link data, so some gap is normal.</li>
            <li>A gap of 20 points or more, or a very different link count, is worth opening on the site: use the filters above the table.</li>
            <li>A site the crawler has not rated shows “—”: nothing is estimated.</li>
          </ul>
        </Card>
      </div>

      <Card pad={false}>
        <div className="flex flex-wrap items-center gap-2 p-4 border-b border-slate-100">
          {[['all', 'All', rows.length], ['differs', 'Link count differs', differs], ['far', 'DR and DA far apart', far], ['norating', 'Not rated', rows.length - rated.length]].map(([k, l, n]) => (
            <button key={k} type="button" onClick={() => setOnly(k)} aria-pressed={only === k} className={`h-8 px-3 rounded-full text-12 font-semibold cursor-pointer ${only === k ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{l} <span className="opacity-70 tabular-nums">{n}</span></button>))}
          <div className="relative ml-auto"><Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Find a website" aria-label="Find a website" className="h-8 w-48 rounded-lg border border-slate-300 bg-white pl-8 pr-2 text-12.5" /></div>
          <button type="button" onClick={() => downloadCsv('domain-rating', ['Domain', 'DR', 'Domain Authority', 'DR minus DA', 'Links (our list)', 'Links (crawler)', 'Link check'], shown.map(v => [v.domain, v.dr ?? '', v.da ?? '', v.gap ?? '', v.ours, v.theirs ?? '', v.ckLabel]))}
            className="inline-flex h-8 items-center gap-1.5 rounded px-2.5 text-12.5 font-semibold text-indigo-700 hover:bg-indigo-50 cursor-pointer"><Download size={13} />Download CSV</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-13 min-w-[760px]">
            <thead className="bg-slate-50 text-11.5 uppercase tracking-wide text-slate-500"><tr>{[['domain', 'Website', false], ['dr', 'DR', true], ['da', 'Domain Authority', true], ['gap', 'Gap', true], ['ours', 'Links (our list)', true], ['theirs', 'Links (crawler)', true], ['ck', 'Link check', false]].map(([k, l, r]) => <SortTh key={k} id={k} sort={sort} onSort={onSort} right={r} first={r ? 'desc' : 'asc'} className={`${k === 'domain' ? 'px-5' : 'px-3'} py-2.5`}>{l}</SortTh>)}</tr></thead>
            <tbody className="divide-y divide-slate-100">
              {pager.rows.map(v => (
                <tr key={v.domain} className="hover:bg-slate-50">
                  <td className="px-5 py-2.5"><Link to={`/backlinks/domains?q=${encodeURIComponent(v.domain)}`} className="text-slate-800 hover:text-indigo-700 hover:underline">{v.domain}</Link></td>
                  <td className={`px-3 py-2.5 text-right tabular-nums font-semibold ${tone(v.dr)}`}>{num(v.dr)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${tone(v.da)}`}>{num(v.da)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums ${v.gap != null && Math.abs(v.gap) >= 20 ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>{v.gap == null ? '—' : `${v.gap > 0 ? '+' : ''}${v.gap}`}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{num(v.ours)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{num(v.theirs)}</td>
                  <td className="px-3 py-2.5"><Badge tone={v.ckTone}>{v.ckLabel}</Badge></td>
                </tr>))}
            </tbody>
          </table>
          {!shown.length && <div className="p-6 text-center text-13 text-slate-500">Nothing matches this filter.</div>}
        </div>
        <Pager p={pager} label="sites" />
      </Card>
      {d.total > (d.domains || []).length && <p className="text-12 text-slate-500">Counted from the {(d.domains || []).length} linking sites with the most links (of {d.total}).</p>}
    </div>
  );
}
