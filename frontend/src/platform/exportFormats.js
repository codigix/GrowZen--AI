// One table, five file kinds: Excel (.xlsx), CSV, Word (.docx), PDF and plain text. No library is needed for Excel and Word (both are small zip files of XML,
// written here); the PDF library is loaded only when a PDF is chosen. Every value written is the value the table gave: nothing is added or changed.

const enc = new TextEncoder();
let CRC_T = null;
const crc32 = (b) => {
  if (!CRC_T) { CRC_T = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; CRC_T[n] = c >>> 0; } }
  let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
};
const u16 = (n) => [n & 255, (n >> 8) & 255];
const u32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];

/** A zip file with the files stored as they are (no compression): [{ name, data: string }] -> Blob. */
function zip(files, type) {
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name); const data = enc.encode(f.data); const c = crc32(data);
    const local = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(name.length), ...u16(0)]);
    parts.push(local, name, data); central.push({ name, c, len: data.length, offset });
    offset += local.length + name.length + data.length;
  }
  const start = offset; const cparts = [];
  for (const e of central) {
    const h = new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(e.c), ...u32(e.len), ...u32(e.len), ...u16(e.name.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(e.offset)]);
    cparts.push(h, e.name); offset += h.length + e.name.length;
  }
  const end = new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...u16(central.length), ...u16(central.length), ...u32(offset - start), ...u32(start), 0, 0]);
  return new Blob([...parts, ...cparts, end], { type });
}

// eslint-disable-next-line no-control-regex
const clean = (v) => String(v ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
const esc = (v) => clean(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i) => { let s = ''; let n = i + 1; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const isNum = (v) => typeof v === 'number' ? Number.isFinite(v) : /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(String(v ?? '').trim());

export function toXlsx(head, body, sheet = 'Data') {
  const row = (cells, r, header) => `<row r="${r}">${cells.map((v, i) => {
    const ref = `${col(i)}${r}`;
    if (!header && isNum(v)) return `<c r="${ref}"><v>${Number(v)}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${header ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
  }).join('')}</row>`;
  const widths = head.map((h, i) => Math.min(60, Math.max(10, ...[h, ...body.slice(0, 200).map(r => r[i])].map(v => clean(v).length + 2))));
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData>${row(head, 1, true)}${body.map((r, i) => row(r, i + 2, false)).join('')}</sheetData></worksheet>`;
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
    { name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheet).slice(0, 31).replace(/[\\/?*[\]:]/g, ' ') || 'Data'}" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
    { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>' },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
  ], 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
}

export function toDocx(title, head, body) {
  const wide = head.length > 6;
  const cell = (v, bold) => `<w:tc><w:tcPr><w:tcBorders><w:top w:val="single" w:sz="4" w:color="BBBBBB"/><w:left w:val="single" w:sz="4" w:color="BBBBBB"/><w:bottom w:val="single" w:sz="4" w:color="BBBBBB"/><w:right w:val="single" w:sz="4" w:color="BBBBBB"/></w:tcBorders>${bold ? '<w:shd w:val="clear" w:color="auto" w:fill="EEF2FF"/>' : ''}</w:tcPr><w:p><w:r><w:rPr>${bold ? '<w:b/>' : ''}<w:sz w:val="${head.length > 8 ? 14 : 18}"/></w:rPr><w:t xml:space="preserve">${esc(v)}</w:t></w:r></w:p></w:tc>`;
  const rows = [head, ...body].map((r, i) => `<w:tr>${r.map(v => cell(v, i === 0)).join('')}</w:tr>`).join('');
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="32"/></w:rPr><w:t>${esc(title)}</w:t></w:r></w:p><w:p><w:r><w:rPr><w:color w:val="666666"/><w:sz w:val="18"/></w:rPr><w:t>${esc(new Date().toLocaleString())} · ${body.length} row${body.length === 1 ? '' : 's'}</w:t></w:r></w:p><w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="autofit"/></w:tblPr>${rows}</w:tbl><w:sectPr>${wide ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>' : '<w:pgSz w:w="11906" w:h="16838"/>'}<w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
    { name: 'word/document.xml', data: doc },
  ], 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
}

