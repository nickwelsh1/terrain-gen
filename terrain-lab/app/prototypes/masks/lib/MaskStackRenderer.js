import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createUniforms, syncUniforms } from '../../../src/shaders/uniforms.js';
import { VERT_2D } from '../../../src/shaders/heightmap.vert.glsl.js';
import {
  FRAG_LAYER, FRAG_COMPOSE, FRAG_MASKVIEW, FRAG_PROBE, FRAG_DISPLAY, VERT_DISPLAY_3D,
} from './shaders.js';
import { MAX_TERMS, packMask } from './maskTypes.js';
import { paletteStops } from './palettes.js';
import { ensureMaskShader } from './layers.js';

const MODE_IDS = { replace: 0, fill: 1, add: 2 };
const MESH_SEGMENTS = 192;

// Render-to-texture layer compositor.
//
//   per layer:  genotype ──► layerTex (float: h, ridge, lap)
//   per stage:  comp[i-1] + layerTex[i] + mask(comp[i-1]) ──► comp[i] (float: rgb colour, a height)
//   display:    comp[last] ──► 2D quad or displaced 3D mesh, optional mask overlay
//
// Layers are plain objects (see layers.js makeLayer). The renderer caches layer /
// mask-shader passes keyed by gene JSON, so mask / blend edits only re-run compose.
export class MaskStackRenderer {
  constructor({ canvas = null, size = 512, interactive = true } = {}) {
    this.size = size;
    this.interactive = interactive && !!canvas;
    this.canvas = canvas ?? document.createElement('canvas');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.floatLinear = this.renderer.extensions.has('OES_texture_float_linear');
    this.filter = this.floatLinear ? THREE.LinearFilter : THREE.NearestFilter;

    this.layers = [];
    this.states = new Map(); // layer.id -> { layerTex, maskTex, comp, mat, maskMat, key, maskKey }
    this.view = {
      mode: '2d', maskLayerId: null, maskStyle: 0, relief: 0.28, shade: 1, heightView: false,
    };
    this._stackDirty = true;
    this._viewDirty = true;

    this._buildPassInfrastructure();
    this._buildDisplay();

    if (this.interactive) {
      this._resizeObserver = new ResizeObserver(() => this._onResize());
      this._resizeObserver.observe(this.canvas.parentElement || this.canvas);
      this._onResize();
      this._tick = this._tick.bind(this);
      requestAnimationFrame(this._tick);
    }
  }

  // ----- setup -------------------------------------------------------------

