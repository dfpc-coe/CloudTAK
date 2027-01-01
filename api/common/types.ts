import { createSelectSchema } from 'drizzle-typebox';
import { Type, Static } from '@sinclair/typebox';
import * as schemas from './schema.js';
import { TAKGroup, TAKRole } from '@tak-ps/node-tak/lib/api/types';
import { Profile_Coordinate, Profile_Projection, Profile_Menu_Visibility, Profile_Zoom, Profile_Style, Profile_Stale, Profile_Distance, Profile_Elevation, Profile_Area, Profile_Speed, Profile_Text, Profile_Radiation_Dose, Profile_Wake_Lock } from './enums.js';
import { VideoLease_SourceType, CoreEventBoardColumn_Type, CoreEventEffect_Status, CoreEntityTimeline_Type, LayerMapping_Destination } from './enums.js';
import { Capabilities, InvocationType } from '@tak-ps/etl';
import { CoreEventSchema, CoreDeviceSchema, CoreEntityLinkSchema, CoreEntityStyleSchema, withoutHints } from './core-schema.js';
import { AugmentedData } from './models/Data.js';
import { AugmentedLayer, AugmentedLayerIncoming, AugmentedLayerOutgoing } from './models/Layer.js';
import { Basemap_Format, Basemap_Protocol, Basemap_Scheme, Basemap_Type, Basemap_FeatureAction, BasemapTerrain_Encoding } from './enums.js';
import { Feature } from '@tak-ps/node-cot';

export const LayerResponse = AugmentedLayer;
export const LayerIncomingResponse = AugmentedLayerIncoming;
export const LayerOutgoingResponse = AugmentedLayerOutgoing;
export const DataResponse = AugmentedData;

export const LayerUpdateManagementItemResponse = Type.Object({
    id: Type.Integer(),
    name: Type.String(),
    task_prefix: Type.String(),
    current_version: Type.String(),
    latest_version: Type.Union([Type.Null(), Type.String()]),
    has_update: Type.Boolean(),
    has_stack: Type.Boolean(),
    connection: Type.Union([Type.Null(), Type.Integer()]),
    parent_name: Type.Union([Type.Null(), Type.String()]),
});

export const LayerUpdateManagementListResponse = Type.Object({
    total: Type.Integer(),
    items: Type.Array(LayerUpdateManagementItemResponse),
});

export const GeoJSONFeatureGeometryPoint = Type.Object({
    type: Type.Literal('Point'),
    coordinates: Type.Tuple([Type.Number(), Type.Number()]),
});

export const GeoJSONFeatureGeometryMultiPoint = Type.Object({
    type: Type.Literal('MultiPoint'),
    coordinates: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
});

export const GeoJSONFeatureGeometryLineString = Type.Object({
    type: Type.Literal('LineString'),
    coordinates: Type.Array(Type.Tuple([Type.Number(), Type.Number()])),
});

export const GeoJSONFeatureGeometryMultiLineString = Type.Object({
    type: Type.Literal('MultiLineString'),
    coordinates: Type.Array(Type.Array(Type.Tuple([Type.Number(), Type.Number()]))),
});

export const GeoJSONFeatureGeometryPolygon = Type.Object({
    type: Type.Literal('Polygon'),
    coordinates: Type.Array(Type.Array(Type.Tuple([Type.Number(), Type.Number()]))),
});

export const GeoJSONFeatureGeometryMultiPolygon = Type.Object({
    type: Type.Literal('MultiPolygon'),
    coordinates: Type.Array(Type.Array(Type.Array(Type.Tuple([Type.Number(), Type.Number()])))),
});

export const MultiGeoJSONFeature = Type.Object({
    id: Type.Optional(Type.Union([Type.Number(), Type.String()])),
    type: Type.Literal('Feature'),
    properties: Type.Record(Type.String(), Type.Unknown()),
    geometry: Type.Union([
        GeoJSONFeatureGeometryPoint,
        GeoJSONFeatureGeometryMultiPoint,
        GeoJSONFeatureGeometryLineString,
        GeoJSONFeatureGeometryMultiLineString,
        GeoJSONFeatureGeometryPolygon,
        GeoJSONFeatureGeometryMultiPolygon,
    ]),
});

export const MultiGeoJSONFeatureCollection = Type.Object({
    type: Type.Literal('FeatureCollection'),
    features: Type.Array(MultiGeoJSONFeature),
});

export const GeoJSONFeature = Type.Object({
    id: Type.Optional(Type.Union([Type.Number(), Type.String()])),
    type: Type.Literal('Feature'),
    properties: Type.Record(Type.String(), Type.Unknown()),
    geometry: Feature.Geometry,
});

export const GeoJSONFeatureCollection = Type.Object({
    type: Type.Literal('FeatureCollection'),
    features: Type.Array(GeoJSONFeature),
});

export const TileJSON_VectorLayer = Type.Object({
    id: Type.String(),
    fields: Type.Record(Type.String(), Type.String()),
    minzoom: Type.Optional(Type.Integer()),
    maxzoom: Type.Optional(Type.Integer()),
    description: Type.Optional(Type.String()),
});

export const TileJSON = Type.Object({
    tilejson: Type.Literal('3.0.0'),
    version: Type.String(),
    scheme: Type.Literal('xyz'),
    name: Type.String(),
    description: Type.String(),
    attribution: Type.Optional(Type.String()),
    // This is a custom attribute and not in the original TileJSON spec
    tileSize: Type.Optional(Type.Integer()),
    minzoom: Type.Integer(),
    maxzoom: Type.Integer(),
    tiles: Type.Array(Type.String()),
    bounds: Type.Tuple([Type.Number(), Type.Number(), Type.Number(), Type.Number()]),
    encoding: Type.Optional(Type.String({
        enum: ['mapbox', 'terrarium'],
    })),
    center: Type.Array(Type.Number()),
    type: Type.String(),
    format: Type.Optional(Type.String()),
    vector_layers: Type.Optional(Type.Array(TileJSON_VectorLayer)),
    legend: Type.Optional(Type.Array(Type.Object({
        label: Type.String(),
        color: Type.String({ description: 'CSS color of the legend swatch' }),
    }), { description: 'Raster legend entries - a CloudTAK extension to TileJSON' })),
});

export const BasemapStyle = Type.Object({
    version: Type.Literal(8),
    name: Type.Optional(Type.String()),
    metadata: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    sources: Type.Record(Type.String(), Type.Unknown()),
    layers: Type.Array(Type.Unknown()),
}, { description: 'MapLibre Style document' });

