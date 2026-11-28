import { logEvent } from './eventStore.js';
import { matchAffiliate, cookieAffiliate } from './affiliateRules.js';

const FRAME_TYPES = new Set(['main_frame', 'sub_frame']);

function cookieNameFromHeader(header) {
  return header.split(';', 1)[0].split('=', 1)[0].trim();
}

export function watchRequests() {
  chrome.webRequest.onBeforeRedirect.addListener((d) => {
    const affiliate = matchAffiliate(d.url) || matchAffiliate(d.redirectUrl);
    if (!FRAME_TYPES.has(d.type) && !affiliate) return;
    logEvent('redirect', {
      tabId: d.tabId,
      frameId: d.frameId,
      requestType: d.type,
      initiator: d.initiator ?? null,
      url: d.url,
      redirectUrl: d.redirectUrl,
      statusCode: d.statusCode,
      affiliate,
    });
  }, { urls: ['<all_urls>'] });

  chrome.webRequest.onHeadersReceived.addListener((d) => {
    const headers = (d.responseHeaders || [])
      .filter((h) => h.name.toLowerCase() === 'set-cookie')
      .flatMap((h) => (h.value || '').split('\n'))
      .filter(Boolean);
    if (headers.length === 0) return;

    const host = new URL(d.url).hostname;
    const affiliateCookies = headers.filter((h) => cookieAffiliate(cookieNameFromHeader(h), host));
    if (!FRAME_TYPES.has(d.type) && affiliateCookies.length === 0) return;

    logEvent('set-cookie-header', {
      tabId: d.tabId,
      frameId: d.frameId,
      requestType: d.type,
      initiator: d.initiator ?? null,
      url: d.url,
      statusCode: d.statusCode,
      cookies: headers,
      affiliateCookies,
    });
  }, { urls: ['<all_urls>'] }, ['responseHeaders', 'extraHeaders']);

  chrome.webNavigation.onCommitted.addListener((d) => {
    const affiliate = matchAffiliate(d.url);
    if (d.frameId !== 0 && !affiliate) return;
    logEvent('navigation', {
      tabId: d.tabId,
      frameId: d.frameId,
      url: d.url,
      transitionType: d.transitionType,
      transitionQualifiers: d.transitionQualifiers,
      affiliate,
    });
  });
}
