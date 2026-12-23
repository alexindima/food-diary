import { Directive, effect, inject, linkedSignal, untracked } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { type FdUiToastDismiss, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { NavigationService } from '../../../services/navigation.service';
import { AuthRecoveryStateService } from '../../../shared/auth/auth-recovery-state.service';

@Directive({ selector: '[fdAuthRecoveryNotice]' })
export class AuthRecoveryNoticeDirective {
    private readonly recovery = inject(AuthRecoveryStateService);
    private readonly auth = inject(AuthService);
    private readonly navigation = inject(NavigationService);
    private readonly toasts = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);

    private readonly title = this.translate.translate(() =>
        this.recovery.issue() === 'logout' ? 'SESSION_RECOVERY.LOGOUT_TITLE' : 'SESSION_RECOVERY.TITLE',
    );
    private readonly detail = this.translate.translate(() =>
        this.recovery.issue() === 'logout' ? 'SESSION_RECOVERY.LOGOUT_PENDING' : 'SESSION_RECOVERY.RESTORE_UNAVAILABLE',
    );
    private readonly action = this.translate.translate('SESSION_RECOVERY.RETRY');
    private readonly dismissal = linkedSignal({
        source: this.recovery.issue,
        computation: (): FdUiToastDismiss | null => null,
    });

    public constructor() {
        effect(onCleanup => {
            const issue = this.recovery.issue();
            if (issue === null || this.recovery.busy() || this.dismissal()?.dismissedByAction === false) {
                return;
            }

            const title = String(this.title());
            const detail = String(this.detail());
            const action = String(this.action());
            const toast = untracked(() =>
                this.toasts.open(title, { key: 'auth-recovery', appearance: 'warning', duration: 0, detail, action }),
            );
            const retry = toast.onAction().subscribe(() => {
                if (this.recovery.issue() === issue) {
                    void this.retryAsync();
                }
            });
            // An action closes the standard toast even when Retry-After prevents a request.
            const closed = toast.afterDismissed().subscribe(event => {
                this.dismissal.set(event);
            });
            onCleanup(() => {
                retry.unsubscribe();
                closed.unsubscribe();
                untracked(() => {
                    toast.dismiss();
                });
            });
        });
    }

    private async retryAsync(): Promise<void> {
        if (this.recovery.busy() || !this.recovery.canRetry()) {
            return;
        }
        if (this.recovery.pendingLogout() !== null) {
            await this.retryLogoutAsync();
            return;
        }
        this.recovery.busy.set(true);
        try {
            const restored = await firstValueFrom(this.auth.refreshSession());
            const returnUrl = this.recovery.returnUrl;
            if (restored) {
                this.recovery.returnUrl = null;
                await this.navigation.navigateToReturnUrlAsync(returnUrl);
            } else if (this.recovery.issue() === null) {
                await this.navigation.navigateToAuthAsync('login', returnUrl ?? undefined);
            }
        } finally {
            this.recovery.busy.set(false);
        }
    }

    private async retryLogoutAsync(): Promise<void> {
        await this.auth.retryPendingLogoutAsync();
        if (this.recovery.issue() === null && !this.auth.isAuthenticated()) {
            const returnUrl = this.recovery.returnUrl;
            this.recovery.returnUrl = null;
            await this.navigation.navigateToAuthAsync('login', returnUrl ?? undefined);
        }
    }
}
