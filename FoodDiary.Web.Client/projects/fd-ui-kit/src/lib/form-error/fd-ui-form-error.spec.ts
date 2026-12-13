import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { emailError, maxLengthError, minLengthError, type ValidationError } from '@angular/forms/signals';
import { TranslateService, type TranslationObject } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import {
    FD_VALIDATION_ERRORS,
    type FdSignalFormField,
    FdUiFormErrorComponent,
    type FdValidationErrors,
    getNumberProperty,
    resolveSignalFormFieldError,
} from './fd-ui-form-error';

const REQUIRED_LENGTH = 8;

function host(fixture: ComponentFixture<FdUiFormErrorComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function requireElement(fixture: ComponentFixture<FdUiFormErrorComponent>, selector: string): HTMLElement {
    const element = host(fixture).querySelector<HTMLElement>(selector);
    if (element === null) {
        throw new Error(`Expected element ${selector} to exist.`);
    }

    return element;
}

async function createComponentAsync(error: string | null = 'FORM_ERRORS.UNKNOWN'): Promise<ComponentFixture<FdUiFormErrorComponent>> {
    await TestBed.configureTestingModule({ providers: [provideTranslateTesting()] }).compileComponents();

    const fixture = TestBed.createComponent(FdUiFormErrorComponent);
    fixture.componentRef.setInput('error', error);
    fixture.detectChanges();
    return fixture;
}

describe('FdUiFormErrorComponent', () => {
    registerDirectErrorTests();
    registerSignalFormErrorTests();
});

function setTranslations(translations: TranslationObject): void {
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', translations);
    translate.use('en').subscribe();
}

describe('shared validation message contracts', () => {
    const messages = {
        FORM_ERRORS: {
            REQUIRED: 'Confirm this option',
            EMAIL: 'Enter a valid email address',
            INVALID_NUMBER: 'Enter a number',
            MAX_LENGTH: 'Use up to {{ requiredLength }} characters',
            NON_EMPTY_ARRAY: 'Add at least one item',
            INVALID_MIN_AMOUNT_MUST_BE_MORE_ZERO: 'Enter at least {{ min }}',
            INVALID_MAX_AMOUNT: 'Enter at most {{ max }}',
            USER_EXISTS: 'Account already exists',
            PASSWORD: { MIN_LENGTH: 'Use at least {{ requiredLength }} characters', MATCH: 'Passwords must match' },
        },
    };

    it.each([
        { error: { kind: 'requiredTrue' }, expected: 'Confirm this option' },
        { error: emailError(), expected: 'Enter a valid email address' },
        { error: { kind: 'invalidNumber' }, expected: 'Enter a number' },
        { error: minLengthError(REQUIRED_LENGTH), expected: 'Use at least 8 characters' },
        { error: maxLengthError(REQUIRED_LENGTH), expected: 'Use up to 8 characters' },
        { error: { kind: 'nonEmptyArray' }, expected: 'Add at least one item' },
        { error: { kind: 'min', min: 1 }, expected: 'Enter at least 1' },
        { error: { kind: 'max', max: 100 }, expected: 'Enter at most 100' },
        { error: { kind: 'userExists' }, expected: 'Account already exists' },
        { error: { kind: 'matchField' }, expected: 'Passwords must match' },
    ])('resolves the localized $error.kind error and its bounds', async ({ error, expected }) => {
        await TestBed.configureTestingModule({ providers: [provideTranslateTesting()] }).compileComponents();
        setTranslations(messages);
        const errors = TestBed.inject(FD_VALIDATION_ERRORS);
        const translate = TestBed.inject(TranslateService);

        expect(resolveSignalFormFieldError(createSignalField(error), errors, translate)).toBe(expected);
    });
});

describe('form error rendering boundaries', () => {
    it('interpolates the form-level error with its supplied context', async () => {
        const fixture = await createComponentAsync(null);
        expect(host(fixture).querySelector('[role="alert"]')).toBeNull();

        setTranslations({ FORM_ERRORS: { WAIT: 'Try again in {{ seconds }} seconds' } });
        fixture.componentRef.setInput('context', { seconds: REQUIRED_LENGTH });
        fixture.componentRef.setInput('error', 'FORM_ERRORS.WAIT');
        fixture.detectChanges();
        expect(requireElement(fixture, '[role="alert"]').textContent.trim()).toBe('Try again in 8 seconds');
    });

    it('uses a visible translation key when a browser locale provides a message group instead of text', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        setTranslations({ FORM_ERRORS: { REQUIRED: { description: 'Message group' } } });
        const translate = TestBed.inject(TranslateService);
        expect(translate.instant('FORM_ERRORS.REQUIRED')).toEqual({ description: 'Message group' });
        expect(resolveSignalFormFieldError(createSignalField({ kind: 'required' }), TestBed.inject(FD_VALIDATION_ERRORS), translate)).toBe(
            'FORM_ERRORS.REQUIRED',
        );

        const direct = TestBed.createComponent(FdUiFormErrorComponent);
        direct.componentRef.setInput('error', 'FORM_ERRORS.REQUIRED');
        direct.detectChanges();
        const rendered = direct.nativeElement as HTMLElement;
        expect(rendered.querySelector('[role="alert"]')?.textContent.trim()).toBe('FORM_ERRORS.REQUIRED');
    });
});

