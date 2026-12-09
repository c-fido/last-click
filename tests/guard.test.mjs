import { cookieValue, fake, putCookie, resetChrome } from './fake-chrome.mjs';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { cookieAffiliate } from '../guard/shared/affiliateRules.js';
import { describeCookie } from '../guard/shared/cookieWatcher.js';
import { claimFrom, withoutHash } from '../guard/claims.js';
import { bearsId, isCreatorReferral, noteWrite, recordCredit } from '../guard/record.js';
import { detectCookie, detectLanding } from '../guard/detect.js';
import { respond, unresolved } from '../guard/respond.js';
import { describe, watchIncidents } from '../guard/notify.js';
import { addSignal, confidence, getCredits, getIncidents, setSettings } from '../guard/store.js';

const CREATOR_PAGE = 'http://creator.localhost:3001/';

beforeEach(resetChrome);

// The creator's link wrote both cookies, then Guard recorded the credit.
async function creatorClick(shop = 'shop.localhost') {
  const start = Date.now();
  noteWrite(putCookie({ domain: 'network.localhost', name: 'net_click', value: 'CREATOR123%3Aclick1' }), start);
  noteWrite(putCookie({ domain: shop, name: 'aff_id', value: 'CREATOR123' }), start);
  await recordCredit({
    urls: [
      'http://network.localhost:3002/click?aff=CREATOR123&dest=x',
      `http://${shop}:3003/landing?ref=CREATOR123`,
      `http://${shop}:3003/product`,
    ],
    sourcePage: CREATOR_PAGE,
    t: start,
    start,
  });
}

// What Guard's cookie watcher passes on when a cookie is written.
function cookieWrite(domain, name, value) {
  const cookie = putCookie({ domain, name, value });
  return {
    ...describeCookie(cookie), oldValue: null, changed: true, cause: 'explicit', removed: false,
    affiliate: cookieAffiliate(name, domain), t: Date.now(),
  };
}

const incident = (fields) => ({
  shop: 'shop.localhost', creator: 'CREATOR123', hijacker: 'HONEY', signals: [], actions: [], ...fields,
});

test('claimFrom reads the affiliate ID and skips weak ref params', () => {
  assert.deepEqual(claimFrom(['http://network.localhost:3002/click?aff=CREATOR123']), {
    network: 'Testbed', id: 'CREATOR123', host: 'network.localhost',
  });
  assert.equal(claimFrom(['https://blog.example.com/?ref=newsletter']), null);
  assert.equal(claimFrom(['https://shop.example.com/?aff=partner9']).id, 'partner9');
  assert.equal(claimFrom(['https://www.anrdoezrs.net/click-1-2#x']).id, 'www.anrdoezrs.net/click-1-2');
  assert.equal(withoutHash('http://a.test/p?q=1#frag'), 'http://a.test/p?q=1');
});

test('isCreatorReferral needs a click from another site through an affiliate link', () => {
  const urls = ['http://network.localhost:3002/click?aff=CREATOR123', 'http://shop.localhost:3003/product'];
  assert.equal(isCreatorReferral({ urls, sourcePage: CREATOR_PAGE }), true);
  assert.equal(isCreatorReferral({ urls, sourcePage: null }), false);
  assert.equal(isCreatorReferral({ urls, sourcePage: 'http://shop.localhost:3003/cart' }), false);
  assert.equal(isCreatorReferral({ urls: ['http://shop.localhost:3003/product'], sourcePage: CREATOR_PAGE }), false);
});

test('bearsId finds encoded IDs and matches short IDs exactly', () => {
  assert.equal(bearsId('CREATOR123%3Aclick1', 'CREATOR123'), true);
  assert.equal(bearsId('HONEY%3Aclick2', 'CREATOR123'), false);
  assert.equal(bearsId('xab', 'ab'), false);
  assert.equal(bearsId('ab', 'ab'), true);
  assert.equal(bearsId('%E0%A4%A', 'CREATOR123'), false);
});

