import { describe, it, expect } from 'vitest';
import { parseFormSchema } from './form-schema-import.ts';

describe('parseFormSchema', () => {
    it('splits the title & description from the schema', () => {
        const res = parseFormSchema(JSON.stringify({
            $schema: 'https://json-schema.org/draft/2020-12/schema',
            $id: 'https://example.com/subject.json',
            title: ' Subject ',
            description: 'Missing Subject',
            type: 'object',
            required: ['name'],
            additionalProperties: false,
            properties: {
                name: { type: 'string' },
                age: { type: 'integer' },
            },
        }));

        expect(res).toEqual({
            name: 'Subject',
            description: 'Missing Subject',
            schema: {
                type: 'object',
                required: ['name'],
                additionalProperties: false,
                properties: {
                    name: { type: 'string' },
                    age: { type: 'integer' },
                },
            },
        });
    });

    it('defaults the type, required, name & description', () => {
        expect(parseFormSchema('{"properties":{}}')).toEqual({
            name: '',
            description: '',
            schema: { type: 'object', required: [], properties: {} },
        });
    });

    it('rejects files that are not an object JSON Schema', () => {
        expect(() => parseFormSchema('{')).toThrow(/not valid JSON/);
        expect(() => parseFormSchema('[]')).toThrow(/JSON object/);
        expect(() => parseFormSchema('{"type":"string"}')).toThrow(/root type/);
        expect(() => parseFormSchema('{"type":"object"}')).toThrow(/properties/);
        expect(() => parseFormSchema('{"properties":{"a":true}}')).toThrow(/Property "a"/);
        expect(() => parseFormSchema('{"properties":{},"required":"a"}')).toThrow(/required/);
    });
});
