import React, { useState } from 'react';
import { useSeoBusiness } from './SeoUi';
import FixDrawer from './FixDrawer';

/** Opens the how-to-fix guide of change `id` in a panel on the right of the page you are on (never a new page or tab). Wrap the button or text that should open it. */
export default function FixLink({ id, className = '', children }) {
  const [biz] = useSeoBusiness();
  const [open, setOpen] = useState(false);
  if (id == null) return null;
  return (
    <>
      <span role="button" tabIndex={0} onClick={() => setOpen(true)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true); } }} className={`cursor-pointer ${className}`}>{children}</span>
      {open && biz && <FixDrawer b={biz} id={id} onClose={() => setOpen(false)} />}
    </>
  );
}
