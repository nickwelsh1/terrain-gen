// node --test test-rivers.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRivers, drainNodes } from './src/hybrid/rivers.js';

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
