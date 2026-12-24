import type { Static } from '@sinclair/typebox';
import { sql } from 'drizzle-orm';
import Err from '@openaddresses/batch-error';
import type { AuthUser } from '../../../common/auth.js';
import type { CoreEventBoard, CoreEventBoardColumn, CoreEventBoardEvent } from '../../../common/schema.js';
import { CoreEventBoardColumn_Type } from '../../../common/enums.js';
import type {
    CoreEventResponse,
    CoreEventBoardResponse,
    CoreEventBoardColumnResponse,
    CoreEventBoardEventResponse,
} from '../../../common/types.js';
import type ConfigStateless from '../../config.js';
import { ETLEventAction } from '../../../common/etl-events.js';
import { userChannelList, readable, writable } from '../../../common/control/tak-channels.js';

export function boardResponse(
    board: typeof CoreEventBoard.$inferSelect,
): Static<typeof CoreEventBoardResponse> {
    return {
        id: board.id,
        created: board.created,
        updated: board.updated,
        channel: Number(board.channel),
        name: board.name,
        description: board.description,
    };
}

export function columnResponse(
    column: typeof CoreEventBoardColumn.$inferSelect,
): Static<typeof CoreEventBoardColumnResponse> {
    return {
        id: column.id,
        created: column.created,
        updated: column.updated,
        board: column.board,
        name: column.name,
        description: column.description,
        color: column.color,
        type: column.type,
        position: column.position,
    };
}

export function placementResponse(
    placement: typeof CoreEventBoardEvent.$inferSelect,
    event: Static<typeof CoreEventResponse>,
): Static<typeof CoreEventBoardEventResponse> {
    return {
        id: placement.id,
        created: placement.created,
        updated: placement.updated,
        board: placement.board,
        column: placement.column,
        position: placement.position,
        event,
    };
}

/**
 * Access control and the automatically managed Board & Column rows shared by
 * the KanBan Board endpoints
 */
export default class BoardControl {
    config: ConfigStateless;

    constructor(config: ConfigStateless) {
        this.config = config;
    }

    /** Best effort ETL Event delivery - a failure is logged and never fails the request that caused it */
    deliver(delivery: Promise<void>, subject: string): void {
        delivery.catch((err) => {
            console.error(`not ok - failed to deliver ETL Event for ${subject}:`, err);
        });
    }

    /**
     * Boards are visible to System Admins and any user that receives from the
     * Board's Channel and has it active - changing them (`write`) also takes
     * being able to send to the Channel
     */
    async ensureChannelAccess(user: AuthUser, channel: number, write = false): Promise<void> {
        if (user.is_admin()) return;

        const channels = await userChannelList(this.config, user.email);

        if (!readable(channels).has(channel)) {
            throw new Err(403, null, 'You do not have permission to access Boards for this Channel');
        }

        if (write && !writable(channels).has(channel)) {
            throw new Err(403, null, 'You have read-only access to this Channel and cannot change its Boards');
        }
    }

    /** Resolve a Board and check the caller may see - or with `write` change - the Channel it belongs to */
    async boardAccess(user: AuthUser, id: string, write = false): Promise<typeof CoreEventBoard.$inferSelect> {
        const board = await this.config.models.CoreEventBoard.from(id);

        await this.ensureChannelAccess(user, Number(board.channel), write);

        return board;
    }

    /**
     * Resolve a Column alongside the Board it belongs to - the Board is
     * returned as well so callers that need both don't pay for a second
     * access check
     */
    async columnAccess(user: AuthUser, id: string, write = false): Promise<{
        column: typeof CoreEventBoardColumn.$inferSelect;
        board: typeof CoreEventBoard.$inferSelect;
    }> {
        const column = await this.config.models.CoreEventBoardColumn.from(id);

        return { column, board: await this.boardAccess(user, column.board, write) };
    }

    /** Resolve a placed Event alongside the Board it sits on */
    async placementAccess(user: AuthUser, id: string, write = false): Promise<{
        placement: typeof CoreEventBoardEvent.$inferSelect;
        board: typeof CoreEventBoard.$inferSelect;
    }> {
        const placement = await this.config.models.CoreEventBoardEvent.from(id);

        return { placement, board: await this.boardAccess(user, placement.board, write) };
    }

    /** Remove an Event from the Boards of every Channel it is no longer shared with */
    async unshare(event: Static<typeof CoreEventResponse>): Promise<void> {
        const shared = new Set(event.channels.map(channel => Number(channel)));

        for (const { placement, channel } of await this.config.models.CoreEventBoardEvent.placements(event.id)) {
            if (shared.has(channel)) continue;

            await this.config.models.CoreEventBoardEvent.delete(placement.id);

            this.deliver(
                this.config.etlEvents.boardEvent(ETLEventAction.Delete, channel, placementResponse(placement, event)),
                `Placement ${placement.id}`,
            );
        }
    }

    /**
     * Every Board has a single automatically managed Column of type nominated
     * that newly nominated Events land in by default
     */
    async ensureNominatedColumn(board: typeof CoreEventBoard.$inferSelect): Promise<typeof CoreEventBoardColumn.$inferSelect> {
        const existing = await this.config.models.CoreEventBoardColumn.list({
            limit: 1,
            where: sql`board = ${board.id} AND type = ${CoreEventBoardColumn_Type.NOMINATED}`,
        });

        if (existing.items.length) return existing.items[0];

        const column = await this.config.models.CoreEventBoardColumn.generate({
            board: board.id,
            name: 'Nominated',
            type: CoreEventBoardColumn_Type.NOMINATED,
            position: 0,
        });

        this.deliver(
            this.config.etlEvents.boardColumn(ETLEventAction.Create, Number(board.channel), columnResponse(column)),
            `Column ${column.id}`,
        );

        return column;
    }

    /**
     * Every Channel has a single automatically managed Board that nominations
     * from the Event view land on
     */
    async ensureChannelBoard(channel: number): Promise<void> {
        const existing = await this.config.models.CoreEventBoard.list({
            limit: 1,
            where: sql`channel = ${channel}`,
        });

        let board = existing.items[0];

        if (!board) {
            board = await this.config.models.CoreEventBoard.generate({
                channel: BigInt(channel),
                name: 'Events',
            });

            this.deliver(this.config.etlEvents.board(ETLEventAction.Create, boardResponse(board)), `Board ${board.id}`);
        }

        await this.ensureNominatedColumn(board);
    }
}
