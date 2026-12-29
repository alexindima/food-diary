import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { AuthService } from '../../../services/auth.service';
import type { MealManageDto } from '../../../shared/models/meal.data';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { MEAL_ACTIONS } from '../../meals/contracts/meal-actions';
import type { CatalogPortionData, CatalogPortionSelection } from '../dialogs/catalog-portion/catalog-portion';
import { CatalogDiaryFacade } from './catalog-diary.facade';
import { CatalogGoalsFacade } from './catalog-goals.facade';
import { publicRecipeFixture } from './public-recipe.test-helper';

const HALF_PORTION = 0.5;
const THREE_QUARTERS = 0.75;
const recipe = { ...publicRecipeFixture(), missingIngredientCount: 0, servingRevision: 'original' };
const balance = { calories: 120, protein: 8, fat: 4, carbs: 15 };
const selection: CatalogPortionSelection = { portions: HALF_PORTION, mealType: 'DINNER' };
const day = signal(new Date());
const zone = signal<string | null>(null);

const owner = signal<string | null>('first');
const create = vi.fn<(data: MealManageDto, key: string) => Observable<unknown>>();
const afterClosed = vi.fn<() => Observable<CatalogPortionSelection | undefined>>();
const close = vi.fn();
const open = vi.fn<(component: unknown, config: { data: CatalogPortionData }) => unknown>();
const toast = { success: vi.fn(), error: vi.fn(), info: vi.fn() };
const ensureHealthConsentAsync = vi.fn();
let diary: CatalogDiaryFacade;
let changes: NutritionDataInvalidationService;

beforeEach(() => {
    owner.set('first');
    day.set(new Date());
    zone.set(null);
    create.mockReset().mockReturnValue(of({}));
    afterClosed.mockReset().mockReturnValue(of(selection));
    close.mockClear();
    open.mockReset().mockReturnValue({ afterClosed, close });
    toast.success.mockClear();
    toast.error.mockClear();
    toast.info.mockClear();
    ensureHealthConsentAsync.mockReset().mockResolvedValue(true);
    TestBed.configureTestingModule({
        providers: [
            CatalogDiaryFacade,
            { provide: CatalogGoalsFacade, useValue: { day, zone } },
            { provide: AuthService, useValue: { isAuthenticated: (): boolean => owner() !== null, getUserId: owner } },
            { provide: MEAL_ACTIONS, useValue: { create } },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: PrivacyConsentFacade, useValue: { ensureHealthConsentAsync } },
            { provide: FdUiToastService, useValue: toast },
            { provide: TranslateService, useValue: { instant: (key: string): string => key } },
        ],
    });

    diary = TestBed.inject(CatalogDiaryFacade);
    changes = TestBed.inject(NutritionDataInvalidationService);
    TestBed.tick();
});

describe('CatalogDiaryFacade', () => {
    it('sends no invented revision for an unversioned card and refreshes it when the diary rejects the missing revision', async () => {
        const unversioned = { ...publicRecipeFixture(), missingIngredientCount: 0 };
        create.mockReturnValueOnce(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Recipe.ServingConflict' } })),
        );
        expect(await diary.chooseAsync(unversioned, balance, HALF_PORTION)).toBe(true);
        const [data] = requiredItem(create.mock.calls, 0);
        const item = requiredItem(data.items, 0);
        expect(item.expectedRecipeRevision).toBeUndefined();
        expect(item.amount).toBe(HALF_PORTION);
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('NUTRITION_COMPLETENESS.SERVING_CHANGED');
        expect(changes.mealsVersion()).toBe(0);
    });

    it('saves the chosen portion with the displayed recipe revision and refreshes the daily balance once', async () => {
        const saving = diary.chooseAsync(recipe, balance, 1);
        expect(diary.busy()).toBe(true);
        await diary.chooseAsync(recipe, balance, 1);
        expect(await saving).toBe(false);
        expect(open).toHaveBeenCalledOnce();
        expect(requiredItem(open.mock.calls, 0)[1].data).toMatchObject({ recipe, remaining: balance, portions: 1 });
        expect(create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                isNutritionAutoCalculated: true,
                mealType: 'DINNER',
                items: [{ recipeId: recipe.id, productId: null, amount: HALF_PORTION, expectedRecipeRevision: recipe.servingRevision }],
            }),
            expect.stringMatching(/.+/),
        );
        expect(requiredItem(create.mock.calls, 0)[0].date).toBeInstanceOf(Date);
        expect(changes.statisticsVersion()).toBe(1);
        expect(changes.mealsVersion()).toBe(1);
        expect(toast.success).toHaveBeenCalledOnce();
        expect(diary.busy()).toBe(false);
    });
});

