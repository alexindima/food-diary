import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';
import { FdUiSectionStateComponent } from 'fd-ui-kit/section-state/fd-ui-section-state';

import type { WebPushSubscriptionItem } from '../../../../../shared/notifications/notification.service';
import type { ConnectedDevicesSectionState, ConnectedDeviceViewModel } from '../../../lib/user-manage.types';

@Component({
    selector: 'fd-user-manage-connected-devices',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiInlineAlertComponent, FdUiSectionStateComponent],
    templateUrl: './user-manage-connected-devices.html',
    styleUrls: ['../notifications-card/notification-rows.scss', './user-manage-connected-devices.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UserManageConnectedDevicesComponent {
    public readonly isLoading = input.required<boolean>();
    public readonly hasLoadError = input(false);
    public readonly items = input.required<ConnectedDeviceViewModel[]>();
    public readonly pushNotificationsBusy = input.required<boolean>();
    public readonly removingEndpoint = input.required<string | null>();

    protected readonly confirming = signal<WebPushSubscriptionItem | null>(null);
    protected readonly showError = computed(() => this.hasLoadError() && !this.isLoading());
    protected readonly showList = computed(() => !this.showError() || this.items().length > 0);
    protected readonly count = computed(() => (this.isLoading() ? '…' : this.showError() ? '!' : this.items().length));
    protected readonly rows = computed(() =>
        this.items().map(device => ({
            ...device,
            icon: /android|iphone|ipad|mobile/iu.test(device.subscription.userAgent ?? '') ? 'smartphone' : 'desktop_windows',
            current: device.isCurrent ? 'USER_MANAGE.NOTIFICATIONS_DEVICE_CURRENT' : '',
        })),
    );
    protected readonly removalBusy = computed(() => this.pushNotificationsBusy() || this.removingEndpoint() !== null);
    protected readonly state = computed<ConnectedDevicesSectionState>(() => {
        if (this.isLoading()) {
            return 'loading';
        }

        return this.items().length === 0 ? 'empty' : 'content';
    });

    public readonly deviceRemove = output<WebPushSubscriptionItem>();
    public readonly retryLoad = output();

    protected requestRemoval(subscription: WebPushSubscriptionItem): void {
        if (this.removalBusy()) {
            return;
        }
        if (this.confirming() !== subscription) {
            this.confirming.set(subscription);
            return;
        }
        this.confirming.set(null);
        this.deviceRemove.emit(subscription);
    }
}
