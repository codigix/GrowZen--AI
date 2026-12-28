import React, { useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, FileType2, File as FileIcon, Table2, Loader2 } from 'lucide-react';
import { Modal } from './SeoUi';
import { FORMATS, exportTable } from './exportFormats';

const ICON = { xlsx: FileSpreadsheet, csv: Table2, pdf: FileText, docx: FileType2, txt: FileIcon };

/** Mounted once: every table download in the app (downloadCsv) asks here which file to make. */
export default function ExportHost() {
  const [req, setReq] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    const on = (e) => { setReq(e.detail); setErr(''); };
    window.__growzenExportReady = true;
    window.addEventListener('growzen-export', on);
    return () => { window.__growzenExportReady = false; window.removeEventListener('growzen-export', on); };
  }, []);
  const go = async (kind) => {
    setBusy(kind); setErr('');
    try { await exportTable(kind, req.name, req.head, req.body); setReq(null); } catch (e) { setErr(`The ${kind.toUpperCase()} file could not be made: ${String(e?.message || e).slice(0, 120)}`); } finally { setBusy(''); }
  };
  return (
    <Modal open={Boolean(req)} onClose={() => !busy && setReq(null)} width="max-w-md" title="Download as">
      {req && (
        <div className="space-y-2">
          <p className="text-13 text-slate-500">{req.body.length} row{req.body.length === 1 ? '' : 's'}, {req.head.length} column{req.head.length === 1 ? '' : 's'}. Choose the kind of file.</p>
          {FORMATS.map(([k, label, ext, text]) => { const Icon = ICON[k]; return (
            <button key={k} type="button" disabled={Boolean(busy)} onClick={() => go(k)} className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-60">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">{busy === k ? <Loader2 size={17} className="animate-spin" /> : <Icon size={17} />}</span>
              <span className="min-w-0 flex-1"><span className="block text-14 font-semibold text-slate-900">{label} <span className="font-normal text-slate-400">{ext}</span></span><span className="block text-12 text-slate-500">{text}</span></span>
            </button>); })}
          {err && <p className="text-12.5 text-red-600" role="alert">{err}</p>}
        </div>
      )}
    </Modal>
  );
}
