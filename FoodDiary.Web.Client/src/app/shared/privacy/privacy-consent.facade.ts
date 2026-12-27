import { computed, inject, Injector, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type FdUiDialogRef, FdUiDialogService } from 'fd-ui-kit';
import { concatMap, firstValueFrom, map } from 'rxjs';

import type {
    HealthConsentDialogComponent,
    HealthConsentDialogData,
} from '../../components/shared/health-consent-dialog/health-consent-dialog';
import { AuthService } from '../../services/auth.service';
import { type UserPrivacyState, UserService } from '../api/user.service';
import { SessionEventsService } from '../auth/session-events.service';
import { MarketingConsentService } from '../marketing/marketing-consent.service';
import { BrowserStorageService } from '../platform/browser-storage.service';
import { PrivacyConsentPurpose, type PrivacyConsentPurposeValue } from './privacy-consent-purpose';
import { PRIVACY_NOTICE_VERSION, WEEKLY_ANALYSIS_NOTICE_VERSION } from './privacy-notice-version';

@Service()
export class PrivacyConsentFacade {
    private readonly users = inject(UserService);
    private readonly injector = inject(Injector);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly sessions = inject(SessionEventsService);
    private readonly auth = inject(AuthService);
    private readonly marketing = inject(MarketingConsentService);
    private readonly storage = inject(BrowserStorageService);
    private readonly stateState = signal<UserPrivacyState | null>(null);
    public readonly state = this.stateState.asReadonly();
    private readonly busyState = signal(false);
    public readonly busy = this.busyState.asReadonly();
    private readonly loadFailedState = signal(false);
    public readonly loadFailed = this.loadFailedState.asReadonly();
    private readonly actionFailedState = signal(false);
    public readonly actionFailed = this.actionFailedState.asReadonly();
    public readonly failed = computed(() => this.loadFailed() || this.actionFailed());
    public readonly needsReload = computed(() => {
        const state = this.state();
        return state !== null && state.noticeVersion !== PRIVACY_NOTICE_VERSION;
    });
    private sessionVersion = 0;
    private healthReview: Promise<boolean> | null = null;
    private healthDialog: FdUiDialogRef<HealthConsentDialogComponent, boolean> | null = null;

