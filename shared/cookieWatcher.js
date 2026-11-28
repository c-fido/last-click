import { logEvent } from './eventStore.js';
import { cookieAffiliate } from './affiliateRules.js';

const cookieKey = (c) => `${c.domain}|${c.path}|${c.name}`;
const overwritten = new Map();

export function describeCookie(cookie) {
  return {
    domain: cookie.domain,
    path: cookie.path,
    name: cookie.name,
    value: cookie.value,
    hostOnly: cookie.hostOnly,
    httpOnly: cookie.httpOnly,
    secure: cookie.secure,
    sameSite: cookie.sameSite,
    session: cookie.session,
    expirationDate: cookie.expirationDate ?? null,
    storeId: cookie.storeId,
  };
}

export function watchCookies(onChange) {
  chrome.cookies.onChanged.addListener(({ cookie, cause, removed }) => {
    const key = cookieKey(cookie);
    if (removed && cause === 'overwrite') {
      overwritten.set(key, cookie.value);
      return;
    }

    const oldValue = overwritten.has(key) ? overwritten.get(key) : null;
    overwritten.delete(key);

    const event = {
      ...describeCookie(cookie),
      oldValue,
      changed: removed || oldValue !== cookie.value,
      cause,
      removed,
      affiliate: cookieAffiliate(cookie.name, cookie.domain),
    };
    logEvent(removed ? 'cookie-removed' : 'cookie-set', event);
    onChange?.(event);
  });
}

export async function affiliateCookieSnapshot() {
  const all = await chrome.cookies.getAll({});
  return all
    .filter((c) => cookieAffiliate(c.name, c.domain))
    .map((c) => ({ ...describeCookie(c), affiliate: cookieAffiliate(c.name, c.domain) }));
}
