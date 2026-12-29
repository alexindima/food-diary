import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { MealPlanService } from '../api/meal-plan.service';
import type { MealPlan } from '../models/meal-plan.data';
import { planDurationDays } from '../models/meal-plan-values';
import type { PersonalPlanPreview } from '../models/personal-plan';
import { PersonalPlanFacade } from './personal-plan.facade';

const DAYS_PER_WEEK = 7;
const draft = { name: 'Week', meals: [{ day: 1, mealType: 'Lunch', servings: 2, recipeId: 'soup' }] };
const plan: MealPlan = {
    id: entityId<'meal-plan'>('plan-1'),
    name: 'Week',
    dietType: 'Balanced',
    durationDays: planDurationDays(DAYS_PER_WEEK),
    isCurated: false,
    days: [],
};
const preview = { revision: 'r1', ingredients: [], plan };
function setup(): {
    service: { previewPersonal: ReturnType<typeof vi.fn>; createPersonal: ReturnType<typeof vi.fn> };
    facade: PersonalPlanFacade;
} {
    const service = { previewPersonal: vi.fn().mockReturnValue(of(preview)), createPersonal: vi.fn().mockReturnValue(of(plan)) };
    TestBed.configureTestingModule({ providers: [PersonalPlanFacade, { provide: MealPlanService, useValue: service }] });
    return { service, facade: TestBed.inject(PersonalPlanFacade) };
}

describe('PersonalPlanFacade', () => {
    it('ignores duplicate reviews and lets the user retry a failed preview', () => {
        const { facade, service } = setup();
        const pending = new Subject<PersonalPlanPreview>();
        service.previewPersonal.mockReturnValueOnce(pending);
        facade.review(draft);
        facade.review(draft);
        expect(service.previewPersonal).toHaveBeenCalledTimes(1);
        pending.error(new Error('Preview unavailable'));
        expect(facade.failed()).toBe(true);
        expect(facade.busy()).toBe(false);
        facade.confirm('invalid');
        expect(service.createPersonal).not.toHaveBeenCalled();
        facade.review(draft);
        expect(facade.failed()).toBe(false);
        expect(facade.preview()).toEqual(preview);
        facade.confirm('key');
        facade.review(draft);
        expect(service.previewPersonal).toHaveBeenCalledTimes(2);
        expect(facade.saved()).toEqual(plan);
    });

    it('only saves on explicit confirmation of a current preview, once', () => {
        const { facade, service } = setup();
        facade.confirm('key');
        facade.review(draft);
        expect(service.createPersonal).not.toHaveBeenCalled();
        facade.confirm('key');
        facade.confirm('key');
        expect(service.createPersonal).toHaveBeenCalledExactlyOnceWith(draft, 'r1', 'key');
        expect(facade.saved()).toEqual(plan);
    });
    it('discards stale and invalidated previews, including delayed responses', () => {
        const { facade, service } = setup();
        const pending = new Subject<PersonalPlanPreview>();
        service.previewPersonal.mockReturnValueOnce(pending);
        facade.review(draft);
        facade.reset();
        pending.next(preview);
        expect(facade.preview()).toBeNull();
        expect(facade.busy()).toBe(false);
        facade.review(draft);
        expect(facade.preview()).toEqual(preview);
        TestBed.inject(SessionEventsService).notifySessionEnded();
        facade.confirm('key');
        expect(facade.preview()).toBeNull();
        expect(service.createPersonal).not.toHaveBeenCalled();
    });
    it('requires a new preview after a revision conflict', () => {
        const { facade, service } = setup();
        service.createPersonal.mockReturnValueOnce(throwError(() => new Error('Conflict')));
        facade.review(draft);
        facade.confirm('key');
        facade.confirm('key');
        expect(facade.failed()).toBe(true);
        expect(facade.preview()).toBeNull();
        expect(service.createPersonal).toHaveBeenCalledTimes(1);
    });
});
