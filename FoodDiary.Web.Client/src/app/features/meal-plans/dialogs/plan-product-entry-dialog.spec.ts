import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { assert, describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../shared/models/semantics/meal-quantity';
import { MealPlanDiaryFacade, type MealPlanProductDiaryEntry } from '../lib/meal-plan-diary.facade';
import { plannedMealTypeFromStored } from '../models/meal-plan-values';
import { PlanEntryFrameComponent } from './plan-entry-frame';
import { PlanProductEntryDialogComponent, type PlanProductEntryDialogData } from './plan-product-entry-dialog';

const recorded: MealPlanProductDiaryEntry = {
    mealId: entityId<'meal'>('entry'),
    canRemoveFromPlan: true,
    planProductId: entityId<'meal-plan-product'>('planned'),
    productId: entityId<'product'>('milk'),
    date: calendarDate('2028-02-29'),
    revision: 'original',
    amount: 125,
    unit: MeasurementUnit.ML,
    baseAmount: 250,
    caloriesPerBase: 140,
    proteinsPerBase: 8,
    fatsPerBase: 0,
    carbsPerBase: null,
};

type ProductDialog = {
    frame: PlanEntryFrameComponent;
    data: PlanProductEntryDialogData;
    host: HTMLElement;
    nutrition: () => string[];
    changeAmount: (value: string) => void;
    click: (action: string) => void;
    submit: () => void;
    saveProduct: Mock<MealPlanDiaryFacade['saveProduct']>;
    remove: Mock<MealPlanDiaryFacade['remove']>;
    close: Mock;
    toast: { success: Mock; error: Mock };
};

function openDialog(entry: MealPlanProductDiaryEntry | null = null, readonly = false): ProductDialog {
    const data: PlanProductEntryDialogData = {
        date: recorded.date,
        caption: 'Thursday',
        readonly,
        product: {
            id: recorded.planProductId,
            productId: recorded.productId,
            name: 'Milk',
            mealType: plannedMealTypeFromStored('Breakfast'),
            mealTypeKey: 'MEAL_PLANS.MEAL_TYPE.BREAKFAST',
            amount: 200,
            unit: MeasurementUnit.G,
            unitKey: 'GENERAL.UNITS.G',
            measurementRevision: 2,
            baseAmount: 100,
            caloriesPerBase: 50,
            proteinsPerBase: 4,
            fatsPerBase: null,
            carbsPerBase: 0,
            entry,
        },
    };
    const saveProduct = vi.fn<MealPlanDiaryFacade['saveProduct']>().mockReturnValue(of(recorded));
    const remove = vi.fn<MealPlanDiaryFacade['remove']>().mockReturnValue(of(undefined));
    const close = vi.fn();
    const toast = { success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
        imports: [PlanProductEntryDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: (): Mock => vi.fn() } },
            { provide: FdUiToastService, useValue: toast },
            { provide: MealPlanDiaryFacade, useValue: { saveProduct, remove } },
        ],
    });
    const fixture = TestBed.createComponent(PlanProductEntryDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return {
        frame: fixture.debugElement.query(By.directive(PlanEntryFrameComponent)).injector.get(PlanEntryFrameComponent),
        data,
        host,
        saveProduct,
        remove,
        close,
        toast,
        nutrition: (): string[] => Array.from(host.querySelectorAll('.nutrition strong'), element => element.textContent.trim()),
        changeAmount: (value: string): void => {
            const input = host.querySelector('input');
            assert.instanceOf(input, HTMLInputElement);
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
        },
        click: (action: string): void => {
            const button = [...host.querySelectorAll('button')].find(item => item.textContent.includes(`MEAL_PLANS.UI.${action}`));
            assert.instanceOf(button, HTMLButtonElement);
            button.click();
            fixture.detectChanges();
        },
        submit: (): void => {
            fixture.debugElement.query(By.css('[fdUiDialogFooter] fd-ui-button:last-child')).triggerEventHandler('click');
        },
    };
}

describe('PlanProductEntryDialogComponent removal', () => {
    it('routes protected product entries to their diary day without removing them', () => {
        const dialog = openDialog({ ...recorded, canRemoveFromPlan: false });
        const buttons = Array.from(dialog.host.querySelectorAll('button'), button => button.textContent.trim());
        expect(buttons).not.toContain('MEAL_PLANS.UI.REMOVE');
        dialog.click('OPEN_DIARY');
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith({ openDiary: recorded.date });
        expect(dialog.remove).not.toHaveBeenCalled();
        expect(dialog.saveProduct).not.toHaveBeenCalled();
    });
});

