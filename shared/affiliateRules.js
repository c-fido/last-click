export const PARAM_RULES = [
  { network: 'Testbed', host: /(^|\.)localhost$/, params: ['aff', 'ref'] },
  { network: 'Amazon', host: /(^|\.)amazon\.[a-z.]+$/, params: ['tag'] },
  { network: 'CJ', params: ['cjevent', 'cjdata'] },
  { network: 'Impact', params: ['irclickid', 'irgwc'] },
  { network: 'Awin', params: ['awc'] },
  { network: 'Rakuten', params: ['ranSiteID', 'ranEAID', 'ranMID'] },
  { network: 'ShareASale', params: ['sscid'] },
  { network: 'Generic', params: ['aff', 'affid', 'aff_id', 'affiliate', 'affiliate_id', 'ref', 'ref_id'] },
];

export const HOST_RULES = [
  { network: 'CJ', host: /(^|\.)(anrdoezrs\.net|jdoqocy\.com|tkqlhce\.com|dpbolvw\.net|kqzyfj\.com)$/ },
  { network: 'Rakuten', host: /(^|\.)linksynergy\.com$/ },
  { network: 'Awin', host: /(^|\.)awin1\.com$/ },
  { network: 'ShareASale', host: /(^|\.)shareasale\.com$/ },
  { network: 'Impact', host: /(^|\.)(sjv\.io|pxf\.io|ojrq\.net)$/ },
  { network: 'Skimlinks', host: /(^|\.)skimresources\.com$/ },
  { network: 'Sovrn', host: /(^|\.)viglink\.com$/ },
  { network: 'Amazon', host: /^amzn\.to$/ },
];

export const COOKIE_RULES = [
  { network: 'Testbed', domain: /localhost$/, name: /^(aff_id|net_click)$/ },
  { network: 'CJ', name: /^cje$/ },
  { network: 'Impact', name: /^IR_/ },
  { network: 'Awin', name: /^_aw_(m|sn|j)_/ },
  { network: 'Rakuten', name: /^rmStore/ },
  { network: 'ShareASale', name: /^shareasale/i },
  { network: 'Generic', name: /(^|_)(aff|affiliate|affid|referr?al|partner)(_|$|id)/i },
];

export function matchAffiliate(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;

  const host = url.hostname.toLowerCase();
  for (const rule of PARAM_RULES) {
    if (rule.host && !rule.host.test(host)) continue;
    for (const param of rule.params) {
      const id = url.searchParams.get(param);
      // A full URL is a tracking pixel's page reference (e.g. Google's ref=), not an affiliate ID.
      if (id && !/^https?:\/\//i.test(id)) return { network: rule.network, param, id };
    }
  }
  for (const rule of HOST_RULES) {
    if (rule.host.test(host)) return { network: rule.network, param: null, id: null };
  }
  return null;
}

export function cookieAffiliate(name, domain = '') {
  const cleanDomain = domain.replace(/^\./, '').toLowerCase();
  for (const rule of COOKIE_RULES) {
    if (rule.domain && !rule.domain.test(cleanDomain)) continue;
    if (rule.name.test(name)) return rule.network;
  }
  return null;
}

export function creditId(cookie) {
  if (cookie.affiliate !== 'Testbed' || cookie.name !== 'net_click') return cookie.value;
  try {
    return decodeURIComponent(cookie.value).split(':', 1)[0];
  } catch {
    return cookie.value;
  }
}
