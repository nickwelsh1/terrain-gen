// Visibility-aware lazy render scheduler for Noise Gallery cards.
// Cards only draw when intersecting the viewport, and global updates (like seed
// changes) mark off-screen cards dirty without drawing them until scrolled into view.

const DEFAULT_FRAME_BUDGET_MS = 10;

export class VisibilityRenderScheduler {
    constructor(renderFn, {
        scheduleFrame = (cb) => requestAnimationFrame(cb),
        cancelFrame = (id) => cancelAnimationFrame(id),
        now = () => performance.now(),
        frameBudgetMs = DEFAULT_FRAME_BUDGET_MS,
    } = {}) {
        this.renderFn = renderFn;
        this.scheduleFrame = scheduleFrame;
        this.cancelFrame = cancelFrame;
        this.now = now;
        this.frameBudgetMs = frameBudgetMs;

        this.entries = new Map();
        this.pending = new Set();
        this.rafId = null;
        this.totalDraws = 0;
    }

    register(id, payload) {
        const entry = {
            id,
            payload,
            isVisible: false,
            isHidden: false,
            isDirty: true,
            renderCount: 0,
        };
        this.entries.set(id, entry);
        return entry;
    }

    setVisible(id, visible) {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.isVisible = Boolean(visible);

        if (entry.isVisible && !entry.isHidden && entry.isDirty) {
            this._enqueue(entry);
        } else if (!entry.isVisible) {
            this.pending.delete(entry);
        }
    }

    setHidden(id, hidden) {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.isHidden = Boolean(hidden);

        if (entry.isHidden) {
            this.pending.delete(entry);
        } else if (entry.isVisible && entry.isDirty) {
            this._enqueue(entry);
        }
    }

    markDirty(id) {
        const entry = this.entries.get(id);
        if (!entry) return;
        entry.isDirty = true;
        if (entry.isVisible && !entry.isHidden) {
            this._enqueue(entry);
        }
    }

    markAllDirty(updateFn) {
        for (const entry of this.entries.values()) {
            if (updateFn) updateFn(entry.payload);
            entry.isDirty = true;
            if (entry.isVisible && !entry.isHidden) {
                this._enqueue(entry);
            } else {
                this.pending.delete(entry);
            }
        }
    }

    _enqueue(entry) {
        this.pending.add(entry);
        if (this.rafId === null) {
            this.rafId = this.scheduleFrame(() => this.flush());
        }
    }

    flush() {
        this.rafId = null;
        const start = this.now();

        for (const entry of this.pending) {
            this.pending.delete(entry);
            if (!entry.isVisible || entry.isHidden || !entry.isDirty) {
                continue;
            }
            this.renderFn(entry.payload);
            entry.isDirty = false;
            entry.renderCount += 1;
            this.totalDraws += 1;

            if (this.pending.size > 0 && this.now() - start >= this.frameBudgetMs) {
                this.rafId = this.scheduleFrame(() => this.flush());
                break;
            }
        }
    }

    getStats() {
        let visible = 0;
        let dirty = 0;
        let rendered = 0;
        for (const entry of this.entries.values()) {
            if (entry.isVisible && !entry.isHidden) visible += 1;
            if (entry.isDirty) dirty += 1;
            if (entry.renderCount > 0) rendered += 1;
        }
        return {
            total: this.entries.size,
            visible,
            dirty,
            rendered,
            totalDraws: this.totalDraws,
            pending: this.pending.size,
        };
    }

    dispose() {
        if (this.rafId !== null) {
            this.cancelFrame(this.rafId);
            this.rafId = null;
        }
        this.pending.clear();
    }
}
