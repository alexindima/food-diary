import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { QuickSignIn } from '../../../lib/sign-in-preference.service';

export type SignInMethod = QuickSignIn | 'email';

const labels = {
    google: ['AUTH.GOOGLE.CONTINUE', 'AUTH.ENTRY.GOOGLE'],
    telegram: ['AUTH.TELEGRAM.CONTINUE', 'AUTH.ENTRY.TELEGRAM'],
    facebook: ['AUTH.FACEBOOK.CONTINUE', 'AUTH.ENTRY.FACEBOOK'],
    passkey: ['AUTH.PASSKEY.SIGN_IN', 'AUTH.ENTRY.PASSKEY'],
    email: ['AUTH.EMAIL_CODE.SIGN_IN', 'AUTH.ENTRY.EMAIL'],
} as const;

@Component({
    selector: 'fd-auth-method-button',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './auth-method-button.html',
    styleUrl: './auth-method-button.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.featured]': 'featured()' },
})
export class AuthMethodButtonComponent {
    public readonly method = input.required<SignInMethod>();
    public readonly disabled = input(false);
    public readonly busy = input(false);
    public readonly featured = input(false);
    public readonly selected = output();
    protected readonly fullLabel = computed(() => labels[this.method()][0]);
    protected readonly label = computed(() => labels[this.method()][1]);
}
