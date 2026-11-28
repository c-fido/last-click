import { hiddenReasons } from './shared/tabWatcher.js';
import { withoutHash } from './claims.js';

const TICKET_MS = 15000;
const CLIENT_REDIRECT_MS = 5000;
const SLACK_MS = 100;
const FILTER = { urls: ['http://*/*', 'https://*/*'], types: ['main_frame', 'sub_frame'] };

let tickets = [];
const chains = new Map();
const latestMain = new Map();
const lastUser = new Map();
const newTabs = new Map();
const navSources = new Map();

export function addTicket({ href, page, t }, sender) {
  if (!sender.tab || !/^https?:/.test(href || '')) return;
  const now = Date.now();
  const sourcePage = sender.frameId === 0 ? (sender.url || page) : (sender.tab.url || page);
  tickets = tickets.filter((x) => now - x.t < TICKET_MS);
  tickets.push({ tabId: sender.tab.id, href: withoutHash(href), sourcePage, t: Math.min(t, now) });
}

function findTicket(chain) {
  const tabs = [chain.tabId, navSources.get(chain.tabId)];
  return tickets.find((x) => tabs.includes(x.tabId)
    && x.href === chain.urls[0]
    && Math.abs(chain.start - x.t) < TICKET_MS);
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

async function reasonsFor(tabId) {
  const info = newTabs.get(tabId);
  if (!info || navSources.has(tabId)) return [];
  return hiddenReasons(info.tab, await info.win);
}

export function watchNavigation({ onLanding, onFrame }) {
  chrome.tabs.onCreated.addListener((tab) => {
    newTabs.set(tab.id, { tab, win: chrome.windows.get(tab.windowId).catch(() => null) });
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
    if (d.type === 'main_frame') latestMain.set(d.tabId, chain);
    else onFrame({ tabId: d.tabId, urls: [...chain.urls], t: Date.now() });
  }, FILTER);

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
    let urls = [...chain.urls];
    let sourcePage = null;
    const previous = lastUser.get(d.tabId);
    lastUser.delete(d.tabId);

    const ticket = findTicket(chain);
    if (ticket) {
      chain.ticket = ticket;
      tickets = tickets.filter((x) => x !== ticket);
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
      reasons: sourcePage ? [] : await reasonsFor(d.tabId),
      transition: [d.transitionType, ...d.transitionQualifiers].join('+'),
    });
  });
}
