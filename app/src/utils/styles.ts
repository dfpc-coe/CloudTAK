import * as mapgl from 'maplibre-gl'
import type {
    LayerSpecification,
    CircleLayerSpecification,
    SymbolLayerSpecification,
    LineLayerSpecification,
    FillLayerSpecification,
}  from 'maplibre-gl';
import { FLAT_COURSE_IMAGE } from './course-arrow.ts';

const MinMaxFilter: Array<mapgl.ExpressionSpecification> = [
    [ 'any',
        ["!", ['has', 'maxzoom']],
        ['<=', ["zoom"], ['get', 'maxzoom']]
    ],
    ['any',
        ["!", ['has', 'minzoom']],
        ['<=', ['get', 'minzoom'], ['zoom']]
    ],
]

export const HORIZON_PITCH = 30;
export const HORIZON_DISTANCE = 2;
export const TERRAIN_EXAGGERATION = 1.5;
export const GROUND_MARKER_IMAGE = 'elevated-ground';

function horizonFilter(distance: number): mapgl.ExpressionSpecification {
    return ['any',
        ['<=', ['pitch'], HORIZON_PITCH],
        ['<=', ['distance-from-camera'], distance]
    ];
}

/** True while 3D terrain is on (global state `3d`) */
export const IN_3D: mapgl.ExpressionSpecification = ['boolean', ['global-state', '3d'], false];

const ICON_SIZE: mapgl.ExpressionSpecification = [
    'interpolate',
    ['linear'],
    ['zoom'],
    4, 0.8,
    8, 1,
    18, 1.2,
];

/**
 * `icon-rotate` of the unit icons. A symbol stands upright facing the camera, so in 3D turning it
 * by its course only tilts the card on the screen; the flat course arrow shows the direction instead.
 */
export function iconRotation(rotateIcons: boolean): mapgl.DataDrivenPropertyValueSpecification<number> {
    return rotateIcons ? ['case', IN_3D, 0, ['get', 'course']] : 0;
}

/**
 * Filter of the screen-aligned course arrow. It is replaced by the flat arrow while 3D is on.
 * With icon rotation on, the icon itself shows the course, so only grouped units get an arrow.
 */
export function courseFilter(rotateIcons: boolean, horizon: number | false = HORIZON_DISTANCE): mapgl.ExpressionSpecification {
    return [
        'all',
        ['==', ['geometry-type'], 'Point'],
        ['has', 'course'],
        ...(rotateIcons ? [['has', 'group'] as mapgl.ExpressionSpecification] : []),
        ...MinMaxFilter,
        ...(horizon === false ? [] : [horizonFilter(horizon)]),
        ['!', IN_3D],
    ];
}

/**
 * Symbols carrying an `elevation` (meters above mean sea level) are rendered by a clone of the
 * layer anchored at absolute height while terrain is on; everything else snaps to the ground.
 */
function withElevation(layer: SymbolLayerSpecification): Array<SymbolLayerSpecification> {
    const ground: SymbolLayerSpecification = structuredClone(layer);
    (ground.filter as Array<unknown>).push(['!', ['has', 'elevation']]);

    const elevated: SymbolLayerSpecification = structuredClone(layer);
    elevated.id = `${layer.id}-elevated`;
    (elevated.filter as Array<unknown>).push(['has', 'elevation']);
    elevated.layout = {
        ...elevated.layout,
        'symbol-height-offset': [
            'case',
            ['boolean', ['global-state', '3d'], false],
            // MapLibre scales terrain by its exaggeration but not an absolute height offset
            ['*', ['number', ['get', 'elevation'], 0], ['number', ['global-state', 'terrainExaggeration'], 1]],
            0
        ],
        'symbol-height-anchor': 'absolute'
    };

    return [ground, elevated];
}