export function toText(title, head, body) {
  const all = [head, ...body].map(r => r.map(v => clean(v).replace(/\s+/g, ' ').trim()));
  const w = head.map((_, i) => Math.min(44, Math.max(...all.map(r => (r[i] || '').length))));
  const line = (r) => r.map((v, i) => (v.length > w[i] ? `${v.slice(0, w[i] - 1)}…` : v).padEnd(w[i])).join('  ').trimEnd();
  return `${title}\r\n${new Date().toLocaleString()} · ${body.length} row${body.length === 1 ? '' : 's'}\r\n\r\n${line(all[0])}\r\n${w.map(n => '-'.repeat(n)).join('  ')}\r\n${all.slice(1).map(line).join('\r\n')}\r\n`;
}

export async function toPdf(title, head, body) {
  const { jsPDF } = await import('jspdf');
  const wide = head.length > 5;
  const doc = new jsPDF({ orientation: wide ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' });
  const W = doc.internal.pageSize.getWidth(); const H = doc.internal.pageSize.getHeight(); const M = 32;
  const size = head.length > 9 ? 6.5 : head.length > 6 ? 7.5 : 9; const lh = size * 1.35;
  const cw = (W - M * 2) / head.length;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(clean(title).slice(0, 110), M, M);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(110); doc.text(`${new Date().toLocaleString()} · ${body.length} row${body.length === 1 ? '' : 's'}`, M, M + 13); doc.setTextColor(0);
  let y = M + 34;
  const draw = (cells, bold) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
    const lines = cells.map(v => doc.splitTextToSize(clean(v).replace(/\s+/g, ' ').trim() || '', cw - 6).slice(0, bold ? 3 : 8));
    const h = Math.max(...lines.map(l => l.length), 1) * lh + 6;
    if (y + h > H - M) { doc.addPage(); y = M; if (!bold) draw(head, true); }
    if (bold) { doc.setFillColor(238, 242, 255); doc.rect(M, y - lh + 2, W - M * 2, h, 'F'); }
    lines.forEach((l, i) => doc.text(l, M + i * cw + 3, y));
    doc.setDrawColor(225); doc.line(M, y + h - lh - 1, W - M, y + h - lh - 1);
    y += h;
  };
  draw(head, true);
  body.forEach(r => draw(r.map(v => v), false));
  return doc.output('blob');
}

export const FORMATS = [
  ['xlsx', 'Excel', '.xlsx', 'A spreadsheet with a frozen header row; numbers stay numbers.'],
  ['csv', 'CSV', '.csv', 'Plain values for any spreadsheet or import.'],
  ['pdf', 'PDF', '.pdf', 'A printable document, paged, with the header repeated.'],
  ['docx', 'Word', '.docx', 'A Word document with the table.'],
  ['txt', 'Text', '.txt', 'Aligned columns in a plain text file.'],
];

function save(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function exportTable(kind, name, head, body) {
  const stamp = new Date().toISOString().slice(0, 10); const file = `${name}-${stamp}`;
  const title = String(name).replace(/[-_]+/g, ' ').replace(/^\w/, c => c.toUpperCase());
  if (kind === 'xlsx') return save(toXlsx(head, body, title), `${file}.xlsx`);
  if (kind === 'docx') return save(toDocx(title, head, body), `${file}.docx`);
  if (kind === 'pdf') return save(await toPdf(title, head, body), `${file}.pdf`);
  if (kind === 'txt') return save(new Blob([`﻿${toText(title, head, body)}`], { type: 'text/plain;charset=utf-8' }), `${file}.txt`);
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return save(new Blob([`﻿${[head, ...body].map(r => r.map(cell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' }), `${file}.csv`);
}
