import { creditId } from './shared/affiliateRules.js';
import { siteOf, urlSite } from './shared/sites.js';
import { claimFrom } from './claims.js';
import { addSignal, getCredits, getIncidents, knownHijack, setCredits } from './store.js';
import { requestSeen, userChains, visibleChainFor } from './navigation.js';
import { bearsId, cookieSlot, isCreatorReferral, savedCookie } from './record.js';

const SETTLE_MS = 5000;
// Redirects a coupon extension sends a tab through to take the credit (seen with real Honey on Sephora).
const EXTENSION_REDIRECTS = /^(https?:\/\/o\.honey\.io\/|http:\/\/network\.localhost(:\d+)?\/ext\?)/;

function competingClaim(credits, urls) {
  const claim = claimFrom(urls);
  if (!claim) return null;
  const shop = urls.map(urlSite).find((site) => Object.hasOwn(credits, site));
  if (!shop || credits[shop].affiliateId === claim.id) return null;
  return { shop, credit: credits[shop], claim };
}

export async function detectLanding(landing) {
  const found = competingClaim(await getCredits(), landing.urls);
  if (!found) return null;
  return addSignal(found.shop, found.credit, {
    kind: landing.reasons.length ? 'tab' : 'navigation',
    t: landing.t,
    tabId: landing.tabId,
    claimed: found.claim.id,
    reasons: landing.reasons,
    transition: landing.transition,
    viaExtension: landing.urls.some((url) => EXTENSION_REDIRECTS.test(url)),
  });
}

export async function detectFrame({ tabId, urls, t }) {
  const found = competingClaim(await getCredits(), urls);
  if (!found) return null;
  return addSignal(found.shop, found.credit, { kind: 'frame', t, tabId, claimed: found.claim.id });
}

function explainedByUser(event) {
  const site = siteOf(event.domain);
  return userChains().some((c) => event.t >= c.start && event.t <= c.end
    && isCreatorReferral(c) && c.urls.some((url) => urlSite(url) === site));
}

async function shopIsOpen(shop) {
  const tabs = await chrome.tabs.query({ active: true });
  return tabs.some((tab) => urlSite(tab.url || '') === shop);
}

export async function detectCookie(event) {
  const byUser = explainedByUser(event);
  const seen = await getIncidents();
  const incidents = [];
  const credits = await getCredits();
  const site = siteOf(event.domain);
  const slot = cookieSlot(event);
  const claimed = creditId(event);
  let updated = false;

  for (const [shop, credit] of Object.entries(credits)) {
    const role = shop === site ? 'shop' : credit.networkSites.includes(site) ? 'network' : null;
    if (!role) continue;

    const saved = credit.snapshot.find((c) => c.slot === slot);
    const explained = byUser && (claimed === credit.affiliateId || !knownHijack(seen, shop, slot, claimed));
    const settling = role === 'shop' && event.t - credit.landedAt < SETTLE_MS && !saved?.written;
    if (explained || (settling && event.affiliate === credit.network)) {
      const { t, oldValue, changed, cause, removed, ...cookie } = event;
      credit.snapshot = credit.snapshot.filter((c) => c.slot !== slot);
      credit.snapshot.push({ ...savedCookie(cookie, role), written: true });
      updated = true;
      continue;
    }

    if (saved?.creditId === claimed) {
      if (saved.value !== event.value) {
        Object.assign(saved, { value: event.value, expirationDate: event.expirationDate });
        updated = true;
      }
      continue;
    }

    if (!saved && claimed === credit.affiliateId) continue;
    const bearing = Boolean(saved) && bearsId(saved.value, credit.affiliateId);
    if (bearing && bearsId(event.value, credit.affiliateId)) continue;
    const unseen = role === 'network' && !requestSeen(site, event.t) && await shopIsOpen(shop);

    const incident = await addSignal(shop, credit, {
      kind: 'cookie',
      t: event.t,
      role,
      slot,
      name: event.name,
      domain: event.domain,
      newValue: event.value,
      claimed,
      isNew: !saved,
      via: visibleChainFor(event, site) ? 'navigation' : null,
      unseen,
    }, { attachOnly: !bearing && !unseen });
    if (incident) incidents.push(incident);
  }

  if (updated) await setCredits(credits);
  return incidents;
}
