// Shared picture viewer for the judging pages: zoom and pan (linked or separate), a scale bar
// that follows the zoom, and a ruler. A view is {z, x, y}: zoom factor and the point of the
// picture (0 to 1) in the middle.

const MAX_ZOOM = 12;
const SVG = "http://www.w3.org/2000/svg";

export const viewerStyles = `
.pane { position: relative; aspect-ratio: 1; overflow: hidden; background: #000; touch-action: none; cursor: grab; user-select: none; }
.pane.ruling { cursor: crosshair; }
.pane .layer { position: absolute; inset: 0; transform-origin: 0 0; }
.pane .layer img, .pane .layer svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.pane line { stroke: #35d6ff; stroke-width: 2px; vector-effect: non-scaling-stroke; }
.pane .bar-scale { position: absolute; left: 8px; bottom: 8px; border: solid #fff; border-width: 0 2px 2px; height: 5px;
  filter: drop-shadow(0 0 2px #000); pointer-events: none; }
.pane .bar-scale span { position: absolute; left: 0; bottom: 6px; white-space: nowrap; font-size: 12px; color: #fff;
  text-shadow: 0 0 3px #000, 0 0 3px #000; }
.frame { position: relative; }
.zoom { position: absolute; top: 6px; right: 6px; display: flex; gap: 4px; }
.zoom button { width: 32px; padding: 0; background: #000c; border-color: #999; font-size: 18px; line-height: 1; }
.zoom button:disabled { opacity: .65; }
@media (pointer: coarse) { .zoom button { width: 44px; } }
`;

