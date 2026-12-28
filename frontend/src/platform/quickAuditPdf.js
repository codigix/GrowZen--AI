/**
 * The Quick Audit report as a real PDF (vector text, A4) in the software's own typeface (Barlow), drawn straight from the report the server built from the audit's own data.
 * Nothing is invented here: a figure the audit did not measure is printed as "Not measured".
 */
import { highlights } from './auditHighlights';
export const BRAND = { name: 'Codigix Infotech Pvt. Ltd.', tag: 'IT Solutions | AI | Automation | Digital Growth', site: 'www.codigixinfotech.com' };

const C = {
  ink: [15, 23, 42], text: [51, 65, 85], mute: [100, 116, 139], faint: [148, 163, 184], line: [226, 232, 240], soft: [241, 245, 249], pale: [248, 250, 252],
  blue: [37, 99, 235], navy: [30, 58, 138], green: [22, 163, 74], amber: [217, 119, 6], red: [220, 38, 38], white: [255, 255, 255],
};
const W = 210, H = 297, M = 16, CW = W - M * 2, TOP = 30, BOTTOM = H - 22;
const LH = 0.47; // line height in mm per point of font size

const tint = (c, k = 0.86) => c.map(v => Math.round(v + (255 - v) * k));
const scoreColor = (s) => (s == null ? C.faint : s >= 75 ? C.green : s >= 55 ? C.amber : C.red);
const verdict = (s) => (s == null ? 'Not scored' : s >= 90 ? 'Excellent' : s >= 75 ? 'Good' : s >= 55 ? 'Needs Improvement' : 'Poor');
const PRIO = { High: C.red, Medium: C.amber, Low: C.green };
const VITAL = { good: ['Good', C.green], needs_improvement: ['Needs Improvement', C.amber], poor: ['Poor', C.red] };
const num = (v, d = '—') => (v == null || v === '' ? d : String(v));
const when = (iso) => { try { return new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); } catch { return ''; } };
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const pathOf = (u) => { try { const x = new URL(u); return (x.pathname + x.search) || '/'; } catch { return String(u || ''); } };

