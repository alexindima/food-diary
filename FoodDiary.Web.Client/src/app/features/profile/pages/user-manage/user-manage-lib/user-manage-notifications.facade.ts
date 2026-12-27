import { DOCUMENT } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { interval, map, startWith, switchMap, takeWhile } from 'rxjs';

import { FrontendObservabilityService } from '../../../../../services/frontend-observability.service';
import { LocalizationService } from '../../../../../shared/i18n/localization.service';
import {
    FASTING_REMINDER_PRESETS,
    type FastingReminderPreset,
    resolveFastingReminderPresetId,
} from '../../../../../shared/lib/fasting-reminder-presets';
import { MS_PER_SECOND } from '../../../../../shared/lib/time.constants';
import {
    DEFAULT_PERSONAL_REMINDERS,
    type PersonalReminderChange,
    type PersonalReminderSettings,
} from '../../../../../shared/models/notification.data';
import type { User } from '../../../../../shared/models/user.data';
import { BrowserNotificationCapabilityService } from '../../../../../shared/notifications/browser-notification-capability.service';
import { NotificationService, type WebPushSubscriptionItem } from '../../../../../shared/notifications/notification.service';
import { PushNotificationService } from '../../../../../shared/notifications/push-notification.service';
import { ProfileManageFacade } from '../../../lib/profile-manage.facade';
import {
    DEFAULT_FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS,
    DEFAULT_FASTING_CHECK_IN_REMINDER_HOURS,
    MAX_FASTING_REMINDER_HOURS,
    TEST_NOTIFICATION_DELAY_SECONDS,
} from '../../../lib/user-manage.config';
import type { ConnectedDeviceViewModel } from '../../../lib/user-manage.types';
import { formatUserManageDateTime } from './user-manage-date.mapper';
import { buildConnectedDeviceItems, isCurrentConnectedDevice } from './user-manage-notifications.mapper';

