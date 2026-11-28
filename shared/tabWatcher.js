import { logEvent } from './eventStore.js';
import { matchAffiliate } from './affiliateRules.js';

const SUSPICION_DELAY_MS = 750;
const createdAt = new Map();
const navTargets = new Set();
const removedEarly = new Set();

export function watchTabs(onSuspicious) {
  chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => {
    navTargets.add(d.tabId);
    logEvent('nav-target', {
      sourceTabId: d.sourceTabId,
      sourceFrameId: d.sourceFrameId,
      tabId: d.tabId,
      url: d.url,
      affiliate: matchAffiliate(d.url),
    });
  });

  chrome.tabs.onCreated.addListener((tab) => {
    const url = tab.pendingUrl || tab.url || '';
    createdAt.set(tab.id, Date.now());
    const windowInfo = chrome.windows.get(tab.windowId).catch(() => null);

    logEvent('tab-created', {
      tabId: tab.id,
      windowId: tab.windowId,
      openerTabId: tab.openerTabId ?? null,
      active: tab.active,
      url,
      affiliate: matchAffiliate(url),
    });

    setTimeout(async () => {
      const event = await checkSuspicious(tab, url, await windowInfo);
      if (event) onSuspicious?.(event);
    }, SUSPICION_DELAY_MS);
  });

  chrome.tabs.onRemoved.addListener((tabId, info) => {
    const born = createdAt.get(tabId);
    createdAt.delete(tabId);
    if (born && Date.now() - born < SUSPICION_DELAY_MS) removedEarly.add(tabId);
    logEvent('tab-removed', {
      tabId,
      windowId: info.windowId,
      windowClosing: info.isWindowClosing,
      lifetimeMs: born ? Date.now() - born : null,
    });
  });

  chrome.windows.onCreated.addListener((win) => {
    logEvent('window-created', {
      windowId: win.id,
      windowType: win.type,
      state: win.state,
      focused: win.focused,
      width: win.width ?? null,
      height: win.height ?? null,
    });
  });
}

async function checkSuspicious(tab, createdUrl, win) {
  const fromPage = navTargets.has(tab.id);
  const shortLived = removedEarly.has(tab.id);
  navTargets.delete(tab.id);
  removedEarly.delete(tab.id);
  if (fromPage || tab.openerTabId != null) return null;

  const reasons = tabReasons(tab, win);
  if (reasons.length === 0) return null;
  if (shortLived) reasons.push('short-lived');

  let url = createdUrl;
  try {
    url = (await chrome.tabs.get(tab.id)).url || createdUrl;
  } catch {}

  const event = {
    tabId: tab.id,
    windowId: tab.windowId,
    url,
    createdUrl,
    reasons,
    affiliate: matchAffiliate(createdUrl) || matchAffiliate(url),
  };
  logEvent('suspicious-tab', event);
  return event;
}

export function hiddenReasons(tab, win) {
  const reasons = [];
  if (tab.active === false) reasons.push('background');
  if (win && win.type === 'popup' && !win.focused) reasons.push('unfocused-popup');
  if (win && win.state === 'minimized') reasons.push('minimized');
  return reasons;
}

export function tabReasons(tab, win) {
  if (tab.openerTabId != null) return [];
  const reasons = hiddenReasons(tab, win);
  return reasons.length ? ['no-opener', ...reasons] : [];
}
