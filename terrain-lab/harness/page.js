// Renders a height shader into a float target: genetic-shaders, or with ?app the copy in app/.
import * as THREE from 'three';

const useApp = new URLSearchParams(location.search).has('app');
const root = useApp ? '/terrain-lab/app/src' : '/genetic-shaders/src';
const { FRAG_2D } = await import(`${root}/shaders/heightmap.frag.glsl.js`);
const { VERT_2D } = await import(`${root}/shaders/heightmap.vert.glsl.js`);
const { createUniforms, syncUniforms } = await import(`${root}/shaders/uniforms.js`);
const { Genotype } = await import(`${root}/ga/Genotype.js`);
const { PRESETS } = await import(`${root}/config/presets.js`);

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
const gl = renderer.getContext();
if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('float render targets unsupported');

const uniforms = createUniforms();
// The River Network shape is drawn to a texture before the main pass.
const rivers = useApp ? new (await import(`${root}/hybrid/RiverBaker.js`)).RiverBaker(renderer) : null;
const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: VERT_2D, fragmentShader: FRAG_2D, uniforms,
    extensions: { derivatives: true }, depthTest: false, depthWrite: false,
})));

const targets = new Map();
function targetFor(size) {
    if (!targets.has(size)) {
        targets.set(size, new THREE.WebGLRenderTarget(size, size, {
            type: THREE.FloatType, minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter, depthBuffer: false,
        }));
    }
    return targets.get(size);
}

function prepare(genes) {
    const genotype = new Genotype(genes);
    syncUniforms(uniforms, genotype);
    uniforms.uColorMode.value = 0; // grayscale: red channel is the height
    rivers?.prepare(genotype.genes, uniforms);
    return genotype.genes;
}

function draw(size, pixels, width) {
    const target = targetFor(size);
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, width, pixels);
}

function toBase64(bytes) {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
        text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(text);
}

window.harness = {
    presets: PRESETS,
    gpu() {
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    },
    // Heights as base64 float32, row 0 = top of the view.
    render(genes, size) {
        const used = prepare(genes);
        const rgba = new Float32Array(size * size * 4);
        draw(size, rgba, size);
        const heights = new Float32Array(size * size);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                heights[y * size + x] = rgba[((size - 1 - y) * size + x) * 4];
            }
        }
        return { genes: used, data: toBase64(new Uint8Array(heights.buffer)) };
    },
    // Mean milliseconds per full-frame draw. The 1 px read forces completion.
    time(genes, size, frames) {
        prepare(genes);
        const pixel = new Float32Array(4);
        draw(size, pixel, 1);
        const start = performance.now();
        for (let i = 0; i < frames; i++) draw(size, pixel, 1);
        return (performance.now() - start) / frames;
    },
};