function registerDirectErrorTests(): void {
    describe('direct error', () => {
        it('renders an alert live region for the error message', async () => {
            const fixture = await createComponentAsync();
            const errorText = requireElement(fixture, '.fd-ui-form-error__text');

            expect(errorText.getAttribute('role')).toBe('alert');
            expect(errorText.getAttribute('aria-live')).toBe('assertive');
        });

        it('does not render when direct error is empty', async () => {
            const fixture = await createComponentAsync('');

            expect(host(fixture).querySelector('.fd-ui-form-error__text')).toBeNull();
        });

        it('extracts numeric validation property only from object values', () => {
            expect(getNumberProperty({ requiredLength: REQUIRED_LENGTH }, 'requiredLength')).toBe(REQUIRED_LENGTH);
            expect(getNumberProperty({ requiredLength: '8' }, 'requiredLength')).toBeUndefined();
            expect(getNumberProperty(null, 'requiredLength')).toBeUndefined();
            expect(getNumberProperty('error', 'requiredLength')).toBeUndefined();
        });
    });
}

function createSignalField(
    error: ValidationError | null,
    overrides: {
        dirty?: boolean;
        invalid?: boolean;
        touched?: boolean;
    } = {},
): FdSignalFormField {
    return () => ({
        dirty: (): boolean => overrides.dirty ?? false,
        errors: (): ValidationError[] => (error === null ? [] : [error]),
        invalid: (): boolean => overrides.invalid ?? true,
        touched: (): boolean => overrides.touched ?? true,
    });
}

function registerSignalFormErrorTests(): void {
    describe('signal form error resolver', () => {
        it('shows no field message when only a descendant is invalid', () => {
            TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
            const field = createSignalField(null, { touched: true, invalid: true });

            expect(resolveSignalFormFieldError(field, {}, TestBed.inject(TranslateService))).toBeNull();
        });

        it('maps Signal Forms minLength errors to the legacy minlength resolver key and params', async () => {
            await TestBed.configureTestingModule({
                imports: [],
                providers: [provideTranslateTesting()],
            }).compileComponents();
            const translate = TestBed.inject(TranslateService);
            const validationErrors: FdValidationErrors = {
                minlength: error => ({
                    key: 'FORM_ERRORS.PASSWORD.MIN_LENGTH',
                    params: { requiredLength: getNumberProperty(error, 'requiredLength') },
                }),
            };
            const error: ValidationError = Object.assign({ kind: 'minLength' }, { minLength: REQUIRED_LENGTH });
            const field = createSignalField(error);

            expect(resolveSignalFormFieldError(field, validationErrors, translate)).toBe('FORM_ERRORS.PASSWORD.MIN_LENGTH');
        });

        it('respects showOnDirty when resolving Signal Forms errors', async () => {
            await TestBed.configureTestingModule({
                imports: [],
                providers: [provideTranslateTesting()],
            }).compileComponents();
            const translate = TestBed.inject(TranslateService);
            const validationErrors: FdValidationErrors = {
                required: () => 'FORM_ERRORS.REQUIRED',
            };
            const error: ValidationError = { kind: 'required' };
            const field = createSignalField(error, { dirty: true, touched: false });

            expect(resolveSignalFormFieldError(field, validationErrors, translate, { showOnDirty: false })).toBeNull();
            expect(resolveSignalFormFieldError(field, validationErrors, translate)).toBe('FORM_ERRORS.REQUIRED');
        });

        it('returns unknown for unmapped Signal Forms errors', async () => {
            await TestBed.configureTestingModule({
                imports: [],
                providers: [provideTranslateTesting()],
            }).compileComponents();
            const translate = TestBed.inject(TranslateService);
            const error: ValidationError = { kind: 'custom' };
            const field = createSignalField(error);

            expect(resolveSignalFormFieldError(field, {}, translate)).toBe('FORM_ERRORS.UNKNOWN');
        });

        it('keeps positional values from a collection-shaped custom error out of translation parameters', () => {
            TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
            const error = Object.assign(['Breakfast', 'Dinner'], { kind: 'duplicateMealNames' });
            const duplicateMealNames = vi.fn(() => 'FORM_ERRORS.DUPLICATE_MEAL_NAMES');
            const field = createSignalField(error);

            expect(resolveSignalFormFieldError(field, { duplicateMealNames }, TestBed.inject(TranslateService))).toBe(
                'FORM_ERRORS.DUPLICATE_MEAL_NAMES',
            );
            expect(duplicateMealNames).toHaveBeenCalledExactlyOnceWith({});
        });
    });
}
