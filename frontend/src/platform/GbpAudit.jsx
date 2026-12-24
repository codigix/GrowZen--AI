import React, { useState, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Minus, RefreshCw, Sparkles, Copy, ChevronDown, Lightbulb, ArrowRight, CheckCircle2, AlertTriangle, XCircle, Tag, Building2, MapPin, FileText, ShoppingBag, Star, Camera, Search, Map, Target, ExternalLink, Zap, Info, ArrowUpRight, Check, Layers, Phone, Clock, Calendar, Download, Printer, ShieldCheck, Link2 } from 'lucide-react';
import { downloadFile } from './DataTable';
import GmbDevLink from './GmbDevLink';
import { Card, Badge, Button, Segmented, ErrorNote, useAction, useToast, SkList, ScoreRing } from './SeoUi';
import { api, useApi } from './seoApi';

const TONE = {
  ok: ['Good', 'green'],
  warn: ['Improve', 'amber'],
  bad: ['Fix Now', 'red'],
  unknown: ['Not Read', 'gray']
};

const PARAM_ICON = {
  categories: Tag,
  name: Building2,
  nap: MapPin,
  description: FileText,
  services: ShoppingBag,
  reviews: Star,
  photos: Camera,
  visibility: Search,
  geo_grid: Map,
  geogrid: Map,
  hours: Clock,
  listing: ShieldCheck,
  profile: Link2,
  posts: FileText,
};

function scoreBand(s) {
  if (s == null) return { label: 'Not Scored', color: 'text-slate-400', tone: 'gray', grade: '—' };
  if (s >= 90) return { label: 'Optimal', color: 'text-emerald-600', tone: 'green', grade: 'A+' };
  if (s >= 75) return { label: 'Good', color: 'text-blue-600', tone: 'blue', grade: 'B' };
  if (s >= 50) return { label: 'Fair', color: 'text-amber-600', tone: 'amber', grade: 'C' };
  return { label: 'Critical', color: 'text-rose-600', tone: 'red', grade: 'D' };
}

function Copyable({ text, toast, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast('Copied to clipboard');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast('Could not copy: select the text manually');
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      className="inline-flex items-center gap-1 text-12 font-semibold text-indigo-600 hover:text-indigo-800 transition-colors cursor-pointer"
    >
      {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
      {copied ? 'Copied' : label}
    </button>
  );
}

function FixActions({ f }) {
  const navigate = useNavigate();
  if (!f.to) return null;
  return (
    <div className="mt-3 pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
      <span className="text-12 text-slate-500 font-medium">
        Location: <b className="text-slate-800 font-semibold">{f.where}</b>
      </span>
      <Button
        size="sm"
        variant="primary"
        icon={ArrowRight}
        onClick={() => { navigate(f.to); window.scrollTo({ top: 0 }); }}
        className="shadow-sm cursor-pointer"
      >
        Fix this now
      </Button>
    </div>
  );
}

/* Detailed Parameter Card in the main list */

const RANK_STYLE = (r) => (!r ? 'bg-slate-300 text-slate-600' : r <= 3 ? 'bg-emerald-500 text-white' : r <= 10 ? 'bg-amber-400 text-slate-900' : 'bg-rose-500 text-white');

/** One map scan drawn as a grid: each dot is a place around the business, its number is the position there. */
function GeoGridMap({ m }) {
  const n = Math.max(1, m.size || Math.round(Math.sqrt(m.total)));
  const at = (x, y) => m.points.find(p => p.x === x && p.y === y);
  const c = m.counts;
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <p className="font-bold text-13.5 text-slate-900">Search: “{m.keyword}”</p>
        <Badge tone={m.source === 'yours' ? 'green' : 'gray'}>{m.source === 'yours' ? 'Your tracked keyword' : 'Chosen by the app, not by you'}</Badge>
        <p className="text-12 text-slate-500">{m.total} places checked{m.radius_km ? ` within ${m.radius_km} km` : ''}{m.scanned_at ? ` · scanned ${String(m.scanned_at).slice(0, 10)}` : ''}</p>
      </div>
      <p className="text-13 font-semibold text-slate-800">{m.verdict}</p>
      <div className="grid sm:grid-cols-[auto,1fr] gap-5 items-start">
        <div>
          <div className="inline-grid gap-1.5" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
            {Array.from({ length: n * n }, (_, i) => {
              const x = i % n, y = Math.floor(i / n); const p = at(x, y); const centre = x === (n - 1) / 2 && y === (n - 1) / 2;
              return <div key={i} title={p?.rank ? `Position ${p.rank} here` : 'Not shown in the top 20 here'} className={`w-9 h-9 rounded-full flex items-center justify-center text-12 font-bold ${RANK_STYLE(p?.rank)} ${centre ? 'ring-2 ring-indigo-600 ring-offset-2' : ''}`}>{p?.rank || '–'}</div>;
            })}
          </div>
          <p className="text-11 text-slate-500 mt-2">The ringed dot is your business. North is up.</p>
        </div>
        <div className="grid gap-2 text-12.5">
          {[['bg-emerald-500', c.top3, 'Top 3: customers here see you first'], ['bg-amber-400', c.mid, 'Position 4 to 10: on the list, not on top'], ['bg-rose-500', c.low, 'Position 11 to 20: far down'], ['bg-slate-300', c.none, 'Not shown at all']].map(([col, n2, label]) => (
            <div key={label} className="flex items-center gap-2"><span className={`w-3.5 h-3.5 rounded-full ${col}`} /><b className="tabular-nums w-6">{n2}</b><span className="text-slate-600">{label}</span></div>))}
          <p className="text-slate-600 mt-1">Average position: <b>{m.avg_rank ?? '–'}</b> (lower is better).</p>
          {m.competitors?.length > 0 && <p className="text-slate-600">Strongest nearby: {m.competitors.map(k => `${k.name} (avg ${k.avg_rank})`).join('; ')}</p>}
        </div>
      </div>
    </div>
  );
}

