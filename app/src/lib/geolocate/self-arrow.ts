/**
 * Your own position is a light blue arrow, whatever your team colour is, so that it is not taken
 * for another user. It points up here: the marker which holds it is turned to the heading
 */
export const SELF_ARROW_COLOR = '#72cff8';

export function createSelfArrow(): HTMLElement {
    const arrow = document.createElement('div');
    arrow.className = 'cloudtak-geolocate-arrow';
    arrow.innerHTML = `<svg viewBox='0 0 24 24' width='100%' height='100%' aria-hidden='true'>`
        + `<path d='M12 2 L20.5 21 L12 16.5 L3.5 21 Z' fill='${SELF_ARROW_COLOR}' stroke='#fff' stroke-width='2' stroke-linejoin='round' />`
        + `</svg>`;
    return arrow;
}

export const SELF_ARROW_STYLE = `
.cloudtak-geolocate-arrow {
    position: absolute;
    inset: 0;
    filter: drop-shadow(0 0 2px rgb(0 0 0 / 0.45));
}`;
