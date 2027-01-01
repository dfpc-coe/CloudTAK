import type { paths } from '@cloudtak/api-types';
import type { Origin } from './base/cot.ts'
import type { Geometry } from 'geojson';

/*
 * This file exports more human managable types from the
 * automatically generated dervice-types.d.ts file
 */

export type APIError = {
    status: number;
    message: string;
    details?: string;
};

export type APIList<T> = {
    total: number;
    items: Array<T>;
}

// Below are TAK/CloudTAK Specific Data Types

export type COTTypeList = paths["/api/type/cot"]["get"]["responses"]["200"]["content"]["application/json"];
export type COTType = paths["/api/type/cot/{:type}"]["get"]["responses"]["200"]["content"]["application/json"];
export type COT2525EList = paths["/api/type/2525e"]["get"]["responses"]["200"]["content"]["application/json"];
export type COT2525EType = COT2525EList["items"][number];

export type Search = paths["/api/search"]["get"]["responses"]["200"]["content"]["application/json"];
export type SearchProviderStatus = {
    active: boolean;
    default: boolean;
    forward: boolean;
    reverse: boolean;
};
export type RoutingProviderStatus = {
    active: boolean;
    default: boolean;
    modes: number;
};
export type SearchSuggest = paths["/api/search/suggest"]["get"]["responses"]["200"]["content"]["application/json"];
export type SearchForward = paths["/api/search/forward"]["get"]["responses"]["200"]["content"]["application/json"];

export type VideoLease = paths["/api/video/lease/{:lease}"]["get"]["responses"]["200"]["content"]["application/json"];
export type VideoLeaseList = paths["/api/video/lease"]["get"]["responses"]["200"]["content"]["application/json"];
export type VideoLeaseMetadata = paths["/api/video/lease/{:lease}/metadata"]["get"]["responses"]["200"]["content"]["application/json"];
export type VideoLeaseProtocols = paths["/api/video/lease/{:lease}/metadata"]["get"]["responses"]["200"]["content"]["application/json"]["protocols"];
export type VideoLeaseResponse = paths["/api/video/lease/{:lease}"]["get"]["responses"]["200"]["content"]["application/json"]

export type Subscription = paths["/api/marti/subscription/{:clientuid}"]["get"]["responses"]["200"]["content"]["application/json"];

export type Group = paths["/api/marti/group"]["get"]["responses"]["200"]["content"]["application/json"]["data"][0]

// Mirrors the ChannelDirection enum (api/common/enums.ts) - OUT is received from a Channel, IN is sent to it
export type ChannelDirection = 'IN' | 'OUT';

export type GroupChannel = Omit<Group, 'direction'> & {
    direction: ChannelDirection[];
}

export type User = paths["/api/user/{:username}"]["get"]["responses"]["200"]["content"]["application/json"];
export type UserList = paths["/api/user"]["get"]["responses"]["200"]["content"]["application/json"];

export type ErrorReport = paths["/api/error/{:errorid}"]["get"]["responses"]["200"]["content"]["application/json"];
export type ErrorReportList = paths["/api/error"]["get"]["responses"]["200"]["content"]["application/json"];

