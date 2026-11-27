const SHOP = 'http://shop.localhost:3003';
const NETWORK = 'http://network.localhost:3002';
const HIJACK_AFF = 'HONEY';
const CLOSE_TIMEOUT_MS = 5000;

const hijackUrl = () => {
  const url = new URL('/click', NETWORK);
  url.searchParams.set('aff', HIJACK_AFF);
  url.searchParams.set('dest', `${SHOP}/landing`);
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
      await (hijackers[variant] || hijackers.bgTab)();
      sendResponse({ variant, ok: true });
    } catch (err) {
      sendResponse({ variant, ok: false, error: String(err) });
    }
  })();

  return true;
});
