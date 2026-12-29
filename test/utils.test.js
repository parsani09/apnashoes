import test from 'node:test';
import assert from 'node:assert/strict';
import { effectivePrice, slugify } from '../server/utils.js';

test('effective price uses a valid sale price and ignores invalid discounts', () => {
  assert.equal(effectivePrice({ price: 120, salePrice: 90 }), 90);
  assert.equal(effectivePrice({ price: 120, salePrice: 120 }), 120);
  assert.equal(effectivePrice({ price: 120, salePrice: 140 }), 120);
  assert.equal(effectivePrice({ price: 120, salePrice: null }), 120);
});

test('slugify produces stable URL-safe product slugs', () => {
  assert.equal(slugify('Everyday Runner — V2'), 'everyday-runner-v2');
  assert.equal(slugify('  APNA  Shoes!!  '), 'apna-shoes');
});
