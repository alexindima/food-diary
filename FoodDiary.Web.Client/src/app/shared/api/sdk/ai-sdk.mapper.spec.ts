import { expect, it } from 'vitest';

import { foodVisionFromSdk } from './ai-sdk.mapper';

const choice = { action: 'add', label: 'Oil', nameEn: 'oil', nameLocal: 'масло', amount: 10, unit: 'g' };
const nutrition = { name: 'oil', amount: 10, unit: 'g', calories: 90, protein: 0, fat: 10, carbs: 0, fiber: 0, alcohol: 0 };
const question = {
    itemIndex: 0,
    question: 'Dressing?',
    options: [
        { ...choice, nutrition },
        { ...choice, amount: 0 },
    ],
};

it('preserves both the estimated dressing portion and an explicit zero option when translating clarifications', () => {
    const items = [{ nameEn: 'salad', amount: 120, unit: 'g', confidence: 1 }];
    expect(foodVisionFromSdk({ items, clarifications: [question] }).clarifications).toEqual([question]);
    expect(() => foodVisionFromSdk({ items, clarifications: [{ ...question, options: [{ ...choice, action: 'unknown' }] }] })).toThrow();
    expect(() =>
        foodVisionFromSdk({ items, clarifications: [{ ...question, options: [{ ...choice, nutrition: { name: 'oil' } }] }] }),
    ).toThrow();
});
