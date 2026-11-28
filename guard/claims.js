import { matchAffiliate } from './shared/affiliateRules.js';
import { hostOf } from './shared/sites.js';

const WEAK_PARAMS = new Set(['ref', 'ref_id']);

export const withoutHash = (url) => url.split('#', 1)[0];

export function claimFrom(urls) {
  for (const url of urls) {
    const match = matchAffiliate(url);
    if (!match || (match.network === 'Generic' && WEAK_PARAMS.has(match.param))) continue;
    return {
      network: match.network,
      id: match.id || withoutHash(url).replace(/^https?:\/\//, ''),
      host: hostOf(url),
    };
  }
  return null;
}
