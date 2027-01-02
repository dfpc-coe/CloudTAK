import { Static, Type } from '@sinclair/typebox';
import { TAKRole, TAKGroup } from '@tak-ps/node-tak/lib/api/types';
import type ConfigStateless from '../../config.js';
import {
    toEnum, Profile_Stale, Profile_Speed, Profile_Elevation, Profile_Area, Profile_Distance, Profile_Text, Profile_Projection, Profile_Zoom, Profile_Style, Profile_Coordinate, Profile_Radiation_Dose, Profile_Wake_Lock, Profile_Clock,
} from '../../../common/enums.js';
import { DEVICE_TIME_ZONE, isTimeZone, timeZoneOptions } from '../../../common/time-zone.js';
import { ProfileResponse } from '../../../common/types.js';
import ProfileOverlayControl from '../../../common/control/profile-overlay.js';
import CommonProfileControl from '../../../common/control/profile.js';
import type { Requester } from '../../../common/access.js';

export const ProfileConfigDefaults = {
    'display::stale': Profile_Stale.TenMinutes,
    'display::distance': Profile_Distance.MILE,
    'display::elevation': Profile_Elevation.FEET,
    'display::area': Profile_Area.ACRE,
    'display::speed': Profile_Speed.MPH,
    'display::projection': Profile_Projection.GLOBE,
    'display::zoom': Profile_Zoom.CONDITIONAL,
    'display::style': Profile_Style.SYSTEM_DEFAULT,
    'display::coordinate': Profile_Coordinate.DD,
    'display::text': Profile_Text.Medium,
    'display::icon_rotation': true,
    'display::radiation_dose': Profile_Radiation_Dose.SIEVERTS,
    'display::wakelock': Profile_Wake_Lock.CHARGING,
    'display::time_zone': DEVICE_TIME_ZONE,
    'display::clock': Profile_Clock.DEVICE,

    'geometry::point::type': 'u-d-p',
    'geometry::point::color': '#ff0000',
    'geometry::point::icon': '',

    'notification::contact': true,
    'notification::import': true,
    'notification::alert': true,
    'notification::medical': true,
    'notification::mission': true,
    'notification::chat': true,

    'menu::order': [],

    'icon::favorites': [],

    'tak::phone': '',

    'tak::callsign': 'CloudTAK User',
    'tak::remarks': 'CloudTAK User',
    'tak::group': TAKGroup.ORANGE,
    'tak::type': 'a-f-G-E-V-C',
    'tak::role': TAKRole.TEAM_MEMBER,
    'tak::loc_freq': 2000,
    'tak::loc': null,
};

export const DefaultUnits = Type.Object({
    stale: Type.Object({
        value: Type.Enum(Profile_Stale, {
            default: ProfileConfigDefaults['display::stale'],
        }),
        options: Type.Array(Type.String()),
    }),
    distance: Type.Object({
        value: Type.Enum(Profile_Distance, {
            default: ProfileConfigDefaults['display::distance'],
        }),
        options: Type.Array(Type.String()),
    }),
    elevation: Type.Object({
        value: Type.Enum(Profile_Elevation, {
            default: ProfileConfigDefaults['display::elevation'],
        }),
        options: Type.Array(Type.String()),
    }),
    area: Type.Object({
        value: Type.Enum(Profile_Area, {
            default: ProfileConfigDefaults['display::area'],
        }),
        options: Type.Array(Type.String()),
    }),
    speed: Type.Object({
        value: Type.Enum(Profile_Speed, {
            default: ProfileConfigDefaults['display::speed'],
        }),
        options: Type.Array(Type.String()),
    }),
    projection: Type.Object({
        value: Type.Enum(Profile_Projection, {
            default: ProfileConfigDefaults['display::projection'],
        }),
        options: Type.Array(Type.String()),
    }),
    zoom: Type.Object({
        value: Type.Enum(Profile_Zoom, {
            default: ProfileConfigDefaults['display::zoom'],
        }),
        options: Type.Array(Type.String()),
    }),
    style: Type.Object({
        value: Type.Enum(Profile_Style, {
            default: ProfileConfigDefaults['display::style'],
        }),
        options: Type.Array(Type.String()),
    }),
    coordinate: Type.Object({
        value: Type.Enum(Profile_Coordinate, {
            default: ProfileConfigDefaults['display::coordinate'],
        }),
        options: Type.Array(Type.String()),
    }),
    text: Type.Object({
        value: Type.Enum(Profile_Text, {
            default: ProfileConfigDefaults['display::text'],
        }),
        options: Type.Array(Type.String()),
    }),
    icon_rotation: Type.Object({
        value: Type.Boolean({
            default: ProfileConfigDefaults['display::icon_rotation'],
        }),
        options: Type.Array(Type.Boolean()),
    }),
    radiation_dose: Type.Object({
        value: Type.Enum(Profile_Radiation_Dose, {
            default: ProfileConfigDefaults['display::radiation_dose'],
        }),
        options: Type.Array(Type.String()),
    }),
    time_zone: Type.Object({
        value: Type.String({
            default: ProfileConfigDefaults['display::time_zone'],
        }),
        options: Type.Array(Type.String()),
    }),
    clock: Type.Object({
        value: Type.Enum(Profile_Clock, {
            default: ProfileConfigDefaults['display::clock'],
        }),
        options: Type.Array(Type.String()),
    }),
});
/**
 * Settings that follow the organisation default until the user chooses their own: a profile
 * has no row for them until then, so an organisation that sets a time zone later reaches
 * everyone who has not picked one.
 */
