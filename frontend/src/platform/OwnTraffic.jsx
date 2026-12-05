import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, PlugZap } from 'lucide-react';
import { Card, SkList } from './SeoUi';
import { useApi } from './seoApi';

const n = (v) => Number(v || 0).toLocaleString('en-US');
const med = (sm) => String(sm || '').split(' / ')[1]?.trim().toLowerCase() || '';
const isMed = (list) => (x) => list.includes(med(x.source_medium));

/** The traffic pages, one per slug: what each shows, and the filter that picks its rows from the website's real Google Analytics report. */
export const TRAFFIC_VIEWS = {
  'tm-ai-traffic': { kind: 'sources', pick: x => x.origin === 'AI assistants', blurb: 'Visits that came from AI assistants such as ChatGPT, Gemini, Perplexity and Copilot.', empty: 'No visit from an AI assistant was recorded in this period.' },
  'tm-referral': { kind: 'sources', pick: x => x.origin === 'Backlinks (other websites)', blurb: 'Visits that came from links on other websites.', empty: 'No visit from a link on another website was recorded in this period.' },
  'tm-organic-search': { kind: 'sources', pick: x => x.origin === 'Google search' || x.origin === 'Other search engines', blurb: 'Visits from unpaid search results.', empty: 'No visit from unpaid search was recorded in this period.' },
  'tm-paid-search': { kind: 'sources', pick: isMed(['cpc', 'ppc', 'paidsearch']), blurb: 'Visits from search ads (tagged cpc, ppc or paid search).', empty: 'No visit tagged as a search ad was recorded. Ad visits only show here when the ad links carry a medium such as cpc.' },
  'tm-organic-social': { kind: 'sources', pick: x => x.origin === 'Social media', blurb: 'Visits from social networks that are not paid.', empty: 'No visit from social media was recorded in this period.' },
  'tm-paid-social': { kind: 'sources', pick: isMed(['paid_social', 'paidsocial', 'paid-social']), blurb: 'Visits from social ads (tagged paid social).', empty: 'No visit tagged as a social ad was recorded. Tag the ad links with a medium such as paid_social.' },
  'tm-email': { kind: 'sources', pick: x => x.origin === 'Email', blurb: 'Visits from email campaigns and newsletters.', empty: 'No visit from email was recorded. Tag the links in emails with the medium "email".' },
  'tm-display': { kind: 'sources', pick: isMed(['display', 'cpm', 'banner']), blurb: 'Visits from banner and display advertising.', empty: 'No visit tagged as display advertising was recorded.' },
  'tm-sources': { kind: 'sources', pick: () => true, blurb: 'Every source that sent visitors, and the pages visitors read.', empty: 'No visits were recorded in this period.', paths: true },
  'tm-page-groups': { kind: 'groups', blurb: 'Page views grouped by the first folder of the address (for example /blog/).' },
  'tm-usa': { kind: 'usa', blurb: 'Your visitors in the United States: how many, and from which cities.' },
  'tm-business-regions': { kind: 'regions', blurb: 'Visitors grouped into business regions (Americas, Europe, Middle East and Africa, Asia-Pacific).' },
  'tm-demographics': { kind: 'demo', blurb: 'The age and gender of your visitors, as Google Analytics reports them.' },
  'tm-overlap': { kind: 'audiences', blurb: 'The audiences your visitors belong to in Google Analytics, and how many visitors each holds.' },
  'tm-socio': { kind: 'interests', blurb: 'The interests and languages of your visitors.' },
  'tm-api': { kind: 'export', blurb: 'Your traffic figures as files you can download and feed into other tools.' },
  'tm-trending': { kind: 'trending', blurb: 'Which sources of visits are growing fastest: the second half of the period against the first half.' },
  'tm-geo-regions': { kind: 'geo', blurb: 'Where visitors are, by country and city.' },
  'tm-daily': { kind: 'daily', blurb: 'Visits day by day, with the same day of the period before.' },
  'tm-behavior': { kind: 'behavior', blurb: 'What kind of visitors come: new or returning, and on what devices.' },
};

