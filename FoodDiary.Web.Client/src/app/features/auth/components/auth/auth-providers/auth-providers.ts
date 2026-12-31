import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import type { PasskeyProof } from '../../../../../shared/auth/passkey.data';
import type { QuickSignIn } from '../../../lib/sign-in-preference.service';
import { TelegramEntryButtonComponent } from '../../telegram-entry-button/telegram-entry-button';
import { AuthMethodButtonComponent, type SignInMethod } from '../auth-method-button/auth-method-button';
import { AuthPasskeyLoginComponent } from '../auth-passkey-login/auth-passkey-login';

@Component({
    selector: 'fd-auth-providers',
    imports: [TranslatePipe, AuthMethodButtonComponent, TelegramEntryButtonComponent, AuthPasskeyLoginComponent],
    templateUrl: './auth-providers.html',
    styleUrls: ['../auth.scss', './auth-providers.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthProvidersComponent {
    public readonly googleEnabled = input.required<boolean>();
    public readonly googleBusy = input.required<boolean>();
    public readonly passkeysEnabled = input.required<boolean>();
    public readonly facebookEnabled = input.required<boolean>();
    public readonly hiddenTelegram = input.required<boolean>();
    public readonly disabled = input.required<boolean>();
    public readonly googleSelected = output();
    public readonly passkeySelected = output<PasskeyProof>();
    public readonly telegramSelected = output();
    public readonly facebookSelected = output();
    public readonly preferred = input<QuickSignIn | null>(null);
    public readonly showDivider = input(true);
    public readonly telegramAvailability = output<boolean>();
    public readonly emailSelected = output();

    protected readonly methods = computed<ReadonlyArray<SignInMethod | 'divider'>>(() => {
        const methods: SignInMethod[] = [];
        if (this.googleEnabled()) {
            methods.push('google');
        }
        if (!this.hiddenTelegram()) {
            methods.push('telegram');
            if (this.facebookEnabled()) {
                methods.push('facebook');
            }
        }
        if (this.passkeysEnabled()) {
            methods.push('passkey');
        }
        const preferred = this.preferred();
        if (preferred !== null && methods.includes(preferred)) {
            return [preferred, 'divider', ...methods.map(method => (method === preferred ? ('email' as const) : method))];
        }
        return this.showDivider() ? ['divider', ...methods] : methods;
    });

    protected select(method: 'google' | 'facebook' | 'email'): void {
        if (this.disabled()) {
            return;
        }
        const actions = { google: this.googleSelected, facebook: this.facebookSelected, email: this.emailSelected };
        actions[method].emit();
    }
}