export const LayerError = Type.Object({
    error: Type.String(),
    feature: Feature.InputFeature,
});

export const StandardLayerResponse = Type.Object({
    status: Type.Integer(),
    message: Type.String(),
    errors: Type.Array(LayerError),
});

export const StandardResponse = Type.Object({
    status: Type.Integer(),
    message: Type.String(),
    details: Type.Optional(Type.String({
        description: 'Extended error details (ie: TAK Server exception trace)',
    })),
});

export const PaletteFeatureResponse = createSelectSchema(schemas.PaletteFeature, {
    uuid: Type.String(),
});

/** A named URL on a Core Event - submitted as a CoT `r-u` (refinement url) link */
export const CoreEntityLink = withoutHints(CoreEntityLinkSchema);
export const CoreEntityStyle = withoutHints(CoreEntityStyleSchema);

export const CoreEventMission = Type.Object({
    name: Type.String({ description: 'Name of the TAK Server Mission' }),
    guid: Type.String({ format: 'uuid', description: 'GUID of the TAK Server Mission' }),
}, {
    description: 'TAK Server Mission associated with the Event',
});

/** Enough of a Column to render its name & badge styling inline */
export const CoreEventBoardColumnSummary = Type.Object({
    id: Type.String(),
    name: Type.String(),
    color: Type.String({ description: 'Hex colour the Column is rendered with - ie: #ff0000' }),
    type: Type.Enum(CoreEventBoardColumn_Type),
    position: Type.Integer(),
});

/** A Board of one of the Event's Channels & where the Event sits on it */
export const CoreEventBoardSummary = Type.Object({
    id: Type.String(),
    name: Type.String(),
    channel: Type.Integer({ description: 'TAK Server Channel bitpos the Board belongs to' }),
    column: Type.Union([Type.Null(), Type.String()], {
        description: 'Column of the Board the Event is placed in - null when the Event has not been nominated to this Board',
    }),
    columns: Type.Array(CoreEventBoardColumnSummary, { description: 'Columns of the Board' }),
});

/** A single ID of a record in an external system - merged into the record's external_ids */
export const CoreEntityExternalId = Type.Object({
    system: Type.String({
        minLength: 1,
        pattern: '^[A-Za-z0-9][A-Za-z0-9_.-]*$',
        description: 'External system the ID belongs to - ie: active911, caltopo, cad',
    }),
    value: Type.String({
        description: 'ID of the record in the external system - an empty value removes the system from the record',
    }),
});

export const CoreEntityExternalIds = Type.Record(Type.String(), Type.String(), {
    description: 'IDs of the record in external systems keyed by system - ie: { "active911": "1234", "caltopo": "B42325" }',
});

export const CoreEventResponse = Type.Composite([
    Type.Required(Type.Omit(withoutHints(CoreEventSchema), ['ended', 'external_id'])),
    Type.Object({
        id: Type.String(),
        external_ids: CoreEntityExternalIds,
        missions: Type.Array(CoreEventMission, { description: 'TAK Server Missions associated with the Event' }),
        created: Type.String(),
        updated: Type.String(),
        ended: Type.Union([Type.Null(), Type.String()], { description: 'Time at which the Event ends - a future time keeps the Event active until then' }),
        username: Type.Union([Type.Null(), Type.String()]),
        connection: Type.Union([Type.Null(), Type.Integer()], { description: 'Connection that created the Event if created by a Connection or Layer token' }),
        metadata: Type.Record(Type.String(), Type.Unknown(), { description: 'User defined key/value Event metadata' }),
        geometry: GeoJSONFeatureGeometryPoint,
        boards: Type.Array(CoreEventBoardSummary, {
            description: 'Boards of every Channel the Event is shared with, along with the Column the Event is placed in on each',
        }),
    }),
]);

export const CoreEventBoardResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    channel: Type.Integer({ description: 'TAK Server Channel bitpos the Board belongs to' }),
    name: Type.String(),
    description: Type.String(),
});

export const CoreEventBoardColumnResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    board: Type.String({ description: 'Board the Column belongs to' }),
    name: Type.String(),
    description: Type.String(),
    color: Type.String({ description: 'Hex colour the Column is rendered with - ie: #ff0000' }),
    type: Type.Enum(CoreEventBoardColumn_Type, { description: 'Columns of type nominated are created automatically and cannot be removed' }),
    position: Type.Integer({ description: 'Horizontal position of the Column relative to the other Columns of the Board' }),
});

export const CoreEventBoardEventResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    board: Type.String({ description: 'Board the Event is placed on' }),
    column: Type.String({ description: 'Column of the Board the Event is placed in' }),
    position: Type.Integer({ description: 'Vertical position of the Event within the Column' }),
    event: CoreEventResponse,
});

export const CoreFormResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    username: Type.Union([Type.Null(), Type.String()], { description: 'Author of the Form' }),
    name: Type.String(),
    description: Type.String(),
    schema: Type.Record(Type.String(), Type.Unknown(), { description: 'JSON Schema the Form input is generated & validated from' }),
    channels: Type.Array(Type.Integer(), { description: 'TAK Server Channels the Form is shared with' }),
});

export const CoreFormResponseResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    form: Type.String({ description: 'Form the Response was submitted against' }),
    username: Type.Union([Type.Null(), Type.String()], { description: 'User that submitted the Response' }),
    response: Type.Record(Type.String(), Type.Unknown(), { description: 'Submitted data validated against the Form schema' }),
    events: Type.Array(Type.String(), { description: 'Core Events the Response is linked to' }),
});

/** A Response linked to a Core Event, with the Form it was submitted against embedded */
export const CoreEventFormResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    username: Type.Union([Type.Null(), Type.String()], { description: 'User that submitted the Response' }),
    response: Type.Record(Type.String(), Type.Unknown(), { description: 'Submitted data validated against the Form schema' }),
    form: CoreFormResponse,
});

export const CoreFormColumnResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    column: Type.String({ description: 'Board Column the Form is attached to' }),
    required: Type.Boolean({ description: 'Must the Form be completed for Events in the Column' }),
    form: CoreFormResponse,
});

