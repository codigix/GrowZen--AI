import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { SeoShell, Card, Button, useSeoBusiness } from './SeoUi';
import { LocationPicker } from './GbpConnect';
import { api } from './seoApi';

/** Where Google sends the browser back after sign-in (via the SEO backend's callback). */
export default function ConnectResultPage() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const [, setBusiness] = useSeoBusiness();
  const q = new URLSearchParams(search);
  const connection = q.get('connection');
  const pending = q.get('pending');
  const [failed, setFailed] = useState('');
  const error = failed || q.get('error');
  const gbpPage = '/gmb-profile/onboarding';
  // Back from Google: the account is stored now, while signed in. Once only: Google's code works a single time.
  const sent = useRef('');
  useEffect(() => {
    if (!pending || sent.current === pending) return;
    sent.current = pending;
    api('/connections/google/complete', { method: 'POST', body: { pending } })
      .then((r) => navigate(r.purpose === 'gsc' ? `/domain-overview?gsc=connected&connection=${r.connection_id}` : `/connect-result?connection=${r.connection_id}`, { replace: true }))
      .catch((e) => setFailed(e.message || 'Google sign-in did not finish.'));
  }, [pending, navigate]);
  // Signed in: back to GMB onboarding, which lists every business on the account to choose from (not the dashboard).
  useEffect(() => {
    if (!connection || error) return;
    let from = null; // the onboarding screen the person left for Google, when they did
    try { from = sessionStorage.getItem('bevisibe:onboarding'); sessionStorage.removeItem('bevisibe:onboarding'); } catch (e) { /* private window */ }
    navigate(`${from === '/get-started' ? from : gbpPage}?connection=${connection}`, { replace: true });
  }, [connection, error, navigate]);
  return (
    <SeoShell title="Google account connected" subtitle="Choose which of its Business Profiles to add" hideSwitcher needsBusiness={false}>
      <Card className="max-w-3xl">
        {error ? (
          <div className="py-4">
            <div className="flex items-center gap-2 text-red-700 font-medium"><AlertTriangle size={16} /> Google sign-in did not finish</div>
            <p className="text-13 text-gray-700 mt-1">{error === 'access_denied' || error === 'cancelled' ? 'Access was not granted.' : error}</p>
            <Button className="mt-3" onClick={() => navigate(gbpPage)}>Try again</Button>
          </div>
        ) : connection ? (
          <div className="pt-2">
            <LocationPicker connectionId={connection} onImported={(out) => { if (out[0]) setBusiness(out[0].id); navigate(gbpPage); }} />
          </div>
        ) : <div className="py-6 text-13 text-gray-600">{pending ? 'Finishing the Google sign-in…' : 'Nothing to show.'}</div>}
      </Card>
    </SeoShell>
  );
}
