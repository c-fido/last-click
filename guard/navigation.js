import { hiddenReasons } from './shared/tabWatcher.js';
import { urlSite } from './shared/sites.js';
import { claimFrom, withoutHash } from './claims.js';

const TICKET_MS = 15000;
const SAVED_CLICK_MS = 5000;
const CLIENT_REDIRECT_MS = 5000;
const SLACK_MS = 100;
const FILTER = { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'sub_frame'] };

let tickets = [];
const chains = new Map();
const latestMain = new Map();
const lastUser = new Map();
const newTabs = new Map();
const navSources = new Map();
const windows = new Map();
const ownTabs = new Map();
const lastRequest = new Map();

function remember({ id, href, page, t }, tabId, sourcePage) {
  if (!/^https?:/.test(href || '')) return;
  const now = Date.now();
  tickets = tickets.filter((x) => now - x.t < TICKET_MS);
  const known = tickets.find((x) => x.id === id);
  if (known) {
    if (tabId != null) Object.assign(known, { tabId, sourcePage });
    return;
  }
  if (now - t < TICKET_MS) tickets.push({ id, tabId, href: withoutHash(href), sourcePage: sourcePage || page, t: Math.min(t, now) });
}

export function addTicket(click, sender) {
  if (!sender.tab) return;
  remember(click, sender.tab.id, (sender.frameId === 0 ? sender.url : sender.tab.url) || click.page);
}

export const clicksReady = chrome.storage.session.get('lastClick')
  .then(({ lastClick }) => { if (lastClick) remember(lastClick, null); })
  .catch((err) => console.error('[guard]', err));

chrome.storage.session.onChanged.addListener(({ lastClick }) => {
  if (lastClick?.newValue) remember(lastClick.newValue, null);
});

function findTicket(chain) {
  const own = ownTabs.get(chain.tabId);
  if (own) return { sourcePage: own.sourcePage, own };
  const tabs = [chain.tabId, navSources.get(chain.tabId)];
  return tickets.find((x) => !x.used
    && x.href === chain.urls[0]
    && (tabs.includes(x.tabId)
      ? Math.abs(chain.start - x.t) < TICKET_MS
      : x.tabId == null && Math.abs(chain.start - x.t) < SAVED_CLICK_MS));
}

export function isClicked(chain) {
  return navSources.has(chain.tabId) || tickets.some((x) => !x.used && x.href === chain.urls[0]);
}

export const ownTab = (tabId) => ownTabs.get(tabId);

export function reserveTab(tabId, own) {
  return new Promise((resolve) => ownTabs.set(tabId, { ...own, resolve }));
}

export function releaseTab(tabId) {
  ownTabs.delete(tabId);
}

export function hasActiveClaim(tabId) {
  return [...chains.values()].some((c) => c.tabId === tabId && claimFrom(c.urls));
}

export function tabState(tabId) {
  const info = newTabs.get(tabId);
  if (!info || navSources.has(tabId)) return { hidden: [], createdAt: info?.createdAt };
  return {
    hidden: hiddenReasons(info.tab, windows.get(info.tab.windowId)),
    hasOpener: info.tab.openerTabId != null,
    createdAt: info.createdAt,
  };
}

export function visibleChainFor(event, site) {
  return [...latestMain.values()].some((chain) => event.t >= chain.start
    && event.t <= chainEnd(chain)
    && claimFrom(chain.urls)
    && chain.urls.some((url) => urlSite(url) === site)
    && tabState(chain.tabId).hidden.length === 0);
}

export function requestSeen(site, t) {
  return Math.abs((lastRequest.get(site) ?? -Infinity) - t) < 2000;
}

function chainEnd(chain) {
  if (chain.committedAt) return chain.committedAt + SLACK_MS;
  if (chain.endedAt) return chain.endedAt + SLACK_MS;
  return Infinity;
}

export function userChains() {
  return [...latestMain.values()]
    .map((chain) => ({ chain, ticket: chain.ticket || findTicket(chain) }))
    .filter(({ ticket }) => ticket)
    .map(({ chain, ticket }) => ({
      urls: chain.urls,
      sourcePage: ticket.sourcePage,
      start: chain.start,
      end: chainEnd(chain),
    }));
}

