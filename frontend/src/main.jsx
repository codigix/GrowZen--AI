import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, useLocation } from 'react-router-dom';
import App from './App';
import './index.css';
import { armLoader } from './pageLoader';
import { installClipboardFallback } from './clipboardFallback';
import ExportHost from './platform/ExportHost';

armLoader();
function LoaderOnRoute() { const { pathname } = useLocation(); React.useEffect(() => { armLoader(); }, [pathname]); return null; }
installClipboardFallback(); // copy buttons also work when the app is opened on a plain-http network address

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <LoaderOnRoute />
      <App />
      <ExportHost />
    </BrowserRouter>
  </React.StrictMode>
);
