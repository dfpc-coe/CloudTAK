DELETE FROM "core_entity_board_event" AS placement
    USING "core_entity_board" AS board
    WHERE placement.board = board.id
        AND NOT EXISTS (
            SELECT 1
                FROM "core_entity_channel" AS shared
                WHERE shared.entity = placement.event
                    AND shared.channel = board.channel
        );
