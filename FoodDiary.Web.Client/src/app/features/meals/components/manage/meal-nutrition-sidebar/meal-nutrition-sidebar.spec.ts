import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, max, required } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../../services/auth.service';
import { UserService } from '../../../../../shared/api/user.service';
import { MANUAL_NUTRITION_MAX_CALORIES, MANUAL_NUTRITION_MAX_NUTRIENT } from '../../../../../shared/lib/nutrition.constants';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { DAILY_NUTRITION, type DailyNutrition } from '../../../../statistics/contracts/daily-nutrition';
import type { MacroBarState, MealFormValues, NutritionMode } from '../meal-manage-lib/meal-manage.types';
import { createMealManageFormValue } from '../meal-manage-lib/meal-manage-form.mapper';
import { mealDayPreview } from './meal-day-preview';
import { MealNutritionSidebarComponent } from './meal-nutrition-sidebar';

describe('MealNutritionSidebarComponent state', () => {
    it.each([
        { nutritionMode: 'auto', readonly: true, showHint: false },
        { nutritionMode: 'manual', readonly: false, showHint: true },
    ] as const)('sets the editor state and hint in $nutritionMode mode', async ({ nutritionMode, readonly, showHint }) => {
        const { component } = await setupComponentAsync({ nutritionMode });
        expect(component['isNutritionReadonly']()).toBe(readonly);
        expect(component['showManualNutritionHint']()).toBe(showHint);
    });

    it('accepts optional calories left blank or set to zero and shows out-of-range field errors', async () => {
        const formModel = signal<MealFormValues>({
            ...createMealManageFormValue(),
            date: '2026-04-05',
            time: '10:30',
            mealType: 'BREAKFAST',
            manualCalories: MANUAL_NUTRITION_MAX_CALORIES + 1,
            manualFats: MANUAL_NUTRITION_MAX_NUTRIENT + 1,
        });
        const { component, mealForm, fixture } = await setupComponentAsync({ nutritionMode: 'manual', formModel });
        mealForm.manualCalories().markAsTouched();
        mealForm.manualFats().markAsTouched();
        fixture.detectChanges();

        expect(component.expanded()).toBe(true);
        expect(component['maxCalories']).toBe(MANUAL_NUTRITION_MAX_CALORIES);
        expect(component['maxNutrient']).toBe(MANUAL_NUTRITION_MAX_NUTRIENT);
        const host = fixture.nativeElement as HTMLElement;
        const calories = host.querySelector<HTMLInputElement>('.nutrition-editor__input--calories input');
        if (calories === null) {
            throw new Error('Expected the manual calories input.');
        }

        const fieldErrors = (): string | undefined => host.querySelector('.nutrition-editor-messages__errors')?.textContent;
        expect(fieldErrors()).toContain('NUTRITION_EDITOR.FIELD_LABELS.CALORIES: FORM_ERRORS.INVALID_MAX_AMOUNT');
        expect(fieldErrors()).toContain('NUTRITION_EDITOR.FIELD_LABELS.FATS: FORM_ERRORS.INVALID_MAX_AMOUNT');

        calories.value = '';
        calories.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(mealForm.manualCalories().value()).toBeNull();
        expect(fieldErrors()).not.toContain('NUTRITION_EDITOR.FIELD_LABELS.CALORIES');

        calories.value = '0';
        calories.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(mealForm.manualCalories().value()).toBe(0);
        expect(fieldErrors()).not.toContain('NUTRITION_EDITOR.FIELD_LABELS.CALORIES');
        expect(fieldErrors()).toContain('NUTRITION_EDITOR.FIELD_LABELS.FATS: FORM_ERRORS.INVALID_MAX_AMOUNT');
    });
});

const totals = { calories: 527, proteins: 47, fats: 10, carbs: 57.3, fiber: null, alcohol: 0 };
const balance = { calorieGoal: 2000, calories: 1380, protein: 104, fat: 50, carbs: 157 };
const cardSize = { width: 320, height: 360 };
const expectedOverGoalMealPercent = 69.31;

describe('Meal day budget segments', () => {
    it.each([
        { goal: 2000, logged: 500, meal: 500, loggedPercent: 25, mealPercent: 25 },
        { goal: 2000, logged: 1500, meal: 1000, loggedPercent: 60, mealPercent: 40 },
        { goal: 2000, logged: 2400, meal: 600, loggedPercent: 80, mealPercent: 20 },
        { goal: 0, logged: 300, meal: 300, loggedPercent: 50, mealPercent: 50 },
        { goal: 0, logged: 0, meal: 0, loggedPercent: 0, mealPercent: 0 },
    ])('represents $logged logged and $meal added against a goal of $goal', ({ goal, logged, meal, loggedPercent, mealPercent }) => {
        const preview = mealDayPreview({
            balance: { ...balance, calorieGoal: goal, calories: goal - logged },
            totals: { ...totals, calories: meal },
            day: '2026-04-05',
            calendar: null,
            original: null,
        });
        expect(preview).toMatchObject({ loggedPercent, mealPercent });
    });
});

