// Cuts fine branching gullies into a baked height grid: water runs downhill, gathers, and
// digs in proportion to how much has gathered. Every gully therefore joins a larger one.

const DX = [1, -1, 0, 0, 1, 1, -1, -1];
const DY = [0, 0, 1, -1, 1, -1, 1, -1];
const DIST = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

function hash(i) {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// Cells from lowest to highest, starting at the edge, with hollows filled just enough to drain.
function floodOrder(height, n) {
  const filled = Float64Array.from(height);
  const order = new Int32Array(n * n);
  const seen = new Uint8Array(n * n);
  const heap = [];
  const push = (cell) => {
    seen[cell] = 1;
    let at = heap.length;
    heap.push(cell);
    while (at > 0) {
      const up = (at - 1) >> 1;
      if (filled[heap[up]] <= filled[cell]) break;
      heap[at] = heap[up];
      at = up;
    }
    heap[at] = cell;
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      let at = 0;
      for (;;) {
        let next = 2 * at + 1;
        if (next >= heap.length) break;
        if (next + 1 < heap.length && filled[heap[next + 1]] < filled[heap[next]]) next++;
        if (filled[heap[next]] >= filled[last]) break;
        heap[at] = heap[next];
        at = next;
      }
      heap[at] = last;
    }
    return top;
  };
  for (let i = 0; i < n; i++) {
    for (const cell of [i, (n - 1) * n + i, i * n, i * n + n - 1]) if (!seen[cell]) push(cell);
  }
  for (let count = 0; heap.length; count++) {
    const cell = pop();
    order[count] = cell;
    const x = cell % n, y = (cell - x) / n;
    for (let k = 0; k < 8; k++) {
      const i = x + DX[k], j = y + DY[k];
      if (i < 0 || j < 0 || i >= n || j >= n || seen[j * n + i]) continue;
      const near = j * n + i;
      filled[near] = Math.max(filled[near], filled[cell] + 1e-6);
      push(near);
    }
  }
  return { filled, order };
}

// Where each cell's water goes. Picking among the lower neighbours at random (steeper ones more
// often) stops gullies from lining up with the grid.
function flow(height, n, salt) {
  const { filled, order } = floodOrder(height, n);
  const to = new Int32Array(n * n).fill(-1);
  const area = new Float32Array(n * n).fill(1);
  const drop = new Float64Array(8);
  for (let c = 0; c < n * n; c++) {
    const x = c % n, y = (c - x) / n;
    let total = 0;
    for (let k = 0; k < 8; k++) {
      const i = x + DX[k], j = y + DY[k];
      let d = 0;
      if (i >= 0 && j >= 0 && i < n && j < n) d = Math.max(filled[c] - filled[j * n + i], 0) / DIST[k];
      total += (drop[k] = d * d * d);
    }
    if (total <= 0) continue;
    let pick = hash(c + salt * n * n) * total;
    let k = 0;
    while (k < 7 && (pick -= drop[k]) > 0) k++;
    while (drop[k] === 0) k--;
    to[c] = (y + DY[k]) * n + x + DX[k];
  }
  for (let i = n * n - 1; i >= 0; i--) {
    const c = order[i];
    if (to[c] >= 0) area[to[c]] += area[c];
  }
  return { to, area, order };
}

/**
 * height: n x n grid, changed in place. keep: 0..1 per cell, 1 = leave untouched.
 * depth: most a single pass may dig, in height units.
 */
export function erode(height, keep, n, { passes = 3, depth = 0.009 } = {}) {
  for (let pass = 0; pass < passes; pass++) {
    const { to, area, order } = flow(height, n, pass);
    const before = Float32Array.from(height);
    for (let i = 0; i < n * n; i++) {   // downstream first, so a gully never digs below its outlet
      const c = order[i], low = to[c];
      if (low < 0 || area[c] < 8) continue;
      const gathered = Math.min(Math.pow(area[c] / 300, 0.45), 1);
      const slope = Math.min(Math.sqrt(Math.max(before[c] - before[low], 0) * n / 4), 1);
      const dig = depth * gathered * (0.35 + 0.65 * slope) * (1 - keep[c]);
      height[c] = Math.min(height[c], Math.max(height[c] - dig, height[low] + 1e-6));
    }
    // soften the one-cell slots into small valleys
    const cut = Float32Array.from(height, (h, c) => h - before[c]);
    for (let y = 1; y < n - 1; y++) {
      for (let x = 1; x < n - 1; x++) {
        const c = y * n + x;
        const around = (cut[c - 1] + cut[c + 1] + cut[c - n] + cut[c + n]) / 4;
        height[c] = before[c] + (0.6 * cut[c] + 0.4 * around) * (1 - keep[c]);
      }
    }
  }
  return height;
}
