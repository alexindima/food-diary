import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { PageOf } from '../../../../shared/models/page-of.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealPlanService } from '../../api/meal-plan.service';
import type { MealPlanSummary } from '../../models/meal-plan.data';
import { planDurationDaysFromStored } from '../../models/meal-plan-values';
import { MealPlanBookmarksFacade } from './meal-plan-bookmarks.facade';
import { MealPlanListFacade } from './meal-plan-list.facade';

const plan: MealPlanSummary = {
    id: entityId<'meal-plan'>('catalog'),
    name: 'Mediterranean day',
    dietType: 'Mediterranean',
    durationDays: planDurationDaysFromStored(1),
    isCurated: true,
    totalRecipes: 1,
};
const personalId = entityId<'meal-plan'>('personal');
const savedPage: PageOf<MealPlanSummary> = { data: [], page: 1, limit: 1, totalItems: 1, totalPages: 1 };

function setupBookmarks(): {
    bookmarks: MealPlanBookmarksFacade;
    plans: ReturnType<typeof signal<MealPlanSummary[]>>;
    api: Record<'getPage' | 'adopt' | 'deletePlan', ReturnType<typeof vi.fn>>;
    toast: Record<'success' | 'error', ReturnType<typeof vi.fn>>;
    retryPlans: ReturnType<typeof vi.fn>;
} {
    const api = { getPage: vi.fn().mockReturnValue(of(savedPage)), adopt: vi.fn(), deletePlan: vi.fn() };
    const toast = { success: vi.fn(), error: vi.fn() };
    const plans = signal([plan]);
    const retryPlans = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            MealPlanBookmarksFacade,
            { provide: MealPlanService, useValue: api },
            { provide: FdUiToastService, useValue: toast },
            { provide: MealPlanListFacade, useValue: { plans, retryPlans, isLoading: signal(false) } },
        ],
    });
    return { bookmarks: TestBed.inject(MealPlanBookmarksFacade), api, plans, toast, retryPlans };
}

describe('Meal plan bookmarks', () => {
    it('keeps the card available after a failed save and refreshes the counter even if its first read was pending', async () => {
        const { bookmarks, api, toast, retryPlans } = setupBookmarks();
        const previous = new Subject<PageOf<MealPlanSummary>>();
        api.getPage.mockReturnValueOnce(previous);
        api.adopt.mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of({ id: personalId }));
        TestBed.tick();
        expect(previous.observed).toBe(true);
        bookmarks.save(plan);
        expect(bookmarks.pendingId()).toBeNull();
        expect(toast.error).toHaveBeenCalledWith('MEAL_PLANS.ERROR_ADOPT');
        expect(retryPlans).not.toHaveBeenCalled();
        bookmarks.save(plan);
        TestBed.tick();
        expect(previous.observed).toBe(false);
        expect(api.getPage).toHaveBeenLastCalledWith(undefined, 1, 1, false);
        expect(toast.success).toHaveBeenCalledWith('MEAL_PLANS.CATALOG_UI.SAVED');
        expect(retryPlans).toHaveBeenCalledOnce();
        await vi.waitFor(() => {
            expect(bookmarks.savedCount()).toBe(1);
        });
    });

    it('deletes an active plan only with the revision displayed at confirmation', () => {
        const { bookmarks, api, plans, retryPlans, toast } = setupBookmarks();
        const saved = { ...plan, savedPlanId: personalId, isActive: true, scheduleRevision: 'original' };
        plans.set([saved]);
        api.deletePlan.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        const removed = vi.fn();
        bookmarks.remove(saved, removed);
        expect(api.deletePlan).toHaveBeenCalledExactlyOnceWith(personalId, 'original');
        expect(toast.error).toHaveBeenCalledWith('MEAL_PLANS.UI.SCHEDULE_CONFLICT');
        expect(retryPlans).toHaveBeenCalledOnce();
        expect(removed).not.toHaveBeenCalled();
    });

    it('keeps a saved plan and releases the action after a failed removal', () => {
        const { bookmarks, api, plans, retryPlans, toast } = setupBookmarks();
        const saved = { ...plan, savedPlanId: personalId };
        plans.set([saved]);
        api.deletePlan.mockReturnValue(throwError(() => new Error('Offline')));
        const removed = vi.fn();
        bookmarks.remove(saved, removed);
        expect(api.deletePlan).toHaveBeenCalledExactlyOnceWith(personalId, 'none');
        expect(toast.error).toHaveBeenCalledWith('MEAL_PLANS.ERROR_DELETE');
        expect(bookmarks.pendingId()).toBeNull();
        expect(removed).not.toHaveBeenCalled();
        expect(retryPlans).not.toHaveBeenCalled();
    });

    it('does not silently treat an active plan with a missing revision as inactive', () => {
        const { bookmarks, api, plans, retryPlans } = setupBookmarks();
        const saved = { ...plan, savedPlanId: personalId, isActive: true };
        plans.set([saved]);
        bookmarks.remove(saved, vi.fn());
        expect(api.deletePlan).not.toHaveBeenCalled();
        expect(retryPlans).toHaveBeenCalledOnce();
    });

    it('does not adopt a saved plan or remove a different copy after the card changes', () => {
        const { bookmarks, api, plans } = setupBookmarks();
        const saved = { ...plan, savedPlanId: personalId };
        plans.set([saved]);
        bookmarks.save(saved);
        plans.set([{ ...plan, savedPlanId: entityId<'meal-plan'>('replacement') }]);
        bookmarks.remove(saved, vi.fn());
        expect(api.adopt).not.toHaveBeenCalled();
        expect(api.deletePlan).not.toHaveBeenCalled();
    });
});
