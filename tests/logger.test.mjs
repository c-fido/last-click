import test from 'node:test';
import assert from 'node:assert/strict';
import { redactEvent } from '../logger/analysis.js';

test('redacted export keeps coupon extensions and Affiliate Guard only', () => {
  const start = redactEvent({
    type: 'session-start',
    extensions: [
      { name: 'PayPal Honey', couponLike: true },
      { name: 'Affiliate Guard', couponLike: false },
      { name: 'Password Manager', couponLike: false },
    ],
  });
  assert.deepEqual(start.extensions.map((x) => x.name), ['PayPal Honey', 'Affiliate Guard']);

  assert.equal(redactEvent({ type: 'extension-disabled', name: 'Affiliate Guard', couponLike: false }).name, 'Affiliate Guard');
  assert.equal(redactEvent({ type: 'extension-disabled', name: 'Password Manager', couponLike: false }).name, '[redacted]');
});
