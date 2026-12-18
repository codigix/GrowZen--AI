/**
 * The GMB Quick Audit as a PDF, laid out like the website audit report (cover, executive summary, sections with the blue accent bar, tables, footer):
 * same typeface, header, colours and page furniture. Every figure comes from the audit the server built; what could not be measured is listed as such.
 */
import { BRAND, loadFonts, loadLogo } from './quickAuditPdf';

const C = {
  ink: [15, 23, 42], text: [51, 65, 85], mute: [100, 116, 139], faint: [148, 163, 184], line: [226, 232, 240], soft: [241, 245, 249], pale: [248, 250, 252],
  blue: [37, 99, 235], navy: [30, 58, 138], green: [22, 163, 74], amber: [217, 119, 6], red: [220, 38, 38], white: [255, 255, 255],
};
const W = 210, H = 297, M = 16, CW = W - M * 2, TOP = 30, BOTTOM = H - 22, LH = 0.47;
const tint = (c, k = 0.86) => c.map(v => Math.round(v + (255 - v) * k));
const scoreColor = (s) => (s == null ? C.faint : s >= 75 ? C.green : s >= 55 ? C.amber : C.red);
const PRIO = { High: C.red, Medium: C.amber, Low: C.green };
const clean = (s) => String(s ?? '').replace(/[^\x20-\x7E -ÿ]/g, '').replace(/\s+/g, ' ').trim(); // the typeface has no Indian scripts or symbols
const clip = (s, n) => { const t = clean(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const num = (v, d = '—') => (v == null || v === '' ? d : String(v));

export async function buildGmbPdf(r, opts = {}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const fonts = opts.fonts === undefined ? await loadFonts() : opts.fonts;
  const logo = opts.logo === undefined ? await loadLogo() : opts.logo;
  let FAM = 'helvetica';
  if (fonts) {
    doc.addFileToVFS('Barlow-Regular.ttf', fonts.normal); doc.addFont('Barlow-Regular.ttf', 'Barlow', 'normal');
    doc.addFileToVFS('Barlow-Bold.ttf', fonts.bold); doc.addFont('Barlow-Bold.ttf', 'Barlow', 'bold');
    FAM = 'Barlow';
  }
  const REPORT = 'GMB Audit Report';
  let y = 0, title = '';
  const fill = (c) => doc.setFillColor(...c);
  const ink = (c) => doc.setTextColor(...c);
  const stroke = (c, w = 0.3) => { doc.setDrawColor(...c); doc.setLineWidth(w); };
  const font = (size, bold = false) => { doc.setFont(FAM, bold ? 'bold' : 'normal'); doc.setFontSize(size); };
  const rr = (x, yy, w, h, rad, style) => doc.roundedRect(x, yy, w, h, rad, rad, style);
  const text = (s, x, yy, o = {}) => { font(o.size || 10.5, o.bold); ink(o.color || C.text); doc.text(clean(s), x, yy, { align: o.align || 'left' }); };
  const wrap = (s, w, size = 10.5, bold = false) => { font(size, bold); return doc.splitTextToSize(clean(s), w); };
  const para = (s, x, w, o = {}) => { const size = o.size || 10.5; const lines = wrap(s, w, size, o.bold); lines.forEach((l, i) => text(l, x, y + i * size * LH, { ...o, size })); y += lines.length * size * LH; };
  const mark = (x, yy, size = 8) => { fill(C.blue); rr(x, yy, size, size, 1.6, 'F'); stroke(C.white, 0.8); doc.lines([[size * 0.26, size * 0.28], [-size * 0.26, size * 0.28]], x + size * 0.56, yy + size * 0.22); };
  const watermark = () => { if (!logo) return; const size = 118; doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.055 })); doc.addImage(logo, 'PNG', (W - size) / 2, (H - size) / 2 + 4, size, size, 'bevisibe-watermark'); doc.restoreGraphicsState(); };
  const header = () => { mark(M, 8.5, 9); text(BRAND.name, M + 12, 13.5, { size: 11, bold: true, color: C.ink }); text(REPORT, W - M, 13.5, { size: 10, bold: true, color: C.mute, align: 'right' }); stroke(C.line); doc.line(M, 21, W - M, 21); };
  const continued = () => { doc.addPage(); watermark(); header(); y = TOP - 2; text(`${title} (continued)`, M, y, { size: 11, bold: true, color: C.mute }); y += 9; };
  const newPage = (t, sub) => { doc.addPage(); title = t; watermark(); header(); y = TOP + 3; text(t, M, y, { size: 22, bold: true, color: C.ink }); if (sub) { y += 7; para(sub, M, CW, { size: 10.5, color: C.mute }); } y += 8; };
  const ensure = (h) => { if (y + h > BOTTOM) continued(); };
  const section = (t, sub, need) => {
    if (y + need > BOTTOM) { newPage(t, sub); return; }
    y += 9; title = t; fill(C.blue); rr(M, y - 6.2, 2.2, 8.4, 1, 'F'); text(t, M + 6, y, { size: 18, bold: true, color: C.ink });
    if (sub) { y += 6.5; para(sub, M + 6, CW - 6, { size: 10.5, color: C.mute }); } y += 8;
  };
  const h2 = (s) => { ensure(18); text(s, M, y, { size: 13.5, bold: true, color: C.ink }); y += 2.6; stroke(C.line); doc.line(M, y, W - M, y); y += 7; };
  const pill = (s, cx, yy, color, w = 26) => { fill(tint(color)); rr(cx - w / 2, yy - 4.2, w, 6, 3, 'F'); text(s, cx, yy, { size: 8.5, bold: true, color, align: 'center' }); };
  const bar = (x, yy, w, score, h = 2.8) => { fill(C.soft); rr(x, yy, w, h, h / 2, 'F'); if (score != null && score > 0) { fill(scoreColor(score)); rr(x, yy, Math.max(h, w * score / 100), h, h / 2, 'F'); } };
  const ring = (cx, cy, rad, score, big = 24) => {
    stroke(C.soft, 3.4); doc.circle(cx, cy, rad, 'S');
    if (score != null && score > 0) { stroke(scoreColor(score), 3.4); const steps = Math.max(2, Math.round(score * 1.6)); const a0 = -Math.PI / 2; for (let i = 0; i < steps; i++) { const t0 = a0 + (i / steps) * 2 * Math.PI * score / 100, t1 = a0 + ((i + 1) / steps) * 2 * Math.PI * score / 100; doc.line(cx + rad * Math.cos(t0), cy + rad * Math.sin(t0), cx + rad * Math.cos(t1), cy + rad * Math.sin(t1)); } }
    text(score == null ? '—' : score, cx, cy + big * 0.13, { size: big, bold: true, color: C.ink, align: 'center' });
    text('/100', cx, cy + big * 0.13 + 5.6, { size: 9, color: C.mute, align: 'center' });
  };
  const tiles = (items, h = 27) => {
    ensure(h + 4); const n = items.length, gap = 4, w = (CW - gap * (n - 1)) / n;
    items.forEach(([label, value, sub, color], i) => { const x = M + i * (w + gap); fill(C.pale); stroke(C.line, 0.25); rr(x, y, w, h, 2.2, 'FD'); fill(color || C.blue); rr(x, y, w, 1.6, 0.8, 'F');
      text(label, x + w / 2, y + 8, { size: 9.5, color: C.mute, align: 'center' }); text(value, x + w / 2, y + 17.5, { size: 20, bold: true, color: color || C.ink, align: 'center' }); if (sub) text(sub, x + w / 2, y + 23.2, { size: 8.5, color: C.faint, align: 'center' }); });
    y += h + 7;
  };
  const verdictBox = (score, headline, body) => {
    ensure(42); ring(M + 20, y + 19, 16, score, 24);
    fill(tint(scoreColor(score), 0.88)); rr(M + 46, y + 2, CW - 46, 34, 2.5, 'F'); fill(scoreColor(score)); rr(M + 46, y + 2, 1.8, 34, 0.9, 'F');
    text(headline, M + 53, y + 12, { size: 15, bold: true, color: scoreColor(score) });
    wrap(body, CW - 62, 10.5).slice(0, 3).forEach((l, i) => text(l, M + 53, y + 19.5 + i * 5, { size: 10.5, color: C.text }));
    y += 44;
  };
  const bullets = (items) => { items.forEach(([ok, s]) => { const lines = wrap(s, CW - 10, 10.5); ensure(lines.length * 5 + 3); fill(ok === true ? C.green : ok === false ? C.amber : C.faint); doc.circle(M + 2, y - 1.2, 1.4, 'F'); lines.forEach((l, i) => text(l, M + 7, y + i * 5, { size: 10.5, color: C.text })); y += lines.length * 5 + 2.4; }); y += 3; };
  const table = (cols, rows) => {
    const PAD = 3;
    const head = () => { fill(C.soft); rr(M, y - 5.6, CW, 9, 1.5, 'F'); let x = M; cols.forEach(c => { text(c.label, c.align === 'center' ? x + c.w / 2 : x + PAD, y, { size: 9.5, bold: true, color: C.ink, align: c.align === 'center' ? 'center' : 'left' }); x += c.w; }); y += 8; };
    ensure(26); head();
    rows.forEach((row, ri) => {
      const cells = row.map((c) => (c && typeof c === 'object' ? c : { t: c })).map((c, i) => ({ ...c, lines: c.pill ? [c.pill] : wrap(c.t ?? '', cols[i].w - PAD * 2, 10) }));
      const rh = Math.max(9, Math.max(...cells.map(c => c.lines.length)) * 4.7 + 4);
      if (y - 5 + rh > BOTTOM) { continued(); head(); }
      if (ri % 2 === 1) { fill(C.pale); doc.rect(M, y - 5, CW, rh, 'F'); }
      let x = M;
      cells.forEach((c, i) => { const cx = cols[i].align === 'center' ? x + cols[i].w / 2 : x + PAD;
        if (c.pill) pill(c.pill, x + cols[i].w / 2, y + 0.4, c.color || C.mute, Math.min(cols[i].w - 6, 38));
        else c.lines.forEach((l, k) => text(l, cx, y + 0.4 + k * 4.7, { size: 10, color: c.color || C.text, bold: c.bold, align: cols[i].align === 'center' ? 'center' : 'left' }));
        x += cols[i].w; });
      stroke(C.line, 0.15); doc.line(M, y - 5 + rh, W - M, y - 5 + rh); y += rh;
    });
    y += 6;
  };

  const c = r.competitors || { list: [], count: 0 };
  const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

  // ── 1. Cover
  fill(C.pale); doc.rect(0, 0, W, H, 'F'); watermark();
  fill(C.blue); doc.triangle(W, 0, W - 70, 0, W, 88, 'F'); fill(C.navy); doc.triangle(W, 0, W - 34, 0, W, 43, 'F');
  mark(M, 20, 15); text(BRAND.name, M + 20, 28, { size: 16, bold: true, color: C.ink }); text(BRAND.tag, M + 20, 34.5, { size: 10, color: C.mute });
  text('Google Business', M, 108, { size: 46, bold: true, color: C.ink }); text('Profile Audit', M, 127, { size: 46, bold: true, color: C.blue });
  y = 141; para('Profile Analysis, Competitor Comparison, Findings and Recommendations', M, 130, { size: 15, color: C.text });
  ring(M + 26, 192, 20, r.score, 30);
  text(clean(r.verdict || 'Not scored'), M + 58, 188, { size: 22, bold: true, color: scoreColor(r.score) });
  text('Overall profile score', M + 58, 196, { size: 12, color: C.mute });
  stroke(C.line); doc.line(M, 252, W - M, 252);
  text('BUSINESS', M, 262, { size: 9, bold: true, color: C.faint }); text(clip(r.name, 34), M, 270, { size: 14, bold: true, color: C.ink });
  text('AUDIT DATE', W - M, 262, { size: 9, bold: true, color: C.faint, align: 'right' }); text(today, W - M, 270, { size: 14, bold: true, color: C.ink, align: 'right' });
  text(`${c.count} nearby competitor${c.count === 1 ? '' : 's'} compared`, W / 2, 270, { size: 11, color: C.mute, align: 'center' });

  // ── 2. Executive summary
  newPage('Executive Summary', 'A quick audit of the Google Business Profile from what Google shows the public, compared with the similar businesses around it. It lists what is wrong and what is working. Anything that could not be measured is listed at the end.');
  h2('Overall Profile Score');
  verdictBox(r.score, clean(r.verdict || 'Not scored'), `${r.problems.length} thing${r.problems.length === 1 ? '' : 's'} to improve and ${r.wins.length} working. Competitive marks ${r.competitive_score ?? 'not measured'}, profile completeness ${r.profile_score ?? 'not measured'}.`);
  if ((r.report_card || []).length) {
    h2('Score by Area');
    r.report_card.forEach(a => { ensure(12); fill(C.pale); rr(M, y - 6, CW, 11, 2, 'F'); text(a.area, M + 4, y + 0.6, { size: 11.5, bold: true, color: C.ink }); bar(M + 72, y - 1.6, CW - 104, a.score, 3);
      text(`${a.score}/100`, W - M - 4, y + 0.6, { size: 11.5, bold: true, color: scoreColor(a.score), align: 'right' }); y += 13; });
    y += 2;
  }
  h2('At a Glance');
  tiles([['Rating', r.rating ?? '—', 'on Google', C.amber], ['Reviews', num(r.reviews), null, C.blue], ['Photos', r.photos >= 10 ? '10+' : num(r.photos), null, C.blue], ['Problems', r.problems.length, `${r.wins.length} working`, r.problems.length ? C.red : C.green]]);

  // ── 3. Competitors
  if ((r.benchmark || []).length) {
    section('Competitor Comparison', `This profile against ${c.count} similar businesses within 5 km. Marks are the share of them that this profile beats or equals.`, 90);
    table([{ label: 'Measure', w: 46 }, { label: 'You', w: 24, align: 'center' }, { label: 'Nearby avg', w: 28, align: 'center' }, { label: 'Best', w: 20, align: 'center' }, { label: 'Rank', w: 26, align: 'center' }, { label: 'Marks', w: 38, align: 'center' }],
      r.benchmark.map(m => [m.label, m.unit != null ? num(m.you) : (m.you ? 'Yes' : 'No'), m.unit != null ? num(m.avg) : `${m.have}/${m.competitors} have`, m.unit != null ? num(m.best) : '—', `${m.rank} of ${m.of}`, { pill: `${m.marks}/100`, color: scoreColor(m.marks) }]));
  }
  if (c.list.length) {
    h2('Nearby Businesses');
    table([{ label: 'Business', w: 84 }, { label: 'Rating', w: 30, align: 'center' }, { label: 'Reviews', w: 34, align: 'center' }, { label: 'Website', w: 34, align: 'center' }],
      [[{ t: `${r.name} (this business)`, bold: true }, num(r.rating), num(r.reviews), r.checks.find(x => x.key === 'website')?.status === 'good' ? 'Yes' : 'No']].concat(c.list.map(x => [x.name, num(x.rating), num(x.reviews), x.website ? 'Yes' : 'No'])));
  }

  // ── 4. Problems and strengths
  section('Problems and Strengths', 'What is wrong and what is working, from the same checks as the rest of this report.', 90);
  h2(`Problems found (${r.problems.length})`);
  if (r.problems.length) table([{ label: 'Problem', w: 104 }, { label: 'Area', w: 40 }, { label: 'Priority', w: 38, align: 'center' }], r.problems.map(p => [`${clip(p.label, 90)}${p.detail ? `. ${clip(p.detail, 110)}` : ''}`, clip(p.area || 'Profile', 28), { pill: p.priority, color: PRIO[p.priority] || C.mute }]));
  else bullets([[true, 'No problems were found in the public data.']]);
  h2(`What is working (${r.wins.length})`);
  bullets(r.wins.length ? r.wins.map(w => [true, `${w.label}: ${w.detail}`]) : [[null, 'Nothing stands out yet.']]);

  // ── 5. Checks, owner-only items, not measured
  if ((r.to_verify || []).length) { section('To Check When Onboarding', 'Google does not publish these, so a good score above does not mean they are fine. They are often where the real problems are.', 80); bullets(r.to_verify.map(x => [false, `${x.label}: ${x.why}`])); }
  h2('Not Measured in a Quick Audit');
  bullets((r.not_measured || []).map(s => [null, s]));
  if (r.note) para(r.note, M, CW, { size: 9.5, color: C.mute });

  const n = doc.getNumberOfPages();
  for (let i = 2; i <= n; i++) { doc.setPage(i); stroke(C.line); doc.line(M, H - 16, W - M, H - 16); text(BRAND.site, M, H - 10, { size: 9.5, color: C.mute }); text(`Page ${i} of ${n}`, W - M, H - 10, { size: 9.5, color: C.mute, align: 'right' }); }
  return doc;
}

export async function downloadGmbQuickPdf(r) {
  const doc = await buildGmbPdf(r);
  doc.save(`gmb-audit-${clean(r.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
