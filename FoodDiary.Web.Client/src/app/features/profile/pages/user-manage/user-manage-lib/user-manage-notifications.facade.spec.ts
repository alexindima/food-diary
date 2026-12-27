import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../../../testing/async-testing';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { FrontendObservabilityService } from '../../../../../services/frontend-observability.service';
import { LocalizationService } from '../../../../../shared/i18n/localization.service';
import { FASTING_REMINDER_PRESETS } from '../../../../../shared/lib/fasting-reminder-presets';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import type { User } from '../../../../../shared/models/user.data';
import { BrowserNotificationCapabilityService } from '../../../../../shared/notifications/browser-notification-capability.service';
import { NotificationService, type WebPushSubscriptionItem } from '../../../../../shared/notifications/notification.service';
import { PushNotificationService } from '../../../../../shared/notifications/push-notification.service';
import { ProfileManageFacade } from '../../../lib/profile-manage.facade';
import { UserManageNotificationsFacade } from './user-manage-notifications.facade';

const FIRST_REMINDER_HOURS = 6;
const FOLLOW_UP_REMINDER_HOURS = 14;
const MANUAL_FIRST_REMINDER_HOURS = 5;
const MANUAL_FOLLOW_UP_REMINDER_HOURS = 13;
const TEST_NOTIFICATION_DELAY_SECONDS = 20;
const FRACTIONAL_REMINDER_HOURS = 12.5;
const EXCESSIVE_REMINDER_HOURS = 169;

describe('Personal reminder edits', () => {
    it('saves an opted-in reminder independently of the browser permission', async () => {
        const { facade, toast, browserNotifications } = setup({ permission: 'denied' });
        const service = TestBed.inject(UserManageNotificationsFacade);
        const change = { mealReminderEnabled: true, mealReminderMinuteOfDay: 1155 };
        await service.savePersonalReminderAsync(change);
        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledExactlyOnceWith(change);
        expect(browserNotifications.requestPermissionAsync).not.toHaveBeenCalled();
        expect(toast.info).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_PERSONAL_SAVED');
    });

    it('reports a rejected schedule without reporting success', async () => {
        const { facade, toast } = setup();
        facade.updateNotificationPreferencesAsync.mockResolvedValueOnce(null);
        await TestBed.inject(UserManageNotificationsFacade).savePersonalReminderAsync({
            weightReminderEnabled: true,
            weightReminderMinuteOfDay: 540,
            weightReminderIsoDayOfWeek: 1,
        });
        expect(toast.error).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_PERSONAL_SAVE_FAILED');
        expect(toast.info).not.toHaveBeenCalled();
    });
});

describe('Reminder edits during preference persistence', () => {
    it('ignores manual and preset changes while saving and permits edits after the request finishes', () => {
        const { facade, observability } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.syncFromUser(createUser());
        facade.isUpdatingNotifications.set(true);
        service.onFastingReminderHoursChange(MANUAL_FIRST_REMINDER_HOURS, 'first');
        service.onFastingReminderHoursChange(MANUAL_FOLLOW_UP_REMINDER_HOURS, 'followUp');
        service.applyFastingReminderPreset(requiredItem(FASTING_REMINDER_PRESETS, 0));
        expect(service.fastingCheckInReminderHours()).toBe(FIRST_REMINDER_HOURS);
        expect(service.fastingCheckInFollowUpReminderHours()).toBe(FOLLOW_UP_REMINDER_HOURS);
        expect(observability.recordFastingReminderPresetSelected).not.toHaveBeenCalled();
        facade.isUpdatingNotifications.set(false);
        service.applyFastingReminderPreset(requiredItem(FASTING_REMINDER_PRESETS, 0));
        expect(service.fastingCheckInReminderHours()).toBe(requiredItem(FASTING_REMINDER_PRESETS, 0).firstReminderHours);
        expect(observability.recordFastingReminderPresetSelected).toHaveBeenCalledOnce();
    });

    it('changes only the weekly push flag while account notifications are active', async () => {
        const { facade } = setup({ user: createUser({ pushNotificationsEnabled: true }) });
        const service = TestBed.inject(UserManageNotificationsFacade);
        await service.toggleWeeklyAnalysisPushAsync();
        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledExactlyOnceWith({ weeklyAnalysisPushEnabled: true });
        facade.user.set(createUser({ pushNotificationsEnabled: false }));
        await service.toggleWeeklyAnalysisPushAsync();
        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledOnce();
    });

    it('does not contaminate validation with an input event received during saving', async () => {
        const { facade, toast } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.syncFromUser(createUser());
        facade.isUpdatingNotifications.set(true);
        service.onFastingReminderHoursChange(FRACTIONAL_REMINDER_HOURS, 'first');
        facade.isUpdatingNotifications.set(false);
        await service.saveFastingReminderHoursAsync();
        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledOnce();
        expect(toast.error).not.toHaveBeenCalled();
    });
});

