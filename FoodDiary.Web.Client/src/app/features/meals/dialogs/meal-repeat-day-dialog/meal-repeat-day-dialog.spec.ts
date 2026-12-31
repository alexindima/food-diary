import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiDateInputComponent, FdUiDialogRef } from 'fd-ui-kit';
import { firstValueFrom, NEVER, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { createEmptyProductSnapshot, type Meal, mealItemFromStored } from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { MealService } from '../../api/meal.service';
import { MealRepeatDayUndoService } from '../../lib/repeat-day/meal-repeat-day-undo.service';
import { MealRepeatDayDialogComponent } from './meal-repeat-day-dialog';

const sourceDate = '2026-12-30';
const targetDate = '2026-12-31';
const portionGrams = 100;
const energy = 400;

function meal(key: string, type: string): Meal {
    const id = entityId<'meal'>(key);
    return {
        id,
        revision: 'v1',
        date: utcInstant('2026-12-30T08:30:00Z'),
        mealType: type,
        imageUrl: 'assets/images/lunch.jpg',
        totalCalories: energy,
        totalProteins: 20,
        totalFats: 15,
        totalCarbs: 40,
        totalFiber: 4,
        totalAlcohol: 0,
        isNutritionAutoCalculated: true,
        items: [
            mealItemFromStored({ mealId: id, id: entityId<'meal-item'>(key) }, portionGrams, {
                product: { ...createEmptyProductSnapshot(), name: 'Овсянка' },
                recipe: null,
            }),
        ],
    };
}

type DayDialogFixture = {
    mobile: ReturnType<typeof signal<boolean>>;
    today: ReturnType<typeof signal<Date>>;
    fixture: ComponentFixture<MealRepeatDayDialogComponent>;
    host: HTMLElement;
    click: (selector: string) => void;
    checkbox: (selector: string) => HTMLInputElement;
    button: (selector: string) => HTMLButtonElement;
    ref: { close: ReturnType<typeof vi.fn> };
    repeatDay: ReturnType<typeof vi.fn>;
    queryOverview: ReturnType<typeof vi.fn>;
};

async function setupAsync(fail = false, prior = [meal('already', 'Breakfast')], filteredSource = false): Promise<DayDialogFixture> {
    const today = signal(new Date('2026-12-31T00:00:00'));
    const mobile = signal(false);
    const breakfast = meal('breakfast', 'Breakfast');
    const lunch = meal('lunch', 'Lunch');
    const queryOverview = vi.fn((_page: number, _limit: number, { diaryDate }: { diaryDate: string }) => {
        if (fail) {
            return throwError(() => new Error('unavailable'));
        }
        const data = diaryDate === sourceDate ? [breakfast, lunch] : prior;
        return of({
            allMeals: { data },
            daySummaries: [
                {
                    date: diaryDate,
                    mealCount: data.length,
                    totalCalories: data.length * energy,
                    calorieGoal: energy * 2,
                    unknownNutrients: data[0]?.unknownNutrients,
                },
            ],
        });
    });
    const ref = { close: vi.fn(), acquireDismissalLock: (): ReturnType<typeof vi.fn> => vi.fn() };
    const repeatDay = vi.fn(() => of({ count: 1, undoToken: 'test', undoDeadlineMs: 29_000 }));
    TestBed.configureTestingModule({
        imports: [MealRepeatDayDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: CurrentLocalDayService, useValue: { today } },
            { provide: ViewportService, useValue: { isMobile: mobile } },
            { provide: FD_UI_DIALOG_DATA, useValue: { sourceDate, targetDate, today: targetDate, timeZoneId: 'UTC', filteredSource } },
            { provide: FdUiDialogRef, useValue: ref },
            { provide: MealService, useValue: { queryOverview, repeatDay } },
            { provide: MealRepeatDayUndoService, useValue: { offer: vi.fn() } },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ru', {
        MEAL_LIST: {
            REPEAT_DAY: {
                TITLE: 'Повторить день',
                AGAIN: 'Добавить ещё раз',
                ADD_ONE: 'Добавить {{count}} приём',
                EXISTING: 'Уже добавлено',
                REPEATED: 'Добавится ещё раз',
                REACHED: 'Цель достигнута',
            },
            EXCESS: 'Сверх цели',
        },
        GENERAL: { UNITS: { KCAL: 'ккал' } },
    });
    await firstValueFrom(translate.use('ru'));
    const fixture = TestBed.createComponent(MealRepeatDayDialogComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const button = (selector: string): HTMLButtonElement => {
        const element = host.querySelector(selector);
        if (!(element instanceof HTMLButtonElement)) {
            throw new Error(selector);
        }
        return element;
    };
    const click = (selector: string): void => {
        button(selector).click();
        fixture.detectChanges();
    };
    const checkbox = (selector: string): HTMLInputElement => {
        const element = host.querySelector(selector);
        if (!(element instanceof HTMLInputElement)) {
            throw new Error(selector);
        }
        return element;
    };
    return { fixture, host, click, checkbox, button, ref, repeatDay, queryOverview, mobile, today };
}

describe('MealRepeatDayDialogComponent', () => {
    it('requires an explicit check for a duplicate and keeps the bulk selector mixed after skipping it', async () => {
        const { host, fixture, checkbox, button, click, repeatDay, ref } = await setupAsync();
        const bulk = checkbox('#repeat-day-all');
        const first = checkbox('fd-meal-repeat-day-item input');
        expect(host.querySelector('h2')?.textContent).toContain('Повторить день');
        expect(host.textContent).toContain('Уже добавлено');
        expect(bulk.indeterminate).toBe(true);
        expect(first.checked).toBe(false);
        expect(button('.save button').textContent).toContain('Добавить 1 приём');
        bulk.click();
        fixture.detectChanges();
        expect(button('.save button').disabled).toBe(true);
        bulk.click();
        fixture.detectChanges();
        expect(bulk.indeterminate).toBe(true);
        expect(first.checked).toBe(false);
        first.click();
        fixture.detectChanges();
        expect(host.textContent).toContain('Добавится ещё раз');
        expect(button('.save button').textContent).toContain('Добавить ещё раз');
        click('.save button');
        expect(repeatDay).toHaveBeenCalledWith(
            expect.objectContaining({
                items: [expect.objectContaining({ allowDuplicate: true }), expect.objectContaining({ allowDuplicate: false })],
            }),
            expect.any(String),
        );
        expect(ref.close).toHaveBeenCalledWith({ targetDate });
    });

    it('scales expanded portions, updates totals, and falls back to the meal plate when the photo fails', async () => {
        const { host, click, button, fixture } = await setupAsync();
        const lunch = 'fd-meal-repeat-day-item:last-child';
        expect(button('.step button').disabled).toBe(true);
        click(`${lunch} .details button`);
        expect(button(`${lunch} .details button`).getAttribute('aria-expanded')).toBe('true');
        expect(host.textContent).toContain('Цель достигнута');
        click(`${lunch} .step fd-ui-button:last-child button`);
        expect(host.querySelector(`${lunch} ul`)?.textContent).toContain('125');
        expect(host.querySelector(`${lunch} output`)?.textContent).toContain('1,25');
        expect(host.textContent).toContain('Сверх цели');
        const image = host.querySelector('img');
        if (!(image instanceof HTMLImageElement)) {
            throw new Error('Missing meal image');
        }
        expect(image.getAttribute('src')).toBe('assets/images/lunch.jpg');
        image.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(image.getAttribute('src')).toContain('assets/images/meal-plans/plate-');
    });
});

describe('MealRepeatDayDialogComponent dates and loading', () => {
    it('explains the complete day only for the original filtered date', async () => {
        const { fixture, host } = await setupAsync(false, undefined, true);
        expect(host.querySelector('.filter-hint')).toBeTruthy();
        fixture.componentInstance['changeDate']('source', '2026-12-29');
        fixture.detectChanges();
        expect(host.querySelector('.filter-hint')).toBeNull();
        fixture.componentInstance['changeDate']('source', sourceDate);
        fixture.detectChanges();
        expect(host.querySelector('.filter-hint')).toBeTruthy();
    });

    it('warns about a different breakfast and locks selected portions while saving', async () => {
        const prior = { ...meal('other', 'Breakfast'), items: [], unknownNutrients: ['caloriesPerBase'] };
        const { host, checkbox, button, click, fixture, repeatDay, ref } = await setupAsync(false, [prior]);
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.OCCUPIED');
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.TAKEN');
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.UNKNOWN');
        expect(host.querySelector('.meter')).toBeNull();
        checkbox('fd-meal-repeat-day-item input').click();
        fixture.detectChanges();
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.EXTRA');
        expect(button('.step button').disabled).toBe(false);
        repeatDay.mockReturnValueOnce(NEVER);
        click('.save button');
        expect(button('.step button').disabled).toBe(true);
        expect(checkbox('#repeat-day-all').disabled).toBe(true);
        fixture.debugElement.query(By.css('.actions fd-ui-button:first-child')).triggerEventHandler('click');
        expect(ref.close).not.toHaveBeenCalled();
    });

    it('omits warnings for an empty target and avoids stale relative date labels', async () => {
        const { host, fixture, today, mobile } = await setupAsync(false, []);
        expect(host.querySelector('.hint')).toBeNull();
        const input = fixture.debugElement.query(By.directive(FdUiDateInputComponent)).injector.get(FdUiDateInputComponent);
        expect(input.todayLabel()).toContain('QUICK_MEAL.TODAY, 31');
        mobile.set(true);
        fixture.detectChanges();
        expect(input.todayLabel()).toBe('QUICK_MEAL.TODAY');
        today.set(new Date('2027-01-01T00:00:00'));
        fixture.detectChanges();
        expect(input.todayLabel()).toBeUndefined();
        expect(input.yesterdayLabel()).toBeUndefined();
    });
    it('keeps local days, blocks equal dates, and cancels without saving', async () => {
        const { fixture, button, click, queryOverview, repeatDay, ref, host } = await setupAsync();
        const fields = fixture.debugElement.queryAll(By.directive(FdUiDateInputComponent));
        expect(fields).toHaveLength(2);
        const from = fields[0]?.injector.get(FdUiDateInputComponent);
        const to = fields[1]?.injector.get(FdUiDateInputComponent);
        if (from === undefined || to === undefined) {
            throw new Error('Missing date inputs');
        }
        from.value.set(null);
        fixture.detectChanges();
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.NO_DATE');
        expect(host.textContent).not.toContain('MEAL_LIST.REPEAT_DAY.EMPTY');
        from.value.set(new Date('2026-12-31T00:00:00'));
        fixture.detectChanges();
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.SAME_DATE');
        expect(button('.save button').disabled).toBe(true);
        to.value.set(new Date('2027-01-01T00:00:00'));
        fixture.detectChanges();
        expect(queryOverview).toHaveBeenLastCalledWith(1, 1, expect.objectContaining({ diaryDate: '2027-01-01' }), expect.anything());
        click('.actions fd-ui-button:first-child button');
        expect(ref.close).toHaveBeenCalledWith();
        expect(repeatDay).not.toHaveBeenCalled();
    });

    it('offers retry on load failure and does not present an empty day', async () => {
        const { host, click, button, queryOverview } = await setupAsync(true);
        expect(host.textContent).toContain('MEAL_LIST.REPEAT_DAY.LOAD_ERROR');
        expect(host.textContent).not.toContain('MEAL_LIST.REPEAT_DAY.EMPTY');
        expect(button('.save button').disabled).toBe(true);
        queryOverview.mockClear();
        click('.error button');
        expect(queryOverview).toHaveBeenCalled();
    });
});
