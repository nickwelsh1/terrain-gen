// Builds the river tree for the "River Network" base shape. Plain code, no three.js.
// Every river drains to the edge of the built region: none can end at a point.
// Idea of reading height from a river tree: Gaillard et al., "Dendry" (I3D 2019).

export const MARGIN = 1;          // cells of height texture around the picture, for warp and gradients
const BORDER = 3;                 // extra cells of rivers beyond that
const BRANCH = 0.655;             // wall steepness, as tuned in prototypes/valleys

export function hash2(x, y, salt, seed) {
  let n = (Math.imul((x | 0) + 32768, 1597334673) ^ Math.imul((y | 0) + 32768, 3812015801)
    ^ Math.floor(salt * 7919 + seed * 104729)) >>> 0;
  n = Math.imul(n, 1597334673) >>> 0;
  const m = Math.imul((n ^ (n >>> 16)) >>> 0, 2246822519) >>> 0;
  return [(n >>> 8) / 16777216, (m >>> 8) / 16777216];
}

function noise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y);
  let fx = x - ix, fy = y - iy;
  fx *= fx * (3 - 2 * fx);
  fy *= fy * (3 - 2 * fy);
  const v = (i, j) => hash2(ix + i, iy + j, 9, seed)[0];
  const a = v(0, 0) + (v(1, 0) - v(0, 0)) * fx;
  const b = v(0, 1) + (v(1, 1) - v(0, 1)) * fx;
  return a + (b - a) * fy;
}

// The broad surface that decides which way rivers run.
const land = (x, y, seed) =>
  0.9 * noise(x * 0.55, y * 0.55, seed) + 0.45 * noise(x * 1.3 + 17, y * 1.3 + 17, seed)
  + 0.025 * (x + y);

// Priority flood: grow the river tree inwards from the edge, always from the lowest node so far.
// A node's river height is never below the river it flows into, so water always reaches the edge.
export function drainNodes(nodes, side) {
  const open = [];
  const push = (node) => {
    open.push(node);
    for (let i = open.length - 1; i > 0;) {
      const up = (i - 1) >> 1;
      if (open[up].level <= open[i].level) break;
      [open[up], open[i]] = [open[i], open[up]];
      i = up;
    }
  };
  const pop = () => {
    const top = open[0];
    const last = open.pop();
    if (open.length) {
      open[0] = last;
      for (let i = 0; ;) {
        let low = i;
        for (const c of [2 * i + 1, 2 * i + 2]) {
          if (c < open.length && open[c].level < open[low].level) low = c;
        }
        if (low === i) break;
        [open[low], open[i]] = [open[i], open[low]];
        i = low;
      }
    }
    return top;
  };
  nodes.forEach((node) => {
    node.seen = node.i === 0 || node.j === 0 || node.i === side - 1 || node.j === side - 1;
    node.parent = null;
    if (node.seen) {
      node.level = node.land;
      push(node);
    }
  });
  while (open.length) {
    const down = pop();
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        const i = down.i + di, j = down.j + dj;
        if (i < 0 || j < 0 || i >= side || j >= side) continue;
        const node = nodes[j * side + i];
        if (node.seen) continue;
        node.seen = true;
        node.parent = down;
        node.level = Math.max(node.land, down.level + 0.01);
        push(node);
      }
    }
  }
  return nodes;
}

// A reach is two straight pieces through a shifted midpoint, so it is not a ruled line.
function addReach(out, a, b, level, seed) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const shift = (hash2(Math.floor((a.x + b.x) * 37), Math.floor((a.y + b.y) * 37), 5, seed)[0] - 0.5) * 0.5;
  const mid = { x: (a.x + b.x) / 2 - dy * shift, y: (a.y + b.y) / 2 + dx * shift, z: (a.z + b.z) / 2 };
  out.push({ a, b: mid, level }, { a: mid, b, level });
}

function nearest(x, y, segments) {
  let best = 1e18, point = null, down = null;
  for (const { a, b } of segments) {
    const abx = b.x - a.x, aby = b.y - a.y;
    const t = Math.min(1, Math.max(0, ((x - a.x) * abx + (y - a.y) * aby) / Math.max(abx * abx + aby * aby, 1e-6)));
    const qx = a.x + abx * t, qy = a.y + aby * t;
    const d = (x - qx) ** 2 + (y - qy) ** 2;
    if (d < best) {
      best = d;
      point = { x: qx, y: qy, z: a.z + (b.z - a.z) * t };
      down = a;
    }
  }
  return { point, down };
}

/** Rivers for a picture `cells` main valleys across. Trunks come first in `segments`. */
export function buildRivers(seed, cells) {
  const low = -MARGIN - BORDER;
  const side = Math.ceil(cells) + 2 * (MARGIN + BORDER);
  const nodes = [];
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const [hx, hy] = hash2(low + i, low + j, 1, seed);
      const x = low + i + 0.15 + 0.7 * hx, y = low + j + 0.15 + 0.7 * hy;
      nodes.push({ i, j, x, y, land: land(x, y, seed) });
    }
  }
  drainNodes(nodes, side);
  nodes.forEach((n) => { n.z = n.level * 0.5; });

  const segments = [];
  for (const node of nodes) if (node.parent) addReach(segments, node.parent, node, 0, seed);
  const trunkCount = segments.length;
  const trunks = segments.slice();

  // Side valleys, only where they can reach the picture.
  const scale = 1 / 3, rise = BRANCH * 0.6;
  const from = Math.floor((-MARGIN - 0.5) / scale), to = Math.ceil((cells + MARGIN + 0.5) / scale);
  for (let j = from; j <= to; j++) {
    for (let i = from; i <= to; i++) {
      const [hx, hy] = hash2(i, j, 2, seed);
      const head = { x: (i + 0.15 + 0.7 * hx) * scale, y: (j + 0.15 + 0.7 * hy) * scale };
      let { point: mouth, down } = nearest(head.x, head.y, trunks);
      const reach = Math.hypot(mouth.x - down.x, mouth.y - down.y);
      // Join downstream of the closest point, by a different amount for each branch.
      if (reach > 1e-4) {
        const want = (0.4 + 0.9 * hash2(i, j, 2.5, seed)[0]) * Math.hypot(head.x - mouth.x, head.y - mouth.y);
        const t = Math.min(0.9, want / reach);
        mouth = { x: mouth.x + (down.x - mouth.x) * t, y: mouth.y + (down.y - mouth.y) * t, z: mouth.z + (down.z - mouth.z) * t };
      }
      const length = Math.hypot(head.x - mouth.x, head.y - mouth.y);
      if (length > 1.5 * scale || length < 0.25 * scale) continue;
      addReach(segments, mouth, { ...head, z: mouth.z + rise * length }, 1, seed);
    }
  }

  const inside = nodes.filter((n) => n.x > 0 && n.y > 0 && n.x < cells && n.y < cells).map((n) => n.z);
  return { nodes, segments, trunkCount, zMin: Math.min(...inside), zMax: Math.max(...inside) };
}