    public constructor() {
        this.marketing.changed
            .pipe(
                map(allowed => ({ allowed, session: this.sessionVersion })),
                concatMap(async choice => this.syncMarketingAsync(choice.allowed, choice.session)),
                takeUntilDestroyed(),
            )
            .subscribe();
        this.sessions.authenticated$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.reset();
        });
        this.sessions.sessionEnded$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.reset();
        });
    }

    private async syncMarketingAsync(allowed: boolean, session: number): Promise<void> {
        if (session !== this.sessionVersion || !this.auth.isAuthenticated()) {
            return;
        }
        const saved = await this.chooseAsync(PrivacyConsentPurpose.MarketingAttribution, allowed);
        if (session === this.sessionVersion) {
            this.marketing.accountSyncFailed.set(!saved);
        }
    }

    public async downloadAsync(): Promise<void> {
        const session = this.sessionVersion;
        this.busyState.set(true);
        this.actionFailedState.set(false);
        try {
            const { ExportService } = await import('../api/export.service');
            if (session === this.sessionVersion) {
                await firstValueFrom(this.injector.get(ExportService).exportPersonalData());
            }
        } catch {
            if (session === this.sessionVersion) {
                this.actionFailedState.set(true);
            }
        } finally {
            if (session === this.sessionVersion) {
                this.busyState.set(false);
            }
        }
    }

    private reset(): void {
        this.sessionVersion++;
        this.healthReview = null;
        const dialog = this.healthDialog;
        this.healthDialog = null;
        dialog?.close();
        this.stateState.set(null);
        this.loadFailedState.set(false);
        this.actionFailedState.set(false);
        this.busyState.set(false);
        this.marketing.accountSyncFailed.set(false);
    }

    public async flushPendingWithdrawalAsync(): Promise<void> {
        const session = this.sessionVersion;
        const userId = this.users.user()?.id;
        if (userId !== undefined && this.storage.getItem('local', `fd_marketing_withdrawal:${userId}`) === 'pending') {
            const saved = await this.chooseAsync(PrivacyConsentPurpose.MarketingAttribution, false);
            if (session === this.sessionVersion) {
                this.marketing.accountSyncFailed.set(!saved);
            }
        }
    }

    public async loadAsync(): Promise<void> {
        const session = this.sessionVersion;
        this.loadFailedState.set(false);
        this.actionFailedState.set(false);
        try {
            await this.readPrivacyAsync();
        } catch {
            if (session === this.sessionVersion) {
                this.loadFailedState.set(true);
            }
        }
    }

    private async readPrivacyAsync(): Promise<UserPrivacyState> {
        const session = this.sessionVersion;
        const state = await firstValueFrom(this.users.getPrivacy());
        if (session === this.sessionVersion) {
            this.loadFailedState.set(false);
            this.stateState.set(state);
        }
        return state;
    }

    public async chooseAsync(purpose: PrivacyConsentPurposeValue, granted: boolean): Promise<boolean> {
        const session = this.sessionVersion;
        const userId = this.users.user()?.id;
        this.markPendingWithdrawal(purpose, granted, userId);
        this.busyState.set(true);
        this.actionFailedState.set(false);
        try {
            return await this.saveChoiceAsync(purpose, granted, session, userId);
        } catch {
            if (session === this.sessionVersion) {
                this.actionFailedState.set(true);
            }
            return false;
        } finally {
            if (session === this.sessionVersion) {
                this.busyState.set(false);
            }
        }
    }

    private markPendingWithdrawal(purpose: PrivacyConsentPurposeValue, granted: boolean, userId: string | undefined): void {
        if (!granted && userId !== undefined && purpose === PrivacyConsentPurpose.MarketingAttribution) {
            this.storage.setItem('local', `fd_marketing_withdrawal:${userId}`, 'pending');
        }
    }

    private async saveChoiceAsync(
        purpose: PrivacyConsentPurposeValue,
        granted: boolean,
        session: number,
        userId: string | undefined,
    ): Promise<boolean> {
        const state = await this.readPrivacyAsync();
        const weekly = purpose === PrivacyConsentPurpose.WeeklyNutritionAnalysis;
        const version = weekly ? WEEKLY_ANALYSIS_NOTICE_VERSION : PRIVACY_NOTICE_VERSION;
        if (session !== this.sessionVersion || (granted && !this.checkNotice(state, weekly))) {
            return false;
        }
        await firstValueFrom(this.users.updatePrivacy(purpose, granted, version));
        if (userId !== undefined && purpose === PrivacyConsentPurpose.MarketingAttribution) {
            this.storage.removeItem('local', `fd_marketing_withdrawal:${userId}`);
        }
        if (session !== this.sessionVersion) {
            return false;
        }
        const confirmed = await this.readPrivacyAsync();
        return session === this.sessionVersion && isGranted(confirmed, purpose) === granted;
    }

    private checkNotice(state: UserPrivacyState, weekly = false): boolean {
        if (
            weekly ? state.weeklyAnalysisNoticeVersion === WEEKLY_ANALYSIS_NOTICE_VERSION : state.noticeVersion === PRIVACY_NOTICE_VERSION
        ) {
            return true;
        }
        this.actionFailedState.set(true);
        return false;
    }

    public async ensureHealthConsentAsync(forceReview = false, data?: HealthConsentDialogData): Promise<boolean> {
        if (this.healthReview !== null) {
            return this.healthReview;
        }
        const review = this.checkHealthConsentAsync(forceReview, data);
        this.healthReview = review;
        try {
            return await review;
        } finally {
            if (this.healthReview === review) {
                this.healthReview = null;
            }
        }
    }

    private async checkHealthConsentAsync(forceReview: boolean, data?: HealthConsentDialogData): Promise<boolean> {
        const session = this.sessionVersion;
        try {
            this.actionFailedState.set(false);
            const state = await this.readPrivacyAsync();
            if (session !== this.sessionVersion) {
                return false;
            }
            if (!this.checkNotice(state)) {
                return false;
            }
            if (state.healthAcceptedAtUtc !== null) {
                return true;
            }
            if (!forceReview && state.healthDeclinedAtUtc !== null) {
                return false;
            }
            return await this.reviewHealthAsync(session, data);
        } catch {
            if (session === this.sessionVersion) {
                this.actionFailedState.set(true);
            }
            return false;
        }
    }
    private async reviewHealthAsync(session: number, data?: HealthConsentDialogData): Promise<boolean> {
        const { HealthConsentDialogComponent } = await import('../../components/shared/health-consent-dialog/health-consent-dialog');
        if (session !== this.sessionVersion) {
            return false;
        }
        const dialog = this.dialogs.open<HealthConsentDialogComponent, HealthConsentDialogData, boolean>(HealthConsentDialogComponent, {
            data,
            size: 'lg',
            disableClose: true,
        });
        this.healthDialog = dialog;
        const accepted = await firstValueFrom(dialog.afterClosed()).finally(() => {
            if (this.healthDialog === dialog) {
                this.healthDialog = null;
            }
        });
        if (session !== this.sessionVersion) {
            return false;
        }
        const saved = await this.chooseAsync(PrivacyConsentPurpose.HealthTracking, accepted === true);
        return saved && accepted === true && session === this.sessionVersion;
    }
}

function isGranted(state: UserPrivacyState, purpose: PrivacyConsentPurposeValue): boolean {
    switch (purpose) {
        case PrivacyConsentPurpose.HealthTracking: {
            return state.healthAcceptedAtUtc !== null;
        }
        case PrivacyConsentPurpose.AiProcessing: {
            return state.aiAcceptedAtUtc !== null;
        }
        case PrivacyConsentPurpose.WeeklyNutritionAnalysis: {
            return Boolean(state.weeklyAnalysisAcceptedAtUtc);
        }
        case PrivacyConsentPurpose.MarketingAttribution: {
            return state.marketingAcceptedAtUtc !== null;
        }
    }
}
