CREATE TEMP TABLE profile_canonical ON COMMIT DROP AS
    SELECT
        username AS legacy,
        lower(btrim(username)) AS username,
        row_number() OVER (
            PARTITION BY lower(btrim(username))
            ORDER BY last_login DESC NULLS LAST, (username = lower(btrim(username))) DESC, created, username
        ) AS rank
    FROM profile
    WHERE lower(btrim(username)) IN (
        SELECT lower(btrim(username)) FROM profile WHERE username <> lower(btrim(username))
    );--> statement-breakpoint
INSERT INTO profile (username, id, name, last_login, auth, created, updated, system_admin, agency_admin, disabled)
    SELECT m.username, p.id, p.name, p.last_login, p.auth, p.created, p.updated, p.system_admin, p.agency_admin, p.disabled
    FROM profile_canonical m
        JOIN profile p ON p.username = m.legacy
    WHERE m.rank = 1
        AND NOT EXISTS (SELECT 1 FROM profile c WHERE c.username = m.username);--> statement-breakpoint
UPDATE profile c
    SET
        id = COALESCE(g.id, c.id),
        name = COALESCE(g.name, c.name),
        auth = COALESCE(g.auth, c.auth),
        last_login = g.last_login,
        created = g.created,
        updated = Now(),
        system_admin = g.system_admin,
        disabled = g.disabled,
        agency_admin = COALESCE((
            SELECT jsonb_agg(DISTINCT e.value ORDER BY e.value)
            FROM profile_canonical m2
                JOIN profile p2 ON p2.username = m2.legacy
                CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(p2.agency_admin) = 'array' THEN p2.agency_admin ELSE '[]'::jsonb END) e
            WHERE m2.username = g.username
        ), '[]'::jsonb)
    FROM (
        SELECT
            m.username,
            (array_agg(p.id ORDER BY m.rank) FILTER (WHERE p.id IS NOT NULL))[1] AS id,
            (array_agg(p.name ORDER BY m.rank) FILTER (WHERE p.name IS NOT NULL AND p.name <> 'Unknown'))[1] AS name,
            (array_agg(p.auth ORDER BY m.rank) FILTER (WHERE p.auth IS NOT NULL))[1] AS auth,
            max(p.last_login) AS last_login,
            min(p.created) AS created,
            bool_or(p.system_admin) AS system_admin,
            bool_or(p.disabled) AS disabled
        FROM profile_canonical m
            JOIN profile p ON p.username = m.legacy
        GROUP BY m.username
    ) g
    WHERE c.username = g.username;--> statement-breakpoint
CREATE FUNCTION pg_temp.profile_repoint(tbl regclass, col name, prefix text) RETURNS void AS $fn$
DECLARE
    idx record;
BEGIN
    FOR idx IN
        SELECT COALESCE((
            SELECT string_agg(format('o.%1$I = t.%1$I', a.attname), ' AND ')
            FROM unnest(i.indkey::int2[]) k
                JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k
            WHERE a.attname <> col
        ), 'true') AS cond
        FROM pg_index i
        WHERE i.indrelid = tbl
            AND i.indisunique
            AND EXISTS (
                SELECT 1
                FROM unnest(i.indkey::int2[]) k
                    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k
                WHERE a.attname = col
            )
    LOOP
        EXECUTE format($q$
            DELETE FROM %1$s t
                USING profile_canonical m
                WHERE t.%2$I = %3$L || m.legacy
                    AND EXISTS (
                        SELECT 1
                        FROM %1$s o
                            JOIN profile_canonical mo ON o.%2$I = %3$L || mo.legacy
                        WHERE mo.username = m.username
                            AND mo.rank < m.rank
                            AND %4$s
                    )
        $q$, tbl, col, prefix, idx.cond);
    END LOOP;

    EXECUTE format($q$
        UPDATE %1$s t
            SET %2$I = %3$L || m.username
            FROM profile_canonical m
            WHERE t.%2$I = %3$L || m.legacy
                AND m.legacy <> m.username
    $q$, tbl, col, prefix);
END
$fn$ LANGUAGE plpgsql;--> statement-breakpoint
UPDATE profile_overlays c
    SET parent = k.keep
    FROM (
        SELECT o.id, first_value(o.id) OVER (PARTITION BY m.username, o.url ORDER BY m.rank) AS keep
        FROM profile_overlays o
            JOIN profile_canonical m ON m.legacy = o.username
    ) k
    WHERE c.parent = k.id
        AND k.keep <> k.id;--> statement-breakpoint
DELETE FROM profile_overlays t
    USING profile_canonical m
    WHERE t.username = m.legacy
        AND t.mode = 'basemap'
        AND EXISTS (
            SELECT 1
            FROM profile_overlays o
                JOIN profile_canonical mo ON mo.legacy = o.username
            WHERE mo.username = m.username
                AND mo.rank < m.rank
                AND o.mode = 'basemap'
        );--> statement-breakpoint
UPDATE profile_overlays t
    SET active = false
    FROM profile_canonical m
    WHERE t.username = m.legacy
        AND t.active
        AND EXISTS (
            SELECT 1
            FROM profile_overlays o
                JOIN profile_canonical mo ON mo.legacy = o.username
            WHERE mo.username = m.username
                AND mo.rank < m.rank
                AND o.active
        );--> statement-breakpoint
