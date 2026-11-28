import { cookieAffiliate, creditId } from './shared/affiliateRules.js';
import { describeCookie } from './shared/cookieWatcher.js';
import { hostOf, siteOf, urlSite } from './shared/sites.js';
import { claimFrom } from './claims.js';
import { getCredits, setCredits } from './store.js';

export const cookieSlot = (c) => `${c.domain}|${c.path}|${c.name}`;

export function isCreatorReferral({ urls, sourcePage }) {
  return Boolean(sourcePage && claimFrom(urls) && urlSite(sourcePage) !== urlSite(urls.at(-1)));
}

export function savedCookie(cookie, role) {
  const full = { ...cookie, affiliate: cookieAffiliate(cookie.name, cookie.domain), role };
  return { ...full, slot: cookieSlot(full), creditId: creditId(full) };
}

async function affiliateCookies(domain, role) {
  const cookies = await chrome.cookies.getAll({ domain });
  return cookies.map((c) => savedCookie(describeCookie(c), role)).filter((c) => c.affiliate);
}

export async function recordCredit({ urls, sourcePage, t }) {
  const credits = await getCredits();
  const shop = urlSite(urls.at(-1));
  const claim = claimFrom(urls);
  const networkSites = [...new Set(urls.map(hostOf).map(siteOf))]
    .filter((site) => site !== shop && site !== urlSite(sourcePage));

  const shopCookies = await affiliateCookies(shop, 'shop');
  const networkCookies = (await Promise.all(networkSites.map((s) => affiliateCookies(s, 'network')))).flat();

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
    networkSites,
    snapshot: [...shopCookies, ...networkCookies],
  };
  await setCredits(credits);
}
