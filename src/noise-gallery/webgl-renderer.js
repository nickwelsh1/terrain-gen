// Single shared offscreen WebGL renderer for all Noise Gallery cards.
// Uses ONE WebGL context (avoiding the browser's ~8-16 context limit) and blits
// each rendered frame into the card's lightweight 2D canvas.

import {
    VERT_SHADER,
    BASE_NOISE_FRAG,
    CUSTOM_NOISE_FRAG,
    STRIATIONS_FRAG,
    EROSION_FRAG,
} from './shaders.js';

export const CANVAS_SIZE = 256;

const FRAG_SOURCES = {
    base: BASE_NOISE_FRAG,
    custom: CUSTOM_NOISE_FRAG,
    striations: STRIATIONS_FRAG,
    erosion: EROSION_FRAG,
};

const BASE_TYPE_IDS = {
    OpenSimplex2: 0,
    OpenSimplex2S: 1,
    Perlin: 2,
    Value: 3,
    ValueCubic: 4,
    Cellular: 5,
};

const FRACTAL_TYPE_IDS = {
    None: 0,
    FBm: 1,
    Ridged: 2,
    PingPong: 3,
    DomainWarpProgressive: 4,
};

const CELLULAR_RETURN_IDS = {
    Distance: 0,
    CellValue: 1,
    Distance2Sub: 2,
    CellularFaults: 3,
};

const CUSTOM_MODE_IDS = {
    value: 0,
    fbm: 1,
    ridged: 2,
    warp: 3,
    ridgedCross: 4,
    sine: 5,
    square: 6,
    triangle: 7,
    sawtooth: 8,
};

const STRIATIONS_MODE_IDS = {
    anisotropic: 0,
    sineCrests: 1,
    sawtoothCrests: 2,
};

const EROSION_BASE_IDS = {
    fbm: 0,
    ridged: 1,
    cellular: 2,
    warp: 3,
    square: 4,
    circle: 5,
    triangle: 6,
};

export function getProgramKey(card) {
    return card.shader;
}

export function buildUniformValues(card, state) {
    const seed = state.seed ?? 1337;
    const frequency = state.frequency ?? card.params.frequency ?? 0.02;

    if (card.shader === 'base') {
        const isCross = card.modifierType === 'crossAngle';
        const isFaults = card.customType === 'cellularFaults';
        const octaves = !isCross && !isFaults
            ? Math.max(1, Math.min(10, Math.round(state.modifier ?? card.params.octaves ?? 3)))
            : (card.params.octaves ?? 5);
        const cellularReturn = isFaults
            ? CELLULAR_RETURN_IDS.CellularFaults
            : (CELLULAR_RETURN_IDS[card.returnType] ?? 0);

        return {
            uSeed: { type: '1f', value: seed },
            uFrequency: { type: '1f', value: frequency },
            uBaseType: { type: '1i', value: BASE_TYPE_IDS[card.baseType] ?? 0 },
            uFractalType: { type: '1i', value: FRACTAL_TYPE_IDS[card.fractalType] ?? 0 },
            uCellularReturn: { type: '1i', value: cellularReturn },
            uOctaves: { type: '1i', value: octaves },
            uJitter: { type: '1f', value: card.params.jitter ?? 1.0 },
            uContrast: { type: '1f', value: state.modifier ?? card.params.contrast ?? 1.0 },
            uCrossAngle: { type: '1f', value: state.modifier ?? card.params.crossAngle ?? 55 },
            uCrossed: { type: '1i', value: isCross ? 1 : 0 },
        };
    }

    if (card.shader === 'custom') {
        return {
            uSeed: { type: '1f', value: seed },
            uFrequency: { type: '1f', value: frequency },
            uMode: { type: '1i', value: CUSTOM_MODE_IDS[card.customType] ?? 1 },
            uModifier: { type: '1f', value: state.modifier ?? card.params.crossAngle ?? card.params.waveFreq ?? card.params.warpAmount ?? 0.3 },
        };
    }

    if (card.shader === 'striations') {
        return {
            uSeed: { type: '1f', value: seed },
            uFrequency: { type: '1f', value: frequency },
            uMode: { type: '1i', value: STRIATIONS_MODE_IDS[card.customType] ?? 0 },
            uLineFreq: { type: '1f', value: state.lineFrequency ?? card.params.lineFrequency ?? 3 },
            uDisplacement: { type: '1f', value: state.displacement ?? card.params.displacement ?? 0.3 },
            uAngle: { type: '1f', value: state.angle ?? card.params.angle ?? 0 },
            uAngle2: { type: '1f', value: state.angle2 ?? card.params.angle2 ?? 30 },
            uLineWidth: { type: '1f', value: state.lineWidth ?? card.params.lineWidth ?? 0.12 },
            uWaviness: { type: '1f', value: state.waviness ?? card.params.waviness ?? 1.0 },
            uSpacingVar: { type: '1f', value: state.spacingVar ?? card.params.spacingVar ?? 0.5 },
            uCross: { type: '1i', value: card.params.cross ? 1 : 0 },
        };
    }

    // card.shader === 'erosion'
    return {
        uSeed: { type: '1f', value: seed },
        uFrequency: { type: '1f', value: frequency },
        uErosionMode: { type: '1i', value: card.erosionFilter === 'classic' ? 1 : 0 },
        uBaseKind: { type: '1i', value: EROSION_BASE_IDS[card.erosionBase] ?? 0 },
        uStrength: { type: '1f', value: state.erosionStrength ?? card.params.erosionStrength ?? 0.28 },
        uErosionScale: { type: '1f', value: state.erosionScale ?? card.params.erosionScale ?? 0.14 },
        uBevel: { type: '1f', value: state.bevel ?? card.params.bevel ?? 0.14 },
    };
}

