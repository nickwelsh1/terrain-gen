import { initSliderFill, updateSliderFill } from './slider-fill.js';
import { CARDS } from './noise-gallery/cards.js';
import { CANVAS_SIZE, NoiseGalleryWebGLRenderer } from './noise-gallery/webgl-renderer.js';
import { VisibilityRenderScheduler } from './noise-gallery/scheduler.js';
import { NoiseInspectorModal } from './noise-gallery/inspector-modal.js';

function debounce(fn, ms = 16) {
    let t;
    return (...args) => {
        clearTimeout(t);
        t = setTimeout(() => fn(...args), ms);
    };
}

function addSlider(controls, { label, min, max, step, value, format, onInput }) {
    const wrap = document.createElement('label');
    const titleSpan = document.createElement('span');
    titleSpan.textContent = label;
    const valSpan = document.createElement('span');
    valSpan.className = 'val';
    valSpan.textContent = format(value);
    wrap.appendChild(titleSpan);
    wrap.appendChild(valSpan);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = min;
    slider.max = max;
    slider.step = step;
    slider.value = value;

    slider.addEventListener('input', (e) => {
        const next = parseFloat(e.target.value);
        valSpan.textContent = format(next);
        onInput(next);
    });

    controls.appendChild(wrap);
    controls.appendChild(slider);
    return slider;
}

