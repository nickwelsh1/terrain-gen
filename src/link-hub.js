import { APPS, getAppHref, isPageActive } from './app-launcher.js';

const LINK_SECTIONS = [
    { id: 'terrain', title: 'Terrain apps' },
    { id: 'projects', title: 'More projects & demos' },
];

export function renderLinkHub(container, currentLocation = (typeof window !== 'undefined' ? window.location : '')) {
    const currentPathname = typeof currentLocation === 'object' && currentLocation !== null
        ? currentLocation.pathname || ''
        : '';

    const renderApp = (app) => {
        const active = isPageActive(app.path, currentLocation);
        const href = getAppHref(app.path, currentPathname);
        const targetAttr = app.external && !active ? 'target="_blank" rel="noopener noreferrer"' : '';
        const meta = active ? 'Active' : app.external ? 'New tab' : 'Open';
        return `
            <a class="link-row ${active ? 'is-active' : ''}" data-app-id="${app.id}" href="${href}" ${active ? 'aria-current="page"' : ''} ${targetAttr}>
                <span class="link-row__icon" aria-hidden="true">${app.icon}</span>
                <span class="link-row__copy">
                    <span class="link-row__title">${app.title}</span>
                    <span class="link-row__desc">${app.desc}</span>
                </span>
                <span class="link-row__meta">${meta}</span>
            </a>
        `;
    };

    container.innerHTML = LINK_SECTIONS.map((section) => {
        const apps = APPS.filter(app => app.section === section.id);
        if (apps.length === 0) return '';
        return `
            <section class="link-group" aria-labelledby="link-group-${section.id}">
                <h2 id="link-group-${section.id}">${section.title}</h2>
                <div class="link-group__rows">
                    ${apps.map(renderApp).join('')}
                </div>
            </section>
        `;
    }).join('');
}

export function initLinkHub(doc = typeof document !== 'undefined' ? document : null) {
    if (!doc) return;
    const container = doc.querySelector('[data-link-hub]');
    if (!container) return;

    renderLinkHub(container);

    const count = doc.querySelector('[data-link-count]');
    if (count) {
        count.textContent = `${APPS.length} destinations`;
    }
}

if (typeof document !== 'undefined') {
    initLinkHub();
}