@Injectable()
export class UserManageNotificationsFacade {
    private readonly facade = inject(ProfileManageFacade);
    private readonly notificationService = inject(NotificationService);
    private readonly pushNotifications = inject(PushNotificationService);
    private readonly toastService = inject(FdUiToastService);
    private readonly translateService = inject(TranslateService);
    private readonly localizationService = inject(LocalizationService);
    private readonly frontendObservability = inject(FrontendObservabilityService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly browserNotifications = inject(BrowserNotificationCapabilityService);
    private readonly document = inject(DOCUMENT);
    private readonly languageChange = toSignal(this.translateService.onLangChange);
    private readonly hasTrackedNotificationsView = signal(false);
    private readonly isEnablingDeviceNotifications = signal(false);
    private readonly invalidReminderFields = new Set<'first' | 'followUp'>();
    private savedReminderTiming: { userId: User['id']; first: number; followUp: number } | null = null;

    public readonly notificationPermission = signal<NotificationPermission | 'unsupported'>(this.browserNotifications.getPermission());
    public readonly notificationsChangedVersion = this.notificationService.notificationsChangedVersion;
    public readonly isUpdatingNotifications = this.facade.isUpdatingNotifications;
    public readonly isSchedulingTestNotification = signal(false);
    public readonly testNotificationSeconds = signal(0);
    public readonly personalReminders = computed<PersonalReminderSettings>(
        () => this.facade.notificationPreferences() ?? DEFAULT_PERSONAL_REMINDERS,
    );
    public readonly timeZoneId = computed(() => this.facade.user()?.timeZoneId ?? null);
    public readonly fastingSavedVersion = signal(0);
    public readonly pushNotificationsEnabled = computed(() => this.facade.user()?.pushNotificationsEnabled ?? false);
    public readonly fastingPushNotificationsEnabled = computed(() => this.facade.user()?.fastingPushNotificationsEnabled ?? true);
    public readonly weeklyAnalysisPushEnabled = computed(() => this.facade.notificationPreferences()?.weeklyAnalysisPushEnabled ?? false);
    public readonly socialPushNotificationsEnabled = computed(() => this.facade.user()?.socialPushNotificationsEnabled ?? true);
    public readonly fastingCheckInReminderHours = signal(DEFAULT_FASTING_CHECK_IN_REMINDER_HOURS);
    public readonly fastingCheckInFollowUpReminderHours = signal(DEFAULT_FASTING_CHECK_IN_FOLLOW_UP_REMINDER_HOURS);
    public readonly fastingReminderPresets = FASTING_REMINDER_PRESETS;
    public readonly pushNotificationsSupported = this.pushNotifications.isSupported;
    public readonly pushNotificationsSubscribed = this.pushNotifications.isSubscribed;
    public readonly pushNotificationsBusy = computed(() => this.isEnablingDeviceNotifications() || this.pushNotifications.isBusy());
    public readonly currentSubscriptionEndpoint = this.pushNotifications.currentSubscriptionEndpoint;
    public readonly connectedDevices = this.facade.webPushSubscriptions;
    public readonly isLoadingConnectedDevices = this.facade.isLoadingWebPushSubscriptions;
    public readonly hasConnectedDevicesLoadError = this.facade.hasWebPushSubscriptionsLoadError;
    public readonly removingConnectedDeviceEndpoint = this.facade.removingWebPushSubscriptionEndpoint;
    public readonly accountStatusKey = computed(() => {
        if (!this.pushNotificationsEnabled()) {
            return 'USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_DISABLED';
        }
        const noDevices =
            !this.isLoadingConnectedDevices() &&
            !this.hasConnectedDevicesLoadError() &&
            !this.pushNotificationsSubscribed() &&
            this.connectedDevices().length === 0;
        return noDevices ? 'USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_NO_DEVICES' : 'USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_ENABLED';
    });
    public readonly connectedDeviceItems = computed<ConnectedDeviceViewModel[]>(() => {
        this.languageChange();
        return buildConnectedDeviceItems(
            this.connectedDevices(),
            this.currentSubscriptionEndpoint(),
            value => this.formatDateTime(value),
            key => this.translateService.instant(key),
        );
    });

    public constructor() {
        if (this.notificationPermission() !== 'unsupported') {
            const refreshPermission = (): void => {
                this.notificationPermission.set(this.browserNotifications.getPermission());
            };
            this.document.addEventListener('visibilitychange', refreshPermission);
            this.document.defaultView?.addEventListener('focus', refreshPermission);
            this.destroyRef.onDestroy(() => {
                this.document.removeEventListener('visibilitychange', refreshPermission);
                this.document.defaultView?.removeEventListener('focus', refreshPermission);
            });
        }
    }

    public syncFromUser(user: User): void {
        const next = { userId: user.id, first: user.fastingCheckInReminderHours, followUp: user.fastingCheckInFollowUpReminderHours };
        const saved = this.savedReminderTiming;
        // Independent preference updates can return the same reminder times while the user is editing them.
        if (saved?.userId !== next.userId || saved.first !== next.first || saved.followUp !== next.followUp) {
            this.savedReminderTiming = next;
            this.invalidReminderFields.clear();
            this.fastingCheckInReminderHours.set(next.first);
            this.fastingCheckInFollowUpReminderHours.set(next.followUp);
        }

        if (this.hasTrackedNotificationsView()) {
            return;
        }

        this.frontendObservability.recordNotificationSettingsViewed({
            pushEnabled: user.pushNotificationsEnabled,
            fastingEnabled: user.fastingPushNotificationsEnabled,
            socialEnabled: user.socialPushNotificationsEnabled,
        });
        this.hasTrackedNotificationsView.set(true);
    }

    public async savePersonalReminderAsync(change: PersonalReminderChange): Promise<void> {
        const owner = this.facade.user();
        if (owner === null || this.isUpdatingNotifications()) {
            return;
        }
        const result = await this.facade.updateNotificationPreferencesAsync(change);
        if (!this.isCurrentProfileUser(owner)) {
            return;
        }
        if (result === null) {
            this.toastService.error(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_PERSONAL_SAVE_FAILED'));
            return;
        }
        this.toastService.info(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_PERSONAL_SAVED'));
    }

    public async togglePushNotificationsAsync(): Promise<void> {
        if (this.isUpdatingNotifications() || this.pushNotificationsBusy()) {
            return;
        }

        const nextEnabled = !this.pushNotificationsEnabled();
        const user = await this.facade.updateNotificationPreferencesAsync({ pushNotificationsEnabled: nextEnabled });
        if (user === null || !this.isViewActive()) {
            return;
        }

        this.notificationPermission.set(this.browserNotifications.getPermission());
        if (!nextEnabled) {
            this.handlePushNotificationsDisabled();
            return;
        }

        const result = await this.pushNotifications.ensureSubscriptionAsync();
        if (!this.isViewActive()) {
            return;
        }
        this.handlePushSubscriptionResult(result);
    }

    public async enableDeviceNotificationsAsync(): Promise<void> {
        const owner = this.facade.user();
        if (owner === null || !this.canEnableDeviceNotifications()) {
            return;
        }

        this.isEnablingDeviceNotifications.set(true);
        try {
            const permission = await this.browserNotifications.requestPermissionAsync();
            if (!this.isCurrentNotificationUser(owner)) {
                return;
            }
            this.notificationPermission.set(permission);
            if (permission !== 'granted') {
                this.handleDevicePermissionNotGranted(permission);
                return;
            }

            const result = await this.pushNotifications.ensureSubscriptionAsync();
            if (!this.isCurrentNotificationUser(owner)) {
                return;
            }
            this.notificationPermission.set(this.browserNotifications.getPermission());
            this.handlePushSubscriptionResult(result, false);
        } catch {
            if (!this.isCurrentNotificationUser(owner)) {
                return;
            }
            this.notificationPermission.set(this.browserNotifications.getPermission());
            this.handlePushSubscriptionResult('unavailable');
        } finally {
            this.isEnablingDeviceNotifications.set(false);
        }
    }

    public async toggleFastingPushNotificationsAsync(): Promise<void> {
        if (this.isUpdatingNotifications()) {
            return;
        }

        const user = await this.facade.updateNotificationPreferencesAsync({
            fastingPushNotificationsEnabled: !this.fastingPushNotificationsEnabled(),
        });
        if (user === null) {
            return;
        }

        if (this.isViewActive()) {
            this.toastService.info(
                this.translateService.instant(
                    user.fastingPushNotificationsEnabled
                        ? 'USER_MANAGE.NOTIFICATIONS_FASTING_ENABLED_TOAST'
                        : 'USER_MANAGE.NOTIFICATIONS_FASTING_DISABLED_TOAST',
                ),
            );
        }
        this.frontendObservability.recordNotificationPreferenceChanged('fasting', user.fastingPushNotificationsEnabled);
    }

    public onFastingReminderHoursChange(value: string | number, field: 'first' | 'followUp'): void {
        if (this.isUpdatingNotifications()) {
            return;
        }
        const parsed = typeof value === 'number' ? value : value.trim().length === 0 ? Number.NaN : Number(value);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_FASTING_REMINDER_HOURS) {
            this.invalidReminderFields.add(field);
            return;
        }
        this.invalidReminderFields.delete(field);
        if (field === 'first') {
            this.fastingCheckInReminderHours.set(parsed);
            return;
        }

        this.fastingCheckInFollowUpReminderHours.set(parsed);
    }

    public applyFastingReminderPreset(preset: FastingReminderPreset): void {
        if (this.isUpdatingNotifications()) {
            return;
        }
        this.invalidReminderFields.clear();
        this.fastingCheckInReminderHours.set(preset.firstReminderHours);
        this.fastingCheckInFollowUpReminderHours.set(preset.followUpReminderHours);
        this.frontendObservability.recordFastingReminderPresetSelected({
            presetId: preset.id,
            firstReminderHours: preset.firstReminderHours,
            followUpReminderHours: preset.followUpReminderHours,
        });
    }

    public async saveFastingReminderHoursAsync(): Promise<void> {
        if (this.isUpdatingNotifications()) {
            return;
        }

        const firstReminder = this.fastingCheckInReminderHours();
        const followUpReminder = this.fastingCheckInFollowUpReminderHours();
        if (this.invalidReminderFields.size > 0) {
            this.toastService.error(
                this.translateService.instant('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_INPUT_ERROR', {
                    max: MAX_FASTING_REMINDER_HOURS,
                }),
            );
            return;
        }
        if (followUpReminder <= firstReminder) {
            this.toastService.error(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_ERROR'));
            return;
        }

        const user = await this.facade.updateNotificationPreferencesAsync({
            fastingCheckInReminderHours: firstReminder,
            fastingCheckInFollowUpReminderHours: followUpReminder,
        });
        if (user === null) {
            const saved = this.savedReminderTiming;
            if (saved !== null) {
                this.fastingCheckInReminderHours.set(saved.first);
                this.fastingCheckInFollowUpReminderHours.set(saved.followUp);
            }
            return;
        }

        this.fastingSavedVersion.update(version => version + 1);
        const activePresetId = this.getActiveFastingReminderPresetId();
        this.frontendObservability.recordFastingReminderTimingSaved({
            firstReminderHours: firstReminder,
            followUpReminderHours: followUpReminder,
            source: activePresetId !== null ? 'preset' : 'manual',
            presetId: activePresetId ?? undefined,
        });
        if (this.isViewActive()) {
            this.toastService.info(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_SAVED'));
        }
    }

    public retryConnectedDevices(): void {
        this.facade.refreshWebPushSubscriptions();
    }

    public async removeConnectedDeviceAsync(subscription: WebPushSubscriptionItem): Promise<void> {
        const owner = this.facade.user();
        const endpoint = subscription.endpoint;
        if (owner === null || endpoint.length === 0 || this.removingConnectedDeviceEndpoint() !== null || this.pushNotificationsBusy()) {
            return;
        }

        const currentDevice = this.isCurrentDevice(subscription);
        const checkBrowser =
            currentDevice || (this.currentSubscriptionEndpoint() === null && this.pushNotifications.canCheckBrowserSubscription);
        const removed = checkBrowser
            ? await this.pushNotifications.removeSubscriptionAsync(endpoint, subscription.revision)
            : await this.facade.removeWebPushSubscriptionAsync(endpoint, subscription.revision);
        if (!this.isCurrentProfileUser(owner)) {
            return;
        }

        if (!removed) {
            this.frontendObservability.recordNotificationSubscriptionEvent('subscription.remove', 'failed', { currentDevice });
            this.toastService.error(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_DEVICE_REMOVE_ERROR'));
            return;
        }

        this.facade.refreshWebPushSubscriptions();
        this.frontendObservability.recordNotificationSubscriptionEvent('subscription.remove', 'success', { currentDevice });
        this.toastService.info(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_DEVICE_REMOVED_TOAST'));
    }

    public async toggleWeeklyAnalysisPushAsync(): Promise<void> {
        if (!this.pushNotificationsEnabled() || this.isUpdatingNotifications() || this.pushNotificationsBusy()) {
            return;
        }
        await this.facade.updateNotificationPreferencesAsync({ weeklyAnalysisPushEnabled: !this.weeklyAnalysisPushEnabled() });
    }

    public async toggleSocialPushNotificationsAsync(): Promise<void> {
        if (this.isUpdatingNotifications()) {
            return;
        }

        const user = await this.facade.updateNotificationPreferencesAsync({
            socialPushNotificationsEnabled: !this.socialPushNotificationsEnabled(),
        });
        if (user === null) {
            return;
        }

        if (this.isViewActive()) {
            this.toastService.info(
                this.translateService.instant(
                    user.socialPushNotificationsEnabled
                        ? 'USER_MANAGE.NOTIFICATIONS_SOCIAL_ENABLED_TOAST'
                        : 'USER_MANAGE.NOTIFICATIONS_SOCIAL_DISABLED_TOAST',
                ),
            );
        }
        this.frontendObservability.recordNotificationPreferenceChanged('social', user.socialPushNotificationsEnabled);
    }

    public scheduleTestNotification(): void {
        const owner = this.facade.user();
        if (owner?.pushNotificationsEnabled !== true || this.isSchedulingTestNotification() || this.testNotificationSeconds() > 0) {
            return;
        }

        const request = { type: 'TestNotification', delaySeconds: TEST_NOTIFICATION_DELAY_SECONDS };
        this.isSchedulingTestNotification.set(true);
        this.notificationService
            .scheduleTestNotification(request)
            .pipe(
                switchMap(({ scheduledAtUtc, delaySeconds }) => {
                    this.isSchedulingTestNotification.set(false);
                    this.frontendObservability.recordNotificationSubscriptionEvent('test-push.schedule', 'success', request);
                    // Account for request latency and throttled timers when the tab is in the background.
                    const scheduledTime = Date.parse(scheduledAtUtc);
                    const latest = Date.now() + delaySeconds * MS_PER_SECOND;
                    const deadline = Number.isFinite(scheduledTime) ? Math.min(scheduledTime, latest) : latest;
                    return interval(MS_PER_SECOND).pipe(
                        startWith(0),
                        map(() => (this.isCurrentProfileUser(owner) ? Math.max(0, Math.ceil((deadline - Date.now()) / MS_PER_SECOND)) : 0)),
                        takeWhile(seconds => seconds > 0, true),
                    );
                }),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: seconds => {
                    this.testNotificationSeconds.set(seconds);
                },
                error: () => {
                    this.isSchedulingTestNotification.set(false);
                    this.frontendObservability.recordNotificationSubscriptionEvent('test-push.schedule', 'failed', request);
                    if (this.isCurrentProfileUser(owner)) {
                        this.toastService.error(this.translateService.instant('DASHBOARD.ACTIONS.TEST_PUSH_ERROR'));
                    }
                },
            });
    }

    public isCurrentDevice(subscription: WebPushSubscriptionItem): boolean {
        return isCurrentConnectedDevice(subscription, this.currentSubscriptionEndpoint());
    }

    private handlePushNotificationsDisabled(): void {
        this.frontendObservability.recordNotificationPreferenceChanged('push', false, {
            permission: this.notificationPermission(),
        });
        this.toastService.info(this.translateService.instant('DASHBOARD.ACTIONS.PUSH_DISABLED'));
    }

    private canEnableDeviceNotifications(): boolean {
        return (
            this.pushNotificationsEnabled() &&
            this.pushNotificationsSupported() &&
            !this.pushNotificationsSubscribed() &&
            !this.isUpdatingNotifications() &&
            !this.pushNotificationsBusy()
        );
    }

    private isCurrentNotificationUser(user: User): boolean {
        return this.isCurrentProfileUser(user) && this.pushNotificationsEnabled();
    }

    private isCurrentProfileUser(user: User): boolean {
        return this.isViewActive() && this.facade.user()?.id === user.id;
    }

    private isViewActive(): boolean {
        return !this.destroyRef.destroyed;
    }

    private handleDevicePermissionNotGranted(permission: Exclude<NotificationPermission | 'unsupported', 'granted'>): void {
        if (permission === 'default') {
            this.toastService.info(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_SETUP_REQUIRED_HINT'));
            return;
        }
        this.handlePushSubscriptionResult(permission === 'denied' ? 'blocked' : 'unsupported');
    }

    private handlePushSubscriptionResult(
        result: Awaited<ReturnType<PushNotificationService['ensureSubscriptionAsync']>>,
        recordAccountPreference = true,
    ): void {
        switch (result) {
            case 'subscribed':
            case 'already-subscribed': {
                if (recordAccountPreference) {
                    this.frontendObservability.recordNotificationPreferenceChanged('push', true, {
                        permission: this.notificationPermission(),
                    });
                }
                this.frontendObservability.recordNotificationSubscriptionEvent('subscription.ensure', 'success', { result });
                this.toastService.success(this.translateService.instant('DASHBOARD.ACTIONS.PUSH_ENABLED'));
                this.facade.refreshWebPushSubscriptions();
                break;
            }
            case 'unsupported': {
                this.frontendObservability.recordNotificationSubscriptionEvent('subscription.ensure', 'unsupported', { result });
                this.toastService.info(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_UNSUPPORTED_HINT'));
                break;
            }
            case 'blocked': {
                this.frontendObservability.recordNotificationSubscriptionEvent('subscription.ensure', 'blocked', { result });
                this.toastService.info(this.translateService.instant('USER_MANAGE.NOTIFICATIONS_BLOCKED_HINT'));
                break;
            }
            case 'unavailable': {
                this.frontendObservability.recordNotificationSubscriptionEvent('subscription.ensure', 'unavailable', { result });
                this.toastService.info(
                    this.translateService.instant(
                        this.notificationPermission() === 'denied'
                            ? 'USER_MANAGE.NOTIFICATIONS_BLOCKED_HINT'
                            : 'USER_MANAGE.NOTIFICATIONS_UNAVAILABLE_HINT',
                    ),
                );
                break;
            }
        }
    }

    private formatDateTime(value: string | null): string | null {
        return formatUserManageDateTime(value, this.localizationService.getCurrentLanguage());
    }

    private getActiveFastingReminderPresetId(): string | null {
        const presetId = resolveFastingReminderPresetId(this.fastingCheckInReminderHours(), this.fastingCheckInFollowUpReminderHours());
        return presetId === 'custom' ? null : presetId;
    }
}