export const CoreDeviceResponse = Type.Composite([
    Type.Required(Type.Omit(withoutHints(CoreDeviceSchema), ['battery', 'external_id'])),
    Type.Object({
        id: Type.String(),
        external_ids: CoreEntityExternalIds,
        created: Type.String(),
        updated: Type.String(),
        username: Type.Union([Type.Null(), Type.String()]),
        connection: Type.Union([Type.Null(), Type.Integer()], { description: 'Connection that created the Device if created by a Connection or Layer token' }),
        editable: Type.Boolean({ description: 'Can users other than the creator edit the Device' }),
        battery: Type.Union([Type.Null(), withoutHints(CoreDeviceSchema).properties.battery]),
        stale: Type.Union([Type.Null(), Type.Integer()], { description: 'Seconds after its last update the Device stops being broadcast to TAK clients - null never expires' }),
        metadata: Type.Record(Type.String(), Type.Unknown(), { description: 'User defined key/value Device metadata' }),
        links: Type.Array(CoreEntityLink, { description: 'Named URLs associated with the Device' }),
        style: Type.Object(CoreEntityStyle.properties, { description: 'Point styling for the Device' }),
        geometry: Type.Union([Type.Null(), GeoJSONFeatureGeometryPoint], { description: 'Last known location of the Device' }),
    }),
]);

export const CoreEventAssignmentResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    event: Type.String({ description: 'Core Event the person is assigned to' }),
    uid: Type.Union([Type.Null(), Type.String()], { description: 'Username of the assigned Profile if they have one' }),
    parent: Type.Union([Type.Null(), Type.String()], { description: 'Assignment of the same Event the person reports to' }),
    name: Type.String({ description: 'Name of the assigned person' }),
    role: Type.String({ description: 'Capacity the person manages the Event in - ie: IC, JAG' }),
    remarks: Type.String(),
});

export const CoreEntityTimelineResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    occurred: Type.String({ description: 'When the entry happened at its source' }),
    entity: Type.String({ description: 'Core Event or Device the entry belongs to' }),
    type: Type.Enum(CoreEntityTimeline_Type),
    username: Type.Union([Type.Null(), Type.String()], { description: 'Username of the author if they have a Profile' }),
    layer: Type.Union([Type.Null(), Type.Object({
        id: Type.Integer(),
        name: Type.String(),
    })], { description: 'Layer that wrote the entry if written by a Layer token' }),
    author: Type.String({ description: 'Display name of the author - a dispatcher, a unit, an ETL' }),
    body: Type.String(),
    metadata: Type.Record(Type.String(), Type.Unknown(), { description: 'Type specific payload - ie: unit & status' }),
    external_id: Type.Union([Type.Null(), Type.String()], { description: 'ID of the entry in the source system' }),
});

export const CoreEntityTimelineCounts = Type.Object(
    Object.fromEntries(Object.values(CoreEntityTimeline_Type).map(type => [type, Type.Integer()])),
    { description: 'Number of entries of each type matching the filter, regardless of the type query' },
);

export const CoreEntityTimelineInput = Type.Object({
    type: Type.Enum(CoreEntityTimeline_Type, { default: CoreEntityTimeline_Type.COMMENT }),
    occurred: Type.Optional(Type.String({ format: 'date-time', description: 'When the entry happened at its source - defaults to now' })),
    author: Type.String({ default: '', description: 'Display name of the author - defaults to the requesting user' }),
    body: Type.String({ default: '' }),
    metadata: Type.Record(Type.String(), Type.Unknown(), { default: {}, description: 'Type specific payload - ie: unit & status' }),
    external_id: Type.Optional(Type.Unsafe<string | null>({
        type: ['string', 'null'],
        minLength: 1,
        description: 'ID of the entry in the source system - unique per Entity',
    })),
});

export const CoreEntityTimelinePatch = Type.Object({
    type: Type.Optional(Type.Enum(CoreEntityTimeline_Type)),
    occurred: Type.Optional(Type.String({ format: 'date-time' })),
    author: Type.Optional(Type.String()),
    body: Type.Optional(Type.String()),
    metadata: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    external_id: Type.Optional(Type.Unsafe<string | null>({
        type: ['string', 'null'],
        minLength: 1,
    })),
});

export const CoreBlobResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    username: Type.Union([Type.Null(), Type.String()], { description: 'Username of the uploader if uploaded by a user' }),
    connection: Type.Union([Type.Null(), Type.Integer()], { description: 'Connection that uploaded the Blob if uploaded by a Connection or Layer token' }),
    layer: Type.Union([Type.Null(), Type.Object({
        id: Type.Integer(),
        name: Type.String(),
    })], { description: 'Layer that uploaded the Blob if uploaded by a Layer token' }),
    name: Type.String({ description: 'File name' }),
    mime: Type.String({ description: 'Content type declared at upload' }),
    size: Type.Integer({ description: 'Size in bytes' }),
    hash: Type.String({ description: 'SHA-256 of the content' }),
    remarks: Type.String(),
    captured: Type.Union([Type.Null(), Type.String()], { description: 'When the content was recorded - ie: a photo was taken' }),
    geometry: Type.Union([Type.Null(), GeoJSONFeatureGeometryPoint], { description: 'Where the content was recorded' }),
    metadata: Type.Record(Type.String(), Type.Unknown()),
});

export const CoreBlobPatch = Type.Object({
    name: Type.Optional(Type.String({ minLength: 1, maxLength: 255 })),
    remarks: Type.Optional(Type.String()),
    captured: Type.Optional(Type.Union([Type.Null(), Type.String({ format: 'date-time' })])),
    geometry: Type.Optional(Type.Union([Type.Null(), GeoJSONFeatureGeometryPoint])),
    metadata: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});

export const CoreEventEffectResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    started: Type.String({ description: 'Time at which the Device began acting on the Event' }),
    ended: Type.Union([Type.Null(), Type.String()], { description: 'Time at which the Device stopped acting on the Event' }),
    event: Type.String({ description: 'Core Event the Device is acting on' }),
    device: Type.String({ description: 'Core Device acting on the Event' }),
    action: Type.String({ description: 'What the Device is doing - ie: navigate to, loiter' }),
    status: Type.Enum(CoreEventEffect_Status),
    metadata: Type.Record(Type.String(), Type.Unknown(), { description: 'Action specific parameters - ie: loiter radius' }),
});

export const CoreSchemaSummary = Type.Object({
    id: Type.Enum(LayerMapping_Destination),
    title: Type.String(),
    description: Type.String(),
});

export const CoreSchemaResponse = Type.Object({
    $id: Type.Enum(LayerMapping_Destination),
    title: Type.String(),
    description: Type.String(),
    type: Type.Literal('object'),
    required: Type.Array(Type.String()),
    properties: Type.Record(Type.String(), Type.Record(Type.String(), Type.Unknown())),
}, {
    description: 'JSON Schema of a Server supported record type',
});