export default function styles(id: string, opts: {
    sourceLayer?: string;
    group?: boolean;
    course?: boolean;
    labels?: {
        size: number
    };
    icons?: boolean;
    rotateIcons?: boolean;
    // Relative camera distance beyond which symbols are hidden on a pitched map, false to always show
    horizon?: number | false;
} = {}): Array<LayerSpecification> {
    const styles: Array<LayerSpecification> = [];

    const horizon = opts.horizon ?? HORIZON_DISTANCE;
    const HorizonFilter: Array<mapgl.ExpressionSpecification> = horizon === false ? [] : [horizonFilter(horizon)];

    // Sensor cones sit beneath everything else so markers & labels stay legible
    const sensor: FillLayerSpecification = {
        id: `${id}-sensor`,
        type: 'fill',
        source: id,
        filter: [
            'all',
                ['==', ['get', 'derived'], 'sensor'],
                ...MinMaxFilter
        ],
        layout: {},
        paint: {
            'fill-color': ['string', ['get', 'sensor-color'], '#3b82f6'],
            'fill-opacity': ['number', ['get', 'sensor-fill-opacity'], 0.18]
        }
    }

    if (opts.sourceLayer) {
        sensor['source-layer'] = opts.sourceLayer;
    }

    styles.push(sensor);

    const sensorLine: LineLayerSpecification = {
        id: `${id}-sensor-line`,
        type: 'line',
        source: id,
        filter: [
            'all',
                ['==', ['get', 'derived'], 'sensor'],
                ...MinMaxFilter
        ],
        layout: {
            'line-join': 'round',
            'line-cap': 'round'
        },
        paint: {
            'line-color': ['string', ['get', 'sensor-color'], '#3b82f6'],
            'line-width': 1.5,
            'line-opacity': ['number', ['get', 'sensor-stroke-opacity'], 0.7]
        }
    }

    if (opts.sourceLayer) {
        sensorLine['source-layer'] = opts.sourceLayer;
    }

    styles.push(sensorLine);

    const poly: FillLayerSpecification = {
        id: `${id}-poly`,
        type: 'fill',
        source: id,
        filter: [
            'all',
                ['==', ["geometry-type"], 'Polygon'],
                ['!', ['has', 'derived']],
                ['!=', ['get', 'fill-opacity'], 0],
                ...MinMaxFilter
        ],
        layout: {},
        paint: {
            'fill-opacity': ["number", ["get", "fill-opacity"], 1],
            'fill-color': ["string", ["get", "fill"], "#00FF00"]
        }
    }

    if (opts.sourceLayer) {
        poly['source-layer'] = opts.sourceLayer;
    }

    styles.push(poly);

    const polyline: LineLayerSpecification = {
        id: `${id}-polyline`,
        type: 'line',
        source: id,
        filter:
            ['all',
                ["==", ["geometry-type"], "Polygon"],
                ['!', ['has', 'derived']],
                ...MinMaxFilter
            ],
        layout: {
            'line-join': 'round',
            'line-cap': 'round'
        },
        paint: {
            'line-color': ["string", ["get", "stroke"], "#00FF00"],
            'line-width': ["number", ["get", "stroke-width"], 3],
            'line-dasharray': [
                "case",
                    ['==', ['get', "stroke-style"], 'dashed'], ['literal', [2,3]],
                    ['==', ['get', "stroke-style"], 'dotted'], ['literal', [0.1, 3]],
                    ['literal', [1,0]]
            ],
            'line-opacity': ["number", ["get", "stroke-opacity"], 1],
        }
    }

    if (opts.sourceLayer) {
        polyline['source-layer'] = opts.sourceLayer;
    }

    styles.push(polyline);

    const line: LineLayerSpecification = {
        id: `${id}-line`,
        type: 'line',
        source: id,
        filter:
            ['all',
                ["==", ["geometry-type"], "LineString"],
                ['!', ['has', 'derived']],
                ...MinMaxFilter
            ],
        layout: {
            'line-join': 'round',
            'line-cap': 'round'
        },
        'paint': {
            'line-color': ["string", ["get", "stroke"], "#00FF00"],
            'line-dasharray': [
                "case",
                    ['==', ['get', "stroke-style"], 'dashed'], ['literal', [2,3]],
                    ['==', ['get', "stroke-style"], 'dotted'], ['literal', [0.1, 3]],
                    ['literal', [1,0]]
            ],
            'line-width': ["number", ["get", "stroke-width"], 3],
            'line-opacity': ["number", ["get", "stroke-opacity"], 1],
        }
    };

    if (opts.sourceLayer) {
        line['source-layer'] = opts.sourceLayer;
    }

    styles.push(line);

    const circle: CircleLayerSpecification = {
        id: id,
        type: 'circle',
        source: id,
        layout: {},
        paint: {
            'circle-color': ["string", ["get", "marker-color"], "#00FF00"],
            'circle-radius': ["number", ["get", "marker-radius"], 8],
            'circle-opacity': ["number", ["get", "marker-opacity"], 1],
        }
    }

    if (opts.icons) {
        circle.filter = ['all',
            ["==", ["geometry-type"], "Point"], ["!", ['has', 'icon']],
            ...MinMaxFilter
        ];
    } else {
        circle.filter = ['all',
            ["==", ["geometry-type"], "Point"],
            ...MinMaxFilter
        ];
    }


    if (opts.sourceLayer) {
        circle['source-layer'] = opts.sourceLayer;
    }

    if (opts.group) {
        circle.filter.push(["!", ['has', 'group']]);
    }

    styles.push(circle);

    if (opts.course) {
        // The direction of travel in 3D: an arrow lying on the map plane beside the unit, below
        // its icon. Map-aligned, so it follows the terrain and the map rotation instead of the screen
        const flat: SymbolLayerSpecification = {
            id: `${id}-course-flat`,
            type: 'symbol',
            source: id,
            filter: [
                'all',
                ['==', ["geometry-type"], 'Point'],
                ['has', 'course'],
                ...MinMaxFilter,
                ...HorizonFilter,
                IN_3D
            ],
            paint: {
                'icon-opacity': ["number", ["get", "marker-opacity"], 1]
            },
            layout: {
                'icon-size': ICON_SIZE,
                'icon-image': FLAT_COURSE_IMAGE,
                'icon-anchor': 'bottom',
                'icon-offset': [
                    'case',
                    ['has', 'icon'],
                    ['literal', [0, -26]],
                    ['literal', [0, -16]]
                ],
                'icon-rotate': ['get', 'course'],
                'icon-rotation-alignment': 'map',
                'icon-pitch-alignment': 'map',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true,
            }
        }
        if (opts.sourceLayer) {
            flat['source-layer'] = opts.sourceLayer;
        }
        styles.push(...withElevation(flat));
    }
    if (opts.icons) {
        // Marks where an elevated symbol sits on the ground, only shown while 3D is on.
        // A symbol layer so it can take the same horizon filter as the icon above it.
        const elevatedGround: SymbolLayerSpecification = {
            id: `${id}-elevated-ground`,
            type: 'symbol',
            source: id,
            filter: [
                'all',
                ['==', ['geometry-type'], 'Point'],
                ['has', 'icon'],
                ['has', 'elevation'],
                ...MinMaxFilter,
                ...HorizonFilter
            ],
            layout: {
                'icon-image': GROUND_MARKER_IMAGE,
                'icon-pitch-alignment': 'map',
                'icon-allow-overlap': true,
                'icon-ignore-placement': true
            },
            paint: {
                'icon-opacity': [
                    'case',
                    ['boolean', ['global-state', '3d'], false],
                    ['number', ['get', 'marker-opacity'], 1],
                    0
                ]
            }
        }
        if (opts.sourceLayer) {
            elevatedGround['source-layer'] = opts.sourceLayer;
        }
        styles.push(elevatedGround);

        const icon: SymbolLayerSpecification = {
            id: `${id}-icon`,
            type: 'symbol',
            source: id,
            filter: [
                'all',
                ['==', ["geometry-type"], 'Point'],
                ['has', 'icon'],
                ...MinMaxFilter,
                ...HorizonFilter
            ],
            paint: {
                'icon-opacity': ["number", ["get", "marker-opacity"], 1],
                'icon-halo-color': '#ffffff',
                'icon-halo-width': 4
            },
            layout: {
                'icon-size': ICON_SIZE,
                'icon-rotate': iconRotation(opts.rotateIcons ?? true),
                'icon-allow-overlap': true,
                // Must agree with renderedIconImage() in base/cot.ts, which
                // DOM previews use to request the same image
                'icon-image': [
                    'case',
                    ['all', ['has', 'marker-color'], ['!=', ['slice', ['get', 'icon'], 0, 4], '2525']],
                    ['concat', ['get', 'icon'], '-colored-', ['slice', ['get', 'marker-color'], 1]],
                    ['get', 'icon']
                ],
                'icon-anchor': 'center',
            }
        }

        if (opts.sourceLayer) {
            icon['source-layer'] = opts.sourceLayer;
        }

        styles.push(...withElevation(icon));
    }

    if (opts.course) {
        const course: SymbolLayerSpecification = {
            id: `${id}-course`,
            type: 'symbol',
            source: id,
            filter: courseFilter(opts.rotateIcons ?? true, horizon),
            paint: {
                'icon-opacity': ["number", ["get", "marker-opacity"], 1]
            },
            layout: {
                'icon-size': 0.33,
                'icon-offset': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    8, [
                        'case',
                        ['has', 'icon'],
                        ['literal', [0, -28]],
                        ['literal', [0, -18]]
                    ],
                    12, [
                        'case',
                        ['has', 'icon'],
                        ['literal', [0, -42]],
                        ['literal', [0, -32]]
                    ],
                    16, [
                        'case',
                        ['has', 'icon'],
                        ['literal', [0, -58]],
                        ['literal', [0, -42]]
                    ]
                ],
                'icon-rotate': ['get', 'course'],
                'icon-rotation-alignment': 'map',
                'icon-allow-overlap': true,
                'icon-image': 'course',
                'icon-anchor': 'bottom',
            }
        }

        if (opts.sourceLayer) {
            course['source-layer'] = opts.sourceLayer;
        }

        styles.push(...withElevation(course));
    }

    if (opts.group) {
        const groupFilter: mapgl.FilterSpecification = [
            'all',
            ['==', ["geometry-type"], 'Point'],
            ['has', 'group'],
            ...MinMaxFilter
        ]

        const group: CircleLayerSpecification = {
            id: `${id}-group`,
            type: 'circle',
            source: id,
            filter: groupFilter,
            paint: {
                'circle-color': ['get', 'marker-color'],
                'circle-opacity': ["number", ["get", "marker-opacity"], 1],
                'circle-stroke-color': ["string", ["get", "marker-stroke-color"], "#ffffff"],
                'circle-stroke-width': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    8, 1,
                    15, 2
                ],
                'circle-radius': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    8, 5,
                    15, 10
                ]
            },
        }

        if (opts.sourceLayer) {
            group['source-layer'] = opts.sourceLayer;
        }

        styles.push(group);
    }

    if (opts.labels) {
        const MIN_LABEL_ZOOM = 7;

        const labels: SymbolLayerSpecification = {
            id: `${id}-text-point`,
            type: 'symbol',
            source: id,
            filter:
                [ 'all',
                    ['==', ["geometry-type"], 'Point'],
                    ...MinMaxFilter,
                    ...HorizonFilter
                ],
            minzoom: MIN_LABEL_ZOOM,
            paint: {
                'text-color': '#ffffff',
                'text-halo-color': '#000000',
                'text-halo-width': 2,
            },
            layout: {
                'text-size': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    8, opts.labels.size,
                    15, opts.labels.size + 7
                ],
                'text-offset': [0, (opts.rotateIcons ?? true) ? 2 : 2.5],
                'text-font': ['Open Sans Bold'],
                'text-field':  [
                    "coalesce",
                    ["get", "callsign"],
                    ["get", "name"],
                    ""
                ]
            }
        }

        if (opts.sourceLayer) {
            labels['source-layer'] = opts.sourceLayer;
        }

        styles.push(...withElevation(labels));

        const labelsLine: SymbolLayerSpecification = {
            id: `${id}-text-line`,
            type: 'symbol',
            source: id,
            filter: [ 'any',
                ['all',
                    ['==', ["geometry-type"], 'LineString'],
                    ...MinMaxFilter,
                    ...HorizonFilter
                ],
                ['all',
                    ['==', ["geometry-type"], 'Polygon'],
                    ['==', ['get', 'fill-opacity'], 0],
                    ...MinMaxFilter,
                    ...HorizonFilter
                ]
            ],
            minzoom: MIN_LABEL_ZOOM,
            paint: {
                'text-color': '#ffffff',
                'text-halo-color': '#000000',
                'text-halo-width': 2,
            },
            layout: {
                "symbol-placement": "line",
                'text-size': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    8, 8,
                    15, 15
                ],
                'text-font': ['Open Sans Bold'],
                'text-field':  [
                    "coalesce",
                    ["get", "callsign"],
                    ["get", "name"],
                    ""
                ]
            }
        }

        if (opts.sourceLayer) {
            labelsLine['source-layer'] = opts.sourceLayer;
        }

        styles.push(labelsLine);

        const labelsPoly: SymbolLayerSpecification = {
            id: `${id}-text-poly`,
            type: 'symbol',
            source: id,
            filter: [
                'all',
                    ['==', ["geometry-type"], 'Polygon'],
                    ['!=', ['get', 'fill-opacity'], 0],
                    ...MinMaxFilter,
                    ...HorizonFilter
            ],
            minzoom: MIN_LABEL_ZOOM,
            paint: {
                'text-color': '#ffffff',
                'text-halo-color': '#000000',
                'text-halo-width': 2,
            },
            layout: {
                'text-size': [
                    'interpolate',
                    ['linear'],
                    ['zoom'],
                    8, 8,
                    15, 15
                ],
                'text-font': ['Open Sans Bold'],
                'text-field':  [
                    "coalesce",
                    ["get", "callsign"],
                    ["get", "name"],
                    ""
                ]
            }
        }

        if (opts.sourceLayer) {
            labelsPoly['source-layer'] = opts.sourceLayer;
        }

        styles.push(labelsPoly);
    }

    return styles;
}