  _target(type) {
    return new THREE.WebGLRenderTarget(this.size, this.size, {
      type,
      format: THREE.RGBAFormat,
      minFilter: type === THREE.UnsignedByteType ? THREE.LinearFilter : this.filter,
      magFilter: type === THREE.UnsignedByteType ? THREE.LinearFilter : this.filter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
  }

  _buildPassInfrastructure() {
    const s = this.size;
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    const texel = new THREE.Vector2(1 / s, 1 / s);
    const vec4s = () => Array.from({ length: MAX_TERMS }, () => new THREE.Vector4());
    this.cu = {
      uBase: { value: null },
      uLayer: { value: null },
      uMaskTex: { value: null },
      uTexel: { value: texel },
      uRelief: { value: this.view.relief },
      uIsBase: { value: 0 },
      uAmount: { value: 1 },
      uMode: { value: 0 },
      uAmp: { value: 1 },
      uOffset: { value: 0 },
      uSmooth: { value: 0.06 },
      uPalCount: { value: 2 },
      uPalCol: { value: Array.from({ length: 4 }, () => new THREE.Vector3()) },
      uPalPos: { value: [0, 1, 1, 1] },
      uTermCount: { value: 0 },
      uTermType: { value: [0, 0, 0, 0] },
      uTermP: { value: vec4s() },
      uTermInv: { value: [0, 0, 0, 0] },
      uCombineOr: { value: 0 },
      uMaskInvert: { value: 0 },
      uMaskWarp: { value: 0 },
      uMaskWarpFreq: { value: 6 },
      uMaskSeed: { value: 3.7 },
      uProbeUV: { value: new THREE.Vector2(0.5, 0.5) },
    };
    this.composeMat = new THREE.ShaderMaterial({
      vertexShader: VERT_2D, fragmentShader: FRAG_COMPOSE, uniforms: this.cu,
      depthTest: false, depthWrite: false,
    });
    this.maskViewMat = new THREE.ShaderMaterial({
      vertexShader: VERT_2D, fragmentShader: FRAG_MASKVIEW, uniforms: this.cu,
      depthTest: false, depthWrite: false,
    });
    this.probeMat = new THREE.ShaderMaterial({
      vertexShader: VERT_2D, fragmentShader: FRAG_PROBE, uniforms: this.cu,
      depthTest: false, depthWrite: false,
    });
    this.probeTarget = new THREE.WebGLRenderTarget(8, 1, {
      type: THREE.FloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    this.maskViewTarget = this._target(THREE.UnsignedByteType);
    this.thumbTarget = this._target(THREE.UnsignedByteType);
  }

  _buildDisplay() {
    const s = this.size;
    this.du = {
      uComp: { value: null },
      uMaskView: { value: this.maskViewTarget.texture },
      uTexel: { value: new THREE.Vector2(1 / s, 1 / s) },
      uRelief: { value: this.view.relief },
      uBoost: { value: 3 },
      uShade: { value: 1 },
      uMaskStyle: { value: 0 },
      uHeightView: { value: 0 },
    };
    this.display2dMat = new THREE.ShaderMaterial({
      vertexShader: VERT_2D, fragmentShader: FRAG_DISPLAY, uniforms: this.du,
      depthTest: false, depthWrite: false,
    });
    if (!this.interactive) return;

    this.scene3d = new THREE.Scene();
    this.scene3d.background = new THREE.Color(0x0a0d14);
    this.cam3d = new THREE.PerspectiveCamera(42, 1, 0.01, 20);
    this.cam3d.position.set(1.55, 1.35, 1.55);
    this.display3dMat = new THREE.ShaderMaterial({
      vertexShader: VERT_DISPLAY_3D, fragmentShader: FRAG_DISPLAY, uniforms: this.du,
    });
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2, MESH_SEGMENTS, MESH_SEGMENTS),
      this.display3dMat,
    );
    this.mesh.rotation.x = -Math.PI / 2;
    this.scene3d.add(this.mesh);

    this.controls = new OrbitControls(this.cam3d, this.canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.12;
    this.controls.maxDistance = 6;
    this.controls.minDistance = 0.6;
    this.controls.enabled = false;
    this.controls.addEventListener('change', () => { this._viewDirty = true; });
  }

  // ----- public API --------------------------------------------------------

  // Set the layer list (bottom first). Hidden layers are skipped.
  setLayers(layers) {
    this.layers = layers.filter((l) => l.visible !== false);
    this.invalidate();
  }

  setView(patch) {
    Object.assign(this.view, patch);
    this.controls && (this.controls.enabled = this.view.mode === '3d');
    this._viewDirty = true;
  }

  invalidate() {
    this._stackDirty = true;
    this._viewDirty = true;
  }

  // Run layer + compose passes (cached per layer by gene JSON).
  renderStack() {
    const used = new Set();
    this.layers.forEach((layer, i) => {
      used.add(layer.id);
      const st = this._state(layer);
      const key = JSON.stringify(layer.genotype.genes);
      if (key !== st.key) {
        syncUniforms(st.mat.uniforms, layer.genotype);
        this._pass(st.mat, st.layerTex);
        st.key = key;
      }
      const pk = packMask(layer.mask);
      if (pk.usesShader) {
        const g = ensureMaskShader(layer.mask);
        const mkey = JSON.stringify(g.genes);
        if (mkey !== st.maskKey) {
          syncUniforms(st.maskMat.uniforms, g);
          this._pass(st.maskMat, st.maskTex);
          st.maskKey = mkey;
        }
      }
      const baseTex = i > 0 ? this._state(this.layers[i - 1]).comp.texture : st.layerTex.texture;
      this._bindStage(layer, st, pk, baseTex, i === 0);
      this._pass(this.composeMat, st.comp);
    });
    for (const id of [...this.states.keys()]) {
      if (!used.has(id)) this._disposeState(id);
    }
    this._stackDirty = false;
  }

  // Renders the mask of `layer` into maskViewTarget (greyscale).
  renderMaskView(layer) {
    const idx = this.layers.indexOf(layer);
    if (idx < 0) return;
    const st = this._state(layer);
    const pk = packMask(layer.mask);
    const baseTex = idx > 0 ? this._state(this.layers[idx - 1]).comp.texture : st.comp.texture;
    this._bindStage(layer, st, pk, baseTex, false);
    this._pass(this.maskViewMat, this.maskViewTarget);
  }

  draw() {
    if (this._stackDirty) this.renderStack();
    const last = this.layers[this.layers.length - 1];
    if (!last) return;
    const u = this.du;
    u.uComp.value = this._state(last).comp.texture;
    u.uRelief.value = this.view.relief;
    u.uShade.value = this.view.shade;
    u.uHeightView.value = this.view.heightView ? 1 : 0;
    this.cu.uRelief.value = this.view.relief;

    const maskLayer = this.layers.find((l) => l.id === this.view.maskLayerId);
    if (maskLayer && this.view.maskStyle > 0) {
      this.renderMaskView(maskLayer);
      u.uMaskStyle.value = this.view.maskStyle;
    } else {
      u.uMaskStyle.value = 0;
    }

    if (this.view.mode === '3d' && this.interactive) {
      u.uBoost.value = 1.3;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene3d, this.cam3d);
    } else {
      u.uBoost.value = 2;
      this.quad.material = this.display2dMat;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.quadScene, this.quadCam);
    }
    this._viewDirty = false;
  }

  // Evaluate one layer's mask at a single point (u, v in 0..1, v up) and explain it.
  // Runs the same mask code as the real compose pass; see FRAG_PROBE for the layout.
  probe(layer, u, v) {
    const idx = this.layers.indexOf(layer);
    if (idx < 0) return null;
    if (this._stackDirty) this.renderStack();
    const st = this._state(layer);
    const pk = packMask(layer.mask);
    const baseTex = idx > 0 ? this._state(this.layers[idx - 1]).comp.texture : st.comp.texture;
    this._bindStage(layer, st, pk, baseTex, false);
    this.cu.uProbeUV.value.set(u, v);
    this._pass(this.probeMat, this.probeTarget);
    const buf = new Float32Array(8 * 4);
    this.renderer.readRenderTargetPixels(this.probeTarget, 0, 0, 8, 1, buf);
    const px = (i) => Array.from(buf.subarray(i * 4, i * 4 + 4));
    const terms = [];
    for (let i = 0; i < pk.count; i++) {
      const [measure, pre, post, extra] = px(i);
      terms.push({ measure, pre, post, extra });
    }
    const [warp, combined, mask, heightBelow] = px(4);
    const below = px(5);
    const own = px(6);
    return {
      terms, warp, combined, mask, heightBelow,
      colourBelow: below.slice(0, 3), layerHeight: own[0],
    };
  }

  // ----- offscreen readback (gallery thumbnails) ----------------------------

  // Greyscale mask of `layer` -> 2D canvas.
  maskToCanvas(layer, dst) {
    this.renderMaskView(layer);
    this._readToCanvas(this.maskViewTarget, dst);
  }

  // Composite up to layer index `upTo` (default: top) -> 2D canvas.
  // heightView: greyscale height instead of colour. maskLayer: tint where that layer's mask applies.
  finalToCanvas(dst, {
    shade = 1, relief = this.view.relief, heightView = false, upTo = null, maskLayer = null,
  } = {}) {
    const top = upTo === null ? this.layers[this.layers.length - 1] : this.layers[upTo];
    if (!top) return;
    const u = this.du;
    u.uComp.value = this._state(top).comp.texture;
    u.uRelief.value = relief;
    u.uShade.value = shade;
    u.uHeightView.value = heightView ? 1 : 0;
    u.uBoost.value = 3;
    this.cu.uRelief.value = relief;
    if (maskLayer) {
      this.renderMaskView(maskLayer);
      u.uMaskStyle.value = 1;
    } else {
      u.uMaskStyle.value = 0;
    }
    this._pass(this.display2dMat, this.thumbTarget);
    this._readToCanvas(this.thumbTarget, dst);
  }

  // ----- internals ---------------------------------------------------------

  _state(layer) {
    let st = this.states.get(layer.id);
    if (!st) {
      const mk = (frag) => new THREE.ShaderMaterial({
        vertexShader: VERT_2D, fragmentShader: frag, uniforms: createUniforms(),
        depthTest: false, depthWrite: false,
      });
      st = {
        layerTex: this._target(THREE.FloatType),
        maskTex: this._target(THREE.FloatType),
        comp: this._target(THREE.FloatType),
        mat: mk(FRAG_LAYER),
        maskMat: mk(FRAG_LAYER),
        key: null,
        maskKey: null,
      };
      this.states.set(layer.id, st);
    }
    return st;
  }

  _disposeState(id) {
    const st = this.states.get(id);
    if (!st) return;
    st.layerTex.dispose();
    st.maskTex.dispose();
    st.comp.dispose();
    st.mat.dispose();
    st.maskMat.dispose();
    this.states.delete(id);
  }

  _bindStage(layer, st, pk, baseTex, isBase) {
    const u = this.cu;
    u.uBase.value = baseTex;
    u.uLayer.value = st.layerTex.texture;
    u.uMaskTex.value = st.maskTex.texture;
    u.uIsBase.value = isBase ? 1 : 0;
    const b = layer.blend;
    u.uMode.value = MODE_IDS[b.mode] ?? 0;
    u.uAmount.value = b.amount;
    u.uAmp.value = b.amp;
    u.uOffset.value = b.offset;
    u.uSmooth.value = b.smooth;
    const stops = paletteStops(layer.palette);
    u.uPalCount.value = stops.length;
    for (let i = 0; i < 4; i++) {
      const s = stops[Math.min(i, stops.length - 1)];
      u.uPalCol.value[i].set(s.rgb[0], s.rgb[1], s.rgb[2]);
      u.uPalPos.value[i] = i < stops.length ? s.pos : 1;
    }
    u.uTermCount.value = pk.count;
    for (let i = 0; i < MAX_TERMS; i++) {
      u.uTermType.value[i] = pk.types[i];
      u.uTermInv.value[i] = pk.inv[i];
      u.uTermP.value[i].set(...pk.params[i]);
    }
    u.uCombineOr.value = pk.combineOr;
    u.uMaskInvert.value = pk.invert;
    u.uMaskWarp.value = pk.warp;
    u.uMaskWarpFreq.value = pk.warpFreq;
    u.uMaskSeed.value = pk.seed;
  }

  _pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quadScene, this.quadCam);
    this.renderer.setRenderTarget(null);
  }

  _readToCanvas(target, dst) {
    const s = this.size;
    const buf = new Uint8Array(s * s * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, s, s, buf);
    const img = new ImageData(s, s);
    const row = s * 4;
    for (let y = 0; y < s; y++) {
      img.data.set(buf.subarray((s - 1 - y) * row, (s - y) * row), y * row);
    }
    dst.width = s;
    dst.height = s;
    dst.getContext('2d').putImageData(img, 0, 0);
  }

  _onResize() {
    const el = this.canvas.parentElement;
    if (!el) return;
    const w = Math.max(64, el.clientWidth);
    const h = Math.max(64, el.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h, false);
    this.cam3d.aspect = w / h;
    this.cam3d.updateProjectionMatrix();
    this._viewDirty = true;
  }

  _tick() {
    if (this._disposed) return;
    if (this.view.mode === '3d' && this.controls.enabled && this.controls.update()) {
      this._viewDirty = true;
    }
    if (this._stackDirty || this._viewDirty) this.draw();
    requestAnimationFrame(this._tick);
  }

  dispose() {
    this._disposed = true;
    this._resizeObserver?.disconnect();
    this.controls?.dispose();
    for (const id of [...this.states.keys()]) this._disposeState(id);
    this.probeTarget.dispose();
    this.renderer.dispose();
  }
}