/** A single named Output schema of a Task */
export const NamedSchema = Type.Object({
    id: Type.String(),
    schema: Type.Record(Type.String(), Type.Unknown()),
});

const TaskCapabilitiesSchema = Type.Object({
    input: Type.Unknown(),
    inputError: Type.Optional(Capabilities.properties.incoming.properties.schema.properties.inputError),
    output: Type.Array(NamedSchema, { description: 'Named Output schemas the Task submits records against' }),
    outputError: Type.Optional(Capabilities.properties.incoming.properties.schema.properties.outputError),
});

/** Live Task Capabilities with Output schemas normalized to named schemas */
export const TaskCapabilitiesResponse = Type.Object({
    name: Type.String(),
    version: Type.String(),
    incoming: Type.Optional(Type.Object({
        invocation: Type.Array(Type.Enum(InvocationType)),
        invocationDefaults: Capabilities.properties.incoming.properties.invocationDefaults,
        schema: TaskCapabilitiesSchema,
    })),
    outgoing: Type.Optional(Type.Object({
        schema: TaskCapabilitiesSchema,
    })),
});

export const MissionTemplateResponse = Type.Object({
    id: Type.String(),
    name: Type.String(),
    icon: Type.String(),
    keywords: Type.Array(Type.String()),
    description: Type.String(),
    created: Type.String(),
    updated: Type.String(),
});

export const MissionTemplateLogResponse = Type.Object({
    id: Type.String(),
    name: Type.String(),
    icon: Type.Union([Type.Null(), Type.String()]),
    keywords: Type.Array(Type.String()),
    description: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    template: Type.String(),
    schema: Type.Unknown(),
});

export const PaletteFeatureStyle = Type.Object({
    'marker-color': Type.Optional(Type.String()),
    'marker-opacity': Type.Optional(Type.String()),

    'icon': Type.Optional(Type.String()),

    'stroke': Type.Optional(Type.String()),
    'stroke-style': Type.Optional(Type.String()),
    'stroke-opacity': Type.Optional(Type.String()),
    'stroke-width': Type.Optional(Type.String()),
    'fill': Type.Optional(Type.String()),
    'fill-opacity': Type.Optional(Type.String()),
});

export const IconsetResponse = Type.Object({
    uid: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    version: Type.Integer(),
    name: Type.String(),
    username: Type.Union([Type.Null(), Type.String()]),
    username_internal: Type.Boolean(),
    default_group: Type.Union([Type.Null(), Type.String()]),
    default_friendly: Type.Union([Type.Null(), Type.String()]),
    default_hostile: Type.Union([Type.Null(), Type.String()]),
    default_neutral: Type.Union([Type.Null(), Type.String()]),
    default_unknown: Type.Union([Type.Null(), Type.String()]),
    skip_resize: Type.Boolean(),
});

export const CertificateResponse = Type.Object({
    subject: Type.String(),
    validFrom: Type.String(),
    validTo: Type.String(),
    channels: Type.Boolean({
        description: 'The certificate carries the TAK Server channels Extended Key Usage - without it TAK Server ignores the client\'s channel (group) selection',
    }),
    known: Type.Optional(Type.Boolean({
        description: 'The TAK Server has a record of this certificate - only populated where the server was consulted',
    })),
    revoked: Type.Optional(Type.Boolean({
        description: 'The TAK Server has revoked this certificate - only populated where the server was consulted',
    })),
    revocationDate: Type.Optional(Type.String({
        description: 'When the TAK Server revoked this certificate',
    })),
}, {
    description: 'Public metadata of an X509 certificate - clients derive expiry state from validTo',
});

export const ServerResponse = Type.Object({
    id: Type.Integer(),
    status: Type.String(),
    connection_status: Type.Union([
        Type.Literal('live'),
        Type.Literal('dead'),
        Type.Literal('unknown'),
    ], { default: 'unknown', description: 'The connected status of the Admin Connection (connection 0)' }),
    connection: Type.Boolean({ default: true, description: 'Whether the Admin Connection (connection 0) is enabled in the connection pool' }),
    created: Type.String(),
    updated: Type.String(),
    version: Type.String(),
    name: Type.String(),
    url: Type.String(),
    api: Type.String(),
    webtak: Type.String(),
    auth: Type.Boolean({ description: 'Once an admin certificate is configured it is not retrivable. This boolean refers to if a certificate is currently loaded' }),
    certificate: Type.Optional(CertificateResponse),
});

export const ProfileListResponse = Type.Object({
    uuid: Type.String({ format: 'uuid' }),
    username: Type.String(),
    name: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    last_login: Type.Union([Type.String(), Type.Null()], {
        description: 'Null until the user has logged in for the first time',
    }),
    active: Type.Boolean({
        description: 'Does the user have an active CloudTAK Session',
    }),
    disabled: Type.Boolean({
        description: 'User has been deprovisioned and cannot log in',
    }),
    system_admin: Type.Boolean(),
    agency_admin: Type.Array(Type.Integer()),
    certificate: Type.Optional(CertificateResponse),
});

export const ContactResponse = Type.Object({
    uuid: Type.String({ format: 'uuid' }),
    username: Type.String(),
    name: Type.String(),
    tak_callsign: Type.String(),
    tak_phone: Type.String(),
    tak_group: Type.Enum(TAKGroup),
    tak_role: Type.Enum(TAKRole),
    active: Type.Boolean({
        description: 'Does the user have an active CloudTAK Session',
    }),
    channels: Type.Array(Type.Integer(), {
        description: 'The requested TAK Channel bitpos the user is a member of',
    }),
});

