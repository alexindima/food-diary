import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { FASTING_REMINDER_PRESETS } from '../../../../../shared/lib/fasting-reminder-presets';
import { DEFAULT_PERSONAL_REMINDERS } from '../../../../../shared/models/notification.data';
import { UserManageNotificationsCardComponent } from './user-manage-notifications-card';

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

    it('offers personal reminders without prompting for push permission', async () => {
        await createComponentAsync({ pushNotificationsEnabled: false, pushNotificationsSupported: false });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_DISABLED_HINT');
        expect(host.querySelectorAll('fd-personal-reminder')).toHaveLength(2);
        expect(host.querySelector('fd-fasting-reminder')).toBeNull();
        const save = vi.fn();
        component.personalReminderSave.subscribe(save);
        click('fd-personal-reminder[kind="meal"] .setup button');
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_PREVIEW_IN_APP');
        expect(host.querySelector('fd-ui-time-input input')).toBeInstanceOf(HTMLInputElement);
        expect(save).not.toHaveBeenCalled();
        click('fd-personal-reminder .save button');
        const evening = 1200;
        expect(save).toHaveBeenCalledExactlyOnceWith({ mealReminderEnabled: true, mealReminderMinuteOfDay: evening });
        fixture.componentRef.setInput('mealReminderEnabled', true);
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-time-input')).toBeNull();
        expect(host.textContent).toContain('20:00');
        click('fd-personal-reminder[kind="meal"] button[role="switch"]');
        expect(save).toHaveBeenLastCalledWith({ mealReminderEnabled: false, mealReminderMinuteOfDay: evening });
    });

    it('retains the saved schedule after cancellation and protects drafts while saving', async () => {
        await createComponentAsync({ pushNotificationsSubscribed: true });
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.personalReminderSave.subscribe(save);
        click('fd-personal-reminder[kind="weight"] .setup button');
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_PREVIEW_PUSH');
        expect(host.textContent).toContain('Sunday');
        click('fd-personal-reminder .editor fd-ui-button button');
        expect(save).not.toHaveBeenCalled();
        expect(host.querySelector('fd-ui-time-input')).toBeNull();
        click('fd-personal-reminder[kind="weight"] .setup button');
        fixture.componentRef.setInput('isUpdatingNotifications', true);
        fixture.detectChanges();
        click('fd-personal-reminder .save button');
        expect(save).not.toHaveBeenCalled();
        fixture.componentRef.setInput('isUpdatingNotifications', false);
        fixture.detectChanges();
        click('fd-personal-reminder .save button');
        const morning = 540;
        const sunday = 7;
        expect(save).toHaveBeenCalledExactlyOnceWith({
            weightReminderEnabled: true,
            weightReminderMinuteOfDay: morning,
            weightReminderIsoDayOfWeek: sunday,
        });
    });

    it('prioritizes blocked and unsupported device states over a stale subscription', async () => {
        await createComponentAsync({ pushNotificationsSubscribed: true, notificationPermission: 'denied' });
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_STATUS_BLOCKED');
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_BLOCKED_HINT');
        fixture.componentRef.setInput('pushNotificationsSupported', false);
        fixture.detectChanges();
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_STATUS_UNSUPPORTED');
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_UNSUPPORTED_HINT');
    });
});

describe('Notification reminder draft protection', () => {
    it.each(['meal', 'weight'])('offers %s setup without announcing the draft as active', async kind => {
        await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const card = `fd-personal-reminder[kind="${kind}"]`;
        const setup = host.querySelector(`${card} .setup button`);
        expect(setup).toBeInstanceOf(HTMLButtonElement);
        expect(setup?.getAttribute('aria-expanded')).toBe('false');
        click(`${card} .setup button`);
        expect(setup?.getAttribute('aria-expanded')).toBe('true');
        const editor = host.querySelector(`${card} .editor`);
        expect(editor).toBeInstanceOf(HTMLElement);
        expect(editor?.id).toBe(setup?.getAttribute('aria-controls'));
        expect(host.querySelector(`${card} [role="switch"]`)).toBeNull();
        click(`${card} .setup button`);
        expect(setup?.getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector(`${card} .editor`)).toBeNull();
    });

    it('shows legacy fasting delays in delivery order without saving on open', async () => {
        const first = 2;
        const last = 4;
        await createComponentAsync({ fastingCheckInReminderHours: last, fastingCheckInFollowUpReminderHours: first });
        const host = fixture.nativeElement as HTMLElement;
        const due = (): number[] => Array.from(host.querySelectorAll('.timeline b'), item => Number.parseInt(item.textContent, 10));
        const changed = vi.fn();
        component.fastingReminderHoursChange.subscribe(changed);
        expect(due()).toEqual([first, last]);
        click('fd-fasting-reminder .edit button');
        const fields = host.querySelectorAll<HTMLInputElement>('.user-manage__notifications-reminders input');
        expect(Array.from(fields, item => item.valueAsNumber)).toEqual([first, last]);
        click('fd-fasting-reminder .actions button');
        expect(changed).not.toHaveBeenCalled();
        fixture.componentRef.setInput('fastingCheckInReminderHours', first);
        fixture.detectChanges();
        expect(due()).toEqual([first]);
    });

    it('locks fasting reminder fields while saving and commits the selected preset only on save', async () => {
        await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.timeline')).toBeInstanceOf(HTMLElement);
        click('fd-fasting-reminder .edit button');
        fixture.componentRef.setInput('isUpdatingNotifications', true);
        fixture.detectChanges();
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
        click('.user-manage__preset-button button');
        expect(applied).not.toHaveBeenCalled();
        click('.user-manage__notifications-reminder-save button');
        expect(applied).toHaveBeenCalledExactlyOnceWith(FASTING_REMINDER_PRESETS[0]);
        fixture.componentRef.setInput('fastingSavedVersion', 1);
        fixture.detectChanges();
        expect(host.querySelector('.timeline')).toBeInstanceOf(HTMLElement);
    });
});

