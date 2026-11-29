import { watchCookies } from './shared/cookieWatcher.js';
import { enabledCouponExtensions, watchExtensions } from './shared/extensionWatcher.js';
import { addTicket, watchNavigation } from './navigation.js';
import { isCreatorReferral, noteWrite, recordCredit, recordReload } from './record.js';
import { detectCookie, detectFrame, detectLanding } from './detect.js';
import { respond, restoreByHand, stopHiddenTab } from './respond.js';
import { watchIncidents } from './notify.js';
import { setUpTabs } from './inject.js';
import {
  clearIncidents, getCredits, getIncidents, getSettings, loadCache, serialize, setCredits, setSettings,
} from './store.js';

const COOKIE_SETTLE_MS = 300;

async function respondTo(incident) {
  if (incident) await respond(incident.id);
}

loadCache();
watchIncidents();
setUpTabs().catch((err) => console.error('[guard]', err));

watchNavigation({
  onMainRequest: (chain) => stopHiddenTab(chain).catch((err) => console.error('[guard]', err)),
  onLanding: (landing) => serialize(async () => {
    if (isCreatorReferral(landing)) return recordCredit(landing);
    return respondTo(await detectLanding(landing));
  }),
  onFrame: (frame) => serialize(async () => respondTo(await detectFrame(frame))),
  onOwnLanding: (landing, own) => serialize(async () => {
    if (await recordReload(landing, own)) own.resolve(true);
  }),
});

watchCookies((cookie) => {
  if (cookie.removed || !cookie.affiliate) return;
  const event = { ...cookie, t: Date.now() };
  noteWrite(event, event.t);
  setTimeout(() => serialize(async () => {
    for (const incident of await detectCookie(event)) await respondTo(incident);
  }), COOKIE_SETTLE_MS);
});

async function refreshBadge() {
  const found = await enabledCouponExtensions();
  await chrome.action.setBadgeBackgroundColor({ color: '#c62828' });
  await chrome.action.setBadgeText({ text: found.length ? '!' : '' });
  await chrome.action.setTitle({
    title: found.length ? `Coupon extension detected: ${found.map((x) => x.name).join(', ')}` : 'Affiliate Guard',
  });
}

watchExtensions(() => refreshBadge());
chrome.runtime.onStartup.addListener(() => refreshBadge());
refreshBadge();

const handlers = {
  state: async () => ({
    credits: await getCredits(),
    incidents: await getIncidents(),
    settings: await getSettings(),
    couponExtensions: await enabledCouponExtensions(),
  }),
  forget: ({ shop }) => serialize(async () => {
    const credits = await getCredits();
    delete credits[shop];
    await setCredits(credits);
  }),
  settings: ({ update }) => serialize(() => setSettings(update)),
  restore: ({ incidentId }) => serialize(() => restoreByHand(incidentId)),
  clearIncidents: () => serialize(clearIncidents),
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message?.type === 'userClick') {
    addTicket(message, sender);
    return false;
  }

  const fromExtensionPage = sender.url?.startsWith(chrome.runtime.getURL(''));
  if (!fromExtensionPage || !Object.hasOwn(handlers, message?.type)) return false;
  Promise.resolve(handlers[message.type](message)).then(
    (result) => sendResponse({ ok: true, result }),
    (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
  );
  return true;
});
