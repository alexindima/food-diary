import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import {
    createEmptyProductSnapshot,
    type Meal,
    type MealAiItem,
    mealItemFromStored,
    type MealOverview,
} from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealService } from '../../api/meal.service';
import { MealRepeatDayFacade } from './meal-repeat-day.facade';
import { matchTargetMeals } from './meal-repeat-day.preview';
import type { MealRepeatDayReceipt, MealRepeatDayRequest } from './meal-repeat-day.types';
import { MealRepeatDayUndoService } from './meal-repeat-day-undo.service';

const dates = { sourceDate: '2026-05-01', targetDate: '2026-05-03', today: '2026-05-03', timeZoneId: 'Asia/Kathmandu' };
const receipt = { count: 1, undoToken: 'receipt', undoUntilUtc: '2026-05-03T01:02:03Z' };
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
): {
    model: MealRepeatDayFacade;
    queryOverview: Mock<(page: number, limit: number, filters: { diaryDate: string }) => Observable<MealOverview>>;
    repeatDay: Mock<(request: MealRepeatDayRequest, key: string) => Observable<MealRepeatDayReceipt>>;
    close: Mock;
    unlock: Mock;
    offer: Mock;
} {
    const queryOverview = vi.fn((_page: number, _limit: number, filters: { diaryDate: string }): Observable<MealOverview> =>
        of(day(filters.diaryDate, filters.diaryDate === dates.sourceDate ? source : target)),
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
            { provide: FD_UI_DIALOG_DATA, useValue: dates },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: (): Mock => unlock } },
        ],
    });
    return { model: TestBed.inject(MealRepeatDayFacade), queryOverview, repeatDay, close, unlock, offer };
}

describe('MealRepeatDayFacade', () => {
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
describe('Meal repeat conflicts', () => {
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
        const { model, repeatDay, close, unlock } = setup([entry('a')]);
        const pending = new Subject<MealRepeatDayReceipt>();
        repeatDay.mockReturnValueOnce(pending).mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409 })));
        model.save();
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
