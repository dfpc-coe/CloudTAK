import jsonata from '@tak-ps/jsonata';
import { RE2JS } from 're2js';

export const QUERY_TIMEOUT = 100;
export const QUERY_STACK = 256;
export const QUERY_SEQUENCE = 100000;

/** Linear time stand-in for the RegExp surface JSONata uses */
class LinearRegExp {
    lastIndex = 0;
    #re: RE2JS;

    constructor(source: RegExp) {
        let flags = 0;
        if (source.flags.includes('i')) flags |= RE2JS.CASE_INSENSITIVE;
        if (source.flags.includes('m')) flags |= RE2JS.MULTILINE;

        this.#re = RE2JS.compile(source.source, flags);
    }

    exec(str: string): RegExpExecArray | null {
        const matcher = this.#re.matcher(str);
        if (!matcher.find(this.lastIndex)) return null;

        const match: Array<string | undefined> = [];
        for (let i = 0; i <= matcher.groupCount(); i++) {
            match.push(matcher.group(i) ?? undefined);
        }

        this.lastIndex = matcher.end();

        return Object.assign(match, { index: matcher.start(), input: str }) as RegExpExecArray;
    }
}

function regexes(node: unknown, found: RegExp[] = []): RegExp[] {
    if (!node || typeof node !== 'object') return found;

    if (Array.isArray(node)) {
        for (const child of node) regexes(child, found);
        return found;
    }

    const { type, value } = node as { type?: unknown; value?: unknown };
    if (type === 'regex' && value instanceof RegExp) found.push(value);

    for (const child of Object.values(node)) regexes(child, found);

    return found;
}

/** Did the query fail because it exceeded an evaluation limit */
export function isQueryLimit(err: unknown): boolean {
    if (!err || typeof err !== 'object' || !('code' in err)) return false;
    return err.code === 'D1011' || err.code === 'D1012' || err.code === 'D2015';
}

/**
 * Compile a JSONata query with bounded evaluation time, recursion depth &
 * sequence length, and regular expressions matched in linear time
 */
export default function query(expression: string): jsonata.Expression {
    return jsonata(expression, {
        timeout: QUERY_TIMEOUT,
        stack: QUERY_STACK,
        sequence: QUERY_SEQUENCE,
        RegexEngine: LinearRegExp as unknown as RegExpConstructor,
    });
}

/** Throw if a JSONata query cannot be parsed or uses an unsupported regular expression */
export function validateQuery(expression: string): void {
    for (const re of regexes(query(expression).ast())) {
        try {
            new LinearRegExp(re);
        } catch (err) {
            throw new Error(`Unsupported regular expression ${String(re)}: ${err instanceof Error ? err.message : String(err)}`);
        }
    }
}