describe('CatalogDiaryFacade retry identity', () => {
    it('starts a new operation when the chosen quarter portion changes on retry', async () => {
        create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        afterClosed.mockReturnValueOnce(of({ ...selection, portions: THREE_QUARTERS }));
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        const [data, key] = requiredItem(create.mock.calls, 1);
        expect(requiredItem(data.items, 0).amount).toBe(THREE_QUARTERS);
        expect(key).not.toBe(requiredItem(create.mock.calls, 0)[1]);
    });

    it('does not reuse the unconfirmed dinner request for another meal type', async () => {
        create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        afterClosed.mockReturnValueOnce(of({ ...selection, mealType: 'LUNCH' }));
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        const [data, key] = requiredItem(create.mock.calls, 1);
        expect(data.mealType).toBe('LUNCH');
        expect(key).not.toBe(requiredItem(create.mock.calls, 0)[1]);
    });

    it.each([
        new HttpErrorResponse({ status: HttpStatusCode.RequestTimeout }),
        new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Idempotency.InProgress' } }),
        Object.assign(new Error('Request timed out'), { name: 'TimeoutError' }),
    ])('retries uncertain requests with the same timestamp and key but gives the next meal a new key (%#)', async failure => {
        create.mockReturnValueOnce(throwError(() => failure));
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        const [payload, key] = requiredItem(create.mock.calls, 0);
        expect(changes.statisticsVersion()).toBe(0);
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('QUICK_MEAL.SAVE_ERROR');
        expect(diary.busy()).toBe(false);
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        expect(create).toHaveBeenNthCalledWith(2, payload, key);
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        expect(requiredItem(create.mock.calls, 2)[1]).not.toBe(key);
        expect(changes.statisticsVersion()).toBe(2);
    });

    it('replays the same operation only after health consent has been granted', async () => {
        create.mockReturnValueOnce(
            throwError(
                () => new HttpErrorResponse({ status: HttpStatusCode.Forbidden, error: { error: 'Privacy.HealthConsentRequired' } }),
            ),
        );
        await diary.chooseAsync(recipe, null, HALF_PORTION);
        expect(ensureHealthConsentAsync).toHaveBeenCalledOnce();
        expect(create).toHaveBeenCalledTimes(2);
        expect(requiredItem(create.mock.calls, 1)).toEqual(requiredItem(create.mock.calls, 0));
        expect(changes.statisticsVersion()).toBe(1);
    });

    it.each([
        new HttpErrorResponse({ status: HttpStatusCode.Forbidden, error: { error: 'Privacy.HealthConsentRequired' } }),
        new HttpErrorResponse({ status: HttpStatusCode.BadRequest }),
    ])('drops rejected data and uses a fresh operation on another attempt (%#)', async failure => {
        create.mockReturnValueOnce(throwError(() => failure));
        ensureHealthConsentAsync.mockResolvedValue(false);
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        const [payload, key] = requiredItem(create.mock.calls, 0);
        expect(create).toHaveBeenCalledOnce();
        expect(changes.statisticsVersion()).toBe(0);
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        const [next, nextKey] = requiredItem(create.mock.calls, 1);
        expect(nextKey).not.toBe(key);
        expect(next.date).not.toBe(payload.date);
    });
});

function setClockBeforeTokyoMidnight(): void {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-29T14:59:00Z'));
    zone.set('Asia/Tokyo');
    day.set(new Date('2026-12-29T00:00:00'));
    TestBed.tick();
}

