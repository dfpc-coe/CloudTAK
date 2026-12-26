import { describe, expect, it } from 'vitest';

import { attributionNodes } from './attribution.ts';

function render(attributions: string[]): HTMLElement {
    const el = document.createElement('div');
    el.replaceChildren(attributionNodes(attributions));
    return el;
}

describe('attributionNodes', () => {
    it('keeps text and web links', () => {
        const el = render(['© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', 'USGS']);

        expect(el.textContent).toBe('© OpenStreetMap contributors | USGS');

        const links = el.querySelectorAll('a');
        expect(links.length).toBe(1);
        expect(links[0].getAttribute('href')).toBe('https://www.openstreetmap.org/copyright');
        expect(links[0].rel).toBe('noopener noreferrer');
        expect(links[0].target).toBe('_blank');
    });

    it('drops every other element and attribute', () => {
        const el = render([
            '© OSM<iframe style="display:none" srcdoc="<script src=\'/api/x\'></script>"></iframe>'
            + '<img src=x onerror="alert(1)"><script>alert(1)</script><style>*{display:none}</style>'
            + '<b onclick="alert(1)">Bold</b><a href="https://example.com" onclick="alert(1)" style="position:fixed">Link</a>',
        ]);

        expect(el.textContent).toBe('© OSMBoldLink');
        expect(Array.from(el.querySelectorAll('*')).map((node) => node.nodeName)).toEqual(['A']);
        expect(Array.from(el.querySelector('a')!.attributes).map((attr) => attr.name).sort()).toEqual(['href', 'rel', 'target']);
    });

    it('unwraps links that are not http or https', () => {
        const el = render(['<a href="javascript:alert(1)">One</a><a href="data:text/html,x">Two</a><a>Three</a>']);

        expect(el.querySelectorAll('a').length).toBe(0);
        expect(el.textContent).toBe('OneTwoThree');
    });
});
