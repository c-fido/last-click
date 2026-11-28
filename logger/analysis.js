import { matchAffiliate, cookieAffiliate } from './shared/affiliateRules.js';

const CORRELATION_MS = 1000;
const MERGE_MS = 1500;

const cleanDomain = (domain) => domain.replace(/^\./, '').toLowerCase();

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function headerCookieName(header) {
  return header.split(';', 1)[0].split('=', 1)[0].trim();
}

export function creditId(cookie) {
  if (cookie.affiliate !== 'Testbed' || cookie.name !== 'net_click') return cookie.value;
  try {
    return decodeURIComponent(cookie.value).split(':', 1)[0];
  } catch {
    return cookie.value;
  }
}

function claimsFrom(event) {
  if (event.type === 'cookie-set' && event.affiliate) {
    const domain = cleanDomain(event.domain);
    return [{ domain, slot: `cookie|${domain}|${event.path}|${event.name}`, id: creditId(event), basis: 'cookie', cookie: event.name }];
  }
  if (event.type === 'redirect' || event.type === 'navigation') {
    return [event.url, event.redirectUrl].filter(Boolean).flatMap((url) => {
      const match = matchAffiliate(url);
      if (!match?.id || match.network === 'Generic') return [];
      const domain = hostOf(url);
      return [{ domain, slot: `link|${domain}|${match.network}|${match.param}`, id: match.id, basis: 'link' }];
    });
  }
  return [];
}

function findSource(events, event, claim, suspiciousTabs) {
  const related = events
    .filter((e) => {
      if (Math.abs(e.t - event.t) > CORRELATION_MS) return false;
      if (e.type === 'set-cookie-header') {
        return claim.basis === 'cookie' && hostOf(e.url).endsWith(claim.domain) && e.affiliateCookies.some(
          (h) => headerCookieName(h) === claim.cookie && h.includes(event.value),
        );
      }
      return claimsFrom(e).some((c) => c.basis === 'link' && c.id === claim.id);
    })
    .sort((a, b) => Math.abs(a.t - event.t) - Math.abs(b.t - event.t));

  const request = related[0];
  if (!request) return { kind: 'unseen', text: 'no visible request' };
  if (suspiciousTabs.has(request.tabId)) {
    return { kind: 'suspicious-tab', text: `suspicious tab #${request.tabId}` };
  }
  if (request.frameId > 0 || request.requestType === 'sub_frame') {
    return { kind: 'frame', text: `frame inside tab #${request.tabId}` };
  }
  return { kind: 'navigation', text: `page navigation in tab #${request.tabId}` };
}

export function analyze(events) {
  const suspiciousTabs = new Set(events.filter((e) => e.type === 'suspicious-tab').map((e) => e.tabId));
  const slots = new Map();
  const holders = new Map();
  const changes = [];

  const snapshotHolders = () => [...holders].map(([domain, h]) => ({ domain, ...h }));

  const rows = events.map((event) => {
    if (event.type === 'session-start') {
      for (const cookie of event.affiliateCookies || []) {
        const domain = cleanDomain(cookie.domain);
        const id = creditId(cookie);
        slots.set(`cookie|${domain}|${cookie.path}|${cookie.name}`, id);
        holders.set(domain, { id, basis: 'cookie' });
      }
    }

    if (event.type === 'cookie-removed' && event.affiliate) {
      const domain = cleanDomain(event.domain);
      slots.delete(`cookie|${domain}|${event.path}|${event.name}`);
      if (holders.get(domain)?.basis === 'cookie') holders.delete(domain);
    }

    let creditChanged = false;
    for (const claim of claimsFrom(event)) {
      const previous = slots.get(claim.slot);
      slots.set(claim.slot, claim.id);
      holders.set(claim.domain, { id: claim.id, basis: claim.basis });
      if (previous === undefined || previous === claim.id) continue;

      creditChanged = true;
      const merged = changes.find(
        (c) => c.domain === claim.domain && c.from === previous && c.to === claim.id && event.t - c.t <= MERGE_MS,
      );
      if (merged) {
        if (!merged.evidence.includes(claim.basis)) merged.evidence.push(claim.basis);
        continue;
      }
      changes.push({
        seq: event.seq,
        t: event.t,
        dt: event.dt,
        domain: claim.domain,
        from: previous,
        to: claim.id,
        evidence: [claim.basis],
        source: findSource(events, event, claim, suspiciousTabs),
      });
    }

    return {
      event,
      holders: snapshotHolders(),
      creditChanged,
      suspicious: suspiciousTabs.has(event.tabId),
      affiliate: Boolean(event.affiliate) || claimsFrom(event).length > 0 || (event.affiliateCookies || []).length > 0,
    };
  });

  return { rows, changes };
}

