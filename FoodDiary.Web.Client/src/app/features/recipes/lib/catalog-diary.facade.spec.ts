import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { AuthService } from '../../../services/auth.service';
import type { MealManageDto } from '../../../shared/models/meal.data';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { MEAL_ACTIONS } from '../../meals/contracts/meal-actions';
import { CatalogDiaryFacade } from './catalog-diary.facade';
import { publicRecipeFixture } from './public-recipe.test-helper';

const HALF_PORTION = 0.5;
const recipe = { ...publicRecipeFixture(), missingIngredientCount: 0, servingRevision: 'original' };
const balance = { calories: 120, protein: 8, fat: 4, carbs: 15 };

const owner = signal<string | null>('first');
const create = vi.fn<(data: MealManageDto, key: string) => Observable<unknown>>();
const afterClosed = vi.fn<() => Observable<number | undefined>>();
const close = vi.fn();
const open = vi.fn();
const toast = { success: vi.fn(), error: vi.fn() };
const ensureHealthConsentAsync = vi.fn();
let diary: CatalogDiaryFacade;
let changes: NutritionDataInvalidationService;

beforeEach(() => {
    owner.set('first');
    create.mockReset().mockReturnValue(of({}));
    afterClosed.mockReset().mockReturnValue(of(HALF_PORTION));
    close.mockClear();
    open.mockReset().mockReturnValue({ afterClosed, close });
    toast.success.mockClear();
    toast.error.mockClear();
    ensureHealthConsentAsync.mockReset().mockResolvedValue(true);
    TestBed.configureTestingModule({
        providers: [
            CatalogDiaryFacade,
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
    it('saves the chosen portion with the displayed recipe revision and refreshes the daily balance once', async () => {
        const saving = diary.chooseAsync(recipe, balance, 1);
        expect(diary.busy()).toBe(true);
        await diary.chooseAsync(recipe, balance, 1);
        expect(await saving).toBe(false);
        expect(open).toHaveBeenCalledExactlyOnceWith(
            expect.anything(),
            expect.objectContaining({ data: { recipe, remaining: balance, portions: 1 } }),
        );
        expect(create).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({
                isNutritionAutoCalculated: true,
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
        const choice = new Subject<number>();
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
        choice.next(HALF_PORTION);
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
