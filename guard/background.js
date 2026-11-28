import { watchCookies } from './shared/cookieWatcher.js';
import { enabledCouponExtensions, watchExtensions } from './shared/extensionWatcher.js';
import { addTicket, watchNavigation } from './navigation.js';
import { isCreatorReferral, recordCredit } from './record.js';
import { detectCookie, detectFrame, detectLanding } from './detect.js';
import { clearIncidents, getCredits, getIncidents, serialize, setCredits } from './store.js';

const COOKIE_SETTLE_MS = 300;

watchNavigation({
  onLanding: (landing) => serialize(() => (
    isCreatorReferral(landing) ? recordCredit(landing) : detectLanding(landing)
  )),
  onFrame: (frame) => serialize(() => detectFrame(frame)),
});

watchCookies((cookie) => {
  if (cookie.removed || !cookie.affiliate) return;
  const event = { ...cookie, t: Date.now() };
  setTimeout(() => serialize(() => detectCookie(event)), COOKIE_SETTLE_MS);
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
    couponExtensions: await enabledCouponExtensions(),
  }),
  forget: ({ shop }) => serialize(async () => {
    const credits = await getCredits();
    delete credits[shop];
    await setCredits(credits);
  }),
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
