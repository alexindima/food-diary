import { HttpErrorResponse } from '@angular/common/http';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { createEmptyProductSnapshot, createEmptyRecipeSnapshot, type Meal, mealItemFromStored } from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealService } from '../../api/meal.service';
import { MealDetailFacade } from '../../lib/detail/meal-detail.facade';
import { MealRepeatFacade } from '../../lib/detail/meal-repeat.facade';
import { repeatFailure, totalGrams } from '../../lib/detail/meal-repeat-selection';
import type { MealRepeatDayReceipt } from '../../lib/repeat-day/meal-repeat-day.types';
import { MealRepeatDayUndoService } from '../../lib/repeat-day/meal-repeat-day-undo.service';
import { MealRepeatDialogComponent } from './meal-repeat-dialog';

const HALF = 0.5;
const QUARTER = 0.25;
const RICE = 180;
const AVOCADO = 50;
const EDITED_AMOUNT = 100;
const GOAL = 2000;
const MAX = 5;
const id = entityId<'meal'>('source');
const meal: Meal = {
    id,
    revision: 'r1',
    date: utcInstant('2026-04-30T20:00:00Z'),
    mealType: 'Lunch',
    totalCalories: 560,
    totalProteins: 40,
    totalFats: 20,
    totalCarbs: 56,
    totalFiber: 0,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    isFavorite: false,
    items: ['Рис', 'Авокадо'].map((name, index) =>
        mealItemFromStored({ mealId: id, id: entityId<'meal-item'>(name) }, index === 0 ? RICE : AVOCADO, {
            product: { ...createEmptyProductSnapshot(), id: entityId<'product'>(name), name, baseAmount: 100, caloriesPerBase: 120 },
            recipe: null,
        }),
    ),
};
const receipt: MealRepeatDayReceipt = { count: 1, undoToken: 'token', undoDeadlineMs: 30000 };
function setup(
    source = meal,
    existing: Meal[] = [],
    useDefaults = false,
): {
    fixture: ComponentFixture<MealRepeatDialogComponent>;
    vm: MealRepeatFacade;
    details: { repeat: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
    service: { repeatSelection: ReturnType<typeof vi.fn<MealService['repeatSelection']>>; queryOverview: ReturnType<typeof vi.fn> };
    unlock: ReturnType<typeof vi.fn>;
    undo: { offer: ReturnType<typeof vi.fn> };
} {
    const unlock = vi.fn();
    const ref = { acquireDismissalLock: vi.fn(() => unlock) };
    const details = { close: vi.fn(), repeat: vi.fn() };
    const undo = { offer: vi.fn() };
    const service = {
        queryOverview: vi.fn(() =>
            of({
                allMeals: { data: existing },
                daySummaries: useDefaults ? [] : [{ date: '2026-12-31', totalCalories: 735, calorieGoal: 2000 }],
            }),
        ),
        repeatSelection: vi.fn<MealService['repeatSelection']>(() => of(receipt)),
    };
    TestBed.configureTestingModule({
        imports: [MealRepeatDialogComponent],
        providers: [
            provideTranslateTesting(),
            MealRepeatFacade,
            {
                provide: FD_UI_DIALOG_DATA,
                useValue: useDefaults ? source : { ...source, displayZone: 'Asia/Kathmandu', repeatDate: new Date('2026-12-31T00:00:00') },
            },
            { provide: FdUiDialogRef, useValue: ref },
            { provide: MealDetailFacade, useValue: details },
            { provide: MealService, useValue: service },
            { provide: MealRepeatDayUndoService, useValue: undo },
        ],
    });
    const fixture = TestBed.createComponent(MealRepeatDialogComponent);
    fixture.detectChanges();
    TestBed.tick();
    const vm = TestBed.inject(MealRepeatFacade);
    return { service, details, vm, undo, unlock, fixture };
}

describe('Meal repeat feedback', () => {
    it.each([
        ['Product.NotAccessible', 'UNAVAILABLE'],
        ['Recipe.NotAccessible', 'UNAVAILABLE'],
        ['Recipe.ServingConflict', 'RECIPE_CHANGED'],
        ['Product.MeasurementConflict', 'MEASUREMENT_CHANGED'],
        ['Idempotency.InProgress', 'IN_PROGRESS'],
        ['Meal.Duplicate', 'DUPLICATE'],
    ])('explains a %s rejection', (error, message) => {
        expect(repeatFailure(new HttpErrorResponse({ error: { error } }))).toBe(`MEAL_REPEAT.${message}`);
    });

    it('distinguishes a missing source from a transport failure', () => {
        expect(repeatFailure(new HttpErrorResponse({ status: 404 }))).toBe('MEAL_REPEAT.CHANGED');
        expect(repeatFailure(new HttpErrorResponse({ status: 503 }))).toBe('MEAL_REPEAT.FAILED');
        expect(repeatFailure(new Error('offline'))).toBe('MEAL_REPEAT.FAILED');
        expect(totalGrams([], null, 1)).toBeNull();
    });

    it('keeps only selected amounts in the weight and lets the user restore a removed ingredient', () => {
        const { vm, fixture } = setup();
        const root = fixture.nativeElement as HTMLElement;
        const expanded = vm.expanded();
        root.querySelector<HTMLButtonElement>('.items__toggle')?.click();
        expect(vm.expanded()).toBe(!expanded);
        vm.select('Рис', false);
        expect(vm.grams()).toBe(AVOCADO);
        vm.select('Рис', true);
        expect(vm.grams()).toBe(AVOCADO + RICE);
        vm.changeAmount('Рис', 'invalid');
        expect(vm.grams()).toBeNull();
        expect(vm.validation()).toBe('MEAL_REPEAT.INVALID_AMOUNT');
        expect(vm.match()).toBeNull();
    });

    it('keeps unknown weight and calories unavailable for a single recipe', () => {
        const recipe = { ...createEmptyRecipeSnapshot(), name: 'Soup', servings: 1, unknownNutrients: ['caloriesPerBase'] as const };
        const { fixture, vm } = setup({
            ...meal,
            unknownNutrients: ['caloriesPerBase'],
            items: [
                mealItemFromStored({ mealId: id, id: entityId<'meal-item'>('soup') }, 1, {
                    product: null,
                    recipe: { ...recipe, unknownNutrients: [...recipe.unknownNutrients] },
                }),
            ],
        });
        expect(fixture.componentInstance['title']()).toBe('Soup');
        expect(fixture.componentInstance['calories']).toBeNull();
        expect(vm.choices()[0]?.calories).toBeNull();
        expect(vm.grams()).toBeNull();
    });

    it('blocks legacy entries without a revision and uses local defaults when the target day is missing', async () => {
        const { fixture, vm, service } = setup({ ...meal, revision: undefined, mealType: null }, [], true);
        await fixture.whenStable();
        expect(vm.day.error()).toBeDefined();
        expect(vm.target()).toBeUndefined();
        expect(vm.validation()).toBe('MEAL_REPEAT.CHANGED');
        vm.save();
        expect(service.repeatSelection).not.toHaveBeenCalled();
    });

    it('requires a valid time and type and reports an empty selection', () => {
        const { vm } = setup();
        vm.select('Рис', false);
        vm.select('Авокадо', false);
        expect(vm.validation()).toBe('MEAL_REPEAT.EMPTY');
        vm.reset();
        vm.form.mealType().value.set(null);
        expect(vm.validation()).toBe('MEAL_REPEAT.REQUIRED');
        vm.form.time().value.set(null);
        expect(vm.match()).toBeNull();
        vm.form.date().value.set(null);
        TestBed.tick();
        expect(vm.day.status()).toBe('idle');
    });
});

describe('Repeat a meal from the diary', () => {
    it('retains the profile clock, scales the entire meal and offers undo only after success', async () => {
        const { vm, service, details, undo, fixture } = setup();
        await fixture.whenStable();
        vm.setServings(HALF);
        expect(vm.choices()[0]?.amount).toBe(RICE * HALF);
        expect(vm.target()?.summary.calorieGoal).toBe(GOAL);
        vm.save();
        expect(service.repeatSelection).toHaveBeenCalledWith(
            id,
            expect.objectContaining({
                targetDate: '2026-12-30T20:00:00.000Z',
                mealType: 'LUNCH',
                timeZoneId: 'Asia/Kathmandu',
                expectedRevision: 'r1',
                servings: 0.5,
                items: undefined,
            }),
            expect.any(String),
        );
        expect(details.repeat).toHaveBeenCalledWith(expect.objectContaining({ id }), '2026-12-30T20:00:00.000Z');
        expect(undo.offer).toHaveBeenCalledWith(receipt, true);
    });
    it('checks duplicates on final amounts after selection and editing without reloading the day', async () => {
        const { vm, service, fixture } = setup(meal, [meal]);
        await fixture.whenStable();
        expect(vm.match()).toBe('duplicate');
        expect(fixture.componentInstance['notice']()).toBe('MEAL_REPEAT.DUPLICATE');
        vm.select('Авокадо', false);
        vm.changeAmount('Рис', EDITED_AMOUNT);
        vm.setServings(HALF);
        expect(vm.match()).toBe('occupied');
        expect(fixture.componentInstance['notice']()).toBe('MEAL_REPEAT.OCCUPIED');
        expect(vm.choices()[0]?.amount).toBe(EDITED_AMOUNT * HALF);
        vm.save();
        expect(service.repeatSelection).toHaveBeenCalledWith(
            id,
            expect.objectContaining({
                servings: 1,
                items: [{ id: 'Рис', amount: 50 }],
                allowDuplicate: false,
            }),
            expect.any(String),
        );
        expect(service.queryOverview).toHaveBeenCalledTimes(1);
        vm.reset();
        expect(vm.match()).toBe('duplicate');
    });
});
describe('Meal repeat validation and saving', () => {
    it('retains the draft, reuses the retry key and requires confirmation after a racing duplicate', () => {
        const { vm, service, details } = setup();
        vm.select('Авокадо', false);
        service.repeatSelection
            .mockReturnValueOnce(throwError(() => new Error('network')))
            .mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: 409, error: { error: 'Meal.Duplicate' } })));
        vm.save();
        expect(vm.problem()).toBe('MEAL_REPEAT.FAILED');
        expect(details.repeat).not.toHaveBeenCalled();
        vm.save();
        expect(vm.match()).toBe('duplicate');
        expect(vm.selected()).toHaveLength(1);
        vm.save();
        const calls = service.repeatSelection.mock.calls;
        expect(calls[0]?.[2]).toBe(calls[1]?.[2]);
        expect(calls[1]?.[2]).not.toBe(calls[2]?.[2]);
        expect(calls[2]?.[1].allowDuplicate).toBe(true);
    });
    it('prevents saving with an empty selection, a cleared amount or an invalid day and enforces the portion limits', () => {
        const { vm, service } = setup();
        vm.setServings(0);
        expect(vm.servings()).toBe(QUARTER);
        vm.setServings(MAX + 1);
        expect(vm.servings()).toBe(MAX);
        vm.select('Рис', false);
        vm.select('Авокадо', false);
        vm.save();
        vm.reset();
        vm.changeAmount('Рис', null);
        vm.save();
        vm.reset();
        vm.form.date().value.set(null);
        vm.save();
        expect(service.repeatSelection).not.toHaveBeenCalled();
    });
    it('locks dismissal and prevents double submission while a save is pending', () => {
        const { vm, service, unlock, fixture, details } = setup();
        const pending = new Subject<MealRepeatDayReceipt>();
        service.repeatSelection.mockReturnValueOnce(pending);
        vm.save();
        vm.save();
        fixture.componentInstance['close']();
        expect(details.close).not.toHaveBeenCalled();
        expect(service.repeatSelection).toHaveBeenCalledTimes(1);
        expect(unlock).not.toHaveBeenCalled();
        pending.complete();
        expect(unlock).toHaveBeenCalledOnce();
    });
    it('displays the AI image and limits manual totals to proportional changes', () => {
        const { vm, fixture } = setup({
            ...meal,
            items: [],
            isNutritionAutoCalculated: false,
            aiSessions: [{ id: 'ai', mealId: id, imageUrl: 'data:,photo', recognizedAtUtc: meal.date, items: [] }],
        });
        expect(vm.editable).toBe(false);
        expect(fixture.componentInstance['image']()).toBe('data:,photo');
        vm.setServings(HALF);
        expect(vm.nutrition().calories).toBe(meal.totalCalories * HALF);
    });
});
