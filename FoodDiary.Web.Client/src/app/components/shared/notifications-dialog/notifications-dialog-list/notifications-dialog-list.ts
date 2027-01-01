import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { NotificationItem } from '../../../../shared/notifications/notification.service';
import { NotificationsDialogItemComponent } from '../notifications-dialog-item/notifications-dialog-item';
import type { NotificationViewModel } from '../notifications-dialog-lib/notifications-dialog.types';

@Component({
    selector: 'fd-notifications-dialog-list',
    imports: [NotificationsDialogItemComponent],
    templateUrl: './notifications-dialog-list.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsDialogListComponent {
    public readonly items = input.required<NotificationViewModel[]>();

    public readonly notificationOpen = output<NotificationItem>();
    public readonly notificationRead = output<NotificationItem>();
    public readonly notificationSwipe = output<NotificationItem>();
}
