import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { SeoShell, useToast, useSeoBusiness } from './SeoUi';
import { api } from './seoApi';
import { GbpAccounts } from './GbpAccounts';
import CreateOnGoogle from './GbpCreate';
import GmbOnboardingGuide from './GmbOnboardingGuide';

/** Own sidebar page for connecting Google accounts to projects (GMB > Growth Plan > GMB Onboarding). */
function CreateForSelected({ open, onClose, toast }) {
  const [b] = useSeoBusiness();
  return b ? <CreateOnGoogle b={b} open={open} onClose={onClose} toast={toast} newOnly /> : null;
}

export default function GmbOnboardingPage() {
  const navigate = useNavigate();
  const [, setBusiness] = useSeoBusiness();
  const [addOpen, setAddOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const addRef = useRef(null);
  const [toast, toastNode] = useToast();
  // Opens Google's sign-in (the account chooser, so any account can be added); Google returns to /connect-result.
  const connect = async () => { try { const { url } = await api('/connections/google/start?account=other'); window.location.href = url; } catch (e) { toast(e.message || 'Could not start Google sign-in'); } };
  const openBusiness = (id) => { setBusiness(id); navigate('/gmb-profile/project'); };
  return (
    <>
      <SeoShell title="GMB Onboarding" subtitle="Connect Google accounts, give permissions and add each business location to a project" needsBusiness={false} hideSwitcher portfolio>
        {(b) => (
          <div className="space-y-5">
            <GmbOnboardingGuide canCreate={Boolean(b)} onConnect={connect}
              onFind={() => { setAddOpen(o => !o); setTimeout(() => addRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }}
              onCreate={() => setCreateOpen(true)} onOpenBusiness={openBusiness} onDashboard={() => navigate('/gmb-profile/overview')} toast={toast} />
            <div ref={addRef} className="scroll-mt-24">
              <GbpAccounts business={b} toast={toast} open={addOpen} onToggle={() => setAddOpen(false)} onOpenBusiness={openBusiness} />
            </div>
          </div>
        )}
      </SeoShell>
      <CreateForSelected open={createOpen} onClose={() => setCreateOpen(false)} toast={toast} />
      {toastNode}
    </>
  );
}