export const distance = (m) => (m >= 1000 ? `${+(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

// The longest 1, 2 or 5 step that is no more than a third of the width shown.
export function scaleStep(shown) {
  const limit = shown / 3, power = 10 ** Math.floor(Math.log10(limit));
  return [5, 2, 1].map((n) => n * power).find((n) => n <= limit);
}

// Panes that move together while `linked` is true. Tiles of different sizes are linked by
// ground distance, so the same number of metres is shown in each.
export class ViewGroup {
  linked = true;
  panes = new Set();

  follow(source) {
    if (!this.linked) return;
    for (const other of this.panes) {
      if (other === source) continue;
      const { z, x, y } = source.view;
      other.set({ z: z * other.metres / source.metres, x, y });
    }
  }

  fit() { for (const pane of this.panes) pane.set({ z: 1, x: 0.5, y: 0.5 }); }
}

export class Pane {
  view = { z: 1, x: 0.5, y: 0.5 };
  ruling = false;

  // metres: ground width of the picture. onTap: a press without a drag. onRule: (from, to).
  // scrolls: the pane is part of a scrolling page.
  constructor(group, { metres, onTap, onZoom, onRule, scrolls = false }) {
    Object.assign(this, { group, metres, onZoom, onRule, scrolls });
    this.element = document.createElement("div");
    this.element.className = "pane";
    this.layer = document.createElement("div");
    this.layer.className = "layer";
    this.image = document.createElement("img");
    this.image.alt = "";
    this.image.draggable = false;
    const ink = document.createElementNS(SVG, "svg");
    ink.setAttribute("viewBox", "0 0 1 1");
    ink.setAttribute("preserveAspectRatio", "none");
    this.line = document.createElementNS(SVG, "line");
    ink.append(this.line);
    this.layer.append(this.image, ink);
    this.bar = document.createElement("div");
    this.bar.className = "bar-scale";
    this.bar.append(document.createElement("span"));
    this.element.append(this.layer, this.bar);
    // the buttons sit beside the pane, not in it, so a press on one is never a drag or a tap
    this.frame = document.createElement("div");
    this.frame.className = "frame";
    const controls = document.createElement("div");
    controls.className = "zoom";
    [this.out, this.in] = [["−", "Zoom out", 0.5], ["+", "Zoom in", 2]].map(([text, label, factor]) => {
      const button = Object.assign(document.createElement("button"), { type: "button", textContent: text, title: label });
      button.setAttribute("aria-label", label);
      button.onclick = () => this.zoomAt(factor, 0.5, 0.5);
      controls.append(button);
      return button;
    });
    this.frame.append(this.element, controls);
    group.panes.add(this);
    this.listen(onTap);
    this.set({});
  }

  set(view) {
    const v = Object.assign(this.view, view);
    v.z = Math.min(MAX_ZOOM, Math.max(1, v.z));
    const half = 0.5 / v.z;
    v.x = Math.min(1 - half, Math.max(half, v.x));
    v.y = Math.min(1 - half, Math.max(half, v.y));
    this.layer.style.transform = `translate(${(0.5 - v.x * v.z) * 100}%, ${(0.5 - v.y * v.z) * 100}%) scale(${v.z})`;
    const shown = this.metres / v.z, step = scaleStep(shown);
    this.bar.style.width = `${(step / shown) * 100}%`;
    this.bar.firstChild.textContent = distance(step);
    // one finger scrolls the page until the picture is zoomed in; two fingers always zoom it
    this.element.style.touchAction = this.scrolls && v.z <= 1 ? "pan-y" : "none";
    this.out.disabled = v.z <= 1;
    this.in.disabled = v.z >= MAX_ZOOM;
    this.onZoom?.(v.z);
  }

  setRuling(on) {
    this.ruling = on;
    this.element.classList.toggle("ruling", on);
    if (!on) this.measure();
  }

  measure(from, to) {
    const ends = from ? [from, to] : [[0, 0], [0, 0]];
    ["x1", "y1", "x2", "y2"].forEach((name, i) => this.line.setAttribute(name, ends[i >> 1][i & 1]));
    this.line.style.display = from ? "" : "none";
  }

  // where the pointer is across the pane (0 to 1), and the same as a point of the picture
  across(e) {
    const box = this.element.getBoundingClientRect();
    return [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height];
  }

  point(e) {
    const [u, v] = this.across(e), { z, x, y } = this.view;
    return [(u - 0.5) / z + x, (v - 0.5) / z + y].map((n) => Math.min(1, Math.max(0, n)));
  }

  // Zooms by `factor`, keeping the picture point under (u, v) of the pane where it is.
  zoomAt(factor, u, v) {
    const { z, x, y } = this.view;
    const next = Math.min(MAX_ZOOM, Math.max(1, z * factor));
    this.set({ z: next, x: (u - 0.5) / z + x - (u - 0.5) / next, y: (v - 0.5) / z + y - (v - 0.5) / next });
    this.group.follow(this);
  }

  // Zooms about the mouse if it is over the picture, otherwise about the middle.
  zoomBy(factor) { this.zoomAt(factor, ...(this.pointer ?? [0.5, 0.5])); }

  listen(onTap) {
    let down = null, spread = 0;
    const fingers = new Map();
    const pinch = () => {
      const [a, b] = [...fingers.values()];
      return { apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        middle: { clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 } };
    };
    const lift = (e) => {
      fingers.delete(e.pointerId);
      spread = 0;
    };
    const el = this.element;
    this.measure();
    // where the mouse is over the picture, so a zoom key can work from that spot
    el.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") this.pointer = this.across(e); });
    el.addEventListener("pointerleave", () => { this.pointer = null; });
    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId, e);
      if (fingers.size > 1) {   // a second finger: this is a pinch, not a tap, drag or measure
        down = null;
        if (fingers.size === 2) spread = pinch().apart;
        return;
      }
      down = { x: e.clientX, y: e.clientY, moved: false, from: this.point(e) };
    });
    el.addEventListener("pointermove", (e) => {
      if (fingers.has(e.pointerId)) fingers.set(e.pointerId, e);
      if (spread && fingers.size === 2) {
        const { apart, middle } = pinch();
        this.zoomAt(apart / spread, ...this.across(middle));
        spread = apart;
        return;
      }
      if (!down) return;
      if (!down.moved && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) return;
      down.moved = true;
      if (this.ruling) {
        const to = this.point(e);
        this.measure(down.from, to);
        this.onRule?.(down.from, to);
        return;
      }
      const width = el.clientWidth * this.view.z;
      this.set({ x: this.view.x - (e.clientX - down.x) / width, y: this.view.y - (e.clientY - down.y) / width });
      Object.assign(down, { x: e.clientX, y: e.clientY });
      this.group.follow(this);
    });
    el.addEventListener("pointerup", (e) => {
      lift(e);
      if (down && !down.moved && !this.ruling) onTap?.();
      down = null;
    });
    el.addEventListener("pointercancel", (e) => { lift(e); down = null; });
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.zoomAt(Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0015)), ...this.across(e));
    }, { passive: false });
  }
}
