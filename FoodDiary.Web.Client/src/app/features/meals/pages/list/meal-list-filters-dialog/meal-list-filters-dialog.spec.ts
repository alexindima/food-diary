import { type ComponentFixture, TestBed } from '@angular/core/testing';
import type { FdUiDateRangeValue } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MealListFiltersDialogComponent, type MealListFiltersDialogData } from './meal-list-filters-dialog';

const MAX_CALORIES = 500;
const dateRange: FdUiDateRangeValue = {
    start: new Date('2026-05-01T00:00:00Z'),
    end: new Date('2026-05-14T00:00:00Z'),
};

describe('MealListFiltersDialogComponent', () => {
    it('enables reset for zero calories and negative binary filters and disables it after reset', async () => {
        const { component } = await setupComponentAsync(null);
        expect(component['canReset']()).toBe(false);
        component['caloriesFromValue'].set(0);
        expect(component['canReset']()).toBe(true);
        component['onReset']();
        expect(component['canReset']()).toBe(false);
        component['onImageChange']('no');
        expect(component['canReset']()).toBe(true);
        component['onReset']();
        expect(component['canReset']()).toBe(false);
    });

    it('should initialize date range from dialog data', async () => {
        const { component } = await setupComponentAsync(dateRange);

        expect(component['formModel']().dateRange).toEqual(dateRange);
    });

    it('should reset date range', async () => {
        const { component } = await setupComponentAsync(dateRange);

        component['onReset']();

        expect(component['formModel']().dateRange).toBeNull();
    });

    it('should close with selected filters', async () => {
        const { component, dialogRef } = await setupComponentAsync(null);
        component['form'].dateRange().value.set(dateRange);
        component['onSelectedMealTypesChange'](['Breakfast', 'DINNER', 'invalid']);
        component['caloriesFromValue'].set('100');
        component['caloriesToValue'].set(MAX_CALORIES);
        component['onImageChange']('yes');
        component['onAiChange']('no');

        component['onApply']();

        expect(dialogRef.close).toHaveBeenCalledWith({
            dateRange,
            mealTypes: ['BREAKFAST', 'DINNER'],
            caloriesFrom: 100,
            caloriesTo: MAX_CALORIES,
            hasImage: true,
            hasAiSession: false,
        });
    });

    it('should cancel native submit and delegate to FormRoot submission', async () => {
        const { component, dialogRef, fixture } = await setupComponentAsync(null);
        const formElement = (fixture.nativeElement as HTMLElement).querySelector('form');
        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        component['form'].dateRange().value.set(dateRange);

        const wasNotCancelled = formElement?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(formElement).not.toBeNull();
        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(dialogRef.close).toHaveBeenCalledWith({
            dateRange,
            mealTypes: [],
            caloriesFrom: null,
            caloriesTo: null,
            hasImage: null,
            hasAiSession: null,
        });
    });

    it('should close with null on cancel', async () => {
        const { component, dialogRef } = await setupComponentAsync(dateRange);

        component['onCancel']();

        expect(dialogRef.close).toHaveBeenCalledWith(null);
    });
});

describe('MealListFiltersDialogComponent calorie validation', () => {
    it('keeps reversed bounds open and permits correcting the range', async () => {
        const { component, dialogRef } = await setupComponentAsync(null);
        component['caloriesFromValue'].set('500');
        component['caloriesToValue'].set('100');
        component['onApply']();

        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(component['caloriesError']()).toBe('MEAL_LIST.FILTER_CALORIES_ORDER');
        expect(component['caloriesFromValue']()).toBe('500');
        component['caloriesToValue'].set('500');
        component['onApply']();
        expect(dialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ caloriesFrom: 500, caloriesTo: 500 }));
        expect(component['caloriesError']()).toBe('');
    });

    it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, 'invalid'])('rejects invalid bound %s', async value => {
        const { component, dialogRef } = await setupComponentAsync(null);
        component['caloriesFromValue'].set(value);
        component['onApply']();

        expect(dialogRef.close).not.toHaveBeenCalled();
        expect(component['caloriesError']()).toBe('MEAL_LIST.FILTER_CALORIES_INVALID');
        component['onReset']();
        expect(component['caloriesError']()).toBe('');
    });
});

async function setupComponentAsync(initialDateRange: FdUiDateRangeValue | null): Promise<{
    component: MealListFiltersDialogComponent;
    dialogRef: { close: ReturnType<typeof vi.fn> };
    fixture: ComponentFixture<MealListFiltersDialogComponent>;
}> {
    const dialogRef = {
        close: vi.fn(),
    };

    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealListFiltersDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FdUiDialogRef, useValue: dialogRef },
                { provide: FD_UI_DIALOG_DATA, useValue: createDialogData(initialDateRange) },
            ],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(MealListFiltersDialogComponent);
    fixture.detectChanges();

    return {
        component: fixture.componentInstance,
        dialogRef,
        fixture,
    };
}

function createDialogData(dateRangeValue: FdUiDateRangeValue | null): MealListFiltersDialogData {
    return {
        dateRange: dateRangeValue,
        mealTypes: [],
        caloriesFrom: null,
        caloriesTo: null,
        hasImage: null,
        hasAiSession: null,
    };
}