CREATE TEMP TABLE chatroom_rekey ON COMMIT DROP AS
    SELECT k.id, k.key, first_value(k.id) OVER (PARTITION BY k.key ORDER BY k.created, k.id) AS keep
    FROM (
        SELECT
            r.id,
            r.created,
            CASE
                WHEN r.key LIKE 'direct:%' THEN 'direct:' || (
                    SELECT string_agg(u.uid, '|' ORDER BY u.uid COLLATE "C")
                    FROM (
                        SELECT COALESCE('ANDROID-CloudTAK-' || m.username, part) AS uid
                        FROM unnest(string_to_array(substr(r.key, 8), '|')) part
                            LEFT JOIN profile_canonical m ON part = 'ANDROID-CloudTAK-' || m.legacy
                    ) u
                )
                WHEN r.key LIKE 'broadcast:%' THEN 'broadcast:' || COALESCE(
                    (SELECT m.username FROM profile_canonical m WHERE m.legacy = substr(r.key, 11)),
                    substr(r.key, 11)
                )
                ELSE r.key
            END AS key
        FROM chatroom r
        WHERE r.key IS NOT NULL
    ) k;--> statement-breakpoint
DELETE FROM chat_message msg
    USING (
        SELECT e.message, row_number() OVER (
            PARTITION BY k.keep, e.system, e.external_id
            ORDER BY (k.keep = k.id) DESC, e.id
        ) AS n
        FROM chat_message_external e
            JOIN chatroom_rekey k ON k.id = e.chatroom
    ) d
    WHERE d.message = msg.id
        AND d.n > 1;--> statement-breakpoint
UPDATE chat_message_external e
    SET chatroom = k.keep
    FROM chatroom_rekey k
    WHERE e.chatroom = k.id
        AND k.keep <> k.id;--> statement-breakpoint
UPDATE chat_message msg
    SET chatroom = k.keep
    FROM chatroom_rekey k
    WHERE msg.chatroom = k.id
        AND k.keep <> k.id;--> statement-breakpoint
UPDATE chatroom_external e
    SET chatroom = k.keep
    FROM chatroom_rekey k
    WHERE e.chatroom = k.id
        AND k.keep <> k.id;--> statement-breakpoint
CREATE TEMP TABLE chatroom_member_rekey ON COMMIT DROP AS
    SELECT
        cm.id,
        COALESCE(k.keep, cm.chatroom) AS chatroom,
        COALESCE('ANDROID-CloudTAK-' || m.username, cm.uid) AS uid,
        COALESCE(m.username, cm.username) AS username,
        row_number() OVER (
            PARTITION BY COALESCE(k.keep, cm.chatroom), COALESCE('ANDROID-CloudTAK-' || m.username, cm.uid)
            ORDER BY cm.last_read DESC NULLS LAST, cm.id
        ) AS n,
        min(cm.joined) OVER (
            PARTITION BY COALESCE(k.keep, cm.chatroom), COALESCE('ANDROID-CloudTAK-' || m.username, cm.uid)
        ) AS joined
    FROM chatroom_member cm
        LEFT JOIN chatroom_rekey k ON k.id = cm.chatroom
        LEFT JOIN profile_canonical m ON cm.uid = 'ANDROID-CloudTAK-' || m.legacy;--> statement-breakpoint
DELETE FROM chatroom_member cm
    USING chatroom_member_rekey k
    WHERE cm.id = k.id
        AND k.n > 1;--> statement-breakpoint
UPDATE chatroom_member cm
    SET chatroom = k.chatroom, uid = k.uid, username = k.username, joined = k.joined
    FROM chatroom_member_rekey k
    WHERE cm.id = k.id
        AND (cm.chatroom, cm.uid, cm.username, cm.joined) IS DISTINCT FROM (k.chatroom, k.uid, k.username, k.joined);--> statement-breakpoint
DELETE FROM chatroom r
    USING chatroom_rekey k
    WHERE r.id = k.id
        AND k.keep <> k.id;--> statement-breakpoint
UPDATE chatroom r
    SET key = k.key
    FROM chatroom_rekey k
    WHERE r.id = k.id
        AND r.key <> k.key;--> statement-breakpoint
UPDATE chat_message msg
    SET sender_uid = 'ANDROID-CloudTAK-' || m.username
    FROM profile_canonical m
    WHERE msg.sender_uid = 'ANDROID-CloudTAK-' || m.legacy
        AND m.legacy <> m.username;--> statement-breakpoint
SELECT pg_temp.profile_repoint('chat_message_receipt', 'uid', 'ANDROID-CloudTAK-');--> statement-breakpoint
SELECT pg_temp.profile_repoint('chat_reaction', 'uid', 'ANDROID-CloudTAK-');--> statement-breakpoint
DO $$
DECLARE
    fk record;
BEGIN
    FOR fk IN
        SELECT c.conrelid::regclass AS tbl, a.attname AS col
        FROM pg_constraint c
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f'
            AND c.confrelid = 'public.profile'::regclass
            AND array_length(c.conkey, 1) = 1
        GROUP BY 1, 2
    LOOP
        PERFORM pg_temp.profile_repoint(fk.tbl, fk.col, '');
    END LOOP;
END
$$;--> statement-breakpoint
UPDATE connection_tokens
    SET username = lower(btrim(username))
    WHERE username <> lower(btrim(username));--> statement-breakpoint
DELETE FROM profile_passkey_challenges c
    USING profile_canonical m
    WHERE c.key = 'reg:' || m.legacy
        AND m.legacy <> m.username;--> statement-breakpoint
DELETE FROM profile p
    USING profile_canonical m
    WHERE p.username = m.legacy
        AND m.legacy <> m.username;--> statement-breakpoint
DROP FUNCTION pg_temp.profile_repoint(regclass, name, text);ALTER TABLE "profile" ADD COLUMN "uuid" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "external_id" text;--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_uuid_unique" UNIQUE("uuid");--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_external_id_unique" UNIQUE("external_id");--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_username_canonical" CHECK (username = lower(btrim(username)));