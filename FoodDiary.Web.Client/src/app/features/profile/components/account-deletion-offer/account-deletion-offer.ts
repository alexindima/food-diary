import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiDialogService, FdUiInlineAlertComponent } from 'fd-ui-kit';
import { finalize, merge, takeUntil } from 'rxjs';

import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { PrivacyConsentDialogComponent, type PrivacyConsentDialogData } from '../../dialogs/privacy-consent-dialog/privacy-consent-dialog';
import { AccountDeletionFacade } from '../../lib/account-deletion.facade';

@Component({
    selector: 'fd-account-deletion-offer',
    imports: [NgOptimizedImage, TranslatePipe, FdUiButtonComponent, FdUiCardComponent, FdUiInlineAlertComponent],
    templateUrl: './account-deletion-offer.html',
    styleUrl: './account-deletion-offer.scss',
    providers: [AccountDeletionFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountDeletionOfferComponent {
    protected readonly privacy = inject(PrivacyConsentFacade);
    protected readonly deletion = inject(AccountDeletionFacade);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly sessions = inject(SessionEventsService);

    public readonly dataBusy = input(false);
    protected readonly downloading = signal(false);
    // eslint-disable-next-line local/prefer-protected-template-members -- The privacy page pauses related actions during account deletion or download.
    public readonly accountBusy = computed(() => this.downloading() || this.deletion.busy());
    protected readonly busy = computed(() => this.accountBusy() || this.privacy.busy() || this.dataBusy());
    private showingArchiveInfo = false;

    protected showArchiveInfo(): void {
        if (this.showingArchiveInfo || this.busy()) {
            return;
        }
        const dialog = this.dialogs.open<PrivacyConsentDialogComponent, PrivacyConsentDialogData, boolean>(PrivacyConsentDialogComponent, {
            size: 'sm',
            data: {
                titleKey: 'PRIVACY_CHOICES.ARCHIVE_INFO',
                messageKeys: ['PRIVACY_CHOICES.DOWNLOAD_SCOPE', 'PRIVACY_CHOICES.DOWNLOAD_EXTRA'],
                confirmKey: 'PRIVACY_CHOICES.DOWNLOAD',
            },
        });
        this.showingArchiveInfo = true;
        dialog
            .afterClosed()
            .pipe(
                takeUntil(merge(this.sessions.authenticated$, this.sessions.sessionEnded$)),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.showingArchiveInfo = false;
                    dialog.close(false);
                }),
            )
            .subscribe(confirmed => {
                if (confirmed === true) {
                    void this.downloadAsync();
                }
            });
    }

    protected async downloadAsync(): Promise<void> {
        if (this.busy()) {
            return;
        }
        this.downloading.set(true);
        try {
            await this.privacy.downloadAsync();
        } finally {
            this.downloading.set(false);
        }
    }
}
