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

// ---- Canyon mode: winding rivers with branching side gullies, for walls cut from a tableland ----

const TROUGH = 0.3, FALL = 0.14;   // a low line across the map that collects one main river

/**
 * Channel pieces as {a, b, floor}: `a` is the downstream end, z the bed height, `lift` how far the
 * channel has faded out (0 = a full canyon, `width` = nothing), `floor` the half-width of its floor.
 */
export function buildCanyons(seed, cells, meander, width) {
  const low = -MARGIN - BORDER;
  const side = Math.ceil(cells) + 2 * (MARGIN + BORDER);
  const nodes = [];
  const turn = hash2(11, 5, 3, seed)[0] * 2 * Math.PI;
  const ux = Math.cos(turn), uy = Math.sin(turn), mid = cells / 2;
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      const [hx, hy] = hash2(low + i, low + j, 1, seed);
      const x = low + i + 0.15 + 0.7 * hx, y = low + j + 0.15 + 0.7 * hy;
      const along = (x - mid) * ux + (y - mid) * uy, across = (y - mid) * ux - (x - mid) * uy;
      const slope = TROUGH * Math.abs(across) + FALL * along;
      nodes.push({ i, j, x, y, land: 0.5 * land(x, y, seed) + slope, area: 1 });
    }
  }
  drainNodes(nodes, side);
  nodes.forEach((n) => { n.z = n.level * 0.5; });
  // A node is always higher than the node it drains to, so this order passes all water down.
  for (const n of nodes.slice().sort((p, q) => q.level - p.level)) if (n.parent) n.parent.area += n.area;

  const pieces = [];
  const size = (area) => Math.min(1, Math.sqrt(area / 24));
  // The biggest river flowing into each node: the one its own reach runs smoothly on into.
  for (const n of nodes) {
    const down = n.parent;
    if (down && (!down.main || n.area > down.main.area)) down.main = n;
  }
  for (const node of nodes) {
    const down = node.parent;
    if (!down) continue;
    const big = size(node.area);
    const lift = width * 0.75 * (1 - big) ** 2;
    const floor = 0.006 + 0.05 * big * big;
    // A curve through the river's nodes (Catmull-Rom), then bends added across it. The bends are
    // nothing at the nodes and turn the same way round in every reach, so they join smoothly.
    const before = down.parent ?? { x: 2 * down.x - node.x, y: 2 * down.y - node.y };
    const after = node.main ?? { x: 2 * node.x - down.x, y: 2 * node.y - down.y };
    const curve = (k, t) => {
      const p0 = before[k], p1 = down[k], p2 = node[k], p3 = after[k];
      return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
        + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
    };
    const swing = meander * (0.04 + 0.2 * big);
    let last = { x: down.x, y: down.y, z: down.z, lift };
    for (let k = 1; k <= 40; k++) {
      const t = k / 40;
      const along = t + meander * 0.05 * Math.sin(4 * Math.PI * t);   // leans the bends into loops
      const off = swing * (Math.sin(2 * Math.PI * t) + 0.25 * Math.sin(6 * Math.PI * t));
      const dx = curve('x', along + 0.01) - curve('x', along - 0.01);
      const dy = curve('y', along + 0.01) - curve('y', along - 0.01);
      const len = Math.hypot(dx, dy) || 1;
      const next = { x: curve('x', along) - (dy / len) * off, y: curve('y', along) + (dx / len) * off,
        z: down.z + (node.z - down.z) * t, lift };
      pieces.push({ a: last, b: next, floor, level: 0 });
      last = next;
    }
  }

  // Side gullies, three sizes. Each joins an older channel and fades out towards its head.
  for (const [level, scale, reach] of [[1, 1 / 2.5, 1.5], [2, 1 / 6, 1.6], [3, 1 / 14, 1.6]]) {
    const bins = new Map();
    for (const piece of pieces) {
      const key = `${Math.floor(piece.a.x)},${Math.floor(piece.a.y)}`;
      if (!bins.has(key)) bins.set(key, []);
      bins.get(key).push(piece);
    }
    const from = Math.floor((-MARGIN - 0.3) / scale), to = Math.ceil((cells + MARGIN + 0.3) / scale);
    for (let j = from; j <= to; j++) {
      for (let i = from; i <= to; i++) {
        const [hx, hy] = hash2(i, j, 2 + level, seed);
        const head = { x: (i + 0.1 + 0.8 * hx) * scale, y: (j + 0.1 + 0.8 * hy) * scale };
        let best = 1e18, mouth = null, floor = 0;
        for (let v = -1; v <= 1; v++) {
          for (let u = -1; u <= 1; u++) {
            for (const p of bins.get(`${Math.floor(head.x) + u},${Math.floor(head.y) + v}`) ?? []) {
              const d = (head.x - p.a.x) ** 2 + (head.y - p.a.y) ** 2;
              if (d < best) { best = d; mouth = p.a; floor = p.floor; }
            }
          }
        }
        if (!mouth || mouth.lift > 0.7 * width) continue;
        const length = Math.sqrt(best);
        if (length > reach * scale || length < 0.3 * scale) continue;
        const dx = head.x - mouth.x, dy = head.y - mouth.y;
        const topLift = width * (0.85 + 0.15 * level / 3);
        let last = mouth;
        for (let k = 1; k <= 5; k++) {
          const t = k / 5;
          const off = k < 5 ? (hash2(i * 8 + k, j, 7 + level, seed)[0] - 0.5) * 0.22 : 0;
          const next = { x: mouth.x + dx * t - dy * off, y: mouth.y + dy * t + dx * off,
            z: mouth.z + 0.04 * length * t, lift: mouth.lift + (topLift - mouth.lift) * t ** 1.5 };
          pieces.push({ a: last, b: next, floor: Math.min(floor, 0.006 / level), level });
          last = next;
        }
      }
    }
  }
  return pieces;
}
