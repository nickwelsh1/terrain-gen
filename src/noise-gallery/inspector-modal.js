// Fullscreen WebGL noise inspector modal using native <dialog>.
// Supports true procedural shader zoom (wheel, pinch, +/-) and pan
// (2-finger touch drag, Space + left-click drag, middle mouse button drag).

export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 32;
const MAX_RENDER_DIM = 1600;

export function clampZoom(zoom) {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

export function panByPixels(view, dx, dy, viewportWidth, viewportHeight) {
    const baseSize = Math.max(1, Math.min(viewportWidth, viewportHeight));
    return {
        ...view,
        offsetX: view.offsetX - dx / baseSize / view.zoom,
        offsetY: view.offsetY + dy / baseSize / view.zoom,
    };
}

export function zoomAtPoint(view, targetZoom, localX, localY, viewportWidth, viewportHeight) {
    const nextZoom = clampZoom(targetZoom);
    if (nextZoom === view.zoom) return view;
    const baseSize = Math.max(1, Math.min(viewportWidth, viewportHeight));
    const nx = (localX - viewportWidth * 0.5) / baseSize;
    const ny = -(localY - viewportHeight * 0.5) / baseSize;
    const invDelta = (1 / view.zoom) - (1 / nextZoom);
    return {
        zoom: nextZoom,
        offsetX: view.offsetX + nx * invDelta,
        offsetY: view.offsetY + ny * invDelta,
    };
}

const ICONS = {
    zoomOut: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`,
    zoomIn: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>`,
    reset: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>`,
    close: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`,
};

export class NoiseInspectorModal {
    constructor(renderer) {
        this.renderer = renderer;
        this.activeCard = null;
        this.activeState = null;
        this.view = { zoom: 1, offsetX: 0, offsetY: 0 };

        this.spaceHeld = false;
        this.mousePanning = false;
        this.mousePanButton = -1;
        this.lastPointer = { x: 0, y: 0 };

        // Multi-touch pointer tracking for 2-finger drag + pinch-to-zoom.
        this.touchPointers = new Map();
        this.lastPinch = null;

        this.rafId = null;
        this._buildDom();
        this._bindEvents();
    }

    _buildDom() {
        const dialog = document.createElement('dialog');
        dialog.id = 'noise-inspector-modal';
        dialog.className = 'noise-inspector';
        dialog.tabIndex = -1;
        dialog.setAttribute('aria-labelledby', 'noise-inspector-title');

        dialog.innerHTML = `
            <div class="noise-inspector__stage">
                <canvas class="noise-inspector__canvas"></canvas>
                <div class="noise-inspector__toolbar">
                    <div class="noise-inspector__info">
                        <h2 id="noise-inspector-title" class="noise-inspector__title"></h2>
                        <div class="noise-inspector__badges">
                            <span class="noise-type" data-role="noise-type"></span>
                            <span class="family" data-role="family"></span>
                        </div>
                    </div>
                    <div class="noise-inspector__actions" role="toolbar" aria-label="Viewport controls">
                        <button type="button" class="noise-inspector__btn" data-action="zoom-out" aria-label="Zoom out" title="Zoom out (-)">${ICONS.zoomOut}</button>
                        <span class="noise-inspector__zoom" data-role="zoom-val" aria-live="polite">1.00×</span>
                        <button type="button" class="noise-inspector__btn" data-action="zoom-in" aria-label="Zoom in" title="Zoom in (+)">${ICONS.zoomIn}</button>
                        <button type="button" class="noise-inspector__btn" data-action="reset" aria-label="Reset zoom and pan" title="Reset view (0)">${ICONS.reset}</button>
                        <button type="button" class="noise-inspector__btn noise-inspector__btn--close" data-action="close" aria-label="Close fullscreen inspector" title="Close (Esc)">${ICONS.close}</button>
                    </div>
                </div>
                <div class="noise-inspector__hint" aria-hidden="true">
                    Scroll / Pinch to zoom · Space + drag, Middle-click, or 2-finger drag to pan · 0 to reset
                </div>
            </div>
        `;

        document.body.appendChild(dialog);

        this.dialog = dialog;
        this.stage = dialog.querySelector('.noise-inspector__stage');
        this.canvas = dialog.querySelector('.noise-inspector__canvas');
        this.titleEl = dialog.querySelector('#noise-inspector-title');
        this.noiseTypeEl = dialog.querySelector('[data-role="noise-type"]');
        this.familyEl = dialog.querySelector('[data-role="family"]');
        this.zoomValEl = dialog.querySelector('[data-role="zoom-val"]');
    }

    _bindEvents() {
        this.dialog.addEventListener('click', (e) => {
            const btn = e.target.closest('[data-action]');
            if (!btn) return;
            const action = btn.dataset.action;
            if (action === 'close') {
                this.close();
            } else if (action === 'reset') {
                this.resetView();
            } else if (action === 'zoom-in') {
                this._zoomCenter(this.view.zoom * 1.5);
            } else if (action === 'zoom-out') {
                this._zoomCenter(this.view.zoom / 1.5);
            }
        });

        this.dialog.addEventListener('close', () => {
            this._resetInteractionState();
            document.documentElement.classList.remove('inspector-open');
        });

        // Wheel / trackpad pinch zoom toward cursor.
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            const localX = e.clientX - rect.left;
            const localY = e.clientY - rect.top;
            const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
            this.view = zoomAtPoint(
                this.view,
                this.view.zoom * factor,
                localX,
                localY,
                rect.width,
                rect.height
            );
            this._scheduleRender();
        }, { passive: false });

        // Prevent browser middle-click autoscroll inside the inspector.
        this.canvas.addEventListener('auxclick', (e) => {
            if (e.button === 1) e.preventDefault();
        });

        this.canvas.addEventListener('dblclick', () => {
            this.resetView();
        });

        // Pointer events: middle mouse pan, Space + left-click pan, and 2-finger touch drag/pinch.
        this.canvas.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'touch') {
                try { this.canvas.setPointerCapture(e.pointerId); } catch {}
                this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (this.touchPointers.size === 2) {
                    this.lastPinch = this._getTouchMetrics();
                }
                return;
            }

            const isMiddle = e.button === 1;
            const isSpaceLeft = e.button === 0 && this.spaceHeld;
            if (isMiddle || isSpaceLeft) {
                e.preventDefault();
                try { this.canvas.setPointerCapture(e.pointerId); } catch {}
                this.mousePanning = true;
                this.mousePanButton = e.button;
                this.lastPointer = { x: e.clientX, y: e.clientY };
                this._updateCursor();
            }
        });

        this.canvas.addEventListener('pointermove', (e) => {
            if (e.pointerType === 'touch' && this.touchPointers.has(e.pointerId)) {
                this.touchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
                if (this.touchPointers.size === 2) {
                    const current = this._getTouchMetrics();
                    if (this.lastPinch) {
                        const rect = this.canvas.getBoundingClientRect();
                        const dx = current.midX - this.lastPinch.midX;
                        const dy = current.midY - this.lastPinch.midY;
                        this.view = panByPixels(this.view, dx, dy, rect.width, rect.height);

                        if (this.lastPinch.dist > 4 && current.dist > 4) {
                            const scale = current.dist / this.lastPinch.dist;
                            this.view = zoomAtPoint(
                                this.view,
                                this.view.zoom * scale,
                                current.midX - rect.left,
                                current.midY - rect.top,
                                rect.width,
                                rect.height
                            );
                        }
                        this._scheduleRender();
                    }
                    this.lastPinch = current;
                }
                return;
            }

            if (this.mousePanning) {
                const rect = this.canvas.getBoundingClientRect();
                const dx = e.clientX - this.lastPointer.x;
                const dy = e.clientY - this.lastPointer.y;
                this.lastPointer = { x: e.clientX, y: e.clientY };
                this.view = panByPixels(this.view, dx, dy, rect.width, rect.height);
                this._scheduleRender();
            }
        });

        const endPointer = (e) => {
            if (e.pointerType === 'touch') {
                this.touchPointers.delete(e.pointerId);
                this.lastPinch = this.touchPointers.size === 2 ? this._getTouchMetrics() : null;
                return;
            }
            if (this.mousePanning && e.button === this.mousePanButton) {
                this.mousePanning = false;
                this.mousePanButton = -1;
                this._updateCursor();
            }
        };

        this.canvas.addEventListener('pointerup', endPointer);
        this.canvas.addEventListener('pointercancel', endPointer);

        // Keyboard controls scoped to when the modal is open.
        window.addEventListener('keydown', (e) => {
            if (!this.dialog.open) return;

            if (e.code === 'Space') {
                e.preventDefault();
                if (!this.spaceHeld) {
                    this.spaceHeld = true;
                    this._updateCursor();
                }
            } else if (e.key === '+' || e.key === '=') {
                e.preventDefault();
                this._zoomCenter(this.view.zoom * 1.4);
            } else if (e.key === '-' || e.key === '_') {
                e.preventDefault();
                this._zoomCenter(this.view.zoom / 1.4);
            } else if (e.key === '0' || e.key === 'r' || e.key === 'R') {
                e.preventDefault();
                this.resetView();
            }
        });

        window.addEventListener('keyup', (e) => {
            if (e.code === 'Space' && this.spaceHeld) {
                this.spaceHeld = false;
                if (this.mousePanning && this.mousePanButton === 0) {
                    this.mousePanning = false;
                    this.mousePanButton = -1;
                }
                this._updateCursor();
            }
        });

        window.addEventListener('blur', () => {
            if (this.dialog.open) {
                this._resetInteractionState();
            }
        });

        this.resizeObserver = new ResizeObserver(() => {
            if (this.dialog.open) {
                this._resizeCanvas();
                this._scheduleRender();
            }
        });
        this.resizeObserver.observe(this.stage);
    }

    _getTouchMetrics() {
        const pts = Array.from(this.touchPointers.values());
        const midX = (pts[0].x + pts[1].x) * 0.5;
        const midY = (pts[0].y + pts[1].y) * 0.5;
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        return { midX, midY, dist };
    }

    _updateCursor() {
        this.canvas.classList.toggle('is-pan-ready', this.spaceHeld && !this.mousePanning);
        this.canvas.classList.toggle('is-panning', this.mousePanning);
    }

    _resetInteractionState() {
        this.spaceHeld = false;
        this.mousePanning = false;
        this.mousePanButton = -1;
        this.touchPointers.clear();
        this.lastPinch = null;
        this._updateCursor();
    }

    _resizeCanvas() {
        const rect = this.stage.getBoundingClientRect();
        if (rect.width < 1 || rect.height < 1) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        let w = Math.round(rect.width * dpr);
        let h = Math.round(rect.height * dpr);
        const maxSide = Math.max(w, h);
        if (maxSide > MAX_RENDER_DIM) {
            const scale = MAX_RENDER_DIM / maxSide;
            w = Math.round(w * scale);
            h = Math.round(h * scale);
        }
        if (this.canvas.width !== w || this.canvas.height !== h) {
            this.canvas.width = w;
            this.canvas.height = h;
        }
    }

    _zoomCenter(targetZoom) {
        const rect = this.canvas.getBoundingClientRect();
        this.view = zoomAtPoint(
            this.view,
            targetZoom,
            rect.width * 0.5,
            rect.height * 0.5,
            rect.width,
            rect.height
        );
        this._scheduleRender();
    }

    _scheduleRender() {
        this.zoomValEl.textContent = `${this.view.zoom.toFixed(2)}×`;
        if (this.rafId !== null) return;
        this.rafId = requestAnimationFrame(() => {
            this.rafId = null;
            this._renderNow();
        });
    }

    _renderNow() {
        if (!this.dialog.open || !this.activeCard || !this.activeState) return;
        this._resizeCanvas();
        this.renderer.renderViewport(this.canvas, this.activeCard, this.activeState, this.view);
    }

    open(card, state) {
        this.activeCard = card;
        this.activeState = { ...state };
        this.view = { zoom: 1, offsetX: 0, offsetY: 0 };

        this.titleEl.textContent = card.title;
        this.noiseTypeEl.textContent = card.noiseType;
        this.familyEl.textContent = card.family;
        this.familyEl.className = `family ${card.family}`;
        this.zoomValEl.textContent = '1.00×';

        document.documentElement.classList.add('inspector-open');
        if (!this.dialog.open) {
            this.dialog.showModal();
            this.dialog.focus({ preventScroll: true });
        }
        this._resizeCanvas();
        this._renderNow();
    }

    resetView() {
        this.view = { zoom: 1, offsetX: 0, offsetY: 0 };
        this._scheduleRender();
    }

    close() {
        if (this.dialog.open) {
            this.dialog.close();
        }
    }

    getView() {
        return { ...this.view };
    }
}
