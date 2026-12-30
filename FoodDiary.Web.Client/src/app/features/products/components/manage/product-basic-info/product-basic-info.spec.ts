import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FieldTree, form, min, required, validate } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { MeasurementUnit, ProductType } from '../../../../../shared/models/product.data';
import { ViewportService } from '../../../../../shared/platform/viewport.service';
import {
    getProductMaxAmountForUnit,
    PRODUCT_BRAND_MAX_LENGTH,
    PRODUCT_MAX_PIECE_AMOUNT,
    PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT,
    PRODUCT_MIN_AMOUNT,
} from '../../../lib/product-manage.constants';
import { createProductForm } from '../product-manage-lib/product-manage-form.mapper';
import type { ProductFormValues } from '../product-manage-lib/product-manage-form.types';
import type { ProductNameSuggestion } from '../product-manage-lib/product-name-search.types';
import { ProductVisibilityComponent } from '../product-visibility/product-visibility';
import { ProductBasicInfoComponent } from './product-basic-info';

const INVALID_AMOUNT = 0;

const mobile = signal(false);
let fixture: ComponentFixture<ProductBasicInfoComponent>;
let component: ProductBasicInfoComponent;

beforeEach(() => {
    mobile.set(false);
    TestBed.configureTestingModule({
        imports: [ProductBasicInfoComponent],
        providers: [provideRouter([]), provideTranslateTesting(), { provide: ViewportService, useValue: { isMobile: mobile } }],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        FORM_ERRORS: {
            INVALID_MIN_AMOUNT_MUST_BE_MORE_ZERO: 'FORM_ERRORS.INVALID_MIN_AMOUNT_MUST_BE_MORE_ZERO:{{min}}',
            INVALID_MAX_AMOUNT: 'FORM_ERRORS.INVALID_MAX_AMOUNT:{{max}}',
            MAX_LENGTH: 'FORM_ERRORS.MAX_LENGTH:{{requiredLength}}',
        },
        PRODUCT_AMOUNT_UNITS: { G: 'g' },
    });
    translate.use('en');

    fixture = TestBed.createComponent(ProductBasicInfoComponent);
    component = fixture.componentInstance;
});

describe('Product editor optional controls', () => {
    it('opens the additional mobile fields on a brand error', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        mobile.set(true);
        expect(component['additionalOpen']()).toBe(false);
        productForm.brand().value.set('x'.repeat(PRODUCT_BRAND_MAX_LENGTH + 1));
        productForm.brand().markAsTouched();
        expect(component['additionalOpen']()).toBe(true);
    });
    it('leaves an unchanged visibility pristine', () => {
        const visibility = TestBed.createComponent(ProductVisibilityComponent);
        const formTree = createProductSignalForm();
        visibility.componentRef.setInput('form', formTree);
        visibility.componentInstance['choose'](formTree.visibility().value());
        expect(formTree.visibility().dirty()).toBe(false);
        expect(formTree.visibility().touched()).toBe(false);
    });
});

describe('ProductBasicInfoComponent additional fields', () => {
    it('starts collapsed and opens for an existing comment', () => {
        setRequiredInputs();
        fixture.detectChanges();
        const details = (fixture.nativeElement as HTMLElement).querySelector('details');
        expect(details?.open).toBe(false);
        fixture.componentRef.setInput('expandAdditional', true);
        fixture.detectChanges();
        expect(details?.open).toBe(true);
    });

    it('offers presets in the selected measurement unit', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();
        expect(component['presets']().join(', ')).toBe('30, 50, 75, 100');
        productForm.baseUnit().value.set(MeasurementUnit.PCS);
        expect(component['presets']().join(', ')).toBe('1, 2, 3, 4');
        productForm.baseUnit().value.set(MeasurementUnit.ML);
        expect(component['presets']().join(', ')).toBe('100, 150, 200, 250');
    });
});

describe('ProductBasicInfoComponent options', () => {
    it('builds select options inside the component', () => {
        setRequiredInputs();
        fixture.detectChanges();

        expect(component['unitOptions']().map(option => option.value)).toEqual(Object.values(MeasurementUnit));
        expect(component['productTypeOptions']().map(option => option.value)).toEqual(Object.values(ProductType));
    });

    it('rebuilds select options when language changes', () => {
        setRequiredInputs();
        fixture.detectChanges();
        expect(component['unitOptions']().find(option => option.value === MeasurementUnit.G)?.label).toBe('g');
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', { PRODUCT_AMOUNT_UNITS: { G: 'г' } });
        translate.use('ru');

        expect(component['unitOptions']().find(option => option.value === MeasurementUnit.G)?.label).toBe('г');
    });
});