function click(selector: string): void {
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(selector);
    if (button === null) {
        throw new Error(`Expected a button matching ${selector}`);
    }
    button.click();
    fixture.detectChanges();
}

describe('Push setup on the current device', () => {
    it('offers a test next to the connected browser independently of reminder preferences', async () => {
        await createComponentAsync({
            pushNotificationsSubscribed: true,
            fastingPushNotificationsEnabled: false,
            socialPushNotificationsEnabled: false,
        });
        const schedule = vi.fn();
        component.testNotificationSchedule.subscribe(schedule);
        const selector = '.device-status .user-manage__notifications-action-button';
        click(`${selector} button`);
        expect(schedule).toHaveBeenCalledOnce();
        fixture.componentRef.setInput('pushNotificationsEnabled', false);
        fixture.detectChanges();
        expect((fixture.nativeElement as HTMLElement).querySelector(selector)).toBeNull();
    });

    it('offers device setup when account notifications are enabled without a local subscription', async () => {
        await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const button = host.querySelector<HTMLButtonElement>('.user-manage__notifications-enable-device button');

        expect(button, 'An enabled account needs a direct action to set up this PWA device.').not.toBeNull();
        expect(button?.textContent).toContain('USER_MANAGE.NOTIFICATIONS_ENABLE_DEVICE');
        expect(host.querySelector('.user-manage__notifications-action-button')).toBeNull();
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

    for (const [key, value] of Object.entries(DEFAULT_PERSONAL_REMINDERS)) {
        fixture.componentRef.setInput(key, value);
    }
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

describe('Reminder save safeguards', () => {
    it.each([
        ['Invalid/Zone', 'UTC'],
        ['UTC', 'UTC'],
        ['Europe/Paris', 'Paris'],
    ])('shows the local schedule for %s and protects a pending change', async (zone, expected) => {
        await createComponentAsync();
        const meal = 'fd-personal-reminder[kind="meal"]';
        const save = vi.fn();
        component.personalReminderSave.subscribe(save);
        fixture.componentRef.setInput('timeZoneId', zone);
        fixture.componentRef.setInput('mealReminderEnabled', true);
        fixture.detectChanges();
        click(`${meal} .schedule button`);
        const editor = (fixture.nativeElement as HTMLElement).querySelector(`${meal} .editor`);
        expect(editor?.textContent).toContain(expected);
        fixture.componentRef.setInput('isUpdatingNotifications', true);
        fixture.detectChanges();
        fixture.debugElement.query(By.css('fd-personal-reminder[kind="weight"] .setup')).triggerEventHandler('click');
        fixture.debugElement.query(By.css(`${meal} .save`)).triggerEventHandler('click');
        fixture.debugElement.query(By.css(`${meal} fd-ui-switch`)).triggerEventHandler('checkedChange', false);
        fixture.detectChanges();
        expect(editor?.isConnected).toBe(true);
        expect((fixture.nativeElement as HTMLElement).querySelector('fd-personal-reminder[kind="weight"] .editor')).toBeNull();
        expect(save).not.toHaveBeenCalled();
    });

    it('rejects reversed fasting reminder times even if save was already requested', async () => {
        await createComponentAsync();
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.fastingReminderHoursSave.subscribe(save);
        click('fd-fasting-reminder .edit button');
        const fields = host.querySelectorAll<HTMLInputElement>('.user-manage__notifications-reminders input');
        const first = requiredItem(fields, 0);
        first.value = '9';
        first.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        expect(host.textContent).toContain('USER_MANAGE.NOTIFICATIONS_FASTING_REMINDER_ERROR');
        const button = fixture.debugElement.query(By.css('.user-manage__notifications-reminder-save'));
        button.triggerEventHandler('click');
        expect(save).not.toHaveBeenCalled();
    });
});
