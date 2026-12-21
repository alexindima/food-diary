import { NgTemplateOutlet } from '@angular/common';
import { afterRenderEffect, ChangeDetectionStrategy, Component, type ElementRef, inject, input, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { PasskeyProof } from '../../../../../shared/auth/passkey.data';
import { FacebookEntryButtonComponent } from '../../facebook-entry-button/facebook-entry-button';
import { TelegramEntryButtonComponent } from '../../telegram-entry-button/telegram-entry-button';
import { AuthGoogleManager } from '../auth-lib/auth-google.manager';
import { AuthPasskeyLoginComponent } from '../auth-passkey-login/auth-passkey-login';

@Component({
    selector: 'fd-auth-providers',
    imports: [
        FdUiIconComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        NgTemplateOutlet,
        FacebookEntryButtonComponent,
        TelegramEntryButtonComponent,
        AuthPasskeyLoginComponent,
    ],
    templateUrl: './auth-providers.html',
    styleUrls: ['../auth.scss', '../auth-provider-label.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthProvidersComponent {
    private readonly google = inject(AuthGoogleManager);
    private readonly button = viewChild<ElementRef<HTMLElement>>('googleLoginButton');
    public readonly preferred = input.required<'google' | 'passkey' | null>();
    public readonly passkeysEnabled = input.required<boolean>();
    public readonly facebookEnabled = input.required<boolean>();
    public readonly hiddenTelegram = input.required<boolean>();
    public readonly disabled = input.required<boolean>();
    public readonly globalError = input.required<string | null>();
    public readonly emailSelected = output();
    public readonly passkeySelected = output<PasskeyProof>();
    public readonly telegramSelected = output();
    public readonly facebookSelected = output();
    protected readonly ready = this.google.ready;

    public constructor() {
        // Google sizes its own button once. Wait until Angular has removed [hidden] before measuring.
        afterRenderEffect(onCleanup => {
            const target = this.button()?.nativeElement;
            if (target === undefined || !this.ready()) {
                return;
            }
            const preferred = this.preferred() === 'google';
            let width = target.clientWidth;
            this.google.renderButton(target, preferred);

            if (typeof ResizeObserver === 'undefined') {
                return;
            }
            const observer = new ResizeObserver(() => {
                const nextWidth = target.clientWidth;
                if (nextWidth !== width && nextWidth > 0) {
                    width = nextWidth;
                    this.google.renderButton(target, preferred);
                }
            });
            observer.observe(target);
            onCleanup(() => {
                observer.disconnect();
            });
        });
    }
}
