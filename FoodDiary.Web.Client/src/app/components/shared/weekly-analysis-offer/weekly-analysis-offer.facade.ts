import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { BrowserNotificationCapabilityService } from '../../../shared/notifications/browser-notification-capability.service';
import { NotificationService } from '../../../shared/notifications/notification.service';
import { PushNotificationService } from '../../../shared/notifications/push-notification.service';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { PrivacyConsentPurpose, type PrivacyConsentPurposeValue } from '../../../shared/privacy/privacy-consent-purpose';
import type { WeeklyInvitation } from '../../../shared/privacy/weekly-analysis-invitation';

type Step = 'health' | 'choices' | 'push' | 'done';
type Saved = 'recognition' | 'analysis' | 'subscribed' | 'unsupported' | 'blocked';

@Injectable()
export class WeeklyAnalysisOfferFacade {
    public readonly invitation = inject<WeeklyInvitation>(FD_UI_DIALOG_DATA);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly push = inject(PushNotificationService);
    private readonly browser = inject(BrowserNotificationCapabilityService);
    private readonly notifications = inject(NotificationService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly state = signal(this.invitation.privacy);
    public readonly busy = signal(false);
    public readonly failed = signal(false);
    public readonly saved = signal(false);
    public readonly outcome = signal<Saved>('analysis');
    public readonly current = computed(() => this.invitation.currentOwner() === this.invitation.owner);
    public readonly needsAi = computed(() => this.state().aiAcceptedAtUtc === null);
    public readonly aiSelected = signal(false);
    public readonly weeklySelected = signal(false);
    public readonly weeklyAvailable = computed(() => !this.needsAi() || this.aiSelected());
    public readonly step = computed<Step>(() => {
        if (this.saved()) {
            return this.state().weeklyAnalysisPushAvailable === true && this.outcome() === 'analysis' ? 'push' : 'done';
        }
        return this.state().healthAcceptedAtUtc === null ? 'health' : 'choices';
    });
    public readonly weeklyHint = computed(() => {
        if (!this.weeklyAvailable()) {
            return 'WEEKLY_OFFER.AI_FIRST';
        }
        return this.invitation.trial ? 'WEEKLY_OFFER.TRIAL' : 'WEEKLY_OFFER.PREMIUM';
    });
    public readonly noSelection = computed(
        () => this.step() === 'choices' && !(this.needsAi() ? this.aiSelected() : this.weeklySelected()),
    );
    public readonly title = computed(() => {
        if (this.saved()) {
            return this.outcome() === 'recognition' ? 'WEEKLY_OFFER.AI_ENABLED' : 'WEEKLY_OFFER.ENABLED';
        }
        return this.needsAi() ? 'WEEKLY_OFFER.CHOICES_TITLE' : 'WEEKLY_OFFER.TITLE';
    });
    public readonly failureMessage = computed(() => {
        if (this.saved()) {
            return 'WEEKLY_OFFER.PUSH_FAILED';
        }
        return this.aiSelected() && !this.needsAi() ? 'WEEKLY_OFFER.WEEKLY_FAILED' : 'WEEKLY_OFFER.FAILED';
    });

    public selectAi(checked: boolean): void {
        this.aiSelected.set(checked);
        if (!checked) {
            this.weeklySelected.set(false);
        }
    }

    public async advanceAsync(): Promise<void> {
        if (!this.active() || this.busy() || this.privacy.busy() || this.noSelection()) {
            return;
        }
        this.failed.set(false);
        this.busy.set(true);
        try {
            const step = this.step();
            if (step === 'push') {
                await this.enablePushAsync();
            } else if (step === 'health') {
                const granted = await this.privacy.ensureHealthConsentAsync(true);
                if (granted) {
                    this.confirmState();
                } else {
                    this.failed.set(this.privacy.failed());
                }
            } else if (step === 'choices') {
                await this.saveSelectionAsync();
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

    private confirmState(): boolean {
        const confirmed = this.privacy.state();
        if (confirmed === null || !this.active()) {
            this.failed.set(true);
            return false;
        }
        this.state.set(confirmed);
        return true;
    }

    private async saveSelectionAsync(): Promise<void> {
        const weekly = this.weeklySelected();
        // Each choice has its own server receipt. Keep the first one on a failed second write.
        if (this.needsAi() && !(await this.saveConsentAsync(PrivacyConsentPurpose.AiProcessing))) {
            return;
        }
        if (!weekly) {
            this.outcome.set('recognition');
        } else {
            if (!(await this.saveConsentAsync(PrivacyConsentPurpose.WeeklyNutritionAnalysis))) {
                return;
            }
            if (this.state().weeklyAnalysisPushAvailable === true && !this.push.isSupported()) {
                this.outcome.set('unsupported');
            }
        }
        this.saved.set(true);
    }

    private async saveConsentAsync(purpose: PrivacyConsentPurposeValue): Promise<boolean> {
        if (!this.active() || !(await this.privacy.chooseAsync(purpose, true))) {
            this.failed.set(true);
            return false;
        }
        return this.confirmState();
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
