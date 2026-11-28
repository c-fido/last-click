const TWO_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'com.au', 'net.au', 'co.nz', 'co.jp', 'co.kr', 'co.in',
  'com.br', 'com.mx', 'com.tr', 'com.sg', 'com.hk', 'com.cn', 'co.za',
]);

export function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

export function siteOf(host) {
  const clean = host.replace(/^\./, '').toLowerCase();
  if (/^[\d.]+$/.test(clean) || clean.includes(':')) return clean;
  const parts = clean.split('.');
  const size = TWO_PART_SUFFIXES.has(parts.slice(-2).join('.')) ? 3 : 2;
  return parts.slice(-size).join('.');
}

export const urlSite = (url) => siteOf(hostOf(url));
