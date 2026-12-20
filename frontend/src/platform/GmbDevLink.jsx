import React, { useState } from 'react';
import { Link2, Copy, ExternalLink, RefreshCw, Power } from 'lucide-react';
import { Button, Modal, ErrorNote, inputCls, useAction, SkList } from './SeoUi';
import { api, useApi } from './seoApi';

/** "Developer link": the address that opens this website's audit for its developer (no sign-in), where they can press Check again after a change. */
export default function GmbDevLink({ business, toast, onChanged }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" icon={Link2} onClick={() => setOpen(true)} title="Developer mode: a link with every fix as a check box, and a button that cross-checks the profile">Developer mode</Button>
      {open && <Panel business={business} toast={toast} onChanged={onChanged} onClose={() => { setOpen(false); onChanged?.(); }} />}
    </>
  );
}

function Panel({ business, toast, onClose }) {
  const base = `/businesses/${business.id}/gbp-audit/dev-link`;
  const st = useApi(base);
  const [busy, error, run] = useAction();
  const d = st.data;
  const make = () => run('make', async () => { await api(base, { method: 'POST' }); await st.reload(true); toast?.(d?.enabled ? 'New link made: the old one no longer works' : 'Developer link made'); });
  const off = () => run('off', async () => { await api(base, { method: 'DELETE' }); await st.reload(true); toast?.('Link switched off'); });
  const copy = async (u) => { try { await navigator.clipboard.writeText(u); toast?.('Link copied'); } catch { toast?.('Select the link and copy it'); } };
  const onLocal = /^(localhost|127\.|192\.168\.|10\.)/.test(window.location.hostname);
  const links = d?.enabled ? [...(d.public ? [['Live link', d.url]] : []), ...(onLocal || !d.public ? [['Local link', `${window.location.origin}${d.path}`]] : [])] : [];
  return (
    <Modal open title="Developer mode: fixes with check boxes" onClose={onClose} width="max-w-2xl">
      <div className="space-y-3">
        <p className="text-13 text-slate-600">One address that lists every change from this audit with a <b>check box</b>. Whoever fixes the profile ticks each change when it is done and presses <b>Check again</b>: the profile is read again and each ticked change is cross-checked, so you see which are <b>verified fixed</b> and which are <b>still open</b>. No sign-in is needed, so share it only with the person fixing the profile.</p>
        {!d ? <SkList rows={1} avatar={false} /> : !d.enabled ? (
          <Button variant="primary" icon={Link2} busy={busy === 'make'} onClick={make}>Make the link</Button>
        ) : (
          <div className="space-y-2">
            {d.progress && d.progress.done > 0 && <div className="rounded-lg bg-slate-50 ring-1 ring-slate-200 px-3 py-2 text-13 text-slate-700"><b>{d.progress.done}</b> change{d.progress.done === 1 ? '' : 's'} ticked · <span className="text-emerald-700 font-semibold">{d.progress.verified} verified</span>{d.progress.still_open ? <> · <span className="text-red-700 font-semibold">{d.progress.still_open} still open</span></> : null}</div>}
            {links.map(([label, url]) => (
              <div key={label} className="flex flex-wrap items-center gap-2">
                <span className="w-20 shrink-0 text-12 font-semibold text-slate-600">{label}</span>
                <input readOnly value={url} onFocus={e => e.target.select()} className={`${inputCls} flex-1 min-w-[240px] font-mono text-12.5`} aria-label={`${label}`} />
                <Button icon={Copy} onClick={() => copy(url)}>Copy</Button>
                <a href={url} target="_blank" rel="noreferrer noopener"><Button icon={ExternalLink}>Open</Button></a>
              </div>))}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button size="sm" icon={RefreshCw} busy={busy === 'make'} onClick={make} title="Make a new link: the old one stops working at once">New link</Button>
              <Button size="sm" icon={Power} busy={busy === 'off'} onClick={off}>Switch off</Button>
            </div>
          </div>
        )}
        <ErrorNote>{error}</ErrorNote>
      </div>
    </Modal>
  );
}
