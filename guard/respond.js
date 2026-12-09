import { urlSite } from './shared/sites.js';
import { claimFrom } from './claims.js';
import { clicksReady, hasActiveClaim, isClicked, ownTab, releaseTab, reserveTab, tabState } from './navigation.js';
import { bearsId, cookieSlot, savedCookie } from './record.js';
import {
  ACTIONABLE, addAction, addSignal, cached, getCredits, getIncidents, getSettings, loadCache, serialize, updateIncident,
} from './store.js';

const RELOAD_DELAY_MS = 1000;
const RELOAD_TIMEOUT_MS = 15000;
const MAX_RELOAD_WAITS = 15;
const LOAD_WAIT_MS = 8000;
const LOAD_EXTRA_MS = 500;
const RESTORE_LIMIT = { count: 3, windowMs: 10000 };
const RELOAD_LIMIT = { count: 3, windowMs: 60000 };

const history = new Map();

function withinLimit(key, { count, windowMs }) {
  const now = Date.now();
  const recent = (history.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= count) {
    history.set(key, recent);
    return false;
  }
  history.set(key, [...recent, now]);
  return true;
}

function nestedSites(url) {
  return [...new URL(url).searchParams.values()].filter((v) => /^https?:\/\//.test(v)).map(urlSite);
}

export async function stopHiddenTab(chain) {
  if (chain.stopping || ownTab(chain.tabId)) return;
  const { credits, settings } = cached().credits && cached().settings ? cached() : await loadCache();
  if (!settings.stopTab) return;
  await clicksReady;

  const claim = claimFrom(chain.urls);
  if (!claim) return;
  const sites = [...chain.urls.map(urlSite), ...chain.urls.flatMap(nestedSites)];
  const shop = sites.find((site) => Object.hasOwn(credits, site));
  if (!shop || credits[shop].affiliateId === claim.id || urlSite(chain.urls[0]) === shop) return;
  if (isClicked(chain)) return;

  const { hidden, hasOpener, createdAt } = tabState(chain.tabId);
  if (hidden.length === 0 || hasOpener || chain.stopping) return;
  chain.stopping = true;

  const requestedAt = Date.now();
  let closed = true;
  try {
    await chrome.tabs.remove(chain.tabId);
  } catch {
    closed = false;
  }
  const shopReached = chain.urls.some((url) => urlSite(url) === shop);

  await serialize(async () => {
    const credit = (await getCredits())[shop];
    if (!credit) return;
    const incident = await addSignal(shop, credit, {
      kind: 'tab', t: requestedAt, tabId: chain.tabId, claimed: claim.id, reasons: hidden,
    });
    if (closed) {
      await updateIncident(incident.id, (i) => { i.stop = { tabId: chain.tabId, shopReached }; });
      await addAction(incident.id, 'tab-stopped', {
        tabId: chain.tabId,
        openMs: requestedAt - createdAt,
        closeMs: Date.now() - requestedAt,
        shopReached,
      });
    }
    await respond(incident.id);
  });
}

function cookieUrl(c) {
  return `http${c.secure ? 's' : ''}://${c.domain.replace(/^\./, '')}${c.path}`;
}

function setCookie(c) {
  return chrome.cookies.set({
    url: cookieUrl(c),
    name: c.name,
    value: c.value,
    path: c.path,
    secure: c.secure,
    httpOnly: c.httpOnly,
    sameSite: c.sameSite,
    storeId: c.storeId,
    ...(c.hostOnly ? {} : { domain: c.domain }),
    ...(c.session ? {} : { expirationDate: c.expirationDate }),
  });
}

async function currentCookie(target) {
  const cookies = await chrome.cookies.getAll({ domain: target.domain.replace(/^\./, ''), name: target.name });
  const found = cookies.find((c) => cookieSlot(c) === target.slot);
  return found ? savedCookie(found, target.role) : null;
}

async function contest(incident, reason) {
  if (incident.actions.some((a) => a.type === 'contested')) return;
  await addAction(incident.id, 'contested', { reason });
}

async function restoreCookies(incident, credit) {
  const signals = new Map(incident.signals.filter((s) => s.kind === 'cookie').map((s) => [s.slot, s]));
  for (const signal of signals.values()) {
    const current = await currentCookie(signal);
    const saved = credit.snapshot.find((c) => c.slot === signal.slot);

    if (saved) {
      if (current?.creditId === saved.creditId) continue;
      if (!saved.written || !bearsId(saved.value, credit.affiliateId) || (!saved.session && saved.expirationDate * 1000 < Date.now())) continue;
    } else if (!current || signal.role !== 'shop' || !bearsId(current.value, incident.hijacker)) {
      continue;
    }

    if (!withinLimit(`cookie|${signal.slot}`, RESTORE_LIMIT)) {
      await contest(incident, `${signal.name} keeps changing`);
      continue;
    }
    try {
      if (saved) await setCookie(saved);
      else await chrome.cookies.remove({ url: cookieUrl(current), name: current.name, storeId: current.storeId });
      await addAction(incident.id, saved ? 'cookie-restored' : 'cookie-removed', {
        name: signal.name, domain: signal.domain, slot: signal.slot, ms: Date.now() - signal.t,
      });
    } catch (err) {
      await addAction(incident.id, 'cookie-failed', { name: signal.name, error: String(err?.message || err) });
    }
  }
}

export function unresolved(incident) {
  const shopCookies = incident.signals.filter((s) => s.kind === 'cookie' && s.role === 'shop');
  const fixed = (s) => incident.actions.some((a) => a.slot === s.slot && /^cookie-(restored|removed)$/.test(a.type));
  if (shopCookies.length) return !shopCookies.every(fixed);

  const otherPaths = incident.signals.some((s) => s.kind === 'frame' || s.unseen
    || (s.kind === 'tab' && s.tabId !== incident.stop?.tabId));
  return otherPaths || !incident.stop || incident.stop.shopReached;
}

function needsReload(incident, settings) {
  if (incident.reloadStartedAt || incident.actions.some((a) => a.type === 'contested')) return false;
  return settings.strict || unresolved(incident);
}

export async function creditTaken(credit) {
  for (const saved of credit.snapshot) {
    if (saved.role !== 'shop' || !saved.written || !bearsId(saved.value, credit.affiliateId)) continue;
    const current = await currentCookie(saved);
    if (current && !bearsId(current.value, credit.affiliateId)) return true;
  }
  return false;
}

export async function respond(incidentId) {
  const incident = (await getIncidents()).find((i) => i.id === incidentId);
  if (!incident || !ACTIONABLE.has(incident.confidence)) return;
  const credit = (await getCredits())[incident.shop];
  if (!credit || credit.affiliateId !== incident.creator) return;

  const settings = await getSettings();
  if (settings.restoreCookie) await restoreCookies(incident, credit);
  if (settings.reloadLink) scheduleReload(incidentId);
}

function scheduleReload(incidentId, waits = 0) {
  setTimeout(() => serialize(() => maybeReload(incidentId, waits)), RELOAD_DELAY_MS);
}

async function maybeReload(incidentId, waits) {
  const incident = (await getIncidents()).find((i) => i.id === incidentId);
  const settings = await getSettings();
  if (!incident || !settings.reloadLink || !ACTIONABLE.has(incident.confidence)) return;
  if (!needsReload(incident, settings)) return;

  const tabs = incident.signals.filter((s) => s.tabId != null).map((s) => s.tabId);
  if (tabs.some(hasActiveClaim) && waits < MAX_RELOAD_WAITS) {
    scheduleReload(incidentId, waits + 1);
    return;
  }

  const credit = (await getCredits())[incident.shop];
  if (!credit || credit.affiliateId !== incident.creator) return;
  if (!withinLimit(`reload|${incident.shop}`, RELOAD_LIMIT)) {
    await contest(incident, 'too many reloads');
    return;
  }
  await startReload(incident, credit);
}

async function startReload(incident, credit) {
  await updateIncident(incident.id, (i) => { i.reloadStartedAt = Date.now(); });
  reloadLink(incident.shop, credit).then(
    (ok) => serialize(() => addAction(incident.id, ok ? 'link-reloaded' : 'reload-failed')),
    (err) => serialize(() => addAction(incident.id, 'reload-failed', { error: String(err?.message || err) })),
  );
}

const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function waitForLoad(tabId) {
  const until = Date.now() + LOAD_WAIT_MS;
  while (Date.now() < until) {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) return;
    if (tab.status === 'complete') break;
    await sleep(100);
  }
  await sleep(LOAD_EXTRA_MS);
}