describe('Meal nutrition mobile expansion', () => {
    it.each(['macrosError', 'caloriesError'])('reveals a collapsed card on a manual %s', async error => {
        const { component, fixture } = await setupComponentAsync({ nutritionMode: 'manual' });
        expect(component.expanded()).toBe(false);
        fixture.componentRef.setInput(error, 'Please check nutrition');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component.expanded()).toBe(true);
    });

    it.each([
        { top: 15, trigger: 'footer', expected: 1 },
        { top: 250, trigger: 'footer', expected: 0 },
        { top: 585, trigger: 'footer', expected: 1 },
        { top: 1000, trigger: 'day', expected: 1 },
    ])('scrolls only when the expanded card is obscured at $top via $trigger', async ({ top, trigger, expected }) => {
        const { component, fixture } = await setupComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const heading = host.querySelector<HTMLElement>('.heading');
        const card = host.querySelector<HTMLElement>('.nutrition-card');
        const toggle = host.querySelector<HTMLButtonElement>('.day-toggle button');
        assert.isNotNull(heading);
        assert.isNotNull(card);
        assert.isNotNull(toggle);
        const scroll = vi.fn<HTMLElement['scrollIntoView']>();
        Object.defineProperty(heading, 'scrollIntoView', { value: scroll });
        heading.style.scrollMarginBlockStart = '80px';
        heading.style.scrollMarginBlockEnd = '125px';
        vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, cardSize.width, cardSize.height));
        if (trigger === 'day') {
            toggle.click();
        } else {
            component.expanded.set(true);
        }
        fixture.detectChanges();
        await fixture.whenStable();
        expect(scroll).toHaveBeenCalledTimes(expected);
        component.expanded.set(false);
        fixture.detectChanges();
        expect(scroll).toHaveBeenCalledTimes(expected);
    });
});

describe('Meal nutrition fallback states', () => {
    it('shows the pending and incomplete day without inventing a balance or a meal type', async () => {
        const { fixture, mealForm, component, readDay } = await setupComponentAsync();
        await fixture.whenStable();
        const response = new Subject<'incomplete'>();
        readDay.mockReturnValueOnce(response);
        mealForm.date().value.set('2026-04-08');
        mealForm.mealType().value.set(null);
        fixture.detectChanges();
        expect(component['mealLabel']()).toBe('MEAL_NUTRITION.TITLE');
        expect(component['dayStatus']()).toBe('COMMON.LOADING');
        response.next('incomplete');
        response.complete();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(component['dayStatus']()).toBe('NUTRITION_COMPLETENESS.DAY_PARTIAL');
        expect(component['preview']()).toBeNull();
        mealForm.time().value.set('25:00');
        fixture.detectChanges();
        expect(component['dayStatus']()).toBe('MEAL_NUTRITION.INVALID_DATE');
    });
    it('clears manual field errors in automatic mode and allows expansion in a detached document', async () => {
        const { component, fixture, mealForm } = await setupComponentAsync({ nutritionMode: 'manual' });
        mealForm.manualCalories().value.set(MANUAL_NUTRITION_MAX_CALORIES + 1);
        mealForm.manualCalories().markAsTouched();
        expect(component['nutritionFieldErrors']().calories).toBeTruthy();
        component.nutritionMode.set('auto');
        expect(component['nutritionFieldErrors']()).toEqual({});
        const host = fixture.nativeElement as HTMLElement;
        const heading = host.querySelector<HTMLElement>('.heading');
        assert.isNotNull(heading);
        const detached = document.implementation.createHTMLDocument();
        const owner = vi.spyOn(heading, 'ownerDocument', 'get').mockReturnValue(detached);
        try {
            component.expanded.set(true);
            fixture.detectChanges();
            await fixture.whenStable();
            expect(host.querySelector('.nutrition-card.expanded')).toBeInstanceOf(HTMLElement);
        } finally {
            owner.mockRestore();
        }
    });
});