test('confidence follows the README table', () => {
  assert.equal(confidence([{ kind: 'tab' }]), 'high');
  assert.equal(confidence([{ kind: 'frame' }]), 'high');
  assert.equal(confidence([{ kind: 'cookie', role: 'shop' }]), 'high');
  assert.equal(confidence([{ kind: 'navigation' }, { kind: 'cookie', role: 'shop' }]), 'unverified');
  assert.equal(confidence([{ kind: 'cookie', role: 'network', unseen: true }]), 'likely');
  assert.equal(confidence([{ kind: 'cookie', role: 'network' }]), 'possible');
});

test('a visible page sent through Honey\'s redirect is high, any other visible page unverified', async () => {
  await creatorClick();
  const landing = (urls, t) => detectLanding({ tabId: 1, urls, reasons: [], t });
  const hijack = ['http://network.localhost:3002/click?aff=HONEY&dest=x', 'http://shop.localhost:3003/landing?ref=HONEY'];
  const viaHoney = await landing(['https://o.honey.io/store/163/extension_links?exv=1', ...hijack], Date.now());
  assert.equal(viaHoney.confidence, 'high');
  const plain = await landing(hijack, Date.now() + 10000);
  assert.equal(plain.confidence, 'unverified');
});

test('addSignal merges signals within 5 seconds and starts over after a reload', async () => {
  const credit = { affiliateId: 'CREATOR123' };
  const t = Date.now();
  assert.equal(await addSignal('shop.localhost', credit, { kind: 'cookie', role: 'network', t, slot: 'a' }, { attachOnly: true }), null);

  const first = await addSignal('shop.localhost', credit, { kind: 'cookie', role: 'shop', t, slot: 'a', claimed: 'HONEY' });
  const merged = await addSignal('shop.localhost', credit, { kind: 'tab', t: t + 4000, tabId: 7, claimed: 'HONEY' });
  assert.equal(merged.id, first.id);
  assert.equal(merged.signals.length, 2);

  const later = await addSignal('shop.localhost', credit, { kind: 'tab', t: t + 10000, tabId: 8, claimed: 'HONEY' });
  assert.notEqual(later.id, first.id);

  const incidents = await getIncidents();
  incidents.at(-1).reloadStartedAt = t + 10001;
  await chrome.storage.local.set({ incidents });
  const afterReload = await addSignal('shop.localhost', credit, { kind: 'tab', t: t + 10002, tabId: 9, claimed: 'HONEY' });
  assert.notEqual(afterReload.id, later.id);
});

test('a shop cookie losing the creator ID is a high-confidence incident', async () => {
  await creatorClick();
  const [found, ...rest] = await detectCookie(cookieWrite('shop.localhost', 'aff_id', 'HONEY'));
  assert.equal(rest.length, 0);
  assert.equal(found.confidence, 'high');
  assert.equal(found.hijacker, 'HONEY');
  assert.equal(found.creator, 'CREATOR123');
});

test('a network cookie change is likely only while the shop is the active tab', async () => {
  await creatorClick();
  fake.activeTabs = [{ url: 'http://shop.localhost:3003/checkout' }];
  const [likely] = await detectCookie(cookieWrite('network.localhost', 'net_click', 'HONEY%3Aclick2'));
  assert.equal(likely.confidence, 'likely');

  resetChrome();
  await creatorClick();
  const [possible] = await detectCookie(cookieWrite('network.localhost', 'net_click', 'HONEY%3Aclick3'));
  assert.equal(possible.confidence, 'possible');
});

test('the same creator refreshing a cookie is no incident', async () => {
  await creatorClick();
  assert.deepEqual(await detectCookie(cookieWrite('network.localhost', 'net_click', 'CREATOR123%3Aclick9')), []);
  const saved = (await getCredits())['shop.localhost'].snapshot.find((c) => c.name === 'net_click');
  assert.equal(saved.value, 'CREATOR123%3Aclick9');
});

test('respond puts the creator cookie back and the notification says so', async () => {
  await setSettings({ stopTab: false, restoreCookie: true, reloadLink: false });
  await creatorClick();
  const [found] = await detectCookie(cookieWrite('shop.localhost', 'aff_id', 'HONEY'));
  await respond(found.id);

  assert.equal(cookieValue('shop.localhost', 'aff_id'), 'CREATOR123');
  const done = (await getIncidents()).find((i) => i.id === found.id);
  assert.deepEqual(done.actions.map((a) => a.type), ['cookie-restored']);
  assert.equal(unresolved(done), false);
  assert.equal(describe(done, false).title, 'Credit restored');
});

