import type ConfigStateless from '../../config.js';
import type { RetentionTask, RetentionTaskResult } from '../retention.js';

const task: RetentionTask = {
    name: 'chat',
    run: async (config: ConfigStateless): Promise<RetentionTaskResult> => {
        const start = Date.now();

        const days = (await config.models.Setting.typed('retention::chat::days')).value || 30;
        const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

        const deleted = await config.models.ChatMessage.removeBefore(cutoff.toISOString());

        await config.models.Chatroom.removeEmptyDirect(cutoff.toISOString());

        return {
            name: task.name,
            status: 'success',
            deleted,
            duration: Date.now() - start,
            message: deleted ? undefined : 'No expired chat messages found',
        };
    },
};

export default task;
