import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap, MapSourceDataEvent } from 'maplibre-gl';

/**
 * A thin vertical line from the ground up to every elevated symbol (see withElevation in
 * utils/styles.ts). Style layers cannot draw it: line layers are flat on the terrain and a
 * fill-extrusion height is relative to the terrain below it, while the symbols use an
 * absolute height. So this is a custom WebGL layer that reads the symbols the
 * `-icon-elevated` layers placed, looks up the terrain height under each and draws a
 * screen-space ribbon between the two heights. Only placed symbols are read, so a symbol
 * hidden by the horizon filter has no stem, and a symbol whose ground point is off screen
 * keeps a stem that runs off the edge of the screen. Vertices carry a mercator and a
 * unit sphere position so the stems follow the map through the globe projection.
 */

export const STEM_LAYER_ID = 'cloudtak-elevation-stems';

/** Features beyond this are skipped; keeps indices within 16 bits and the refresh cheap */
const MAX_STEMS = 4000;
/** Minimum time between two refreshes while the map moves */
const REFRESH_MS = 250;
/** Refresh this long after new data if the map has not gone idle by then */
const SETTLE_MS = 1000;
/** Stems shorter than this (metres) are not worth a line */
const MIN_STEM_METRES = 2;
const EARTH_RADIUS = 6371008.8;
const EARTH_CIRCUMFERENCE = 2 * Math.PI * EARTH_RADIUS;

export interface Stem {
    id: string;
    lng: number;
    lat: number;
    /** Top of the stem, metres above sea level, already scaled by the terrain exaggeration */
    top: number;
}

export interface StemGeometry {
    /** Mercator x, y of the vertices' common origin; vertices are stored relative to it */
    origin: [number, number];
    /** x, y, z (mercator units, relative to origin for x and y) per vertex */
    positions: Float32Array;
    /** Unit sphere x, y, z of the vertices' common origin on the globe */
    globeOrigin: [number, number, number];
    /** x, y, z on the globe's unit sphere, relative to globeOrigin, per vertex */
    globePositions: Float32Array;
    /** -1 or 1 per vertex: which side of the centre line the vertex is pushed to */
    sides: Float32Array;
    indices: Uint16Array;
    count: number;
}

/** Same projection as MercatorCoordinate.fromLngLat, without needing the maplibre runtime */
export function toMercator(lng: number, lat: number, altitude = 0): [number, number, number] {
    const x = (180 + lng) / 360;
    const y = (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360))) / 360;
    const z = altitude / (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180));
    return [x, y, z];
}

/** White dot with a dark outline for the `-elevated-ground` layers, 24px drawn at 2x */
export function groundMarkerImage(): { width: number; height: number; data: Uint8ClampedArray } {
    const size = 24;
    const centre = (size - 1) / 2;
    const data = new Uint8ClampedArray(size * size * 4);
    const cover = (radius: number, distance: number) => Math.min(1, Math.max(0, radius - distance + 0.5));

    for (let i = 0; i < size * size; i++) {
        const distance = Math.hypot(i % size - centre, Math.floor(i / size) - centre);
        const white = cover(size / 2 - 4, distance);
        data.fill(255 * white, i * 4, i * 4 + 3);
        data[i * 4 + 3] = 255 * cover(size / 2 - 1, distance) * (0.9 + 0.1 * white);
    }

    return { width: size, height: size, data };
}

/** Position on MapLibre's globe: a unit sphere, with altitude in metres above it */
export function toSphere(lng: number, lat: number, altitude = 0): [number, number, number] {
    const lambda = (lng * Math.PI) / 180;
    const phi = (lat * Math.PI) / 180;
    const radius = 1 + altitude / EARTH_RADIUS;
    return [
        Math.sin(lambda) * Math.cos(phi) * radius,
        Math.sin(phi) * radius,
        Math.cos(lambda) * Math.cos(phi) * radius
    ];
}

/**
 * Every point placed by the given elevated icon layers, once per feature, in the order found.
 * A feature on a tile edge is returned once per tile by MapLibre, so the id is the key.
 */
export function collectStems(
    map: Pick<MapLibreMap, 'queryRenderedFeatures' | 'getLayer'>,
    layerIds: string[],
    exaggeration: number,
): Stem[] {
    const layers = layerIds.filter((id) => map.getLayer(id));
    if (!layers.length) return [];

    const found = new Map<string, Stem>();
    for (const feat of map.queryRenderedFeatures(undefined, { layers })) {
        if (feat.geometry.type !== 'Point') continue;
        const elevation = Number(feat.properties?.elevation);
        if (!Number.isFinite(elevation)) continue;

        const id = String(feat.properties?.id ?? feat.id ?? '');
        const key = id || `${feat.layer.id}:${feat.geometry.coordinates.join(',')}`;
        if (found.has(key)) continue;

        const [lng, lat] = feat.geometry.coordinates;
        found.set(key, { id: key, lng, lat, top: elevation * exaggeration });
        if (found.size >= MAX_STEMS) break;
    }
    return Array.from(found.values());
}

