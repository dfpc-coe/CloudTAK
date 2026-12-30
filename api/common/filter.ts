import { Type, Static } from '@sinclair/typebox';
import CoT, { CoTParser } from '@tak-ps/node-cot';
import Err from '@openaddresses/batch-error';
import query, { validateQuery, isQueryLimit } from './query.js';

const MAX_SUSPENDED = 1000;

export const FilterContainerQuery = Type.Object({
    name: Type.Optional(Type.String()),
    query: Type.String(),
});

export const FilterContainer = Type.Object({
    queries: Type.Optional(Type.Array(FilterContainerQuery)),
});

/**
 * Filter COT markers by a given set of filters
 * @class
 */
export default class Filter {
    /** Queries that exceeded an evaluation limit - these match everything until the process restarts */
    static suspended = new Set<string>();

    /** Queries that have already had an evaluation error logged */
    static errored = new Set<string>();

    /**
     * Return if a given feature matches a set of Queries
     *
     * @param filters       Filter Container
     * @param feature       GeoJSON Feature
     * @returns             GeoJSON Feature
     */
    static async test(
        filters: Static<typeof FilterContainer>,
        cot: CoT,
    ): Promise<boolean> {
        if (!filters.queries) return false;

        const feature = await CoTParser.to_geojson(cot);

        try {
            for (const q of filters.queries) {
                if (this.suspended.has(q.query)) return true;

                try {
                    if (await query(q.query).evaluate(feature) === true) {
                        return true;
                    }
                } catch (err) {
                    if (isQueryLimit(err)) {
                        console.error(`Filter query suspended after exceeding an evaluation limit: ${q.query}`);
                        if (this.suspended.size >= MAX_SUSPENDED) this.suspended.clear();
                        this.suspended.add(q.query);
                        return true;
                    }

                    if (!this.errored.has(q.query)) {
                        if (this.errored.size >= MAX_SUSPENDED) this.errored.clear();
                        this.errored.add(q.query);
                        console.error(`Filter query failed to evaluate, feature withheld: ${q.query}: ${(err as { message?: string })?.message ?? String(err)}`);
                    }

                    return true;
                }
            }

            return false;
        } catch (err) {
            if (err instanceof Error) {
                throw new Err(400, err, err.message);
            } else {
                throw new Err(400, new Error(String(err)), String(err));
            }
        }
    }

    static validate(filters: Static<typeof FilterContainer>) {
        try {
            if (filters.queries) {
                for (const q of filters.queries) {
                    validateQuery(q.query);
                }
            }

            return true;
        } catch (err) {
            if (err instanceof Err) {
                throw err;
            } else if (err instanceof Error) {
                throw new Err(400, err, err.message);
            } else {
                throw new Err(400, new Error(String(err)), String(err));
            }
        }
    }
}