test('respond gives up after 3 restores in 10 seconds', async () => {
  await setSettings({ stopTab: false, restoreCookie: true, reloadLink: false });
  await creatorClick('limit.localhost');
  let id;
  for (let i = 0; i < 4; i++) {
    const [found] = await detectCookie(cookieWrite('limit.localhost', 'aff_id', 'HONEY'));
    id = found.id;
    await respond(id);
  }
  const done = (await getIncidents()).find((i) => i.id === id);
  assert.deepEqual(done.actions.map((a) => a.type), ['cookie-restored', 'cookie-restored', 'cookie-restored', 'contested']);
  assert.equal(cookieValue('limit.localhost', 'aff_id'), 'HONEY');
  assert.equal(describe(done, true).message.endsWith('Guard hit its retry limit.'), true);
});

test('unresolved: a tab closed before the shop is done, anything else is not', () => {
  const tab = { kind: 'tab', tabId: 5 };
  assert.equal(unresolved(incident({ signals: [tab], stop: { tabId: 5, shopReached: false } })), false);
  assert.equal(unresolved(incident({ signals: [tab], stop: { tabId: 5, shopReached: true } })), true);
  assert.equal(unresolved(incident({ signals: [tab, { kind: 'frame' }], stop: { tabId: 5, shopReached: false } })), true);
  assert.equal(unresolved(incident({ signals: [{ kind: 'cookie', role: 'shop', slot: 's' }] })), true);
  assert.equal(unresolved(incident({
    signals: [{ kind: 'cookie', role: 'shop', slot: 's' }], actions: [{ type: 'cookie-restored', slot: 's' }],
  })), false);
});

test('notification text matches what Guard did', () => {
  const blocked = incident({
    confidence: 'high', signals: [{ kind: 'tab', tabId: 5 }], stop: { tabId: 5, shopReached: false }, actions: [{ type: 'tab-stopped' }],
  });
  assert.deepEqual(describe(blocked, false), {
    title: 'Hijack blocked',
    message: "HONEY tried to replace CREATOR123's credit on shop.localhost. Blocked before it reached the shop.",
  });

  const partly = { ...blocked, stop: { tabId: 5, shopReached: true } };
  assert.equal(describe(partly, false).title, 'Credit may not be restored');
  assert.match(describe({ ...partly, actions: [] }, false).message, /Not restored\.$/);
  assert.match(describe(blocked, true).message, /doesn't hold the creator's ID\.$/);
  assert.match(describe(incident({ confidence: 'possible' }), false).message, /Click to review it\.$/);

  const odd = describe(incident({ confidence: 'possible', hijacker: `‮${'X'.repeat(60)}` }), false);
  assert.ok(odd.message.startsWith(`${'X'.repeat(39)}… may have replaced`));
});

test('the result of a restore you asked for is shown after a newer incident on the shop', async () => {
  watchIncidents();
  const settle = () => new Promise((resolve) => { setTimeout(resolve, 1700); });
  // Session from the real Honey run: a visible hijack, then a hidden tab Guard closed, then Restore.
  const visible = incident({ id: 'visible', t: 1, confidence: 'unverified', signals: [{ kind: 'navigation', tabId: 1 }] });
  const hidden = incident({
    id: 'hidden', t: 2, confidence: 'high', signals: [{ kind: 'tab', tabId: 5 }],
    stop: { tabId: 5, shopReached: false }, actions: [{ type: 'tab-stopped' }],
  });
  await chrome.storage.local.set({ incidents: [visible] });
  await settle();
  await chrome.storage.local.set({ incidents: [visible, hidden] });
  await settle();
  const restored = { ...visible, actions: [{ type: 'requested-by-user' }, { type: 'reload-failed' }] };
  await chrome.storage.local.set({ incidents: [restored, hidden] });
  await settle();

  assert.deepEqual(fake.notifications.map((n) => n.id), ['visible', 'hidden', 'visible']);
  assert.match(fake.notifications.at(-1).message, /Not restored\.$/);
});
