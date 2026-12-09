UPDATE "settings"
	SET "value" = (
		SELECT COALESCE(jsonb_agg(
			CASE WHEN jsonb_typeof("entry") = 'string'
				THEN jsonb_build_object('origin', "entry")
				ELSE "entry"
			END
		), '[]'::jsonb)::text
		FROM jsonb_array_elements("settings"."value"::jsonb) AS "entry"
	)
	WHERE "key" = 'proxy::whitelist';
