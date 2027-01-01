import type Atlas from './atlas.ts';
import { server, bearer } from '../std.ts';
import { WorkerMessageType, LocationState } from '../utils/events.ts'
import type { Feature, GroupChannel, Server, Profile_Update, FeaturePropertyCreator } from '../types.ts';
import ProfileConfig from '../base/profile.ts';
import ServerManager from '../base/server.ts';
import GroupManager from '../base/group.ts';
import COT from '../base/cot.ts';
import FeatureHistory, { DEVICE_HISTORY_RETENTION_MS } from '../base/feature-history.ts';
import { FeatureHistorySource } from '../database.ts';

/**
 * Marker/icon styling the user's own position must never put on the wire:
 * `styleProperties()` styles self as a contact skittle locally, but sending
 * `marker-color` makes node-cot's `from_geojson` emit a synthetic
 * semi-transparent `<color>` detail native clients never produce for a team
 * member - they rely solely on `<__group>`. `milicon`/`milsym` are picked up
 * when the self CoT echoes back through the API's milsym augment and would
 * make ATAK render a 2525 symbol in place of the skittle
 */
const SELF_STYLE_PROPERTIES = ['marker-color', 'marker-opacity', 'icon-opacity', 'icon', 'marker-stroke-color', 'milicon', 'milsym'] as const;

export type ProfileLocationState = {
    source: LocationState
    accuracy: number | undefined
    altitude: number | null | undefined
    coordinates: number[]
    /** Battery level as a percentage (0-100) - null/undefined when unknown */
    battery?: number | null
    charging?: boolean | null
}

/** A fix recorded by the device, e.g. by the native location log while the WebView was suspended */
export type ProfileLocationFix = {
    /** Epoch ms the fix was taken */
    timestamp: number
    /** [longitude, latitude] */
    coordinates: number[]
    accuracy?: number | null
    altitude?: number | null
    speed?: number | null
    course?: number | null
}

const DEFAULT_LOCATION_FREQ_MS = 5000;

export type SelfSensor = NonNullable<Feature['properties']['sensor']>;

export default class AtlasProfile {
    atlas: Atlas;

    // Interval for reporting location to TAK Server
    timerSelf: ReturnType<typeof setInterval> | undefined;

    username: string | null;

    location: ProfileLocationState;
    video?: { url: string };
    sensor?: SelfSensor;

    server: Server | null;

    profile_type?: ProfileConfig<'tak_type'>;
    profile_callsign? : ProfileConfig<'tak_callsign'>;
    profile_remarks? : ProfileConfig<'tak_remarks'>;
    profile_group? : ProfileConfig<'tak_group'>;
    profile_role? : ProfileConfig<'tak_role'>;
    profile_phone? : ProfileConfig<'tak_phone'>;
    profile_loc?: ProfileConfig<'tak_loc'>;
    profile_loc_freq?: ProfileConfig<'tak_loc_freq'>;
    profile_created?: ProfileConfig<'created'>;
    profile_updated?: ProfileConfig<'updated'>;
    display_stale?: ProfileConfig<'display_stale'>;

    constructor(atlas: Atlas) {
        this.atlas = atlas;

        this.timerSelf = undefined;

        this.username = null;

        this.location = {
            source: LocationState.Disabled,
            accuracy: undefined,
            altitude: undefined,
            coordinates: [0, 0]
        };

        this.server = null;

    }