const REGIONS = {
  Americas: ['United States', 'Canada', 'Mexico', 'Brazil', 'Argentina', 'Chile', 'Colombia', 'Peru', 'Venezuela', 'Ecuador', 'Uruguay', 'Costa Rica', 'Panama', 'Dominican Republic', 'Puerto Rico', 'Jamaica'],
  Europe: ['United Kingdom', 'Germany', 'France', 'Italy', 'Spain', 'Netherlands', 'Belgium', 'Switzerland', 'Austria', 'Sweden', 'Norway', 'Denmark', 'Finland', 'Poland', 'Portugal', 'Ireland', 'Czechia', 'Romania', 'Greece', 'Hungary', 'Ukraine', 'Russia', 'Turkey', 'Bulgaria', 'Serbia', 'Croatia', 'Slovakia', 'Lithuania', 'Latvia', 'Estonia'],
  'Middle East & Africa': ['United Arab Emirates', 'Saudi Arabia', 'Qatar', 'Kuwait', 'Oman', 'Bahrain', 'Israel', 'Jordan', 'Lebanon', 'Egypt', 'South Africa', 'Nigeria', 'Kenya', 'Morocco', 'Ghana', 'Ethiopia', 'Tanzania', 'Algeria', 'Tunisia', 'Uganda'],
  'Asia-Pacific': ['India', 'China', 'Japan', 'South Korea', 'Singapore', 'Australia', 'New Zealand', 'Indonesia', 'Malaysia', 'Philippines', 'Thailand', 'Vietnam', 'Pakistan', 'Bangladesh', 'Sri Lanka', 'Nepal', 'Hong Kong', 'Taiwan'],
};
const regionOf = (c) => Object.keys(REGIONS).find(k => REGIONS[k].includes(c)) || 'Other';

