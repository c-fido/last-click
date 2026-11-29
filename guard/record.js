import { cookieAffiliate, creditId } from './shared/affiliateRules.js';
import { describeCookie } from './shared/cookieWatcher.js';
import { hostOf, siteOf, urlSite } from './shared/sites.js';
import { claimFrom } from './claims.js';
import { getCredits, getIncidents, knownHijack, setCredits } from './store.js';

export const cookieSlot = (c) => `${c.domain}|${c.path}|${c.name}`;

const lastWrite = new Map();

export function noteWrite(cookie, t) {
  lastWrite.set(cookieSlot(cookie), t);
}

export function isCreatorReferral({ urls, sourcePage }) {
  return Boolean(sourcePage && claimFrom(urls) && urlSite(sourcePage) !== urlSite(urls.at(-1)));
}

export function bearsId(value, affiliateId) {
  if (affiliateId.length < 4) return value === affiliateId;
  try {
    return decodeURIComponent(value).includes(affiliateId);
  } catch {
    return value.includes(affiliateId);
  }
}

export function savedCookie(cookie, role) {
  const full = { ...cookie, affiliate: cookieAffiliate(cookie.name, cookie.domain), role };
  return { ...full, slot: cookieSlot(full), creditId: creditId(full) };
}

async function affiliateCookies(domain, role, start) {
  const cookies = await chrome.cookies.getAll({ domain });
  return cookies
    .map((c) => savedCookie(describeCookie(c), role))
    .filter((c) => c.affiliate)
    .map((c) => ({ ...c, written: (lastWrite.get(c.slot) ?? 0) >= start }));
}

export async function recordCredit({ urls, sourcePage, t, start }) {
  const credits = await getCredits();
  const shop = urlSite(urls.at(-1));
  const claim = claimFrom(urls);
  const networkSites = [...new Set(urls.map(hostOf).map(siteOf))]
    .filter((site) => site !== shop && site !== urlSite(sourcePage));

  const shopCookies = await affiliateCookies(shop, 'shop', start);
  const networkCookies = (await Promise.all(networkSites.map((s) => affiliateCookies(s, 'network', start)))).flat();

  for (const credit of Object.values(credits)) {
    const shared = networkSites.filter((s) => credit.networkSites.includes(s));
    const replaced = (c) => c.role === 'network' && shared.includes(siteOf(c.domain));
    credit.snapshot = [
      ...credit.snapshot.filter((c) => !replaced(c)),
      ...networkCookies.filter((c) => shared.includes(siteOf(c.domain))),
    ];
  }

  credits[shop] = {
    affiliateId: claim.id,
    network: claim.network,
    originalUrl: urls[0],
    sourcePage,
    clickedAt: t,
    landedAt: t,
    networkSites,
    snapshot: [...shopCookies, ...networkCookies],
  };
  await setCredits(credits);
}

export async function recordReload(landing, { shop, affiliateId }) {
  const before = (await getCredits())[shop];
  const claim = claimFrom(landing.urls);
  if (!before || urlSite(landing.urls.at(-1)) !== shop || claim?.id !== affiliateId) return false;
  await recordCredit(landing);
  const credits = await getCredits();
  const incidents = await getIncidents();
  const snapshot = credits[shop].snapshot.map((c) => (
    c.creditId !== affiliateId && knownHijack(incidents, shop, c.slot, c.creditId)
      ? before.snapshot.find((old) => old.slot === c.slot)
      : c
  )).filter(Boolean);
  Object.assign(credits[shop], { clickedAt: before.clickedAt, originalUrl: before.originalUrl, snapshot });
  await setCredits(credits);
  return true;
}
