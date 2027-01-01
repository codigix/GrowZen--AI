import { useEffect, useState } from 'react';
import { api } from './seoApi';

/** One banner for the paid Apify service. Silent while everything is fine; says plainly when keyword/competitor numbers can't be read and why. Data comes from GET /apify/status. */
export default function PaidServicesNotice() {
  const [s, setS] = useState(null);
  useEffect(() => {
    let live = true;
    api('/apify/status', { quiet: true }).then((r) => live && setS(r)).catch(() => {});
    return () => { live = false; };
  }, []);
  if (!s || s.state === 'ok') return null;
  const bad = s.state === 'exhausted' || s.state === 'not_set';
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${bad ? 'border-red-200 bg-red-50 text-red-800' : 'border-amber-200 bg-amber-50 text-amber-800'}`}>
      <b>{bad ? 'Paid data is unavailable.' : 'Paid data is running low.'}</b> {s.message}
      {bad && ' Keyword and traffic numbers will show "not measured" until credit is added or a limit resets.'}
    </div>
  );
}
