import { describe, expect, it } from 'vitest';

import { placeFoodPins } from './ai-photo-annotation-layout';

const food = {
    id: 'food',
    number: 1,
    name: 'Apple',
    calories: 45,
    protein: 0,
    fat: 0,
    carbs: 10,
    amountLabel: '90 g',
    centerX: 50,
    centerY: 50,
};
/* eslint-disable @typescript-eslint/no-magic-numbers -- Pixel sizes and crop coordinates are fixtures for the placement geometry. */
describe('photo pins', () => {
    it('falls back to the bounded centre when there is only room for one marker', () => {
        const pins = placeFoodPins([food, { ...food, number: 2 }], 1, { w: 42, h: 42 });
        expect(pins.map(({ x, y }) => [x, y])).toEqual([
            [50, 50],
            [50, 50],
        ]);
    });
    it('projects the cropped portrait onto the mobile pane', () => {
        const [pin] = placeFoodPins([{ ...food, centerY: 60 }], 0.75, { w: 300, h: 160 });
        expect(pin?.y).toBeCloseTo(75);
    });
    it('keeps crowded edge targets separated and on screen after resize', () => {
        for (const size of [
            { w: 280, h: 166 },
            { w: 350, h: 420 },
        ]) {
            const pins = placeFoodPins(
                Array.from({ length: 6 }, (_, i) => ({ ...food, number: i + 1, centerX: 1, centerY: 1 })),
                1.5,
                size,
            );
            expect(pins).toHaveLength(6);
            for (const [index, p] of pins.entries()) {
                expect((Math.min(p.x, 100 - p.x) * size.w) / 100).toBeGreaterThanOrEqual(20);
                expect((Math.min(p.y, 100 - p.y) * size.h) / 100).toBeGreaterThanOrEqual(20);
                for (const q of pins.slice(0, index)) {
                    expect(Math.hypot(((q.x - p.x) * size.w) / 100, ((q.y - p.y) * size.h) / 100)).toBeGreaterThan(41);
                }
            }
        }
    });
});
/* eslint-enable @typescript-eslint/no-magic-numbers -- End of geometry fixtures. */
