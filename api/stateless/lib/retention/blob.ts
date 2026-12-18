import type ConfigStateless from '../../config.js';
import BlobControl from '../control/blob.js';
import type { RetentionTask, RetentionTaskResult } from '../retention.js';

const task: RetentionTask = {
    name: 'blob',
    run: async (config: ConfigStateless): Promise<RetentionTaskResult> => {
        const start = Date.now();

        const blobControl = new BlobControl(config);

        let deleted = 0;
        for (const id of await config.models.CoreBlob.unlinked()) {
            await blobControl.delete(id);
            deleted++;
        }

        return {
            name: task.name,
            status: 'success',
            deleted,
            duration: Date.now() - start,
            message: deleted ? undefined : 'No unlinked blobs found',
        };
    },
};

export default task;