export const Profile = Type.Object({
    tak_callsign: Type.String(),
    tak_remarks: Type.String(),
    tak_phone: Type.String(),
    tak_group: Type.Enum(TAKGroup),
    tak_role: Type.Enum(TAKRole),
    tak_type: Type.String(),
    tak_loc: Type.Union([Type.Object({
        type: Type.Literal('Point'),
        coordinates: Type.Array(Type.Number()),
    }), Type.Null()]),
    tak_loc_freq: Type.Integer(),

    menu_order: Type.Array(Type.Object({
        key: Type.String({
            description: 'Menu Key',
        }),
        visibility: Type.Enum(Profile_Menu_Visibility, {
            description: 'Menu Visibility',
            default: Profile_Menu_Visibility.FULL,
        }),
    })),

    display_projection: Type.Enum(Profile_Projection),
    display_zoom: Type.Enum(Profile_Zoom),
    display_style: Type.Enum(Profile_Style),
    display_coordinate: Type.Enum(Profile_Coordinate),
    display_icon_rotation: Type.Boolean(),
    display_stale: Type.Enum(Profile_Stale),
    display_text: Type.Enum(Profile_Text),
    display_distance: Type.Enum(Profile_Distance),
    display_elevation: Type.Enum(Profile_Elevation),
    display_area: Type.Enum(Profile_Area),
    display_speed: Type.Enum(Profile_Speed),
    display_radiation_dose: Type.Enum(Profile_Radiation_Dose),
    display_wakelock: Type.Enum(Profile_Wake_Lock),

    notification_contact: Type.Boolean(),
    notification_import: Type.Boolean(),
    notification_alert: Type.Boolean(),
    notification_medical: Type.Boolean(),
    notification_mission: Type.Boolean(),
    notification_chat: Type.Boolean(),

    geometry_point_type: Type.Optional(Type.String()),
    geometry_point_color: Type.Optional(Type.String()),
    geometry_point_icon: Type.Optional(Type.String()),

    icon_favorites: Type.Array(Type.String({
        description: 'Icon reference in the form <iconset uid>:<icon path>',
    }), { maxItems: 500 }),
});

export const ProfilePatchBody = Type.Partial(Profile);

export const ProfileResponse = Type.Composite([
    Type.Object({
        uuid: Type.String({ format: 'uuid' }),
        username: Type.String(),
        created: Type.String(),
        updated: Type.String(),
        last_login: Type.Union([Type.String(), Type.Null()], {
            description: 'Null until the user has logged in for the first time',
        }),
        active: Type.Boolean({
            description: 'Does the user have an active CloudTAK Session',
        }),
        disabled: Type.Boolean({
            description: 'User has been deprovisioned and cannot log in',
        }),
        system_admin: Type.Boolean(),
        agency_admin: Type.Array(Type.Integer()),
    }),
    Profile,
]);

export const LayerMappingResponse = createSelectSchema(schemas.LayerMapping, {
    id: Type.Integer(),
    layer: Type.Integer(),
    destination: Type.Enum(LayerMapping_Destination),
    query: Type.Union([Type.Null(), Type.String()]),
    mapping: Type.Record(Type.String(), Type.Unknown()),
});

export const VideoLeaseResponse = createSelectSchema(schemas.VideoLease, {
    id: Type.Integer(),
    ephemeral: Type.Boolean(),
    expiration: Type.Union([Type.Null(), Type.String()]),
    channel: Type.Union([Type.Null(), Type.String()]),
    proxy: Type.Union([Type.Null(), Type.String()]),
    source_type: Type.Enum(VideoLease_SourceType),
});

export const PluginResponse = createSelectSchema(schemas.Plugin, {
    version: Type.Union([Type.Null(), Type.String()]),
    sha256: Type.Union([Type.Null(), Type.String()]),
    size: Type.Union([Type.Null(), Type.Integer()]),
    username: Type.Union([Type.Null(), Type.String()]),
    logo: Type.Union([Type.Null(), Type.String()]),
    cloudtak: Type.Union([Type.Null(), Type.String()], {
        description: 'Semver range of CloudTAK versions the Plugin supports',
    }),
});

export const PluginSettingKey = Type.String({
    minLength: 1,
    maxLength: 128,
    pattern: '^[a-zA-Z0-9][a-zA-Z0-9._:-]*$',
    description: 'Key of the Plugin Setting',
});

export const PluginSettingSummary = Type.Object({
    key: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    size: Type.Integer({ description: 'Size of the JSON encoded value in bytes' }),
    username: Type.Union([Type.Null(), Type.String()]),
});

export const PluginSettingResponse = Type.Composite([
    PluginSettingSummary,
    Type.Object({
        value: Type.Unknown({ description: 'Any JSON value' }),
    }),
]);

/** Query params appended to tile and TileJSON requests, e.g. slope classes as repeatable `layer` values */
export const BasemapArgs = Type.Record(
    Type.String({ minLength: 1 }),
    Type.Union([Type.String(), Type.Array(Type.String())]),
    { description: 'Query params the client appends to every tile request. A string is a single value, an array is a repeated param' },
);

export const ProfileOverlayResponse = createSelectSchema(schemas.ProfileOverlay, {
    id: Type.Integer(),
    pos: Type.Integer(),
    frequency: Type.Union([Type.Null(), Type.Integer()]),
    iconset: Type.Union([Type.Null(), Type.String()]),
    parent: Type.Union([Type.Null(), Type.Integer()]),
    opacity: Type.Number(),
    visible: Type.Boolean(),
    styles: Type.Array(Type.Unknown()),
    args: BasemapArgs,
});

export const ProfileInterestResponse = createSelectSchema(schemas.ProfileInterest, {
    id: Type.Integer(),
    bounds: Feature.Geometry,
});

/** seed is intentionally excluded — it must never be returned to the client */
export const ProfilePagingResponse = Type.Object({
    id: Type.Integer(),
    username: Type.String(),
    verified: Type.Boolean(),
    enabled: Type.Boolean(),
    type: Type.String(),
    value: Type.String(),
    created: Type.String(),
    updated: Type.String(),
});

export const ProfileVideoPosition = Type.Object({
    x: Type.Integer({ minimum: 0, description: 'Column position on a 12 column grid' }),
    y: Type.Integer({ minimum: 0, description: 'Row position in grid units' }),
    w: Type.Integer({ minimum: 1, maximum: 12, description: 'Width in grid columns' }),
    h: Type.Integer({ minimum: 1, description: 'Height in grid rows' }),
});

export const ChatMember = Type.Object({
    uid: Type.String(),
    callsign: Type.String(),
});

export type ChatMember = Static<typeof ChatMember>;

/** State a Chatroom carries for the system it is bridged to - for TAK the GeoChat group tree */
export type ChatroomExternalMetadata = {
    parent?: string;
    hierarchy?: Feature.ChatHierarchyNode;
};

export const ChatMessageMetadata = Type.Object({
    location: Type.Optional(Type.Array(Type.Number(), { minItems: 2, maxItems: 3 })),
});

export type ChatMessageMetadata = Static<typeof ChatMessageMetadata>;

export const ProfileVideoResponse = createSelectSchema(schemas.ProfileVideo, {
    lease: Type.Integer(),
    position: ProfileVideoPosition,
});

