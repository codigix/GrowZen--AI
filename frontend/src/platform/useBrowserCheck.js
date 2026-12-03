import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './seoApi';

/** Checks pages that refuse the server, from the person's own browser through the GrowZen extension.
 * The extension opens each page in a background tab and sends back its finished HTML; each page is then checked on the server exactly like "From source". */
export default function useBrowserCheck({ base, target, onSaved, onNote }) {
  const [installed, setInstalled] = useState(false);
  const [run, setRun] = useState(null); // { total, done, working, missing, errors, failed, current, waiting }
  const live = useRef(false);

  useEffect(() => {
    const on = (e) => {
      const m = e.data;
      if (e.source !== window || !m || m.source !== 'growzen-ext') return;
      if (m.type === 'pong') setInstalled(true);
    };
    window.addEventListener('message', on);
    window.postMessage({ source: 'growzen-page', type: 'ping' }, window.location.origin);
    return () => window.removeEventListener('message', on);
  }, []);

  const start = useCallback((urls) => {
    const list = [...new Set(urls)].filter(Boolean);
    if (!list.length || live.current) return;
    live.current = true;
    const st = { total: list.length, done: 0, working: 0, missing: 0, errors: 0, failed: 0, current: '', waiting: false };
    setRun({ ...st });
    const upd = (p) => { Object.assign(st, p); setRun({ ...st }); };
    let chain = Promise.resolve();
    const finish = (cancelled) => {
      window.removeEventListener('message', on);
      chain = chain.then(async () => {
        live.current = false;
        setRun(null);
        onNote?.(`${cancelled ? 'Stopped. ' : ''}Checked ${st.done} of ${st.total} pages in your browser: ${st.working} working, ${st.missing} without your link${st.failed ? `, ${st.failed} could not be opened` : ''}.`);
        await onSaved?.();
      });
    };
    function on(e) {
      const m = e.data;
      if (e.source !== window || !m || m.source !== 'growzen-ext') return;
      if (m.type === 'opening') upd({ current: m.url, waiting: false });
      else if (m.type === 'waiting') upd({ waiting: true });
      else if (m.type === 'page') {
        if (!m.html) { upd({ done: st.done + 1, failed: st.failed + 1 }); return; }
        chain = chain.then(async () => {
          try {
            const r = await api(`${base}/from-html`, { method: 'POST', timeout: 60000, body: { url: m.url, html: m.html, target: (target || '').trim() || null } });
            const s = r.rows?.[0]?.state;
            upd({ done: st.done + 1, working: st.working + (s === 'working' ? 1 : 0), missing: st.missing + (s === 'link_missing' ? 1 : 0), errors: st.errors + (s === 'page_error' ? 1 : 0) });
          } catch { upd({ done: st.done + 1, failed: st.failed + 1 }); }
        });
      } else if (m.type === 'done') finish(m.cancelled);
      else if (m.type === 'closed' && live.current) finish(true);
    }
    window.addEventListener('message', on);
    window.postMessage({ source: 'growzen-page', type: 'start', urls: list }, window.location.origin);
  }, [base, target, onSaved, onNote]);

  const cancel = useCallback(() => window.postMessage({ source: 'growzen-page', type: 'cancel' }, window.location.origin), []);
  return { installed, run, start, cancel };
}