/**
 * Vertex data for the stems. `getGround` returns the terrain height at a position with the
 * exaggeration applied (Map.queryTerrainElevation), or null where no terrain tile is loaded,
 * as under an off screen ground point; those stems run down to sea level.
 */
export function buildStemGeometry(
    stems: Stem[],
    getGround: (lng: number, lat: number) => number | null,
): StemGeometry | null {
    const usable: Array<{ x: number; y: number; bottom: number; top: number; lng: number; lat: number }> = [];
    for (const stem of stems) {
        const known = getGround(stem.lng, stem.lat);
        const ground = known === null || !Number.isFinite(known) ? Math.min(0, stem.top) : known;
        if (Math.abs(stem.top - ground) < MIN_STEM_METRES) continue;
        const [x, y] = toMercator(stem.lng, stem.lat);
        usable.push({ x, y, bottom: ground, top: stem.top, lng: stem.lng, lat: stem.lat });
    }
    if (!usable.length) return null;

    // float32 cannot hold a world-sized mercator coordinate to better than a few metres,
    // so keep the vertices small by storing them relative to one of the stems
    const origin: [number, number] = [usable[0].x, usable[0].y];
    const globeOrigin = toSphere(usable[0].lng, usable[0].lat);
    const positions = new Float32Array(usable.length * 4 * 3);
    const globePositions = new Float32Array(usable.length * 4 * 3);
    const sides = new Float32Array(usable.length * 4);
    const indices = new Uint16Array(usable.length * 6);

    usable.forEach((stem, i) => {
        const unit = 1 / (EARTH_CIRCUMFERENCE * Math.cos((stem.lat * Math.PI) / 180));
        const dx = stem.x - origin[0];
        const dy = stem.y - origin[1];
        const ends = [stem.bottom * unit, stem.top * unit];
        const globeEnds = [stem.bottom, stem.top].map((altitude) => toSphere(stem.lng, stem.lat, altitude));
        for (let end = 0; end < 2; end++) {
            for (let side = 0; side < 2; side++) {
                const v = i * 4 + end * 2 + side;
                positions[v * 3] = dx;
                positions[v * 3 + 1] = dy;
                positions[v * 3 + 2] = ends[end];
                for (let axis = 0; axis < 3; axis++) {
                    globePositions[v * 3 + axis] = globeEnds[end][axis] - globeOrigin[axis];
                }
                sides[v] = side === 0 ? -1 : 1;
            }
        }
        const v = i * 4;
        indices.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
    });

    return { origin, positions, globeOrigin, globePositions, sides, indices, count: usable.length };
}

/** `matrix` (column-major) moved so it applies to coordinates relative to `origin` */
export function matrixRelativeTo(matrix: ArrayLike<number>, origin: ArrayLike<number>): Float32Array {
    const out = new Float32Array(16);
    for (let i = 0; i < 16; i++) out[i] = matrix[i];
    for (let row = 0; row < 4; row++) {
        out[12 + row] = matrix[12 + row] + matrix[row] * origin[0] + matrix[4 + row] * origin[1] + matrix[8 + row] * (origin[2] ?? 0);
    }
    return out;
}

/** Clip space x, y and w of a position through a column-major matrix */
function toClip(matrix: ArrayLike<number>, [px, py, pz]: [number, number, number]): [number, number, number] {
    return [
        matrix[0] * px + matrix[4] * py + matrix[8] * pz + matrix[12],
        matrix[1] * px + matrix[5] * py + matrix[9] * pz + matrix[13],
        matrix[3] * px + matrix[7] * py + matrix[11] * pz + matrix[15]
    ];
}

/** The matrices MapLibre draws a frame with: mercator, and the globe it is blended with by `transition` */
export interface StemCamera {
    mercator: ArrayLike<number>;
    globe: ArrayLike<number> | null;
    transition: number;
}

/** A position through the frame's matrices, as CSS px from the top left; null behind the camera */
export function projectToScreen(
    camera: StemCamera,
    position: { mercator: [number, number, number]; sphere: [number, number, number] },
    size: { width: number; height: number },
): { x: number; y: number } | null {
    let [x, y, w] = toClip(camera.mercator, position.mercator);
    if (camera.globe && camera.transition > 0) {
        const globe = toClip(camera.globe, position.sphere);
        const t = Math.min(1, camera.transition);
        x += (globe[0] - x) * t;
        y += (globe[1] - y) * t;
        w += (globe[2] - w) * t;
    }
    if (!(w > 0)) return null;

    return {
        x: (x / w + 1) / 2 * size.width,
        y: (1 - y / w) / 2 * size.height
    };
}

