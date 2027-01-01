import { sql } from 'drizzle-orm';
import { primaryKey } from 'drizzle-orm/pg-core';
import { Static } from '@sinclair/typebox';
import type { ProfileVideoPosition, ChatroomExternalMetadata, ChatMessageMetadata } from './types.js';
import type { StyleContainer } from './style.js';
import { CoreEntityLink, CoreEntityStyle, CoreEventMission } from './types.js';
import type { FilterContainer } from './filter.js';
import type { PaletteFeatureStyle } from '../stateless/lib/palette.js';
import { Polygon, Point } from 'geojson';
import type { Feature } from '@tak-ps/node-cot';
import { geometry, GeometryType, jsonb } from '@openaddresses/batch-generic';
import { ConnectionAuth } from './connection-config.js';
import { Layer_Config } from './models/Layer.js';
import {
    Layer_Priority,
    Import_Status,
    BasemapTerrain_Encoding,
    ProfilePaging_Type,
    Basemap_Type, Basemap_Format, Basemap_Scheme, VideoLease_SourceType, BasicGeometryType, Basemap_Protocol,
    ChatMessageStatus, ChatroomType, ChatMemberRole, CoreEvent_Priority, CoreEventBoardColumn_Type, CoreEventEffect_Status,
    CoreEntityTimeline_Type, LayerMapping_Destination,
    ChannelDirection,
} from './enums.js';
import { bigint, boolean, uuid, numeric, integer, doublePrecision, timestamp, pgTable, serial, varchar, text, unique, index, uniqueIndex, check } from 'drizzle-orm/pg-core';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/** Internal Tables for Postgis for use with drizzle-kit push:pg */
export const SpatialRefSys = pgTable('spatial_ref_sys', {
    srid: integer().primaryKey(),
    auth_name: varchar({ length: 256 }),
    auth_srid: integer(),
    srtext: varchar({ length: 2048 }),
    proj4text: varchar({ length: 2048 }),
});

export const CoreEntity = pgTable('core_entity', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    kind: text().$type<LayerMapping_Destination>().notNull().default(LayerMapping_Destination.COREEVENT),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().references(() => Profile.username),
    connection: integer().references(() => Connection.id, { onDelete: 'set null' }),
    type: text().notNull(), // MIL-STD-2525E Symbol ID
    name: text().notNull(),
    editable: boolean().notNull().default(true), // Can users other than the creator edit the Event
    remarks: text().notNull().default(''),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    links: jsonb().$type<Array<Static<typeof CoreEntityLink>>>().notNull().default([]),
    style: jsonb().$type<Static<typeof CoreEntityStyle>>().notNull().default({}),
    geometry: geometry({ type: GeometryType.Point, srid: 4326 }).$type<Point>(), // Required for Events - a Device may be unlocated
    stale: integer(), // Seconds after its last update the Entity stops being broadcast - NULL never expires
});

/**
 * IDs of a CoreEntity in external systems - one value per system
 *
 * connection & kind are copied from the Entity so a value is unique per system
 * within the Connection & kind that created the Entity, which is what Layer
 * submissions UPSERT on
 */
export const CoreEntityExternal = pgTable('core_entity_external', {
    entity: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    connection: integer().references(() => Connection.id, { onDelete: 'set null' }),
    kind: text().$type<LayerMapping_Destination>().notNull(),
    system: text().notNull(), // ie: active911, caltopo, cad
    value: text().notNull(),
}, (table) => {
    return {
        pk: primaryKey({ columns: [table.entity, table.system] }),
        value_idx: uniqueIndex('core_entity_external_connection_kind_system_value_idx').on(table.connection, table.kind, table.system, table.value),
    };
});

/** Event specific columns of a CoreEntity of kind CoreEvent - shares the Entity's primary key */
export const CoreEntityEvent = pgTable('core_entity_event', {
    id: uuid().primaryKey().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    started: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    ended: timestamp({ withTimezone: true, mode: 'string' }), // A future time keeps the Event active until then
    priority: text().$type<CoreEvent_Priority>().notNull().default(CoreEvent_Priority.NONE),
    location: text().notNull().default(''), // Human readable location - ie: an address
    missions: jsonb().$type<Array<Static<typeof CoreEventMission>>>().notNull().default([]), // TAK Server Missions associated with the Event
});

/**
 * Device specific columns of a CoreEntity of kind CoreDevice - shares the Entity's primary key
 *
 * A durable physical asset (sensor, drone, vehicle, radio, etc.) tracked independently
 * of any single Core Event. Device identity fields (manufacturer, model, serial, etc.)
 * are modelled on the CBRN (RadCoT/ChemCoT) sensor_data attributes but are intentionally
 * generic so a device from any manufacturer can be described
 */
