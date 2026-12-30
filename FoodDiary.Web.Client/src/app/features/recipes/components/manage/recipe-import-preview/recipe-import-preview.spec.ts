import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA, FdUiDialogRef, FdUiDialogService } from 'fd-ui-kit';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../../../shared/models/product.data';
import { prepareRecipeImport } from '../recipe-manage-lib/recipe-import-merge';
import { createRecipeFormValue, createRecipeIngredientValue, createRecipeStepValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import { injectRecipeImportPreview, RecipeImportPreviewComponent } from './recipe-import-preview';

const QUANTITY = 150;

function setup(unit: MeasurementUnit): {
    host: HTMLElement;
    close: ReturnType<typeof vi.fn>;
    settledAsync: () => Promise<void>;
} {
    const close = vi.fn();
    const current = createRecipeFormValue();
    current.steps = [{ ...createRecipeStepValue(), description: 'Previous step' }];
    const source = {
        name: 'Tart',
        steps: [
            {
                ...createRecipeStepValue(),
                description: 'Mix',
                ingredients: [createRecipeIngredientValue({ textName: 'Flour', amountText: '150 g' })],
            },
        ],
    };
    const selection = of({ type: 'Product', product: { id: 'flour', name: 'Wheat flour', baseUnit: unit } });
    const picker = { afterClosed: (): typeof selection => selection };
    TestBed.configureTestingModule({
        imports: [RecipeImportPreviewComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: prepareRecipeImport(source, current) },
            { provide: FdUiDialogRef, useValue: { close } },
            { provide: FdUiDialogService, useValue: { open: (): typeof picker => picker } },
        ],
    });
    const fixture = TestBed.createComponent(RecipeImportPreviewComponent);
    fixture.detectChanges();
    const host: unknown = fixture.nativeElement;
    if (!(host instanceof HTMLElement)) {
        throw new Error('Missing preview host');
    }
    return {
        host,
        close,
        settledAsync: async (): Promise<void> => {
            await fixture.whenStable();
            fixture.detectChanges();
        },
    };
}

function click(host: HTMLElement, selector: string): void {
    const control = host.querySelector(selector);
    if (!(control instanceof HTMLButtonElement)) {
        throw new Error(`Missing control ${selector}`);
    }
    control.click();
}

describe('RecipeImportPreviewComponent', () => {
    it('warns about replacing steps and allows cancel without returning a patch', () => {
        const { host, close } = setup(MeasurementUnit.G);
        expect(host.textContent).toContain('RECIPE_MANAGE.IMPORT.REPLACES_STEPS');
        expect(host.textContent).toContain('Tart');
        expect(host.textContent).toContain('Flour');
        expect(host.textContent).toContain('Mix');
        expect(close).not.toHaveBeenCalled();
        click(host, '[fdUiDialogFooter] fd-ui-button:first-child button');
        expect(close).toHaveBeenCalledWith();
    });

    it('keeps the parsed quantity when the chosen product uses the same unit', async () => {
        const { host, close, settledAsync } = setup(MeasurementUnit.G);
        click(host, '.recipe-import-preview__row button');
        await settledAsync();
        expect(host.textContent).toContain('Wheat flour');
        expect(close).not.toHaveBeenCalled();
        click(host, '[fdUiDialogFooter] fd-ui-button:last-child button');
        expect(close).toHaveBeenCalledWith(
            expect.objectContaining({
                steps: [
                    expect.objectContaining({
                        ingredients: [
                            expect.objectContaining({
                                productId: 'flour',
                                amount: QUANTITY,
                                linkedFrom: { name: 'Flour', amountText: '150 g' },
                            }),
                        ],
                    }),
                ],
            }),
        );
    });

    it('never transfers grams into millilitres when units conflict', async () => {
        const { host, close, settledAsync } = setup(MeasurementUnit.ML);
        click(host, '.recipe-import-preview__row button');
        await settledAsync();
        expect(host.querySelector('.recipe-import-preview__warning:not([hidden])')?.textContent).toContain(
            'RECIPE_MANAGE.IMPORT.UNIT_MISMATCH',
        );
        click(host, '[fdUiDialogFooter] fd-ui-button:last-child button');
        expect(close).toHaveBeenCalledWith(
            expect.objectContaining({
                steps: [
                    expect.objectContaining({
                        ingredients: [expect.objectContaining({ textName: 'Flour', amountText: '150 g', productId: null })],
                    }),
                ],
            }),
        );
    });

    it('turns a dismissed preview into null', async () => {
        const closed = of(undefined);
        const dialog = { afterClosed: (): typeof closed => closed };
        const dialogs = { open: (): typeof dialog => dialog };
        TestBed.configureTestingModule({ providers: [{ provide: FdUiDialogService, useValue: dialogs }] });
        const preview = TestBed.runInInjectionContext(injectRecipeImportPreview);
        expect(await preview({ name: 'Draft' }, createRecipeFormValue())).toBeNull();
    });
});
