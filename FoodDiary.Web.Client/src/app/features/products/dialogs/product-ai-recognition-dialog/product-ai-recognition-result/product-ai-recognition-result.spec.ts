import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../../../shared/models/product.data';
import { createProductAiRecognitionFormModel } from '../product-ai-recognition-lib/product-ai-recognition.helpers';
import { ProductAiRecognitionResultComponent } from './product-ai-recognition-result';

let fixture: ComponentFixture<ProductAiRecognitionResultComponent>;
let component: ProductAiRecognitionResultComponent;

beforeEach(() => {
    TestBed.configureTestingModule({ imports: [ProductAiRecognitionResultComponent], providers: [provideTranslateTesting()] });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {});
    translate.use('en');
    fixture = TestBed.createComponent(ProductAiRecognitionResultComponent);
    component = fixture.componentInstance;
});

describe('ProductAiRecognitionResultComponent', () => {
    it('builds unit options inside the component', () => {
        setRequiredInputs(['Apple']);
        fixture.detectChanges();

        expect(component['unitOptions']()).toEqual([
            { value: MeasurementUnit.G, label: 'PRODUCT_AMOUNT_UNITS.G' },
            { value: MeasurementUnit.ML, label: 'PRODUCT_AMOUNT_UNITS.ML' },
            { value: MeasurementUnit.PCS, label: 'PRODUCT_AMOUNT_UNITS.PCS' },
        ]);
    });

    it('rebuilds unit options when language changes', () => {
        setRequiredInputs(['Apple']);
        fixture.detectChanges();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', { PRODUCT_AMOUNT_UNITS: { G: 'г', ML: 'мл', PCS: 'шт.' } });
        translate.use('ru');
        fixture.detectChanges();
        expect(component['unitOptions']().map(option => option.label)).toEqual(['г', 'мл', 'шт.']);
    });

    it.each([
        { names: ['Apple'], multiple: false },
        { names: ['Apple', 'Milk'], multiple: true },
    ])('renders $names with multiple-items note=$multiple', ({ names, multiple }) => {
        setRequiredInputs(names);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect([...host.querySelectorAll('.product-ai-dialog__item-chip')].map(chip => chip.textContent.trim())).toEqual(names);
        expect(host.textContent.includes('PRODUCT_AI_DIALOG.MULTIPLE_ITEMS_NOTE')).toBe(multiple);
    });
});

function setRequiredInputs(itemNames: readonly string[]): void {
    const model = signal(createProductAiRecognitionFormModel());
    fixture.componentRef.setInput(
        'form',
        TestBed.runInInjectionContext(() => form(model)),
    );
    fixture.componentRef.setInput('itemNames', itemNames);
}
