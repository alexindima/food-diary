import type { NotificationCategory, NotificationItem } from '../../../../shared/models/notification.data';
import type { NotificationPresentation } from './notification-presentation';

export type NotificationViewModel = NotificationPresentation & {
    notification: NotificationItem;
    ariaLabel: string;
    dateLabel: string;
};

export type NotificationDay = { key: string; label: string; items: NotificationViewModel[] };
export type NotificationSection = { key: NotificationCategory | null; labelKey: string; icon: string; unreadCount: number };