export type CoreDevice = paths["/api/core/device/{:device}"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreDeviceList = paths["/api/core/device"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntity = paths["/api/core/event/{:event}"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityList = paths["/api/core/event"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityLink = CoreEntity["links"][0];
export type CoreEntityExternalId = NonNullable<paths["/api/core/event/{:event}"]["patch"]["requestBody"]["content"]["application/json"]["external_id"]>;
export type CoreEntityStyle = CoreEntity["style"];
export type CoreEntityMission = CoreEntity["missions"][0];
export type CoreEntityBoardSummary = CoreEntity["boards"][0];
export type CoreEntityBoardColumnSummary = CoreEntityBoardSummary["columns"][0];

export type CoreEntityBoardList = paths["/api/board"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityBoard = CoreEntityBoardList["items"][0];
export type CoreEntityBoardColumnList = paths["/api/board/column"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityBoardColumn = CoreEntityBoardColumnList["items"][0];
export type CoreEntityBoardEventList = paths["/api/board/event"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityBoardEvent = CoreEntityBoardEventList["items"][0];

export type CoreForm = paths["/api/core/form/{:form}"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreFormList = paths["/api/core/form"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreFormColumnList = paths["/api/board/column/{:column}/form"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreFormColumn = CoreFormColumnList["items"][0];
export type CoreFormResponseList = paths["/api/core/form/{:form}/response"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreFormResponse = CoreFormResponseList["items"][0];
export type CoreEntityFormResponseList = paths["/api/core/event/{:event}/response"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityFormResponse = CoreEntityFormResponseList["items"][0];
export type CoreEntityAssignmentList = paths["/api/core/event/{:event}/assignment"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityAssignment = CoreEntityAssignmentList["items"][0];
export type ChannelContactList = paths["/api/contact"]["get"]["responses"]["200"]["content"]["application/json"];
export type ChannelContact = ChannelContactList["items"][0];
/** Editable form of an Assignment - a blank username means no Profile link, a blank parent means the top of the chart */
export type CoreEntityAssignmentInput = { name: string; uid: string; parent: string; role: string; remarks: string };
export type CoreBlobList = paths["/api/core/entity/{:entity}/blob"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreBlob = CoreBlobList["items"][0];
export type CoreEntityTimelineList = paths["/api/core/entity/{:entity}/timeline"]["get"]["responses"]["200"]["content"]["application/json"];
export type CoreEntityTimelineEntry = CoreEntityTimelineList["items"][0];
export type CoreEntityTimelineType = CoreEntityTimelineEntry["type"];

export type Contact = paths["/api/marti/api/contacts/all"]["get"]["responses"]["200"]["content"]["application/json"][0];
export type ContactList = paths["/api/marti/api/contacts/all"]["get"]["responses"]["200"]["content"]["application/json"];

export type Content = paths["/api/marti/package"]["put"]["responses"]["200"]["content"]["application/json"];

export type VideoConnection = paths["/api/marti/video/{:uid}"]["get"]["responses"]["200"]["content"]["application/json"];
export type VideoConnectionFeed = paths["/api/marti/video/{:uid}"]["get"]["responses"]["200"]["content"]["application/json"]["feeds"][0];
export type VideoConnection_Create = paths["/api/marti/video"]["post"]["requestBody"]["content"]["application/json"];
export type VideoConnectionList = paths["/api/marti/video"]["get"]["responses"]["200"]["content"]["application/json"];

export type Mission = paths["/api/marti/missions/{:guid}"]["get"]["responses"]["200"]["content"]["application/json"];
export type Mission_Create = paths["/api/marti/mission"]["post"]["requestBody"]["content"]["application/json"]
export type MissionList = paths["/api/marti/mission"]["get"]["responses"]["200"]["content"]["application/json"];
export type MissionInvite = paths["/api/marti/mission"]["get"]["responses"]["200"]["content"]["application/json"]["invites"][0];

export type MissionRole = paths["/api/marti/missions/{:guid}/role"]["get"]["responses"]["200"]["content"]["application/json"];
export type MissionRoleType = MissionRole["type"];

export type MissionLog = paths["/api/marti/missions/{:guid}/log/{:logid}"]["patch"]["responses"]["200"]["content"]["application/json"]["data"];
export type MissionLogList = paths["/api/marti/missions/{:guid}/log"]["get"]["responses"]["200"]["content"]["application/json"];

export type MissionLayer = paths["/api/marti/missions/{:guid}/layer/{:layerid}"]["get"]["responses"]["200"]["content"]["application/json"]["data"];
export type MissionLayer_Create = paths["/api/marti/missions/{:guid}/layer"]["post"]["requestBody"]["content"]["application/json"];
export type MissionLayer_Update = paths["/api/marti/missions/{:guid}/layer/{:uid}"]["patch"]["requestBody"]["content"]["application/json"];
export type MissionLayerList = paths["/api/marti/missions/{:guid}/layer"]["get"]["responses"]["200"]["content"]["application/json"];

export type MissionChanges = paths["/api/marti/missions/{:guid}/changes"]["get"]["responses"]["200"]["content"]["application/json"];
export type MissionChange = MissionChanges["data"][0];

export type MissionSubscriptions = paths["/api/marti/missions/{:guid}/subscriptions/roles"]["get"]["responses"]["200"]["content"]["application/json"]["data"];

export type Server_Update = paths["/api/server"]["patch"]["requestBody"]["content"]["application/json"]
export type Server = paths["/api/server"]["get"]["responses"]["200"]["content"]["application/json"]

export type Login = paths["/api/login"]["get"]["responses"]["200"]["content"]["application/json"]
export type Login_Create = paths["/api/login"]["post"]["requestBody"]["content"]["application/json"]
export type Login_CreateRes = paths["/api/login"]["post"]["responses"]["200"]["content"]["application/json"]

export type Import = paths["/api/import/{:import}"]["get"]["responses"]["200"]["content"]["application/json"]
export type ImportList = paths["/api/import"]["get"]["responses"]["200"]["content"]["application/json"]

export type Package = paths["/api/marti/package/{:uid}"]["get"]["responses"]["200"]["content"]["application/json"]
export type PackageList = paths["/api/marti/package"]["get"]["responses"]["200"]["content"]["application/json"]

export type ServerAdminVideoList = paths["/api/server/video"]["get"]["responses"]["200"]["content"]["application/json"]

export type Iconset = paths["/api/iconset/{:iconset}"]["get"]["responses"]["200"]["content"]["application/json"]
export type IconsetList = paths["/api/iconset"]["get"]["responses"]["200"]["content"]["application/json"]
export type Icon = paths["/api/iconset/{:iconset}/icon/{:icon}"]["get"]["responses"]["200"]["content"]["application/json"]
export type IconList = paths["/api/icon"]["get"]["responses"]["200"]["content"]["application/json"]

export type AttachmentList = paths["/api/attachment"]["get"]["responses"]["200"]["content"]["application/json"]
export type Attachment = paths["/api/attachment"]["get"]["responses"]["200"]["content"]["application/json"]["items"][0]

export type TileJSON = OverlayTileJSON

export type Basemap = paths["/api/basemap/{:basemapid}"]["patch"]["responses"]["200"]["content"]["application/json"]
export type BasemapList = paths["/api/basemap"]["get"]["responses"]["200"]["content"]["application/json"]

export type PaletteFeature = {
    uuid: string;
    created: string;
    updated: string;
    name: string;
    template: string;
    type: string;
    style: Record<string, unknown>;
}

export type PaletteFeatureList = {
    total: number;
    items: Array<PaletteFeature>;
}

export type Chatroom = paths["/api/chatroom/{:chatroom}"]["get"]["responses"]["200"]["content"]["application/json"]
export type ChatroomList = paths["/api/chatroom"]["get"]["responses"]["200"]["content"]["application/json"]
export type ChatMessageList = paths["/api/chatroom/{:chatroom}/message"]["get"]["responses"]["200"]["content"]["application/json"]
export type ChatMessage = ChatMessageList["items"][0]

/** WebSocket `chatroom:message` & `chatroom:message:update` events */
export type ChatEvent = {
    message: ChatMessage;
    chatroom: {
        id: string;
        type: Chatroom["type"];
        name: string;
        muted: boolean;
    };
}

export type MissionTemplate = paths["/api/template/mission/{:mission}"]["get"]["responses"]["200"]["content"]["application/json"]
export type PluginList = paths["/api/plugin"]["get"]["responses"]["200"]["content"]["application/json"]
export type Plugin = PluginList["items"][0]
export type PluginSettingList = paths["/api/plugin/{:plugin}/settings"]["get"]["responses"]["200"]["content"]["application/json"]
export type MissionTemplateList = paths["/api/template/mission"]["get"]["responses"]["200"]["content"]["application/json"]
export type MissionTemplateLog = paths["/api/template/mission/{:mission}/log/{:log}"]["get"]["responses"]["200"]["content"]["application/json"]
export type MissionTemplateLogList = paths["/api/template/mission/{:mission}/log"]["get"]["responses"]["200"]["content"]["application/json"]

export type Profile = paths["/api/profile"]["get"]["responses"]["200"]["content"]["application/json"]
export type Profile_Update = paths["/api/profile"]["patch"]["requestBody"]["content"]["application/json"]


export type ProfileVideoList = paths["/api/profile/video"]["get"]["responses"]["200"]["content"]["application/json"]
export type ProfileVideo = paths["/api/profile/video/{:id}"]["get"]["responses"]["200"]["content"]["application/json"]

export type ProfileFileList = paths["/api/profile/asset"]["get"]["responses"]["200"]["content"]["application/json"]
export type ProfileFile = ProfileFileList["items"][0];

export type Feature = Omit<paths["/api/profile/feature/{:id}"]["get"]["responses"]["200"]["content"]["application/json"], "geometry"> & {
    origin?: Origin
    properties: {
        'id': string;
        'icon-opacity'?: number;
        'circle-opacity'?: number;

        [index: string]: unknown
    }
    geometry: Geometry
}

export type InputFeature = Omit<paths["/api/profile/feature/{:id}"]["get"]["responses"]["200"]["content"]["application/json"], "geometry"> & {
    origin?: Origin
    properties: {
        'id'?: string;
        'icon-opacity'?: number;
        'circle-opacity'?: number;

        [index: string]: unknown
    }
    geometry: Geometry
}

export type FeaturePropertyCreator = Exclude<Feature["properties"]["creator"], undefined>

export type FeatureCollection = {
    type: string
    features: Array<Feature>
};

export type ProfileOverlay = paths["/api/profile/overlay/{:overlay}"]["get"]["responses"]["200"]["content"]["application/json"]
export type ProfileOverlayList = paths["/api/profile/overlay"]["get"]["responses"]["200"]["content"]["application/json"]
export type ProfileOverlay_Create = paths["/api/profile/overlay"]["post"]["requestBody"]["content"]["application/json"]
export type ProfileOverlay_Update = paths["/api/profile/overlay/{:overlay}"]["patch"]["requestBody"]["content"]["application/json"]
export type OverlayTileJSON = NonNullable<ProfileOverlay["tilejson"]>

export type ProfileTokenList = paths["/api/profile/token"]["get"]["responses"]["200"]["content"]["application/json"]
export type ProfileToken = ProfileTokenList["items"][0]

export type ProfilePagingList = paths["/api/profile/paging"]["get"]["responses"]["200"]["content"]["application/json"]
export type ProfilePaging = ProfilePagingList["items"][0]
export type ProfilePaging_Create = paths["/api/profile/paging"]["post"]["requestBody"]["content"]["application/json"]

export type SearchReverseSun = paths["/api/search/reverse/{:longitude}/{:latitude}/sun"]["get"]["responses"]["200"]["content"]["application/json"]
export type SearchReverseMagnetic = paths["/api/search/reverse/{:longitude}/{:latitude}/magnetic"]["get"]["responses"]["200"]["content"]["application/json"]
export type SearchReverseWeather = paths["/api/search/reverse/{:longitude}/{:latitude}/weather"]["get"]["responses"]["200"]["content"]["application/json"]
export type SearchReverseReverse = paths["/api/search/reverse/{:longitude}/{:latitude}/reverse"]["get"]["responses"]["200"]["content"]["application/json"]
export type SearchReverseElevation = paths["/api/search/reverse/{:longitude}/{:latitude}/elevation"]["get"]["responses"]["200"]["content"]["application/json"]

// Below are CloudTAK ETL Specific Data Types

export type ETLLdapChannel = paths["/api/ldap/channel"]["get"]["responses"]["200"]["content"]["application/json"]["items"][0]
export type ETLLdapChannelList = paths["/api/ldap/channel"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLLdapUser = paths["/api/ldap/user"]["post"]["responses"]["200"]["content"]["application/json"]

export type ETLConnectionList = paths["/api/connection"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLConnection = paths["/api/connection/{:connectionid}"]["get"]["responses"]["200"]["content"]["application/json"]

export type ETLConnectionVideoLeaseList = paths["/api/connection/{:connectionid}/video/lease"]["get"]["responses"]["200"]["content"]["application/json"];

export type ETLConnectionToken = paths["/api/connection/{:connectionid}/token"]["get"]["responses"]["200"]["content"]["application/json"]["items"][0]
export type ETLScopeList = paths["/api/scope"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLConnectionTokenList = paths["/api/connection/{:connectionid}/token"]["get"]["responses"]["200"]["content"]["application/json"]

export type ETLConnectionAssetList = paths["/api/connection/{:connectionid}/asset"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLAgencyList = paths["/api/agency"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLAgency = paths["/api/agency/{:agencyid}"]["get"]["responses"]["200"]["content"]["application/json"]

export type ETLLayer = paths["/api/connection/{:connectionid}/layer/{:layerid}"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLLayerList = paths["/api/connection/{:connectionid}/layer"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLLayerTask = paths["/api/connection/{:connectionid}/layer/{:layerid}/task"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLLayerTaskCapabilities = paths["/api/connection/{:connectionid}/layer/{:layerid}/task/capabilities"]["get"]["responses"]["200"]["content"]["application/json"]
export type ETLLayerIncoming = paths["/api/connection/{:connectionid}/layer/{:layerid}/incoming"]["post"]["responses"]["200"]["content"]["application/json"]
export type ETLLayerOutgoing = paths["/api/connection/{:connectionid}/layer/{:layerid}/outgoing"]["post"]["responses"]["200"]["content"]["application/json"]
export type ETLLayerMapping = paths["/api/connection/{:connectionid}/layer/{:layerid}/incoming/mapping/{:mappingid}"]["get"]["responses"]["200"]["content"]["application/json"]

export type CoreSchemaList = paths["/api/core/schema"]["get"]["responses"]["200"]["content"]["application/json"]
export type CoreSchema = paths["/api/core/schema/{:id}"]["get"]["responses"]["200"]["content"]["application/json"]

export type ETLData = paths["/api/connection/{:connectionid}/data/{:dataid}"]["get"]["responses"]["200"]["content"]["application/json"]

export type VideoService = paths["/api/video/service"]["get"]["responses"]["200"]["content"]["application/json"];

export type InjectorList = paths["/api/server/injector"]["get"]["responses"]["200"]["content"]["application/json"];
export type Injector = paths["/api/server/injector"]["get"]["responses"]["200"]["content"]["application/json"]["items"][0];

export type RepeaterList = paths["/api/server/repeater"]["get"]["responses"]["200"]["content"]["application/json"];
export type Repeater = paths["/api/server/repeater"]["get"]["responses"]["200"]["content"]["application/json"]["items"][0];

// Pattern properties are not yet supported
export type ETLRawTaskList = {
    total: number;
    items: Record<string, string[]>
}

export type ETLTaskVersions = paths["/api/integration/raw/{:prefix}"]["get"]["responses"]["200"]["content"]["application/json"]

export type ETLTaskVersion = paths["/api/integration/raw/{:prefix}/version/{:version}"]["get"]["responses"]["200"]["content"]["application/json"]

export type ETLTaskCapabilities = Exclude<ETLTaskVersion["capabilities"], null>



export type AdminLayerUpdate = {
    id: number;
    name: string;
    task_prefix: string;
    current_version: string;
    latest_version: string | null;
    has_update: boolean;
    has_stack: boolean;
    connection: number | null;
    parent_name: string | null;
}

export type AdminLayerUpdateList = {
    total: number;
    items: AdminLayerUpdate[];
}

export type Config = paths["/api/config"]["get"]["responses"]["200"]["content"]["application/json"];
export type ConfigLogin = paths["/api/config/login"]["get"]["responses"]["200"]["content"]["application/json"]
export type PasskeyList = paths['/api/login/passkey']['get']['responses']['200']['content']['application/json'];
export type Passkey = PasskeyList['items'][0];

