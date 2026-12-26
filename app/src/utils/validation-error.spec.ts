import { describe, expect, it } from 'vitest';
import { validationErrorMessage } from './validation-error.ts';

const message = 'Validation Error POST /basemap';

describe('validationErrorMessage', () => {
    it('names each rejected value, using the form label when there is one', () => {
        expect(validationErrorMessage({
            message,
            messages: [{
                type: 'Body',
                errors: [
                    { instancePath: '/tilesize', message: 'must be >= 256' },
                    { instancePath: '/bounds/0', message: 'must be number' },
                ],
            }],
        }, { tilesize: 'Tile Size' })).toBe('Tile Size must be >= 256, bounds.0 must be number');
    });

    it('keeps a message about the body as a whole', () => {
        expect(validationErrorMessage({
            message,
            messages: [{ errors: [{ instancePath: '', message: "must have required property 'url'" }] }],
        })).toBe("must have required property 'url'");
    });

    it('falls back to the error message when there are no details', () => {
        expect(validationErrorMessage({ message })).toBe(message);
        expect(validationErrorMessage({ message, messages: [] })).toBe(message);
    });
});