const Table = ({ head, rows, empty }) => (
  rows.length === 0 ? <p className="py-6 text-center text-13 text-slate-500">{empty}</p> : (
    <div className="overflow-x-auto">
      <table className="w-full text-13">
        <thead className="border-b border-slate-200 bg-slate-50"><tr>{head.map((h, i) => <th key={h} className={`px-3 py-2 text-12 font-semibold uppercase tracking-wide text-slate-500 ${i ? 'text-right' : 'text-left'}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, k) => <tr key={k} className="border-b border-slate-100">{r.map((c, i) => <td key={i} className={`px-3 py-2 ${i ? 'text-right tabular-nums text-slate-700' : 'font-medium text-slate-900 break-all'}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  ));

const Tiles = ({ items }) => (
  <div className="grid gap-3 sm:grid-cols-3">{items.map(([l, v, s]) => (
    <div key={l} className="rounded-xl bg-white p-4 ring-1 ring-slate-200"><div className="text-12 text-slate-500">{l}</div><div className="mt-1 text-24 font-bold tabular-nums text-slate-900">{v}</div>{s && <div className="text-12 text-slate-500">{s}</div>}</div>))}</div>
);

function Body({ b, view }) {
  const q = useApi(`/analytics/ga4/by-email?business_id=${b.id}&days=28`);
  if (q.error) {
    return (
      <Card>
        <div className="flex items-start gap-3"><PlugZap size={18} className="mt-0.5 shrink-0 text-indigo-500" />
          <div><div className="text-14 font-semibold text-slate-900">Google Analytics is not ready for this project</div><p className="mt-1 text-13 text-slate-600">{q.error.message}</p>
            <Link to="/traffic" className="mt-3 inline-flex h-9 items-center gap-2 rounded-md bg-indigo-600 px-3 text-13 font-semibold text-white hover:bg-indigo-700">Open Traffic Analytics<ArrowRight size={14} /></Link></div></div>
      </Card>);
  }
  if (!q.data) return <SkList rows={4} />;
  const r = q.data.reports?.[0];
  if (!r) return <Card><p className="text-13 text-slate-600">No Google Analytics property measures this website yet.</p></Card>;
  const days = r.period?.days || 28;
  const period = `${r.period?.start} to ${r.period?.end}`;
  let body;
  if (view.kind === 'sources') {
    const rows = (r.sources || []).filter(view.pick);
    const ses = rows.reduce((s, x) => s + x.sessions, 0), usr = rows.reduce((s, x) => s + x.active_users, 0);
    const all = (r.sources || []).reduce((s, x) => s + x.sessions, 0);
    body = (
      <>
        <Tiles items={[['Visits', n(ses), `of ${n(all)} in total`], ['Share of all visits', all ? `${(100 * ses / all).toFixed(1)}%` : '—', `last ${days} days`], ['Visitors', n(usr)]]} />
        <Card title="Sources" subtitle={`${rows.length} source${rows.length === 1 ? '' : 's'} · ${period}`}><Table head={['Source / medium', 'Group', 'Visits', 'Visitors']} rows={rows.slice(0, 50).map(x => [x.source_medium, x.origin, n(x.sessions), n(x.active_users)])} empty={view.empty} /></Card>
        {view.paths && <Card title="Pages visitors read" subtitle="Most viewed pages"><Table head={['Page', 'Views', 'Visitors', 'Key events']} rows={(r.paths || []).slice(0, 25).map(x => [x.path, n(x.views), n(x.active_users), n(x.key_events)])} empty="No page views recorded." /></Card>}
      </>);
  } else if (view.kind === 'groups') {
    const g = {};
    (r.paths || []).forEach(x => { const k = '/' + (String(x.path).split('/')[1] || ''); g[k] = g[k] || { views: 0, users: 0, pages: 0 }; g[k].views += x.views; g[k].users += x.active_users; g[k].pages += 1; });
    const rows = Object.entries(g).sort((a, c) => c[1].views - a[1].views);
    body = <Card title="Page groups" subtitle={`From the ${(r.paths || []).length} most viewed pages · ${period}`}><Table head={['Group', 'Pages', 'Views', 'Visitors']} rows={rows.map(([k, v]) => [k === '/' ? '/ (home and top level)' : `${k}/`, n(v.pages), n(v.views), n(v.users)])} empty="No page views recorded." /></Card>;
  } else if (view.kind === 'demo') {
    const none = !(r.age || []).length && !(r.gender || []).length;
    const tot = (xs) => xs.reduce((a, x) => a + x.active_users, 0);
    const rowsOf = (xs) => xs.map(x => [x.name, n(x.active_users), tot(xs) ? `${(100 * x.active_users / tot(xs)).toFixed(1)}%` : '—']);
    body = none ? <Card><p className="text-13 text-slate-600">Google Analytics returned no age or gender for this period. It only reports them when Google signals is switched on for the property and enough visitors are signed in to Google.</p></Card> : (
      <>
        <Card title="Age" subtitle={period}><Table head={['Age group', 'Visitors', 'Share']} rows={rowsOf(r.age || [])} empty="No age data." /></Card>
        <Card title="Gender" subtitle={period}><Table head={['Gender', 'Visitors', 'Share']} rows={rowsOf(r.gender || [])} empty="No gender data." /></Card>
      </>);
  } else if (view.kind === 'audiences') {
    body = <Card title="Audiences" subtitle={period}><Table head={['Audience', 'Visitors']} rows={(r.audiences || []).map(x => [x.audience, n(x.active_users)])} empty="Google Analytics has no audience with visitors in this period. Audiences are created in Analytics under Admin, Audiences." /></Card>;
  } else if (view.kind === 'interests') {
    body = (
      <>
        <Card title="Interests" subtitle={period}><Table head={['Interest', 'Visitors']} rows={(r.interests || []).map(x => [x.name, n(x.active_users)])} empty="Google Analytics reported no interests (it needs Google signals on, and enough signed-in visitors)." /></Card>
        <Card title="Languages" subtitle="Browser language of visitors"><Table head={['Language', 'Visitors']} rows={(r.languages || []).map(x => [x.name, n(x.active_users)])} empty="No language data." /></Card>
      </>);
  } else if (view.kind === 'trending') {
    const days = [...new Set((r.channel_timeline || []).map(x => x.date))].sort();
    const mid = days[Math.floor(days.length / 2)];
    const g = {};
    (r.channel_timeline || []).forEach(x => { g[x.channel] = g[x.channel] || { a: 0, b: 0 }; if (x.date < mid) g[x.channel].a += x.sessions; else g[x.channel].b += x.sessions; });
    const rows = Object.entries(g).map(([k, v]) => [k, v.a, v.b, v.a ? Math.round(100 * (v.b - v.a) / v.a) : null]).sort((p, q) => (q[3] ?? -999) - (p[3] ?? -999));
    body = <Card title="Channels by growth" subtitle={period}><Table head={['Channel', 'First half', 'Second half', 'Change']} rows={rows.map(([k, a, c, d]) => [k, n(a), n(c), d == null ? 'new' : `${d > 0 ? '+' : ''}${d}%`])} empty="Not enough days of data." /></Card>;
  } else if (view.kind === 'export') {
    const save = (name, text, type) => { const u = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = u; a.download = name; a.click(); URL.revokeObjectURL(u); };
    const csv = (rows) => rows.map(x => x.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    const btn = 'inline-flex h-9 items-center rounded-md bg-slate-900 px-3 text-13 font-semibold text-white hover:bg-slate-700 cursor-pointer';
    body = (
      <Card title="Download your traffic data" subtitle={period}>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => save('traffic-days.csv', csv([['date', 'visits', 'visitors', 'page_views'], ...(r.timeline || []).map(x => [x.date, x.sessions, x.active_users, x.views])]), 'text/csv')}>Days (CSV)</button>
          <button type="button" className={btn} onClick={() => save('traffic-sources.csv', csv([['source_medium', 'group', 'visits', 'visitors'], ...(r.sources || []).map(x => [x.source_medium, x.origin, x.sessions, x.active_users])]), 'text/csv')}>Sources (CSV)</button>
          <button type="button" className={btn} onClick={() => save('traffic-pages.csv', csv([['page', 'views', 'visitors', 'key_events'], ...(r.paths || []).map(x => [x.path, x.views, x.active_users, x.key_events])]), 'text/csv')}>Pages (CSV)</button>
          <button type="button" className={btn} onClick={() => save('traffic-report.json', JSON.stringify(r, null, 2), 'application/json')}>Everything (JSON)</button>
        </div>
      </Card>);
  } else if (view.kind === 'usa') {
    const us = (r.countries || []).find(x => x.country === 'United States');
    const tot = (r.countries || []).reduce((a, x) => a + x.sessions, 0);
    body = (
      <>
        <Tiles items={[['Visits from the USA', n(us?.sessions), tot && us ? `${(100 * us.sessions / tot).toFixed(1)}% of all visits` : 'of all visits'], ['Visitors', n(us?.active_users)], ['New visitors', n(us?.new_users)]]} />
        <Card title="US cities" subtitle={period}><Table head={['City', 'Visitors', 'Visits']} rows={(r.locations || []).filter(x => x.country === 'United States').slice(0, 30).map(x => [x.city, n(x.active_users), n(x.sessions)])} empty="No visit from the United States was recorded in this period." /></Card>
      </>);
  } else if (view.kind === 'regions') {
    const g = {};
    (r.countries || []).forEach(x => { const k = regionOf(x.country); g[k] = g[k] || { users: 0, ses: 0, list: [] }; g[k].users += x.active_users; g[k].ses += x.sessions; g[k].list.push(x.country); });
    const rows = Object.entries(g).sort((a, c) => c[1].ses - a[1].ses);
    body = <Card title="Business regions" subtitle={period}><Table head={['Region', 'Visitors', 'Visits', 'Top countries']} rows={rows.map(([k, v]) => [k, n(v.users), n(v.ses), v.list.slice(0, 3).join(', ')])} empty="No location data." /></Card>;
  } else if (view.kind === 'geo') {
    body = (
      <>
        <Card title="Countries" subtitle={period}><Table head={['Country', 'Visitors', 'New visitors', 'Visits']} rows={(r.countries || []).slice(0, 30).map(x => [x.country, n(x.active_users), n(x.new_users), n(x.sessions)])} empty="No location data." /></Card>
        <Card title="Cities" subtitle="Top cities by visitors"><Table head={['City', 'Visitors']} rows={(r.cities || []).slice(0, 25).map(x => [x.city, n(x.active_users)])} empty="No city data." /></Card>
      </>);
  } else if (view.kind === 'daily') {
    const cur = r.timeline || [], prev = r.prev_timeline || [];
    const rows = cur.map((x, i) => [x.date, n(x.sessions), n(x.active_users), n(x.views), prev[i] ? n(prev[i].sessions) : '—']).reverse();
    body = <Card title="Day by day" subtitle={period}><Table head={['Date', 'Visits', 'Visitors', 'Page views', 'Visits, same day before']} rows={rows} empty="No visits recorded." /></Card>;
  } else {
    const nv = {};
    (r.new_vs_returning || []).forEach(x => { nv[x.kind] = (nv[x.kind] || 0) + x.active_users; });
    body = (
      <>
        <Tiles items={[['New visitors', n(nv.new), 'first visit in the period'], ['Returning visitors', n(nv.returning), 'came back'], ['Visits', n(r.totals?.sessions)]]} />
        <Card title="Devices" subtitle={period}><Table head={['Device', 'Visitors', 'Visits']} rows={(r.devices || []).map(x => [x.device, n(x.active_users), n(x.sessions)])} empty="No device data." /></Card>
      </>);
  }
  return (
    <div className="space-y-4">
      <p className="text-13 text-slate-600">{view.blurb} Real figures from this project's Google Analytics, last {days} days. <Link to="/traffic" className="font-semibold text-indigo-700 hover:underline">Full Traffic Analytics</Link></p>
      {body}
    </div>
  );
}

export default function OwnTraffic({ b, slug }) { return <Body key={slug} b={b} view={TRAFFIC_VIEWS[slug]} />; }
