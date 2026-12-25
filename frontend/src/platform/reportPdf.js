/**
 * Any report or audit written as text (Markdown) becomes a PDF in the same house style as the Website Audit report:
 * the software's typeface (Barlow), the Codigix header with the blue mark, the faint watermark, a cover block, sections with the blue accent bar,
 * tables, code boxes and "Page N of M" footers. Nothing is added or invented: it prints exactly the text the screen shows.
 */
import { BRAND, loadFonts, loadLogo } from './quickAuditPdf';

const C = {
  ink: [15, 23, 42], text: [51, 65, 85], mute: [100, 116, 139], faint: [148, 163, 184], line: [226, 232, 240], soft: [241, 245, 249], pale: [248, 250, 252],
  blue: [37, 99, 235], navy: [30, 58, 138], white: [255, 255, 255],
};
const W = 210, H = 297, M = 16, CW = W - M * 2, TOP = 30, BOTTOM = H - 22, LH = 0.47;
const clean = (s) => String(s ?? '').replace(/₹/g, 'Rs ').replace(/[→➜➔]/g, '->').replace(/[✓✔]/g, 'Yes').replace(/[✗✘]/g, 'No')
  .replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026]/g, '').replace(/[ \t]+/g, ' ');
const stripInline = (s) => clean(s).replace(/!\[[^\]]*\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)').replace(/\*\*([^*]+)\*\*/g, '$1').replace(/__([^_]+)__/g, '$1').replace(/`([^`]+)`/g, '$1').replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:]|$)/g, '$1$2').trim();

