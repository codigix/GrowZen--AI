// Opens each page in a background tab of the person's own browser, waits for it to finish loading, reads the finished page and closes the tab.
// One page at a time with a gap, like a person would. A page that shows a "verify you are human" check is brought to the front so it can be solved once.
const GAP_MS = 2500;       // pause between pages
const SETTLE_MS = 2500;    // let the page's own scripts finish after it loads
const LOAD_TIMEOUT = 45000;
const HUMAN_WAIT = 120000; // time to solve a verification check

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const looksLikeCheck = (html, title) => /just a moment|verify you are human|attention required|checking your browser|are you a robot|captcha/i.test(`${title} ${html.slice(0, 4000)}`);

function waitLoaded(tabId) {
  return new Promise((resolve) => {
    const t = setTimeout(done, LOAD_TIMEOUT);
    function done() { clearTimeout(t); chrome.tabs.onUpdated.removeListener(on); resolve(); }
    function on(id, info) { if (id === tabId && info.status === 'complete') done(); }
    chrome.tabs.onUpdated.addListener(on);
    chrome.tabs.get(tabId).then((tab) => { if (tab.status === 'complete') done(); }).catch(done);
  });
}

async function readTab(tabId) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: () => ({ html: document.documentElement.outerHTML, title: document.title, url: location.href }) });
  return res.result;
}

async function readPage(url, post) {
  let tab;
  try {
    tab = await chrome.tabs.create({ url, active: false });
    await waitLoaded(tab.id);
    await sleep(SETTLE_MS);
    let page = await readTab(tab.id);
    if (looksLikeCheck(page.html, page.title)) {  // wait for a person to solve it, once
      post({ type: 'waiting', url });
      await chrome.tabs.update(tab.id, { active: true });
      const until = Date.now() + HUMAN_WAIT;
      while (Date.now() < until) {
        await sleep(3000);
        try { page = await readTab(tab.id); } catch { break; }
        if (!looksLikeCheck(page.html, page.title)) break;
      }
      if (looksLikeCheck(page.html, page.title)) return { url, error: 'The site showed a human check that was not solved in time.' };
    }
    return { url, html: page.html, finalUrl: page.url };
  } catch (e) {
    return { url, error: String((e && e.message) || e).slice(0, 160) };
  } finally {
    if (tab) chrome.tabs.remove(tab.id).catch(() => { });
  }
}

chrome.runtime.onConnect.addListener((port) => {
  let cancelled = false;
  let open = true;
  const post = (m) => { if (open) { try { port.postMessage(m); } catch { open = false; } } };
  port.onDisconnect.addListener(() => { open = false; cancelled = true; });
  port.onMessage.addListener(async (m) => {
    if (m.type === 'cancel') { cancelled = true; return; }
    if (m.type !== 'start') return;
    const urls = (m.urls || []).slice(0, 500);
    for (let i = 0; i < urls.length && !cancelled; i++) {
      post({ type: 'opening', url: urls[i], index: i, total: urls.length });
      const r = await readPage(urls[i], post);
      post({ type: 'page', index: i, total: urls.length, ...r });
      if (i < urls.length - 1) await sleep(GAP_MS);
    }
    post({ type: 'done', cancelled });
  });
});
