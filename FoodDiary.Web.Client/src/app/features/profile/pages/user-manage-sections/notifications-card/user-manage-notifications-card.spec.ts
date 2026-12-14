import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { FASTING_REMINDER_PRESETS } from '../../../../../shared/lib/fasting-reminder-presets';
import { UserManageNotificationsCardComponent } from './user-manage-notifications-card';

const CUSTOM_FIRST_REMINDER_HOURS = 3;
const CUSTOM_FOLLOW_UP_REMINDER_HOURS = 11;
const REMINDER_INPUT_COUNT = 2;

let fixture: ComponentFixture<UserManageNotificationsCardComponent>;
let component: UserManageNotificationsCardComponent;

describe('UserManageNotificationsCardComponent status state', () => {
    it('derives background action status from busy inputs', async () => {
        await createComponentAsync();

        expect(component['notificationsStatusKey']()).toBeNull();

        fixture.componentRef.setInput('isUpdatingNotifications', true);
        fixture.detectChanges();
        expect(component['notificationsStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_SAVING');

        fixture.componentRef.setInput('isUpdatingNotifications', false);
        fixture.componentRef.setInput('isSchedulingTestNotification', true);
        fixture.detectChanges();
        expect(component['notificationsStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_TEST_SENDING');

        fixture.componentRef.setInput('isSchedulingTestNotification', false);
        fixture.componentRef.setInput('removingConnectedDeviceEndpoint', 'https://push.example/subscription');
        fixture.detectChanges();
        expect(component['notificationsStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_DEVICE_REMOVING');
    });

    it('derives push notification account, device, and hint states', async () => {
        await createComponentAsync({
            pushNotificationsEnabled: false,
            pushNotificationsSupported: true,
            pushNotificationsSubscribed: false,
            notificationPermission: 'default',
        });

        expect(component['pushNotificationsAccountStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_DISABLED');
        expect(component['pushNotificationsDeviceStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_DEVICE_IDLE');
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_DISABLED_HINT');

        fixture.componentRef.setInput('pushNotificationsEnabled', true);
        fixture.detectChanges();
        expect(component['pushNotificationsAccountStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_ACCOUNT_STATUS_ENABLED');
        expect(component['pushNotificationsDeviceStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_SETUP_REQUIRED');
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_SETUP_REQUIRED_HINT');

        fixture.componentRef.setInput('notificationPermission', 'granted');
        fixture.detectChanges();
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_PERMISSION_GRANTED_HINT');
        expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('USER_MANAGE.NOTIFICATIONS_SETUP_REQUIRED_HINT');

        fixture.componentRef.setInput('pushNotificationsSubscribed', true);
        fixture.detectChanges();
        expect(component['pushNotificationsDeviceStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_ENABLED');
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_ENABLED_HINT');
    });

    it('prioritizes blocked and unsupported device states', async () => {
        await createComponentAsync({
            pushNotificationsEnabled: true,
            pushNotificationsSupported: true,
            notificationPermission: 'denied',
        });

        expect(component['pushNotificationsDeviceStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_BLOCKED');
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_BLOCKED_HINT');

        fixture.componentRef.setInput('pushNotificationsSupported', false);
        fixture.detectChanges();
        expect(component['pushNotificationsDeviceStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_UNSUPPORTED');
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_UNSUPPORTED_HINT');

        fixture.componentRef.setInput('notificationPermission', 'unsupported');
        fixture.detectChanges();
        expect(component['pushNotificationsDeviceStatusKey']()).toBe('USER_MANAGE.NOTIFICATIONS_STATUS_UNSUPPORTED');
        expect(component['pushNotificationsHintKey']()).toBe('USER_MANAGE.NOTIFICATIONS_UNSUPPORTED_HINT');
    });

    it('derives active fasting preset from reminder hours', async () => {
        const preset = requiredItem(FASTING_REMINDER_PRESETS, 0);
        await createComponentAsync({
            fastingCheckInReminderHours: preset.firstReminderHours,
            fastingCheckInFollowUpReminderHours: preset.followUpReminderHours,
        });

        expect(component['activeFastingReminderPresetId']()).toBe(preset.id);

        fixture.componentRef.setInput('fastingCheckInReminderHours', CUSTOM_FIRST_REMINDER_HOURS);
        fixture.componentRef.setInput('fastingCheckInFollowUpReminderHours', CUSTOM_FOLLOW_UP_REMINDER_HOURS);
        fixture.detectChanges();
        expect(component['activeFastingReminderPresetId']()).toBeNull();
    });
});

describe('Notification reminder draft protection', () => {
    it('locks reminder fields and presets while saving and makes them available again afterward', async () => {
        await createComponentAsync({ isUpdatingNotifications: true });
        const host = fixture.nativeElement as HTMLElement;
        const inputs = host.querySelectorAll<HTMLInputElement>('.user-manage__notifications-reminders input[type="number"]');
        const presets = host.querySelectorAll<HTMLButtonElement>('.user-manage__preset-button button');
        expect(inputs).toHaveLength(REMINDER_INPUT_COUNT);
        expect(presets).toHaveLength(FASTING_REMINDER_PRESETS.length);
        expect(Array.from(inputs).every(input => input.disabled)).toBe(true);
        expect(Array.from(presets).every(button => button.disabled)).toBe(true);
        const applied = vi.fn();
        component.fastingReminderPresetApply.subscribe(applied);
        requiredItem(presets, 0).click();
        expect(applied).not.toHaveBeenCalled();
        fixture.componentRef.setInput('isUpdatingNotifications', false);
        fixture.detectChanges();
        expect(Array.from(inputs).every(input => !input.disabled)).toBe(true);
        expect(Array.from(presets).every(button => !button.disabled)).toBe(true);
        requiredItem(presets, 0).click();
        expect(applied).toHaveBeenCalledExactlyOnceWith(FASTING_REMINDER_PRESETS[0]);
    });
});

describe('Push setup on the current device', () => {
    it('offers device setup when account notifications are enabled without a local subscription', async () => {
        await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const button = host.querySelector<HTMLButtonElement>('.user-manage__notifications-enable-device button');

        expect(button, 'An enabled account needs a direct action to set up this PWA device.').not.toBeNull();
        expect(button?.textContent).toContain('USER_MANAGE.NOTIFICATIONS_ENABLE_DEVICE');
        expect(button?.disabled).toBe(false);
    });

    it.each([
        { pushNotificationsEnabled: false },
        { pushNotificationsSubscribed: true },
        { pushNotificationsSupported: false },
        { notificationPermission: 'denied' as const },
    ])('does not offer a permission request for an inapplicable state %o', async overrides => {
        await createComponentAsync(overrides);
        const host = fixture.nativeElement as HTMLElement;

        expect(host.querySelector('.user-manage__notifications-enable-device')).toBeNull();
    });

    it('prevents repeated activation while device setup is busy', async () => {
        await createComponentAsync({ pushNotificationsBusy: true });
        const host = fixture.nativeElement as HTMLElement;
        const button = host.querySelector<HTMLButtonElement>('.user-manage__notifications-enable-device button');

        expect(button, 'Device setup must remain visible with a disabled button while requesting permission.').not.toBeNull();
        expect(button?.disabled).toBe(true);
    });
});

type NotificationsCardInputs = {
    pushNotificationsEnabled: boolean;
    isUpdatingNotifications: boolean;
    pushNotificationsBusy: boolean;
    pushNotificationsSubscribed: boolean;
    pushNotificationsSupported: boolean;
    notificationPermission: NotificationPermission | 'unsupported';
    fastingPushNotificationsEnabled: boolean;
    socialPushNotificationsEnabled: boolean;
    fastingCheckInReminderHours: number;
    fastingCheckInFollowUpReminderHours: number;
    isSchedulingTestNotification: boolean;
    isLoadingConnectedDevices: boolean;
    removingConnectedDeviceEndpoint: string | null;
};

async function createComponentAsync(overrides: Partial<NotificationsCardInputs> = {}): Promise<void> {
    await TestBed.configureTestingModule({
        imports: [UserManageNotificationsCardComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(UserManageNotificationsCardComponent);
    component = fixture.componentInstance;

    const inputs: NotificationsCardInputs = {
        pushNotificationsEnabled: true,
        isUpdatingNotifications: false,
        pushNotificationsBusy: false,
        pushNotificationsSubscribed: false,
        pushNotificationsSupported: true,
        notificationPermission: 'default',
        fastingPushNotificationsEnabled: true,
        socialPushNotificationsEnabled: true,
        fastingCheckInReminderHours: 4,
        fastingCheckInFollowUpReminderHours: 8,
        isSchedulingTestNotification: false,
        isLoadingConnectedDevices: false,
        removingConnectedDeviceEndpoint: null,
        ...overrides,
    };

    fixture.componentRef.setInput('pushNotificationsEnabled', inputs.pushNotificationsEnabled);
    fixture.componentRef.setInput('isUpdatingNotifications', inputs.isUpdatingNotifications);
    fixture.componentRef.setInput('pushNotificationsBusy', inputs.pushNotificationsBusy);
    fixture.componentRef.setInput('pushNotificationsSubscribed', inputs.pushNotificationsSubscribed);
    fixture.componentRef.setInput('pushNotificationsSupported', inputs.pushNotificationsSupported);
    fixture.componentRef.setInput('notificationPermission', inputs.notificationPermission);
    fixture.componentRef.setInput('fastingPushNotificationsEnabled', inputs.fastingPushNotificationsEnabled);
    fixture.componentRef.setInput('socialPushNotificationsEnabled', inputs.socialPushNotificationsEnabled);
    fixture.componentRef.setInput('fastingReminderPresets', FASTING_REMINDER_PRESETS);
    fixture.componentRef.setInput('fastingCheckInReminderHours', inputs.fastingCheckInReminderHours);
    fixture.componentRef.setInput('fastingCheckInFollowUpReminderHours', inputs.fastingCheckInFollowUpReminderHours);
    fixture.componentRef.setInput('isSchedulingTestNotification', inputs.isSchedulingTestNotification);
    fixture.componentRef.setInput('isLoadingConnectedDevices', inputs.isLoadingConnectedDevices);
    fixture.componentRef.setInput('connectedDeviceItems', []);
    fixture.componentRef.setInput('removingConnectedDeviceEndpoint', inputs.removingConnectedDeviceEndpoint);
    fixture.detectChanges();
}