export const CoreEntityDevice = pgTable('core_entity_device', {
    id: uuid().primaryKey().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    manufacturer: text().notNull().default(''), // ie: Ortec, Nucsafe, DJI
    model: text().notNull().default(''), // ie: Micro Detective, IdentiFINDER 2
    serial: text().notNull().default(''), // Manufacturer assigned Serial Number
    firmware: text().notNull().default(''), // Firmware/Software revision reported by the Device
    status: text().notNull().default(''), // General Device health status - ie: Full, Reduced, Unknown
    battery: doublePrecision(), // Battery level as a percentage (0-100) at last report
    simulated: boolean().notNull().default(false), // Is the Device a simulated data source
});

export const CoreEntityChannel = pgTable('core_entity_channel', {
    entity: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    channel: bigint({ mode: 'bigint' }).notNull(),
}, table => ({
    pk: primaryKey({
        columns: [table.entity, table.channel],
    }),
}));

/** A KanBan Board of Core Events - each Board belongs to a single TAK Channel */
export const CoreEventBoard = pgTable('core_entity_board', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    channel: bigint({ mode: 'bigint' }).notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
}, (table) => {
    return {
        channel_idx: index('core_entity_board_channel_idx').on(table.channel),
    };
});

/** KanBan style columns of a single Board */
export const CoreEventBoardColumn = pgTable('core_entity_board_column', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    board: uuid().notNull().references(() => CoreEventBoard.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    description: text().notNull().default(''),
    color: text().notNull().default(''), // Hex colour the Column is rendered with - ie: #ff0000
    type: text().$type<CoreEventBoardColumn_Type>().notNull().default(CoreEventBoardColumn_Type.CUSTOM),
    position: integer().notNull().default(0),
}, (table) => {
    return {
        board_idx: index('core_entity_board_column_board_idx').on(table.board),
    };
});

/** Placement of a Core Event in a Column - an Event can only sit in one Column per Board */
export const CoreEventBoardEvent = pgTable('core_entity_board_event', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    board: uuid().notNull().references(() => CoreEventBoard.id, { onDelete: 'cascade' }),
    column: uuid().notNull().references(() => CoreEventBoardColumn.id, { onDelete: 'cascade' }),
    event: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
}, table => ({
    board_event_idx: unique().on(table.board, table.event),
    event_idx: index('core_entity_board_event_event_idx').on(table.event),
}));

/** A person assigned to manage a Core Event in some capacity - ie: IC, JAG */
export const CoreEventAssignment = pgTable('core_entity_assignment', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    event: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    uid: text().references(() => Profile.username, { onDelete: 'set null' }), // Set when the person has a Profile
    parent: uuid().references((): AnyPgColumn => CoreEventAssignment.id, { onDelete: 'set null' }), // Assignment the person reports to
    name: text().notNull(),
    role: text().notNull().default(''),
    remarks: text().notNull().default(''),
}, (table) => {
    return {
        event_uid_idx: uniqueIndex('core_entity_assignment_event_uid_idx').on(table.event, table.uid).where(sql`uid IS NOT NULL`),
    };
});