describe('ProductBasicInfoComponent field errors', () => {
    it('returns required error only after the control becomes touched or dirty', () => {
        const productForm = createProductSignalForm();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['fieldErrors']().name).toBeNull();

        productForm.name().markAsTouched();
        fixture.detectChanges();

        expect(component['fieldErrors']().name).toBe('FORM_ERRORS.REQUIRED');
    });

    it('returns min amount error with validator metadata', () => {
        const productForm = createProductSignalForm(createProductForm());
        productForm.defaultPortionAmount().value.set(INVALID_AMOUNT);
        productForm.defaultPortionAmount().markAsTouched();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['fieldErrors']().defaultPortionAmount).toBe('FORM_ERRORS.INVALID_MIN_AMOUNT_MUST_BE_MORE_ZERO:0.001');
    });

    it('returns max length and max amount errors with validator metadata', () => {
        const productForm = createProductSignalForm(createProductForm());
        productForm.brand().value.set('x'.repeat(PRODUCT_BRAND_MAX_LENGTH + 1));
        productForm.brand().markAsTouched();
        productForm.defaultPortionAmount().value.set(PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT + 1);
        productForm.defaultPortionAmount().markAsTouched();
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['fieldErrors']().brand).toBe(`FORM_ERRORS.MAX_LENGTH:${PRODUCT_BRAND_MAX_LENGTH}`);
        expect(component['fieldErrors']().defaultPortionAmount).toBe(
            `FORM_ERRORS.INVALID_MAX_AMOUNT:${PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT}`,
        );
    });

    it('updates maximum amount from selected serving unit', () => {
        const productForm = createProductSignalForm(createProductForm());
        setRequiredInputs(productForm);
        fixture.detectChanges();

        expect(component['maxAmount']()).toBe(PRODUCT_MAX_WEIGHT_OR_VOLUME_AMOUNT);

        productForm.baseUnit().value.set(MeasurementUnit.PCS);
        fixture.detectChanges();

        expect(component['maxAmount']()).toBe(PRODUCT_MAX_PIECE_AMOUNT);
    });
});

describe('ProductBasicInfoComponent name suggestions', () => {
    it('emits selected product name suggestion when option data has a name', () => {
        const suggestion: ProductNameSuggestion = {
            source: 'openFoodFacts',
            name: 'Apple',
            barcode: '4600000000000',
        };
        const selected: ProductNameSuggestion[] = [];
        setRequiredInputs();
        fixture.detectChanges();
        component['nameSuggestionSelected'].subscribe(value => {
            selected.push(value);
        });

        component['onNameOptionSelected']({
            id: 'apple',
            value: 'Apple',
            label: 'Apple',
            data: suggestion,
        });

        expect(selected).toEqual([suggestion]);
    });

    it('ignores autocomplete options without product suggestion data', () => {
        const selected: ProductNameSuggestion[] = [];
        setRequiredInputs();
        fixture.detectChanges();
        component['nameSuggestionSelected'].subscribe(value => {
            selected.push(value);
        });

        component['onNameOptionSelected']({
            id: 'plain',
            value: 'Plain',
            label: 'Plain',
            data: { label: 'Plain' },
        });

        expect(selected).toEqual([]);
    });
});

function setRequiredInputs(productForm = createProductSignalForm()): void {
    fixture.componentRef.setInput('form', productForm);
    fixture.componentRef.setInput('nameOptions', []);
    fixture.componentRef.setInput('isNameSearchLoading', false);
}

function createProductSignalForm(model = createProductForm()): FieldTree<ProductFormValues> {
    const formModel = signal(model);
    return TestBed.runInInjectionContext(() =>
        form(formModel, path => {
            required(path.name);
            validate(path.brand, ({ value }) => {
                const brand = value();
                return brand !== null && brand.length > PRODUCT_BRAND_MAX_LENGTH
                    ? { kind: 'maxLength', maxLength: PRODUCT_BRAND_MAX_LENGTH }
                    : undefined;
            });
            required(path.defaultPortionAmount);
            min(path.defaultPortionAmount, PRODUCT_MIN_AMOUNT);
            validate(path.defaultPortionAmount, ({ value }) => {
                const maximumAmount = getProductMaxAmountForUnit(formModel().baseUnit);
                return value() > maximumAmount ? { kind: 'max', max: maximumAmount } : undefined;
            });
            required(path.productType);
            required(path.baseUnit);
            required(path.visibility);
        }),
    );
}

describe('Product cover management', () => {
    it('uses the first upload as cover, reorders explicitly and promotes the next remaining photo', () => {
        setRequiredInputs();
        const first = imageSelection('/first.jpg', 'first');
        const second = imageSelection('/second.jpg', 'second');
        component['setPhotos']([first, second]);
        expect(component.form().imageUrl().value()).toEqual(first);
        component['setCover'](second);
        expect(component['productPhotos']()).toEqual([second, first]);
        expect(component.form().imageUrl().value()).toEqual(second);
        component['setPhotos']([first]);
        expect(component.form().imageUrl().value()).toEqual(first);
        component['setPhotos']([]);
        expect(component.form().imageUrl().value()).toBeNull();
    });
});
