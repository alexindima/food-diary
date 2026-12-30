import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { createEmptyProductSnapshot, type Meal, mealItemFromStored } from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { MealRepeatDialogComponent, type MealRepeatDialogData } from './meal-repeat-dialog';

const SOURCE_ID = entityId<'meal'>('source');
const RICE_GRAMS = 180;
const HALF_SERVING = 0.5;
const NEAR_MAX_SERVINGS = 4.75;
const MIN_SERVINGS = 0.25;
const MAX_SERVINGS = 5;
const meal: Meal = {
    id: SOURCE_ID,
    date: utcInstant('2026-04-30T20:00:00Z'),
    mealType: 'Lunch',
    comment: 'Do not repeat',
    totalCalories: 560,
    totalProteins: 40,
    totalFats: 20,
    totalCarbs: 56,
    totalFiber: 0,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    items: [
        mealItemFromStored({ mealId: SOURCE_ID, id: entityId<'meal-item'>('rice') }, RICE_GRAMS, {
            product: { ...createEmptyProductSnapshot(), name: 'Рис' },
            recipe: null,
        }),
    ],
};

async function setupAsync(
    source: Meal = meal,
    timeZoneId: string | null = 'Asia/Kathmandu',
): Promise<{
    ref: { close: ReturnType<typeof vi.fn> };
    fixture: ComponentFixture<MealRepeatDialogComponent>;
    component: MealRepeatDialogComponent;
    button: (label: string) => HTMLButtonElement;
    host: HTMLElement;
}> {
    const data: MealRepeatDialogData = { meal: source, date: new Date('2026-12-31T00:00:00'), timeZoneId: timeZoneId ?? undefined };
    const ref = { close: vi.fn() };
    TestBed.configureTestingModule({
        imports: [MealRepeatDialogComponent],
        providers: [provideTranslateTesting(), { provide: FD_UI_DIALOG_DATA, useValue: data }, { provide: FdUiDialogRef, useValue: ref }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', {
        MEAL_REPEAT: { TITLE: 'Повторить приём', SAVE: 'Записать', DECREASE: 'Уменьшить', INCREASE: 'Увеличить' },
        QUICK_MEAL: { PROTEIN: 'Б', FAT: 'Ж', CARB: 'У' },
        GENERAL: { UNITS: { KCAL: 'ккал', G: 'г' } },
    });
    await firstValueFrom(translate.use('ru'));
    const fixture = TestBed.createComponent(MealRepeatDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const button = (label: string): HTMLButtonElement => {
        const element = Array.from(host.querySelectorAll('button')).find(
            candidate =>
                candidate.getAttribute('aria-label') === label ||
                candidate.querySelector('.fd-ui-button__label')?.textContent.trim() === label,
        );
        expect(element).toBeInstanceOf(HTMLButtonElement);
        if (element === undefined) {
            throw new Error(`Missing button ${label}`);
        }
        return element;
    };
    return { ref, fixture, component: fixture.componentInstance, button, host };
}

describe('MealRepeatDialogComponent', () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it('previews half a serving in Russian and submits the selected profile date across a UTC year boundary', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-12-29T18:30:00Z'));
        const { ref, fixture, component, button, host } = await setupAsync();
        expect(host.textContent).toContain('Повторить приём');
        expect(host.textContent).toContain('Рис');
        expect(host.querySelector('img')?.getAttribute('src')).toBe('assets/images/meal-plans/plate-2.svg');
        expect(host.textContent).not.toContain(meal.comment);
        expect(component['form'].mealType().value()).toBe('LUNCH');
        button('Уменьшить').click();
        button('Уменьшить').click();
        fixture.detectChanges();
        expect(host.querySelector('output')?.textContent).toBe('0,5');
        expect(host.textContent).toContain('280 ккал');
        expect(host.textContent).toContain('Б 20');
        expect(host.textContent).toContain('Ж 10');
        expect(host.textContent).toContain('У 28');
        component['form'].date().value.set('2027-01-01');
        component['form'].mealType().value.set('DINNER');
        button('Записать').click();
        expect(ref.close).toHaveBeenCalledExactlyOnceWith({ date: '2026-12-31T18:30:00.000Z', mealType: 'DINNER', servings: 0.5 });
    });
});
describe('Repeating meals with legacy units', () => {
    it('uses an AI photo, alternate units and the device zone for a legacy meal', async () => {
        const item = mealItemFromStored({ id: entityId<'meal-item'>('deleted'), mealId: SOURCE_ID }, 1, { product: null, recipe: null });
        const ai = {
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
        const { button, host, ref } = await setupAsync(
            {
                ...meal,
                mealType: 'legacy',
                items: [item],
                aiSessions: [{ id: 's', mealId: SOURCE_ID, recognizedAtUtc: '', imageUrl: 'assets/tea.jpg', items: [ai] }],
            },
            null,
        );
        expect(host.textContent).toContain('MEAL_TYPES.OTHER');
        expect(host.textContent).toContain('MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM');
        expect(host.textContent).toContain('2 cups');
        expect(host.querySelector('img')?.getAttribute('src')).toBe('assets/tea.jpg');
        button('Записать').click();
        expect(ref.close).toHaveBeenCalledWith(expect.objectContaining({ mealType: 'OTHER' }));
    });

    it('renders an amount without a literal null when both unit fields are missing', async () => {
        const rice = {
            id: 'rice',
            sessionId: 's',
            nameEn: 'Rice',
            amount: 2,
            unit: 'cups',
            calories: 0,
            proteins: 0,
            fats: 0,
            carbs: 0,
            fiber: 0,
            alcohol: 0,
        };
        Reflect.deleteProperty(rice, 'unit');
        const { host } = await setupAsync({
            ...meal,
            items: [],
            aiSessions: [{ id: 's', mealId: SOURCE_ID, recognizedAtUtc: '', items: [rice] }],
        });
        expect(host.textContent).toContain('2 · MEAL_REPEAT.PER_SERVING');
        expect(host.textContent).not.toContain('null');
    });
});
describe('Meal repeat input validation', () => {
    it('keeps missing nutrients distinct from zero and enforces the minimum and maximum', async () => {
        const { fixture, component, button, host } = await setupAsync({ ...meal, totalFats: 0, unknownNutrients: ['proteinsPerBase'] });
        expect(host.textContent).toContain('Б —');
        expect(host.textContent).toContain('Ж 0');
        component['servings'].set(HALF_SERVING);
        button('Уменьшить').click();
        fixture.detectChanges();
        expect(button('Уменьшить').disabled).toBe(true);
        expect(component['servings']()).toBe(MIN_SERVINGS);
        component['servings'].set(NEAR_MAX_SERVINGS);
        button('Увеличить').click();
        fixture.detectChanges();
        expect(button('Увеличить').disabled).toBe(true);
        expect(component['servings']()).toBe(MAX_SERVINGS);
    });

    it('does not submit a cleared day and allows dismissal without a result', async () => {
        const { ref, component, fixture, button } = await setupAsync();
        component['form'].date().value.set(null);
        fixture.detectChanges();
        expect(button('Записать').disabled).toBe(true);
        component['save']();
        expect(ref.close).not.toHaveBeenCalled();
        button('COMMON.CANCEL').click();
        expect(ref.close).toHaveBeenCalledExactlyOnceWith();
    });
});