async function reloadLink(shop, credit) {
  const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
  const landed = reserveTab(tab.id, { shop, sourcePage: credit.sourcePage, affiliateId: credit.affiliateId });
  const timeout = sleep(RELOAD_TIMEOUT_MS).then(() => false);
  try {
    await chrome.tabs.update(tab.id, { url: credit.originalUrl });
    const ok = await Promise.race([landed, timeout]);
    if (!ok) {
      // Where the tab stopped tells a slow network apart from a navigation that never started.
      const stuck = await chrome.tabs.get(tab.id).catch(() => null);
      throw new Error(stuck ? `timed out at ${stuck.pendingUrl || stuck.url} (${stuck.status})` : 'the tab was closed');
    }
    await waitForLoad(tab.id);
    return ok;
  } finally {
    releaseTab(tab.id);
    const current = await chrome.tabs.get(tab.id).catch(() => null);
    if (current && !current.active) await chrome.tabs.remove(tab.id).catch(() => {});
  }
}

export async function restoreByHand(incidentId) {
  const incident = (await getIncidents()).find((i) => i.id === incidentId);
  if (!incident) throw new Error('Incident not found');
  const credit = (await getCredits())[incident.shop];
  if (!credit || credit.affiliateId !== incident.creator) throw new Error('That credit is no longer remembered');
  await addAction(incident.id, 'requested-by-user');
  await restoreCookies(incident, credit);
  await startReload(incident, credit);
}