describe('UserManageNotificationsFacade sync', () => {
    it('syncs reminder state from user and tracks notifications view once', () => {
        const { facade, observability } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);

        service.syncFromUser(
            createUser({
                fastingCheckInReminderHours: FIRST_REMINDER_HOURS,
                fastingCheckInFollowUpReminderHours: FOLLOW_UP_REMINDER_HOURS,
            }),
        );
        service.syncFromUser(createUser());

        expect(service.fastingCheckInReminderHours()).toBe(FIRST_REMINDER_HOURS);
        expect(service.fastingCheckInFollowUpReminderHours()).toBe(FOLLOW_UP_REMINDER_HOURS);
        expect(observability.recordNotificationSettingsViewed).toHaveBeenCalledTimes(1);
        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
    });
});

describe('UserManageNotificationsFacade push preferences', () => {
    it('enables push notifications and refreshes subscriptions after successful browser subscription', async () => {
        const { facade, pushNotifications, toast, observability } = setup({
            user: createUser({ pushNotificationsEnabled: false }),
            updateResult: createUser({ pushNotificationsEnabled: true }),
            ensureSubscriptionResult: 'subscribed',
        });
        const service = TestBed.inject(UserManageNotificationsFacade);

        await service.togglePushNotificationsAsync();

        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledWith({ pushNotificationsEnabled: true });
        expect(pushNotifications.ensureSubscriptionAsync).toHaveBeenCalledTimes(1);
        expect(facade.refreshWebPushSubscriptions).toHaveBeenCalledTimes(1);
        expect(toast.success).toHaveBeenCalledWith('DASHBOARD.ACTIONS.PUSH_ENABLED');
        expect(observability.recordNotificationSubscriptionEvent).toHaveBeenCalledWith('subscription.ensure', 'success', {
            result: 'subscribed',
        });
    });

    it('disables push notifications without touching browser subscription', async () => {
        const { facade, pushNotifications, toast, observability } = setup({
            user: createUser({ pushNotificationsEnabled: true }),
            updateResult: createUser({ pushNotificationsEnabled: false }),
        });
        const service = TestBed.inject(UserManageNotificationsFacade);

        await service.togglePushNotificationsAsync();

        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledWith({ pushNotificationsEnabled: false });
        expect(pushNotifications.ensureSubscriptionAsync).not.toHaveBeenCalled();
        expect(observability.recordNotificationPreferenceChanged).toHaveBeenCalledWith('push', false, {
            permission: service.notificationPermission(),
        });
        expect(toast.info).toHaveBeenCalledWith('DASHBOARD.ACTIONS.PUSH_DISABLED');
    });

    it.each([
        ['unsupported', 'USER_MANAGE.NOTIFICATIONS_UNSUPPORTED_HINT'],
        ['blocked', 'USER_MANAGE.NOTIFICATIONS_BLOCKED_HINT'],
        ['unavailable', 'USER_MANAGE.NOTIFICATIONS_UNAVAILABLE_HINT'],
    ] as const)('shows informational toast when browser subscription result is %s', async (result, messageKey) => {
        const { facade, toast, observability } = setup({
            user: createUser({ pushNotificationsEnabled: false }),
            updateResult: createUser({ pushNotificationsEnabled: true }),
            ensureSubscriptionResult: result,
        });
        const service = TestBed.inject(UserManageNotificationsFacade);

        await service.togglePushNotificationsAsync();

        expect(facade.refreshWebPushSubscriptions).not.toHaveBeenCalled();
        expect(observability.recordNotificationSubscriptionEvent).toHaveBeenCalledWith('subscription.ensure', result, { result });
        expect(toast.info).toHaveBeenCalledWith(messageKey);
    });
});

