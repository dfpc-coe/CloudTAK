import type ConfigStateless from '../../config.js';
import { ETLEventAction } from '../../../common/etl-events.js';
import { placementResponse } from '../control/board.js';
import type { RetentionTask, RetentionTaskResult } from '../retention.js';
import EntityControl from '../control/entity.js';

const task: RetentionTask = {
    name: 'event',
    run: async (config: ConfigStateless): Promise<RetentionTaskResult> => {
        const start = Date.now();

        const days = (await config.models.Setting.typed('retention::event::days')).value || 30;
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        let deleted = 0;
        for (const id of await config.models.CoreEntity.endedBefore(cutoff.toISOString())) {
            const event = await new EntityControl(config, 'Event').fromUnchecked(id);
            const placements = await config.models.CoreEventBoardEvent.placements(id);

            await config.models.CoreEntity.delete(id);
            deleted++;

            config.etlEvents.event(ETLEventAction.Delete, event).catch((err) => {
                console.error(`not ok - failed to deliver delete ETL Event for Core Event ${id}:`, err);
            });

            for (const { placement, channel } of placements) {
                config.etlEvents.boardEvent(ETLEventAction.Delete, channel, placementResponse(placement, event)).catch((err) => {
                    console.error(`not ok - failed to deliver delete ETL Event for Placement ${placement.id}:`, err);
                });
            }
        }

        return {
            name: task.name,
            status: 'success',
            deleted,
            duration: Date.now() - start,
            message: deleted ? undefined : 'No expired closed events found',
        };
    },
};

export default task;