describe('CatalogDiaryFacade profile day', () => {
    beforeEach(setClockBeforeTokyoMidnight);

    afterEach(() => {
        vi.useRealTimers();
    });

    it('uses the card meal type even at snack time and saves the confirmed quarter portion without rounding', async () => {
        const suggested = { ...recipe, recommendedPortions: THREE_QUARTERS, alternatePortions: HALF_PORTION };
        afterClosed.mockReturnValueOnce(of({ mealType: 'LUNCH', portions: THREE_QUARTERS }));
        await diary.chooseAsync(suggested, balance, THREE_QUARTERS, 'LUNCH');
        expect(requiredItem(open.mock.calls, 0)[1].data).toEqual({
            recipe: suggested,
            remaining: balance,
            portions: THREE_QUARTERS,
            mealType: 'LUNCH',
        });
        const [payload] = requiredItem(create.mock.calls, 0);
        expect(payload.mealType).toBe('LUNCH');
        expect(requiredItem(payload.items, 0)).toEqual({
            recipeId: recipe.id,
            productId: null,
            amount: THREE_QUARTERS,
            expectedRecipeRevision: recipe.servingRevision,
        });
    });

    it('suggests the meal for profile time while storing the true instant and explicit choice', async () => {
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        expect(requiredItem(open.mock.calls, 0)[1].data.mealType).toBe('SNACK');
        const [payload] = requiredItem(create.mock.calls, 0);
        expect(payload.date.toISOString()).toBe('2026-12-29T14:59:00.000Z');
        expect(payload.mealType).toBe('DINNER');
        zone.set('America/New_York');
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        expect(requiredItem(open.mock.calls, 1)[1].data.mealType).toBe('BREAKFAST');
    });

    it('closes the old preview at profile midnight and waits for a fresh confirmation', async () => {
        const choice = new Subject<CatalogPortionSelection>();
        afterClosed.mockReturnValueOnce(choice);
        const result = diary.chooseAsync(recipe, balance, 1);
        await vi.waitFor(() => {
            expect(choice.observed).toBe(true);
        });
        vi.setSystemTime(new Date('2026-12-29T15:01:00Z'));
        day.set(new Date('2026-12-30T00:00:00'));
        TestBed.tick();
        await result;
        expect(close).toHaveBeenCalledOnce();
        expect(toast.info).toHaveBeenCalledExactlyOnceWith('PUBLIC_RECIPES.PORTION.DAY_CHANGED');
        expect(create).not.toHaveBeenCalled();
        expect(diary.busy()).toBe(false);
        const fresh = { ...balance, calories: 900 };
        await diary.chooseAsync(recipe, fresh, 1);
        expect(requiredItem(open.mock.calls, 1)[1].data.remaining).toEqual(fresh);
        expect(create).toHaveBeenCalledOnce();
    });

    it('rejects a stale confirmation before a suspended tab has ticked its midnight timer', async () => {
        afterClosed.mockImplementationOnce(() => {
            vi.setSystemTime(new Date('2026-12-29T15:00:01Z'));
            return of(selection);
        });
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        expect(toast.info).toHaveBeenCalledExactlyOnceWith('PUBLIC_RECIPES.PORTION.DAY_CHANGED');
        expect(create).not.toHaveBeenCalled();
    });

    it('uses a fresh operation after midnight in the profile zone, even when UTC is still on the previous date', async () => {
        create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        vi.setSystemTime(new Date('2026-12-29T15:01:00Z'));
        day.set(new Date('2026-12-30T00:00:00'));
        TestBed.tick();
        await diary.chooseAsync(recipe, balance, HALF_PORTION);
        const [payload, key] = requiredItem(create.mock.calls, 1);
        expect(payload.date.toISOString()).toBe('2026-12-29T15:01:00.000Z');
        expect(key).not.toBe(requiredItem(create.mock.calls, 0)[1]);
    });
});