function createCardElement(card, initialSeed, onStateChange, onInspect) {
    const root = document.createElement('div');
    root.className = 'card';
    root.dataset.id = card.id;
    root.dataset.complexity = card.complexity;
    root.dataset.family = card.family;

    const canvas = document.createElement('canvas');
    canvas.width = CANVAS_SIZE;
    canvas.height = CANVAS_SIZE;
    canvas.setAttribute('role', 'button');
    canvas.setAttribute('tabindex', '0');
    canvas.setAttribute('aria-label', `Inspect ${card.title} fullscreen`);
    canvas.title = 'Click to inspect fullscreen';

    const title = document.createElement('h3');
    title.textContent = card.title;

    const meta = document.createElement('div');
    meta.className = 'meta';
    meta.innerHTML = `<span class="noise-type">${card.noiseType}</span><span class="family ${card.family}">${card.family}</span>`;

    const desc = document.createElement('p');
    desc.className = 'description';
    desc.textContent = card.description;

    const tags = document.createElement('div');
    tags.className = 'tags';
    card.tags.forEach((tag) => {
        const span = document.createElement('span');
        span.textContent = tag;
        tags.appendChild(span);
    });

    const state = {
        seed: initialSeed,
        frequency: card.params.frequency,
        modifier: card.params.octaves
            ?? card.params.crossAngle
            ?? card.params.waveFreq
            ?? card.params.contrast
            ?? card.params.warpAmount
            ?? 0.3,
        lineFrequency: card.params.lineFrequency,
        displacement: card.params.displacement,
        angle: card.params.angle,
        angle2: card.params.angle2,
        lineWidth: card.params.lineWidth,
        waviness: card.params.waviness,
        spacingVar: card.params.spacingVar,
        erosionStrength: card.params.erosionStrength,
        erosionScale: card.params.erosionScale,
        bevel: card.params.bevel,
    };

    const controls = document.createElement('div');
    controls.className = 'controls';
    const notify = () => onStateChange(card.id);

    if (card.modifierType === 'erosionShape') {
        addSlider(controls, {
            label: 'Strength',
            min: 0,
            max: 0.5,
            step: 0.01,
            value: state.erosionStrength,
            format: (v) => v.toFixed(2),
            onInput: (v) => { state.erosionStrength = v; notify(); },
        });
        addSlider(controls, {
            label: 'Gully scale',
            min: 0.06,
            max: 0.30,
            step: 0.01,
            value: state.erosionScale,
            format: (v) => v.toFixed(2),
            onInput: (v) => { state.erosionScale = v; notify(); },
        });
        addSlider(controls, {
            label: 'Edge bevel',
            min: 0.04,
            max: 0.24,
            step: 0.01,
            value: state.bevel,
            format: (v) => v.toFixed(2),
            onInput: (v) => { state.bevel = v; notify(); },
        });
    } else if (card.modifierType === 'erosionNoise') {
        addSlider(controls, {
            label: 'Zoom',
            min: 0.005,
            max: 0.06,
            step: 0.001,
            value: state.frequency,
            format: (v) => v.toFixed(3),
            onInput: (v) => { state.frequency = v; notify(); },
        });
        addSlider(controls, {
            label: 'Strength',
            min: 0,
            max: 0.5,
            step: 0.01,
            value: state.erosionStrength,
            format: (v) => v.toFixed(2),
            onInput: (v) => { state.erosionStrength = v; notify(); },
        });
        addSlider(controls, {
            label: 'Gully scale',
            min: 0.06,
            max: 0.30,
            step: 0.01,
            value: state.erosionScale,
            format: (v) => v.toFixed(2),
            onInput: (v) => { state.erosionScale = v; notify(); },
        });
    } else {
        addSlider(controls, {
            label: 'Zoom',
            min: 0.001,
            max: 0.1,
            step: 0.001,
            value: state.frequency,
            format: (v) => v.toFixed(3),
            onInput: (v) => { state.frequency = v; notify(); },
        });

        const hasOctaveSlider = card.shader === 'base'
            && card.fractalType
            && card.fractalType !== 'None'
            && card.fractalType !== 'DomainWarpProgressive'
            && card.modifierType !== 'crossAngle';

        if (hasOctaveSlider) {
            addSlider(controls, {
                label: 'Octaves',
                min: 1,
                max: 10,
                step: 1,
                value: state.modifier,
                format: (v) => `${Math.round(v)}`,
                onInput: (v) => { state.modifier = v; notify(); },
            });
        } else if (card.modifierType === 'warp') {
            addSlider(controls, {
                label: 'Warp amount',
                min: 0,
                max: 1,
                step: 0.05,
                value: state.modifier,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.modifier = v; notify(); },
            });
        } else if (card.modifierType === 'crossAngle') {
            addSlider(controls, {
                label: 'Cross angle',
                min: 0,
                max: 180,
                step: 5,
                value: state.modifier,
                format: (v) => `${Math.round(v)}°`,
                onInput: (v) => { state.modifier = v; notify(); },
            });
        } else if (card.modifierType === 'waveFrequency') {
            addSlider(controls, {
                label: 'Wave frequency',
                min: 0.5,
                max: 20,
                step: 0.5,
                value: state.modifier,
                format: (v) => v.toFixed(1),
                onInput: (v) => { state.modifier = v; notify(); },
            });
        } else if (card.customType === 'anisotropic') {
            addSlider(controls, {
                label: 'Line frequency',
                min: 1,
                max: 10,
                step: 1,
                value: state.lineFrequency ?? 3,
                format: (v) => `${Math.round(v)}`,
                onInput: (v) => { state.lineFrequency = v; notify(); },
            });
            addSlider(controls, {
                label: 'Displacement',
                min: 0,
                max: 1,
                step: 0.05,
                value: state.displacement ?? 0.3,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.displacement = v; notify(); },
            });
            addSlider(controls, {
                label: 'Angle',
                min: 0,
                max: 180,
                step: 5,
                value: state.angle ?? 0,
                format: (v) => `${Math.round(v)}°`,
                onInput: (v) => { state.angle = v; notify(); },
            });
        } else if (card.modifierType === 'sineCrests') {
            addSlider(controls, {
                label: 'Line width',
                min: 0.02,
                max: 0.4,
                step: 0.02,
                value: state.lineWidth ?? 0.12,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.lineWidth = v; notify(); },
            });
            addSlider(controls, {
                label: 'Waviness',
                min: 0,
                max: 10,
                step: 0.1,
                value: state.waviness ?? 1.0,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.waviness = v; notify(); },
            });
            addSlider(controls, {
                label: 'Angle',
                min: 0,
                max: 180,
                step: 5,
                value: state.angle ?? 0,
                format: (v) => `${Math.round(v)}°`,
                onInput: (v) => { state.angle = v; notify(); },
            });
            if (!card.params.cross) {
                addSlider(controls, {
                    label: 'Second angle',
                    min: 0,
                    max: 180,
                    step: 5,
                    value: state.angle2 ?? 30,
                    format: (v) => `${Math.round(v)}°`,
                    onInput: (v) => { state.angle2 = v; notify(); },
                });
            }
        } else if (card.modifierType === 'sawtoothCrests') {
            addSlider(controls, {
                label: 'Line width',
                min: 0.02,
                max: 0.4,
                step: 0.02,
                value: state.lineWidth ?? 0.36,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.lineWidth = v; notify(); },
            });
            addSlider(controls, {
                label: 'Waviness',
                min: 0,
                max: 10,
                step: 0.1,
                value: state.waviness ?? 1.9,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.waviness = v; notify(); },
            });
            addSlider(controls, {
                label: 'Spacing variability',
                min: 0,
                max: 2,
                step: 0.1,
                value: state.spacingVar ?? 1.3,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.spacingVar = v; notify(); },
            });
        } else if (card.modifierType === 'threshold') {
            addSlider(controls, {
                label: 'Edge contrast',
                min: 0.5,
                max: 3.0,
                step: 0.1,
                value: state.modifier,
                format: (v) => v.toFixed(2),
                onInput: (v) => { state.modifier = v; notify(); },
            });
        }
    }

    const openInspector = () => onInspect(card, state);
    canvas.addEventListener('click', openInspector);
    canvas.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openInspector();
        }
    });

    root.appendChild(canvas);
    root.appendChild(title);
    root.appendChild(meta);
    root.appendChild(desc);
    root.appendChild(tags);
    root.appendChild(controls);

    root.querySelectorAll('input[type="range"]').forEach(updateSliderFill);

    return { root, canvas, card, state };
}