function compileShader(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(`WebGL shader compile error: ${log}`);
    }
    return shader;
}

export class NoiseGalleryWebGLRenderer {
    constructor(size = CANVAS_SIZE) {
        this.size = size;
        this.glCanvas = document.createElement('canvas');
        this.glCanvas.width = size;
        this.glCanvas.height = size;

        const opts = {
            antialias: false,
            alpha: false,
            depth: false,
            stencil: false,
            preserveDrawingBuffer: true,
            powerPreference: 'high-performance',
        };
        const gl = this.glCanvas.getContext('webgl2', opts)
            || this.glCanvas.getContext('webgl', opts)
            || this.glCanvas.getContext('experimental-webgl', opts);

        if (!gl) {
            throw new Error('WebGL is not supported in this browser.');
        }

        this.gl = gl;
        this.programs = new Map();
        this.ctxCache = new WeakMap();
        this.vertShader = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER);

        // Fullscreen quad (two triangles covering [-1, 1]^2).
        this.quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        gl.bufferData(
            gl.ARRAY_BUFFER,
            new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
            gl.STATIC_DRAW
        );
        gl.viewport(0, 0, size, size);
    }

    _getProgram(key) {
        let entry = this.programs.get(key);
        if (entry) return entry;

        const gl = this.gl;
        const fragSource = FRAG_SOURCES[key];
        if (!fragSource) {
            throw new Error(`Unknown Noise Gallery shader program: ${key}`);
        }

        const fragShader = compileShader(gl, gl.FRAGMENT_SHADER, fragSource);
        const program = gl.createProgram();
        gl.attachShader(program, this.vertShader);
        gl.attachShader(program, fragShader);
        gl.linkProgram(program);
        gl.deleteShader(fragShader);

        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            const log = gl.getProgramInfoLog(program);
            gl.deleteProgram(program);
            throw new Error(`WebGL program link error (${key}): ${log}`);
        }

        entry = {
            program,
            aPos: gl.getAttribLocation(program, 'aPos'),
            uniforms: new Map(),
        };
        this.programs.set(key, entry);
        return entry;
    }

    _getUniformLocation(entry, name) {
        if (entry.uniforms.has(name)) {
            return entry.uniforms.get(name);
        }
        const loc = this.gl.getUniformLocation(entry.program, name);
        entry.uniforms.set(name, loc);
        return loc;
    }

    _draw(targetCanvas, card, state, width, height, view) {
        const gl = this.gl;
        if (this.glCanvas.width !== width || this.glCanvas.height !== height) {
            this.glCanvas.width = width;
            this.glCanvas.height = height;
            gl.viewport(0, 0, width, height);
        }

        const entry = this._getProgram(getProgramKey(card));
        const uniforms = buildUniformValues(card, state);

        gl.useProgram(entry.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        gl.enableVertexAttribArray(entry.aPos);
        gl.vertexAttribPointer(entry.aPos, 2, gl.FLOAT, false, 0, 0);

        const locOffset = this._getUniformLocation(entry, 'uViewOffset');
        const locZoom = this._getUniformLocation(entry, 'uViewZoom');
        const locAspect = this._getUniformLocation(entry, 'uViewAspect');
        if (locOffset !== null) gl.uniform2f(locOffset, view.offsetX, view.offsetY);
        if (locZoom !== null) gl.uniform1f(locZoom, view.zoom);
        if (locAspect !== null) gl.uniform2f(locAspect, view.aspectX, view.aspectY);

        for (const [name, desc] of Object.entries(uniforms)) {
            const loc = this._getUniformLocation(entry, name);
            if (loc === null) continue;
            if (desc.type === '1i') {
                gl.uniform1i(loc, desc.value);
            } else {
                gl.uniform1f(loc, desc.value);
            }
        }

        gl.drawArrays(gl.TRIANGLES, 0, 6);

        let ctx = this.ctxCache.get(targetCanvas);
        if (!ctx) {
            ctx = targetCanvas.getContext('2d');
            this.ctxCache.set(targetCanvas, ctx);
        }
        if (targetCanvas.width !== width || targetCanvas.height !== height) {
            targetCanvas.width = width;
            targetCanvas.height = height;
        }
        ctx.drawImage(this.glCanvas, 0, 0);
    }

    renderCard(targetCanvas, card, state) {
        this._draw(targetCanvas, card, state, this.size, this.size, {
            offsetX: 0,
            offsetY: 0,
            zoom: 1,
            aspectX: 1,
            aspectY: 1,
        });
    }

    renderViewport(targetCanvas, card, state, { offsetX = 0, offsetY = 0, zoom = 1 } = {}) {
        const width = Math.max(1, targetCanvas.width | 0);
        const height = Math.max(1, targetCanvas.height | 0);
        const aspectX = width >= height ? width / height : 1;
        const aspectY = height > width ? height / width : 1;
        this._draw(targetCanvas, card, state, width, height, {
            offsetX,
            offsetY,
            zoom,
            aspectX,
            aspectY,
        });
    }

    dispose() {
        const gl = this.gl;
        for (const entry of this.programs.values()) {
            gl.deleteProgram(entry.program);
        }
        this.programs.clear();
        if (this.vertShader) gl.deleteShader(this.vertShader);
        if (this.quadBuffer) gl.deleteBuffer(this.quadBuffer);
    }
}
