import { ref } from 'vue';
import type { Ref } from 'vue';
import { db, liveQuery } from '../database.ts';
import { DEVICE_TIME_ZONE } from '../time.ts';
import type { ClockSetting } from '../time.ts';

const timeZone = ref<string>(DEVICE_TIME_ZONE);
const clock = ref<ClockSetting>('Device Default');
let started = false;

/**
 * The time zone and clock the user's profile says: the user's own choice, or the organisation's default
 * that the server puts in the profile when the user chose none. They follow the profile as it is stored on
 * the device, so a change on the Display settings page, or one made on another device, shows at once.
 */
export function useTimeSettings(): { timeZone: Ref<string>; clock: Ref<ClockSetting> } {
    if (!started) {
        started = true;
        liveQuery(() => db.profile.bulkGet(['display_time_zone', 'display_clock'])).subscribe(([zone, hours]) => {
            timeZone.value = typeof zone?.value === 'string' && zone.value ? zone.value : DEVICE_TIME_ZONE;
            clock.value = (hours?.value as ClockSetting | undefined) ?? 'Device Default';
        });
    }
    return { timeZone, clock };
}