export const FeatureResponse = Type.Composite([Feature.Feature, Type.Object({
    path: Type.String({ default: '/' }),
})]);

export const ImportResult = createSelectSchema(schemas.ImportResult);

const BaseImport = createSelectSchema(schemas.Import, {
    config: Type.Unknown(),
    error: Type.Optional(Type.Union([Type.Null(), Type.String()])),
    source_id: Type.Optional(Type.Union([Type.Null(), Type.String()])),
});

export const ImportResponse = Type.Composite([
    BaseImport,
    Type.Object({
        results: Type.Array(ImportResult),
    }),
]);

export const ErrorResponse = createSelectSchema(schemas.Errors, {
    id: Type.Integer(),
    created: Type.String(),
    updated: Type.String(),
});

export const IntegrationResponse = createSelectSchema(schemas.Integration, {
    id: Type.Integer(),
    created: Type.String(),
    updated: Type.String(),
});

export const IconResponse = createSelectSchema(schemas.Icon, {
    id: Type.Integer(),
});

export const DataListResponse = Type.Omit(createSelectSchema(schemas.Data, {
    id: Type.Integer(),
    connection: Type.Integer(),
    assets: Type.Array(Type.String()),
    mission_groups: Type.Array(Type.String()),
    mission_sync: Type.Boolean({ description: 'Is the mission syncing with TAK Server' }),
    mission_diff: Type.Boolean({ description: 'Allow a single layer to diff sync with TAK' }),
}), ['mission_token']);

export const JobLogResponse = Type.Object({
    message: Type.String(),
    timestamp: Type.Integer(),
});

export const JobResponse = Type.Object({
    id: Type.String(),
    asset: Type.String(),
    status: Type.String(),
    created: Type.Integer(),
    updated: Type.Optional(Type.Integer()),
});

export const ProfileFileResponse = Type.Object({
    id: Type.String(),
    created: Type.String(),
    updated: Type.String(),
    username: Type.String(),
    parent: Type.Union([Type.Null(), Type.String()]),
    path: Type.String(),
    name: Type.String(),
    iconset: Type.Union([Type.Null(), Type.String()]),
    size: Type.Integer(),
    channels: Type.Array(Type.Integer()),
    artifacts: Type.Array(Type.Object({
        ext: Type.String(),
        size: Type.Integer(),
    })),
});

export const AssetResponse = Type.Object({
    name: Type.String({ description: 'The filename of the asset' }),
    visualized: Type.Optional(Type.String()),
    vectorized: Type.Optional(Type.String()),
    updated: Type.Integer(),
    sync: Type.Boolean({ description: 'Does this file meet the glob rules to sync with the server' }),
    etag: Type.String({ description: 'AWS S3 generated ETag of the asset' }),
    size: Type.Integer({ description: 'Size in bytes of the asset' }),
});

export const GenericMartiResponse = Type.Object({
    version: Type.String(),
    type: Type.String(),
    data: Type.Any(),
    messages: Type.Optional(Type.Array(Type.String())),
    nodeId: Type.Optional(Type.String()),
});

/** Includes Token itself */
export const CreateConnectionTokenResponse = createSelectSchema(schemas.ConnectionToken, {
    id: Type.Integer(),
    connection: Type.Integer(),
});

export const ConnectionTokenResponse = Type.Object({
    id: Type.Integer(),
    connection: Type.Integer(),
    name: Type.String(),
    username: Type.Union([Type.String(), Type.Null()], { description: 'Username of the user that created the token - null for tokens created before authorship was recorded' }),
    permissions: Type.Array(Type.String()),
    created: Type.String(),
    updated: Type.String(),
});

/** Includes Token itself */
export const CreateProfileTokenResponse = createSelectSchema(schemas.ProfileToken, {
    id: Type.Integer(),
});

export const ProfileTokenResponse = Type.Object({
    id: Type.Integer(),
    name: Type.String(),
    username: Type.String(),
    created: Type.String(),
    updated: Type.String(),
});

export const ConnectionResponse = Type.Object({
    id: Type.Integer(),
    status: Type.String(),
    agency: Type.Optional(Type.Union([Type.Null(), Type.Integer()])),
    certificate: CertificateResponse,
    created: Type.String(),
    updated: Type.String(),
    readonly: Type.Boolean(),
    username: Type.Union([Type.Null(), Type.String()]),
    name: Type.String(),
    description: Type.String(),
    enabled: Type.Boolean(),
});

export const BasemapResponse = Type.Object({
    id: Type.Integer(),
    created: Type.String(),
    updated: Type.String(),
    parent: Type.Union([Type.Null(), Type.Integer()], {
        description: 'If set, this Basemap/Overlay is a child of the given parent Basemap/Overlay',
    }),
    name: Type.String(),
    url: Type.String(),
    protocol: Type.Enum(Basemap_Protocol),
    bounds: Type.Any(),
    center: Type.Union([Type.Null(), Type.Array(Type.Number(), {
        minItems: 2,
        maxItems: 3,
        description: 'TileJSON 3.0.0 center as [longitude, latitude, zoom] - the zoom element is optional',
    })]),
    minzoom: Type.Integer(),
    maxzoom: Type.Integer(),
    format: Type.Enum(Basemap_Format),
    type: Type.Enum(Basemap_Type),
    username: Type.Union([Type.Null(), Type.String()]),
    sharing_enabled: Type.Boolean(),
    sharing_token: Type.Union([Type.Null(), Type.String()]), // Explicitly Nullable
    hidden: Type.Boolean(),
    tilesize: Type.Integer(),
    attribution: Type.Union([Type.Null(), Type.String()]),
    collection: Type.Union([Type.Null(), Type.String()]),
    frequency: Type.Union([Type.Null(), Type.Integer()]),
    scheme: Type.Enum(Basemap_Scheme),
    overlay: Type.Boolean(),
    tilejson: Type.Optional(Type.Union([Type.Null(), Type.String()], {
        description: 'Upstream TileJSON URL used to resolve metadata for hosted basemaps',
    })),
    args: BasemapArgs,

    // Terrain
    encoding: Type.Optional(Type.Enum(BasemapTerrain_Encoding)),

    // Vector
    styles: Type.Optional(Type.Array(Type.Unknown())),
    iconset: Type.Optional(Type.Union([Type.Null(), Type.String()])),
    title: Type.Optional(Type.String()),
    snapping_enabled: Type.Optional(Type.Boolean()),
    snapping_layer: Type.Optional(Type.Union([Type.Null(), Type.String()])),
});

