import { matchAffiliate, cookieAffiliate } from './shared/affiliateRules.js';

const urlCases = [
  ['http://network.localhost:3002/click?aff=CREATOR123&dest=x', 'Testbed', 'CREATOR123'],
  ['http://shop.localhost:3003/landing?ref=HONEY', 'Testbed', 'HONEY'],
  ['https://www.amazon.com/dp/B000?tag=creator-20', 'Amazon', 'creator-20'],
  ['https://www.amazon.co.uk/dp/B000?tag=uk-21', 'Amazon', 'uk-21'],
  ['https://www.example-shop.com/?cjevent=abc123', 'CJ', 'abc123'],
  ['https://store.example.com/p/1?irclickid=XYZ', 'Impact', 'XYZ'],
  ['https://shop.example.com/?awc=1234_5678', 'Awin', '1234_5678'],
  ['https://shop.example.com/?ranSiteID=abc-def', 'Rakuten', 'abc-def'],
  ['https://shop.example.com/?sscid=a1b2', 'ShareASale', 'a1b2'],
  ['https://www.anrdoezrs.net/click-123-456', 'CJ', null],
  ['https://click.linksynergy.com/deeplink?id=x', 'Rakuten', null],
  ['https://amzn.to/3abcd', 'Amazon', null],
  ['https://shop.example.com/?affiliate=partner9', 'Generic', 'partner9'],
  ['https://www.google.com/search?q=laptop', null, null],
  ['https://www.google.com/pagead/1p-conversion/1/?ref=https%3A%2F%2Fshop.example.com%2Fp%3Fx%3D1', null, null],
  ['https://pixel.tapad.com/idsync/ex/push?partner_id=2884&partner_url=x', null, null],
  ['https://www.amazon.com/dp/B000', null, null],
  ['chrome://extensions', null, null],
  ['not a url', null, null],
];

const cookieCases = [
  ['aff_id', 'shop.localhost', 'Testbed'],
  ['net_click', 'network.localhost', 'Testbed'],
  ['aff_id', 'example.com', 'Generic'],
  ['cje', '.example.com', 'CJ'],
  ['IR_12345', 'example.com', 'Impact'],
  ['_aw_m_1234', 'example.com', 'Awin'],
  ['rmStoreGateway', 'example.com', 'Rakuten'],
  ['affiliate_id', 'example.com', 'Generic'],
  ['session_id', 'example.com', null],
  ['_ga', 'example.com', null],
  ['shop_sid', 'shop.localhost', null],
];

const rows = [];
let passed = 0;

for (const [url, network, id] of urlCases) {
  const got = matchAffiliate(url);
  const ok = (got?.network ?? null) === network && (got?.id ?? null) === id;
  if (ok) passed++;
  rows.push([ok, `matchAffiliate(${url})`, `${network} / ${id}`, `${got?.network ?? null} / ${got?.id ?? null}`]);
}

for (const [name, domain, network] of cookieCases) {
  const got = cookieAffiliate(name, domain);
  const ok = got === network;
  if (ok) passed++;
  rows.push([ok, `cookieAffiliate(${name}, ${domain})`, String(network), String(got)]);
}

const total = urlCases.length + cookieCases.length;
const summary = document.getElementById('summary');
summary.textContent = `${passed} / ${total} passed`;
summary.className = passed === total ? 'pass' : 'fail';
document.body.dataset.passed = String(passed);
document.body.dataset.total = String(total);

document.getElementById('results').innerHTML =
  '<tr><th></th><th>Case</th><th>Expected</th><th>Got</th></tr>' +
  rows
    .map(([ok, name, expected, got]) => {
      const cell = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      return `<tr class="${ok ? 'pass' : 'fail'}"><td>${ok ? 'PASS' : 'FAIL'}</td><td>${cell(name)}</td><td>${cell(expected)}</td><td>${cell(got)}</td></tr>`;
    })
    .join('');
