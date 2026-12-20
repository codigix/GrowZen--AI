import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, X } from 'lucide-react';

/** A button that opens a side panel: a title with a close button, its own scrolling content, and a Done button at the bottom.
 *  It closes on Done, the X, a click on the dimmed page, or Escape. It keeps the page short: what is not needed all the time sits in here. */
export default function MorePanel({ label, title, children, width = 'min(720px, 100vw)', icon: Icon }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = prev; };
  }, [open]);
  return (
    <>
      <button type="button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}
        className={`h-9 px-3 inline-flex items-center gap-1.5 rounded-lg border text-13 font-medium cursor-pointer ${open ? 'border-indigo-300 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
        {Icon && <Icon size={14} />}{label}<ChevronDown size={13} />
      </button>
      {open && createPortal(
        <div className="fixed inset-0 z-[80] flex justify-end" role="presentation">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setOpen(false)} />
          <aside role="dialog" aria-modal="true" aria-label={title || label} style={{ width }} className="relative flex h-full max-w-full flex-col bg-white shadow-2xl">
            <header className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-16 font-semibold text-slate-900">{title || label}</h2>
              <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"><X size={18} /></button>
            </header>
            <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
            <footer className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button type="button" onClick={() => setOpen(false)} className="h-9 cursor-pointer rounded-lg bg-indigo-600 px-5 text-13 font-semibold text-white hover:bg-indigo-700">Done</button>
            </footer>
          </aside>
        </div>, document.body)}
    </>
  );
}
