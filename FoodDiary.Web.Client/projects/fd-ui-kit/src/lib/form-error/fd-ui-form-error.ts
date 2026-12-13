import { ChangeDetectionStrategy, Component, computed, inject, InjectionToken, input } from '@angular/core';
import type { ValidationError } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';

export type FdValidationErrorConfig = {
    key: string;
    params?: Record<string, unknown>;
};

export type FdValidationErrors = Record<string, (error?: unknown) => FdValidationErrorConfig | string>;

export const FD_VALIDATION_ERRORS = new InjectionToken<FdValidationErrors>('FD_VALIDATION_ERRORS', {
    providedIn: 'root',
    factory: (): FdValidationErrors => ({
        required: (): string => 'FORM_ERRORS.REQUIRED',
        requiredTrue: (): string => 'FORM_ERRORS.REQUIRED',
        email: (): string => 'FORM_ERRORS.EMAIL',
        invalidNumber: (): string => 'FORM_ERRORS.INVALID_NUMBER',
        minlength: (error?: unknown): FdValidationErrorConfig => ({
            key: 'FORM_ERRORS.PASSWORD.MIN_LENGTH',
            params: { requiredLength: getNumberProperty(error, 'requiredLength') },
        }),
        maxLength: (error?: unknown): FdValidationErrorConfig => ({
            key: 'FORM_ERRORS.MAX_LENGTH',
            params: { requiredLength: getNumberProperty(error, 'requiredLength') },
        }),
        nonEmptyArray: (): string => 'FORM_ERRORS.NON_EMPTY_ARRAY',
        min: (error?: unknown): FdValidationErrorConfig => ({
            key: 'FORM_ERRORS.INVALID_MIN_AMOUNT_MUST_BE_MORE_ZERO',
            params: { min: getNumberProperty(error, 'min') },
        }),
        max: (error?: unknown): FdValidationErrorConfig => ({
            key: 'FORM_ERRORS.INVALID_MAX_AMOUNT',
            params: { max: getNumberProperty(error, 'max') },
        }),
        userExists: (): string => 'FORM_ERRORS.USER_EXISTS',
        matchField: (): string => 'FORM_ERRORS.PASSWORD.MATCH',
    }),
});

export const getNumberProperty = (value: unknown, property: string): number | undefined => {
    if (typeof value !== 'object' || value === null) {
        return undefined;
    }

    const propertyValue: unknown = Object.getOwnPropertyDescriptor(value, property)?.value;
    return typeof propertyValue === 'number' ? propertyValue : undefined;
};

export type FdSignalFormErrorOptions = {
    showOnDirty?: boolean;
};

export type FdSignalFormFieldState = {
    dirty: () => boolean;
    errors: () => ValidationError[];
    invalid: () => boolean;
    touched: () => boolean;
};

export type FdSignalFormField = () => FdSignalFormFieldState;

export function resolveSignalFormFieldError(
    field: FdSignalFormField,
    validationErrors: Partial<FdValidationErrors> | null | undefined,
    translateService: TranslateService,
    options: FdSignalFormErrorOptions = {},
): string | null {
    const state = field();
    if (!state.invalid() || (!state.touched() && !((options.showOnDirty ?? true) && state.dirty()))) {
        return null;
    }

    const error = state.errors()[0];
    return error === undefined ? null : resolveSignalValidationMessage(error, validationErrors, translateService);
}

/** @internal Resolves an error whose field state has already been checked by the caller. */
export function resolveSignalValidationMessage(
    error: ValidationError,
    validationErrors: Partial<FdValidationErrors> | null | undefined,
    translateService: TranslateService,
): string {
    const key = mapSignalValidationErrorKey(error);
    const resolver = validationErrors?.[key];
    if (resolver === undefined) {
        return translateService.instant('FORM_ERRORS.UNKNOWN');
    }

    const params = getSignalValidationParams(error);
    const result = resolver(params);
    return translateValidationResult(result, params, translateService);
}

export function mapSignalValidationErrorKey(error: ValidationError): string {
    return error.kind === 'minLength' ? 'minlength' : error.kind;
}

export function getSignalValidationParams(error: ValidationError): Record<string, unknown> {
    if (error.kind === 'minLength') {
        return { requiredLength: getNumberProperty(error, 'minLength') };
    }

    if (error.kind === 'maxLength') {
        return { requiredLength: getNumberProperty(error, 'maxLength') };
    }

    return isRecord(error) ? error : {};
}

function translateValidationResult(
    result: FdValidationErrorConfig | string,
    controlParams: Record<string, unknown>,
    translateService: TranslateService,
): string {
    if (typeof result === 'string') {
        return translateMessage(result, translateService, controlParams);
    }

    return translateMessage(result.key, translateService, {
        ...controlParams,
        ...result.params,
    });
}

function translateMessage(key: string, translateService: TranslateService, params?: Record<string, unknown>): string {
    const translated: unknown = translateService.instant(key, params);
    return typeof translated === 'string' ? translated : key;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

@Component({
    selector: 'fd-ui-form-error',
    templateUrl: './fd-ui-form-error.html',
    styleUrl: './fd-ui-form-error.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiFormErrorComponent {
    private readonly translate = inject(TranslateService);

    public readonly error = input<string | null>();
    public readonly context = input<Record<string, unknown>>();

    protected readonly message = computed((): string | null => {
        const error = this.error();
        return error === null || error === undefined || error.length === 0 ? null : translateMessage(error, this.translate, this.context());
    });
}
