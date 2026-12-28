import React, { useState } from 'react';
import { ResponsiveContainer, LineChart, Line, Legend, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { Card, Badge, ErrorNote } from './SeoUi';
import { api, useApi } from './seoApi';

const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
const PRIORITY = { high: ['red', 'Do first'], medium: ['amber', 'Next'] };
const COLORS = { ChatGPT: '#257de0', Perplexity: '#00b894', Gemini: '#f47230', Copilot: '#6a4ce2', Claude: '#f2a600', 'Other AI': '#94a3b8' };
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

function Tile({ label, value, sub }) {
  return (
    <div className="rounded border border-slate-200 bg-white p-3.5">
      <div className="text-12 text-slate-500">{label}</div>
      <div className="text-24 font-bold text-slate-900 tabular-nums">{value}</div>
      {sub && <div className="text-12 text-slate-500 mt-0.5">{sub}</div>}
    </div>
  );
}

/** Is the business named when people ask AI engines? From the GEO tracker's saved answers: only engines with a key are asked, nothing is invented. */
function Visibility({ b }) {
  const g = useApi(`/businesses/${b.id}/geo`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const d = g.data;
  const res = d?.results || [];
  const prompts = Object.fromEntries((d?.prompts || []).map(p => [p.id, p.prompt]));
  const sov = d?.share_of_voice || {};
  const named = res.filter(r => r.mentioned);
  const pos = named.filter(r => r.position != null);
  const comp = {};
  res.forEach(r => (r.competitors || []).forEach(c => { comp[c] = (comp[c] || 0) + 1; }));
  const topComp = Object.entries(comp).sort((x, y) => y[1] - x[1]).slice(0, 5);
  const byPrompt = {};
  res.forEach(r => { (byPrompt[r.prompt_id] ||= []).push(r); });
  const connected = (d?.engines || []).filter(e => e.connected);
  const missing = (d?.engines || []).filter(e => !e.connected);
  const run = async () => {
    setBusy(true); setMsg('');
    try { await api(`/businesses/${b.id}/geo/run`, { method: 'POST' }); setMsg('Check started. It asks every prompt to each connected engine; reload in a minute or two.'); }
    catch (e) { setMsg(e.message || 'Could not start the check.'); }
    finally { setBusy(false); }
  };
  return (
    <Card title="Visibility in AI answers" subtitle="How often AI engines name this business when a customer asks the questions below. Answers come from the engines' own APIs and can differ a little from the apps: read it as a trend."
      action={<button type="button" disabled={busy || !connected.length} onClick={run} className="px-3 py-1.5 rounded text-13 font-medium bg-indigo-600 text-white disabled:opacity-50 cursor-pointer">{busy ? 'Starting…' : 'Run the check now'}</button>}>
      {g.loading && !d ? <p className="text-13 text-slate-500">Loading…</p> : null}
      {g.error && <ErrorNote>{g.error.message}</ErrorNote>}
      {msg && <p className="text-13 text-slate-600 mb-3">{msg}</p>}
      {d && (
        <>
          {res.length === 0 ? <p className="text-13 text-slate-600">No check has run yet{connected.length ? '. Press "Run the check now".' : ' and no AI engine is connected.'}</p> : (
            <>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <Tile label="AI visibility score" value={`${sov.overall ?? 0}%`} sub="share of answers that name the business" />
                <Tile label="Answers naming you" value={`${named.length} of ${res.length}`} sub={`${Object.keys(prompts).length} questions`} />
                <Tile label="Average position in a list" value={pos.length ? (pos.reduce((a, r) => a + r.position, 0) / pos.length).toFixed(1) : '—'} sub={pos.length ? `from ${pos.length} listed answers` : 'not listed yet'} />
                <Tile label="Competitor mentions" value={fmt(Object.values(comp).reduce((a, n) => a + n, 0))} sub={topComp.length ? `most: ${topComp[0][0]}` : 'none named'} />
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-5 mt-4">
                <div>
                  <div className="text-12 font-semibold text-slate-500 mb-2">By engine</div>
                  {Object.entries(sov.per_engine || {}).map(([e, v]) => (
                    <div key={e} className="mb-2.5"><div className="flex justify-between text-13"><span>{e}</span><span className="tabular-nums">{v}%</span></div><div className="h-2 rounded bg-slate-100"><div className="h-2 rounded" style={{ width: `${v}%`, background: COLORS[e] || '#257de0' }} /></div></div>
                  ))}
                  {(sov.top_sources || []).length > 0 && <><div className="text-12 font-semibold text-slate-500 mt-4 mb-1">Websites the AI cites</div>{sov.top_sources.slice(0, 6).map(s => <div key={s.host} className="flex justify-between text-13 py-0.5"><span className="break-all">{s.host}</span><span className="tabular-nums">{s.citations}</span></div>)}</>}
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-13">
                    <thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="p-2 text-left font-medium">Question asked</th><th className="p-2 text-left font-medium">Names you</th><th className="p-2 text-right font-medium">Position</th></tr></thead>
                    <tbody>{Object.entries(byPrompt).slice(0, 12).map(([id, rs]) => {
                      const yes = rs.filter(r => r.mentioned);
                      const best = Math.min(...yes.filter(r => r.position != null).map(r => r.position));
                      return <tr key={id} className="border-b border-slate-100"><td className="p-2">{prompts[id] || `Question ${id}`}</td><td className="p-2">{yes.length ? yes.map(r => r.engine).join(', ') : <span className="text-slate-400">no engine</span>}</td><td className="p-2 text-right tabular-nums">{Number.isFinite(best) ? best : '—'}</td></tr>;
                    })}</tbody>
                  </table>
                </div>
              </div>
            </>
          )}
          {missing.length > 0 && <p className="mt-3 text-12 text-slate-500">Not connected: {missing.map(e => `${e.engine} (${e.env})`).join(', ')}. An engine without its key is never asked, so nothing is guessed. {!connected.some(e => e.engine === 'ChatGPT') && 'Add OPENAI_API_KEY to ask ChatGPT itself.'}</p>}
        </>
      )}
    </Card>
  );
}

/** Real visits ChatGPT sent to the website (Google Analytics 4) and the plan to be featured, from those numbers. */
export default function ChatGPTTraffic({ b }) {
  const [days, setDays] = useState(90);
  const r = useApi(`/businesses/${b.id}/chatgpt/traffic?days=${days}`);
  const t = r.data?.traffic;
  const plan = r.data?.strategy || [];
  const picker = (
    <div className="flex gap-1" role="group" aria-label="Period">
      {[30, 90, 180].map(n => <button key={n} type="button" onClick={() => setDays(n)} className={`px-2.5 py-1 rounded text-12 border cursor-pointer ${days === n ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'}`}>{n} days</button>)}
    </div>
  );
  return (
    <div className="space-y-4">
      <Card title="Visits from ChatGPT" subtitle="Read from this project's Google Analytics 4: sessions whose source is chatgpt.com or openai." action={picker}>
        {r.loading && !r.data ? <p className="text-13 text-slate-500">Reading Google Analytics…</p> : null}
        {r.error && <ErrorNote>{r.error.message || 'Could not read Google Analytics.'} Finish the Google access checklist for this project (Setup tab of the project dashboard) and try again.</ErrorNote>}
        {r.data && !r.data.connected && <p className="text-13 text-slate-600">No Google Analytics property that measures this website was found. Connect Google Analytics for this project to see real ChatGPT visits.</p>}
        {t && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <Tile label="Visits from ChatGPT" value={fmt(t.sessions)} sub={t.change_pct == null ? `last ${t.period.days} days` : `${t.change_pct > 0 ? '+' : ''}${t.change_pct}% vs the period before`} />
              <Tile label="Visitors" value={fmt(t.users)} sub={`${fmt(t.new_users)} new`} />
              <Tile label="Share of all visits" value={t.share_pct == null ? '—' : `${t.share_pct}%`} sub={`${fmt(t.site_sessions)} visits in total`} />
              <Tile label="Engaged visits" value={t.engagement_rate == null ? '—' : `${t.engagement_rate}%`} sub={t.site_engagement_rate == null ? '' : `${t.site_engagement_rate}% for the whole site`} />
              <Tile label="Key events (leads)" value={fmt(t.key_events)} sub={`${fmt(t.site_key_events)} on the whole site`} />
            </div>
            {t.sessions > 0 ? (
              <div className="mt-4 h-56" aria-label="ChatGPT visits per day">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={t.series} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke="#eef1f5" vertical={false} />
                    <XAxis dataKey="day" tickFormatter={day} tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={32} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                    <Tooltip labelFormatter={day} formatter={(v) => [fmt(v), 'Visits']} />
                    <Area type="monotone" dataKey="sessions" stroke="#257de0" fill="#257de0" fillOpacity={0.12} strokeWidth={2} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : <p className="mt-4 text-13 text-slate-600">Analytics recorded no visits from ChatGPT in the last {t.period.days} days ({day(t.period.start)} to {day(t.period.end)}).</p>}
            {Object.keys(t.errors || {}).length > 0 && <p className="mt-2 text-12 text-amber-700">Part of the report could not be read from Google: {Object.values(t.errors)[0]}</p>}
          </>
        )}
      </Card>

      {t && t.ai && t.ai.sessions > 0 && (
        <Card title="All AI assistants" subtitle="Visits from ChatGPT, Perplexity, Gemini, Copilot, Claude and other AI tools, read from the same Analytics property.">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Tile label="AI referral visits" value={fmt(t.ai.sessions)} sub={t.ai.change_pct == null ? `last ${t.period.days} days` : `${t.ai.change_pct > 0 ? '+' : ''}${t.ai.change_pct}% vs the period before`} />
            <Tile label="Leads from AI (key events)" value={fmt(t.ai.key_events)} />
            <Tile label="ChatGPT share of AI visits" value={`${(t.ai.platforms.find(p => p.platform === 'ChatGPT') || {}).share_pct || 0}%`} />
            <Tile label="AI share of all visits" value={t.site_sessions ? `${Math.round((1000 * t.ai.sessions) / t.site_sessions) / 10}%` : '—'} />
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-5">
            <div>
              <div className="text-12 font-semibold text-slate-500 mb-2">Platform performance</div>
              {t.ai.platforms.map(p => (
                <div key={p.platform} className="mb-2.5">
                  <div className="flex justify-between text-13"><span>{p.platform}</span><span className="tabular-nums">{fmt(p.sessions)}{p.change_pct != null && <span className="text-slate-400"> · {p.change_pct > 0 ? '+' : ''}{p.change_pct}%</span>}</span></div>
                  <div className="h-2 rounded bg-slate-100"><div className="h-2 rounded" style={{ width: `${p.share_pct}%`, background: COLORS[p.platform] || '#94a3b8' }} /></div>
                </div>
              ))}
            </div>
            <div className="h-60" aria-label="AI visits per day by platform">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={t.ai.series} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="day" tickFormatter={day} tick={{ fontSize: 11, fill: '#64748b' }} minTickGap={32} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={day} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {t.ai.names.map(n => <Line key={n} type="monotone" dataKey={n} stroke={COLORS[n] || '#94a3b8'} strokeWidth={2} dot={false} />)}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          <p className="mt-3 text-12 text-slate-500">Analytics does not report what people typed into AI tools, so brand mentions, citations and the visibility score come from the check below.</p>
        </Card>
      )}

      {t && t.sessions > 0 && (
        <Card title="Where ChatGPT sends people" subtitle="Landing pages and sources of those visits.">
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-5">
            <div className="overflow-x-auto">
              <table className="w-full text-13">
                <thead className="text-12 text-slate-500 border-b border-slate-200"><tr><th className="p-2 text-left font-medium">Page</th><th className="p-2 text-right font-medium">Visits</th><th className="p-2 text-right font-medium">Engaged</th><th className="p-2 text-right font-medium">Key events</th></tr></thead>
                <tbody>{t.pages.slice(0, 10).map(p => <tr key={p.page} className="border-b border-slate-100"><td className="p-2 break-all">{p.page}</td><td className="p-2 text-right tabular-nums">{fmt(p.sessions)}</td><td className="p-2 text-right tabular-nums">{p.engagement_rate}%</td><td className="p-2 text-right tabular-nums">{fmt(p.key_events)}</td></tr>)}</tbody>
              </table>
            </div>
            <div>
              <div className="text-12 font-semibold text-slate-500 mb-2">Sources</div>
              {t.sources.map(s => <div key={s.source} className="flex justify-between text-13 py-1 border-b border-slate-100"><span>{s.source}</span><span className="tabular-nums">{fmt(s.sessions)}</span></div>)}
            </div>
          </div>
        </Card>
      )}

      <Visibility b={b} />

      <Card title="Strategy to be featured on ChatGPT" subtitle="Built only from this project's readiness and its real visit numbers. Each line shows what caused it.">
        {plan.length === 0 ? <p className="text-13 text-slate-600">Everything on the readiness list is done and the numbers show nothing to fix. Keep the feed and the policies up to date.</p> : (
          <ol className="space-y-2.5">
            {plan.map((s, i) => {
              const [tone, word] = PRIORITY[s.priority] || ['gray', 'Later'];
              return (
                <li key={i} className="flex gap-3 rounded border border-slate-200 p-3">
                  <span className="text-13 font-semibold text-slate-400 tabular-nums w-5 shrink-0">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><b className="text-13 text-slate-900">{s.title}</b><Badge tone={tone}>{word}</Badge></div>
                    <p className="text-13 text-slate-600 mt-1">{s.why}</p>
                    <p className="text-12 text-slate-400 mt-1">Evidence: {s.evidence}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Card>
    </div>
  );
}
