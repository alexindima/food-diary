import { expect, it } from 'vitest';

import { addPlanSelection, type DraftItem } from './plan-draft';

it('keeps the plan unchanged when a recipe picker returns an empty batch', () => {
    const rows: DraftItem[] = [];
    const next = addPlanSelection(rows, { day: 1, mealType: 'Lunch', initialTab: 'Recipe' }, { type: 'Multiple', items: [] });
    expect(next).toBe(rows);
});