describe('UserManageNotificationsFacade account summary', () => {
    it('distinguishes an enabled account with no devices from connected or disabled push', () => {
        const { facade, pushNotifications } = setup({ user: createUser({ pushNotificationsEnabled: true }) });
        const status = TestBed.inject(UserManageNotificationsFacade).accountStatusKey;
        expect(status()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_NO_DEVICES');
        pushNotifications.isSubscribed.set(true);
        expect(status()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_ENABLED');
        pushNotifications.isSubscribed.set(false);
        facade.webPushSubscriptions.set([createSubscription('https://push.example/other')]);
        expect(status()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_ENABLED');
        facade.user.set(createUser({ pushNotificationsEnabled: false }));
        expect(status()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_DISABLED');
    });

    it('does not report an empty device list while loading or when unavailable', () => {
        const { facade } = setup({ user: createUser({ pushNotificationsEnabled: true }) });
        const status = TestBed.inject(UserManageNotificationsFacade).accountStatusKey;
        facade.isLoadingWebPushSubscriptions.set(true);
        expect(status()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_ENABLED');
        facade.isLoadingWebPushSubscriptions.set(false);
        facade.hasWebPushSubscriptionsLoadError.set(true);
        expect(status()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_ENABLED');
    });
});

describe('UserManageNotificationsFacade current-device permission', () => {
    it('requests permission before any subscription work and leaves account preferences unchanged', async () => {
        const { facade, pushNotifications, browserNotifications } = setup({ permission: 'default' });
        const service = TestBed.inject(UserManageNotificationsFacade);

        const pending = service.enableDeviceNotificationsAsync();

        expect(browserNotifications.requestPermissionAsync).toHaveBeenCalledOnce();
        expect(pushNotifications.ensureSubscriptionAsync).not.toHaveBeenCalled();
        expect(service.pushNotificationsBusy()).toBe(true);
        await pending;
        expect(service.notificationPermission()).toBe('granted');
        expect(pushNotifications.ensureSubscriptionAsync).toHaveBeenCalledOnce();
        expect(facade.refreshWebPushSubscriptions).toHaveBeenCalledOnce();
        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
        expect(service.pushNotificationsBusy()).toBe(false);
    });

    it.each(['default', 'denied', 'unsupported'] as const)('does not subscribe when permission remains %s', async requestedPermission => {
        const { facade, pushNotifications, toast } = setup({ permission: 'default', requestedPermission });
        const service = TestBed.inject(UserManageNotificationsFacade);

        await service.enableDeviceNotificationsAsync();

        expect(service.notificationPermission()).toBe(requestedPermission);
        expect(pushNotifications.ensureSubscriptionAsync).not.toHaveBeenCalled();
        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
        expect(toast.success).not.toHaveBeenCalled();
        expect(service.pushNotificationsBusy()).toBe(false);
    });

    it('ignores repeated clicks while waiting for permission', async () => {
        const { browserNotifications, pushNotifications } = setup({ permission: 'default' });
        let resolvePermission: ((permission: NotificationPermission) => void) | undefined;
        browserNotifications.requestPermissionAsync.mockImplementationOnce(
            async () =>
                new Promise<NotificationPermission>(resolve => {
                    resolvePermission = resolve;
                }),
        );
        const service = TestBed.inject(UserManageNotificationsFacade);

        const pending = service.enableDeviceNotificationsAsync();
        await service.enableDeviceNotificationsAsync();
        expect(browserNotifications.requestPermissionAsync).toHaveBeenCalledOnce();
        resolvePermission?.('granted');
        await pending;
        expect(pushNotifications.ensureSubscriptionAsync).toHaveBeenCalledOnce();
    });

    it('releases the busy state after a failed browser prompt without changing account preferences', async () => {
        const { browserNotifications, facade, toast } = setup({ permission: 'default' });
        browserNotifications.requestPermissionAsync.mockRejectedValueOnce(new Error('permission unavailable'));
        const service = TestBed.inject(UserManageNotificationsFacade);

        await service.enableDeviceNotificationsAsync();

        expect(service.pushNotificationsBusy()).toBe(false);
        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
        expect(toast.info).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_UNAVAILABLE_HINT');
    });

    it('does not subscribe a different account after an outstanding permission prompt', async () => {
        const { browserNotifications, facade, pushNotifications } = setup({ permission: 'default' });
        let resolvePermission: ((permission: NotificationPermission) => void) | undefined;
        browserNotifications.requestPermissionAsync.mockImplementationOnce(
            async () =>
                new Promise<NotificationPermission>(resolve => {
                    resolvePermission = resolve;
                }),
        );
        const service = TestBed.inject(UserManageNotificationsFacade);

        const pending = service.enableDeviceNotificationsAsync();
        facade.user.set(createUser({ id: entityId<'user'>('user-2') }));
        resolvePermission?.('granted');
        await pending;

        expect(pushNotifications.ensureSubscriptionAsync).not.toHaveBeenCalled();
        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
    });

    it('refreshes device permission when returning from system notification settings', () => {
        const { browserNotifications } = setup({ permission: 'denied' });
        const service = TestBed.inject(UserManageNotificationsFacade);
        expect(service.notificationPermission()).toBe('denied');

        browserNotifications.getPermission.mockReturnValue('granted');
        document.dispatchEvent(new Event('visibilitychange'));

        expect(service.notificationPermission()).toBe('granted');
        expect(browserNotifications.requestPermissionAsync).not.toHaveBeenCalled();
    });
});

describe('UserManageNotificationsFacade connected devices', () => {
    it('removes current device through push subscription service', async () => {
        const { facade, pushNotifications, toast, observability } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        const subscription = createSubscription('https://push.example/current');
        pushNotifications.currentSubscriptionEndpoint.set(subscription.endpoint);

        await service.removeConnectedDeviceAsync(subscription);

        expect(pushNotifications.removeSubscriptionAsync).toHaveBeenCalledWith(subscription.endpoint, subscription.revision);
        expect(facade.removeWebPushSubscriptionAsync).not.toHaveBeenCalled();
        expect(facade.refreshWebPushSubscriptions).toHaveBeenCalledTimes(1);
        expect(observability.recordNotificationSubscriptionEvent).toHaveBeenCalledWith('subscription.remove', 'success', {
            currentDevice: true,
        });
        expect(toast.info).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_DEVICE_REMOVED_TOAST');
    });

    it('reports an error when removing connected device fails', async () => {
        const { facade, toast, observability } = setup({ removeWebPushSubscriptionResult: false });
        const service = TestBed.inject(UserManageNotificationsFacade);
        const subscription = createSubscription('https://push.example/other');

        await service.removeConnectedDeviceAsync(subscription);

        expect(facade.removeWebPushSubscriptionAsync).toHaveBeenCalledWith(subscription.endpoint, subscription.revision);
        expect(facade.refreshWebPushSubscriptions).not.toHaveBeenCalled();
        expect(observability.recordNotificationSubscriptionEvent).toHaveBeenCalledWith('subscription.remove', 'failed', {
            currentDevice: false,
        });
        expect(toast.error).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_DEVICE_REMOVE_ERROR');
    });
});

describe('UserManageNotificationsFacade fasting reminders', () => {
    it.each(['', ' ', '12.5', FRACTIONAL_REMINDER_HOURS, 0, -1, EXCESSIVE_REMINDER_HOURS, '12 hours'])(
        'rejects invalid visible reminder input %s',
        async value => {
            const { facade, toast } = setup();
            const service = TestBed.inject(UserManageNotificationsFacade);
            service.onFastingReminderHoursChange(value, 'first');
            await service.saveFastingReminderHoursAsync();
            expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
            expect(toast.error).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_INPUT_ERROR');
        },
    );

    it('allows saving after both invalid fields are corrected', async () => {
        const { facade } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.onFastingReminderHoursChange('', 'first');
        service.onFastingReminderHoursChange('12.5', 'followUp');
        service.onFastingReminderHoursChange(FIRST_REMINDER_HOURS, 'first');
        await service.saveFastingReminderHoursAsync();
        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
        service.onFastingReminderHoursChange(FOLLOW_UP_REMINDER_HOURS, 'followUp');
        await service.saveFastingReminderHoursAsync();
        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledWith({
            fastingCheckInReminderHours: FIRST_REMINDER_HOURS,
            fastingCheckInFollowUpReminderHours: FOLLOW_UP_REMINDER_HOURS,
        });
    });

    it('rejects invalid fasting reminder order before saving preferences', async () => {
        const { facade, toast } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.fastingCheckInReminderHours.set(FOLLOW_UP_REMINDER_HOURS);
        service.fastingCheckInFollowUpReminderHours.set(FIRST_REMINDER_HOURS);

        await service.saveFastingReminderHoursAsync();

        expect(facade.updateNotificationPreferencesAsync).not.toHaveBeenCalled();
        expect(toast.error).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_ERROR');
    });

    it('saves valid fasting reminder hours and records manual timing', async () => {
        const { facade, toast, observability } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.fastingCheckInReminderHours.set(MANUAL_FIRST_REMINDER_HOURS);
        service.fastingCheckInFollowUpReminderHours.set(MANUAL_FOLLOW_UP_REMINDER_HOURS);

        await service.saveFastingReminderHoursAsync();

        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledWith({
            fastingCheckInReminderHours: MANUAL_FIRST_REMINDER_HOURS,
            fastingCheckInFollowUpReminderHours: MANUAL_FOLLOW_UP_REMINDER_HOURS,
        });
        expect(observability.recordFastingReminderTimingSaved).toHaveBeenCalledWith({
            firstReminderHours: MANUAL_FIRST_REMINDER_HOURS,
            followUpReminderHours: MANUAL_FOLLOW_UP_REMINDER_HOURS,
            source: 'manual',
            presetId: undefined,
        });
        expect(toast.info).toHaveBeenCalledWith('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_SAVED');
    });
});

describe('UserManageNotificationsFacade test notifications', () => {
    it('records test notification schedule success and failure', () => {
        const successSetup = setup();
        const successService = TestBed.inject(UserManageNotificationsFacade);

        successService.scheduleTestNotification();

        expect(successSetup.observability.recordNotificationSubscriptionEvent).toHaveBeenCalledWith('test-push.schedule', 'success', {
            type: 'TestNotification',
            delaySeconds: TEST_NOTIFICATION_DELAY_SECONDS,
        });
        expect(successSetup.toast.info).not.toHaveBeenCalled();
        expect(successService.isSchedulingTestNotification()).toBe(false);

        const failureSetup = setup({ scheduleTestNotificationFails: true });
        const failureService = TestBed.inject(UserManageNotificationsFacade);

        failureService.scheduleTestNotification();

        expect(failureSetup.observability.recordNotificationSubscriptionEvent).toHaveBeenCalledWith('test-push.schedule', 'failed', {
            type: 'TestNotification',
            delaySeconds: TEST_NOTIFICATION_DELAY_SECONDS,
        });
        expect(failureSetup.toast.error).toHaveBeenCalledWith('DASHBOARD.ACTIONS.TEST_PUSH_ERROR');
        expect(failureService.isSchedulingTestNotification()).toBe(false);
        expect(failureService.testNotificationSeconds()).toBe(0);
    });
});

type EnsureSubscriptionResult = Awaited<ReturnType<PushNotificationService['ensureSubscriptionAsync']>>;

type TestSetupOptions = {
    user?: User;
    updateResult?: User | null;
    ensureSubscriptionResult?: EnsureSubscriptionResult;
    removeWebPushSubscriptionResult?: boolean;
    scheduleTestNotificationFails?: boolean;
    permission?: NotificationPermission | 'unsupported';
    requestedPermission?: NotificationPermission | 'unsupported';
};

type BrowserCapabilityMock = {
    getPermission: ReturnType<typeof vi.fn<() => NotificationPermission | 'unsupported'>>;
    requestPermissionAsync: ReturnType<typeof vi.fn<() => Promise<NotificationPermission | 'unsupported'>>>;
};

type ProfileManageFacadeMock = {
    user: WritableSignal<User | null>;
    isUpdatingNotifications: ReturnType<typeof signal<boolean>>;
    webPushSubscriptions: ReturnType<typeof signal<WebPushSubscriptionItem[]>>;
    isLoadingWebPushSubscriptions: ReturnType<typeof signal<boolean>>;
    hasWebPushSubscriptionsLoadError: ReturnType<typeof signal<boolean>>;
    removingWebPushSubscriptionEndpoint: ReturnType<typeof signal<string | null>>;
    notificationPreferences: ReturnType<typeof vi.fn>;
    updateNotificationPreferencesAsync: ReturnType<typeof vi.fn>;
    refreshWebPushSubscriptions: ReturnType<typeof vi.fn>;
    removeWebPushSubscriptionAsync: ReturnType<typeof vi.fn>;
};

function setup(options: TestSetupOptions = {}): {
    facade: ProfileManageFacadeMock;
    notificationService: ReturnType<typeof createNotificationServiceMock>;
    pushNotifications: ReturnType<typeof createPushNotificationServiceMock>;
    toast: ReturnType<typeof createToastServiceMock>;
    observability: ReturnType<typeof createFrontendObservabilityServiceMock>;
    browserNotifications: BrowserCapabilityMock;
} {
    TestBed.resetTestingModule();

    const facade = createProfileManageFacadeMock(options);
    const pushNotifications = createPushNotificationServiceMock(options.ensureSubscriptionResult ?? 'subscribed');
    const toast = createToastServiceMock();
    const observability = createFrontendObservabilityServiceMock();
    const notificationService = createNotificationServiceMock(options.scheduleTestNotificationFails === true);
    let permission = options.permission ?? 'granted';
    const browserNotifications: BrowserCapabilityMock = {
        getPermission: vi.fn(() => permission),
        requestPermissionAsync: vi.fn(async () => {
            permission = options.requestedPermission ?? 'granted';
            await waitForAsyncTasksAsync();
            return permission;
        }),
    };

    TestBed.configureTestingModule({
        imports: [],
        providers: [
            provideTranslateTesting(),
            UserManageNotificationsFacade,
            { provide: ProfileManageFacade, useValue: facade },
            { provide: PushNotificationService, useValue: pushNotifications },
            { provide: NotificationService, useValue: notificationService },
            { provide: BrowserNotificationCapabilityService, useValue: browserNotifications },
            { provide: FdUiToastService, useValue: toast },
            { provide: FrontendObservabilityService, useValue: observability },
            { provide: LocalizationService, useValue: { getCurrentLanguage: vi.fn(() => 'en') } },
        ],
    });

    const translateService = TestBed.inject(TranslateService);
    vi.spyOn(translateService, 'instant').mockImplementation((key: string) => key);
    translateService.setFallbackLang('en');
    translateService.use('en');

    return { facade, pushNotifications, toast, observability, browserNotifications, notificationService };
}

function createProfileManageFacadeMock(options: TestSetupOptions): ProfileManageFacadeMock {
    return {
        user: signal<User | null>(options.user ?? createUser()),
        notificationPreferences: vi.fn().mockReturnValue({ weeklyAnalysisPushEnabled: false }),
        isUpdatingNotifications: signal(false),
        webPushSubscriptions: signal([]),
        isLoadingWebPushSubscriptions: signal(false),
        hasWebPushSubscriptionsLoadError: signal(false),
        removingWebPushSubscriptionEndpoint: signal<string | null>(null),
        updateNotificationPreferencesAsync: vi.fn().mockResolvedValue(options.updateResult ?? options.user ?? createUser()),
        refreshWebPushSubscriptions: vi.fn(),
        removeWebPushSubscriptionAsync: vi.fn().mockResolvedValue(options.removeWebPushSubscriptionResult ?? true),
    };
}

function createPushNotificationServiceMock(result: EnsureSubscriptionResult): {
    isSupported: ReturnType<typeof signal<boolean>>;
    isSubscribed: ReturnType<typeof signal<boolean>>;
    isBusy: ReturnType<typeof signal<boolean>>;
    currentSubscriptionEndpoint: ReturnType<typeof signal<string | null>>;
    ensureSubscriptionAsync: ReturnType<typeof vi.fn>;
    removeSubscriptionAsync: ReturnType<typeof vi.fn>;
} {
    return {
        isSupported: signal(true),
        isSubscribed: signal(false),
        isBusy: signal(false),
        currentSubscriptionEndpoint: signal<string | null>(null),
        ensureSubscriptionAsync: vi.fn().mockResolvedValue(result),
        removeSubscriptionAsync: vi.fn().mockResolvedValue(true),
    };
}

function createNotificationServiceMock(shouldFail: boolean): {
    notificationsChangedVersion: ReturnType<typeof signal<number>>;
    scheduleTestNotification: ReturnType<typeof vi.fn>;
} {
    return {
        notificationsChangedVersion: signal(0),
        scheduleTestNotification: vi.fn().mockReturnValue(
            shouldFail
                ? throwError(() => new Error('Schedule failed'))
                : of({
                      type: 'TestNotification',
                      delaySeconds: TEST_NOTIFICATION_DELAY_SECONDS,
                      scheduledAtUtc: new Date().toISOString(),
                  }),
        ),
    };
}

function createToastServiceMock(): {
    success: ReturnType<typeof vi.fn>;
    info: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
} {
    return {
        success: vi.fn(),
        info: vi.fn(),
        error: vi.fn(),
    };
}

function createFrontendObservabilityServiceMock(): {
    recordNotificationSettingsViewed: ReturnType<typeof vi.fn>;
    recordNotificationPreferenceChanged: ReturnType<typeof vi.fn>;
    recordNotificationSubscriptionEvent: ReturnType<typeof vi.fn>;
    recordFastingReminderPresetSelected: ReturnType<typeof vi.fn>;
    recordFastingReminderTimingSaved: ReturnType<typeof vi.fn>;
} {
    return {
        recordNotificationSettingsViewed: vi.fn(),
        recordNotificationPreferenceChanged: vi.fn(),
        recordNotificationSubscriptionEvent: vi.fn(),
        recordFastingReminderPresetSelected: vi.fn(),
        recordFastingReminderTimingSaved: vi.fn(),
    };
}

function createUser(overrides: Partial<User> = {}): User {
    return {
        id: entityId<'user'>('user-1'),
        email: 'user@example.com',
        firstName: 'Alex',
        lastName: 'User',
        hasPassword: true,
        pushNotificationsEnabled: true,
        fastingPushNotificationsEnabled: true,
        socialPushNotificationsEnabled: true,
        fastingCheckInReminderHours: FIRST_REMINDER_HOURS,
        fastingCheckInFollowUpReminderHours: FOLLOW_UP_REMINDER_HOURS,
        isActive: true,
        isEmailConfirmed: true,
        ...overrides,
    };
}

function createSubscription(endpoint: string): WebPushSubscriptionItem {
    return {
        endpoint,
        revision: 'snapshot',
        endpointHost: 'push.example',
        expirationTimeUtc: null,
        locale: 'en',
        userAgent: 'Mozilla/5.0 Chrome/120 Windows',
        createdAtUtc: '2026-05-15T08:00:00Z',
        updatedAtUtc: null,
    };
}

describe('Notification requests across account changes', () => {
    it('bounds the countdown when the response has no usable date and stops it after sign-out', () => {
        const { facade, notificationService } = setup();
        notificationService.scheduleTestNotification.mockReturnValue(
            of({ scheduledAtUtc: 'invalid', delaySeconds: TEST_NOTIFICATION_DELAY_SECONDS }),
        );
        const service = TestBed.inject(UserManageNotificationsFacade);
        vi.useFakeTimers();
        try {
            service.scheduleTestNotification();
            expect(service.testNotificationSeconds()).toBe(TEST_NOTIFICATION_DELAY_SECONDS);
            const oneSecond = 1000;
            vi.advanceTimersByTime(oneSecond);
            expect(service.testNotificationSeconds()).toBe(TEST_NOTIFICATION_DELAY_SECONDS - 1);
            facade.user.set(null);
            vi.advanceTimersByTime(oneSecond);
            expect(service.testNotificationSeconds()).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it('suppresses the scheduling error after the original account signed out', () => {
        const { facade, toast, notificationService } = setup();
        const result = new Subject<never>();
        notificationService.scheduleTestNotification.mockReturnValue(result);
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.scheduleTestNotification();
        expect(service.isSchedulingTestNotification()).toBe(true);
        facade.user.set(null);
        result.error(new Error('unavailable'));
        expect(service.isSchedulingTestNotification()).toBe(false);
        expect(toast.error).not.toHaveBeenCalled();
    });

    it('ignores incomplete and competing subscription removals', async () => {
        const { facade, pushNotifications } = setup();
        const service = TestBed.inject(UserManageNotificationsFacade);
        await service.removeConnectedDeviceAsync(createSubscription(''));
        facade.removingWebPushSubscriptionEndpoint.set('other');
        await service.removeConnectedDeviceAsync(createSubscription('current'));
        facade.removingWebPushSubscriptionEndpoint.set(null);
        pushNotifications.isBusy.set(true);
        await service.removeConnectedDeviceAsync(createSubscription('current'));
        pushNotifications.isBusy.set(false);
        facade.user.set(null);
        await service.removeConnectedDeviceAsync(createSubscription('current'));
        expect(pushNotifications.removeSubscriptionAsync).not.toHaveBeenCalled();
        expect(facade.removeWebPushSubscriptionAsync).not.toHaveBeenCalled();
    });

    it('keeps the draft on a failed first save when there is no prior reminder snapshot', async () => {
        const { facade, observability } = setup();
        facade.updateNotificationPreferencesAsync.mockResolvedValue(null);
        const service = TestBed.inject(UserManageNotificationsFacade);
        service.fastingCheckInReminderHours.set(MANUAL_FIRST_REMINDER_HOURS);
        service.fastingCheckInFollowUpReminderHours.set(MANUAL_FOLLOW_UP_REMINDER_HOURS);
        await service.saveFastingReminderHoursAsync();
        expect(facade.updateNotificationPreferencesAsync).toHaveBeenCalledOnce();
        expect(service.fastingCheckInReminderHours()).toBe(MANUAL_FIRST_REMINDER_HOURS);
        expect(service.fastingCheckInFollowUpReminderHours()).toBe(MANUAL_FOLLOW_UP_REMINDER_HOURS);
        expect(observability.recordFastingReminderTimingSaved).not.toHaveBeenCalled();
    });
});
