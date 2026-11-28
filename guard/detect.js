import { creditId } from './shared/affiliateRules.js';
import { siteOf, urlSite } from './shared/sites.js';
import { claimFrom } from './claims.js';
import { addSignal, getCredits, setCredits } from './store.js';
import { userChains } from './navigation.js';
import { cookieSlot, isCreatorReferral, savedCookie } from './record.js';

const NEW_COOKIE_MS = 3000;

function competingClaim(credits, urls) {
  const claim = claimFrom(urls);
  if (!claim) return null;
  const shop = urls.map(urlSite).find((site) => Object.hasOwn(credits, site));
  if (!shop || credits[shop].affiliateId === claim.id) return null;
  return { shop, credit: credits[shop], claim };
}

export async function detectLanding(landing) {
  const found = competingClaim(await getCredits(), landing.urls);
  if (!found) return;
  await addSignal(found.shop, found.credit, {
    kind: landing.reasons.length ? 'tab' : 'navigation',
    t: landing.t,
    tabId: landing.tabId,
    claimed: found.claim.id,
    reasons: landing.reasons,
    transition: landing.transition,
  });
}

export async function detectFrame({ tabId, urls, t }) {
  const found = competingClaim(await getCredits(), urls);
  if (!found) return;
  await addSignal(found.shop, found.credit, { kind: 'frame', t, tabId, claimed: found.claim.id });
}

function explainedByUser(event) {
  const site = siteOf(event.domain);
  return userChains().some((c) => event.t >= c.start && event.t <= c.end
    && isCreatorReferral(c) && c.urls.some((url) => urlSite(url) === site));
}

export async function detectCookie(event) {
  if (explainedByUser(event)) return;

  const credits = await getCredits();
  const site = siteOf(event.domain);
  const slot = cookieSlot(event);
  const claimed = creditId(event);
  let updated = false;

  for (const [shop, credit] of Object.entries(credits)) {
    const role = shop === site ? 'shop' : credit.networkSites.includes(site) ? 'network' : null;
    if (!role) continue;

    const saved = credit.snapshot.find((c) => c.slot === slot);
    if (saved?.creditId === claimed) {
      if (saved.value !== event.value) {
        Object.assign(saved, { value: event.value, expirationDate: event.expirationDate });
        updated = true;
      }
      continue;
    }

    if (!saved) {
      if (event.affiliate === 'Generic' || claimed === credit.affiliateId) continue;
      const settling = event.t - credit.clickedAt < NEW_COOKIE_MS;
      if (role === 'shop' && settling && event.affiliate === credit.network) {
        const { t, oldValue, changed, cause, removed, ...cookie } = event;
        credit.snapshot.push(savedCookie(cookie, role));
        updated = true;
        continue;
      }
    }

    await addSignal(shop, credit, {
      kind: 'cookie',
      t: event.t,
      role,
      slot,
      name: event.name,
      domain: event.domain,
      newValue: event.value,
      claimed,
      isNew: !saved,
    });
  }

  if (updated) await setCredits(credits);
}