export const seconds = (ms) => `+${(ms / 1000).toFixed(3)}s`;

export function describeChange(change) {
  return `${change.domain}: ${change.from} → ${change.to} at ${seconds(change.dt)} via ${change.source.text} (evidence: ${change.evidence.join(' + ')})`;
}

export function summarize(changes) {
  if (changes.length === 0) return 'No credit changes seen.';
  return [`Credit changes seen: ${changes.length}`, ...changes.map(describeChange)].join('\n');
}

export function describeEvent(e) {
  switch (e.type) {
    case 'session-start': {
      const coupon = (e.extensions || []).filter((x) => x.couponLike && x.enabled).map((x) => x.name);
      return `Coupon extensions enabled: ${coupon.join(', ') || 'none'}`;
    }
    case 'cookie-set':
      return `${e.domain} ${e.name}: ${e.oldValue ?? '(none)'} → ${e.value}`;
    case 'cookie-removed':
      return `${e.domain} ${e.name} removed (${e.cause})`;
    case 'set-cookie-header':
      return `${e.requestType} ${e.url} sets ${e.cookies.map(headerCookieName).join(', ')}`;
    case 'redirect':
      return `${e.statusCode} ${e.requestType}: ${e.url} → ${e.redirectUrl}`;
    case 'navigation':
      return `${e.transitionType}${e.frameId ? ' (frame)' : ''}: ${e.url}`;
    case 'tab-created':
      return `${e.active ? 'active' : 'background'}, opener ${e.openerTabId ?? 'none'}: ${e.url}`;
    case 'tab-removed':
      return e.lifetimeMs == null ? 'closed' : `closed after ${e.lifetimeMs} ms`;
    case 'window-created':
      return `${e.windowType} ${e.width}×${e.height}, ${e.focused ? 'focused' : 'unfocused'}`;
    case 'nav-target':
      return `opened from tab #${e.sourceTabId}: ${e.url}`;
    case 'suspicious-tab':
      return `${e.reasons.join(', ')}: ${e.createdUrl}`;
    default:
      return e.name || e.id || '';
  }
}

const mask = (value) => (value ? `[redacted ${String(value).length} chars]` : value);

export function redactUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return raw ? '[redacted url]' : raw;
  }
  if (!/^https?:$/.test(url.protocol)) return `${url.protocol}[redacted]`;

  const match = matchAffiliate(raw);
  const query = new URLSearchParams();
  for (const [key, value] of url.searchParams) {
    query.set(key, match?.param === key ? value : mask(value));
  }
  const search = query.toString();
  return `${url.origin}${url.pathname}${search ? `?${search}` : ''}`;
}

function redactCookie(cookie) {
  if (cookie.affiliate) return cookie;
  return { ...cookie, value: mask(cookie.value), oldValue: mask(cookie.oldValue) };
}

function redactHeader(header, host) {
  const name = headerCookieName(header);
  if (cookieAffiliate(name, host)) return header;
  return `${name}=[redacted]`;
}

export function redactEvent(event) {
  const e = { ...event };
  for (const key of ['url', 'redirectUrl', 'createdUrl']) {
    if (e[key]) e[key] = redactUrl(e[key]);
  }
  if (e.type === 'cookie-set' || e.type === 'cookie-removed') return redactCookie(e);
  if (e.type === 'set-cookie-header') {
    const host = hostOf(event.url);
    e.cookies = event.cookies.map((h) => redactHeader(h, host));
  }
  if (e.type === 'session-start') {
    e.extensions = (event.extensions || []).filter((x) => x.couponLike);
  }
  if (e.type.startsWith('extension-') && !e.couponLike) {
    return { seq: e.seq, t: e.t, dt: e.dt, type: e.type, name: '[redacted]' };
  }
  return e;
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv(events, analysis = analyze(events)) {
  const header = ['seq', 'ms', 'type', 'tab', 'suspicious', 'credit_changed', 'credit_holders', 'details'];
  const lines = analysis.rows.map((row, i) => [
    events[i].seq,
    events[i].dt,
    events[i].type,
    events[i].tabId ?? '',
    row.suspicious,
    row.creditChanged,
    row.holders.map((h) => `${h.domain}=${h.id} (${h.basis})`).join('; '),
    describeEvent(events[i]),
  ]);
  return [header, ...lines].map((line) => line.map(csvCell).join(',')).join('\r\n');
}