/** Markdown text -> a list of blocks: h1/h2/h3, p, li {n, ordered, num}, quote, code, table {head, rows}, hr. */
export function parseMarkdown(md) {
  const lines = String(md ?? '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*```/.test(ln)) { const code = []; i++; while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]); out.push({ t: 'code', lines: code }); continue; }
    if (!ln.trim()) continue;
    let m;
    if ((m = ln.match(/^(#{1,6})\s+(.*)$/))) { out.push({ t: `h${Math.min(3, m[1].length)}`, s: stripInline(m[2]) }); continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(ln)) { out.push({ t: 'hr' }); continue; }
    if (/^\s*\|.*\|\s*$/.test(ln) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || '')) {
      const cells = (x) => x.trim().replace(/^\||\|$/g, '').split('|').map(c => stripInline(c));
      const head = cells(ln); const rows = []; i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(cells(lines[i++]));
      i--; out.push({ t: 'table', head, rows }); continue;
    }
    if ((m = ln.match(/^(\s*)([-*+])\s+(?:\[( |x)\]\s+)?(.*)$/))) { out.push({ t: 'li', n: Math.min(3, Math.floor(m[1].length / 2)), s: stripInline(m[4]), box: m[3] == null ? null : m[3] === 'x' }); continue; }
    if ((m = ln.match(/^(\s*)(\d+)[.)]\s+(.*)$/))) { out.push({ t: 'li', n: Math.min(3, Math.floor(m[1].length / 2)), ordered: true, num: m[2], s: stripInline(m[3]) }); continue; }
    if ((m = ln.match(/^\s*>\s?(.*)$/))) { out.push({ t: 'quote', s: stripInline(m[1]) }); continue; }
    // a paragraph runs until a blank line or the start of another block
    const buf = [ln.trim()];
    while (i + 1 < lines.length && lines[i + 1].trim() && !/^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```|\|)/.test(lines[i + 1])) buf.push(lines[++i].trim());
    out.push({ t: 'p', s: stripInline(buf.join(' ')) });
  }
  return out;
}

/**
 * `o`: { title, subtitle, report (name in the header, default "Report"), facts: [[label, value], …] (the cover block), markdown, filename }
 * The first level-1 heading of the markdown is used as the title when none is given.
 */
export async function buildReportPdf(o, opts = {}) {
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
  const blocks = parseMarkdown(o.markdown);
  let title = clean(o.title || '');
  if (!title) { const k = blocks.findIndex(b => b.t === 'h1'); title = k >= 0 ? blocks.splice(k, 1)[0].s : 'Report'; }
  else if (blocks[0] && blocks[0].t === 'h1' && stripInline(blocks[0].s) === title) blocks.shift();
  const REPORT = clean(o.report || 'Report');
  let y = 0;

  const fill = (c) => doc.setFillColor(...c);
  const ink = (c) => doc.setTextColor(...c);
  const stroke = (c, w = 0.3) => { doc.setDrawColor(...c); doc.setLineWidth(w); };
  const font = (size, bold = false, mono = false) => { doc.setFont(mono ? 'courier' : FAM, mono ? 'normal' : bold ? 'bold' : 'normal'); doc.setFontSize(size); };
  const rr = (x, yy, w, h, rad, style) => doc.roundedRect(x, yy, w, h, rad, rad, style);
  const text = (s, x, yy, t = {}) => { font(t.size || 10.5, t.bold, t.mono); ink(t.color || C.text); doc.text(String(s ?? ''), x, yy, { align: t.align || 'left' }); };
  const wrap = (s, w, size = 10.5, bold = false, mono = false) => { font(size, bold, mono); return doc.splitTextToSize(String(s ?? ''), w); };
  const mark = (x, yy, size = 8) => { fill(C.blue); rr(x, yy, size, size, 1.6, 'F'); stroke(C.white, 0.8); doc.lines([[size * 0.26, size * 0.28], [-size * 0.26, size * 0.28]], x + size * 0.56, yy + size * 0.22); };
  const watermark = () => { if (!logo) return; const size = 118; doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: 0.055 })); doc.addImage(logo, 'PNG', (W - size) / 2, (H - size) / 2 + 4, size, size, 'bevisibe-watermark'); doc.restoreGraphicsState(); };
  const header = () => {
    mark(M, 8.5, 9); text(BRAND.name, M + 12, 13.5, { size: 11, bold: true, color: C.ink });
    text(REPORT, W - M, 13.5, { size: 10, bold: true, color: C.mute, align: 'right' }); stroke(C.line); doc.line(M, 21, W - M, 21);
  };
  const page = () => { doc.addPage(); watermark(); header(); y = TOP; };
  const ensure = (h) => { if (y + h > BOTTOM) page(); };

  // ── cover block (first page, no separate cover so a short report is one or two pages)
  watermark(); header(); y = TOP + 4;
  text(REPORT.toUpperCase(), M, y, { size: 9.5, bold: true, color: C.blue }); y += 8;
  const tl = wrap(title, CW, 24, true);
  tl.forEach((l, i) => text(l, M, y + i * 24 * LH, { size: 24, bold: true, color: C.ink })); y += tl.length * 24 * LH + 1;
  if (o.subtitle) { const sl = wrap(clean(o.subtitle), CW, 11); sl.forEach((l, i) => text(l, M, y + 2 + i * 11 * LH, { size: 11, color: C.mute })); y += sl.length * 11 * LH + 2; }
  const facts = [...(o.facts || []).filter(f => f && f[1] != null && f[1] !== '').map(f => [clean(f[0]), clean(f[1])]), ['Prepared', new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })]];
  y += 5; fill(C.pale); stroke(C.line); const colW = CW / Math.min(4, facts.length); const rows = Math.ceil(facts.length / 4); const bh = rows * 14 + 4;
  rr(M, y, CW, bh, 2.5, 'FD');
  facts.forEach(([k, v], i) => { const cx = M + 5 + (i % 4) * colW, cy = y + 8 + Math.floor(i / 4) * 14; text(k.toUpperCase(), cx, cy, { size: 7.5, bold: true, color: C.faint }); text(wrap(v, colW - 6, 10.5, true)[0] || '', cx, cy + 5.2, { size: 10.5, bold: true, color: C.ink }); });
  y += bh + 8;

  // ── body
  const para = (s, x, w, t = {}) => { const size = t.size || 10.5; const ls = wrap(s, w, size, t.bold); ls.forEach((l, i) => { ensure(size * LH + 1); text(l, x, y, { ...t, size }); y += size * LH; }); };
  let firstH2 = true;
  blocks.forEach((b) => {
    if (b.t === 'h1' || b.t === 'h2') {
      ensure(24); y += firstH2 ? 2 : 7; firstH2 = false;
      fill(C.blue); rr(M, y - 5.4, 2.2, 7.4, 1, 'F');
      const ls = wrap(b.s, CW - 6, 17, true); ls.forEach((l, i) => text(l, M + 6, y + i * 17 * LH, { size: 17, bold: true, color: C.ink })); y += ls.length * 17 * LH + 3;
    } else if (b.t === 'h3') {
      ensure(18); y += 3; para(b.s, M, CW, { size: 12.5, bold: true, color: C.ink }); y += 1.6; stroke(C.line); doc.line(M, y - 0.6, W - M, y - 0.6); y += 3;
    } else if (b.t === 'p') {
      para(b.s, M, CW, { color: C.text }); y += 2.4;
    } else if (b.t === 'li') {
      const x = M + 3 + b.n * 6; const lines = wrap(b.s, CW - (x - M) - 5);
      ensure(lines.length * 10.5 * LH + 1.4);
      if (b.ordered) text(`${b.num}.`, x, y, { size: 10.5, bold: true, color: C.blue });
      else if (b.box != null) { stroke(C.blue, 0.3); rr(x - 0.4, y - 2.9, 3.2, 3.2, 0.6, 'S'); if (b.box) text('x', x + 0.4, y - 0.2, { size: 8, bold: true, color: C.blue }); }
      else { fill(C.blue); doc.circle(x + 0.8, y - 1.2, 0.75, 'F'); }
      lines.forEach((l, i) => { if (i) ensure(10.5 * LH); text(l, x + 5, y, { color: C.text }); y += 10.5 * LH; }); y += 1.2;
    } else if (b.t === 'quote') {
      const lines = wrap(b.s, CW - 10); ensure(lines.length * 10.5 * LH + 5);
      fill(C.pale); rr(M, y - 4, CW, lines.length * 10.5 * LH + 4, 1.5, 'F'); fill(C.blue); doc.rect(M, y - 4, 1.2, lines.length * 10.5 * LH + 4, 'F');
      lines.forEach((l) => { text(l, M + 5, y, { color: C.mute }); y += 10.5 * LH; }); y += 4;
    } else if (b.t === 'code') {
      const size = 8.2; const out = []; b.lines.forEach(l => { const w = wrap(l.replace(/\t/g, '  ').replace(/[^\x20-\x7E]/g, '?') || ' ', CW - 8, size, false, true); out.push(...w); });
      let i = 0;
      while (i < out.length) {
        const room = Math.max(1, Math.floor((BOTTOM - y - 6) / (size * LH))); if (room < 3 && out.length - i > 3) { page(); continue; }
        const part = out.slice(i, i + room); const hh = part.length * size * LH + 6;
        fill(C.soft); stroke(C.line); rr(M, y - 3, CW, hh, 1.8, 'FD');
        part.forEach((l, k) => text(l, M + 4, y + 2 + k * size * LH, { size, mono: true, color: C.ink })); y += hh + 2; i += part.length; if (i < out.length) page();
      }
    } else if (b.t === 'table') {
      const n = Math.max(b.head.length, 1); const colw = CW / n; const size = 9;
      const rowH = (cells) => Math.max(...cells.map(c => wrap(c, colw - 4, size).length)) * size * LH + 3.2;
      const drawHead = () => { const hh = rowH(b.head); ensure(hh + 8); fill(C.navy); rr(M, y - 4.2, CW, hh, 1.2, 'F'); b.head.forEach((c, i) => wrap(c, colw - 4, size, true).forEach((l, k) => text(l, M + 2 + i * colw, y + k * size * LH, { size, bold: true, color: C.white }))); y += hh - 1; };
      drawHead();
      b.rows.forEach((r, ri) => {
        const cells = b.head.map((_, i) => r[i] ?? ''); const hh = rowH(cells);
        if (y + hh > BOTTOM) { page(); drawHead(); }
        if (ri % 2 === 0) { fill(C.pale); doc.rect(M, y - 4.2, CW, hh, 'F'); }
        cells.forEach((c, i) => wrap(c, colw - 4, size).forEach((l, k) => text(l, M + 2 + i * colw, y + k * size * LH, { size, color: C.text })));
        y += hh; stroke(C.line, 0.2); doc.line(M, y - 4.2, W - M, y - 4.2);
      });
      y += 5;
    } else if (b.t === 'hr') { y += 2; stroke(C.line); doc.line(M, y, W - M, y); y += 4; }
  });

  // ── footers
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i); stroke(C.line); doc.line(M, H - 16, W - M, H - 16);
    text(BRAND.site, M, H - 10, { size: 9.5, color: C.mute }); text(`Page ${i} of ${n}`, W - M, H - 10, { size: 9.5, color: C.mute, align: 'right' });
  }
  return doc;
}

export const fileSlug = (s) => String(s || 'report').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report';

/** Builds and downloads the PDF. `o.filename` without extension; the day is added. */
export async function downloadReportPdf(o) {
  const doc = await buildReportPdf(o);
  doc.save(`${fileSlug(o.filename || o.title)}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