export const TileJSONActions = Type.Object({
    feature: Type.Array(Type.Enum(Basemap_FeatureAction)),
});

export const AugmentedBasemapResponse = Type.Composite([
    Type.Omit(BasemapResponse, ['bounds', 'center']),
    Type.Object({
        bounds: Type.Optional(Type.Array(Type.Number(), { minItems: 4, maxItems: 4 })),
        center: Type.Optional(Type.Array(Type.Number())),
        actions: TileJSONActions,
    }),
]);

export const AugmentedBasemapWithChildrenResponse = Type.Composite([
    AugmentedBasemapResponse,
    Type.Object({
        children: Type.Array(AugmentedBasemapResponse, {
            description: 'Child Basemaps/Overlays of this Basemap - only a single level of nesting is supported',
        }),
    }),
]);

export const BasemapImportIcon = Type.Pick(IconResponse, ['name', 'format', 'iconset', 'path', 'data', 'type2525b']);

export const BasemapImportIconset = Type.Composite([
    Type.Pick(IconsetResponse, ['uid', 'version', 'name', 'skip_resize']),
    Type.Object({
        icons: Type.Array(BasemapImportIcon),
    }),
], { description: 'Iconset the upstream source styles its features with - not yet persisted' });

export const OptionalTileJSON = Type.Composite([
    Type.Partial(TileJSON),
    Type.Object({
        style: Type.Optional(BasemapStyle),
        iconset: Type.Optional(BasemapImportIconset),
        warnings: Type.Optional(Type.Array(Type.String(), {
            description: 'Parts of the upstream styling that could not be imported',
        })),
    }),
]);

export const BasemapImportAuth = Type.Object({
    username: Type.Optional(Type.String()),
    password: Type.Optional(Type.String()),
    referer: Type.Optional(Type.String()),
    expiration: Type.Optional(Type.Integer()),
});

export const BasemapImportRequest = Type.Object({
    type: Type.String(),
    url: Type.String(),
    auth: Type.Optional(BasemapImportAuth),
});

const ProxyResponseBytes = Type.Integer({
    description: 'Largest upstream response body in bytes accepted by the plugin proxy',
    minimum: 1024,
    maximum: 25 * 1024 * 1024,
});

const ProxyTimeoutMs = Type.Integer({
    description: 'Milliseconds the plugin proxy waits for an upstream response',
    minimum: 1000,
    maximum: 120_000,
});

