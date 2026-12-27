// Runs the unmodified genetic-shaders matcher headlessly, with optional fixes applied from outside.
import * as THREE from 'three';
import '../harness/page.js';
import { Store } from '/genetic-shaders/src/state/store.js';
import { OffscreenTileRenderer } from '/genetic-shaders/src/renderer/OffscreenTileRenderer.js';
import { EvolutionScheduler } from '/genetic-shaders/src/ga/EvolutionScheduler.js';
import { Genotype } from '/genetic-shaders/src/ga/Genotype.js';
import { populateGrid, randomGenotype } from '/genetic-shaders/src/ga/GeneticEngine.js';
import { PRESETS, DEFAULT_PRESET } from '/genetic-shaders/src/config/presets.js';
import { loadImageLuminance, downsampleLuminance } from '/genetic-shaders/src/matcher/ImageAnalyzer.js';
import { extractFeatures } from '/genetic-shaders/src/matcher/FeatureExtractor.js';
import { scoreCandidate } from '/genetic-shaders/src/matcher/FitnessEvaluator.js';
import { syncUniforms } from '/genetic-shaders/src/shaders/uniforms.js';

const MASTER = 256;   // the size the app keeps targets at
const ANALYSIS = 128; // the app's default analysis size

const tiles = new OffscreenTileRenderer();
const floatTargets = new Map();

function seedRandom(seed) {
    let a = seed >>> 0;
    Math.random = () => {
        a = (a + 0x6D2B79F5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function flipRows(lum, size) {
    const out = new Float32Array(lum.length);
    for (let y = 0; y < size; y++) {
        out.set(lum.subarray((size - 1 - y) * size, (size - y) * size), y * size);
    }
    return out;
}

// Same as tileRenderer.sampleLuminance but without rounding to 8 bits. Row 0 = top.
function sampleFloat(genotype, size) {
    if (!floatTargets.has(size)) {
        floatTargets.set(size, new THREE.WebGLRenderTarget(size, size, {
            type: THREE.FloatType, minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter, depthBuffer: false,
        }));
    }
    const target = floatTargets.get(size);
    syncUniforms(tiles.uniforms, genotype);
    tiles.uniforms.uColorMode.value = 0;
    tiles.renderer.setRenderTarget(target);
    tiles.renderer.render(tiles.scene, tiles.camera);
    const rgba = new Float32Array(size * size * 4);
    tiles.renderer.readRenderTargetPixels(target, 0, 0, size, size, rgba);
    tiles.renderer.setRenderTarget(null);
    const lum = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) lum[y * size + x] = rgba[((size - 1 - y) * size + x) * 4];
    }
    return lum;
}
// Candidates shrunk the same way as the target: rendered at MASTER, then area averaged.
const sampleAveraged = (genotype, size) => downsampleLuminance(sampleFloat(genotype, MASTER), MASTER, size);
const sample8 = tiles.sampleLuminance.bind(tiles);

// The app's own path from an image file to a target buffer.
async function loadPng(base64) {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
    return (await loadImageLuminance(blob)).lum;
}

// The app's own render-to-canvas, saved as a PNG.
function exportPng(genes) {
    const canvas = document.createElement('canvas');
    tiles.renderToCanvas(new Genotype(genes), canvas, MASTER);
    return canvas.toDataURL('image/png').split(',')[1];
}

function floatsFrom(base64) {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    return new Float32Array(bytes.buffer);
}

window.diag = {
    exportPng,
    randomGenes(seed) {
        seedRandom(seed);
        return randomGenotype().genes;
    },
    // How the app's loaded target lines up with its own candidate readback of the same terrain.
    async orientation(genes) {
        const loaded = await loadPng(exportPng(genes));
        const candidate = sample8(new Genotype(genes), MASTER);
        const flipped = flipRows(loaded, MASTER);
        const diff = (a) => a.reduce((s, v, i) => s + Math.abs(v - candidate[i]), 0) / a.length;
        return { asLoaded: diff(loaded), flipped: diff(flipped) };
    },
    // options: {png | lum (base64 float32, row 0 = top) | genes, upright, float, unlocked,
    //           layout, generations, seed, truth}
    async match(options) {
        const { averaged, float, upright, unlocked, layout, generations, seed, truth } = options;
        let master;
        if (options.png) {
            master = await loadPng(options.png);          // row 0 = bottom, as the app has it
            if (upright) master = flipRows(master, MASTER);
        } else {
            master = floatsFrom(options.lum);             // already upright
        }
        tiles.sampleLuminance = averaged ? sampleAveraged : float ? sampleFloat : sample8;
        seedRandom(seed);
        const store = new Store();
        const state = store.state;
        state.parent = new Genotype(PRESETS[DEFAULT_PRESET]);
        if (unlocked) state.lockedGenes = new Set();
        state.matcher.layout = Boolean(layout);
        state.centerIndex = 4;
        state.cells = populateGrid(state.parent, 3, { locked: state.lockedGenes });
        const lum = downsampleLuminance(master, MASTER, ANALYSIS);
        state.target = { lum: master, lumSize: MASTER, features: extractFeatures(lum, ANALYSIS) };
        const score = (g) => scoreCandidate(
            tiles.sampleLuminance(g, ANALYSIS), state.target.features, { layout: state.matcher.layout });
        const truthScore = truth ? score(new Genotype(truth)).total * 100 : null;

        const scheduler = new EvolutionScheduler({ store, tileRenderer: tiles });
        const history = [];
        const started = performance.now();
        await new Promise((resolve) => {
            scheduler.onGeneration = (auto) => {
                history.push(auto.bestFitness);
                // At its own target score the app stops itself, after this callback.
                if (auto.generation >= generations || auto.bestFitness >= scheduler.runTargetFitness) {
                    scheduler.stop();
                    resolve();
                }
            };
            scheduler.start();
        });
        const best = state.auto.bestGenotype;
        const parts = score(best);
        return {
            genes: best.genes,
            score: parts.total * 100,
            parts: { hist: parts.hist, fft: parts.fft, lap: parts.lap, slope: parts.slope, layout: parts.layout },
            truthScore,
            history,
            seconds: (performance.now() - started) / 1000,
        };
    },
};