describe('CatalogDiaryFacade authentication changes', () => {
    it('discards the previous portion preview when the owner changes during lazy loading', async () => {
        const loading = diary.chooseAsync(recipe, balance, HALF_PORTION);
        expect(diary.busy()).toBe(true);
        owner.set('second');
        TestBed.tick();
        expect(await loading).toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
        expect(diary.busy()).toBe(false);
        await diary.chooseAsync(recipe, null, 1);
        expect(requiredItem(open.mock.calls, 0)[1].data.remaining).toBeNull();
        expect(create).toHaveBeenCalledOnce();
    });

    it('does not open the diary after sign-out', async () => {
        owner.set(null);
        TestBed.tick();
        expect(await diary.chooseAsync(recipe, balance, HALF_PORTION)).toBe(false);
        expect(open).not.toHaveBeenCalled();
        expect(create).not.toHaveBeenCalled();
        expect(diary.busy()).toBe(false);
    });

    it('does not publish a confirmed save if the user signs out before its completion callback runs', async () => {
        const response = new Subject<unknown>();
        create.mockReturnValueOnce(response);
        const saving = diary.chooseAsync(recipe, balance, HALF_PORTION);
        await vi.waitFor(() => {
            expect(response.observed).toBe(true);
        });
        response.next({});
        owner.set(null);
        TestBed.tick();
        await saving;
        expect(changes.statisticsVersion()).toBe(0);
        expect(changes.mealsVersion()).toBe(0);
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
        expect(diary.busy()).toBe(false);
    });
});

describe('CatalogDiaryFacade account isolation', () => {
    it('drops uncertain requests on account change even after the original user returns', async () => {
        create.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 0 })));
        await diary.chooseAsync(recipe, null, HALF_PORTION);
        owner.set('second');
        TestBed.tick();
        owner.set('first');
        TestBed.tick();
        await diary.chooseAsync(recipe, null, HALF_PORTION);
        expect(requiredItem(create.mock.calls, 1)[1]).not.toBe(requiredItem(create.mock.calls, 0)[1]);
    });

    it('does not write a cancelled or previous account selection', async () => {
        const choice = new Subject<CatalogPortionSelection>();
        afterClosed.mockReturnValueOnce(of(undefined)).mockReturnValueOnce(choice);
        await diary.chooseAsync(recipe, null, 1);
        const pending = diary.chooseAsync(recipe, balance, HALF_PORTION);
        await vi.waitFor(() => {
            expect(choice.observed).toBe(true);
        });
        owner.set('second');
        TestBed.tick();
        expect(close).toHaveBeenCalledOnce();
        expect(choice.observed).toBe(false);
        choice.next(selection);
        await pending;
        expect(create).not.toHaveBeenCalled();
        expect(changes.statisticsVersion()).toBe(0);
        expect(diary.busy()).toBe(false);
    });

    it('does not publish a late response to another account', async () => {
        const response = new Subject<unknown>();
        create.mockReturnValueOnce(response);
        const saving = diary.chooseAsync(recipe, null, 1);
        await vi.waitFor(() => {
            expect(response.observed).toBe(true);
        });
        owner.set('second');
        TestBed.tick();
        expect(response.observed).toBe(false);
        response.next({});
        await saving;
        expect(changes.statisticsVersion()).toBe(0);
        expect(toast.success).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('requests fresh recipes on a serving conflict and uses a new key for the revised serving', async () => {
        create.mockReturnValueOnce(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict, error: { error: 'Recipe.ServingConflict' } })),
        );
        expect(await diary.chooseAsync(recipe, balance, HALF_PORTION)).toBe(true);
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('NUTRITION_COMPLETENESS.SERVING_CHANGED');
        expect(changes.statisticsVersion()).toBe(0);
        const revised = { ...recipe, servingRevision: 'revised' };
        expect(await diary.chooseAsync(revised, balance, HALF_PORTION)).toBe(false);
        const [data, key] = requiredItem(create.mock.calls, 1);
        expect(requiredItem(data.items, 0).expectedRecipeRevision).toBe(revised.servingRevision);
        expect(key).not.toBe(requiredItem(create.mock.calls, 0)[1]);
    });
});
