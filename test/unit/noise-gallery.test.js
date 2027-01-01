import { describe, it, expect, vi } from 'vitest';
import { CARDS } from '../../src/noise-gallery/cards.js';
import { buildUniformValues, getProgramKey } from '../../src/noise-gallery/webgl-renderer.js';
import { VisibilityRenderScheduler } from '../../src/noise-gallery/scheduler.js';
import {
    MIN_ZOOM,
    MAX_ZOOM,
    clampZoom,
    panByPixels,
    zoomAtPoint,
} from '../../src/noise-gallery/inspector-modal.js';

describe('Noise Gallery cards & WebGL uniforms', () => {
    it('defines unique card IDs with valid shader program keys', () => {
        const ids = new Set();
        const validShaders = new Set(['base', 'custom', 'striations', 'erosion']);
        for (const card of CARDS) {
            expect(ids.has(card.id)).toBe(false);
            ids.add(card.id);
            expect(validShaders.has(getProgramKey(card))).toBe(true);
            expect(card.params).toBeDefined();
        }
    });

    it('includes Phacelle and Classic erosion cards for base patterns and geometric shapes', () => {
        const erosionCards = CARDS.filter((c) => c.shader === 'erosion');
        const phacelleBases = new Set(
            erosionCards.filter((c) => c.erosionFilter === 'phacelle').map((c) => c.erosionBase)
        );
        const classicBases = new Set(
            erosionCards.filter((c) => c.erosionFilter === 'classic').map((c) => c.erosionBase)
        );

        for (const expectedBase of ['fbm', 'ridged', 'cellular', 'warp', 'square', 'circle', 'triangle']) {
            expect(phacelleBases.has(expectedBase)).toBe(true);
            expect(classicBases.has(expectedBase)).toBe(true);
        }
    });

    it('builds valid uniform descriptors for every card', () => {
        for (const card of CARDS) {
            const uniforms = buildUniformValues(card, { seed: 42, ...card.params });
            expect(uniforms.uSeed.value).toBe(42);
            for (const desc of Object.values(uniforms)) {
                expect(['1f', '1i']).toContain(desc.type);
                expect(Number.isFinite(desc.value)).toBe(true);
            }
        }
    });

    it('maps Phacelle to mode 0 and Classic to mode 1', () => {
        const phacelle = CARDS.find((c) => c.id === 'erosion-phacelle-square');
        const classic = CARDS.find((c) => c.id === 'erosion-classic-square');
        expect(buildUniformValues(phacelle, phacelle.params).uErosionMode.value).toBe(0);
        expect(buildUniformValues(classic, classic.params).uErosionMode.value).toBe(1);
    });
});