const b64 = (buf) => { let s = ''; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
/** The software's typeface, fetched once from the app's own files. Returns null (the PDF then uses Helvetica) if it cannot be loaded. */
let fontCache = null;
export async function loadFonts() {
  if (fontCache) return fontCache;
  try {
    const [r, b] = await Promise.all([import('../assets/fonts/Barlow-Regular.ttf?url'), import('../assets/fonts/Barlow-Bold.ttf?url')]);
    const get = async (u) => b64(await (await fetch(u.default)).arrayBuffer());
    fontCache = { normal: await get(r), bold: await get(b) };
  } catch { fontCache = null; }
  return fontCache;
}

/** The bevisibe mark, as a data address for the PDF; null if it cannot be loaded (the pages then simply have no watermark). */
let logoCache;
export async function loadLogo() {
  if (logoCache !== undefined) return logoCache;
  try {
    const u = (await import('../assets/bevisibe-mark.png?url')).default;
    logoCache = `data:image/png;base64,${b64(await (await fetch(u)).arrayBuffer())}`;
  } catch { logoCache = null; }
  return logoCache;
}

/** `opts.rnd` is a project's R&D report (GET /businesses/{id}/rnd-report): with it the PDF becomes the full research document (overview, market, competitors, keywords, plan, KPIs).
 *  `opts.fonts` ({normal, bold}: base64 TTF) and `opts.trace` (an array that receives every text box, for layout checks) are for tests. */
export async function buildPdf(r, opts = {}) {
  const { jsPDF } = await import('jspdf'); // the PDF library is fetched only when a report is exported
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const fonts = opts.fonts === undefined ? await loadFonts() : opts.fonts;
  const logo = opts.logo === undefined ? await loadLogo() : opts.logo;
  let FAM = 'helvetica';
  if (fonts) {
    doc.addFileToVFS('Barlow-Regular.ttf', fonts.normal); doc.addFont('Barlow-Regular.ttf', 'Barlow', 'normal');
    doc.addFileToVFS('Barlow-Bold.ttf', fonts.bold); doc.addFont('Barlow-Bold.ttf', 'Barlow', 'bold');
    FAM = 'Barlow';
  }
  const rnd = opts.rnd || null;
  const merged = opts.merged || null; // the site audit and Page X-Ray merged by topic (GET /businesses/{id}/flow/website-health)
  const REPORT = rnd ? 'SEO R&D Audit & 90-Day Plan' : merged ? 'Website Audit & Page X-Ray Report' : 'Website Audit Report';
  let y = 0;
  let title = '';

  const fill = (c) => doc.setFillColor(...c);
  const ink = (c) => doc.setTextColor(...c);
  const stroke = (c, w = 0.3) => { doc.setDrawColor(...c); doc.setLineWidth(w); };
  const font = (size, bold = false) => { doc.setFont(FAM, bold ? 'bold' : 'normal'); doc.setFontSize(size); };
  const rr = (x, yy, w, h, rad, style) => doc.roundedRect(x, yy, w, h, rad, rad, style);
  const text = (s, x, yy, o = {}) => {
    const size = o.size || 10.5;
    font(size, o.bold); ink(o.color || C.text);
    const str = String(s ?? '');
    doc.text(str, x, yy, { align: o.align || 'left' });
    if (opts.trace) {
      const w = doc.getTextWidth(str);
      const x0 = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
      opts.trace.push({ page: doc.internal.getCurrentPageInfo().pageNumber, x0, x1: x0 + w, y0: yy - size * 0.3528 * 0.8, y1: yy + size * 0.3528 * 0.25, s: str });
    }
  };
  const wrap = (s, w, size = 10.5, bold = false) => { font(size, bold); return doc.splitTextToSize(String(s ?? ''), w); };
  const para = (s, x, w, o = {}) => {
    const size = o.size || 10.5;
    const lines = wrap(s, w, size, o.bold);
    lines.forEach((l, i) => text(l, x, y + i * size * LH, { ...o, size }));
    y += lines.length * size * LH;
  };
  const mark = (x, yy, size = 8) => { // the brand mark: a blue square with a white chevron
    fill(C.blue); rr(x, yy, size, size, 1.6, 'F');
    stroke(C.white, 0.8); doc.lines([[size * 0.26, size * 0.28], [-size * 0.26, size * 0.28]], x + size * 0.56, yy + size * 0.22);
  };

  /** The bevisibe mark, very faint, centred behind everything on the page (drawn first, so the content sits on top of it). */
  const watermark = () => {
    if (!logo) return;
    const size = 118;
    doc.saveGraphicsState();
    doc.setGState(new doc.GState({ opacity: 0.055 }));
    doc.addImage(logo, 'PNG', (W - size) / 2, (H - size) / 2 + 4, size, size, 'bevisibe-watermark');
    doc.restoreGraphicsState();
  };
  const header = () => {
    mark(M, 8.5, 9);
    text(BRAND.name, M + 12, 13.5, { size: 11, bold: true, color: C.ink });
    text(REPORT, W - M, 13.5, { size: 10, bold: true, color: C.mute, align: 'right' });
    stroke(C.line); doc.line(M, 21, W - M, 21);
  };
  const continued = () => { doc.addPage(); watermark(); header(); y = TOP - 2; text(`${title} (continued)`, M, y, { size: 11, bold: true, color: C.mute }); y += 9; };
  const newPage = (t, sub) => {
    doc.addPage(); title = t; watermark(); header();
    y = TOP + 3;
    text(t, M, y, { size: 22, bold: true, color: C.ink });
    if (sub) { y += 7; para(sub, M, CW, { size: 10.5, color: C.mute }); }
    y += 8;
  };
  const ensure = (h) => { if (y + h > BOTTOM) continued(); };
  /** Starts a section on the current page when `need` mm are free, otherwise on a new page: pages fill up instead of ending half empty. */
  const section = (t, sub, need) => {
    if (y + need > BOTTOM) { newPage(t, sub); return; }
    y += 9; title = t;
    fill(C.blue); rr(M, y - 6.2, 2.2, 8.4, 1, 'F');
    text(t, M + 6, y, { size: 18, bold: true, color: C.ink });
    if (sub) { y += 6.5; para(sub, M + 6, CW - 6, { size: 10.5, color: C.mute }); }
    y += 8;
  };
  const h2 = (s) => { ensure(18); text(s, M, y, { size: 13.5, bold: true, color: C.ink }); y += 2.6; stroke(C.line); doc.line(M, y, W - M, y); y += 7; };
  const pill = (s, cx, yy, color, w = 26) => { fill(tint(color)); rr(cx - w / 2, yy - 4.2, w, 6, 3, 'F'); text(s, cx, yy, { size: 8.5, bold: true, color, align: 'center' }); };
  const bar = (x, yy, w, score, h = 2.8) => { fill(C.soft); rr(x, yy, w, h, h / 2, 'F'); if (score != null && score > 0) { fill(scoreColor(score)); rr(x, yy, Math.max(h, w * score / 100), h, h / 2, 'F'); } };
  const ring = (cx, cy, rad, score, big = 24) => {
    stroke(C.soft, 3.4); doc.circle(cx, cy, rad, 'S');
    if (score != null && score > 0) {
      stroke(scoreColor(score), 3.4);
      const steps = Math.max(2, Math.round(score * 1.6)); const a0 = -Math.PI / 2;
      for (let i = 0; i < steps; i++) {
        const t0 = a0 + (i / steps) * 2 * Math.PI * score / 100, t1 = a0 + ((i + 1) / steps) * 2 * Math.PI * score / 100;
        doc.line(cx + rad * Math.cos(t0), cy + rad * Math.sin(t0), cx + rad * Math.cos(t1), cy + rad * Math.sin(t1));
      }
    }
    text(score == null ? '—' : score, cx, cy + big * 0.13, { size: big, bold: true, color: C.ink, align: 'center' });
    text('/100', cx, cy + big * 0.13 + 5.6, { size: 9, color: C.mute, align: 'center' });
  };
  /** A big number with its label: tiles sit in a row, `n` to a row. */
  const tiles = (items, h = 27) => {
    ensure(h + 4);
    const n = items.length, gap = 4, w = (CW - gap * (n - 1)) / n;
    items.forEach(([label, value, sub, color], i) => {
      const x = M + i * (w + gap);
      fill(C.pale); stroke(C.line, 0.25); rr(x, y, w, h, 2.2, 'FD');
      fill(color || C.blue); rr(x, y, w, 1.6, 0.8, 'F');
      text(label, x + w / 2, y + 8, { size: 9.5, color: C.mute, align: 'center' });
      text(value, x + w / 2, y + 17.5, { size: 20, bold: true, color: color || C.ink, align: 'center' });
      if (sub) text(sub, x + w / 2, y + 23.2, { size: 8.5, color: C.faint, align: 'center' });
    });
    y += h + 7;
  };
  /** A score ring beside a coloured verdict box with a short explanation. */
  const verdictBox = (score, headline, body) => {
    ensure(42);
    ring(M + 20, y + 19, 16, score, 24);
    fill(tint(scoreColor(score), 0.88)); rr(M + 46, y + 2, CW - 46, 34, 2.5, 'F');
    fill(scoreColor(score)); rr(M + 46, y + 2, 1.8, 34, 0.9, 'F');
    text(headline, M + 53, y + 12, { size: 15, bold: true, color: scoreColor(score) });
    const lines = wrap(body, CW - 62, 10.5);
    lines.slice(0, 3).forEach((l, i) => text(l, M + 53, y + 19.5 + i * 5, { size: 10.5, color: C.text }));
    y += 44;
  };
  const bullets = (items) => {
    items.forEach(([ok, s]) => {
      const lines = wrap(s, CW - 10, 10.5);
      ensure(lines.length * 5 + 3);
      fill(ok === true ? C.green : ok === false ? C.amber : C.faint); doc.circle(M + 2, y - 1.2, 1.4, 'F');
      lines.forEach((l, i) => text(l, M + 7, y + i * 5, { size: 10.5, color: C.text }));
      y += lines.length * 5 + 2.4;
    });
    y += 3;
  };
  /** cols: [{label, w (mm), align}], rows: arrays of cell strings or {pill, color}. Wrapped text grows the row; the header repeats on every page. */
  const table = (cols, rows) => {
    const PAD = 3;
    const head = () => {
      fill(C.soft); rr(M, y - 5.6, CW, 9, 1.5, 'F');
      let x = M;
      cols.forEach(c => { text(c.label, c.align === 'center' ? x + c.w / 2 : x + PAD, y, { size: 9.5, bold: true, color: C.ink, align: c.align === 'center' ? 'center' : 'left' }); x += c.w; });
      y += 8;
    };
    ensure(26); head();
    rows.forEach((row, ri) => {
      const cells = row.map((c) => (c && typeof c === 'object' ? c : { t: c })).map((c, i) => ({ ...c, lines: c.pill ? [c.pill] : wrap(c.t ?? '', cols[i].w - PAD * 2, 10) }));
      const rh = Math.max(9, Math.max(...cells.map(c => c.lines.length)) * 4.7 + 4);
      if (y - 5 + rh > BOTTOM) { continued(); head(); }
      if (ri % 2 === 1) { fill(C.pale); doc.rect(M, y - 5, CW, rh, 'F'); }
      let x = M;
      cells.forEach((c, i) => {
        const cx = cols[i].align === 'center' ? x + cols[i].w / 2 : x + PAD;
        if (c.pill) pill(c.pill, x + cols[i].w / 2, y + 0.4, c.color || C.mute, Math.min(cols[i].w - 6, 38));
        else c.lines.forEach((l, k) => text(l, cx, y + 0.4 + k * 4.7, { size: 10, color: c.color || C.text, bold: c.bold, align: cols[i].align === 'center' ? 'center' : 'left' }));
        x += cols[i].w;
      });
      stroke(C.line, 0.15); doc.line(M, y - 5 + rh, W - M, y - 5 + rh);
      y += rh;
    });
    y += 6;
  };

  const perf = r.performance || {};
  const dev = perf[perf.primary] || null;
  const cat = Object.fromEntries((r.categories || []).map(c => [c.key, c]));
  const facts = r.technical?.facts || {};
  const content = r.onpage?.content || {};
  const issues = r.technical?.issues || [];
  const pc = (v) => (v == null ? 'not measured' : `${v}% of pages`);

  // ── 1. Cover
  fill(C.pale); doc.rect(0, 0, W, H, 'F');
  watermark();
  fill(C.blue); doc.triangle(W, 0, W - 70, 0, W, 88, 'F'); fill(C.navy); doc.triangle(W, 0, W - 34, 0, W, 43, 'F');
  mark(M, 20, 15);
  text(BRAND.name, M + 20, 28, { size: 16, bold: true, color: C.ink });
  text(BRAND.tag, M + 20, 34.5, { size: 10, color: C.mute });
  text(rnd ? 'SEO Research' : 'Website', M, 108, { size: 46, bold: true, color: C.ink });
  text(rnd ? '& 90-Day Plan' : 'Audit Report', M, 127, { size: 46, bold: true, color: C.blue });
  y = 141; para(rnd ? `Website audit, market and competitor research, keyword strategy and a 90-day action plan for ${rnd.project.name}` : 'Comprehensive Website Analysis, Findings and Strategic Recommendations', M, 130, { size: 15, color: C.text });
  ring(M + 26, 192, 20, r.health, 30);
  text(verdict(r.health), M + 58, 188, { size: 22, bold: true, color: scoreColor(r.health) });
  text('Overall website health', M + 58, 196, { size: 12, color: C.mute });
  stroke(C.line); doc.line(M, 252, W - M, 252);
  text('WEBSITE', M, 262, { size: 9, bold: true, color: C.faint }); text(clip(r.host || r.target, 34), M, 270, { size: 14, bold: true, color: C.ink });
  text('AUDIT DATE', W - M, 262, { size: 9, bold: true, color: C.faint, align: 'right' }); text(when(r.finished_at), W - M, 270, { size: 14, bold: true, color: C.ink, align: 'right' });
  text(`${r.crawled} page${r.crawled === 1 ? '' : 's'} checked`, W / 2, 270, { size: 11, color: C.mute, align: 'center' });

  // ── 2. Executive summary
  newPage('Executive Summary', rnd
    ? `This report combines the details held for ${rnd.project.name} with a live audit of ${r.host}, its market, saved competitors and keywords. It lists what was found, how serious it is, and a 90-day plan to fix it. Figures come from the audit, the saved project data and the authority service; anything that could not be measured is listed at the end.`
    : 'A complete audit of the website: technical health, SEO, content, speed, user experience and AI search readiness. It lists what was found and how serious it is. Every figure comes from this audit’s own page checks and speed tests.');
  h2('Overall Website Health');
  verdictBox(r.health, verdict(r.health),
    `${r.errors} problem${r.errors === 1 ? '' : 's'} to fix now and ${r.warnings} to improve across ${r.crawled} page${r.crawled === 1 ? '' : 's'}.${r.previous?.health != null ? ` The previous audit scored ${r.previous.health}.` : ''}`);
  h2('Audit Score by Category');
  (r.categories || []).forEach(c => {
    ensure(12);
    fill(C.pale); rr(M, y - 6, CW, 11, 2, 'F');
    text(c.label, M + 4, y + 0.6, { size: 11.5, bold: true, color: C.ink });
    bar(M + 62, y - 1.6, CW - 94, c.score, 3);
    text(c.score == null ? 'Not measured' : `${c.score}/100`, W - M - 4, y + 0.6, { size: 11.5, bold: true, color: c.score == null ? C.faint : scoreColor(c.score), align: 'right' });
    y += 13;
  });
  y += 2;
  h2('At a Glance');
  tiles([['Problems to fix', r.errors, null, C.red], ['To improve', r.warnings, null, C.amber], ['Pages checked', r.crawled, null, C.blue], ['Missing pages', facts.missing || 0, null, (facts.missing || 0) ? C.red : C.green]]);
  if ((r.trend || []).length > 1) {
    h2('Health Over Time');
    table([{ label: 'Audit date', w: 62 }, { label: 'Health', w: 40, align: 'center' }, { label: 'Errors', w: 40, align: 'center' }, { label: 'Warnings', w: 40, align: 'center' }],
      r.trend.slice(-6).reverse().map(t => [t.date || '—', num(t.health), num(t.errors), num(t.warnings)]));
  }


  // ── Problems and strengths, side by side in plain words
  { const hl = highlights(r);
    section('Problems and Strengths', 'What is wrong and what is working, from the same checks as the rest of this report.', 90);
    h2(`Problems found (${hl.problems.length})`);
    if (hl.problems.length) table([{ label: 'Problem', w: 122 }, { label: 'Pages', w: 20, align: 'center' }, { label: 'Priority', w: 40, align: 'center' }],
      hl.problems.slice(0, 14).map(p => [clip(p.label, 90), p.pages ? num(p.pages) : '—', { pill: p.priority, color: PRIO[p.priority] || C.mute }]));
    else bullets([[true, 'No problems were found on the pages that were checked.']]);
    if (hl.problems.length > 14) bullets([[null, `${hl.problems.length - 14} more are listed in the Technical SEO section.`]]);
    h2(`What is working (${hl.wins.length})`);
    bullets(hl.wins.length ? hl.wins.slice(0, 16).map(w => [true, w]) : [[null, 'Nothing stands out yet.']]);
  }

  // ── Page X-Ray and the site audit, merged by topic: each problem once, what both tools found, and what passes
  if (merged && (merged.topics || []).length) {
    const topics = merged.topics;
    const need = topics.filter(t => t.status !== 'ok');
    const ST = { fail: ['Needs fixing', C.red], warn: ['Check', C.amber], ok: ['Fine', C.green] };
    const failedPage = topics.flatMap(t => (t.page || []).filter(x => !x.passed));
    const passedPage = topics.flatMap(t => (t.page || []).filter(x => x.passed));
    section('Site Audit and Page X-Ray: Merged Findings', `The whole-site audit and the homepage X-Ray read together, one line per topic. ${need.length} of ${topics.length} topics need attention. A problem found by both tools is listed once.`, 90);
    tiles([['Topics checked', topics.length, null, C.blue], ['Need attention', need.length, null, need.length ? C.red : C.green], ['Homepage checks passed', passedPage.length, `of ${passedPage.length + failedPage.length}`, C.green], ['Homepage checks failed', failedPage.length, null, failedPage.length ? C.red : C.green]]);
    h2('Findings by Topic');
    table([{ label: 'Topic', w: 40 }, { label: 'Status', w: 32, align: 'center' }, { label: 'What was found', w: 110 }],
      topics.slice().sort((a, b) => ({ fail: 0, warn: 1, ok: 2 }[a.status] ?? 3) - ({ fail: 0, warn: 1, ok: 2 }[b.status] ?? 3)).map(t => {
        const site = (t.site || []).map(x => `${x.title}${x.count > 1 ? ` (${x.count})` : ''}`);
        const pg = (t.page || []).filter(x => !x.passed).map(x => x.label);
        const found = [site.length ? `Whole site found: ${site.join('; ')}` : '', pg.length ? `Homepage checks failed: ${pg.join('; ')}` : ''].filter(Boolean).join('. ') || 'No problem found by either tool.';
        const [lab, colr] = ST[t.status] || ST.ok;
        return [{ t: t.label, bold: true }, { pill: lab, color: colr }, clip(found, 260)];
      }));
    h2(`What passes on the homepage (${passedPage.length})`);
    bullets(passedPage.length ? passedPage.slice(0, 24).map(x => [true, x.label]) : [[null, 'No homepage check passed, or Page X-Ray has not read the homepage yet.']]);
    if (!merged.xray?.has) bullets([[null, 'Page X-Ray has not checked the homepage yet, so only the site audit is shown.']]);
  }

  if (rnd) {
    const pj = rnd.project, mk = rnd.market, kwd = rnd.keywords, comps = rnd.competitors || [];
    const siteAu = r.offpage?.authority;
    // ── Project overview
    section('Project Overview', 'The business and the market this plan is written for.', 90);
    const rowsOf = (list) => list.filter(([, v]) => v != null && String(v).trim() !== '').map(([k, v]) => [k, clip(v, 230)]);
    table([{ label: 'Particular', w: 62 }, { label: 'Details', w: 120 }], rowsOf([
      ['Project name', pj.name], ['Website', pj.website], ['Business category', mk.category], ['Target country', `${mk.country} (${mk.code})`],
      ['City / area', [mk.city, mk.area].filter(Boolean).join(', ')], ['Service area', mk.service_area], ['Languages', mk.languages.join(', ')],
      ['Target audience', mk.audience], ['Services', (pj.services || []).join(', ')], ['Products', (pj.products || []).join(', ')],
      ['Campaign period', `${pj.duration_days} days (12 weeks)`], ['Audit date', when(r.finished_at)],
    ]));
    if ((mk.listing_sites || []).length) {
      h2(`Local Listing Sites That Matter in ${mk.country}`);
      table([{ label: 'Site', w: 70 }, { label: 'Address', w: 112 }], mk.listing_sites.map(s => [s.name, s.domain]));
    }

    // ── Competitor analysis
    section('Competitor Analysis', 'The competitors saved for this project, compared with the audited website. Authority figures appear only where the authority service has them.', 90);
    const me = siteAu ? { da: siteAu.da, rd: siteAu.rd, rk: siteAu.rk } : null;
    const rowsC = [[`${r.host} (this site)`, [mk.city, mk.country].filter(Boolean).join(', '), '—', me ? num(me.da) : '—', me ? num(me.rd) : '—', me ? num(me.rk) : '—']]
      .concat(comps.map(c => [c.name, clip(c.address || '—', 40), c.rating != null ? `${c.rating}${c.reviews ? ` (${c.reviews})` : ''}` : '—', num(c.da), num(c.referring_domains), num(c.ranking_keywords)]));
    table([{ label: 'Business', w: 48 }, { label: 'Location', w: 42 }, { label: 'Rating', w: 24, align: 'center' }, { label: 'DA', w: 16, align: 'center' }, { label: 'Ref. domains', w: 26, align: 'center' }, { label: 'Keywords', w: 26, align: 'center' }], rowsC);
    if (!comps.length) bullets([[null, 'No competitors are saved for this project yet. Use Competitor Finder, then download this report again.']]);
    else bullets([[null, `${comps.filter(c => c.da == null).length} of ${comps.length} competitors have no authority figure yet: the figures appear after the authority service has checked their domains.`]]);

    // ── Competitor website review: facts measured by crawling each competitor's site
    const rv = (rnd.reviews || []).filter(x => x.reachable);
    if ((rnd.reviews || []).length) {
      h2('Competitor Website Review');
      table([{ label: 'Competitor', w: 38 }, { label: 'Languages', w: 24 }, { label: 'FAQ', w: 14, align: 'center' }, { label: 'Schema', w: 32 }, { label: 'Pages in sitemap', w: 24, align: 'center' }, { label: 'Contact', w: 14, align: 'center' }],
        rnd.reviews.map(x => x.reachable ? [clip(x.name, 28), (x.languages || []).join(', ') || 'Not stated', x.faq_pages ? 'Yes' : 'No', clip((x.schema_types || []).join(', ') || 'None', 26), num(x.sitemap_pages), x.contact_shown ? 'Yes' : 'No'] : [clip(x.name, 28), 'Site could not be reached', '—', '—', '—', '—']));
      bullets([[null, `Measured by crawling up to 6 pages of each competitor site. ${rv.length} of ${rnd.reviews.length} could be reached.`]]);
    }

    // ── Priority categories and content calendar
    const own = rnd.own_site || { categories: [], services_without_page: [] };
    section('Priority Categories & Content Calendar', 'Categories read from the structure of this website, and the content still to be written.', 90);
    if (own.categories.length) table([{ label: 'Category', w: 70 }, { label: 'Path', w: 72 }, { label: 'Pages', w: 40, align: 'center' }], own.categories.map(c => [c.name, c.path, c.pages]));
    else bullets([[null, 'No category structure was found in the crawled pages or the sitemap.']]);
    if ((rnd.calendar || []).length) {
      h2('Content To Write');
      table([{ label: 'Topic', w: 82 }, { label: 'Why it is on the list', w: 100 }], rnd.calendar.map(c => [clip(c.topic, 60), clip(c.why, 70)]));
    } else bullets([[null, 'No content gaps were found from the saved keywords, services and competitor topics.']]);

    // ── Keyword research and mapping
    section('Keyword Research & Target Mapping', 'The keywords saved for this project, grouped, with their intent and the page each one is meant for.', 90);
    tiles([['Keywords saved', kwd.total, null, C.blue], ['With search volume', kwd.with_volume, null, C.blue], ['Mapped to a page', kwd.mapped, null, kwd.mapped === kwd.total && kwd.total ? C.green : C.amber], ['Ranking now', kwd.ranking, null, C.blue]]);
    if (!kwd.total) bullets([[false, 'No keywords are saved for this project yet. Build the keyword pool in Keyword Magic Tool, then download this report again.']]);
    kwd.groups.forEach(g => {
      h2(`${g.name} (${g.count})`);
      table([{ label: 'Keyword', w: 60 }, { label: 'Intent', w: 24 }, { label: 'Volume', w: 22, align: 'center' }, { label: 'Difficulty', w: 22, align: 'center' }, { label: 'Rank', w: 16, align: 'center' }, { label: 'Target page', w: 38 }],
        g.keywords.slice(0, 15).map(k => [clip(k.keyword, 42), k.intent || '—', num(k.volume), num(k.difficulty), num(k.rank), k.target_url ? clip(pathOf(k.target_url), 24) : 'Not mapped']));
    });
    if (kwd.total) {
      h2('Keyword Implementation Rules');
      bullets([[null, 'Assign one primary keyword and several relevant secondary keywords to each target page.'], [null, 'Avoid creating several pages that compete for the same search intent.'],
        [null, 'Check demand and difficulty before investing in a page, and review real Search Console queries once they exist.'], [null, 'Expand the pool only when there is a clear page or content purpose.']]);
    }
  }

  // ── 3. Performance
  section('Website Performance Analysis', 'How fast the site loads and how stable and responsive it feels, measured with Google Lighthouse on mobile and desktop, plus how quickly the crawled pages answered.', 80);
  tiles([['Mobile score', perf.mobile ? num(perf.mobile.scores.performance) : '—', '/100', scoreColor(perf.mobile?.scores?.performance)],
    ['Desktop score', perf.desktop ? num(perf.desktop.scores.performance) : '—', '/100', scoreColor(perf.desktop?.scores?.performance)],
    ['Largest content', num(dev?.metrics?.lcp), 'LCP', C.blue],
    ['Server response', facts.response_ms != null ? `${facts.response_ms} ms` : '—', 'average', C.blue]]);
  if (dev) {
    h2(`Core Web Vitals (${perf.primary})`);
    table([{ label: 'Metric', w: 74 }, { label: 'Result', w: 26, align: 'center' }, { label: 'Recommended', w: 34, align: 'center' }, { label: 'Status', w: 48, align: 'center' }],
      dev.vitals.map(v => [`${v.name}  ${v.label}`, num(v.value), v.target, v.status ? { pill: VITAL[v.status][0], color: VITAL[v.status][1] } : 'Not measured']));
    if (perf.mobile && perf.desktop) {
      h2('Mobile and Desktop Scores');
      table([{ label: 'Lighthouse category', w: 76 }, { label: 'Mobile', w: 53, align: 'center' }, { label: 'Desktop', w: 53, align: 'center' }],
        [['Performance', 'performance'], ['Accessibility', 'accessibility'], ['Best practices', 'best_practices'], ['SEO', 'seo']].map(([l, k]) => [l, num(perf.mobile.scores[k]), num(perf.desktop.scores[k])]));
    }
    h2('Performance Insights');
    const ins = [];
    const lcp = dev.vitals.find(v => v.key === 'lcp');
    if (lcp?.value) ins.push([lcp.status === 'good', `The main content appears in ${lcp.value} on ${perf.primary} (target ${lcp.target}).`]);
    const tbt = dev.vitals.find(v => v.key === 'tbt');
    if (tbt?.value) ins.push([tbt.status === 'good', `Total blocking time is ${tbt.value}: ${tbt.status === 'good' ? 'pages respond quickly to taps and clicks.' : 'scripts delay how fast pages react.'}`]);
    const cls = dev.vitals.find(v => v.key === 'cls');
    if (cls?.value) ins.push([cls.status === 'good', `Layout shift is ${cls.value}: ${cls.status === 'good' ? 'the layout stays steady while loading.' : 'content moves around while the page loads.'}`]);
    (dev.opportunities || []).slice(0, 4).forEach(o => ins.push([false, `${o.title}${o.savings_ms ? ` (could save about ${(o.savings_ms / 1000).toFixed(1)} s)` : ''}.`]));
    bullets(ins.length ? ins : [[null, 'No performance insights were returned for this audit.']]);
  } else {
    h2('Core Web Vitals');
    bullets([[null, 'Speed was not measured for this audit: the Lighthouse test could not be completed for this site.']]);
  }

  // ── 4. Technical SEO
  section('Technical SEO Audit', 'The technical setup of the site: how search engines crawl and index it, and the problems found, most serious first.', 80);
  verdictBox(cat.technical?.score, `Technical health: ${verdict(cat.technical?.score)}`,
    `${facts.status?.ok ?? 0} of ${facts.pages} pages answered normally; ${facts.missing || 0} address${facts.missing === 1 ? '' : 'es'} returned an error and ${facts.noindex || 0} page${facts.noindex === 1 ? ' is' : 's are'} blocked from indexing.`);
  h2('Key Technical Findings');
  if (issues.length) {
    table([{ label: 'Issue', w: 110 }, { label: 'Pages', w: 28, align: 'center' }, { label: 'Priority', w: 44, align: 'center' }],
      issues.map(i => [{ t: clip(i.title, 120) }, num(i.pages), { pill: i.priority, color: PRIO[i.priority] }]));
  } else bullets([[true, 'No problems were found on the pages that were checked.']]);
  h2('Crawling and Security');
  table([{ label: 'Check', w: 108 }, { label: 'Result', w: 74, align: 'center' }], [
    ['HTTPS on every page', facts.https ? { pill: 'Yes', color: C.green } : { pill: 'No', color: C.red }],
    ['XML sitemap', facts.sitemap ? { pill: `Found (${facts.sitemap_pages} URLs)`, color: C.green } : { pill: 'Not found', color: C.amber }],
    ['robots.txt', !facts.robots ? { pill: 'Not found', color: C.amber } : facts.robots_blocks_all ? { pill: 'Blocks everything', color: C.red } : { pill: 'Allows crawling', color: C.green }],
    ['Pages with a canonical tag', `${facts.with_canonical} of ${facts.pages}`],
    ['Pages missing a mobile viewport tag', num(facts.no_viewport, '0')],
    ['Redirecting pages', num(facts.status?.redirect, '0')],
  ]);
  if ((r.missing_pages || []).length) {
    h2('Missing Pages (not counted as pages of the site)');
    table([{ label: 'Address', w: 100 }, { label: 'Where it was found', w: 82 }], r.missing_pages.slice(0, 25).map(m => [clip(pathOf(m.url), 60), `${m.found} (error ${m.status})`]));
  }

  // ── 5. On-page
  section('On-Page SEO Audit', 'The titles, descriptions, headings, images and content of the pages that were crawled.', 80);
  verdictBox(cat.onpage?.score, `On-page score: ${verdict(cat.onpage?.score)}`,
    `Average page length is ${num(content.avg_words)} words. ${content.thin || 0} page${content.thin === 1 ? ' is' : 's are'} thin (under 300 words).`);
  h2('On-Page Highlights');
  bullets([
    [content.with_title === 100, `Title tag present: ${pc(content.with_title)}; length within 25–60 characters: ${pc(content.title_ok)}.`],
    [content.with_meta === 100, `Meta description present: ${pc(content.with_meta)}; length within 70–160 characters: ${pc(content.meta_ok)}.`],
    [content.one_h1 === 100, `Exactly one H1 heading: ${pc(content.one_h1)}.`],
    [content.alt_ok == null ? null : content.alt_ok === 100, content.alt_ok == null ? 'No images were found on the crawled pages.' : `${facts.images_missing_alt} of ${facts.images} images are missing alt text.`],
    [!content.duplicate_titles, `${content.duplicate_titles || 0} pages share a duplicate title and ${content.duplicate_meta || 0} share a duplicate meta description.`],
  ]);
  h2('Pages That Need Work');
  const fix = r.onpage?.pages_to_fix || [];
  if (fix.length) table([{ label: 'Page', w: 70 }, { label: 'Words', w: 20, align: 'center' }, { label: 'Problems', w: 92 }],
    fix.map(p => [clip(pathOf(p.url), 44), num(p.words), p.items.join('; ')]));
  else bullets([[true, 'No page has problems that need work.']]);

  // ── 6. Off-page
  section('Off-Page & Authority Analysis', 'How strong the domain is outside its own pages, and how well its pages are connected inside.', 75);
  const au = r.offpage?.authority;
  const lk = r.offpage?.linking || {};
  const big = (v) => (v == null ? '—' : Number(v).toLocaleString('en-US'));
  tiles([['Domain authority', au ? num(au.da) : '—', au ? '/100' : 'not measured', au ? scoreColor(au.da) : C.faint], ['Page authority', au ? num(au.pa) : '—', au ? '/100' : 'not measured', C.blue],
    ['Referring domains', au ? big(au.rd) : '—', au ? 'sites linking here' : 'not measured', C.blue], ['Ranking keywords', au ? big(au.rk) : '—', au ? 'in Google' : 'not measured', C.blue]]);
  h2('Internal Linking');
  table([{ label: 'Measure', w: 112 }, { label: 'Value', w: 70, align: 'center' }], [
    ['Average internal links per page', num(lk.avg_internal_links)], ['Average inbound links per page', num(lk.avg_inbound)],
    ['Pages with no inbound internal link', num(lk.orphans, '0')], ['Deepest page (clicks from the homepage)', num(lk.max_depth)], ['Pages deeper than 3 clicks', num(lk.deep, '0')],
  ]);
  h2('Key Takeaways');
  bullets([
    [au ? au.da >= 30 : null, au ? `Domain authority is ${au.da}/100${au.spam != null ? ` with a ${au.spam}% spam score` : ''}.` : 'Domain authority was not available for this site, so no authority score is shown.'],
    [au && au.rd != null ? au.rd >= 50 : null, au && au.rd != null ? `${big(au.rd)} websites link to this domain${au.rk != null ? ` and it ranks for ${big(au.rk)} keywords` : ''}.` : 'Referring domains were not available for this site.'],
    [!lk.orphans, lk.orphans ? `${lk.orphans} page${lk.orphans === 1 ? ' has' : 's have'} no inbound internal link, so search engines may not find ${lk.orphans === 1 ? 'it' : 'them'}.` : 'Every crawled page is linked from another page.'],
  ]);

  // ── 7. AI & structured data
  section('AI Search & Structured Data', 'How well search engines and AI answer engines can read, understand and quote the site.', 80);
  const ai = r.ai || {};
  verdictBox(ai.score, `AI search readiness: ${verdict(ai.score)}`,
    `${ai.with_schema} of ${ai.pages} pages carry structured data. Clear titles, descriptions, headings, canonical tags and open crawling help answer engines quote the site.`);
  h2('Readiness Signals');
  bullets([
    [ai.robots && !ai.robots_blocks_all, !ai.robots ? 'No robots.txt file was found.' : ai.robots_blocks_all ? 'robots.txt blocks all crawlers, including AI crawlers.' : 'robots.txt allows crawling.'],
    [ai.sitemap, ai.sitemap ? 'An XML sitemap is published.' : 'No XML sitemap was found.'],
    [ai.https, ai.https ? 'The site is served over HTTPS.' : 'The site is not fully served over HTTPS.'],
    [ai.with_schema === ai.pages && ai.pages > 0, `Structured data on ${ai.with_schema} of ${ai.pages} pages.`],
    [ai.with_canonical === ai.pages && ai.pages > 0, `Canonical tag on ${ai.with_canonical} of ${ai.pages} pages.`],
    [ai.llms_txt == null ? null : ai.llms_txt, ai.llms_txt == null ? 'llms.txt was not checked.' : ai.llms_txt ? 'An llms.txt file is published for AI assistants.' : 'No llms.txt file was found for AI assistants.'],
    [!(ai.ai_bots_blocked || []).length, (ai.ai_bots_blocked || []).length ? `robots.txt blocks these AI crawlers: ${ai.ai_bots_blocked.join(', ')}.` : 'No AI crawler is blocked in robots.txt.'],
    [ai.faq_pages > 0, `${ai.faq_pages} of ${ai.pages} pages have a question-style heading.`],
  ]);
  h2('Structured Data Found');
  if ((ai.schema_types || []).length) table([{ label: 'Schema type', w: 122 }, { label: 'Pages', w: 60, align: 'center' }], ai.schema_types.map(s => [s.type, s.pages]));
  else bullets([[false, 'No structured data (schema.org markup) was found on the crawled pages.']]);
  if ((r.not_measured || []).length) {
    h2('Not Part of This Audit');
    bullets(r.not_measured.map(s => [null, `${s}: not measured by a quick audit.`]));
  }

  // ── 8. The full checklist: every check of the twenty categories, then the home page's headings and share tags
  const cl = r.checklist;
  if (cl && (cl.categories || []).length) {
    const GR = (s) => (s == null ? ['—', C.faint] : s >= 90 ? ['Good', C.green] : s >= 50 ? ['Needs work', C.amber] : ['Poor', C.red]);
    section('Audit Checklist', `${cl.checks} checks in ${cl.categories.length} categories, run on ${cl.pages} page${cl.pages === 1 ? '' : 's'}. A check that could not be made is shown as not measured, never as a pass.`, 90);
    tiles([['Failed', cl.totals.fail, null, cl.totals.fail ? C.red : C.green], ['Warnings', cl.totals.warn, null, cl.totals.warn ? C.amber : C.green], ['Passed', cl.totals.ok, null, C.green], ['Not measured', cl.totals.na, null, C.faint]]);
    h2('Audit Category Summary');
    table([{ label: 'Category', w: 62 }, { label: 'Score', w: 26, align: 'center' }, { label: 'Grade', w: 36, align: 'center' }, { label: 'Fail', w: 18, align: 'center' }, { label: 'Warn', w: 18, align: 'center' }, { label: 'Pass', w: 22, align: 'center' }],
      cl.categories.map(c => { const [g, col] = GR(c.score); return [{ t: c.label, bold: true }, c.score == null ? '—' : `${c.score}/100`, { pill: g, color: col }, num(c.counts.fail), num(c.counts.warn), num(c.counts.ok)]; }));
    newPage('Detailed Audit Results', 'Every failed or warning check with what to do, then the names of the checks that passed and those that could not be measured.');
    cl.categories.forEach(c => {
      ensure(30);
      h2(`${c.label}: ${c.score == null ? 'not scored' : `${c.score}/100`} (${c.counts.fail + c.counts.warn + c.counts.ok + c.counts.na} checks)`);
      if (c.problems.length) {
        table([{ label: 'Status', w: 22, align: 'center' }, { label: 'Check', w: 54 }, { label: 'What was found and how to fix it', w: 106 }],
          c.problems.map(k => [{ pill: k.status === 'fail' ? 'FAIL' : 'WARN', color: k.status === 'fail' ? C.red : C.amber },
            { t: `${k.name}${k.gain > 0 ? `\n+${k.gain} points if fixed` : '\nNot in the score'}`, bold: true },
            clip([k.total === 1 ? k.label : `${k.failing} of ${k.total} pages ${k.label}`, k.fix ? `Fix: ${k.fix}` : '', k.target ? `Target: ${k.target}` : '', k.total > 1 && (k.pages || []).length ? `Pages: ${k.pages.map(pathOf).join(', ')}${k.failing > k.pages.length ? ` and ${k.failing - k.pages.length} more` : ''}` : ''].filter(Boolean).join('  '), 420)]));
      }
      if (c.passed.length) para(`Passed (${c.passed.length}): ${c.passed.join(', ')}`, M, CW, { size: 9, color: C.mute });
      if (c.not_measured.length) { y += 1.5; para(`Not measured (${c.not_measured.length}): ${c.not_measured.map(n => n.name).join(', ')}`, M, CW, { size: 9, color: C.faint }); }
      y += 4;
    });
  }
  if (r.home?.headings) {
    section('Heading Structure', `The headings of ${pathOf(r.home.url)}, level by level.`, 60);
    for (let lv = 1; lv <= 6; lv++) {
      const hs = r.home.headings[`h${lv}`] || [];
      if (!hs.length) continue;
      h2(`H${lv} (${hs.length})`);
      bullets(hs.map(t => [null, t]));
    }
  }
  const tags = Object.entries(r.home?.social_tags || {});
  if (tags.length) {
    section('Social Media Tags', 'The Open Graph and X / Twitter tags of the home page, as read from its HTML.', 60);
    table([{ label: 'Property', w: 52 }, { label: 'Value', w: 130 }], tags.map(([k, v]) => [{ t: k, bold: true }, clip(v || '—', 300)]));
  }

  // (no action plan in the quick audit: it reports findings only)
  if (!rnd && (r.not_measured || []).length) { section('Not Measured', 'Not part of a quick audit.', 50); bullets(r.not_measured.map(x => [null, x])); }

  if (rnd) {
    const mk = rnd.market;
    // ── Language and regional SEO
    section('Language & Regional SEO', `How the site serves the languages and the market of ${mk.country}.`, 75);
    bullets([
      [null, `Target market: ${mk.country}${mk.city ? `, ${mk.city}` : ''}. Languages: ${mk.languages.join(', ')}.`],
      [mk.rtl ? false : null, mk.rtl ? 'A right-to-left language is targeted: check the layout, mobile usability and enquiry paths in that language.' : 'No right-to-left language is targeted.'],
      [mk.languages.length > 1 ? false : null, mk.languages.length > 1 ? 'More than one language is targeted: use a separate address per language, canonical tags and hreflang, and keep each version professionally translated.' : 'One language is targeted: add other languages only where customers search in them.'],
      [null, 'Write for real customer language and product terms, not a word-for-word translation of every keyword.'],
    ]);

    // ── Local SEO
    section('Local SEO Strategy', 'Keeping the business details correct and consistent wherever customers look for it.', 80);
    table([{ label: 'Detail to keep identical everywhere', w: 82 }, { label: 'Value held for the project', w: 100 }], [
      ['Business name', rnd.project.name], ['Address', rnd.project.address || 'Not saved'], ['Website', rnd.project.website || 'Not saved'], ['Country', `${mk.country}${mk.dial ? ` (+${mk.dial})` : ''}`],
    ]);
    bullets([[null, `Check these details on: ${(mk.listing_sites || []).slice(0, 8).map(s => s.name).join(', ') || 'the main listing sites'}.`],
      [null, 'Review the Google Business Profile for accuracy and fix any inconsistent listing.'], [null, 'Ask genuine customers for reviews, and never create listings for locations that do not exist.']]);

    // ── 90-day plan
    newPage('Detailed 90-Day Plan of Action', 'Twelve weeks in three months. Every task below names something this audit found: a page, a keyword, a competitor or a figure.');
    const months = [['Month 1: Foundation and Audit', 1, 4], ['Month 2: Content and Authority', 5, 8], ['Month 3: Optimisation and Lead Generation', 9, 12]];
    months.forEach(([label, from, to]) => {
      ensure(30);
      fill(C.blue); rr(M, y - 5.4, CW, 9, 2, 'F'); text(label, M + 4, y + 0.6, { size: 12.5, bold: true, color: C.white });
      y += 11;
      rnd.plan.filter(w => w.week >= from && w.week <= to).forEach(w => {
        ensure(24);
        text(`Week ${w.week}: ${w.title}`, M, y, { size: 12, bold: true, color: C.ink });
        y += 6;
        bullets(w.tasks.map(tk => [null, clip(tk, 190)]));
        text('Deliverable:', M + 4, y - 1, { size: 10, bold: true, color: C.blue });
        y += 0.5; para(w.deliverable, M + 26, CW - 26, { size: 10, color: C.text }); y += 4;
      });
      y += 2;
    });

    // ── KPI framework
    section('KPI & Reporting Framework', 'What to measure, where it comes from and how often.', 80);
    table([{ label: 'KPI', w: 66 }, { label: 'Measurement source', w: 66 }, { label: 'Reporting', w: 50 }], rnd.kpis.map(k => [k.kpi, k.source, k.frequency]));
    bullets([[null, 'Set a baseline before judging any improvement.'], [null, 'Keep completed tasks apart from measured results.'], [null, 'Report real figures, never estimates presented as results. No ranking or lead volume is guaranteed.']]);

    // ── Deliverables
    section('Project Deliverables', 'What this 90-day plan produces, with the size of each piece taken from the audit.', 70);
    const tech = (r.technical?.issues || []).length, fixPages = (r.onpage?.pages_to_fix || []).length, kwd2 = rnd.keywords;
    table([{ label: 'Deliverable', w: 100 }, { label: 'Target', w: 82 }], [
      ['Website audit and baseline report', 'Week 1'], ['Technical issue log', `${tech} issue${tech === 1 ? '' : 's'} found`], ['On-page corrections', `${fixPages} page${fixPages === 1 ? '' : 's'} to fix`],
      ['Keyword to page map', `${kwd2.total} keyword${kwd2.total === 1 ? '' : 's'}, ${kwd2.unmapped.length} not yet mapped`], ['Competitor comparison', `${(rnd.competitors || []).length} competitor${(rnd.competitors || []).length === 1 ? '' : 's'}`],
      ['Monthly performance reports', 'Three reporting periods'], ['Final 90-day report and next-quarter roadmap', 'Week 12'],
    ]);

    // ── Expected outcomes and recommendations
    section('Expected Outcomes & Final Recommendations', 'What the plan aims for, and where to start.', 75);
    const first = (r.technical?.issues || [])[0];
    bullets([
      [null, 'A documented technical baseline and a prioritised issue list.'], [null, 'A keyword to page map and content aimed at each group of keywords.'],
      [null, 'More consistent business details across listings and a clearer view of organic traffic and enquiries.'], [null, 'A data-led plan for the next quarter.'],
      [null, 'These are campaign objectives, not guaranteed ranking or sales outcomes: results depend on the starting condition of the website, the work done, competition and demand.'],
    ]);
    h2('Where to Start');
    bullets([
      [first ? false : true, first ? `Fix first: ${first.title}.` : 'No serious technical problem was found: move to content and authority.'],
      [rnd.keywords.unmapped.length ? false : null, rnd.keywords.unmapped.length ? `Give the ${rnd.keywords.unmapped.length} unmapped keyword${rnd.keywords.unmapped.length === 1 ? '' : 's'} a page or a content piece.` : 'Review the keyword to page map.'],
      [r.offpage?.authority ? null : false, r.offpage?.authority ? `Build on domain authority ${r.offpage.authority.da}: earn relevant links from partners and directories.` : 'Measure domain authority, then plan outreach.'],
    ]);
    if ((rnd.not_measured || []).length) {
      h2('Not Measured: Data Still Needed');
      bullets(rnd.not_measured.map(s => [null, s]));
    }
  }

  // ── footers
  const n = doc.getNumberOfPages();
  for (let i = 2; i <= n; i++) {
    doc.setPage(i);
    stroke(C.line); doc.line(M, H - 16, W - M, H - 16);
    text(BRAND.site, M, H - 10, { size: 9.5, color: C.mute });
    text(`Page ${i} of ${n}`, W - M, H - 10, { size: 9.5, color: C.mute, align: 'right' });
  }
  return doc;
}

/** The full R&D document of a project: `rnd` is GET /businesses/{id}/rnd-report with its website audit present. */
export async function downloadRndPdf(rnd) {
  const doc = await buildPdf(rnd.website, { rnd });
  const day = new Date().toISOString().slice(0, 10);
  doc.save(`seo-rnd-audit-${String(rnd.project.name || 'project').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${day}.pdf`);
}

export async function downloadPdf(r) {
  const doc = await buildPdf(r);
  const day = new Date().toISOString().slice(0, 10);
  doc.save(`website-audit-${String(r.host || 'site').replace(/[^a-z0-9.-]/gi, '-')}-${day}.pdf`);
}

/** The client report: the whole-site audit with the Page X-Ray findings merged in, one PDF. */
export async function downloadMergedPdf(r, merged) {
  const doc = await buildPdf(r, { merged });
  const day = new Date().toISOString().slice(0, 10);
  doc.save(`website-audit-xray-${String(r.host || 'site').replace(/[^a-z0-9.-]/gi, '-')}-${day}.pdf`);
}
