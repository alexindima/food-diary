import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import {
    createEmptyProductSnapshot,
    createEmptyRecipeSnapshot,
    type Meal,
    type MealAiItem,
    mealItemFromStored,
    type MealOverview,
} from '../../../../shared/models/meal.data';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { RecipeVisibility } from '../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealService } from '../../api/meal.service';
import { MealRepeatDayFacade } from './meal-repeat-day.facade';
import { DAY_REPEAT_LIMIT, matchTargetMeals } from './meal-repeat-day.preview';
import type { MealRepeatDayReceipt, MealRepeatDayRequest } from './meal-repeat-day.types';
import { MealRepeatDayUndoService } from './meal-repeat-day-undo.service';

const dates = { sourceDate: '2026-05-01', targetDate: '2026-05-03', today: '2026-05-03', timeZoneId: 'Asia/Kathmandu' };
const receipt = { count: 1, undoToken: 'receipt', undoDeadlineMs: 30_000 };
const fullPortion = 100;
const partOne = 60;
const partTwo = 40;
const splitPortion = [partOne, partTwo];
const reducedPortion = 75;
function entry(key: string, type = 'Lunch', amounts = [fullPortion]): Meal {
    const id = entityId<'meal'>(key);
    return {
        id,
        date: utcInstant('2026-04-30T20:00:00Z'),
        mealType: type,
        revision: `${key}-v1`,
        totalCalories: 400,
        totalProteins: 20,
        totalFats: 10,
        totalCarbs: 50,
        totalFiber: 5,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        items: amounts.map((amount, index) =>
            mealItemFromStored({ mealId: id, id: entityId<'meal-item'>(String(index)) }, amount, {
                product: { ...createEmptyProductSnapshot(), id: entityId<'product'>('rice'), name: 'Рис' },
                recipe: null,
            }),
        ),
    };
}
function day(date: string, meals: Meal[]): MealOverview {
    return {
        allMeals: { data: meals, totalItems: meals.length, limit: 1, totalPages: 1, page: 1 },
        favoriteItems: [],
        favoriteTotalCount: 0,
        daySummaries: [
            {
                date,
                mealCount: meals.length,
                totalCalories: meals.reduce((total, meal) => total + meal.totalCalories, 0),
                calorieGoal: 2000,
            },
        ],
    };
}
function setup(
    source: Meal[],
    target: Meal[] = [],
    calendar = dates,
): {
    model: MealRepeatDayFacade;
    queryOverview: Mock<(page: number, limit: number, filters: { diaryDate: string }) => Observable<MealOverview>>;
    repeatDay: Mock<(request: MealRepeatDayRequest, key: string) => Observable<MealRepeatDayReceipt>>;
    close: Mock;
    unlock: Mock;
    offer: Mock;
} {
    const queryOverview = vi.fn((_page: number, _limit: number, filters: { diaryDate: string }): Observable<MealOverview> =>
        of(day(filters.diaryDate, filters.diaryDate === calendar.sourceDate ? source : target)),
    );
    const repeatDay = vi.fn((_request: MealRepeatDayRequest, _key: string): Observable<MealRepeatDayReceipt> => of(receipt));
    const close = vi.fn(),
        unlock = vi.fn(),
        offer = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            MealRepeatDayFacade,
            { provide: MealService, useValue: { queryOverview, repeatDay } },
            { provide: MealRepeatDayUndoService, useValue: { offer } },
            { provide: FD_UI_DIALOG_DATA, useValue: calendar },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: (): Mock => unlock } },
        ],
    });
    return { model: TestBed.inject(MealRepeatDayFacade), queryOverview, repeatDay, close, unlock, offer };
}

