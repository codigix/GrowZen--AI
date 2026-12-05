import React from 'react';
import { Drawer } from './SeoUi';
import { Fix } from './GrowthFixPage';

/** The how-to-fix guide of one change, opened on the right of the page you are on: the exact change, ready to paste, and the live check that confirms it. */
export default function FixDrawer({ b, id, onClose }) {
  return (
    <Drawer open={id != null} onClose={onClose} title="How to fix it" subtitle="The exact change for your site, with the live check that confirms it" width="max-w-3xl">
      {id != null && <Fix key={id} b={b} id={String(id)} embedded />}
    </Drawer>
  );
}
