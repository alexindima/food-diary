import { ChangeDetectionStrategy, Component, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import type { NotificationItem } from '../../../../shared/notifications/notification.service';
import type { NotificationViewModel } from '../notifications-dialog-lib/notifications-dialog.types';

const DRAG_START = 10;
const READ_THRESHOLD = 64;
const MAX_DRAG = 88;

@Component({
    selector: 'fd-notifications-dialog-item',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './notifications-dialog-item.html',
    styleUrl: './notifications-dialog-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsDialogItemComponent {
    public readonly item = input.required<NotificationViewModel>();

    public readonly notificationOpen = output<NotificationItem>();
    public readonly notificationRead = output<NotificationItem>();
    public readonly notificationSwipe = output<NotificationItem>();
    protected readonly offset = signal(0);
    protected readonly threshold = READ_THRESHOLD;
    private gesture?: { pointer: number; x: number; y: number };
    private dragged = false;

    protected start(event: PointerEvent): void {
        this.cancel();
        this.dragged = false;
        if (event.isPrimary && event.pointerType === 'touch' && !this.item().notification.isRead) {
            this.gesture = { pointer: event.pointerId, x: event.clientX, y: event.clientY };
        }
    }

    protected move(event: PointerEvent): void {
        const start = this.gesture;
        if (start?.pointer !== event.pointerId) {
            return;
        }
        const dx = start.x - event.clientX;
        const dy = Math.abs(start.y - event.clientY);
        if (!this.dragged && Math.max(Math.abs(dx), dy) < DRAG_START) {
            return;
        }
        if (!this.dragged && dx <= dy) {
            this.cancel();
            return;
        }
        this.dragged = true;
        this.offset.set(Math.min(MAX_DRAG, Math.max(0, dx)));
    }

    protected finish(event: PointerEvent): void {
        if (this.gesture?.pointer !== event.pointerId) {
            return;
        }
        this.move(event);
        const read = this.offset() >= READ_THRESHOLD;
        this.cancel();
        if (read && !this.item().notification.isRead) {
            this.notificationSwipe.emit(this.item().notification);
        }
    }

    protected cancel(): void {
        this.gesture = undefined;
        this.offset.set(0);
    }

    protected open(event: MouseEvent): void {
        if (!this.dragged || event.detail === 0) {
            this.notificationOpen.emit(this.item().notification);
        }
        this.dragged = false;
    }
}