describe('MealNutritionSidebarComponent day balance', () => {
    it('removes the saved meal only on its original day, including the original macros', async () => {
        const { fixture, mealForm, component, readDay } = await setupComponentAsync();
        const original = {
            id: entityId<'meal'>('original'),
            date: utcInstant(new Date('2026-04-05T12:00').toISOString()),
            totalCalories: 300,
            totalProteins: 20,
            totalFats: 8,
            totalCarbs: 25,
            totalFiber: 0,
            totalAlcohol: 0,
            isNutritionAutoCalculated: true,
            items: [],
        };
        fixture.componentRef.setInput('meal', original);
        const calendar = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Pacific/Kiritimati',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
        });
        const lateMeal = { ...original, date: utcInstant('2026-04-05T19:00:00Z') };
        expect(mealDayPreview({ balance, day: '2026-04-06', calendar, original: lateMeal, totals })).toMatchObject({
            calories: 1153,
            loggedPercent: 16,
        });
        fixture.detectChanges();
        await fixture.whenStable();
        expect(component['preview']()).toMatchObject({
            calories: 1153,
            loggedPercent: 16,
            macros: [{ amount: 77 }, { amount: 48 }, { amount: 124.7 }],
        });
        mealForm.date().value.set('2026-04-06');
        fixture.detectChanges();
        await fixture.whenStable();
        expect(readDay).toHaveBeenLastCalledWith(new Date('2026-04-06T00:00'), expect.any(String));
        expect(component['preview']()).toMatchObject({
            calories: 853,
            loggedPercent: 31,
            macros: [{ amount: 57 }, { amount: 40 }, { amount: 99.7 }],
        });
        fixture.componentRef.setInput('totals', { ...totals, calories: 1400 });
        fixture.detectChanges();
        expect(component['preview']()).toMatchObject({ calories: 20, caption: 'MEAL_NUTRITION.OVER' });
        expect(component['preview']()?.mealPercent).toBeCloseTo(expectedOverGoalMealPercent);
        expect(readDay).toHaveBeenCalledTimes(2);
    });

    it('shows unknown values as a dash, preserves known zero and suppresses an incomplete forecast', async () => {
        const { component, fixture } = await setupComponentAsync();
        fixture.componentRef.setInput('totals', { ...totals, proteins: null, carbs: 0 });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.macro.proteins strong')?.textContent).toContain('—');
        expect(host.querySelector('.macro.carbs strong')?.textContent).toContain('0');
        expect(component['preview']()).toBeNull();
        expect(host.textContent).toContain('QUICK_MEAL.PARTIAL');
    });
});

describe('MealNutritionSidebarComponent mode selection', () => {
    it('expands the mobile card and switches to the manual editor from the mode menu', async () => {
        const { component, fixture } = await setupComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const toggle = host.querySelector<HTMLButtonElement>('.day-toggle button');
        const menu = host.querySelector<HTMLButtonElement>('.meal-manage__nutrition-toggle button');
        assert.isNotNull(toggle);
        assert.isNotNull(menu);
        toggle.click();
        menu.click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        const modes = host.ownerDocument.querySelectorAll<HTMLElement>('fd-ui-menu-item button');
        expect(modes).toHaveLength(2);
        const manual = modes[1];
        assert.isDefined(manual);
        manual.click();
        fixture.detectChanges();
        expect(component.nutritionMode()).toBe('manual');
        expect(host.querySelector('.nutrition-editor__input--calories input')).toBeInstanceOf(HTMLInputElement);
    });
});

type MealNutritionSidebarSetupOptions = {
    formModel?: ReturnType<typeof signal<MealFormValues>>;
    nutritionMode?: NutritionMode;
};

async function setupComponentAsync(options: MealNutritionSidebarSetupOptions = {}): Promise<{
    readDay: ReturnType<typeof vi.fn<DailyNutrition>>;
    component: MealNutritionSidebarComponent;
    mealForm: MealSignalForm;
    fixture: ComponentFixture<MealNutritionSidebarComponent>;
}> {
    const readDay = vi.fn<DailyNutrition>().mockReturnValue(of(balance));
    await TestBed.configureTestingModule({
        imports: [MealNutritionSidebarComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: DAILY_NUTRITION, useValue: readDay },
            { provide: UserService, useValue: { user: signal({ id: 'owner', timeZoneId: null }) } },
            { provide: AuthService, useValue: { isAuthenticated: signal(true), getUserId: (): string => 'owner' } },
        ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MealNutritionSidebarComponent);
    const mealForm = createMealForm(options.formModel);
    fixture.componentRef.setInput('mealForm', mealForm);
    fixture.componentRef.setInput('macroBarState', createMacroBarState());
    fixture.componentRef.setInput('nutritionMode', options.nutritionMode ?? 'auto');
    fixture.componentRef.setInput('nutritionWarning', null);
    fixture.componentRef.setInput('caloriesError', null);
    fixture.componentRef.setInput('macrosError', null);
    fixture.componentRef.setInput('totals', totals);
    fixture.detectChanges();

    return {
        readDay,
        component: fixture.componentInstance,
        mealForm,
        fixture,
    };
}

function createMealForm(
    formModel: ReturnType<typeof signal<MealFormValues>> = signal<MealFormValues>({
        ...createMealManageFormValue(),
        date: '2026-04-05',
        time: '10:30',
        mealType: 'BREAKFAST',
    }),
): MealSignalForm {
    return TestBed.runInInjectionContext(() =>
        form(formModel, path => {
            required(path.date);
            required(path.time);
            max(path.manualCalories, MANUAL_NUTRITION_MAX_CALORIES);
            max(path.manualProteins, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualFats, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualCarbs, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualFiber, MANUAL_NUTRITION_MAX_NUTRIENT);
            max(path.manualAlcohol, MANUAL_NUTRITION_MAX_NUTRIENT);
        }),
    );
}

type MealSignalForm = ReturnType<typeof form<MealFormValues>>;

function createMacroBarState(): MacroBarState {
    return {
        isEmpty: false,
        segments: [
            { key: 'proteins', percent: 30 },
            { key: 'fats', percent: 20 },
            { key: 'carbs', percent: 50 },
        ],
    };
}
