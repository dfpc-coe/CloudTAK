import { describe, expect, it } from 'vitest';

import { appendLoginCode } from './login-code.ts';

describe('appendLoginCode', () => {
    it('leaves the password unchanged without a code', () => {
        expect(appendLoginCode('hunter2', '')).toBe('hunter2');
        expect(appendLoginCode('hunter2', undefined)).toBe('hunter2');
        expect(appendLoginCode('hunter2', '   ')).toBe('hunter2');
    });

    it('appends the code with the default separator', () => {
        expect(appendLoginCode('hunter2', '123456')).toBe('hunter2;123456');
    });

    it('strips whitespace from the code', () => {
        expect(appendLoginCode('hunter2', ' 123 456 ')).toBe('hunter2;123456');
    });

    it('uses a custom or empty separator', () => {
        expect(appendLoginCode('hunter2', '123456', '')).toBe('hunter2123456');
        expect(appendLoginCode('hunter2', '123456', ':')).toBe('hunter2:123456');
    });

    it('does not trim the password', () => {
        expect(appendLoginCode(' pass ', '123456')).toBe(' pass ;123456');
    });
});
