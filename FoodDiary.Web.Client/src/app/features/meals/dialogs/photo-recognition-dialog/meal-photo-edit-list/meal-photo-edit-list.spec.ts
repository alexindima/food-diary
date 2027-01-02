import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { updateAiEditableItem } from '../../../../../shared/lib/ai-photo-edit.utils';
import type {
    EditableAiItem,
    ResolutionOptionView,
    UnitOptionView,
} from '../meal-photo-recognition-dialog-lib/meal-photo-recognition-dialog.types';
import { MealPhotoEditListComponent } from './meal-photo-edit-list';

const NATIVE_FIELD_COUNT = 4;

describe('MealPhotoEditListComponent rendering and validation', () => {
    it('renders saved piece/rejected selections and labels every native field', async () => {
        const { fixture } = await setupComponentAsync({
            items: [createEditableItem({ unit: 'pcs', resolution: 'Rejected' })],
            unitOptions: [
                { value: 'g', labelKey: 'PRODUCT_AMOUNT_UNITS.G' },
                { value: 'pcs', labelKey: 'PRODUCT_AMOUNT_UNITS.PCS' },
            ],
            resolutionOptions: [
                { value: 'Accepted', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_ACCEPTED' },
                { value: 'Rejected', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_REJECTED' },
            ],
        });
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector<HTMLSelectElement>('select')?.value).toBe('pcs');
        expect(host.querySelector<HTMLSelectElement>('.photo-ai-dialog__edit-select--resolution')?.value).toBe('Rejected');
        const fields = [...host.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')];
        expect(fields).toHaveLength(NATIVE_FIELD_COUNT);
        for (const field of fields) {
            expect(host.querySelector(`label[for="${field.id}"]`)?.textContent.trim()).toBeTruthy();
        }
    });

    it('shows row errors only after validation and clears each one as its field is corrected', async () => {
        const { component, fixture } = await setupComponentAsync({
            items: [createEditableItem({ name: ' ' }), createEditableItem({ id: 'item-2', amount: 0 })],
        });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { MEAL_MANAGE: { PHOTO_AI_DIALOG: { ROW_INVALID: 'Check row {{row}}' } } });
        await firstValueFrom(translate.use('en'));
        component.itemUpdated.subscribe(({ index, field, value }) => {
            fixture.componentRef.setInput('items', updateAiEditableItem(component.items(), index, field, value));
        });
        const host = fixture.nativeElement as HTMLElement;
        const invalidFields = (): string[] => Array.from(host.querySelectorAll('[aria-invalid="true"]'), field => field.id);
        const alerts = (): string[] => Array.from(host.querySelectorAll('[role="alert"]'), alert => alert.textContent.trim());

        fixture.detectChanges();
        expect(invalidFields()).toEqual([]);
        expect(alerts()).toEqual([]);

        fixture.componentRef.setInput('showErrors', true);
        fixture.detectChanges();
        expect(invalidFields()).toEqual(['saved-ai-item-1-name', 'saved-ai-item-2-amount']);
        expect(alerts()).toEqual(['Check row 1', 'Check row 2']);

        setInputValue(host.querySelector('#saved-ai-item-1-name'), 'Pear');
        fixture.detectChanges();
        expect(invalidFields()).toEqual(['saved-ai-item-2-amount']);
        expect(alerts()).toEqual(['Check row 2']);

        setInputValue(host.querySelector('#saved-ai-item-2-amount'), '125');
        fixture.detectChanges();
        expect(invalidFields()).toEqual([]);
        expect(alerts()).toEqual([]);
    });
});

describe('MealPhotoEditListComponent editing controls', () => {
    it('should emit item updates from name, amount, unit and resolution controls', async () => {
        const { component, fixture } = await setupComponentAsync();
        const updateSpy = vi.fn();
        component['itemUpdated'].subscribe(updateSpy);

        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        setInputValue(host.querySelector('.photo-ai-dialog__edit-input--name'), 'Updated apple');
        setInputValue(host.querySelector('.photo-ai-dialog__edit-input--amount'), '125');
        setSelectValue(host.querySelector('.photo-ai-dialog__edit-select'), 'ml');
        setSelectValue(host.querySelector('.photo-ai-dialog__edit-select--resolution'), 'Rejected');

        expect(updateSpy).toHaveBeenCalledWith({ index: 0, field: 'name', value: 'Updated apple' });
        expect(updateSpy).toHaveBeenCalledWith({ index: 0, field: 'amount', value: '125' });
        expect(updateSpy).toHaveBeenCalledWith({ index: 0, field: 'unit', value: 'ml' });
        expect(updateSpy).toHaveBeenCalledWith({ index: 0, field: 'resolution', value: 'Rejected' });
    });

    it('should emit remove and add actions', async () => {
        const { component, fixture } = await setupComponentAsync();
        const removedSpy = vi.fn();
        const addedSpy = vi.fn();
        component['itemRemoved'].subscribe(removedSpy);
        component['itemAdded'].subscribe(addedSpy);

        fixture.detectChanges();
        const buttons = fixture.debugElement.queryAll(By.directive(FdUiButtonComponent));
        const remove = requiredItem(buttons, 0).injector.get(FdUiButtonComponent);
        const add = requiredItem(buttons, 1).injector.get(FdUiButtonComponent);
        expect(remove.appearance()).toBe('remove-icon');
        expect(remove.variant()).toBe('danger');
        expect(add.appearance()).toBe('dashed');
        requiredItem(buttons, 0).triggerEventHandler('click');
        requiredItem(buttons, 1).triggerEventHandler('click');

        expect(removedSpy).toHaveBeenCalledWith(0);
        expect(addedSpy).toHaveBeenCalledOnce();
    });

    it('should render unit options', async () => {
        const { fixture } = await setupComponentAsync({
            unitOptions: [
                { value: 'g', labelKey: 'PRODUCT_AMOUNT_UNITS.G' },
                { value: 'ml', labelKey: 'PRODUCT_AMOUNT_UNITS.ML' },
            ],
        });

        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const unitSelect = host.querySelector('.photo-ai-dialog__edit-select:not(.photo-ai-dialog__edit-select--resolution)');
        const options = Array.from(unitSelect?.querySelectorAll('option') ?? []).map(option => option.textContent.trim());
        expect(options).toEqual(['PRODUCT_AMOUNT_UNITS.G', 'PRODUCT_AMOUNT_UNITS.ML']);
    });
});

async function setupComponentAsync(
    overrides: Partial<{
        items: EditableAiItem[];
        unitOptions: readonly UnitOptionView[];
        resolutionOptions: readonly ResolutionOptionView[];
    }> = {},
): Promise<{
    component: MealPhotoEditListComponent;
    fixture: ComponentFixture<MealPhotoEditListComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealPhotoEditListComponent],
            providers: [provideTranslateTesting()],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(MealPhotoEditListComponent);
    fixture.componentRef.setInput('items', overrides.items ?? [createEditableItem()]);
    fixture.componentRef.setInput('unitOptions', overrides.unitOptions ?? [{ value: 'ml', labelKey: 'PRODUCT_AMOUNT_UNITS.ML' }]);
    fixture.componentRef.setInput(
        'resolutionOptions',
        overrides.resolutionOptions ?? [{ value: 'Rejected', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.RESOLUTION_REJECTED' }],
    );

    return {
        component: fixture.componentInstance,
        fixture,
    };
}

function createEditableItem(overrides: Partial<EditableAiItem> = {}): EditableAiItem {
    return {
        id: 'item-1',
        name: 'Apple',
        nameEn: 'Apple',
        nameLocal: null,
        amount: 100,
        unit: 'g',
        confidence: 0.9,
        resolution: 'Accepted',
        ...overrides,
    };
}

function setInputValue(input: Element | null, value: string): void {
    if (!(input instanceof HTMLInputElement)) {
        throw new Error('Expected input element.');
    }

    input.value = value;
    input.dispatchEvent(new Event('input'));
}

function setSelectValue(select: Element | null, value: string): void {
    if (!(select instanceof HTMLSelectElement)) {
        throw new Error('Expected select element.');
    }

    select.value = value;
    select.dispatchEvent(new Event('change'));
}
