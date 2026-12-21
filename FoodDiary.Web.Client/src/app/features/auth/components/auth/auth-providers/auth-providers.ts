import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import type { PasskeyProof } from '../../../../../shared/auth/passkey.data';
import { FacebookEntryButtonComponent } from '../../facebook-entry-button/facebook-entry-button';
import { TelegramEntryButtonComponent } from '../../telegram-entry-button/telegram-entry-button';
import { AuthPasskeyLoginComponent } from '../auth-passkey-login/auth-passkey-login';

@Component({
    selector: 'fd-auth-providers',
    imports: [TranslatePipe, FdUiButtonComponent, FacebookEntryButtonComponent, TelegramEntryButtonComponent, AuthPasskeyLoginComponent],
    templateUrl: './auth-providers.html',
    styleUrls: ['../auth.scss', '../auth-provider-label.scss'],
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
}