    async init(): Promise<string> {
        this.setupTimer();

        await Promise.all([
            this.load(),
            this.loadServer(),
            this.loadChannels()
        ])

        // Each ProfileConfig.get() is an independent IndexedDB read; fetch
        // them concurrently instead of serially so worker init doesn't pay a
        // round-trip per key on a warm-cache refresh.
        const [
            profile_type,
            profile_callsign,
            profile_remarks,
            profile_group,
            profile_role,
            profile_phone,
            profile_loc,
            profile_loc_freq,
            profile_created,
            profile_updated,
            display_stale,
            usernameConfig
        ] = await Promise.all([
            ProfileConfig.get('tak_type'),
            ProfileConfig.get('tak_callsign'),
            ProfileConfig.get('tak_remarks'),
            ProfileConfig.get('tak_group'),
            ProfileConfig.get('tak_role'),
            ProfileConfig.get('tak_phone'),
            ProfileConfig.get('tak_loc'),
            ProfileConfig.get('tak_loc_freq'),
            ProfileConfig.get('created'),
            ProfileConfig.get('updated'),
            ProfileConfig.get('display_stale'),
            ProfileConfig.get('username')
        ]);

        this.profile_type = profile_type;
        if (this.profile_type) this.profile_type.subscribe();

        this.profile_callsign = profile_callsign;
        if (this.profile_callsign) this.profile_callsign.subscribe();

        this.profile_remarks = profile_remarks;
        if (this.profile_remarks) this.profile_remarks.subscribe();

        this.profile_group = profile_group;
        if (this.profile_group) this.profile_group.subscribe();

        this.profile_role = profile_role;
        if (this.profile_role) this.profile_role.subscribe();

        this.profile_phone = profile_phone;
        if (this.profile_phone) this.profile_phone.subscribe();

        this.profile_loc = profile_loc;
        if (this.profile_loc) this.profile_loc.subscribe();

        this.profile_loc_freq = profile_loc_freq;
        if (this.profile_loc_freq) this.profile_loc_freq.subscribe();

        this.profile_created = profile_created;
        if (this.profile_created) this.profile_created.subscribe();

        this.profile_updated = profile_updated;
        if (this.profile_updated) this.profile_updated.subscribe();

        // Read on every diff() tick - kept in memory and followed via liveQuery
        // rather than paying an IndexedDB round-trip per tick
        this.display_stale = display_stale || new ProfileConfig('display_stale', 'Immediate');
        this.display_stale.subscribe();

        if (usernameConfig) {
            this.username = usernameConfig.value;
        }

        // Earliest point the self uid is knowable - AtlasDatabase#init() also
        // sets this but resolves after conn.connect(), so the first location
        // send or an echoed-back self CoT would otherwise evaluate is_self
        // as false and get rendered/styled as a regular contact
        if (this.username) {
            COT.selfUid = this.uid();
        }

        this.updateLocation();

        if (this.username) return this.username;
        throw new Error('Failed to load username');
    }

    async creator(): Promise<FeaturePropertyCreator> {
        return {
            uid: this.uid(),
            type: 'a-f-G-E-V-C',
            callsign: this.profile_callsign?.value || 'Unknown',
            time: new Date().toISOString(),
        }
    }

    hasNoConfiguration(): boolean {
        if (!this.profile_created || !this.profile_updated) return false;
        return this.profile_created.value === this.profile_updated.value;
    }

    async hasNoChannels(): Promise<boolean> {
        const channels = await GroupManager.list();
        for (const ch of channels) {
            if (ch.active) return false
        }

        return true;
    }


    destroy(): void {
        if (this.timerSelf) {
            clearInterval(this.timerSelf);
            this.timerSelf = undefined;
        }

        this.profile_type?.destroy();
        this.profile_type = undefined;

        this.profile_callsign?.destroy();
        this.profile_callsign = undefined;

        this.profile_remarks?.destroy();
        this.profile_remarks = undefined;

        this.profile_group?.destroy();
        this.profile_group = undefined;

        this.profile_role?.destroy();
        this.profile_role = undefined;

        this.profile_phone?.destroy();
        this.profile_phone = undefined;

        this.profile_loc?.destroy();
        this.profile_loc = undefined;

        this.profile_loc_freq?.destroy();
        this.profile_loc_freq = undefined;

        this.profile_created?.destroy();
        this.profile_created = undefined;

        this.profile_updated?.destroy();
        this.profile_updated = undefined;

        this.display_stale?.destroy();
        this.display_stale = undefined;

        this.username = null;
        this.server = null;
        this.location = {
            source: LocationState.Disabled,
            accuracy: undefined,
            altitude: undefined,
            coordinates: [0, 0]
        };
    }

    /** Stop the periodic self CoT; setupTimer() restarts it */
    pauseTimer(): void {
        if (this.timerSelf) {
            clearInterval(this.timerSelf);
            this.timerSelf = undefined;
        }
    }

    setupTimer() {
        if (this.timerSelf) {
            clearInterval(this.timerSelf);
        }

        this.timerSelf = setInterval(async () => {
            // Falls back to the manual location, then to 0,0 as TAK Server
            // needs an SA to register the connection
            if (this.atlas.broadcastStandby) {
                // Keep reporting so the server can promote this session, the
                // local self marker comes from the broadcaster's relayed position
                this.sendStandbyFix();
                return;
            }

            await this.CoT(...this.selfArgs());

            const me = await this.atlas.db.get(this.uid());

            if (me) {
                // Clone - as_feature() hands out live references and the
                // local copy must keep its skittle styling
                const feat = me.as_feature({ clone: true });

                feat.properties.archived = false;

                for (const prop of SELF_STYLE_PROPERTIES) {
                    delete feat.properties[prop];
                }

                this.atlas.conn.sendCOT(feat)
            }
        }, (this.profile_loc_freq && this.profile_loc_freq.value) ? Number(this.profile_loc_freq.value) : 5000);
    }

