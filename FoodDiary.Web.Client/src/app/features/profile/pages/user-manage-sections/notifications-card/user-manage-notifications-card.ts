import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    input,
    linkedSignal,
    output,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSwitchComponent } from 'fd-ui-kit/switch/fd-ui-switch';

import type { FastingReminderPreset } from '../../../../../shared/lib/fasting-reminder-presets';
import type { PersonalReminderChange } from '../../../../../shared/models/notification.data';
import type { WebPushSubscriptionItem } from '../../../../../shared/notifications/notification.service';
import type { ConnectedDeviceViewModel } from '../../../lib/user-manage.types';
import { buildNotificationsStatusKey } from '../../user-manage/user-manage-lib/user-manage-notifications.mapper';
import { UserManageConnectedDevicesComponent } from '../connected-devices/user-manage-connected-devices';
import { FastingReminderComponent, type FastingReminderHoursChange } from './fasting-reminder';
import { PersonalReminderComponent } from './personal-reminder';

export type { FastingReminderHoursChange } from './fasting-reminder';

@Component({
    selector: 'fd-user-manage-notifications-card',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiSwitchComponent,
        UserManageConnectedDevicesComponent,
        PersonalReminderComponent,
        FastingReminderComponent,
    ],
    templateUrl: './user-manage-notifications-card.html',
    styleUrls: ['./notification-rows.scss', './user-manage-notifications-card.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageNotificationsCardComponent {
    public readonly focusFastingReminders = input(false);
    private readonly pendingFastingFocus = linkedSignal(() => this.focusFastingReminders());
    private readonly accountPush = viewChild.required<ElementRef<HTMLElement>>('accountPush');
    private readonly fastingPush = viewChild<ElementRef<HTMLElement>>('fastingPush');
    public readonly pushNotificationsEnabled = input.required<boolean>();
    public readonly isUpdatingNotifications = input.required<boolean>();
    public readonly pushNotificationsBusy = input.required<boolean>();
    public readonly pushNotificationsSubscribed = input.required<boolean>();
    public readonly pushNotificationsSupported = input.required<boolean>();
    public readonly notificationPermission = input.required<NotificationPermission | 'unsupported'>();
    public readonly fastingPushNotificationsEnabled = input.required<boolean>();
    public readonly weeklyAnalysisPushEnabled = input(false);
    public readonly weeklyAnalysisPushToggle = output();
    public readonly socialPushNotificationsEnabled = input.required<boolean>();
    public readonly fastingReminderPresets = input.required<readonly FastingReminderPreset[]>();
    public readonly fastingCheckInReminderHours = input.required<number>();
    public readonly fastingCheckInFollowUpReminderHours = input.required<number>();
    public readonly fastingSavedVersion = input(0);
    public readonly isSchedulingTestNotification = input.required<boolean>();
    public readonly testNotificationSeconds = input(0);
    public readonly isLoadingConnectedDevices = input.required<boolean>();
    public readonly hasConnectedDevicesLoadError = input(false);
    public readonly connectedDeviceItems = input.required<ConnectedDeviceViewModel[]>();
    public readonly removingConnectedDeviceEndpoint = input.required<string | null>();
    public readonly timeZoneId = input<string | null>(null);
    public readonly mealReminderEnabled = input.required<boolean>();
    public readonly mealReminderMinuteOfDay = input.required<number>();
    public readonly weightReminderEnabled = input.required<boolean>();
    public readonly weightReminderMinuteOfDay = input.required<number>();
    public readonly weightReminderIsoDayOfWeek = input.required<number>();

    public readonly personalReminderSave = output<PersonalReminderChange>();
    public readonly pushNotificationsToggle = output();
    public readonly pushNotificationsDeviceEnable = output();
    public readonly fastingPushNotificationsToggle = output();
    public readonly socialPushNotificationsToggle = output();
    public readonly fastingReminderPresetApply = output<FastingReminderPreset>();
    public readonly fastingReminderHoursChange = output<FastingReminderHoursChange>();
    public readonly fastingReminderHoursSave = output();
    public readonly testNotificationSchedule = output();
    public readonly connectedDeviceRemove = output<WebPushSubscriptionItem>();
    public readonly connectedDevicesRetry = output();

    public constructor() {
        afterRenderEffect(() => {
            if (!this.pendingFastingFocus() || this.busy()) {
                return;
            }
            const target = this.fastingPush() ?? this.accountPush();
            const control = target.nativeElement.querySelector<HTMLButtonElement>('[role="switch"]');
            control?.focus({ preventScroll: true });
            control?.scrollIntoView({ block: 'center' });
            this.pendingFastingFocus.set(false);
        });
    }

    protected readonly busy = computed(() => this.isUpdatingNotifications() || this.pushNotificationsBusy());
    protected readonly testDisabled = computed(
        () =>
            this.busy() ||
            this.isSchedulingTestNotification() ||
            this.testNotificationSeconds() > 0 ||
            this.removingConnectedDeviceEndpoint() !== null,
    );
    protected readonly notificationsStatusKey = computed(() =>
        this.testNotificationSeconds() > 0
            ? 'USER_MANAGE.NOTIFICATIONS_TEST_PENDING'
            : buildNotificationsStatusKey({
                  isSchedulingTestNotification: this.isSchedulingTestNotification(),
                  isRemovingConnectedDevice: this.removingConnectedDeviceEndpoint() !== null,
                  isPushNotificationsBusy: this.pushNotificationsBusy(),
                  isUpdatingNotifications: this.isUpdatingNotifications(),
              }),
    );
    protected readonly browser = computed(() => {
        if (!this.pushNotificationsEnabled()) {
            return { icon: 'notifications_none', hint: 'USER_MANAGE.NOTIFICATIONS_DISABLED_HINT' };
        }
        if (!this.pushNotificationsSupported() || this.notificationPermission() === 'unsupported') {
            return {
                icon: 'desktop_windows',
                title: 'USER_MANAGE.NOTIFICATIONS_STATUS_UNSUPPORTED',
                hint: 'USER_MANAGE.NOTIFICATIONS_UNSUPPORTED_HINT',
            };
        }
        if (this.notificationPermission() === 'denied') {
            return { icon: 'lock', title: 'USER_MANAGE.NOTIFICATIONS_STATUS_BLOCKED', hint: 'USER_MANAGE.NOTIFICATIONS_BLOCKED_HINT' };
        }
        if (this.pushNotificationsSubscribed()) {
            return {
                icon: 'check_circle',
                title: 'USER_MANAGE.NOTIFICATIONS_STATUS_ENABLED',
                device: this.connectedDeviceItems().find(item => item.isCurrent)?.label,
                connected: true,
            };
        }
        return {
            icon: 'desktop_windows',
            title: 'USER_MANAGE.NOTIFICATIONS_STATUS_SETUP_REQUIRED',
            hint:
                this.notificationPermission() === 'granted'
                    ? 'USER_MANAGE.NOTIFICATIONS_PERMISSION_GRANTED_HINT'
                    : 'USER_MANAGE.NOTIFICATIONS_SETUP_REQUIRED_HINT',
            canEnable: true,
        };
    });
    protected readonly hasPushAudience = computed(
        () =>
            this.pushNotificationsEnabled() &&
            (this.browser().connected === true || this.connectedDeviceItems().some(item => !item.isCurrent)),
    );
}
