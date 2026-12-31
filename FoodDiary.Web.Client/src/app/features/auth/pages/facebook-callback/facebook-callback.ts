import { afterNextRender, ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { AuthService } from '../../../../services/auth.service';
import { NavigationService } from '../../../../services/navigation.service';
import { FacebookAuthorizationService } from '../../../../shared/auth/facebook-authorization.service';
import { getRecordProperty, getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import { SignInPreferenceService } from '../../lib/sign-in-preference.service';

@Component({
    selector: 'fd-facebook-callback',
    imports: [TranslatePipe, FdUiCardComponent, FdUiButtonComponent],
    templateUrl: './facebook-callback.html',
    styleUrl: './facebook-callback.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FacebookCallbackComponent {
    private readonly preference = inject(SignInPreferenceService);
    private readonly facebook = inject(FacebookAuthorizationService);
    private readonly auth = inject(AuthService);
    private readonly router = inject(Router);
    private readonly navigation = inject(NavigationService);
    private readonly destroyRef = inject(DestroyRef);
    protected readonly authenticated = this.auth.isAuthenticated;
    protected readonly errorKey = signal<string | null>(null);

    public constructor() {
        afterNextRender(() => {
            void this.completeAsync();
        });
    }

    protected retry(): void {
        if (this.authenticated()) {
            void this.openSecurityAsync();
        } else if (this.errorKey() === 'AUTH.FACEBOOK.LINK_REQUIRED') {
            void this.navigation.navigateToAuthAsync('login', '/profile?section=security');
        } else {
            void this.navigation.navigateToAuthAsync('login');
        }
    }

    private async completeAsync(): Promise<void> {
        try {
            const result = await this.facebook.completeAsync();
            if (this.destroyRef.destroyed) {
                return;
            }
            if (result.kind === 'login') {
                this.preference.remember('facebook');
            }
            if (result.kind === 'linked') {
                await this.openSecurityAsync();
            } else if (result.kind !== 'login') {
                this.errorKey.set(result.kind === 'cancelled' ? 'AUTH.FACEBOOK.CANCELLED' : 'AUTH.FACEBOOK.FAILED');
            } else if (this.auth.mustChangePassword()) {
                await this.navigation.navigateToRequiredPasswordChangeAsync(result.returnUrl);
            } else if (this.auth.requiresEmailVerification()) {
                await this.navigation.navigateToEmailVerificationPendingAsync({ autoResend: true, returnUrl: result.returnUrl });
            } else {
                await this.navigation.navigateToReturnUrlAsync(result.returnUrl);
            }
        } catch (error: unknown) {
            this.errorKey.set(errorKey(error));
        }
    }

    private async openSecurityAsync(): Promise<void> {
        await this.router.navigate(['/profile'], { queryParams: { section: 'security' }, replaceUrl: true });
    }
}

const messages = new Map([
    ['Authentication.FacebookAccountLinkRequired', 'AUTH.FACEBOOK.LINK_REQUIRED'],
    ['Authentication.FacebookEmailRequired', 'AUTH.FACEBOOK.EMAIL_REQUIRED'],
    ['Authentication.FacebookAccountMismatch', 'AUTH.FACEBOOK.MISMATCH'],
    ['Authentication.FacebookAlreadyLinked', 'AUTH.FACEBOOK.ALREADY_LINKED'],
    ['Authentication.AccountDeleted', 'AUTH.LOGIN.ACCOUNT_DELETED'],
]);

function errorKey(error: unknown): string {
    const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
    return messages.get(code ?? '') ?? 'AUTH.FACEBOOK.FAILED';
}