let projector: ElevationStemLayer['project'] | undefined;

/** Where the map draws a symbol with the given elevation, see ElevationStemLayer.project */
export function projectElevated(lng: number, lat: number, elevation: number): { x: number; y: number } | null {
    return projector ? projector(lng, lat, elevation) : null;
}

const VERTEX = `#version 300 es
uniform mat4 u_matrix;
uniform mat4 u_globe_matrix;
uniform float u_transition;
uniform float u_half_width;
in vec3 a_pos;
in vec3 a_globe;
in float a_side;
void main() {
    vec4 p = u_matrix * vec4(a_pos, 1.0);
    if (u_transition > 0.0) p = mix(p, u_globe_matrix * vec4(a_globe, 1.0), u_transition);
    p.x += a_side * u_half_width * p.w;
    gl_Position = p;
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
uniform vec4 u_color;
out vec4 fragColor;
void main() {
    fragColor = u_color;
}`;

/** Two passes so the white core stays readable on light and dark basemaps: [width in CSS px, premultiplied rgba] */
const PASSES: Array<[number, [number, number, number, number]]> = [
    [3.5, [0, 0, 0, 0.6]],
    [1.5, [0.9, 0.9, 0.9, 0.9]],
];

export class ElevationStemLayer implements CustomLayerInterface {
    id = STEM_LAYER_ID;
    type = 'custom' as const;
    renderingMode = '3d' as const;

    private map?: MapLibreMap;
    private program: WebGLProgram | null = null;
    private vao: WebGLVertexArrayObject | null = null;
    private buffers: WebGLBuffer[] = [];
    private geometry: StemGeometry | null = null;
    private uploaded: StemGeometry | null = null;
    private camera: StemCamera | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private due = 0;
    /** Something changed since the stems were last rebuilt on an idle map */
    private pending = false;
    private readonly onCamera = () => this.schedule(REFRESH_MS);
    private readonly onSourceData = (event: MapSourceDataEvent) => {
        if (this.sources().has(event.sourceId)) this.schedule(SETTLE_MS);
    };
    private readonly onIdle = () => {
        if (this.pending) this.refresh(true);
    };

    constructor(private readonly getLayerIds: () => string[]) {}

    onAdd(map: MapLibreMap): void {
        this.map = map;
        projector = (lng, lat, elevation) => this.project(lng, lat, elevation);
        map.on('move', this.onCamera);
        map.on('terrain', this.onCamera);
        map.on('sourcedata', this.onSourceData);
        map.on('idle', this.onIdle);
        this.schedule(REFRESH_MS);
    }

    onRemove(map: MapLibreMap, gl: WebGL2RenderingContext): void {
        map.off('move', this.onCamera);
        map.off('terrain', this.onCamera);
        map.off('sourcedata', this.onSourceData);
        map.off('idle', this.onIdle);
        this.clearTimer();
        this.pending = false;
        this.release(gl);
        this.map = undefined;
        this.camera = null;
        projector = undefined;
    }

    /** The scale the elevated symbol layers apply to their height, see withElevation in utils/styles.ts */
    private exaggeration(): number {
        const value = Number(this.map?.getGlobalState().terrainExaggeration);
        return Number.isFinite(value) ? value : 1;
    }

    /** Sources of the layers the stems are read from */
    private sources(): Set<string> {
        const sources = new Set<string>();
        for (const id of this.getLayerIds()) {
            const source = this.map?.getLayer(id)?.source;
            if (source) sources.add(source);
        }
        return sources;
    }

    /**
     * Rebuild the stems now, from what the map currently renders. Symbols may still be
     * being placed unless the map is idle, so only a `settled` rebuild is the last one.
     */
    refresh(settled = false): void {
        const map = this.map;
        if (!map) return;

        this.clearTimer();
        if (settled) this.pending = false;

        const terrain = map.getTerrain();
        if (!terrain) {
            if (this.geometry) {
                this.geometry = null;
                map.triggerRepaint();
            }
            return;
        }

        const stems = collectStems(map, this.getLayerIds(), this.exaggeration());
        const next = buildStemGeometry(stems, (lng, lat) => map.queryTerrainElevation([lng, lat]));
        if (next || this.geometry) {
            this.geometry = next;
            map.triggerRepaint();
        }
    }

    private schedule(delay: number): void {
        if (!this.map) return;
        this.pending = true;

        const due = Date.now() + delay;
        if (this.timer && this.due <= due) return;
        this.clearTimer();
        this.due = due;
        this.timer = setTimeout(() => this.refresh(), delay);
    }

    private clearTimer(): void {
        if (this.timer) clearTimeout(this.timer);
        this.timer = undefined;
    }

