function append(parent: Node, source: Node): void {
    for (const child of source.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
            parent.appendChild(document.createTextNode(child.textContent || ''));
        } else if (child instanceof HTMLAnchorElement && isWebLink(child.getAttribute('href'))) {
            const link = document.createElement('a');
            link.href = child.getAttribute('href') || '';
            link.target = '_blank';
            link.rel = 'noopener noreferrer';
            append(link, child);
            parent.appendChild(link);
        } else if (child.nodeType === Node.ELEMENT_NODE && !['SCRIPT', 'STYLE'].includes(child.nodeName)) {
            append(parent, child);
        }
    }
}

function isWebLink(href: string | null): boolean {
    if (!href) return false;

    try {
        return ['http:', 'https:'].includes(new URL(href, document.baseURI).protocol);
    } catch {
        return false;
    }
}

/**
 * Reduce basemap attributions to text and web links - no other markup survives
 */
export function attributionNodes(attributions: string[]): DocumentFragment {
    const fragment = document.createDocumentFragment();

    attributions.forEach((attribution, i) => {
        if (i > 0) fragment.appendChild(document.createTextNode(' | '));

        const template = document.createElement('template');
        template.innerHTML = attribution;
        append(fragment, template.content);
    });

    return fragment;
}
