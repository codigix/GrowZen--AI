import React from 'react';
import { SeoShell } from './SeoUi';
import BacklinkAudit from './BacklinkAudit';

/** The Backlink Audit is a page of its own (like the Website Audit): it is not one of the Backlinks tabs. */
export default function BacklinkAuditPage() {
  return (
    <SeoShell step="links" title="Backlink Audit" hideTitle>
      {(b) => <BacklinkAudit b={b} />}
    </SeoShell>
  );
}