export const FullConfig = Type.Object({
    'geofence::enabled': Type.Boolean({ description: 'Enable Geofence Server Integration' }),
    'geofence::url': Type.String({ description: 'Geofence Server URL' }),
    'geofence::password': Type.String({ description: 'Geofence Server Password' }),
    'retention::enabled': Type.Boolean({ description: 'Enable scheduled retention processing' }),
    'retention::connection-feature::enabled': Type.Boolean({ description: 'Enable retention processing for connection features' }),
    'retention::chat::enabled': Type.Boolean({ description: 'Enable retention processing for chat messages' }),
    'retention::chat::days': Type.Integer({ description: 'Number of days to retain chat messages', minimum: 1 }),
    'retention::import::enabled': Type.Boolean({ description: 'Enable retention processing for imports' }),
    'retention::import::days': Type.Integer({ description: 'Number of days to retain imports', minimum: 1 }),
    'retention::feature::enabled': Type.Boolean({ description: 'Enable retention processing for recently deleted features' }),
    'retention::feature::days': Type.Integer({ description: 'Number of days to retain recently deleted features', minimum: 1 }),
    'retention::event::enabled': Type.Boolean({ description: 'Enable retention processing for closed Core Events' }),
    'retention::event::days': Type.Integer({ description: 'Number of days to retain a Core Event after it is closed', minimum: 1 }),
    'notification::enabled': Type.Boolean({ description: 'Enable notification delivery' }),
    'notification::email::enabled': Type.Boolean({ description: 'Enable email notifications' }),
    'notification::email::service': Type.String({ description: 'Email notification delivery service', enum: ['aws'] }),
    'notification::sms::enabled': Type.Boolean({ description: 'Enable SMS notifications' }),
    'notification::sms::service': Type.String({ description: 'SMS notification delivery service', enum: ['aws'] }),
    'notification::push::enabled': Type.Boolean({ description: 'Enable push notifications' }),
    'notification::push::service': Type.String({ description: 'Push notification delivery service', enum: ['firebase'] }),
    'notification::push::firebase::project_id': Type.String({ description: 'Firebase service account project ID' }),
    'notification::push::firebase::client_email': Type.String({ description: 'Firebase service account client email' }),
    'notification::push::firebase::private_key': Type.String({ description: 'Firebase service account private key' }),
    'search::agol::enabled': Type.Boolean({ description: 'Enable ArcGIS Online Search Provider' }),
    'search::agol::auth_method': Type.String({ description: 'AGOL Search Auth Type', enum: ['oauth2', 'legacy'] }),
    'search::agol::token': Type.String({ description: 'AGOL Search API Key' }),
    'search::agol::client_id': Type.String({ description: 'AGOL Search OAuth2 Client ID' }),
    'search::agol::client_secret': Type.String({ description: 'AGOL Search OAuth2 Client Secret' }),
    'routing::agol::enabled': Type.Boolean({ description: 'Enable ArcGIS Online Routing Provider' }),
    'routing::agol::auth_method': Type.String({ description: 'AGOL Routing Auth Type', enum: ['oauth2', 'legacy'] }),
    'routing::agol::token': Type.String({ description: 'AGOL Routing API Key' }),
    'routing::agol::client_id': Type.String({ description: 'AGOL Routing OAuth2 Client ID' }),
    'routing::agol::client_secret': Type.String({ description: 'AGOL Routing OAuth2 Client Secret' }),
    'osm::enabled': Type.Boolean({ description: 'Enable OpenStreetMap (Photon) Search Provider' }),
    'osm::url': Type.String({ description: 'Photon Base URL' }),
    'media::url': Type.String({ description: 'Base URL for Media Service' }),
    'media::proxy::allow': Type.Array(Type.String({ description: 'Trusted video proxy source hostname or origin (scheme + host + optional port) that is added to the SSRF allow-list' })),
    'coturn::url': Type.String({ description: 'COTURN Server URL' }),
    'coturn::secret': Type.String({ description: 'COTURN Server Secret' }),
    'map::center': Type.String({ description: 'Map Center Coordinates (lng,lat)' }),
    'map::pitch': Type.Integer({ description: 'Default Map Pitch Angle', minimum: 0, maximum: 90 }),
    'map::bearing': Type.Integer({ description: 'Default Map Bearing', minimum: 0, maximum: 360 }),
    'map::zoom': Type.Number({ description: 'Default Map Zoom Level', minimum: 0, maximum: 20 }),
    'map::basemap': Type.Union([Type.Null(), Type.Integer()], { description: 'Default Basemap for New Users' }),
    'map::terrain': Type.Union([Type.Null(), Type.Integer()], { description: 'Default Terrain (raster-dem) Basemap for New Users' }),
    'map::basemap::favs': Type.Union([Type.Null(), Type.Array(Type.Object({
        id: Type.Integer({ description: 'Basemap ID' }),
        name: Type.String({ description: 'Basemap Name' }),
        image: Type.String({ description: 'Base64 encoded Preview Image' }),
    }), {
        minItems: 1,
        maxItems: 3,
    })], { description: 'Favourite Basemaps (1-3) shown at the top of the Basemap Menu' }),
    'display::stale': Type.Enum(Profile_Stale),
    'display::distance': Type.Enum(Profile_Distance),
    'display::elevation': Type.Enum(Profile_Elevation),
    'display::area': Type.Enum(Profile_Area),
    'display::speed': Type.Enum(Profile_Speed),
    'display::projection': Type.Enum(Profile_Projection),
    'display::zoom': Type.Enum(Profile_Zoom),
    'display::style': Type.Enum(Profile_Style),
    'display::coordinate': Type.Enum(Profile_Coordinate),
    'display::text': Type.Enum(Profile_Text),
    'display::icon_rotation': Type.Boolean(),
    'display::radiation_dose': Type.Enum(Profile_Radiation_Dose),
    'group::Yellow': Type.String(),
    'group::Cyan': Type.String(),
    'group::Green': Type.String(),
    'group::Red': Type.String(),
    'group::Purple': Type.String(),
    'group::Orange': Type.String(),
    'group::Blue': Type.String(),
    'group::Magenta': Type.String(),
    'group::White': Type.String(),
    'group::Maroon': Type.String(),
    'group::Dark Blue': Type.String(),
    'group::Teal': Type.String(),
    'group::Dark Green': Type.String(),
    'group::Brown': Type.String(),
    'oidc::enabled': Type.Boolean({ description: 'Enable OIDC Authentication' }),
    'oidc::enforced': Type.Boolean({ description: 'Disable Username/Password Login' }),
    'oidc::name': Type.String({ description: 'OIDC Provider Name' }),
    'oidc::discovery': Type.String({ description: 'OIDC Discovery URL' }),
    'oidc::client': Type.String({ description: 'OIDC Client ID' }),
    'oidc::secret': Type.String({ description: 'OIDC Client Secret' }),
    'oidc::redirect': Type.String({ description: 'OIDC App Redirect URL' }),
    'oidc::scopes': Type.String({ description: 'OIDC Scopes' }),
    'oidc::logo': Type.String({ description: 'Base64 encoded PNG for OIDC Logo' }),
    'passkey::enabled': Type.Boolean({ description: 'Enable Passkey Authentication' }),
    'login::token::expiry': Type.Integer({ minimum: 1, description: 'Lifetime of a login token in hours' }),
    'login::refresh::expiry': Type.Integer({ minimum: 1, description: 'Hours of inactivity after which a session expires - each refresh extends the session by this much' }),
    'scim::enabled': Type.Boolean({ description: 'Enable incoming SCIM 2.0 user provisioning at /api/scim/v2' }),
    'scim::token': Type.String({ description: 'Bearer token an Identity Provider must present to the SCIM API' }),
    'scim::agency::enabled': Type.Boolean({ description: 'Map SCIM Groups named <prefix><Agency ID> onto Agency membership' }),
    'scim::agency::prefix': Type.String({ minLength: 1, description: 'displayName prefix that marks a SCIM Group as a CloudTAK Agency' }),
    'scim::group::enabled': Type.Boolean({ description: 'Store SCIM Groups named <prefix><TAK Server Group> and their members' }),
    'scim::group::prefix': Type.String({ minLength: 1, description: 'displayName prefix that marks a SCIM Group as a TAK Server Group' }),
    'provider::url': Type.String(),
    'provider::secret': Type.String(),
    'provider::client': Type.String(),
    'proxy::enabled': Type.Boolean({ description: 'Enable plugin proxy requests to admin-allowed origins' }),
    'proxy::whitelist': Type.Array(Type.Object({
        origin: Type.String({ description: 'Allowed proxy origin (scheme + host + optional port)' }),
        max_response_bytes: Type.Optional(ProxyResponseBytes),
        timeout_ms: Type.Optional(ProxyTimeoutMs),
    }), { description: 'Origins the plugin proxy may reach, each optionally overriding the default limits' }),
    'proxy::max_response_bytes': ProxyResponseBytes,
    'proxy::timeout_ms': ProxyTimeoutMs,
    'login::signup': Type.String({ description: 'URL for Signup Page' }),
    'login::forgot': Type.String({ description: 'URL for Forgot Password Page' }),
    'login::name': Type.String({ description: 'Login Page Title' }),
    'login::username': Type.String({ description: 'Custom Label for Username Field' }),
    'login::brand::enabled': Type.String({ description: 'Enable Custom Branding on Login Page', enum: ['default', 'enabled', 'disabled'] }),
    'login::brand::logo': Type.String({ description: 'Show or Hide the CloudTAK Branding' }),
    'login::background::enabled': Type.Boolean({ description: 'Enable or Disable Custom Background on Login Page' }),
    'login::background::color': Type.String({ description: 'Hex Color Code for Login Background' }),
    'login::logo': Type.String({ description: 'Base64 encoded PNG for Logo' }),
    'external::applications': Type.Array(Type.Object({
        name: Type.String({ description: 'Application Name' }),
        icon: Type.String({ description: 'Base64 encoded icon' }),
        url: Type.String({ description: 'Application URL' }),
    }), { description: 'External application links' }),
    'core::event::types': Type.Array(Type.Object({
        name: Type.String({ description: 'Preconfigured Event Type Name' }),
        type: Type.String({ description: 'MIL-STD-2525E Symbol ID' }),
        icon: Type.Optional(Type.String({ description: 'Base64 encoded custom icon' })),
    }), { description: 'Preconfigured Core Event Types' }),
});

export type FullConfigType = Static<typeof FullConfig>;