describe('MealRepeatDayFacade', () => {
    it('blocks a copied local time in the target daylight saving gap until the meal is deselected', () => {
        const calendar = { sourceDate: '2026-03-07', targetDate: '2026-03-08', today: '2026-03-08', timeZoneId: 'America/New_York' };
        const early = { ...entry('early'), date: utcInstant('2026-03-07T07:30:00Z') };
        const late = { ...entry('late'), date: utcInstant('2026-03-07T17:00:00Z') };
        const { model, repeatDay } = setup([early, late], [], calendar);
        expect(model.errorKey()).toContain('INVALID_TIME');
        model.save();
        expect(repeatDay).not.toHaveBeenCalled();
        model.toggle(early.id);
        expect(model.errorKey()).toBeNull();
        expect(model.canSave()).toBe(true);
    });
    it('allows a large day only after the selection fits the per-request limit', () => {
        const meals = Array.from({ length: DAY_REPEAT_LIMIT + 1 }, (_, index) => entry(String(index)));
        const { model } = setup(meals);
        expect(model.summary().count).toBe(0);
        model.toggleAll();
        expect(model.errorKey()).toBe('MEAL_LIST.REPEAT_DAY.LIMIT');
        expect(model.canSave()).toBe(false);
        model.toggle('0');
        expect(model.summary().count).toBe(DAY_REPEAT_LIMIT);
        expect(model.canSave()).toBe(true);
    });
    it('reads unfiltered profile dates and scales item amounts and known nutrients', () => {
        const meal = entry('lunch');
        const { model, queryOverview } = setup([{ ...meal, unknownNutrients: ['fiberPerBase'] }]);
        expect(queryOverview).toHaveBeenCalledWith(
            1,
            1,
            { diaryDate: dates.sourceDate, timeZoneId: dates.timeZoneId, groupByDay: true },
            { include: false },
        );
        expect(model.allSelected()).toBe(true);
        model.changeServings(meal.id, 1);
        expect(model.rows()[0]).toMatchObject({ time: '01:45', servings: 1.25, calories: 500, parts: [{ amount: 125, name: 'Рис' }] });
        expect(model.summary()).toMatchObject({ count: 1, calories: 500, proteins: 25, fiber: null, priorCalories: 0, goal: 2000 });
        model.toggleAll();
        expect(model.canSave()).toBe(false);
    });
    it('leaves occupied meals unchecked and never opts a duplicate in via select all', () => {
        const { model, repeatDay, close, offer } = setup(
            [entry('a'), entry('b', 'Dinner'), entry('c', 'Snack')],
            [entry('x', 'Lunch', splitPortion), entry('y', 'Dinner', [reducedPortion])],
        );
        expect(model.rows().map(row => row.match)).toEqual(['duplicate', 'occupied', null]);
        expect(model.summary().count).toBe(1);
        model.toggleAll();
        expect(model.rows().map(row => row.selected)).toEqual([false, true, true]);
        model.changeServings('b', -1);
        expect(model.rows()[1]).toMatchObject({ selected: false, match: 'duplicate' });
        model.toggle('b');
        expect(model.hasDuplicateSelected()).toBe(true);
        model.save();
        expect(repeatDay.mock.calls[0]?.[0]).toEqual({
            sourceDate: dates.sourceDate,
            targetDate: dates.targetDate,
            timeZoneId: dates.timeZoneId,
            items: [
                { mealId: 'b', expectedRevision: 'b-v1', allowDuplicate: true, servings: 0.75 },
                { mealId: 'c', expectedRevision: 'c-v1', allowDuplicate: false, servings: 1 },
            ],
            targetMeals: [
                { mealId: 'x', expectedRevision: 'x-v1' },
                { mealId: 'y', expectedRevision: 'y-v1' },
            ],
        });
        expect(close).toHaveBeenCalledWith({ targetDate: dates.targetDate });
        expect(offer).toHaveBeenCalledWith(receipt);
    });
});
describe('Meal repeat snapshot matching', () => {
    it('groups product rows by recorded unit and measurement before comparing scaled quantities', () => {
        const meal = entry('milk', 'Breakfast', []);
        const milk = (unit: MeasurementUnit, revision: number, amount: number): Meal => {
            const product = {
                ...createEmptyProductSnapshot(),
                id: entityId<'product'>('milk'),
                baseUnit: unit,
                measurementRevision: revision,
            };
            const row = mealItemFromStored({ mealId: meal.id, id: entityId<'meal-item'>('line') }, amount, { product, recipe: null });
            return { ...meal, items: [row] };
        };
        const match = matchTargetMeals([milk(MeasurementUnit.ML, 1, fullPortion)]);
        const half = fullPortion / 2;
        expect(match(milk(MeasurementUnit.G, 1, half), 2)).toBe('occupied');
        expect(match(milk(MeasurementUnit.ML, 2, half), 2)).toBe('occupied');
        expect(match(milk(MeasurementUnit.ML, 1, half), 2)).toBe('duplicate');
    });
    it('compares servings with their recorded weight and recipe revision, independent of the displayed name', () => {
        const meal = entry('soup', 'Lunch', []);
        const soup = (grams: number | null, revision: string | null, amount: number): Meal => {
            const recipe = {
                ...createEmptyRecipeSnapshot(),
                id: entityId<'recipe'>('soup'),
                name: amount === 1 ? 'Soup' : 'Soup (renamed)',
                snapshotTotalGrams: grams,
                servingRevision: revision,
            };
            const row = mealItemFromStored({ mealId: meal.id, id: entityId<'meal-item'>('line') }, amount, { product: null, recipe });
            return { ...meal, items: [row] };
        };
        const small = 200,
            large = 350;
        const match = matchTargetMeals([soup(small, 'original', 2)]);
        expect(match(soup(small, 'original', 1), 2)).toBe('duplicate');
        expect(match(soup(small, 'different', 1), 2)).toBe('occupied');
        const legacy = matchTargetMeals([soup(small, null, 2)]);
        expect(legacy(soup(large, null, 1), 2)).toBe('occupied');
        expect(legacy(soup(null, null, 1), 2)).toBe('occupied');
        expect(legacy(soup(small, null, 1), 2)).toBe('duplicate');
    });
});

