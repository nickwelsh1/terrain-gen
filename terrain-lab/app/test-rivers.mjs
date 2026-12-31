// node --test test-rivers.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCanyons, buildRivers, drainNodes } from './src/hybrid/rivers.js';

test('every river reaches the edge without flowing uphill', () => {
  for (const seed of [1, 137.5, 999]) {
    const { nodes } = buildRivers(seed, 5);
    for (let node of nodes) {
      for (let steps = 0; node.parent; steps++) {
        assert.ok(steps < nodes.length, 'loop in the river tree');
        assert.ok(node.parent.level < node.level, 'river flows uphill');
        node = node.parent;
      }
      const side = Math.sqrt(nodes.length);
      assert.ok(node.i === 0 || node.j === 0 || node.i === side - 1 || node.j === side - 1, 'river ends inland');
    }
  }
});

test('a basin is filled rather than left as a dead end', () => {
  const side = 3;
  const nodes = Array.from({ length: 9 }, (_, k) => ({ i: k % 3, j: Math.floor(k / 3), land: k === 4 ? 0 : 1 }));
  drainNodes(nodes, side);
  assert.ok(nodes[4].parent);
  assert.ok(nodes[4].level > nodes[4].parent.level);
});

test('the same seed gives the same rivers', () => {
  assert.deepEqual(buildRivers(7, 4).segments, buildRivers(7, 4).segments);
});

test('canyon channels are joined up and never climb downstream', () => {
  for (const seed of [1, 137.5, 999]) {
    const pieces = buildCanyons(seed, 3, 1, 0.3);
    assert.ok(pieces.some((p) => p.level === 0) && pieces.some((p) => p.level === 3));

    for (const { a, b } of pieces) {
      assert.ok([a.x, a.y, a.z, a.lift, b.x, b.y, b.z, b.lift].every(Number.isFinite));
      assert.ok(b.z >= a.z - 1e-9, 'channel climbs downstream');
    }
  }
});
