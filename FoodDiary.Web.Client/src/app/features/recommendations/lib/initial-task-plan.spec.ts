import { of } from 'rxjs';
import { expect, it } from 'vitest';

import { utcInstant } from '../../../shared/models/semantics/date-value';
import { InitialTaskPlan } from './initial-task-plan';

it('discards a late calendar snapshot after either boundary changes', () => {
    const week = { fromUtc: utcInstant('2026-03-23T00:00:00Z'), toUtc: utcInstant('2026-03-30T00:00:00Z') };
    const request = of({ hasTasks: false, nearest: null, scheduled: [], undated: [] });
    const plan = new InitialTaskPlan(week, request);
    expect(plan.take('scheduled', { ...week, toUtc: utcInstant('2026-03-29T23:00:00Z') })).toBeUndefined();
    expect(plan.take('scheduled', week)).toBeUndefined();
    expect(new InitialTaskPlan(week, request).take('scheduled', { ...week, fromUtc: week.toUtc })).toBeUndefined();
});