async function reasonsFor(tabId, transition) {
  if (['reload', 'typed', 'auto_bookmark'].includes(transition)) return [];
  await newTabs.get(tabId)?.win;
  return tabState(tabId).hidden;
}

export function watchNavigation({ onLanding, onFrame, onMainRequest, onOwnLanding }) {
  chrome.windows.onCreated.addListener((win) => windows.set(win.id, win));
  chrome.windows.onRemoved.addListener((id) => setTimeout(() => windows.delete(id), 5000));

  chrome.tabs.onCreated.addListener((tab) => {
    const win = chrome.windows.get(tab.windowId)
      .then((w) => { if (!windows.has(w.id)) windows.set(w.id, w); })
      .catch(() => {});
    newTabs.set(tab.id, { tab, win, createdAt: Date.now() });
    const retry = () => {
      const chain = latestMain.get(tab.id);
      if (chain && !chain.endedAt) onMainRequest(chain);
    };
    retry();
    win.then(retry);
  });

  chrome.tabs.onRemoved.addListener((tabId) => {
    setTimeout(() => {
      for (const map of [newTabs, navSources, latestMain, lastUser]) map.delete(tabId);
    }, 5000);
  });

  chrome.webNavigation.onCreatedNavigationTarget.addListener((d) => {
    navSources.set(d.tabId, d.sourceTabId);
  });

  chrome.webRequest.onBeforeRequest.addListener((d) => {
    if (d.tabId < 0) return;
    let chain = chains.get(d.requestId);
    if (!chain) {
      chain = { tabId: d.tabId, start: Date.now(), urls: [] };
      chains.set(d.requestId, chain);
    }
    chain.urls.push(withoutHash(d.url));
    if (d.type === 'main_frame') {
      latestMain.set(d.tabId, chain);
      onMainRequest(chain);
    }
    else onFrame({ tabId: d.tabId, urls: [...chain.urls], t: Date.now() });
  }, FILTER);

  chrome.webRequest.onBeforeRequest.addListener((d) => {
    if (d.tabId >= 0 && !ownTabs.has(d.tabId)) lastRequest.set(urlSite(d.url), Date.now());
  }, { urls: FILTER.urls });

  const finish = (d) => {
    const chain = chains.get(d.requestId);
    if (chain) chain.endedAt = Date.now();
    chains.delete(d.requestId);
  };
  chrome.webRequest.onCompleted.addListener(finish, FILTER);
  chrome.webRequest.onErrorOccurred.addListener(finish, FILTER);

  chrome.webNavigation.onCommitted.addListener(async (d) => {
    if (d.frameId !== 0 || !/^https?:/.test(d.url)) return;
    const chain = latestMain.get(d.tabId);
    if (!chain || chain.committedAt || chain.urls.at(-1) !== withoutHash(d.url)) return;

    const now = Date.now();
    chain.committedAt = now;
    await clicksReady;
    let urls = [...chain.urls];
    let sourcePage = null;
    const previous = lastUser.get(d.tabId);
    lastUser.delete(d.tabId);

    const ticket = chain.ticket || findTicket(chain);
    if (ticket?.own) {
      chain.ticket = ticket;
      lastUser.set(d.tabId, { t: now, urls, sourcePage: ticket.sourcePage });
      onOwnLanding({
        urls: previous ? [...previous.urls, ...urls] : urls, sourcePage: ticket.sourcePage, t: now, start: chain.start, tabId: d.tabId,
      }, ticket.own);
      return;
    }
    if (ticket) {
      chain.ticket = ticket;
      ticket.used = true;
      sourcePage = ticket.sourcePage;
    } else if (previous && d.transitionQualifiers.includes('client_redirect') && now - previous.t < CLIENT_REDIRECT_MS) {
      urls = [...previous.urls, ...urls];
      sourcePage = previous.sourcePage;
      chain.ticket = { sourcePage };
    }
    if (sourcePage) lastUser.set(d.tabId, { t: now, urls, sourcePage });

    onLanding({
      tabId: d.tabId,
      urls,
      sourcePage,
      t: now,
      start: chain.start,
      reasons: sourcePage ? [] : await reasonsFor(d.tabId, d.transitionType),
      transition: [d.transitionType, ...d.transitionQualifiers].join('+'),
    });
  });
}