describe('PlanProductEntryDialogComponent', () => {
    it('logs the scheduled product at a fractional amount and ignores duplicate submissions', () => {
        const dialog = openDialog();
        expect(dialog.host.textContent).toContain('MEAL_PLANS.MEAL_TYPE.BREAKFAST · Thursday');
        expect(dialog.host.querySelector('input')?.value).toBe('200');
        expect(dialog.nutrition()).toEqual(['100 GENERAL.UNITS.KCAL', '8 GENERAL.UNITS.G', '0 GENERAL.UNITS.G']);
        const amount = 125.5;
        dialog.changeAmount('125,5');
        expect(dialog.nutrition()).toEqual(['62.8 GENERAL.UNITS.KCAL', '5 GENERAL.UNITS.G', '0 GENERAL.UNITS.G']);
        const pending = new Subject<MealPlanProductDiaryEntry>();
        dialog.saveProduct.mockReturnValue(pending);
        dialog.click('ADD');
        dialog.submit();
        expect(dialog.saveProduct).toHaveBeenCalledExactlyOnceWith(dialog.data.product, recorded.date, amount, null);
        expect(dialog.host.querySelector('input')?.readOnly).toBe(true);
        pending.next(recorded);
        pending.complete();
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
        expect(dialog.toast.success).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.UI.SAVED');
    });

    it('keeps the saved unit and nutritional basis after a catalog edit', () => {
        const dialog = openDialog(recorded);
        expect(dialog.host.querySelector('input')?.value).toBe('125');
        expect(dialog.host.querySelector('input')?.getAttribute('aria-label')).toBe('MEAL_PLANS.UI.AMOUNT, GENERAL.UNITS.ML');
        expect(dialog.nutrition()).toEqual(['70 GENERAL.UNITS.KCAL', '4 GENERAL.UNITS.G', '0 GENERAL.UNITS.G']);
        const amount = 62.5;
        dialog.changeAmount(String(amount));
        expect(dialog.nutrition()).toEqual(['35 GENERAL.UNITS.KCAL', '2 GENERAL.UNITS.G', '0 GENERAL.UNITS.G']);
        dialog.click('SAVE');
        expect(dialog.saveProduct).toHaveBeenCalledExactlyOnceWith(dialog.data.product, recorded.date, amount, recorded);
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
    });

    it('completes a pending save without submitting when the user has cleared the quantity', () => {
        const dialog = openDialog();
        const save = dialog.frame.saveEntry();
        dialog.changeAmount('');
        const complete = vi.fn();
        const next = vi.fn();
        save().subscribe({ next, complete });
        expect(complete).toHaveBeenCalledOnce();
        expect(next).not.toHaveBeenCalled();
        expect(dialog.saveProduct).not.toHaveBeenCalled();
    });

    it('rejects invalid input without losing the ability to log a valid amount', () => {
        const dialog = openDialog();
        for (const value of ['', '1,2.3', '-1', '0', String(MAXIMUM_CONSUMED_QUANTITY + 1)]) {
            dialog.changeAmount(value);
            dialog.submit();
            expect(dialog.nutrition()).toEqual([]);
            expect(dialog.host.textContent).toContain('MEAL_PLANS.UI.BAD_AMOUNT');
        }
        expect(dialog.saveProduct).not.toHaveBeenCalled();
        dialog.changeAmount(String(MAXIMUM_CONSUMED_QUANTITY));
        dialog.click('ADD');
        expect(dialog.saveProduct).toHaveBeenCalledOnce();
    });

    it('removes only the original entry after explicit confirmation, even with unfinished input', () => {
        const dialog = openDialog(recorded);
        dialog.changeAmount('');
        dialog.click('REMOVE');
        expect(dialog.remove).not.toHaveBeenCalled();
        expect(dialog.host.textContent).toContain('MEAL_PLANS.UI.CONFIRM');
        dialog.click('REMOVE');
        expect(dialog.remove).toHaveBeenCalledExactlyOnceWith(recorded);
        expect(dialog.saveProduct).not.toHaveBeenCalled();
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
        expect(dialog.toast.success).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.UI.REMOVED');
    });

    it('does not expose mutations when only preview is allowed', () => {
        const dialog = openDialog(null, true);
        expect(dialog.host.querySelector('input')).toBeNull();
        expect(dialog.host.querySelector('[fdUiDialogFooter]')).toBeNull();
        expect(dialog.nutrition()[0]).toBe('100 GENERAL.UNITS.KCAL');
    });
});

describe('PlanProductEntryDialogComponent conflicts', () => {
    it.each([new Error('offline'), new HttpErrorResponse({ status: HttpStatusCode.NotFound })])(
        'keeps a new entry editable after a failed save (%s)',
        error => {
            const dialog = openDialog();
            dialog.saveProduct.mockReturnValueOnce(throwError(() => error));
            dialog.click('ADD');
            expect(dialog.toast.error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.UI.WRITE_ERROR');
            expect(dialog.close).not.toHaveBeenCalled();
            dialog.click('ADD');
            expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
        },
    );

    it.each([
        { status: HttpStatusCode.Conflict, code: 'Product.MeasurementConflict', message: 'PRODUCT_CONFLICT' },
        { status: HttpStatusCode.NotFound, code: 'Product.NotAccessible', message: 'RECIPE_UNAVAILABLE' },
        { status: HttpStatusCode.Conflict, code: 'Meal.Changed', message: 'ADD_CONFLICT' },
    ])('refreshes the plan after $code on create', ({ status, code, message }) => {
        const dialog = openDialog();
        dialog.saveProduct.mockReturnValue(throwError(() => new HttpErrorResponse({ status, error: { code } })));
        dialog.click('ADD');
        expect(dialog.toast.error).toHaveBeenCalledExactlyOnceWith(`MEAL_PLANS.UI.${message}`);
        expect(dialog.toast.success).not.toHaveBeenCalled();
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadPlan');
    });

    it('refreshes stale diary data on edit without retrying', () => {
        const dialog = openDialog(recorded);
        dialog.saveProduct.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        dialog.click('SAVE');
        expect(dialog.saveProduct).toHaveBeenCalledOnce();
        expect(dialog.toast.error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.UI.ENTRY_CONFLICT');
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith('reloadDiary');
    });
});