describe('Meal repeat previews', () => {
    it('recognizes reordered recipes and removed sources while scaling portions and keeping missing calories unknown', () => {
        const meal = entry('stored', 'legacy', []);
        const recipe = {
            id: entityId<'recipe'>('soup'),
            name: 'Soup',
            servings: 1,
            visibility: RecipeVisibility.Private,
            createdAt: meal.date,
            usageCount: 0,
            isOwnedByCurrentUser: true,
            isNutritionAutoCalculated: true,
            steps: [],
        };
        const soup = mealItemFromStored({ mealId: meal.id, id: entityId<'meal-item'>('first') }, 1, { product: null, recipe });
        const removed = mealItemFromStored({ mealId: meal.id, id: entityId<'meal-item'>('old') }, 1, { product: null, recipe: null });
        const source = { ...meal, items: [soup, removed], unknownNutrients: ['caloriesPerBase'] };
        const prior = { ...entry('target', 'Other'), items: [removed, soup] };
        const { model } = setup([source], [prior]);
        expect(model.rows()[0]).toMatchObject({
            match: 'duplicate',
            typeKey: 'MEAL_TYPES.OTHER',
            calories: null,
            parts: [{ name: 'Soup', unit: 'MEAL_DETAIL.SERVINGS_ONE' }, { name: 'MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM' }],
        });
        model.changeServings(meal.id, 1);
        expect(model.rows()[0]).toMatchObject({ match: 'occupied', parts: [{ amount: 1.25 }, { amount: 1.25 }] });
    });
    it('shows the manual label for empty meals and the original AI unit and photo for recognized foods', () => {
        const item = {
            id: 'tea',
            sessionId: 's',
            nameEn: 'Tea',
            amount: 2,
            unit: 'cups',
            calories: 0,
            proteins: 0,
            fats: 0,
            carbs: 0,
            fiber: 0,
            alcohol: 0,
        };
        const ai = {
            ...entry('ai', 'Lunch', []),
            aiSessions: [{ id: 's', mealId: 'ai', imageUrl: 'assets/tea.jpg', recognizedAtUtc: '', items: [item] }],
        };
        const { model } = setup([entry('manual', 'Dinner', []), ai]);
        expect(model.rows()).toMatchObject([
            { description: 'MEAL_LIST.REPEAT_DAY.MANUAL' },
            { imageUrl: 'assets/tea.jpg', parts: [{ amount: 2, unit: 'cups' }] },
        ]);
    });
    it('leaves the unit blank if the source has no label or translated unit', () => {
        const rice = {
            id: 'rice',
            sessionId: 's',
            nameEn: 'Rice',
            amount: 1,
            unit: 'cups',
            calories: 0,
            proteins: 0,
            fats: 0,
            carbs: 0,
            fiber: 0,
            alcohol: 0,
        };
        Reflect.deleteProperty(rice, 'unit');
        const { model } = setup([
            { ...entry('rice', 'Lunch', []), aiSessions: [{ id: 's', mealId: 'rice', recognizedAtUtc: '', items: [rice] }] },
        ]);
        expect(model.rows()[0]?.parts).toEqual([{ name: 'Rice', amount: 1, unit: '' }]);
    });
});
describe('Meal repeat conflicts', () => {
    it('allows choosing a source without fetching an empty yesterday or showing an initial error', () => {
        const { model, queryOverview } = setup([], [], { ...dates, sourceDate: '' });
        expect(queryOverview).not.toHaveBeenCalled();
        expect(model.errorKey()).toBeNull();
        expect(model.canSave()).toBe(false);
        model.setDates(dates.sourceDate, dates.targetDate);
        expect(queryOverview).toHaveBeenCalledTimes(2);
    });

    it('allows skipping a recipe that cannot be verified without resetting the other choices', () => {
        const { model, repeatDay, close } = setup([entry('old'), entry('other', 'Dinner')]);
        repeatDay.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409, error: { error: 'Recipe.ServingConflict' } })));
        model.save();
        expect(model.errorKey()).toBe('MEAL_LIST.REPEAT_DAY.RECIPE_CHANGED');
        expect(model.canRetry()).toBe(false);
        expect(close).not.toHaveBeenCalled();
        model.toggle('old');
        expect(model.errorKey()).toBeNull();
        model.save();
        expect(repeatDay.mock.calls[1]?.[0].items.map(item => item.mealId)).toEqual(['other']);
    });
    it('does not close or offer undo if a source loses its revision after preview and the server rejects it', () => {
        const source = entry('lunch');
        const { model, repeatDay, close, offer } = setup([source]);
        expect(model.canSave()).toBe(true);
        source.revision = null;
        repeatDay.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409 })));
        model.save();
        expect(repeatDay.mock.calls[0]?.[0].items[0]).toMatchObject({ mealId: source.id, expectedRevision: '' });
        expect(model.canRetry()).toBe(true);
        expect(close).not.toHaveBeenCalled();
        expect(offer).not.toHaveBeenCalled();
    });
    it('checks scaled AI amounts, ignores rejected labels and distinguishes manual totals', () => {
        const ai = (amount: number): MealAiItem => ({
            id: 'i',
            sessionId: 's',
            nameEn: 'Tea ',
            amount,
            unit: 'ml',
            calories: 0,
            proteins: 0,
            fats: 0,
            carbs: 0,
            fiber: 0,
            alcohol: 0,
        });
        const tea = (id: string, amount: number): Meal => ({
            ...entry(id, 'Snack', []),
            aiSessions: [
                { id: 's', mealId: id, recognizedAtUtc: '', items: [ai(amount), { ...ai(reducedPortion), resolution: 'Rejected' }] },
            ],
        });
        expect(matchTargetMeals([tea('a', fullPortion)])(tea('b', fullPortion / 2), 2)).toBe('duplicate');
        const manual = entry('m', 'Snack', []);
        expect(matchTargetMeals([manual])({ ...manual, totalCarbs: 0 }, 1)).toBe('occupied');
        expect(matchTargetMeals([manual])(manual, 1)).toBe('duplicate');
    });
});
describe('Meal repeat request lifetime', () => {
    it('cancels pending previews and clears earlier data on invalid dates', () => {
        const { model, queryOverview } = setup([entry('lunch')]);
        const delayed = new Subject<MealOverview>();
        queryOverview.mockReturnValueOnce(delayed);
        model.setDates('2026-05-02', dates.targetDate);
        expect(model.loading()).toBe(true);
        model.setDates(dates.targetDate, dates.targetDate);
        expect(delayed.observed).toBe(false);
        expect(model.errorKey()).toContain('SAME_DATE');
        expect(model.canSave()).toBe(false);
        model.setDates(dates.sourceDate, dates.targetDate);
        expect(model.rows()).toHaveLength(1);
    });
    it('rejects incomplete reads, including missing revisions', () => {
        const { model } = setup([{ ...entry('missing'), revision: null }]);
        expect(model.errorKey()).toContain('LOAD_ERROR');
        expect(model.canRetry()).toBe(true);
        expect(model.canSave()).toBe(false);
    });
    it('locks pending changes, reuses the same operation after a lost response, and requires fresh data after a conflict', () => {
        const { model, repeatDay, close, unlock, queryOverview } = setup([entry('a')]);
        const pending = new Subject<MealRepeatDayReceipt>();
        repeatDay.mockReturnValueOnce(pending).mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409 })));
        model.save();
        model.setDates('2026-05-02', dates.targetDate);
        model.retry();
        expect(model.sourceDate()).toBe(dates.sourceDate);
        expect(queryOverview).toHaveBeenCalledTimes(2);
        model.toggle('a');
        model.save();
        expect(repeatDay).toHaveBeenCalledOnce();
        pending.error(new HttpErrorResponse({ status: 0 }));
        expect(unlock).toHaveBeenCalledOnce();
        model.save();
        expect(repeatDay.mock.calls[1]).toEqual(repeatDay.mock.calls[0]);
        expect(model.errorKey()).toContain('CHANGED');
        expect(model.canSave()).toBe(false);
        expect(close).not.toHaveBeenCalled();
        model.retry();
        expect(model.canSave()).toBe(true);
        expect(repeatDay).toHaveBeenCalledTimes(2);
    });
});