/** A dated entry on a Core Entity - a comment, a CAD unit status, a location fix, etc. */
export const CoreEntityTimeline = pgTable('core_entity_timeline', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    occurred: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`), // When the entry happened at its source
    entity: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    type: text().$type<CoreEntityTimeline_Type>().notNull().default(CoreEntityTimeline_Type.COMMENT),
    username: text().references(() => Profile.username, { onDelete: 'set null' }), // Set when the author has a Profile
    connection: integer().references(() => Connection.id, { onDelete: 'set null' }), // Set when written by a Connection or Layer token
    layer: integer().references(() => Layer.id, { onDelete: 'set null' }), // Set when written by a Layer token
    author: text().notNull().default(''), // Display name - a dispatcher, a unit, an ETL
    body: text().notNull().default(''),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}), // Type specific payload - ie: unit & status
    external_id: text(), // ID of the entry in the source system for dedup
}, (table) => {
    return {
        entity_occurred_idx: index('core_entity_timeline_entity_occurred_idx').on(table.entity, table.occurred),
        external_idx: uniqueIndex('core_entity_timeline_entity_external_id_idx').on(table.entity, table.external_id).where(sql`external_id IS NOT NULL`),
    };
});

/** Metadata of a file - its bytes are stored on S3 at blob/<id> */
export const CoreBlob = pgTable('core_blob', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().references(() => Profile.username, { onDelete: 'set null' }), // Set when uploaded by a user
    connection: integer().references(() => Connection.id, { onDelete: 'set null' }), // Set when uploaded by a Connection or Layer token
    layer: integer().references(() => Layer.id, { onDelete: 'set null' }), // Set when uploaded by a Layer token
    name: text().notNull(),
    mime: text().notNull(),
    size: bigint({ mode: 'number' }).notNull(), // Bytes
    hash: text().notNull(), // SHA-256
    remarks: text().notNull().default(''),
    captured: timestamp({ withTimezone: true, mode: 'string' }), // When the content was recorded - ie: a photo was taken
    geometry: geometry({ type: GeometryType.Point, srid: 4326 }).$type<Point>(), // Where the content was recorded
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}),
});

/** Links a Blob to a Core Entity - a Blob without a link is removed by the blob retention task */
export const CoreEntityBlob = pgTable('core_entity_blob', {
    entity: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    blob: uuid().notNull().references(() => CoreBlob.id, { onDelete: 'cascade' }),
}, table => ({
    pk: primaryKey({
        columns: [table.entity, table.blob],
    }),
    blob_idx: index('core_entity_blob_blob_idx').on(table.blob),
}));

/** A Device acting on a Core Event - ie: navigate to, loiter around */
export const CoreEventEffect = pgTable('core_entity_effect', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    started: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    ended: timestamp({ withTimezone: true, mode: 'string' }),
    event: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    device: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    action: text().notNull(),
    status: text().$type<CoreEventEffect_Status>().notNull().default(CoreEventEffect_Status.TASKED),
    metadata: jsonb().$type<Record<string, unknown>>().notNull().default({}), // Action specific parameters - ie: loiter radius
});

/** A user defined Form - schema holds the JSON Schema the Form input is generated & validated from */
export const CoreForm = pgTable('core_form', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().references(() => Profile.username), // Author of the Form
    name: text().notNull(),
    description: text().notNull().default(''),
    schema: jsonb().$type<Record<string, unknown>>().notNull(),
});

export const CoreFormChannel = pgTable('core_form_channel', {
    form: uuid().notNull().references(() => CoreForm.id, { onDelete: 'cascade' }),
    channel: bigint({ mode: 'bigint' }).notNull(),
}, table => ({
    pk: primaryKey({
        columns: [table.form, table.channel],
    }),
}));

/** Forms attached to a KanBan Board Column - a Form can be attached to a Column once */
export const CoreFormColumn = pgTable('core_form_column', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    form: uuid().notNull().references(() => CoreForm.id, { onDelete: 'cascade' }),
    column: uuid().notNull().references(() => CoreEventBoardColumn.id, { onDelete: 'cascade' }),
    required: boolean().notNull().default(false), // Must the Form be completed for Events in the Column
}, table => ({
    column_form_idx: unique().on(table.column, table.form),
}));

/** A submitted response to a Core Form - response holds the data validated against the Form's schema */
export const CoreFormResponse = pgTable('core_form_response', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    form: uuid().notNull().references(() => CoreForm.id, { onDelete: 'cascade' }),
    username: text().references(() => Profile.username), // User that submitted the Response
    response: jsonb().$type<Record<string, unknown>>().notNull().default({}),
}, (table) => {
    return {
        form_idx: index('core_form_response_form_idx').on(table.form),
    };
});

/** Links a Core Event to a given Form Response */
export const CoreEventResponse = pgTable('core_entity_response', {
    event: uuid().notNull().references(() => CoreEntity.id, { onDelete: 'cascade' }),
    response: uuid().notNull().references(() => CoreFormResponse.id, { onDelete: 'cascade' }),
}, table => ({
    pk: primaryKey({
        columns: [table.event, table.response],
    }),
}));

export const PaletteFeature = pgTable('palette_feature', {
    uuid: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    name: text().notNull(),
    template: uuid().notNull().references(() => MissionTemplate.id),
    type: text().$type<BasicGeometryType>().notNull(),
    style: jsonb().$type<Static<typeof PaletteFeatureStyle>>().notNull().default({}),
});

export const MissionTemplate = pgTable('mission_template', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    name: text().notNull(),
    icon: text().notNull().default(''),
    keywords: text(),
    description: text().notNull().default(''),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
});

export const MissionTemplateLog = pgTable('mission_template_log', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    name: text().notNull(),
    icon: text(),
    keywords: text(),
    description: text().notNull().default(''),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    template: uuid().notNull().references(() => MissionTemplate.id),

    schema: jsonb().notNull(),
});

/** ==== END ==== */

export const Profile = pgTable('profile', {
    // Immutable identity of the Profile - the username can be changed by an Identity Provider
    uuid: uuid().notNull().unique().default(sql`gen_random_uuid()`),
    // ID of the user in the Identity Provider that provisioned them (SCIM externalId)
    external_id: text().unique(),
    // Subject of the user at the OIDC Identity Provider, bound on their first SSO login
    oidc_sub: text().unique(),
    id: integer(),
    name: text().default('Unknown'),
    username: text().primaryKey(),
    last_login: timestamp({ withTimezone: true, mode: 'string' }).default(sql`Now()`),
    auth: jsonb().$type<Static<typeof ConnectionAuth>>(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    system_admin: boolean().notNull().default(false),
    agency_admin: jsonb().notNull().$type<Array<number>>().default([]),
    disabled: boolean().notNull().default(false),
}, () => ({
    username_canonical: check('profile_username_canonical', sql`username = lower(btrim(username))`),
}));

/** Agencies a user is a member of - grants no access, unlike Profile.agency_admin */
export const ProfileAgency = pgTable('profile_agency', {
    username: text().notNull().references(() => Profile.username, { onDelete: 'cascade', onUpdate: 'cascade' }),
    agency: integer().notNull(),
}, (table) => ({
    pk: primaryKey({
        columns: [table.username, table.agency],
    }),
    agency_idx: index('profile_agency_agency_idx').on(table.agency),
}));

/**
 * TAK Server Groups - provisioned by an Identity Provider as SCIM Groups, or
 * synced from the TAK Server via the Admin Certificate while they are not
 */
export const ScimGroup = pgTable('scim_group', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    display_name: text().notNull().unique(),
    external_id: text().unique(),
    // TAK Server Group the SCIM Group maps to
    name: text().notNull(),
    direction: text().$type<ChannelDirection>().notNull().default(ChannelDirection.BOTH),
    // Provisioned by an Identity Provider rather than mirrored from the TAK Server
    provisioned: boolean().notNull().default(false),
    // Synced from the TAK Server - a null bitpos is a Group the TAK Server does not have
    bitpos: integer(),
    type: text().notNull().default(''),
    description: text().notNull().default(''),
}, (table) => ({
    name_idx: index('scim_group_name_idx').on(table.name),
    bitpos_idx: index('scim_group_bitpos_idx').on(table.bitpos),
}));

export const ScimGroupMember = pgTable('scim_group_member', {
    group: uuid().notNull().references(() => ScimGroup.id, { onDelete: 'cascade' }),
    username: text().notNull().references(() => Profile.username, { onDelete: 'cascade', onUpdate: 'cascade' }),
}, (table) => ({
    pk: primaryKey({
        columns: [table.group, table.username],
    }),
    username_idx: index('scim_group_member_username_idx').on(table.username),
}));

export const ProfileSetting = pgTable('profile_settings',
    {
        username: text().notNull().references(() => Profile.username),
        updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
        key: text().notNull(),
        value: text().notNull().default(''),
    },
    table => ({
        pk: primaryKey({
            columns: [table.username, table.key],
        }),
    }),
);

export const ProfileFile = pgTable('profile_files', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().notNull().references(() => Profile.username),
    parent: uuid().references((): AnyPgColumn => ProfileFile.id, { onDelete: 'cascade' }),
    path: text().notNull().default('/'),
    name: text().notNull(),
    iconset: text().references(() => Iconset.uid),
    size: integer().notNull(),
    artifacts: jsonb().$type<Array<{
        ext: string;
        size: number;
    }>>().notNull().default([]),
}, (table) => {
    return {
        username_created_idx: index('profile_files_username_created_idx').on(table.username, table.created),
        parent_idx: index('profile_files_parent_idx').on(table.parent),
        iconset_idx: index('profile_files_iconset_idx').on(table.iconset),
    };
});

export const ProfileFileChannel = pgTable('profile_file_channel', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    file: uuid().notNull().references(() => ProfileFile.id, { onDelete: 'cascade' }),
    channel: bigint({ mode: 'bigint' }).notNull(),
}, table => ({
    file_channel_idx: unique().on(table.file, table.channel),
}));

export const Chatroom = pgTable('chatroom', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    type: text().$type<ChatroomType>().notNull(),
    name: text().notNull().default(''),

    // Natural key of rooms that exist once per pair or per user - direct:<uid>|<uid>, broadcast:<username>
    key: text().unique(),
});

export const ChatroomExternal = pgTable('chatroom_external', {
    id: serial().primaryKey(),
    chatroom: uuid().notNull().references(() => Chatroom.id, { onDelete: 'cascade' }),
    system: text().notNull(),
    external_id: text().notNull(),
    metadata: jsonb().$type<ChatroomExternalMetadata>().notNull().default({}),
}, (table) => ({
    system_external_idx: unique('chatroom_external_system_external_id_idx').on(table.system, table.external_id),
    chatroom_idx: index('chatroom_external_chatroom_idx').on(table.chatroom),
}));

export const ChatroomMember = pgTable('chatroom_member', {
    id: serial().primaryKey(),
    chatroom: uuid().notNull().references(() => Chatroom.id, { onDelete: 'cascade' }),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    // UID the member is known by on the TAK network
    uid: text().notNull(),
    callsign: text().notNull(),

    // Set when the member is a user of this CloudTAK Server
    username: text().references(() => Profile.username, { onDelete: 'cascade' }),

    role: text().$type<ChatMemberRole>().notNull().default(ChatMemberRole.MEMBER),

    // Messages before this are not visible to the member
    joined: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    last_read: timestamp({ withTimezone: true, mode: 'string' }),
    muted: boolean().notNull().default(false),
}, (table) => ({
    chatroom_uid_idx: unique('chatroom_member_chatroom_uid_idx').on(table.chatroom, table.uid),
    username_idx: index('chatroom_member_username_idx').on(table.username),
}));

export const ChatMessage = pgTable('chat_message', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    chatroom: uuid().notNull().references(() => Chatroom.id, { onDelete: 'cascade' }),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    sender_uid: text().notNull(),
    sender_callsign: text().notNull(),

    body: text().notNull(),
    reply_to: uuid().references((): AnyPgColumn => ChatMessage.id, { onDelete: 'set null' }),
    metadata: jsonb().$type<ChatMessageMetadata>().notNull().default({}),

    edited: timestamp({ withTimezone: true, mode: 'string' }),
    deleted: timestamp({ withTimezone: true, mode: 'string' }),

    // Furthest delivery state reached by any recipient: sent, pending, failed, delivered, read
    status: text().$type<ChatMessageStatus>(),
}, (table) => ({
    chatroom_created_idx: index('chat_message_chatroom_created_idx').on(table.chatroom, table.created),
}));

export const ChatMessageExternal = pgTable('chat_message_external', {
    id: serial().primaryKey(),
    message: uuid().notNull().references(() => ChatMessage.id, { onDelete: 'cascade' }),
    chatroom: uuid().notNull().references(() => Chatroom.id, { onDelete: 'cascade' }),
    system: text().notNull(),
    external_id: text().notNull(),
}, (table) => ({
    chatroom_system_external_idx: unique('chat_message_external_chatroom_system_external_id_idx').on(table.chatroom, table.system, table.external_id),
    message_idx: index('chat_message_external_message_idx').on(table.message),
}));

export const ChatMessageReceipt = pgTable('chat_message_receipt', {
    message: uuid().notNull().references(() => ChatMessage.id, { onDelete: 'cascade' }),
    uid: text().notNull(),
    delivered: timestamp({ withTimezone: true, mode: 'string' }),
    read: timestamp({ withTimezone: true, mode: 'string' }),
}, (table) => ({
    pk: primaryKey({ columns: [table.message, table.uid] }),
}));

export const ChatReaction = pgTable('chat_reaction', {
    message: uuid().notNull().references(() => ChatMessage.id, { onDelete: 'cascade' }),
    uid: text().notNull(),
    emoji: text().notNull(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
}, (table) => ({
    pk: primaryKey({ columns: [table.message, table.uid, table.emoji] }),
}));

export const VideoLease = pgTable('video_lease', {
    id: serial().primaryKey(),
    name: text().notNull(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    username: text().references(() => Profile.username),
    connection: integer().references(() => Connection.id),
    layer: integer().references(() => Layer.id),

    source_id: text(),
    source_type: text().$type<VideoLease_SourceType>().notNull().default(VideoLease_SourceType.UNKNOWN),
    source_model: text().notNull().default(''),

    // Publish to the TAK Server Video Config API
    publish: boolean().notNull().default(false),
    recording: boolean().notNull().default(false),
    share: boolean().notNull().default(false),

    ephemeral: boolean().notNull().default(false),
    channel: text().default(sql`null`),

    expiration: timestamp({ withTimezone: true, mode: 'string' }).default(sql`Now() + INTERVAL 1 HOUR;`),
    path: text().notNull(),

    stream_user: text(),
    stream_pass: text(),

    read_user: text(),
    read_pass: text(),

    // Optional Proxy Mode
    proxy: text().default(sql`null`),
});

export const ProfileVideo = pgTable('profile_videos', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    lease: integer().notNull().references(() => VideoLease.id),
    username: text().notNull().references(() => Profile.username),

    position: jsonb().$type<Static<typeof ProfileVideoPosition>>().notNull().default({ x: 0, y: 0, w: 4, h: 6 }),
}, (table) => {
    return {
        username_idx: index('profile_videos_username_idx').on(table.username),
    };
});

export const ProfileFeature = pgTable('profile_features', {
    id: text().notNull(),
    path: text().notNull().default('/'),
    deleted: boolean().notNull().default(false),
    username: text().notNull().references(() => Profile.username),
    enabled_geofence: boolean().notNull().default(false),
    properties: jsonb().$type<Static<typeof Feature.Properties>>().notNull().default(sql`'{}'::JSONB`),
    geometry: geometry({ type: GeometryType.GeometryZ, srid: 4326 }).notNull(),
}, (table) => {
    return {
        pk: primaryKey({
            columns: [table.username, table.id],
        }),
        username_idx: index('profile_features_username_idx').on(table.username),
    };
});

export const BasemapSource = pgTable('basemaps_source', {
    uuid: uuid().notNull().default(sql`gen_random_uuid()`),
    name: text().notNull(),
    type: text().notNull(),

    url: text().notNull(),
    auth: jsonb().notNull().default({}),
});

export const Basemap = pgTable('basemaps', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    parent: integer().references((): AnyPgColumn => Basemap.id, { onDelete: 'cascade' }),
    name: text().notNull(),
    url: text().notNull(),

    protocol: text().$type<Basemap_Protocol>().notNull().default(Basemap_Protocol.ZXY),

    bounds: geometry({ type: GeometryType.Polygon, srid: 4326 }).$type<Polygon>(),
    // TileJSON 3.0.0 center: [longitude, latitude, zoom]
    center: doublePrecision().array(),
    minzoom: integer().notNull().default(0),
    maxzoom: integer().notNull().default(16),
    format: text().$type<Basemap_Format>().notNull().default(Basemap_Format.PNG),
    type: text().$type<Basemap_Type>().notNull().default(Basemap_Type.RASTER),

    // Permissions
    username: text().references(() => Profile.username),
    sharing_enabled: boolean().notNull().default(false),
    sharing_token: text(),
    hidden: boolean().notNull().default(false),

    // Display
    tilesize: integer().notNull().default(256),
    attribution: text(),
    collection: text(),
    frequency: integer(),
    scheme: text().$type<Basemap_Scheme>().notNull().default(Basemap_Scheme.XYZ),
    overlay: boolean().notNull().default(false),
    tilejson: text(),
    args: jsonb().$type<Record<string, string | string[]>>().notNull().default({}),
}, (table) => {
    return {
        username_idx: index('basemaps_username_idx').on(table.username),
    };
});

export const BasemapRaster = pgTable('basemaps_raster', {
    id: serial().primaryKey(),
    basemap: integer().notNull().references(() => Basemap.id, { onDelete: 'cascade' }),
}, table => ({
    basemap_idx: unique().on(table.basemap),
}));

export const BasemapVector = pgTable('basemaps_vector', {
    id: serial().primaryKey(),
    basemap: integer().notNull().references(() => Basemap.id, { onDelete: 'cascade' }),

    styles: jsonb().$type<Array<unknown>>().notNull().default([]),
    iconset: text().references(() => Iconset.uid),
    snapping_enabled: boolean().notNull().default(false),
    title: text().notNull().default('callsign'),
    snapping_layer: text(),
}, table => ({
    basemap_idx: unique().on(table.basemap),
}));

export const BasemapTerrain = pgTable('basemaps_terrain', {
    id: serial().primaryKey(),
    basemap: integer().notNull().references(() => Basemap.id, { onDelete: 'cascade' }),
    encoding: text().notNull().$type<BasemapTerrain_Encoding>().default(BasemapTerrain_Encoding.MAPBOX),
}, table => ({
    basemap_idx: unique().on(table.basemap),
}));

export const Errors = pgTable('errors', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().notNull().references(() => Profile.username),
    session_id: uuid().references(() => ProfileSession.id, { onDelete: 'set null' }),
    message: text().notNull(),
    trace: text(),
});

export const Import = pgTable('imports', {
    id: text().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    name: text().notNull(),
    status: text().notNull().default(Import_Status.PENDING),
    error: text(),
    username: text().notNull().references(() => Profile.username),
    source: text().notNull().default('Upload'),
    source_id: text(),
    config: jsonb().notNull().default({}),
});

export const ImportResult = pgTable('import_result', {
    id: serial().primaryKey(),
    import: text().notNull().references(() => Import.id, { onDelete: 'cascade' }),

    name: text().notNull(),
    type: text().notNull(),
    type_id: text().notNull(),
});

export const Integration = pgTable('integrations', {
    id: serial().primaryKey(),
    prefix: text().notNull(),
    favorite: boolean().notNull().default(false),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    name: text().notNull(),
    logo: text(),
    repo: text(),
    readme: text(),
}, t => ({
    unq: unique().on(t.prefix),
}));

export const Iconset = pgTable('iconsets', {
    uid: text().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    version: integer().notNull(),
    name: text().notNull(),

    username: text().references(() => Profile.username),
    username_internal: boolean().notNull().default(false),

    default_group: text(),
    default_friendly: text(),
    default_hostile: text(),
    default_neutral: text(),
    default_unknown: text(),
    skip_resize: boolean().notNull().default(false),

    spritesheet_data: text(),
    spritesheet_json: jsonb(),
}, (table) => {
    return {
        username_idx: index('iconsets_username_idx').on(table.username),
    };
});

export const Icon = pgTable('icons', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    name: text().notNull(),
    format: text().notNull(), // Extension (.png, .svg, etc)

    iconset: text().notNull().references(() => Iconset.uid),
    type2525b: text(),
    data: text().notNull(),
    path: text().notNull(),
});

export const Connection = pgTable('connections', {
    id: serial().primaryKey(),
    readonly: boolean().notNull().default(false),
    agency: integer(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().references(() => Profile.username),
    name: text().notNull().unique(),
    description: text().notNull().default(''),
    enabled: boolean().notNull().default(true),
    features: boolean().notNull().default(false),
    auth: jsonb().$type<Static<typeof ConnectionAuth>>().notNull(),
});

export const ConnectionFeature = pgTable('connection_features', {
    id: text().notNull(),
    path: text().notNull().default('/'),
    layer: integer().references(() => Layer.id),
    enabled_geofence: boolean().notNull().default(false),
    connection: integer().notNull().references(() => Connection.id),
    properties: jsonb().$type<Static<typeof Feature.Properties>>().notNull().default(sql`'{}'::JSONB`),
    geometry: geometry({ type: GeometryType.GeometryZ, srid: 4326 }).notNull(),
}, (table) => {
    return {
        pk: primaryKey({
            columns: [table.connection, table.id],
        }),
        connection_idx: index('connection_features_connection_idx').on(table.connection),
        connection_layer_idx: index('connection_features_connection_layer_idx').on(table.connection, table.layer),
    };
});

export const Data = pgTable('data', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().references(() => Profile.username),
    name: text().notNull(),
    description: text().notNull().default(''),
    mission_sync: boolean().notNull().default(false),
    mission_diff: boolean().notNull().default(false),
    mission_role: text().notNull().default('MISSION_SUBSCRIBER'),
    mission_token: text(),
    mission_guid: text(),
    mission_groups: text().array().notNull().default([]),
    assets: jsonb().$type<Array<string>>().notNull().default(['*']),
    connection: integer().notNull().references(() => Connection.id),
});

export const Layer = pgTable('layers', {
    id: serial().primaryKey(),
    uuid: uuid().notNull().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().references(() => Profile.username),
    name: text().notNull(),
    enabled: boolean().notNull().default(true),
    protected: boolean().notNull().default(false),
    description: text().notNull().default(''),
    priority: text().$type<Layer_Priority>().notNull().default(Layer_Priority.OFF),
    connection: integer().references(() => Connection.id),
    logging: boolean().notNull().default(true),
    task: bigint({ mode: 'number' }).notNull().references(() => Integration.id),
    version: text().notNull(),
    schema: text().notNull().default('1.0'),
    memory: integer().notNull().default(256),
    timeout: integer().notNull().default(120),
    vpc: boolean().notNull().default(false),

    permissions: text().array().notNull().default([]),

    alarm_period: integer().notNull().default(30),
    alarm_evals: integer().notNull().default(5),
    alarm_points: integer().notNull().default(4),
}, t => ({
    unq: unique().on(t.connection, t.name),
}));

export const LayerOutgoing = pgTable('layers_outgoing', {
    layer: integer().primaryKey().references(() => Layer.id),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    filters: jsonb().$type<Static<typeof FilterContainer>>().notNull().default({}),
    subscriptions: text().array().notNull().default([]),

    environment: jsonb().notNull().default({}),
    ephemeral: jsonb().$type<Record<string, unknown>>().notNull().default({}),
});

export const LayerIncoming = pgTable('layers_incoming', {
    layer: integer().primaryKey().references(() => Layer.id),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    cron: text(),
    webhooks: boolean().notNull().default(false),
    email: boolean().notNull().default(false),
    email_senders: text().array().notNull().default([]),

    enabled_styles: boolean().notNull().default(false),
    styles: jsonb().$type<Static<typeof StyleContainer>>().notNull().default({}),
    environment: jsonb().notNull().default({}),
    ephemeral: jsonb().$type<Record<string, unknown>>().notNull().default({}),
    config: jsonb().$type<Static<typeof Layer_Config>>().notNull().default({}),

    // Data Destinations
    data: integer().references(() => Data.id),
});

export const LayerMapping = pgTable('layer_mapping', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),

    layer: integer().notNull().references(() => Layer.id, { onDelete: 'cascade' }),
    schema: text().notNull(),
    name: text().notNull().default(''),
    destination: text().$type<LayerMapping_Destination>().notNull().default(LayerMapping_Destination.COREFEATURE),
    query: text(),
    mapping: jsonb().$type<Record<string, unknown>>().notNull().default({}),
}, (table) => {
    return {
        layer_idx: index('layer_mapping_layer_idx').on(table.layer),
        default_idx: uniqueIndex('layer_mapping_default_idx').on(table.layer, table.schema, table.destination).where(sql`query IS NULL`),
    };
});

export const Setting = pgTable('settings', {
    key: text().primaryKey(),
    value: text().notNull().default(''),
});

export const Server = pgTable('server', {
    id: serial().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    name: text().notNull().default('Default'),
    url: text().notNull(),
    auth: jsonb().$type<{
        cert?: string;
        key?: string;
    }>().notNull().default({}),
    api: text().notNull().default(''),
    webtak: text().notNull().default(''),
    connection: boolean().notNull().default(true),
});

export const ConnectionToken = pgTable('connection_tokens', {
    id: serial().notNull(),
    connection: integer().notNull().references(() => Connection.id),
    name: text().notNull(),
    username: text(),
    permissions: text().array().notNull().default([]),
    token: text().primaryKey(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
});

export const FusionType = pgTable('fusion_type', {
    id: serial().primaryKey(),
    name: text().notNull(),
    schema: jsonb().notNull(),
});

export const ProfileFusionSource = pgTable('profile_fusion', {
    id: serial().primaryKey(),
    username: text().notNull().references(() => Profile.username),
    fusion: integer().notNull().references(() => FusionType.id),
    value: jsonb().$type<Record<string, string>>().notNull().default({}),
});

export const ProfileToken = pgTable('profile_tokens', {
    id: serial().notNull(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    username: text().notNull().references(() => Profile.username),
    name: text().notNull(),
    token: text().primaryKey(),
});

export const ProfileInterest = pgTable('profile_interests', {
    id: serial().primaryKey(),
    name: text().notNull(),
    username: text().notNull().references(() => Profile.username),
    bounds: geometry({ type: GeometryType.Polygon, srid: 4326 }).$type<Polygon>().notNull(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
});

export const ProfilePaging = pgTable('profile_paging', {
    id: serial().primaryKey(),
    username: text().notNull().references(() => Profile.username),
    seed: text().notNull(),
    verified: boolean().notNull().default(false),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    enabled: boolean().notNull().default(false),
    type: text().$type<ProfilePaging_Type>().notNull(),
    value: text().notNull().default(''),
});

export const ProfileSession = pgTable('profile_sessions', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    username: text().notNull().references(() => Profile.username),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    ip: text().notNull(),
    device_type: text().notNull().default('Unknown'),
    browser: text().notNull().default('Unknown'),
    os: text().notNull().default('Unknown'),
    user_agent: text().notNull().default(''),
    refresh_hash: text().unique(),
    refresh_previous_hash: text(),
    refresh_expires: timestamp({ withTimezone: true, mode: 'string' }),
    last_refreshed: timestamp({ withTimezone: true, mode: 'string' }),
    push_token: text().unique(),
});

export const ProfilePasskey = pgTable('profile_passkeys', {
    id: serial().primaryKey(),
    username: text().notNull().references(() => Profile.username),
    credential_id: text().notNull().unique(),
    public_key: text().notNull(),
    counter: integer().notNull().default(0),
    transports: jsonb().$type<string[]>().default([]),
    name: text().notNull().default(''),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    last_used: timestamp({ withTimezone: true, mode: 'string' }),
});

export const ProfilePasskeyChallenge = pgTable('profile_passkey_challenges', {
    key: text().primaryKey(),
    challenge: text().notNull(),
    expires: timestamp({ withTimezone: true, mode: 'string' }).notNull(),
});

export const ProfileOverlay = pgTable('profile_overlays', {
    id: serial().primaryKey(),
    name: text().notNull(),
    active: boolean().notNull().default(false),
    username: text().notNull().references(() => Profile.username),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    pos: integer().notNull().default(5),
    type: text().notNull().default('vector'),
    frequency: integer(),
    iconset: text().references(() => Iconset.uid),
    opacity: numeric().notNull().default('1'),
    visible: boolean().notNull().default(true),
    token: text(),
    styles: jsonb().$type<Array<unknown>>().notNull().default([]),
    mode: text().notNull(),
    mode_id: text(), // Used for Data not for Profile
    parent: integer().references((): AnyPgColumn => ProfileOverlay.id, { onDelete: 'cascade' }),
    url: text().notNull(),
    args: jsonb().$type<Record<string, string | string[]>>().notNull().default({}),
}, t => ({
    unq: unique().on(t.username, t.url),
    parent_idx: index('profile_overlays_parent_idx').on(t.parent),
}));

export const Plugin = pgTable('plugin', {
    id: uuid().primaryKey().default(sql`gen_random_uuid()`),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    name: text().notNull().unique(),
    description: text().notNull().default(''),
    author: text().notNull().default(''),
    license: text().notNull().default(''),
    homepage: text().notNull().default(''),
    logo: text(),
    enabled: boolean().notNull().default(false),
    cloudtak: text(),
    version: text(),
    sha256: text(),
    size: integer(),
    username: text().references(() => Profile.username, { onDelete: 'set null' }),
});

export const PluginSetting = pgTable('plugin_setting', {
    plugin: uuid().notNull().references(() => Plugin.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    created: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    updated: timestamp({ withTimezone: true, mode: 'string' }).notNull().default(sql`Now()`),
    value: jsonb().$type<unknown>().notNull(),
    size: integer().notNull(),
    username: text().references(() => Profile.username, { onDelete: 'set null' }),
}, (table) => ({
    pk: primaryKey({ columns: [table.plugin, table.key] }),
}));