function ParameterCard({ x, open, onToggle, toast, drafts }) {
  const [word, tone] = TONE[x.status] || TONE.unknown;
  const Icon = PARAM_ICON[x.key] || Tag;
  const score = x.score != null ? Math.round(x.score) : null;

  const cardBorder = x.status === 'bad'
    ? 'border-rose-200/90 hover:border-rose-300'
    : x.status === 'warn'
      ? 'border-amber-200/90 hover:border-amber-300'
      : 'border-slate-200 hover:border-slate-300';

  const iconBg = x.status === 'bad'
    ? 'bg-rose-100 text-rose-600'
    : x.status === 'warn'
      ? 'bg-amber-100 text-amber-600'
      : 'bg-emerald-50 text-emerald-600';

  const progressBg = x.status === 'bad'
    ? 'bg-rose-500'
    : x.status === 'warn'
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  return (
    <div className={`ai-glass-card rounded-2xl border transition-all ${cardBorder} overflow-hidden shadow-sm mb-4`}>
      {/* Clickable Header */}
      <div className="w-full flex items-center justify-between gap-4 p-4 sm:p-5 text-left">
        <div className="flex items-center gap-3 min-w-0">
          <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg} shadow-sm`}>
            <Icon size={19} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-slate-900 text-14.5 tracking-tight">{x.label}</span>
              <Badge tone={tone}>{word}</Badge>
            </div>
            <p className="text-12 text-slate-500 mt-1">
              {x.summary}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          {score != null && (
            <div className="hidden sm:flex flex-col items-end gap-1.5 w-24">
              <div className="flex items-baseline gap-1">
                <span className="text-15 font-black tabular-nums text-slate-900">{score}</span>
                <span className="text-10.5 font-semibold text-slate-400">/100</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                <div className={`h-full rounded-full ${progressBg}`} style={{ width: `${score}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Expanded Breakdown */}
      {open && (
        <div className="border-t border-slate-200/70 bg-slate-50/40 p-5 sm:p-6 space-y-5 text-13">
          {/* Header Diagnostic Banner */}
          <div className={`flex items-start gap-3 p-4 rounded-xl border shadow-sm ${x.status === 'ok'
              ? 'bg-emerald-50/90 border-emerald-200/80 text-emerald-950'
              : x.status === 'bad'
                ? 'bg-rose-50/90 border-rose-200/80 text-rose-950'
                : 'bg-amber-50/90 border-amber-200/80 text-amber-950'
            }`}>
            {x.status === 'ok' ? (
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0 mt-0.5" />
            ) : x.status === 'bad' ? (
              <XCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
            )}
            <div className="min-w-0 flex-1">
              <p className="font-bold text-13.5 leading-snug">
                {x.status === 'ok'
                  ? 'All criteria verified & fully optimized'
                  : x.issues?.length
                    ? `${x.issues.length} critical requirement${x.issues.length === 1 ? '' : 's'} need attention`
                    : x.summary}
              </p>
              {x.gain && <p className="text-12.5 opacity-90 mt-1 leading-normal"><b>Impact:</b> {x.gain}</p>}
            </div>
          </div>

          {x.key === 'geogrid' && x.maps?.length > 0 && (
            <div className="space-y-3">
              <p className="text-12.5 text-slate-600">How to read this: we searched Google Maps from {x.maps[0].total} places around your business. Each circle is one place; the number is your position in Google's list there.</p>
              {x.maps.map(m => <GeoGridMap key={m.keyword} m={m} />)}
            </div>
          )}

          {/* Current Profile Values */}
          {x.found?.length > 0 && !(x.key === 'geogrid' && x.maps?.length) && (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-sm space-y-3">
              <div className="flex items-center gap-2 text-11 font-bold uppercase tracking-wider text-slate-400">
                <Info size={14} className="text-slate-400" /> Live Profile Data Extracted
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {x.found.map(f => {
                  const valStr = String(f.value || '');
                  const isLong = valStr.length > 80 || f.label.toLowerCase().includes('competitor') || f.label.toLowerCase().includes('category');
                  return (
                    <div
                      key={f.label}
                      className={`bg-slate-50/80 p-3.5 rounded-xl border border-slate-100/90 flex flex-col justify-between ${isLong ? 'sm:col-span-2' : ''
                        }`}
                    >
                      <div className="text-11.5 font-bold text-slate-500 mb-1.5">{f.label}</div>
                      <div className={`text-13 font-semibold text-slate-900 whitespace-pre-line break-words leading-relaxed ${isLong && valStr.length > 180 ? 'max-h-36 overflow-y-auto pr-2' : ''
                        }`}>
                        {valStr}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Actionable Issues */}
          {x.issues?.map((q, i) => (
            <div
              key={i}
              className={`rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-sm ${q.severity === 'bad'
                  ? 'bg-rose-50/40 border-rose-200 text-rose-950'
                  : 'bg-amber-50/40 border-amber-200 text-amber-950'
                }`}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <Badge tone={q.severity === 'bad' ? 'red' : 'amber'}>
                    {q.severity === 'bad' ? 'Urgent Fix' : 'Recommended'}
                  </Badge>
                  <span className="font-extrabold text-slate-900 text-14">{q.title}</span>
                </div>
              </div>

              {q.detail && (
                <div className="text-13 text-slate-700 bg-white/95 p-3.5 rounded-xl border border-slate-200/70 leading-relaxed">
                  <b className="text-slate-900 font-bold">Issue Diagnosis: </b>{q.detail}
                </div>
              )}

              {q.fixes?.map((f, j) => (
                <div key={j} className="bg-white rounded-xl p-4 border border-slate-200/80 space-y-2.5 shadow-sm">
                  <p className="text-slate-800 text-13 leading-relaxed">
                    <b className="text-slate-900 font-bold">Resolution Step: </b>{f.what}
                  </p>
                  {f.example && (
                    <div className="flex items-start justify-between gap-3 p-3 rounded-lg bg-indigo-50/80 border border-indigo-100 text-12.5 text-indigo-900 mt-2">
                      <div className="flex gap-2.5 min-w-0">
                        <Lightbulb size={16} className="text-indigo-600 shrink-0 mt-0.5" />
                        <span className="whitespace-pre-line break-words leading-relaxed">{f.example}</span>
                      </div>
                      <Copyable text={f.example} toast={toast} />
                    </div>
                  )}
                  <FixActions f={f} />
                </div>
              ))}
            </div>
          ))}

          {/* Actionable Tips */}
          {x.tips?.length > 0 && (
            <div className="bg-sky-50/70 rounded-2xl border border-sky-200/80 p-4 space-y-2.5 shadow-sm">
              <h5 className="text-12 font-bold uppercase tracking-wider text-sky-800 flex items-center gap-2">
                <Lightbulb size={15} /> Optimization Suggestions
              </h5>
              <ul className="grid gap-2 list-disc pl-5 text-12.5 text-slate-700 leading-relaxed">
                {x.tips.map((t, idx) => <li key={idx}>{t}</li>)}
              </ul>
            </div>
          )}

          {/* AI Content Drafts if loaded */}
          {drafts && <DraftSection k={x.key} d={drafts} toast={toast} />}

          {/* Validation Checklist Footer */}
          <div className="pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2.5 text-12 text-slate-500">
            {x.passed?.length > 0 && (
              <span className="flex items-center gap-1.5 text-emerald-700 font-semibold">
                <CheckCircle2 size={14} /> {x.passed.length} automated check{x.passed.length === 1 ? '' : 's'} passed
              </span>
            )}
            {x.not_checked?.length > 0 && (
              <span className="text-slate-400">
                Not applicable: {x.not_checked.join(', ')}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Box({ title, children, text, toast }) {
  return (
    <div className="rounded-xl border border-purple-200 bg-purple-50/50 p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-12 font-bold text-purple-900 flex items-center gap-1.5">
          <Sparkles size={14} className="text-purple-600" /> {title}
        </span>
        {text && <Copyable text={text} toast={toast} />}
      </div>
      {children}
    </div>
  );
}

function DraftSection({ k, d, toast }) {
  if (k === 'geogrid' && d.geo_keywords?.length) {
    return (
      <Box title="Keywords worth scanning (AI suggestions, nothing was added)" text={d.geo_keywords.map(x => x.keyword).join(', ')} toast={toast}>
        <ul className="grid gap-1.5 text-12.5">
          {d.geo_keywords.map(x => <li key={x.keyword} className="bg-white/90 p-2.5 rounded-lg border border-purple-100"><b className="text-slate-900">{x.keyword}</b><span className="block text-slate-600">{x.why}</span></li>)}
        </ul>
        <p className="text-11 text-slate-500">These are AI guesses, not real search data. Check the monthly searches in Keyword Planner, then add the ones you want in My Keywords and scan them in Map Rank Tracker.</p>
      </Box>
    );
  }
  if (k === 'description' && d.description) {
    return (
      <Box title={`AI Generated SEO Description (${d.description.length}/750 chars)`} text={d.description} toast={toast}>
        <p className="text-slate-800 text-12.5 leading-relaxed bg-white/90 p-3 rounded-lg border border-purple-100 whitespace-pre-line">
          {d.description}
        </p>
      </Box>
    );
  }
  if (k === 'categories' && d.secondary_categories?.length) {
    return (
      <Box title="Recommended High-Volume Secondary Categories" text={d.secondary_categories.join(', ')} toast={toast}>
        <div className="flex flex-wrap gap-1.5">
          {d.secondary_categories.map(c => <Badge key={c} tone="violet">{c}</Badge>)}
        </div>
      </Box>
    );
  }
  if (k === 'services' && d.service_descriptions?.length) {
    return (
      <Box title="Optimized Service Descriptions">
        <div className="space-y-2">
          {d.service_descriptions.map(s => (
            <div key={s.name} className="bg-white/90 p-2.5 rounded-lg border border-purple-100 flex items-start justify-between gap-2 text-12">
              <div>
                <b className="text-slate-900 block">{s.name}</b>
                <span className="text-slate-600">{s.description}</span>
              </div>
              <Copyable text={s.description} toast={toast} />
            </div>
          ))}
        </div>
      </Box>
    );
  }
  if (k === 'photos' && d.photo_ideas?.length) {
    return (
      <Box title="Recommended High-Converting Photo Shots" text={d.photo_ideas.join('\n')} toast={toast}>
        <ul className="grid gap-1 list-disc pl-4 text-12 text-slate-800">
          {d.photo_ideas.map((x, i) => <li key={i}>{x}</li>)}
        </ul>
      </Box>
    );
  }
  if (k === 'reviews') {
    return (
      <div className="space-y-2">
        {d.review_request && (
          <Box title="SMS & WhatsApp Review Request Template" text={d.review_request} toast={toast}>
            <p className="text-slate-800 text-12 bg-white/90 p-2.5 rounded-lg border border-purple-100 whitespace-pre-line">
              {d.review_request}
            </p>
          </Box>
        )}
        {d.reply_to_positive && (
          <Box title="Positive Review Reply Template" text={d.reply_to_positive} toast={toast}>
            <p className="text-slate-800 text-12 bg-white/90 p-2.5 rounded-lg border border-purple-100">
              {d.reply_to_positive}
            </p>
          </Box>
        )}
      </div>
    );
  }
  return null;
}
const CHK = { ok: [CheckCircle2, 'text-emerald-600'], warn: [AlertTriangle, 'text-amber-500'], bad: [XCircle, 'text-rose-500'] };

/** One parameter of the audit as a compact report: its score, every sub-check with what was found, and the fixes. The long guide opens on demand. */
function ParameterReport({ x, toast, drafts }) {
  const [more, setMore] = useState(false);
  const [word, tone] = TONE[x.status] || TONE.unknown;
  const Icon = PARAM_ICON[x.key] || Tag;
  const score = x.score != null ? Math.round(x.score) : null;
  const col = x.status === 'bad' ? '#f43f5e' : x.status === 'warn' ? '#f59e0b' : x.status === 'ok' ? '#10b981' : '#cbd5e1';
  const checks = x.checks || [];
  return (
    <section id={`audit-${x.key}`} className={`scroll-mt-24 rounded-xl bg-white p-3 ring-1 ring-slate-200 ${more ? 'xl:col-span-2' : ''}`}>
      <div className="flex items-center gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white" style={{ background: col }}><Icon size={15} /></span>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h3 className="text-14 font-bold text-slate-900">{x.label}</h3><Badge tone={tone}>{word}</Badge></div><p className="text-12 text-slate-500">{x.summary}</p></div>
        {score != null && <div className="w-20 shrink-0 text-right"><div><span className="text-18 font-black tabular-nums text-slate-900">{score}</span><span className="text-11 text-slate-400"> /100</span></div><div className="mt-1 h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full" style={{ width: `${score}%`, background: col }} /></div></div>}
      </div>
      {checks.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-lg ring-1 ring-slate-100">
          {checks.map(c => { const [CI, cc] = CHK[c.status] || [Minus, 'text-slate-300']; return (
            <li key={c.label} className="flex items-start gap-2 px-2.5 py-1"><CI size={14} className={`mt-0.5 shrink-0 ${cc}`} /><div className="min-w-0 flex-1 text-12.5 leading-snug"><span className="font-medium text-slate-800">{c.label}</span>{c.detail && <span className="text-slate-500"> · {c.detail}</span>}</div></li>); })}
        </ul>
      )}
      {x.gain && x.status !== 'ok' && <p className="mt-1.5 text-12 text-slate-600"><b>Why it matters:</b> {x.gain}</p>}
      {(x.fixes?.length > 0 || x.found?.length > 0 || x.tips?.length > 0) && <button type="button" onClick={() => setMore(v => !v)} className="mt-1.5 cursor-pointer text-12 font-semibold text-indigo-600 hover:underline">{more ? 'Hide the full guide' : 'Full guide, fixes and AI drafts'}</button>}
      {more && <div className="mt-2"><ParameterCard x={x} open onToggle={() => {}} toast={toast} drafts={drafts} /></div>}
    </section>
  );
}

const STAT = { ok: ['Passed', '#059669', '#ecfdf5'], warn: ['Can improve', '#b45309', '#fffbeb'], bad: ['Fix needed', '#be123c', '#fff1f2'], unknown: ['Not checked', '#64748b', '#f1f5f9'] };

/** The whole audit as one stand-alone page for the person who will make the changes: opens in any browser, prints cleanly to A4 PDF. */
function buildReport(b, d) {
  const ord = { bad: 0, warn: 1, ok: 2 };
  const params = [...(d.parameters || [])].sort((x, y) => (ord[x.status] ?? 3) - (ord[y.status] ?? 3));
  const band = scoreBand(d.score);
  const when = String(d.read_at || '').slice(0, 16).replace('T', ' ');
  const todo = params.filter(p => p.status === 'bad' || p.status === 'warn');
  const issues = todo.flatMap(p => (p.issues || []).map(q => ({ p, q })));
  const col = d.score >= 80 ? '#059669' : d.score >= 60 ? '#d97706' : '#e11d48';
  const deg = Math.round(((d.score || 0) / 100) * 360);
  const id = (p) => `c-${p.key}`;
  const bar = (p) => `<span class="bar"><i style="width:${Math.round(p.score || 0)}%;background:${(STAT[p.status] || STAT.unknown)[1]}"></i></span>`;
  const card = (p, n) => {
    const [w, c, bg] = STAT[p.status] || STAT.unknown;
    return `<section class="p" id="${id(p)}"><div class="ph"><span class="n">${n}</span><h3>${esc(p.label)}</h3><span class="tag" style="color:${c};background:${bg}">${w}</span><span class="sc">${p.score != null ? Math.round(p.score) + '<small>/100</small>' : ''}</span></div>
<p class="sum">${esc(p.summary)}</p>${p.gain ? `<p class="gain"><b>Why it matters:</b> ${esc(p.gain)}</p>` : ''}
${(p.found || []).length ? `<h4>What the profile has now</h4><table>${p.found.map(f => `<tr><th>${esc(f.label)}</th><td>${esc(f.value)}</td></tr>`).join('')}</table>` : ''}
${(p.issues || []).length ? `<h4>What to change</h4>` : ''}${(p.issues || []).map(q => `<div class="is ${q.severity === 'bad' ? 'b' : 'w'}"><div class="it"><span class="chk"></span><b>${esc(q.title)}</b><span class="sev">${q.severity === 'bad' ? 'URGENT' : 'RECOMMENDED'}</span></div>${q.detail ? `<p class="dg"><b>Problem:</b> ${esc(q.detail)}</p>` : ''}${(q.fixes || []).map(f => `<p class="fx"><b>Fix:</b> ${esc(f.what)}</p>${f.example ? `<div class="ex"><span>Use this text</span><pre>${esc(f.example)}</pre></div>` : ''}`).join('')}</div>`).join('')}
${(p.tips || []).length ? `<h4>Suggestions</h4><ul>${p.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
${(p.passed || []).length ? `<p class="ok">&#10003; ${p.passed.length} automated check${p.passed.length === 1 ? '' : 's'} passed</p>` : ''}</section>`;
  };
  const css = `@page{size:A4;margin:16mm 14mm}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
body{font:14px/1.55 Barlow,system-ui,Segoe UI,Arial,sans-serif;color:#1e293b;max-width:880px;margin:0 auto;padding:28px;background:#fff}
.top{display:flex;align-items:center;gap:22px;padding:20px 24px;border-radius:14px;background:linear-gradient(135deg,#312e81,#4f46e5);color:#fff}
.ring{width:96px;height:96px;border-radius:50%;background:conic-gradient(${col} ${deg}deg,rgba(255,255,255,.25) 0);display:grid;place-items:center;flex:none}
.ring div{width:72px;height:72px;border-radius:50%;background:#312e81;display:grid;place-items:center;text-align:center;line-height:1}.ring b{font-size:24px}.ring small{font-size:10px;opacity:.7}
.top h1{margin:0;font-size:22px}.top p{margin:3px 0 0;opacity:.85;font-size:12.5px}
.kpi{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0}.kpi div{border:1px solid #e2e8f0;border-radius:10px;padding:10px 14px}.kpi b{display:block;font-size:22px}.kpi span{font-size:11.5px;color:#64748b;text-transform:uppercase;letter-spacing:.04em}
h2{font-size:16px;margin:26px 0 10px;padding-left:10px;border-left:4px solid #4f46e5}h3{font-size:15px;margin:0}h4{font-size:11.5px;text-transform:uppercase;letter-spacing:.05em;color:#64748b;margin:14px 0 4px}
table{border-collapse:collapse;width:100%;font-size:12.5px}th{text-align:left;color:#64748b;font-weight:600;vertical-align:top;width:30%}th,td{padding:5px 8px;border-top:1px solid #eef2f7}
.sm th{width:auto;background:#f8fafc;border:0;padding:7px 8px;font-size:11px;text-transform:uppercase;letter-spacing:.04em}.sm td{vertical-align:middle}.sm a{color:#4338ca;text-decoration:none;font-weight:600}
.bar{display:inline-block;width:70px;height:7px;border-radius:9px;background:#e2e8f0;vertical-align:middle;overflow:hidden}.bar i{display:block;height:100%}
.tag{font-size:10.5px;font-weight:700;border-radius:99px;padding:2px 9px;white-space:nowrap}
.p{border:1px solid #e2e8f0;border-radius:12px;padding:14px 18px;margin:14px 0}.ph{display:flex;align-items:center;gap:10px}.n{width:24px;height:24px;border-radius:50%;background:#eef2ff;color:#4338ca;font-weight:700;display:grid;place-items:center;font-size:12px}.sc{margin-left:auto;font-size:18px;font-weight:800}.sc small{font-size:11px;color:#94a3b8;font-weight:600}
.sum{margin:8px 0 4px;color:#334155}.gain{margin:4px 0;color:#475569;font-size:12.5px}
.is{border-left:4px solid;border-radius:6px;padding:8px 12px;margin:8px 0;page-break-inside:avoid}.is.b{border-color:#e11d48;background:#fff1f2}.is.w{border-color:#f59e0b;background:#fffbeb}
.it{display:flex;align-items:center;gap:8px}.chk{width:13px;height:13px;border:1.5px solid #64748b;border-radius:3px;flex:none;background:#fff}.sev{margin-left:auto;font-size:10px;font-weight:800;letter-spacing:.06em;color:#64748b}
.is p{margin:5px 0}.ex{margin:4px 0 6px}.ex span{font-size:10.5px;font-weight:700;color:#4338ca;text-transform:uppercase;letter-spacing:.05em}
pre{white-space:pre-wrap;word-break:break-word;margin:2px 0 0;background:#eef2ff;border:1px solid #c7d2fe;border-radius:6px;padding:8px 10px;font:13px/1.5 Barlow,system-ui,sans-serif}
ul{margin:4px 0;padding-left:20px}li{margin:2px 0}.ok{color:#059669;font-weight:600;margin:10px 0 0;font-size:12px}.muted{color:#64748b}
.foot{margin-top:26px;padding-top:10px;border-top:1px solid #e2e8f0;color:#94a3b8;font-size:11.5px}
@media print{body{padding:0}.top{break-inside:avoid}}`;
  const sorted = [...issues].sort((x, y) => (x.q.severity === 'bad' ? 0 : 1) - (y.q.severity === 'bad' ? 0 : 1));
  return `<!doctype html><html><head><meta charset="utf-8"><title>GMB audit: ${esc(b.name)}</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700;800&display=swap"><style>${css}</style></head><body>
<div class="top"><div class="ring"><div><span><b>${d.score ?? 0}</b><br><small>of 100</small></span></div></div><div><h1>Google Business Profile audit</h1><p>${esc(b.name)}</p><p>Overall: <b>${esc(band.label)}</b> &middot; read ${esc(when)} UTC</p></div></div>
<div class="kpi"><div><span>Fix needed</span><b style="color:#e11d48">${d.counts.bad}</b></div><div><span>Can improve</span><b style="color:#d97706">${d.counts.warn}</b></div><div><span>Passed</span><b style="color:#059669">${d.counts.ok}</b></div><div><span>Changes listed</span><b>${issues.length}</b></div></div>
<h2>Summary of the ${params.length} checks</h2>
<table class="sm"><tr><th>#</th><th>Check</th><th>Status</th><th>Score</th><th>Changes</th></tr>${params.map((p, i) => { const [w, c, bg] = STAT[p.status] || STAT.unknown; return `<tr><td>${i + 1}</td><td><a href="#${id(p)}">${esc(p.label)}</a></td><td><span class="tag" style="color:${c};background:${bg}">${w}</span></td><td>${bar(p)} ${p.score != null ? Math.round(p.score) : '&ndash;'}</td><td>${(p.issues || []).length || '&ndash;'}</td></tr>`; }).join('')}</table>
${issues.length ? `<h2>Change list</h2><p class="muted">Tick each one off as it is done. Urgent changes come first.</p><table class="sm"><tr><th></th><th>Change</th><th>In check</th><th>Priority</th></tr>${sorted.map(({ p, q }) => `<tr><td><span class="chk" style="display:inline-block"></span></td><td>${esc(q.title)}</td><td><a href="#${id(p)}">${esc(p.label)}</a></td><td>${q.severity === 'bad' ? '<b style="color:#e11d48">Urgent</b>' : 'Recommended'}</td></tr>`).join('')}</table>` : ''}
<h2>Details and fixes</h2>${params.map((p, i) => card(p, i + 1)).join('')}
<div class="foot">Scores are measured against Google's local SEO guidelines, from the profile data read at the time above. Generated by GrowZen AI.</div></body></html>`;
}

export default function GbpAudit({ b }) {
  const r = useApi(`/businesses/${b.id}/gbp-audit`);
  const [busy, error, run] = useAction();
  const [toast, toastNode] = useToast();
  const [open, setOpen] = useState({});
  const [drafts, setDrafts] = useState(null);
  const [filter, setFilter] = useState('all'); // all, bad, warn, ok
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('summary');

  const d = r.data;

  const refresh = () => run('refresh', async () => {
    await r.reload(true);
    toast('Audit re-analyzed with latest Google Business Profile data');
  });

  const slug = String(b.name || 'business').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const saveReport = () => downloadFile(`gmb-audit-${slug}-${new Date().toISOString().slice(0, 10)}.html`, buildReport(b, d), 'text/html');
  const [pdfBusy, setPdfBusy] = useState(false);
  const printReport = async () => { setPdfBusy(true); try { await (await import('./gbpAuditPdf')).downloadGbpAuditPdf(b, d); } catch (e) { toast(e.message || 'The PDF could not be created'); } finally { setPdfBusy(false); } };

  const write = () => run('ai', async () => {
    const x = await api(`/businesses/${b.id}/gbp-audit/suggestions`, { method: 'POST' });
    if (x.state !== 'ok') throw new Error(x.message || 'AI drafts could not be generated.');
    setDrafts(x);
    toast('AI Copilot generated profile optimizations');
  });

  const isOpen = (x) => open[x.key] ?? (x.status === 'bad' || x.status === 'warn');
  const toggle = (x) => setOpen(o => ({ ...o, [x.key]: !isOpen(x) }));
  const [sel, setSel] = useState(null);
  const openParam = (x) => { setSel(x.key); setTab('checks'); setFilter('all'); };

  /* Sorted parameters: Critical Fixes first, then Improvements, then Good */
  const STATUS_ORDER = { bad: 0, warn: 1, ok: 2, unknown: 3 };

  const allParams = useMemo(() => {
    if (!d?.parameters) return [];
    return [...d.parameters].sort((a, b) => (STATUS_ORDER[a.status] ?? 3) - (STATUS_ORDER[b.status] ?? 3));
  }, [d]);

  const filteredParams = useMemo(() => {
    return allParams.filter(p => {
      if (filter === 'bad' && p.status !== 'bad') return false;
      if (filter === 'warn' && p.status !== 'warn') return false;
      if (filter === 'ok' && p.status !== 'ok') return false;
      if (filter === 'unknown' && ['bad', 'warn', 'ok'].includes(p.status)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return p.label.toLowerCase().includes(q) || p.summary.toLowerCase().includes(q);
      }
      return true;
    });
  }, [allParams, filter, search]);

  const current = filteredParams.find(p => p.key === sel) || filteredParams[0];
  const allOpen = filteredParams.length > 0 && filteredParams.every(isOpen);

  const toggleAll = () => {
    const targetState = !allOpen;
    setOpen(Object.fromEntries(allParams.map(x => [x.key, targetState])));
  };

  const urgentItems = useMemo(() => {
    return allParams.filter(p => p.status === 'bad' || p.status === 'warn').slice(0, 4);
  }, [allParams]);

  const band = d ? scoreBand(d.score) : scoreBand(null);
  const unreadN = allParams.filter(p => !['bad', 'warn', 'ok'].includes(p.status)).length;
  const COLORS = { bad: '#f43f5e', warn: '#f59e0b', ok: '#10b981', unknown: '#cbd5e1' };
  const STATUS_TEXT = { bad: 'Fix needed', warn: 'Can improve', ok: 'Passed', unknown: 'Not checked' };

  return (
    <div className="space-y-2.5">
      {/* ── Top Dashboard Control Header ── */}
      <div className="flex flex-col justify-between gap-2 rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200 md:flex-row md:items-center">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-18 font-extrabold text-slate-900 tracking-tight">GMB Audit Dashboard</h1>
            
          </div>
          <p className="text-12.5 text-slate-500 mt-0.5">
            {d ? `${d.parameters.length} checks on the Google Business Profile · read ${String(d.read_at || '').slice(0, 10)}` : 'Checking the Google Business Profile…'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            variant="ai"
            icon={Sparkles}
            busy={busy === 'ai'}
            onClick={write}
            disabled={!d}
          >
            Auto-optimize with AI
          </Button>
          <GmbDevLink business={b} toast={toast} onChanged={() => r.reload(true)} />
          <Button size="sm" variant="secondary" icon={Printer} busy={pdfBusy} disabled={!d} onClick={printReport} title="Download the whole audit as a PDF report: every check, problem, fix and suggestion">Download PDF</Button>
          <Button
            size="sm"
            variant="secondary"
            icon={RefreshCw}
            busy={busy === 'refresh' || r.loading}
            onClick={refresh}
          >
            Re-scan Profile
          </Button>
        </div>
      </div>

      <ErrorNote>{error}</ErrorNote>
      {!d && !r.error && <SkList rows={5} />}
      {r.error && <p className="text-13 text-red-600 bg-red-50 p-4 rounded-xl border border-red-200">{r.error.message}</p>}

      {d && (
        <div className="space-y-2.5">
          {/* Summary: score | status mix (click to filter) | what to fix first */}
          <div className="grid grid-cols-1 divide-y divide-slate-200 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 lg:grid-cols-[250px_minmax(0,1fr)_minmax(0,1.3fr)] lg:divide-x lg:divide-y-0">
            <div className="flex items-center gap-3 p-3.5">
              <ScoreRing score={d.score ?? 0} size={60} label="" />
              <div className="leading-tight">
                <div className="text-10.5 font-bold uppercase tracking-wider text-slate-400">Audit score</div>
                <div className="flex items-baseline gap-1"><span className={`text-26 font-black tabular-nums ${band.color}`}>{d.score ?? 0}</span><span className="text-12 text-slate-400">/ 100</span></div>
                <div className="mt-0.5 flex items-center gap-1.5"><Badge tone={band.tone}>{band.label}</Badge><span className="text-11.5 text-slate-500">{allParams.length} checks</span></div>
              </div>
            </div>
            <div className="p-3.5">
              <div className="mb-2 flex items-center justify-between"><span className="text-10.5 font-bold uppercase tracking-wider text-slate-400">Status</span>{filter !== 'all' && <button type="button" onClick={() => setFilter('all')} className="cursor-pointer text-11.5 font-semibold text-indigo-600 hover:underline">Show all</button>}</div>
              <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100">
                {[['bad', d.counts.bad, '#f43f5e'], ['warn', d.counts.warn, '#f59e0b'], ['ok', d.counts.ok, '#10b981'], ['unknown', unreadN, '#cbd5e1']].map(([k, n, c]) => n > 0 && <div key={k} title={`${n}`} style={{ width: `${(n / allParams.length) * 100}%`, background: c }} />)}
              </div>
              <div className={`mt-2.5 grid gap-2 ${unreadN > 0 ? 'grid-cols-4' : 'grid-cols-3'}`}>
                {[['bad', 'Fix needed', d.counts.bad, 'text-rose-600', 'bg-rose-500'], ['warn', 'Can improve', d.counts.warn, 'text-amber-600', 'bg-amber-500'], ['ok', 'Passed', d.counts.ok, 'text-emerald-600', 'bg-emerald-500'], ...(unreadN > 0 ? [['unknown', 'Not read', unreadN, 'text-slate-500', 'bg-slate-300']] : [])].map(([id, text, n, tc, dot]) => (
                  <button key={id} type="button" onClick={() => setFilter(filter === id ? 'all' : id)} className={`cursor-pointer rounded-lg px-2 py-1.5 text-left transition ${filter === id ? 'bg-slate-100 ring-1 ring-slate-300' : 'hover:bg-slate-50'}`}>
                    <div className={`text-20 font-black leading-none tabular-nums ${tc}`}>{n}</div>
                    <div className="mt-1 flex items-center gap-1.5 text-11.5 font-medium text-slate-600"><i className={`h-2 w-2 rounded-full ${dot}`} />{text}</div>
                  </button>))}
              </div>
            </div>
            <div className="p-3.5">
              <div className="mb-2 flex items-center gap-1.5 text-10.5 font-bold uppercase tracking-wider text-slate-400"><Target className="h-3.5 w-3.5 text-indigo-500" />Fix first</div>
              {urgentItems.length === 0 ? <p className="text-13 text-slate-500">Nothing urgent. Every check passes.</p> : (
                <ol className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {urgentItems.map((p, i) => (
                    <li key={p.key}><button type="button" onClick={() => document.getElementById(`audit-${p.key}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left ring-1 ring-slate-200 hover:bg-slate-50">
                      <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-10.5 font-bold text-white ${p.status === 'bad' ? 'bg-rose-500' : 'bg-amber-500'}`}>{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate text-12.5 font-semibold text-slate-800">{p.label}</span>
                      <span className="text-11.5 font-bold tabular-nums text-slate-500">{p.score != null ? Math.round(p.score) : '—'}</span>
                    </button></li>))}
                </ol>
              )}
            </div>
          </div>

          {/* The whole audit: every parameter, with each of its checks, two to a row */}
          {filteredParams.length === 0 ? <p className="py-6 text-center text-13 text-slate-500">No checks match.</p> : (
            <div className="grid grid-cols-1 items-start gap-2.5 xl:grid-cols-2">
              {[...filteredParams].sort((p, q) => (p.score ?? 101) - (q.score ?? 101)).map(x => <ParameterReport key={x.key} x={x} toast={toast} drafts={drafts} />)}
            </div>
          )}
        </div>
      )}

      {toastNode}
    </div>
  );
}
