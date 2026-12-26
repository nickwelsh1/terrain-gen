// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { APPS } from '../../src/app-launcher.js';
import { renderLinkHub } from '../../src/link-hub.js';

describe('Link Hub', () => {
    let container;

    beforeEach(() => {
        container = document.createElement('nav');
        document.body.appendChild(container);
    });

    afterEach(() => {
        container.remove();
    });

    it('renders a row for every app in the waffle menu registry', () => {
        renderLinkHub(container);
        const rows = container.querySelectorAll('.link-row');
        expect(rows.length).toBe(APPS.length);
        expect(container.textContent).toContain('Terrain apps');
        expect(container.textContent).toContain('More projects & demos');
    });

    it('marks the current page row as active', () => {
        renderLinkHub(container, { pathname: '/mountain-heightmap' });
        const activeRow = container.querySelector('.link-row.is-active');
        expect(activeRow).toBeTruthy();
        expect(activeRow.dataset.appId).toBe('heightmap');
        expect(activeRow.getAttribute('aria-current')).toBe('page');
    });

    it('uses the renamed heightmap path and opens inactive external links in a new tab', () => {
        renderLinkHub(container, { pathname: '/' });
        const heightmap = container.querySelector('[data-app-id="heightmap"]');
        const external = container.querySelector('[data-app-id="tpaint"]');

        expect(heightmap.getAttribute('href')).toBe('mountain-heightmap.html');
        expect(external.getAttribute('target')).toBe('_blank');
        expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    });
});
