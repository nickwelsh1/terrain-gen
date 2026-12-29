// node --test test-erode.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { erode } from './src/hybrid/erode.js';

const N = 64;
const slope = () => Float32Array.from({ length: N * N }, (_, i) => 0.2 + 0.5 * Math.floor(i / N) / N
  + 0.002 * Math.sin(i * 12.9898));

test('gullies only dig, and leave protected cells alone', () => {
  const before = slope(), after = slope();
  const keep = Float32Array.from({ length: N * N }, (_, i) => (i % N < 8 ? 1 : 0));
  erode(after, keep, N);
  let dug = 0;
  after.forEach((h, i) => {
    assert.ok(h <= before[i] + 1e-6);
    if (keep[i]) assert.equal(h, before[i]);
    else dug += before[i] - h;
  });
  assert.ok(dug > 0);
});

test('the same grid erodes the same way', () => {
  const keep = new Float32Array(N * N);
  assert.deepEqual(erode(slope(), keep, N), erode(slope(), keep, N));
});