    private selfArgs(): [number[]?, number?, (number | null)?] {
        return this.location.accuracy
            ? [this.location.coordinates, this.location.accuracy, this.location.altitude]
            : [];
    }

    /** Report this session's position without touching the local self marker */
    sendStandbyFix(): void {
        const feat = this.selfFeature(...this.selfArgs());
        feat.properties.archived = false;
        this.atlas.conn.sendCOT(feat);
    }

    async loadServer(): Promise<Server> {
        if (!this.server) {
            this.server = await ServerManager.get();
        }

        return this.server;
    }

    async load(): Promise<void> {
        if (!this.username) {
            await this.loadServer();

            await ProfileConfig.sync();

            const callsign = await ProfileConfig.get('tak_callsign');
            const display_zoom = await ProfileConfig.get('display_zoom');

            if (callsign) {
                this.atlas.postMessage({
                    type: WorkerMessageType.Profile_Callsign,
                    body: { callsign: callsign.value }
                });
            }

            if (display_zoom) {
                this.atlas.postMessage({
                    type: WorkerMessageType.Profile_Display_Zoom,
                    body: { zoom: display_zoom.value }
                });
            }

            const usernameConfig = await ProfileConfig.get('username');
            if (usernameConfig) {
                 this.username = usernameConfig.value;
            }
        }

        this.updateLocation()
    }

    updateLocation() {
        if (
            this.profile_loc
            && this.profile_loc.value
        ) {
            this.location.source = LocationState.Preset;
            this.location.accuracy = undefined;
            this.location.altitude = undefined;
            // Manual locations receive no live GPS broadcasts, so any battery
            // state from a previous Live fix would go permanently stale
            this.location.battery = undefined;
            this.location.charging = undefined;
            this.location.coordinates = (this.profile_loc.value as { coordinates: number[] }).coordinates;

            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Location_Source,
                body: { source: LocationState.Preset }
            });

