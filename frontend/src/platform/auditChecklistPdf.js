// The audit as a checklist report: every check of the twenty categories, grouped, with what failed, what only warns, what passed and what could not be measured,
// then the home page's heading outline and share tags. Built from the audit's own result (categories, home page), nothing added.
const INK = [17, 24, 39], MUTED = [100, 116, 139], LINE = [226, 232, 240], RED = [185, 28, 28], AMBER = [161, 98, 7], GREEN = [21, 128, 61], BRAND = [234, 88, 12];
const M = 40;
const grade = (n) => (n == null ? ['N/A', MUTED] : n >= 90 ? ['GOOD', GREEN] : n >= 50 ? ['NEEDS WORK', AMBER] : ['POOR', RED]);
const pathOf = (u) => { try { const x = new URL(u); return `${x.pathname}${x.search}` || '/'; } catch { return u || '/'; } };

export function buildChecklistPdf({ jsPDF, target, date, onpage, lighthouse = [], categories, home, pageCount }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), CW = W - M * 2;
  let y = M;
  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const fill = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c) => doc.setDrawColor(c[0], c[1], c[2]);
  const wrap = (t, w, size, font = 'normal') => { doc.setFont('helvetica', font); doc.setFontSize(size); return doc.splitTextToSize(String(t ?? ''), w); };
  const ensure = (n) => { if (y + n > H - 46) { doc.addPage(); y = M; } };
  const text = (t, x, size, c = INK, font = 'normal', opts) => { doc.setFont('helvetica', font); doc.setFontSize(size); color(c); doc.text(String(t), x, y, opts); };
  const pill = (label, x, yy, c, w) => { fill(c); doc.roundedRect(x, yy, w, 15, 3, 3, 'F'); doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(7.5); doc.text(label, x + w / 2, yy + 10.5, { align: 'center' }); };

  const all = categories.flatMap(c => c.checks.map(k => ({ ...k, cat: c.label })));
  const totals = categories.reduce((a, c) => ({ fail: a.fail + c.counts.fail, warn: a.warn + c.counts.warn, ok: a.ok + c.counts.ok, na: a.na + c.counts.na }), { fail: 0, warn: 0, ok: 0, na: 0 });
  const checks = totals.fail + totals.warn + totals.ok + totals.na;

  // ---- cover
  text('SEO Audit Report', M, 11, MUTED); y += 34;
  text(target.replace(/\/$/, ''), M, 26, INK, 'bold'); y += 26;
  text(`${checks} checks  ·  ${categories.length} categories  ·  ${pageCount || 1} page${pageCount === 1 ? '' : 's'} read  ·  ${date}`, M, 10, MUTED); y += 24;
  let x = M;
  [[`${totals.fail} FAILED`, RED], [`${totals.warn} WARNINGS`, AMBER], [`${totals.ok} PASSED`, GREEN], [`${totals.na} NOT MEASURED`, MUTED]].forEach(([l, c]) => { const w = doc.getTextWidth(l) + 36; pill(l, x, y - 11, c, Math.max(w, 90)); x += Math.max(w, 90) + 8; });
  y += 30;
  const [g, gc] = grade(onpage);
  stroke(LINE); fill([248, 250, 252]); doc.roundedRect(M, y, 250, 104, 8, 8, 'FD');
  y += 24; text('On-Page SEO Score', M + 18, 11, MUTED); pill(g, M + 170, y - 11, gc, 62);
  y += 52; text(onpage == null ? '—' : String(onpage), M + 18, 48, INK, 'bold'); text('/100', M + 18 + doc.getTextWidth(String(onpage ?? '—')) + 6, 12, MUTED);
  y += 14; fill([226, 232, 240]); doc.roundedRect(M + 18, y, 214, 6, 3, 3, 'F'); fill(BRAND); doc.roundedRect(M + 18, y, Math.max(2, 214 * (onpage || 0) / 100), 6, 3, 3, 'F');
  y += 44;

  // ---- scores overview
  const scores = [['On-Page SEO', onpage], ...lighthouse];
  text('Scores Overview', M, 15, INK, 'bold'); y += 8; text('The overall on-page score, plus Google Lighthouse results when they were measured.', M, 9.5, MUTED); y += 14;
  const row = (label, v, i) => {
    ensure(24); if (i % 2 === 0) { fill([248, 250, 252]); doc.rect(M, y - 13, CW, 24, 'F'); }
    text(label, M + 8, 10); text(v == null ? 'not measured' : `${v}/100`, M + 240, 10, INK, 'bold');
    if (v != null) { fill([226, 232, 240]); doc.roundedRect(M + 310, y - 6, 100, 6, 3, 3, 'F'); fill(v >= 90 ? [34, 197, 94] : v >= 50 ? [245, 158, 11] : [239, 68, 68]); doc.roundedRect(M + 310, y - 6, Math.max(2, v), 6, 3, 3, 'F'); }
    const [gl, c] = grade(v); text(gl, M + 430, 8.5, c, 'bold'); y += 24;
  };
  scores.forEach(([l, v], i) => row(l, v, i)); y += 14;
  ensure(60); text('Audit Category Summary', M, 13, INK, 'bold'); y += 18;
  fill([238, 238, 238]); doc.rect(M, y - 12, CW, 20, 'F'); text('Category', M + 8, 8.5, MUTED); text('Score', M + 190, 8.5, MUTED); text('Grade', M + 330, 8.5, MUTED);
  text('Fail', M + CW - 120, 8.5, MUTED, 'normal', { align: 'right' }); text('Warn', M + CW - 70, 8.5, MUTED, 'normal', { align: 'right' }); text('Pass', M + CW - 14, 8.5, MUTED, 'normal', { align: 'right' }); y += 20;
  categories.forEach((c, i) => {
    ensure(22); if (i % 2) { fill([250, 250, 250]); doc.rect(M, y - 12, CW, 21, 'F'); }
    const [gl, col] = grade(c.score);
    text(c.label, M + 8, 9.5); text(c.score == null ? '—' : `${c.score}/100`, M + 190, 9.5, INK, 'bold'); text(gl, M + 330, 8, col, 'bold');
    text(String(c.counts.fail), M + CW - 120, 9.5, c.counts.fail ? RED : MUTED, 'normal', { align: 'right' }); text(String(c.counts.warn), M + CW - 70, 9.5, c.counts.warn ? AMBER : MUTED, 'normal', { align: 'right' }); text(String(c.counts.ok), M + CW - 14, 9.5, INK, 'normal', { align: 'right' });
    y += 21;
  });

  // ---- detailed results
  doc.addPage(); y = M;
  text('Detailed Audit Results', M, 18, INK, 'bold'); y += 26;
  categories.forEach(c => {
    const measured = c.checks.filter(k => k.status !== 'na');
    const bad = measured.filter(k => k.status !== 'ok').sort((a, b) => (a.status === 'fail' ? 0 : 1) - (b.status === 'fail' ? 0 : 1) || b.gain - a.gain);
    const passed = measured.filter(k => k.status === 'ok').map(k => k.name);
    const nm = [...c.not_measured.map(n => n.name)];
    ensure(40); text(`${c.label} — ${c.score == null ? 'not scored' : `${c.score}/100`} (${measured.length + nm.length} checks)`, M, 12.5, INK, 'bold'); y += 18;
    bad.forEach(k => {
      const what = k.total === 1 ? k.label : `${k.failing} of ${k.total} pages ${k.label}`;
      const body = [what, k.fix ? `Fix: ${k.fix}` : '', k.why ? `Why: ${k.why}` : '', k.target ? `Target: ${k.target}` : '', k.pages?.length && k.total > 1 ? `Pages: ${k.pages.slice(0, 4).map(pathOf).join(', ')}${k.failing > 4 ? ` and ${k.failing - 4} more` : ''}` : ''].filter(Boolean);
      const lines = body.flatMap((t, i) => wrap(t, CW - 190, i === 0 ? 9.5 : 8.8));
      const h = Math.max(34, lines.length * 11.5 + 16);
      ensure(h + 8);
      stroke(LINE); doc.rect(M, y - 10, CW, h);
      pill(k.status === 'fail' ? 'FAIL' : 'WARN', M + 10, y - 3, k.status === 'fail' ? RED : AMBER, 40);
      text(k.name, M + 60, 9.5, INK, 'bold');
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8); color(MUTED); doc.text(k.gain > 0 ? `+${k.gain} points if fixed` : 'Not in the score', M + 60, y + 11);
      lines.forEach((l, i) => { doc.setFont('helvetica', i === 0 ? 'normal' : 'normal'); doc.setFontSize(i === 0 ? 9.5 : 8.8); color(i === 0 ? INK : [71, 85, 105]); doc.text(l, M + 190, y + i * 11.5); });
      y += h + 6;
    });
    if (passed.length) { const l = wrap(`Passed (${passed.length}): ${passed.join(', ')}`, CW, 8.5); ensure(l.length * 11 + 6); color(MUTED); l.forEach((t, i) => doc.text(t, M, y + i * 11)); y += l.length * 11 + 6; }
    if (nm.length) { const l = wrap(`Not measured (${nm.length}): ${nm.join(', ')}`, CW, 8.5); ensure(l.length * 11 + 6); color(MUTED); l.forEach((t, i) => doc.text(t, M, y + i * 11)); y += l.length * 11 + 6; }
    y += 10;
  });

  // ---- home page outline and share tags
  if (home?.headings) {
    doc.addPage(); y = M; text('Heading Structure', M, 18, INK, 'bold'); y += 8; text(`Headings of ${pathOf(home.url)}`, M, 9.5, MUTED); y += 20;
    for (let n = 1; n <= 6; n++) {
      const hs = home.headings[`h${n}`] || [];
      if (!hs.length) continue;
      ensure(34); text(`H${n} (${hs.length})`, M, 11.5, INK, 'bold'); y += 15;
      hs.forEach(t => { const l = wrap(`•  ${t}`, CW - 16, 9); ensure(l.length * 11.5); color(INK); l.forEach((s, i) => doc.text(s, M + 10, y + i * 11.5)); y += l.length * 11.5 + 1.5; });
      y += 8;
    }
  }
  const tags = Object.entries(home?.social_tags || {});
  if (tags.length) {
    ensure(70); if (y > M + 40) { doc.addPage(); y = M; }
    text('Social Media Tags', M, 18, INK, 'bold'); y += 20;
    fill([238, 238, 238]); doc.rect(M, y - 12, CW, 20, 'F'); text('Property', M + 8, 8.5, MUTED); text('Value', M + 170, 8.5, MUTED); y += 20;
    tags.forEach(([k, v]) => { const l = wrap(v || '—', CW - 180, 9); const h = Math.max(20, l.length * 11.5 + 8); ensure(h); stroke(LINE); doc.line(M, y + h - 14, M + CW, y + h - 14); text(k, M + 8, 9, INK, 'bold'); color(INK); doc.setFont('helvetica', 'normal'); l.forEach((s, i) => doc.text(s, M + 170, y + i * 11.5)); y += h; });
  }
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); color(MUTED); doc.text(`SEO audit checklist · ${target.replace(/\/$/, '')} · ${date}`, M, H - 24); doc.text(`Page ${i} of ${n}`, W - M, H - 24, { align: 'right' }); }
  return doc;
}
