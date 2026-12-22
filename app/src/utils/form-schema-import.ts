export interface FormSchemaImport {
    name: string;
    description: string;
    schema: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Parse the text of a JSON Schema file into the parts of a Core Form - the
 * root title & description become the Form name & description and the
 * remainder its schema. Only object schemas can be rendered as a Form.
 */
export function parseFormSchema(text: string): FormSchemaImport {
    let parsed: unknown;

    try {
        parsed = JSON.parse(text);
    } catch (err) {
        throw new Error(`File is not valid JSON: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
    }

    if (!isRecord(parsed)) throw new Error('JSON Schema must be a JSON object');

    const { $schema, $id, title, description, ...schema } = parsed;
    void $schema;
    void $id;

    if (schema.type !== undefined && schema.type !== 'object') {
        throw new Error('JSON Schema must have a root type of "object"');
    }

    if (!isRecord(schema.properties)) {
        throw new Error('JSON Schema must define an object of "properties"');
    }

    for (const [name, prop] of Object.entries(schema.properties)) {
        if (!isRecord(prop)) throw new Error(`Property "${name}" must be a JSON Schema object`);
    }

    if (schema.required !== undefined && (
        !Array.isArray(schema.required)
        || schema.required.some((name) => typeof name !== 'string')
    )) {
        throw new Error('JSON Schema "required" must be an array of property names');
    }

    return {
        name: typeof title === 'string' ? title.trim() : '',
        description: typeof description === 'string' ? description : '',
        schema: {
            ...schema,
            type: 'object',
            required: schema.required ?? [],
        },
    };
}
