import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FD_UI_DIALOG_DATA, FdUiDialogService } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { BrowserNotificationCapabilityService } from '../../../shared/notifications/browser-notification-capability.service';
import { NotificationService } from '../../../shared/notifications/notification.service';
import { PushNotificationService } from '../../../shared/notifications/push-notification.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { PrivacyConsentPurpose } from '../../../shared/privacy/privacy-consent-purpose';
import { WeeklyAnalysisInvitationService, type WeeklyInvitation } from '../../../shared/privacy/weekly-analysis-invitation.service';

type Step = 'health' | 'ai' | 'weekly' | 'push' | 'done';
type Saved = 'analysis' | 'subscribed' | 'unsupported' | 'blocked';

@Injectable()
export class WeeklyAnalysisOfferFacade {
    public readonly invitation = inject<WeeklyInvitation>(FD_UI_DIALOG_DATA);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly offers = inject(WeeklyAnalysisInvitationService);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly push = inject(PushNotificationService);
    private readonly browser = inject(BrowserNotificationCapabilityService);
    private readonly notifications = inject(NotificationService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly state = signal(this.invitation.privacy);
    public readonly busy = signal(false);
    public readonly failed = signal(false);
    public readonly saved = signal(false);
    public readonly outcome = signal<Saved>('analysis');
    public readonly current = computed(() => this.offers.owner() === this.invitation.owner);
    public readonly step = computed<Step>(() => {
        if (this.saved()) {
            return this.state().weeklyAnalysisPushAvailable === true && this.outcome() === 'analysis' ? 'push' : 'done';
        }
        if (this.state().healthAcceptedAtUtc === null) {
            return 'health';
        }
        return this.state().aiAcceptedAtUtc === null ? 'ai' : 'weekly';
    });

    public async advanceAsync(): Promise<void> {
        if (!this.active() || this.busy() || this.privacy.busy()) {
            return;
        }
        this.failed.set(false);
        this.busy.set(true);
        try {
            if (this.step() === 'push') {
                await this.enablePushAsync();
            } else {
                await this.reviewAsync();
            }
        } catch {
            this.failed.set(true);
        } finally {
            this.busy.set(false);
        }
    }

    private active(): boolean {
        return this.current() && !this.destroyRef.destroyed;
    }

    private async grantAsync(step: Step): Promise<boolean> {
        switch (step) {
            case 'health': {
                return this.privacy.ensureHealthConsentAsync(true);
            }
            case 'ai': {
                return (await this.confirmAiAsync()) && this.active() && this.privacy.chooseAsync(PrivacyConsentPurpose.AiProcessing, true);
            }
            case 'weekly': {
                return this.privacy.chooseAsync(PrivacyConsentPurpose.WeeklyNutritionAnalysis, true);
            }
            case 'done':
            case 'push': {
                return false;
            }
        }
    }

    private async reviewAsync(): Promise<void> {
        const step = this.step();
        const granted = await this.grantAsync(step);
        if (!this.active()) {
            return;
        }
        const confirmed = this.privacy.state();
        if (!granted || confirmed === null) {
            this.failed.set(this.privacy.failed() || step === 'weekly');
            return;
        }
        this.state.set(confirmed);
        if (step === 'weekly') {
            this.saved.set(true);
            if (confirmed.weeklyAnalysisPushAvailable === true && !this.push.isSupported()) {
                this.outcome.set('unsupported');
            }
        }
    }

    private async confirmAiAsync(): Promise<boolean> {
        const { AiConsentDialogComponent } = await import('../ai-consent-dialog/ai-consent-dialog');
        if (!this.active()) {
            return false;
        }
        const dialog = this.dialogs.open<InstanceType<typeof AiConsentDialogComponent>, never, boolean>(AiConsentDialogComponent, {
            size: 'lg',
        });
        const unregister = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        try {
            return (await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: false })) === true;
        } finally {
            unregister();
        }
    }

    private async enablePushAsync(): Promise<void> {
        // Keep the permission request in the explicit user gesture, before any network work.
        const permission = await this.browser.requestPermissionAsync();
        if (!this.active()) {
            return;
        }
        if (permission !== 'granted') {
            this.outcome.set(permission === 'unsupported' ? 'unsupported' : 'blocked');
            return;
        }
        const result = await this.push.ensureSubscriptionAsync();
        if (!this.active()) {
            return;
        }
        if (result !== 'subscribed' && result !== 'already-subscribed') {
            this.failed.set(true);
            return;
        }
        const preferences = await firstValueFrom(
            this.notifications
                .updateNotificationPreferences({
                    pushNotificationsEnabled: true,
                    weeklyAnalysisPushEnabled: true,
                })
                .pipe(takeUntilDestroyed(this.destroyRef)),
        );
        if (preferences.pushNotificationsEnabled && preferences.weeklyAnalysisPushEnabled === true) {
            this.outcome.set('subscribed');
        } else {
            this.failed.set(true);
        }
    }
}
