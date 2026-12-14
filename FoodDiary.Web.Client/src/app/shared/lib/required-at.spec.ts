import { describe, expect, it } from 'vitest';

import { requiredAt } from './required-at';

describe('requiredAt', () => {
    it('preserves zero and null when they are stored values', () => {
        const entries = [0, null] as const;
        expect(requiredAt(entries, 0)).toBe(0);
        expect(requiredAt(entries, 1)).toBeNull();
    });

    it.each([-1, 2])('reports the invalid index %i and the collection length', index => {
        expect(() => requiredAt(['a', 'b'], index)).toThrow(
            new RangeError(`Missing element at index ${index} in a collection of length 2.`),
        );
    });
});
