import { ChangeDetectionStrategy, Component, type ElementRef, input, output, viewChild } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';

import { AuthGoogleSectionComponent } from '../auth-google-section/auth-google-section';
import type { RegisterFieldErrors, RegisterFormValues } from '../auth-lib/auth.types';
import { AuthRegisterFieldsComponent } from '../auth-register-fields/auth-register-fields';

@Component({
    selector: 'fd-auth-register-form',
    imports: [
        FdUiFormDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        AuthRegisterFieldsComponent,
        AuthGoogleSectionComponent,
    ],
    templateUrl: './auth-register-form.html',
    styleUrl: '../auth.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthRegisterFormComponent {
    public readonly form = input.required<FieldTree<RegisterFormValues>>();
    public readonly errors = input.required<RegisterFieldErrors>();
    public readonly globalError = input.required<string | null>();
    public readonly isSubmitting = input.required<boolean>();
    public readonly googleReady = input.required<boolean>();
    public readonly emailCodeEnabled = input(false);
    public readonly emailCodeOpen = output();

    public readonly googleButton = viewChild<ElementRef<HTMLElement>>('googleRegisterButton');
}