function getTypeSortKey(card) {
    if (card.shader === 'erosion') {
        return card.erosionFilter === 'phacelle' ? 'erosion-phacelle' : 'erosion-classic';
    }
    if (card.shader === 'base') {
        return String(card.baseType);
    }
    return 'custom';
}

function sortCards(grid, by, observer) {
    const cards = Array.from(grid.children);
    const cfgById = new Map(CARDS.map((c) => [c.id, c]));

    const typeOrder = {
        OpenSimplex2: 0,
        OpenSimplex2S: 1,
        Cellular: 2,
        Perlin: 3,
        ValueCubic: 4,
        Value: 5,
        custom: 6,
        'erosion-phacelle': 7,
        'erosion-classic': 8,
    };

    cards.sort((a, b) => {
        const ca = cfgById.get(a.dataset.id);
        const cb = cfgById.get(b.dataset.id);

        if (by === 'alphabetical') {
            return ca.title.localeCompare(cb.title);
        }

        if (by === 'complexity') {
            const order = { Simple: 0, Medium: 1, Complex: 2 };
            return order[ca.complexity] - order[cb.complexity] || ca.title.localeCompare(cb.title);
        }

        const diff = (typeOrder[getTypeSortKey(ca)] ?? 99) - (typeOrder[getTypeSortKey(cb)] ?? 99);
        if (diff !== 0) return diff;
        return ca.title.localeCompare(cb.title);
    });

    cards.forEach((el) => {
        grid.appendChild(el);
        if (observer) {
            observer.unobserve(el);
            observer.observe(el);
        }
    });
}

function initGallery() {
    const grid = document.getElementById('gallery-grid');
    if (!grid) return;

    const renderer = new NoiseGalleryWebGLRenderer(CANVAS_SIZE);
    const inspector = new NoiseInspectorModal(renderer);
    const scheduler = new VisibilityRenderScheduler(({ canvas, card, state }) => {
        renderer.renderCard(canvas, card, state);
    });

    const seedInput = document.getElementById('seed-input');
    const initialSeed = seedInput ? (parseInt(seedInput.value, 10) || 0) : 1337;

    const observer = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) {
                const id = entry.target.dataset.id;
                if (id) {
                    scheduler.setVisible(id, entry.isIntersecting);
                }
            }
        },
        { root: null, rootMargin: '0px', threshold: 0 }
    );

    const cardRecords = new Map();
    CARDS.forEach((card) => {
        const record = createCardElement(
            card,
            initialSeed,
            (id) => scheduler.markDirty(id),
            (c, s) => inspector.open(c, s)
        );
        cardRecords.set(card.id, record);
        scheduler.register(card.id, record);
        grid.appendChild(record.root);
        observer.observe(record.root);
    });

    const sortSelect = document.getElementById('sort-select');
    if (sortSelect) {
        sortSelect.addEventListener('change', (e) => sortCards(grid, e.target.value, observer));
    }

    if (seedInput) {
        seedInput.addEventListener('input', debounce((e) => {
            const seed = parseInt(e.target.value, 10) || 0;
            scheduler.markAllDirty((record) => {
                record.state.seed = seed;
            });
        }, 60));
    }

    const searchInput = document.getElementById('search-input');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            const q = e.target.value.trim().toLowerCase();
            for (const [id, record] of cardRecords) {
                const { card, root } = record;
                const match = q === ''
                    || card.title.toLowerCase().includes(q)
                    || card.noiseType.toLowerCase().includes(q)
                    || card.family.toLowerCase().includes(q)
                    || card.tags.some((t) => t.toLowerCase().includes(q));
                root.style.display = match ? '' : 'none';
                scheduler.setHidden(id, !match);
            }
        });
    }

    window.__noiseGallery = {
        renderer,
        inspector,
        scheduler,
        getStats: () => scheduler.getStats(),
        getCardEntry: (id) => scheduler.entries.get(id),
    };
}

initSliderFill();
document.addEventListener('DOMContentLoaded', initGallery);