    private release(gl: WebGL2RenderingContext): void {
        for (const buffer of this.buffers) gl.deleteBuffer(buffer);
        this.buffers = [];
        if (this.vao) gl.deleteVertexArray(this.vao);
        this.vao = null;
        if (this.program) gl.deleteProgram(this.program);
        this.program = null;
        this.uploaded = null;
    }

    private compile(gl: WebGL2RenderingContext): WebGLProgram | null {
        const build = (type: number, source: string) => {
            const shader = gl.createShader(type);
            if (!shader) return null;
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            return shader;
        };
        const vertex = build(gl.VERTEX_SHADER, VERTEX);
        const fragment = build(gl.FRAGMENT_SHADER, FRAGMENT);
        const program = gl.createProgram();
        if (!vertex || !fragment || !program) return null;

        gl.attachShader(program, vertex);
        gl.attachShader(program, fragment);
        gl.linkProgram(program);
        gl.deleteShader(vertex);
        gl.deleteShader(fragment);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            console.error('Elevation stems: shader link failed', gl.getProgramInfoLog(program));
            gl.deleteProgram(program);
            return null;
        }
        return program;
    }

    private upload(gl: WebGL2RenderingContext, program: WebGLProgram, geometry: StemGeometry): void {
        if (!this.vao) {
            this.vao = gl.createVertexArray();
            this.buffers = [gl.createBuffer(), gl.createBuffer(), gl.createBuffer(), gl.createBuffer()];
        }
        gl.bindVertexArray(this.vao);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[0]);
        gl.bufferData(gl.ARRAY_BUFFER, geometry.positions, gl.DYNAMIC_DRAW);
        const pos = gl.getAttribLocation(program, 'a_pos');
        gl.enableVertexAttribArray(pos);
        gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[1]);
        gl.bufferData(gl.ARRAY_BUFFER, geometry.sides, gl.DYNAMIC_DRAW);
        const side = gl.getAttribLocation(program, 'a_side');
        gl.enableVertexAttribArray(side);
        gl.vertexAttribPointer(side, 1, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffers[3]);
        gl.bufferData(gl.ARRAY_BUFFER, geometry.globePositions, gl.DYNAMIC_DRAW);
        const globe = gl.getAttribLocation(program, 'a_globe');
        gl.enableVertexAttribArray(globe);
        gl.vertexAttribPointer(globe, 3, gl.FLOAT, false, 0, 0);

        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.buffers[2]);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.DYNAMIC_DRAW);
        this.uploaded = geometry;
    }

    /**
     * Screen position (CSS px) of a point drawn `elevation` metres up by the elevated symbol
     * layers, or null while terrain is off or the point is behind the camera
     */
    project(lng: number, lat: number, elevation: number): { x: number; y: number } | null {
        const terrain = this.map?.getTerrain();
        if (!this.map || !terrain || !this.camera) return null;

        const altitude = elevation * this.exaggeration();
        const canvas = this.map.getCanvas();
        return projectToScreen(
            this.camera,
            { mercator: toMercator(lng, lat, altitude), sphere: toSphere(lng, lat, altitude) },
            { width: canvas.clientWidth, height: canvas.clientHeight }
        );
    }

    render(gl: WebGL2RenderingContext, options: CustomRenderMethodInput): void {
        const projection = options.defaultProjectionData;
        const transition = projection.projectionTransition;
        const camera = this.camera = {
            mercator: Float64Array.from(projection.fallbackMatrix),
            globe: transition > 0 ? Float64Array.from(projection.mainMatrix) : null,
            transition
        };

        const geometry = this.geometry;
        if (!geometry || !this.map) return;

        if (!this.program) this.program = this.compile(gl);
        if (!this.program) return;

        gl.useProgram(this.program);
        if (this.uploaded !== geometry || !this.vao) this.upload(gl, this.program, geometry);
        else gl.bindVertexArray(this.vao);

        gl.uniformMatrix4fv(gl.getUniformLocation(this.program, 'u_matrix'), false, matrixRelativeTo(camera.mercator, geometry.origin));
        gl.uniform1f(gl.getUniformLocation(this.program, 'u_transition'), camera.globe ? Math.min(1, transition) : 0);
        if (camera.globe) {
            gl.uniformMatrix4fv(gl.getUniformLocation(this.program, 'u_globe_matrix'), false, matrixRelativeTo(camera.globe, geometry.globeOrigin));
        }

        const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
        const color = gl.getUniformLocation(this.program, 'u_color');
        const halfWidth = gl.getUniformLocation(this.program, 'u_half_width');
        for (const [width, rgba] of PASSES) {
            gl.uniform1f(halfWidth, (width * dpr) / gl.drawingBufferWidth);
            gl.uniform4fv(color, rgba);
            gl.drawElements(gl.TRIANGLES, geometry.count * 6, gl.UNSIGNED_SHORT, 0);
        }

        gl.bindVertexArray(null);
    }
}
