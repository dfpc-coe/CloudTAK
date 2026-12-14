import Err from '@openaddresses/batch-error';
import { Static, TSchema, TUnknown } from '@sinclair/typebox';
import { TypeCompiler } from '@sinclair/typebox/compiler';

export class toEnum {
    static fromString<T extends TSchema>(type: T, str: string): Static<T>;

    static fromString<T extends TSchema = TUnknown>(type: T, str: string): Static<T> {
        const typeChecker = TypeCompiler.Compile(type);
        const result = typeChecker.Check(str);

        if (result) return str;

        const errors = typeChecker.Errors(str);
        const firstError = errors.First();

        throw new Err(500, null, `Internal Validation Error: ${JSON.stringify(firstError)}`);
    }
}

export enum WebSocket_Event {
    MAP = 'map',
    VIDEO = 'video',
    BOARD = 'board',
}

export enum Import_Status {
    EMPTY = 'Empty',
    PENDING = 'Pending',
    RUNNING = 'Running',
    SUCCESS = 'Success',
    FAIL = 'Fail',
}

export enum CoreEvent_Priority {
    NONE = 'none',
    LOW = 'low',
    MEDIUM = 'medium',
    HIGH = 'high',
    CRITICAL = 'critical',
}

export enum CoreEventEffect_Status {
    TASKED = 'tasked',
    ACTIVE = 'active',
    COMPLETE = 'complete',
    CANCELLED = 'cancelled',
}

export enum CoreEntityTimeline_Type {
    COMMENT = 'comment',
    STATUS = 'status',
    UNIT = 'unit',
    LOCATION = 'location',
    ATTACHMENT = 'attachment',
    EXTERNAL = 'external',
}

export enum CoreEventBoardColumn_Type {
    NOMINATED = 'nominated',
    CUSTOM = 'custom',
}

export enum AllBoolean {
    TRUE = 'true',
    FALSE = 'false',
    ALL = 'all',
}

export function AllBooleanCast(allBoolean: AllBoolean): boolean | null {
    return allBoolean === AllBoolean.TRUE
        ? true
        : allBoolean === AllBoolean.FALSE ? false : null;
}

export enum Search_Type {
    ADDRESS = 'address',
    STREET = 'street',
    POI = 'poi',
    TRAILHEAD = 'trailhead',
    PARKING = 'parking',
    HOSPITAL = 'hospital',
    POLICE = 'police',
    PARK = 'park',
    PEAK = 'peak',
    LOCALITY = 'locality',
    REGION = 'region',
    POSTAL = 'postal',
}

export enum ExportFeatureFormat {
    GEOJSON = 'geojson',
    KML = 'kml',
}

export enum Basemap_Protocol {
    ZXY = 'zxy',
    MapServer = 'mapserver',
    ImageServer = 'imageserver',
    FeatureServer = 'featureserver',
    Hosted = 'hosted',
}

export enum Basemap_FeatureAction {
    QUERY = 'query',
    FETCH = 'fetch',
    CREATE = 'create',
    UPDATE = 'update',
    DELETE = 'delete',
}

export enum BasemapTerrain_Encoding {
    MAPBOX = 'mapbox',
    TERRARIUM = 'terrarium',
}

export enum BasicGeometryType {
    POINT = 'Point',
    LINESTRING = 'LineString',
    POLYGON = 'Polygon',
}

export enum VideoLease_SourceType {
    UNKNOWN = 'unknown',
    FIXED = 'fixed',
    VEHICLE = 'vehicle',
    SCREENSHARE = 'screenshare',
    PERSONAL = 'personal',
    ROTOR = 'rotor',
    FIXEDWING = 'fixedwing',
    UAS_ROTOR = 'uas-rotor',
    UAS_FIXEDWING = 'uas-fixedwing',
}

export enum ProfilePaging_Type {
    SMS = 'sms',
    EMAIL = 'email',
}

// Delivery status of an outgoing chat message; only moves forward. Client-only pre-server `sending` state is intentionally absent.
export enum ChatMessageStatus {
    SENT = 'sent',
    PENDING = 'pending',
    FAILED = 'failed',
    DELIVERED = 'delivered',
    READ = 'read',
}

export enum ChatroomType {
    DIRECT = 'direct',
    GROUP = 'group',
    BROADCAST = 'broadcast',
}

export enum ScimGroupDirection {
    IN = 'IN',
    OUT = 'OUT',
    BOTH = 'BOTH',
}

// Which members of a Channel are Contacts - those that can read it, write to it, or either
export enum ContactDirection {
    READ = 'read',
    WRITE = 'write',
    ANY = 'any',
}

export enum ChatMemberRole {
    OWNER = 'owner',
    MEMBER = 'member',
}

export enum Profile_Zoom {
    ALWAYS = 'always',
    CONDITIONAL = 'conditional',
    NEVER = 'never',
}

export enum Profile_Style {
    SYSTEM_DEFAULT = 'System Default',
    LIGHT = 'Light',
    DARK = 'Dark',
}

export enum Profile_Menu_Visibility {
    FULL = 'full',
    PARTIAL = 'partial',
    HIDDEN = 'hidden',
}

export enum Profile_Projection {
    MERCATOR = 'mercator',
    GLOBE = 'globe',
}

export enum Profile_Coordinate {
    DD = 'dd',
    DM = 'dm',
    DMS = 'dms',
    MGRS = 'mgrs',
    UTM = 'utm',
    BNG = 'bng',
}

export enum Basemap_Format {
    PNG = 'png',
    WEBP = 'webp',
    JPEG = 'jpeg',
    MVT = 'mvt',
}

export enum Basemap_Scheme {
    XYZ = 'xyz',
}

export enum Basemap_Type {
    RASTER = 'raster',
    TERRAIN = 'raster-dem',
    VECTOR = 'vector',
}

export enum LayerMapping_Destination {
    COREFEATURE = 'CoreFeature',
    COREEVENT = 'CoreEvent',
    COREDEVICE = 'CoreDevice',
}

export enum Layer_Priority {
    HIGH = 'high',
    LOW = 'low',
    OFF = 'off',
}

export enum Profile_Text {
    Small = 'Small',
    Medium = 'Medium',
    Large = 'Large',
}

export enum Profile_Stale {
    Immediate = 'Immediate',
    TenMinutes = '10 Minutes',
    ThirtyMinutes = '30 Minutes',
    OneHour = '1 Hour',
    Never = 'Never',
}

export enum Profile_Speed {
    MS = 'm/s',
    KMH = 'km/h',
    MPH = 'mi/h',
}

export enum Profile_Distance {
    METER = 'meter',
    KILOMETER = 'kilometer',
    MILE = 'mile',
}

export enum Profile_Elevation {
    METER = 'meter',
    FEET = 'feet',
}

export enum Profile_Area {
    SQUARE_METER = 'square meter',
    SQUARE_FEET = 'square feet',
    ACRE = 'acre',
    HECTARE = 'hectare',
}

export enum Profile_Radiation_Dose {
    SIEVERTS = 'sieverts',
    REMS = 'rems',
}

export enum Profile_Wake_Lock {
    DEFAULT = 'Default',
    CHARGING = 'Charging',
    ALWAYS = 'Always On',
}
