async function injectInto(tab) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      files: ['clicks.js'],
      injectImmediately: true,
    });
  } catch (err) {
    console.debug('[guard] no click watcher in tab', tab.id, err.message);
  }
}

export async function setUpTabs() {
  await chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS' });
  if ((await chrome.storage.session.get('tabsReady')).tabsReady) return;
  await chrome.storage.session.set({ tabsReady: true });
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  await Promise.all(tabs.filter((tab) => !tab.discarded).map(injectInto));
}