describe('VisibilityRenderScheduler', () => {
    function createSyncScheduler(renderFn) {
        const callbacks = [];
        let nextId = 1;
        const scheduler = new VisibilityRenderScheduler(renderFn, {
            scheduleFrame: (cb) => {
                const id = nextId++;
                callbacks.push({ id, cb });
                return id;
            },
            cancelFrame: (id) => {
                const idx = callbacks.findIndex((item) => item.id === id);
                if (idx >= 0) callbacks.splice(idx, 1);
            },
            now: () => 0,
            frameBudgetMs: 100,
        });
        const pump = () => {
            while (callbacks.length > 0) {
                const { cb } = callbacks.shift();
                cb();
            }
        };
        return { scheduler, pump };
    }

    it('only renders cards that become visible', () => {
        const drawn = [];
        const { scheduler, pump } = createSyncScheduler((payload) => drawn.push(payload.id));

        scheduler.register('a', { id: 'a', state: { seed: 1 } });
        scheduler.register('b', { id: 'b', state: { seed: 1 } });
        scheduler.register('c', { id: 'c', state: { seed: 1 } });

        pump();
        expect(drawn).toEqual([]);

        scheduler.setVisible('a', true);
        scheduler.setVisible('b', false);
        scheduler.setVisible('c', false);
        pump();

        expect(drawn).toEqual(['a']);
        expect(scheduler.getStats().rendered).toBe(1);
        expect(scheduler.getStats().dirty).toBe(2);
    });

    it('only redraws visible cards when seed changes, deferring off-screen cards until scrolled into view', () => {
        const drawn = [];
        const { scheduler, pump } = createSyncScheduler((payload) => {
            drawn.push(`${payload.id}:${payload.state.seed}`);
        });

        scheduler.register('visible1', { id: 'visible1', state: { seed: 100 } });
        scheduler.register('visible2', { id: 'visible2', state: { seed: 100 } });
        scheduler.register('offscreen', { id: 'offscreen', state: { seed: 100 } });

        scheduler.setVisible('visible1', true);
        scheduler.setVisible('visible2', true);
        scheduler.setVisible('offscreen', false);
        pump();
        expect(drawn).toEqual(['visible1:100', 'visible2:100']);

        drawn.length = 0;
        scheduler.markAllDirty((payload) => {
            payload.state.seed = 999;
        });
        pump();

        // Only the 2 visible cards should have redrawn on seed change.
        expect(drawn).toEqual(['visible1:999', 'visible2:999']);
        expect(scheduler.getStats().dirty).toBe(1);

        // Scrolling offscreen card into view renders it once with the new seed.
        drawn.length = 0;
        scheduler.setVisible('offscreen', true);
        pump();
        expect(drawn).toEqual(['offscreen:999']);
        expect(scheduler.getStats().dirty).toBe(0);
    });

    it('cancels queued renders for cards that scroll out of view or are hidden by search', () => {
        const renderFn = vi.fn();
        const { scheduler, pump } = createSyncScheduler(renderFn);

        scheduler.register('a', { id: 'a', state: { seed: 1 } });
        scheduler.register('b', { id: 'b', state: { seed: 1 } });

        scheduler.setVisible('a', true);
        scheduler.setVisible('b', true);
        // Scroll 'a' out and hide 'b' before frame flushes.
        scheduler.setVisible('a', false);
        scheduler.setHidden('b', true);
        pump();

        expect(renderFn).not.toHaveBeenCalled();
    });
});

describe('NoiseInspectorModal viewport math', () => {
    it('clamps zoom within [MIN_ZOOM, MAX_ZOOM]', () => {
        expect(clampZoom(0.01)).toBe(MIN_ZOOM);
        expect(clampZoom(100)).toBe(MAX_ZOOM);
        expect(clampZoom(4.5)).toBe(4.5);
    });

    it('pans in WebGL Y-up UV space scaled by zoom and shortest viewport side', () => {
        const start = { zoom: 2, offsetX: 0, offsetY: 0 };
        // Dragging right (+100px) and down (+50px) on a 1000x500 viewport (baseSize = 500)
        const next = panByPixels(start, 100, 50, 1000, 500);
        expect(next.offsetX).toBeCloseTo(-0.1, 6);
        expect(next.offsetY).toBeCloseTo(0.05, 6);
    });

    it('keeps the world UV coordinate pinned under the cursor when zooming', () => {
        const view = { zoom: 1.5, offsetX: 0.12, offsetY: -0.08 };
        const w = 1200;
        const h = 800;
        const base = Math.min(w, h);
        const cx = 860;
        const cy = 220;
        const nx = (cx - w * 0.5) / base;
        const ny = -(cy - h * 0.5) / base;

        const uvBeforeX = 0.5 + view.offsetX + nx / view.zoom;
        const uvBeforeY = 0.5 + view.offsetY + ny / view.zoom;

        const zoomed = zoomAtPoint(view, 4.0, cx, cy, w, h);
        const uvAfterX = 0.5 + zoomed.offsetX + nx / zoomed.zoom;
        const uvAfterY = 0.5 + zoomed.offsetY + ny / zoomed.zoom;

        expect(zoomed.zoom).toBe(4.0);
        expect(uvAfterX).toBeCloseTo(uvBeforeX, 6);
        expect(uvAfterY).toBeCloseTo(uvBeforeY, 6);
    });
});
