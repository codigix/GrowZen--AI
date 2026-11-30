// The downloadable SEO audit report: a cover with the scores, then each issue as a card (what is wrong, why it matters, the page, what it is now,
// where to change it, the target) and, for pages on the project's own website, a screenshot of that page with a "change here" callout.
const LEVEL = { critical: ['Critical', [185, 28, 28]], serious: ['Serious', [194, 65, 12]], warning: ['Warning', [161, 98, 7]], info: ['Info', [71, 85, 105]] };
const INK = [17, 24, 39], MUTED = [100, 116, 139], LINE = [226, 232, 240], BRAND = [79, 70, 229];
const M = 40; // page margin

const pathOf = (u) => { try { const x = new URL(u); return `${x.pathname}${x.search}` || '/'; } catch { return u || '/'; } };

export async function buildAuditPdf({ jsPDF, audit, issues, score, delta, verdict, scores = [], onpage, vitals, getShot, log, categories, pageCount }) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), CW = W - M * 2;
  let y = M;
  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const fill = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c) => doc.setDrawColor(c[0], c[1], c[2]);
  const lines = (t, w, size) => { doc.setFontSize(size); return doc.splitTextToSize(String(t ?? ''), w); };
  const ensure = (n) => { if (y + n > H - 50) { doc.addPage(); y = M; } };
  const footer = () => {
    const n = doc.getNumberOfPages();
    for (let i = 1; i <= n; i++) { doc.setPage(i); doc.setFontSize(8); color(MUTED); doc.text(`SEO audit · ${audit.target}`, M, H - 24); doc.text(`Page ${i} of ${n}`, W - M, H - 24, { align: 'right' }); }
  };

  // ---- cover ----
  fill(BRAND); doc.rect(0, 0, W, 96, 'F');
  doc.setTextColor(255, 255, 255); doc.setFontSize(22); doc.text('Website SEO audit', M, 46);
  doc.setFontSize(10); doc.text(`${audit.target}`, M, 66); doc.text(audit.date, M, 80);
  y = 124;
  const ring = score == null ? 'n/a' : String(score);
  fill(score >= 90 ? [220, 252, 231] : score >= 50 ? [254, 243, 199] : [254, 226, 226]); doc.roundedRect(M, y - 14, 92, 70, 8, 8, 'F');
  color(INK); doc.setFontSize(30); doc.text(ring, M + 46, y + 20, { align: 'center' }); doc.setFontSize(9); color(MUTED); doc.text('out of 100', M + 46, y + 38, { align: 'center' });
  color(INK); doc.setFontSize(13); doc.text(`Overall score${delta ? `  (${delta > 0 ? '+' : ''}${delta} since the last audit)` : ''}`, M + 110, y + 4);
  color([71, 85, 105]); let vy = y + 22; lines(verdict, CW - 110, 10).forEach(l => { doc.text(l, M + 110, vy); vy += 13; });
  y = Math.max(y + 76, vy + 10);

  // score tiles
  const tiles = [...scores, ...(onpage != null ? [['On-page', onpage]] : [])];
  if (tiles.length) {
    const tw = (CW - (tiles.length - 1) * 8) / tiles.length;
    tiles.forEach(([label, v], i) => {
      const x = M + i * (tw + 8); stroke(LINE); fill([248, 250, 252]); doc.roundedRect(x, y, tw, 46, 6, 6, 'FD');
      color(MUTED); doc.setFontSize(8.5); doc.text(label, x + tw / 2, y + 16, { align: 'center' });
      color(v >= 90 ? [21, 128, 61] : v >= 50 ? [180, 83, 9] : [185, 28, 28]); doc.setFontSize(17); doc.text(v == null ? '—' : String(v), x + tw / 2, y + 37, { align: 'center' });
    });
    y += 58;
  }
  if (vitals) { color(MUTED); doc.setFontSize(9); doc.text(vitals, M, y); y += 16; }

  // the twelve categories, as a table
  if (categories?.length) {
    color(INK); doc.setFontSize(13); doc.text('Score by category', M, y); y += 6;
    color(MUTED); doc.setFontSize(8.5); doc.text(`Checked on ${pageCount ? `all ${pageCount} pages read` : 'every page read'}`, M + 110, y); y += 12;
    const cw = (CW - 12) / 2;
    categories.forEach((c, k) => {
      const col = k % 2, row = Math.floor(k / 2), x = M + col * (cw + 12), yy = y + row * 22;
      const v = c.score;
      stroke(LINE); fill([248, 250, 252]); doc.roundedRect(x, yy, cw, 18, 4, 4, 'FD');
      color(INK); doc.setFontSize(9.5); doc.text(c.label, x + 8, yy + 12.5);
      fill(v == null ? [203, 213, 225] : v >= 90 ? [34, 197, 94] : v >= 70 ? [245, 158, 11] : [239, 68, 68]); doc.roundedRect(x + cw - 110, yy + 6, Math.max(2, (v || 0) * 0.64), 6, 3, 3, 'F');
      color(v == null ? MUTED : v >= 90 ? [21, 128, 61] : v >= 70 ? [180, 83, 9] : [185, 28, 28]); doc.setFontSize(10); doc.text(v == null ? '–' : String(v), x + cw - 8, yy + 12.5, { align: 'right' });
    });
    y += Math.ceil(categories.length / 2) * 22 + 14;
  }

  // issue counts
  const counts = Object.keys(LEVEL).map(k => [k, issues.filter(i => i.level === k).length]);
  y += 4; let cx = M;
  counts.forEach(([k, n]) => { const [lab, c] = LEVEL[k]; fill(c); doc.roundedRect(cx, y, 92, 22, 11, 11, 'F'); doc.setTextColor(255, 255, 255); doc.setFontSize(9.5); doc.text(`${n} ${lab.toLowerCase()}`, cx + 46, y + 14.5, { align: 'center' }); cx += 100; });
  y += 40;
  color(INK); doc.setFontSize(14); doc.text(`Issues to fix (${issues.length})`, M, y); y += 8;
  stroke(LINE); doc.line(M, y, W - M, y); y += 14;

  // ---- one card per issue ----
  const shotFor = {}; // page address -> image
  const shown = new Set(); // a page's screenshot is printed once, under its first issue
  for (let n = 0; n < issues.length; n++) {
    const i = issues[n];
    const [lab, c] = LEVEL[i.level] || LEVEL.info;
    const many = (i.pages || []).length > 1 || ((i.pages || []).length === 1 && !i.url);
    const rows = [['Why it matters', i.why], ['On page', i.url && !many ? pathOf(i.url) : ''], ['Pages', many ? `${i.count || i.pages.length}: ${i.pages.slice(0, 8).map(pathOf).join(', ')}${(i.count || i.pages.length) > 8 ? ` and ${(i.count || i.pages.length) - 8} more` : ''}` : ''], ['Right now', i.current], ['Where to change it', i.where], ['Target', i.target], ['What to do', i.fix]].filter(r => r[1]);
    const titleL = lines(i.title, CW - 110, 11);
    let need = 22 + titleL.length * 14 + 10;
    rows.forEach(r => { need += lines(r[1], CW - 150, 9.5).length * 12 + 5; });
    ensure(Math.min(need + 12, 300));
    // card head
    fill(c); doc.roundedRect(M, y, 4, 18, 2, 2, 'F');
    fill(c); doc.roundedRect(W - M - 62, y, 62, 17, 8, 8, 'F'); doc.setTextColor(255, 255, 255); doc.setFontSize(8.5); doc.text(lab.toUpperCase(), W - M - 31, y + 11.5, { align: 'center' });
    color(INK); doc.setFontSize(11); titleL.forEach((l, k) => { doc.text(l, M + 12, y + 13 + k * 14); });
    if (i.area) { color(MUTED); doc.setFontSize(8.5); doc.text(i.area.toUpperCase(), M + 12, y + 13 + titleL.length * 14); }
    y += 22 + titleL.length * 14;
    rows.forEach(([k, v]) => {
      const ls = lines(v, CW - 150, 9.5);
      ensure(ls.length * 12 + 6);
      color(MUTED); doc.setFontSize(8.5); doc.text(k.toUpperCase(), M + 12, y + 8);
      color(k === 'Target' ? [21, 128, 61] : INK); doc.setFontSize(9.5); ls.forEach((l, j) => doc.text(l, M + 138, y + 9 + j * 12));
      y += ls.length * 12 + 5;
    });
    // where to change it, as a picture
    if (i.url && getShot) {
      let img = shotFor[i.url];
      if (img === undefined) { img = await getShot(i.url).catch(() => null); shotFor[i.url] = img; }
      if (img && !shown.has(i.url)) {
        const w = CW - 24;
        ensure(w * 800 / 1280 + 40);
        color(BRAND); doc.setFontSize(8.5); doc.text(`THE PAGE ${pathOf(i.url).toUpperCase()}, AS A VISITOR SEES IT`, M + 12, y + 10); y += 16;
        doc.addImage(img, 'PNG', M + 12, y, w, w * 800 / 1280, undefined, 'FAST', 0);
        stroke(LINE); doc.rect(M + 12, y, w, w * 800 / 1280);
        const imgH = w * 800 / 1280;
        // the callout: where in this page the change is made
        const callout = i.where || i.fix;
        const cl = lines(`Change here: ${callout}`, w - 24, 9.5);
        const bh = cl.length * 12 + 12;
        fill([254, 242, 242]); stroke(c); doc.roundedRect(M + 12 + 12, y + imgH - bh - 12, w - 24, bh, 6, 6, 'FD');
        color(INK); doc.setFontSize(9.5); cl.forEach((l, j) => doc.text(l, M + 12 + 20, y + imgH - bh - 12 + 15 + j * 12));
        y += imgH + 8;
        shown.add(i.url);
      }
    }
    stroke(LINE); doc.line(M, y + 2, W - M, y + 2); y += 14;
    if (log) log(n + 1, issues.length);
  }
  footer();
  return doc;
}
