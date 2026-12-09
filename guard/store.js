const MERGE_MS = 5000;
const MAX_INCIDENTS = 200;
const CREDIT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const DEFAULT_SETTINGS = { stopTab: true, restoreCookie: true, reloadLink: true, strict: false };
export const ACTIONABLE = new Set(['high', 'likely']);

let queue = Promise.resolve();
const cache = { credits: null, settings: null };

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.credits) cache.credits = fresh(changes.credits.newValue ?? {});
  if (changes.settings) cache.settings = { ...DEFAULT_SETTINGS, ...changes.settings.newValue };
});

export function serialize(task) {
  const run = queue.then(task);
  queue = run.catch((err) => console.error('[guard]', err));
  return run;
}

async function read(key, fallback) {
  return (await chrome.storage.local.get(key))[key] ?? fallback;
}

function fresh(credits) {
  return Object.fromEntries(Object.entries(credits).filter(([, c]) => Date.now() - c.clickedAt < CREDIT_MAX_AGE_MS));
}

export async function getCredits() {
  return fresh(await read('credits', {}));
}

export async function setCredits(credits) {
  cache.credits = credits;
  await chrome.storage.local.set({ credits });
}

export async function getSettings() {
  return { ...DEFAULT_SETTINGS, ...(await read('settings', {})) };
}

export async function setSettings(update) {
  const settings = await getSettings();
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (typeof update[key] === 'boolean') settings[key] = update[key];
  }
  cache.settings = settings;
  await chrome.storage.local.set({ settings });
}

export async function loadCache() {
  cache.credits ??= await getCredits();
  cache.settings ??= await getSettings();
  return cache;
}

export const cached = () => cache;
export async function getIncidents() {
  return (await read('incidents', [])).map((i) => ({ ...i, actions: i.actions ?? [] }));
}

export function knownHijack(incidents, shop, slot, claimed) {
  return incidents.some((i) => i.shop === shop && i.signals.some((s) => s.slot === slot && s.claimed === claimed));
}

export const clearIncidents = () => chrome.storage.local.set({ incidents: [] });

export function confidence(signals) {
  if (signals.some((s) => s.kind === 'tab' || s.kind === 'frame' || s.viaExtension)) return 'high';
  if (signals.some((s) => s.kind === 'navigation' || s.via === 'navigation')) return 'unverified';
  if (signals.some((s) => s.kind === 'cookie' && s.role === 'shop')) return 'high';
  if (signals.some((s) => s.unseen)) return 'likely';
  return 'possible';
}

const identity = (s) => [s.kind, s.tabId, s.slot, s.claimed].join('|');

export async function addSignal(shop, credit, signal, { attachOnly = false } = {}) {
  const incidents = await getIncidents();
  let incident = incidents.findLast((i) => i.shop === shop
    && i.creator === credit.affiliateId
    && Math.abs(signal.t - i.lastT) <= MERGE_MS
    && !(i.reloadStartedAt && signal.t > i.reloadStartedAt));

  if (!incident && attachOnly) return null;
  if (!incident) {
    incident = {
      id: crypto.randomUUID(),
      shop,
      creator: credit.affiliateId,
      hijacker: signal.claimed,
      t: signal.t,
      lastT: signal.t,
      signals: [],
      actions: [],
    };
    incidents.push(incident);
  }

  const same = incident.signals.find((s) => identity(s) === identity(signal));
  if (!same) incident.signals.push(signal);
  else if (signal.unseen) same.unseen = true;
  incident.lastT = Math.max(incident.lastT, signal.t);
  incident.confidence = confidence(incident.signals);
  await chrome.storage.local.set({ incidents: incidents.slice(-MAX_INCIDENTS) });
  return incident;
}

export async function updateIncident(id, change) {
  const incidents = await getIncidents();
  const incident = incidents.find((i) => i.id === id);
  if (!incident) return null;
  change(incident);
  await chrome.storage.local.set({ incidents });
  return incident;
}

export function addAction(id, type, detail = {}) {
  return updateIncident(id, (i) => i.actions.push({ type, t: Date.now(), ...detail }));
}
