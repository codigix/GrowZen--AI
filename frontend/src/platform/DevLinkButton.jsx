import React, { useState } from 'react';
import { Link2, Copy, ExternalLink, RefreshCw, Power } from 'lucide-react';
import { Button, Modal, ErrorNote, inputCls, useAction, SkList } from './SeoUi';
import { api, useApi } from './seoApi';

/** "Developer link": the address that opens this website's audit for its developer (no sign-in), where they can press Check again after a change. */
export default function DevLinkButton({ business, toast }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" icon={Link2} onClick={() => setOpen(true)} title="A link for your website developer: every issue with where to change it, and a button to check again">Developer link</Button>
      {open && <Panel business={business} toast={toast} onClose={() => setOpen(false)} />}
    </>
  );
}

function Panel({ business, toast, onClose }) {
  const base = `/businesses/${business.id}/audit/dev-link`;
  const st = useApi(base);
  const [busy, error, run] = useAction();
  const d = st.data;
  const make = () => run('make', async () => { await api(base, { method: 'POST' }); await st.reload(true); toast?.(d?.enabled ? 'New link made: the old one no longer works' : 'Developer link made'); });
  const off = () => run('off', async () => { await api(base, { method: 'DELETE' }); await st.reload(true); toast?.('Link switched off'); });
  const copy = async (u) => { try { await navigator.clipboard.writeText(u); toast?.('Link copied'); } catch { toast?.('Select the link and copy it'); } };
  const onLocal = /^(localhost|127\.|192\.168\.|10\.)/.test(window.location.hostname);
  const links = d?.enabled ? [...(d.public ? [['Live link', d.url]] : []), ...(onLocal || !d.public ? [['Local link', `${window.location.origin}${d.path}`]] : [])] : [];
  return (
    <Modal open title="Link for your website developer" onClose={onClose} width="max-w-2xl">
      <div className="space-y-3">
        <p className="text-13 text-slate-600">One address for the developer. <b>Fix steps</b> lists every Growth Plan fix the agent cannot do on this site, with numbered steps and the exact code or text to copy; the developer presses <b>Check now</b> on a fix and the live website is checked at once. <b>Audit findings</b> shows each audit issue with its page, why it matters and where to change it, with a <b>Check again</b> button. The new result also appears here in the software. No sign-in is needed, so share it only with the developer.</p>
        {!d ? <SkList rows={1} avatar={false} /> : !d.enabled ? (
          <Button variant="primary" icon={Link2} busy={busy === 'make'} onClick={make}>Make the link</Button>
        ) : (
          <div className="space-y-2">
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