export const ORGANISATION_DEFAULT_KEYS = ['display::time_zone', 'display::clock'] as const;

export default class ProfileControl extends CommonProfileControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        super(config);
        this.config = config;
    }

    /**
     * Resolve Mission subscription options (guid + token) for a user
     */
    async subscription(username: string, guid: string): Promise<{
        guid: string;
        token?: string;
    }> {
        return await new ProfileOverlayControl(this.config).subscription(username, guid);
    }

    async augmented_from(user: Requester, email: string): Promise<Static<typeof ProfileResponse>> {
        const profile = await this.from(user, email);
        const configs = await this.config.models.ProfileConfig.from(email);

        const full_config = {
            ...ProfileConfigDefaults,
            ...configs,
        };

        // A time zone or clock the user never chose is the one the organisation set (or the device's)
        const organisation = await this.config.models.Setting.typedMany({
            'display::time_zone': ProfileConfigDefaults['display::time_zone'],
            'display::clock': ProfileConfigDefaults['display::clock'],
        });
        for (const key of ORGANISATION_DEFAULT_KEYS) {
            if (!(key in configs)) (full_config as Record<string, unknown>)[key] = organisation[key];
        }
        for (const key of Object.keys(full_config)) {
            (profile as Record<string, unknown>)[key.replace(/::/g, '_')] = full_config[key as keyof typeof full_config];
        }

        const presence = await this.config.hub.wsPresence([profile.username]);

        // @ts-expect-error Update Batch-Generic to specify actual geometry type (Point) instead of Geometry
        return {
            ...profile,
            active: presence[profile.username].active,
            agency_admin: profile.agency_admin || [],
        };
    }

    async defaultUnits(): Promise<Static<typeof DefaultUnits>> {
        const keys = [
            'display::stale',
            'display::distance',
            'display::elevation',
            'display::area',
            'display::speed',
            'display::projection',
            'display::zoom',
            'display::style',
            'display::coordinate',
            'display::text',
            'display::icon_rotation',
            'display::radiation_dose',
            'display::time_zone',
            'display::clock',
        ];

        const final: Record<string, string> = {};
        (await Promise.allSettled(keys.map((key) => {
            return this.config.models.Setting.from(key);
        }))).forEach((k) => {
            if (k.status === 'rejected') return;
            return final[k.value.key.replace('display::', '')] = String(k.value.value);
        });

        return {
            stale: {
                value: toEnum.fromString(Type.Enum(Profile_Stale), final.stale || Profile_Stale.TenMinutes),
                options: Object.values(Profile_Stale),
            },
            distance: {
                value: toEnum.fromString(Type.Enum(Profile_Distance), final.distance || Profile_Distance.MILE),
                options: Object.values(Profile_Distance),
            },
            elevation: {
                value: toEnum.fromString(Type.Enum(Profile_Elevation), final.elevation || Profile_Elevation.FEET),
                options: Object.values(Profile_Elevation),
            },
            area: {
                value: toEnum.fromString(Type.Enum(Profile_Area), final.area || Profile_Area.ACRE),
                options: Object.values(Profile_Area),
            },
            speed: {
                value: toEnum.fromString(Type.Enum(Profile_Speed), final.speed || Profile_Speed.MPH),
                options: Object.values(Profile_Speed),
            },
            projection: {
                value: toEnum.fromString(Type.Enum(Profile_Projection), final.projection || Profile_Projection.GLOBE),
                options: Object.values(Profile_Projection),
            },
            zoom: {
                value: toEnum.fromString(Type.Enum(Profile_Zoom), final.zoom || Profile_Zoom.CONDITIONAL),
                options: Object.values(Profile_Zoom),
            },
            style: {
                value: toEnum.fromString(Type.Enum(Profile_Style), final.style || Profile_Style.SYSTEM_DEFAULT),
                options: Object.values(Profile_Style),
            },
            coordinate: {
                value: toEnum.fromString(Type.Enum(Profile_Coordinate), final.coordinate || Profile_Coordinate.DD),
                options: Object.values(Profile_Coordinate),
            },
            text: {
                value: toEnum.fromString(Type.Enum(Profile_Text), final.text || Profile_Text.Medium),
                options: Object.values(Profile_Text),
            },
            icon_rotation: {
                value: final.icon_rotation === 'false' ? false : true,
                options: [true, false],
            },
            radiation_dose: {
                value: toEnum.fromString(Type.Enum(Profile_Radiation_Dose), final.radiation_dose || Profile_Radiation_Dose.SIEVERTS),
                options: Object.values(Profile_Radiation_Dose),
            },
            time_zone: {
                value: final.time_zone && isTimeZone(final.time_zone) ? final.time_zone : DEVICE_TIME_ZONE,
                options: timeZoneOptions(),
            },
            clock: {
                value: toEnum.fromString(Type.Enum(Profile_Clock), final.clock || Profile_Clock.DEVICE),
                options: Object.values(Profile_Clock),
            },
        };
    }
}
