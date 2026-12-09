const SHOP = 'http://shop.localhost:3003';
const NETWORK = 'http://network.localhost:3002';
const HIJACK_AFF = 'HONEY';
const CLOSE_TIMEOUT_MS = 5000;

const hijackUrl = (dest = `${SHOP}/landing`) => {
  const url = new URL('/click', NETWORK);
  url.searchParams.set('aff', HIJACK_AFF);
  url.searchParams.set('dest', dest);
  return url.toString();
};

async function getVariant() {
  try {
    const res = await fetch(`${SHOP}/config`, { cache: 'no-store' });
    return (await res.json()).variant;
  } catch {
    return 'bgTab';
  }
}

function closeWhenLoaded(tabId, close) {
  return new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      clearTimeout(timer);
      close().catch(() => {}).finally(resolve);
    };
    const onUpdated = (id, info, tab) => {
      if (id === tabId && info.status === 'complete' && tab.url?.startsWith(SHOP)) finish();
    };
    const timer = setTimeout(finish, CLOSE_TIMEOUT_MS);
    chrome.tabs.onUpdated.addListener(onUpdated);
  });
}

const hijackers = {
  async bgTab() {
    const tab = await chrome.tabs.create({ url: hijackUrl(), active: false });
    await closeWhenLoaded(tab.id, () => chrome.tabs.remove(tab.id));
  },

  async popup() {
    const win = await chrome.windows.create({
      url: hijackUrl(),
      type: 'popup',
      focused: false,
      width: 120,
      height: 120,
      left: 0,
      top: 0,
    });
    await closeWhenLoaded(win.tabs[0].id, () => chrome.windows.remove(win.id));
  },

  async fetch() {
    await fetch(hijackUrl(), { credentials: 'include' });
  },

  // What real Honey did on Sephora: the visible tab goes through the extension's redirect and back.
  async sameTab(tabId) {
    const url = new URL(hijackUrl(`${SHOP}/landing?next=/checkout`));
    url.pathname = '/ext';
    await chrome.tabs.update(tabId, { url: url.toString() });
  },
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'HIJACK') return false;

  (async () => {
    const variant = await getVariant();
    if (variant === 'iframe') {
      sendResponse({ variant, iframeUrl: hijackUrl() });
      return;
    }
    try {
      await (hijackers[variant] || hijackers.bgTab)(sender.tab.id);
      sendResponse({ variant, ok: true });
    } catch (err) {
      sendResponse({ variant, ok: false, error: String(err) });
    }
  })();

  return true;
});
