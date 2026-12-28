import { computed, inject, Injector, Service, signal } from '@angular/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, type Observable } from 'rxjs';

import { AuthService } from '../../services/auth.service';
import { type UserPrivacyState, UserService } from '../api/user.service';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { PRIVACY_NOTICE_VERSION, WEEKLY_ANALYSIS_NOTICE_VERSION } from './privacy-notice-version';
import type { WeeklyInvitation } from './weekly-analysis-invitation';

export function canInvite(state: UserPrivacyState): boolean {
    return (
        state.weeklyAnalysisAvailable === true &&
        state.noticeVersion === PRIVACY_NOTICE_VERSION &&
        state.weeklyAnalysisNoticeVersion === WEEKLY_ANALYSIS_NOTICE_VERSION &&
        (state.weeklyAnalysisAcceptedAtUtc === null || state.weeklyAnalysisAcceptedAtUtc === undefined)
    );
}

@Service()
export class WeeklyAnalysisInvitationService {
    private readonly auth = inject(AuthService);
    private readonly injector = inject(Injector);
    private readonly storage = inject(BrowserStorageService);
    private readonly dismissed = signal<string | null>(null);
    private readonly pending = signal<string | null>(null);
    public readonly owner = computed(() => (this.auth.isPremium() ? this.account() : null));
    public readonly candidate = computed(() => {
        const owner = this.owner();
        if (owner === null || owner === this.dismissed() || this.pending() !== null) {
            return null;
        }
        return this.storage.getItem('local', this.key(owner)) === null ? owner : null;
    });

    public account(): string | null {
        const id = this.auth.getUserId();
        return id !== null && !this.auth.isImpersonating() ? id : null;
    }

    public afterTrial(owner: string | null | undefined): void {
        this.offerAfterActivation(owner, true);
    }

    public afterPremium(owner: string | null): void {
        this.offerAfterActivation(owner, false);
    }

    private offerAfterActivation(owner: string | null | undefined, trial: boolean): void {
        if (owner !== null && this.owner() === owner) {
            void this.openAsync(trial);
        }
    }

    private key(owner: string): string {
        return `fd_weekly_invitation:${WEEKLY_ANALYSIS_NOTICE_VERSION}:${owner}`;
    }

    public dismiss(owner: string): void {
        if (this.owner() === owner) {
            this.dismissed.set(owner);
            this.storage.setItem('local', this.key(owner), 'dismissed');
        }
    }

    public read(): Observable<UserPrivacyState> {
        return this.injector.get(UserService).getPrivacy(true);
    }

    public async openAsync(trial: boolean): Promise<void> {
        const owner = this.candidate();
        if (owner === null) {
            return;
        }
        this.pending.set(owner);
        try {
            const state = await firstValueFrom(this.read());
            if (!canInvite(state) || owner !== this.owner()) {
                return;
            }
            const { WeeklyAnalysisOfferDialogComponent } =
                await import('../../components/shared/weekly-analysis-offer/weekly-analysis-offer-dialog');
            if (owner !== this.owner()) {
                return;
            }
            const dialog = this.injector
                .get(FdUiDialogService)
                .open<InstanceType<typeof WeeklyAnalysisOfferDialogComponent>, WeeklyInvitation, boolean>(
                    WeeklyAnalysisOfferDialogComponent,
                    {
                        size: 'md',
                        data: { owner, currentOwner: this.owner, trial, privacy: state },
                    },
                );
            const accepted = await firstValueFrom(dialog.afterClosed(), { defaultValue: false });
            if (accepted === true) {
                this.dismissed.set(owner);
            } else {
                this.dismiss(owner);
            }
        } catch {
            // Failure of an optional invitation cannot undo a successful activation.
        } finally {
            this.pending.set(null);
        }
    }
}
