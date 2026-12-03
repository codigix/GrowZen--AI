// Runs on the GrowZen page only. The page talks to this script with window.postMessage; this script talks to the background worker.
// A long-lived port is kept open while a job runs so the worker is not stopped in the middle of it.
let port = null;
const toPage = (msg) => window.postMessage({ source: 'growzen-ext', ...msg }, window.location.origin);

window.addEventListener('message', (e) => {
  if (e.source !== window || e.origin !== window.location.origin || !e.data || e.data.source !== 'growzen-page') return;
  const m = e.data;
  if (m.type === 'ping') return toPage({ type: 'pong', version: chrome.runtime.getManifest().version });
  if (m.type === 'start') {
    try { port && port.disconnect(); } catch { /* already closed */ }
    port = chrome.runtime.connect({ name: 'job' });
    port.onMessage.addListener((r) => toPage(r));
    port.onDisconnect.addListener(() => { port = null; toPage({ type: 'closed' }); });
    port.postMessage({ type: 'start', urls: m.urls });
  }
  if (m.type === 'cancel' && port) port.postMessage({ type: 'cancel' });
});
toPage({ type: 'pong', version: chrome.runtime.getManifest().version });