            // Emit the manual coordinates so the map (and the geolocation
            // control puck) renders the user at the location they set.
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Location_Coordinates,
                body: {
                    accuracy: undefined,
                    altitude: undefined,
                    coordinates: this.location.coordinates
                }
            });
        } else if ((!this.profile_loc || !this.profile_loc.value) && this.location.source === LocationState.Preset) {
            // Reset to disabled when manual location is cleared
            this.location.source = LocationState.Disabled;
            this.location.accuracy = undefined;
            this.location.coordinates = [0, 0];


            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Location_Source,
                body: { source: LocationState.Disabled }
            });
        }
    }

    async setChannel(name: string, active: boolean): Promise<Array<GroupChannel>> {
        const channels = await GroupManager.list();
        channels.forEach((ch) => {
            if (ch.name === name) ch.active = active;
        });

        await this.atlas.db.clear({
            ignoreArchived: true,
            skipNetwork: false
        })

        return await this.updateChannels(channels);
    }

    async setAllChannels(active: boolean): Promise<Array<GroupChannel>> {
        const channels = await GroupManager.list();
        channels.forEach((ch) => {
            ch.active = active;
        });

        await this.atlas.db.clear({
            ignoreArchived: true,
            skipNetwork: false
        })

        return await this.updateChannels(channels);
    }

    async updateChannels(channels: Array<GroupChannel>): Promise<Array<GroupChannel>> {
        await this.postChannelStatus();

        await GroupManager.updateAll(channels);

        return channels;
    }

    async postChannelStatus(): Promise<void> {
        if (await this.hasNoChannels()) {
            this.atlas.postMessage({ type: WorkerMessageType.Channels_None });
        } else {
            this.atlas.postMessage({ type: WorkerMessageType.Channels_List });
        }
    }

    async loadChannels(): Promise<Array<GroupChannel>> {
        const channels = await GroupManager.list();

        await this.postChannelStatus();

        return channels;
    }

    async update(body: Profile_Update): Promise<void> {
        if (!this.username) throw new Error('Profile must be loaded before update');

        // Eagerly push location messages before the HTTP call so the puck moves
        // immediately rather than waiting for the network round-trip + CoT post.
        if (body.tak_loc) {
            const coords = (body.tak_loc as { coordinates: number[] }).coordinates;
            this.location.source = LocationState.Preset;
            this.location.coordinates = coords;
            this.location.accuracy = undefined;
            this.location.altitude = undefined;
            this.location.battery = undefined;
            this.location.charging = undefined;
            if (this.profile_loc) this.profile_loc.value = body.tak_loc;

            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Location_Source,
                body: { source: LocationState.Preset }
            });
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Location_Coordinates,
                body: { accuracy: undefined, altitude: undefined, coordinates: coords }
            });
        }

        let freqChanged = false;
        if (body.tak_loc_freq && this.profile_loc_freq && this.profile_loc_freq.value !== body.tak_loc_freq) {
            freqChanged = true;
        }

        const { data: profile, error } = await server.PATCH('/api/profile', {
            headers: bearer(this.atlas.token),
            body
        });

        if (error) throw new Error(error.message);

        await ProfileConfig.saveAll(profile);

        if (freqChanged) {
            this.setupTimer();
        }

        if (body.tak_loc) {
            await this.CoT();
        }

        if (body.tak_callsign) {
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Callsign,
                body: { callsign: body.tak_callsign }
            });
        }

        if (body.display_zoom) {
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Display_Zoom,
                body: { zoom: body.display_zoom }
            });
        }

        if (body.display_projection) {
            this.atlas.postMessage({
                type: WorkerMessageType.Map_Projection,
                body: { type: body.display_projection }
            });
        }

        if (body.display_icon_rotation !== undefined) {
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Icon_Rotation,
                body: { enabled: body.display_icon_rotation }
            });
        }

        if (body.display_distance) {
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Distance_Unit,
                body: { unit: body.display_distance }
            });
        }

        if (body.display_elevation) {
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Elevation_Unit,
                body: { unit: body.display_elevation }
            });
        }

        if (body.display_speed) {
            this.atlas.postMessage({
                type: WorkerMessageType.Profile_Speed_Unit,
                body: { unit: body.display_speed }
            });
        }

        if (body.tak_loc !== undefined || body.tak_type) {
            this.updateLocation();
        }
    }

    uid(): string {
        if (!this.username) throw new Error('Profile must be loaded before CoT is called');

        // Need to differentiate between servers eventually
        return `ANDROID-CloudTAK-${this.username}`;
    }

    /** Advertise, or with null withdraw, a live video stream on the user's own position */
    async setVideo(video: { url: string } | null, sensor?: SelfSensor): Promise<void> {
        this.video = video ? { url: video.url } : undefined;
        this.sensor = video && sensor ? { ...sensor } : undefined;

        await this.refreshSelf();
    }

    /** Field of view of the camera behind the advertised stream */
    async setSensor(sensor: SelfSensor | null): Promise<void> {
        this.sensor = this.video && sensor ? { ...sensor } : undefined;

        await this.refreshSelf();
    }

    private async refreshSelf(): Promise<void> {
        if (this.username && this.server && !this.atlas.broadcastStandby) {
            await this.CoT(...this.selfArgs());
        }
    }

    /**
     * Keep the fixes the device logged on its own - the positions the WebView
     * missed while it was suspended in the background - as `device` history
     * points of the user's own position, so the reports a TAK Server missed
     * can be sent from them.
     *
     * The device logs every fix - often one a second - so they are thinned to
     * the reporting frequency, and a fix that falls next to a point already
     * recorded (a live breadcrumb written while foregrounded, or an earlier
     * copy of the same log) is skipped.
     *
     * No trail is created for them: `device` points are only drawn while the
     * user has live breadcrumbs turned on for themselves.
     *
     * @returns the number of points written
     */
    async ingestLocationLog(fixes: ProfileLocationFix[]): Promise<number> {
        // Thrown rather than answered with 0 so the caller keeps the fixes for a later attempt
        if (!this.username || !this.server) throw new Error('Profile must be loaded before the location log is ingested');
        // A manual location is the position the user chose to report - where the device was is not
        if (this.location.source === LocationState.Preset) return 0;

        const uid = this.uid();
        const cutoff = Date.now() - DEVICE_HISTORY_RETENTION_MS;

        const sorted = fixes
            .filter((fix) => {
                return Number.isFinite(fix.timestamp)
                    && fix.timestamp >= cutoff
                    && fix.coordinates.length >= 2
                    && Number.isFinite(fix.coordinates[0])
                    && Number.isFinite(fix.coordinates[1]);
            })
            .sort((a, b) => a.timestamp - b.timestamp);

        if (!sorted.length) return 0;

        const gap = Number(this.profile_loc_freq?.value) || DEFAULT_LOCATION_FREQ_MS;

        // Oldest first
        const recorded = (await FeatureHistory.list({
            uid,
            start: sorted[0].timestamp - gap,
            end: sorted[sorted.length - 1].timestamp + gap
        })).map((row) => row.time);

        const features: Feature[] = [];
        let next = 0;
        let last = -Infinity;

        for (const fix of sorted) {
            if (fix.timestamp - last < gap) continue;

            // Step past the points this fix is clear of
            while (next < recorded.length && recorded[next] <= fix.timestamp - gap) next++;
            if (next < recorded.length && recorded[next] < fix.timestamp + gap) continue;

            last = fix.timestamp;
            features.push(this.loggedFeature(fix));
        }

        if (!features.length) return 0;

        return await this.atlas.db.breadcrumb.ingest(features, {
            source: FeatureHistorySource.Device,
            untracked: true
        });
    }

    /** The user's own position as it was when the device logged the fix */
    private loggedFeature(fix: ProfileLocationFix): Feature {
        const feat = this.selfFeature(
            fix.coordinates.slice(0, 2),
            typeof fix.accuracy === 'number' ? fix.accuracy : undefined,
            fix.altitude
        );

        const properties = feat.properties as Record<string, unknown>;
        const time = new Date(fix.timestamp).toISOString();

        properties.time = time;
        properties.start = time;
        properties.stale = new Date(fix.timestamp + (1000 * 60)).toISOString();

        // selfFeature() reports these as they are now, not as they were then
        delete properties.status;
        delete properties.video;
        delete properties.sensor;

        if (typeof fix.speed === 'number' && Number.isFinite(fix.speed)) properties.speed = fix.speed;
        if (typeof fix.course === 'number' && Number.isFinite(fix.course)) properties.course = fix.course;

        return feat;
    }

    async CoT(coords?: number[], accuracy?: number, altitude?: number | null): Promise<void> {
        await this.atlas.db.add(this.selfFeature(coords, accuracy, altitude));
    }

    selfFeature(coords?: number[], accuracy?: number, altitude?: number | null): Feature {
        if (!this.server) throw new Error('Profile must be loaded before CoT is called');

        let coordinates: number[] | null = coords || null;
        if (!coordinates) {
            if (this.profile_loc && this.profile_loc.value && (this.profile_loc.value as { coordinates: number[] }).coordinates) {
                coordinates = (this.profile_loc.value as { coordinates: number[] }).coordinates;
           } else {
                coordinates = [0, 0];
           }
        }

        // HAE = Height Above Ellipsoid (altitude), CE = Circular Error (accuracy)
        const hae = altitude !== null && altitude !== undefined ? altitude : 0;

        const uid = this.uid();

        const type = 'a-f-G-E-V-C';
        const callsign = this.profile_callsign ? this.profile_callsign.value : undefined;
        const remarks = this.profile_remarks ? this.profile_remarks.value : undefined;
        const group = this.profile_group ? this.profile_group.value : undefined;
        const role = this.profile_role ? this.profile_role.value : undefined;
        const phone = this.profile_phone ? this.profile_phone.value : undefined;

        const feat: Feature = {
            id: uid,
            path: '/',
            type: 'Feature',
            properties: {
                id: uid,
                type: type as string,
                how: 'm-g',
                callsign: callsign as string,
                remarks: remarks as string,
                droid: callsign as string,
                time: new Date().toISOString(),
                start: new Date().toISOString(),
                stale: new Date(new Date().getTime() + (1000 * 60)).toISOString(),
                center: coordinates,
                contact: {
                    endpoint: '*:-1:stcp',
                    callsign: callsign as string,
                    ...(phone ? { phone: phone as string } : {})
                },
                group: {
                    name: group as string,
                    role: role as string
                },
                takv: {
                    device: navigator.userAgent,
                    // ATAK only offers role changes to clients whose platform starts with "ATAK",
                    // anything else is reported as "an older version of the TAK platform"
                    platform: 'ATAK-CloudTAK',
                    os: navigator.platform,
                    version: this.server.version
                },
                hae,
                ...(accuracy !== undefined && { ce: accuracy }),
                ...(this.video && { video: { ...this.video } }),
                ...(this.sensor && { sensor: { ...this.sensor } }),
                // TAK status battery is a stringified percentage
                ...(typeof this.location.battery === 'number' && {
                    status: { battery: String(this.location.battery) }
                })
            } as Feature['properties'],
            geometry: { type: 'Point', coordinates: [...coordinates, hae] }
        }

        return feat;
    }
}
