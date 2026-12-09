import { creditTaken, unresolved } from './respond.js';
import { ACTIONABLE, getCredits, getIncidents, getSettings } from './store.js';

const SETTLE_MS = 1500;
const MAX_WAITS = 15;
const QUIET_MS = 30000;
const MAX_TEXT = 40;

const timers = new Map();
const shown = new Map();
const lastByShop = new Map();

function clip(text) {
  const clean = String(text ?? '').replace(/[^\x21-\x7e]+/g, ' ').trim() || 'Something';
  return clean.length > MAX_TEXT ? `${clean.slice(0, MAX_TEXT - 1)}…` : clean;
}

function outcome(incident, taken) {
  const did = (type) => incident.actions.some((a) => a.type === type);
  if (did('contested')) return { title: 'Credit not restored', text: 'Guard hit its retry limit.' };
  if (taken) return { title: 'Credit not restored', text: "The cookie doesn't hold the creator's ID." };
  if (did('link-reloaded')) return { title: 'Credit restored', text: 'Restored.' };
  if (unresolved(incident)) {
    return did('tab-stopped') || did('cookie-restored') || did('cookie-removed')
      ? { title: 'Credit may not be restored', text: 'Guard could only undo part of it.' }
      : { title: 'Credit not restored', text: 'Not restored.' };
  }
  if (did('cookie-restored') || did('cookie-removed')) return { title: 'Credit restored', text: 'Restored.' };
  return { title: 'Hijack blocked', text: 'Blocked before it reached the shop.' };
}

export function describe(incident, taken) {
  const [hijacker, creator, shop] = [incident.hijacker, incident.creator, incident.shop].map(clip);
  if (!ACTIONABLE.has(incident.confidence) && incident.actions.length === 0) {
    return {
      title: 'Credit may have changed',
      message: `${hijacker} may have replaced ${creator}'s credit on ${shop}. Click to review it.`,
    };
  }
  const { title, text } = outcome(incident, taken);
  return { title, message: `${hijacker} tried to replace ${creator}'s credit on ${shop}. ${text}` };
}

function isWaiting(incident, settings) {
  const did = (type) => incident.actions.some((a) => a.type === type);
  if (did('contested') || did('link-reloaded') || did('reload-failed')) return false;
  if (incident.reloadStartedAt) return true;
  return ACTIONABLE.has(incident.confidence) && settings.reloadLink && (settings.strict || unresolved(incident));
}

function schedule(id, waits = 0) {
  clearTimeout(timers.get(id));
  timers.set(id, setTimeout(() => {
    timers.delete(id);
    notify(id, waits).catch((err) => console.error('[guard]', err));
  }, SETTLE_MS));
}

async function notify(id, waits) {
  const incidents = await getIncidents();
  const incident = incidents.find((i) => i.id === id);
  if (!incident) return;
  if (isWaiting(incident, await getSettings()) && waits < MAX_WAITS) {
    schedule(id, waits + 1);
    return;
  }

  const credit = (await getCredits())[incident.shop];
  const taken = credit?.affiliateId === incident.creator && await creditTaken(credit);
  const { title, message } = describe(incident, taken);
  if (shown.get(id) === message) return;
  shown.set(id, message);

  // The result of a restore you asked for is shown even if a newer incident on the shop already was.
  const asked = incident.actions.some((a) => a.type === 'requested-by-user');
  const newer = !asked && incidents.some((i) => i.shop === incident.shop && i.t > incident.t && shown.has(i.id));
  if (newer) return;
  for (const other of incidents) {
    if (other.shop === incident.shop && other.id !== id) chrome.notifications.clear(other.id);
  }

  const recent = Date.now() - (lastByShop.get(incident.shop) ?? 0) < QUIET_MS;
  lastByShop.set(incident.shop, Date.now());
  await chrome.notifications.create(id, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/128.png'),
    title,
    message,
    silent: recent || !ACTIONABLE.has(incident.confidence),
  });
}

async function openGuardPage(type) {
  const url = chrome.runtime.getURL('popup.html');
  const contexts = await chrome.runtime.getContexts({ contextTypes: [type] });
  return contexts.find((c) => c.documentUrl?.split('#')[0] === url);
}

async function openWindow(id) {
  const open = await openGuardPage('TAB');
  if (open) {
    await chrome.tabs.update(open.tabId, { active: true });
    await chrome.windows.update(open.windowId, { focused: true });
    return;
  }
  await chrome.windows.create({
    url: chrome.runtime.getURL(`popup.html#${id}`), type: 'popup', width: 400, height: 600,
  });
}

async function openIncident(id) {
  chrome.notifications.clear(id);
  await chrome.storage.session.set({ focusIncident: { id, t: Date.now() } });
  if (await openGuardPage('POPUP')) return;
  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    await chrome.windows.update(win.id, { focused: true });
    await chrome.action.openPopup({ windowId: win.id });
  } catch {
    await openWindow(id);
  }
}

const content = (i) => JSON.stringify([i.signals, i.actions, i.confidence]);

export function watchIncidents() {
  chrome.notifications.onClicked.addListener((id) => {
    openIncident(id).catch((err) => console.error('[guard]', err));
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.incidents) return;
    const before = new Map((changes.incidents.oldValue ?? []).map((i) => [i.id, i]));
    for (const incident of changes.incidents.newValue ?? []) {
      const old = before.get(incident.id);
      before.delete(incident.id);
      if (!old || content(old) !== content(incident)) schedule(incident.id);
    }
    for (const id of before.keys()) {
      clearTimeout(timers.get(id));
      timers.delete(id);
      shown.delete(id);
      chrome.notifications.clear(id);
    }
  });
}
