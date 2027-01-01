import { formatDateInputValue, parseDateValue } from '../../../../shared/lib/local-date.utils';
import { NOTIFICATION_CATEGORIES, type NotificationCategory, type NotificationItem } from '../../../../shared/models/notification.data';
import { notificationPresentation } from './notification-presentation';
import type { NotificationDay, NotificationSection } from './notifications-dialog.types';

const sections: Record<NotificationCategory, Pick<NotificationSection, 'icon' | 'labelKey'>> = {
    dietitian: { labelKey: 'NOTIFICATIONS.DIETITIAN', icon: 'medical_information' },
    weekly: { labelKey: 'NOTIFICATIONS.WEEKLY', icon: 'auto_awesome' },
    recipes: { labelKey: 'NOTIFICATIONS.RECIPES', icon: 'comment' },
    diary: { labelKey: 'NOTIFICATIONS.DIARY', icon: 'restaurant' },
    other: { labelKey: 'NOTIFICATIONS.OTHER', icon: 'notifications' },
};

export function notificationSections(total: number, counts: Partial<Record<NotificationCategory, number>>): NotificationSection[] {
    return [
        { key: null, labelKey: 'NOTIFICATIONS.ALL_SECTIONS', icon: 'notifications', unreadCount: total },
        ...NOTIFICATION_CATEGORIES.map(key => ({ key, ...sections[key], unreadCount: counts[key] ?? 0 })),
    ];
}

export function notificationDays(
    items: readonly NotificationItem[],
    today: Date,
    locale: string,
    labels: { today: string; yesterday: string; unknown: string; unread: string },
): NotificationDay[] {
    const dayKey = formatDateInputValue(today);
    const previousKey = formatDateInputValue(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1));
    const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' });
    const timeFormat = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
    const days = new Map<string, NotificationDay>();
    const labelsByDay = new Map([
        [dayKey, labels.today],
        [previousKey, labels.yesterday],
    ]);
    for (const notification of items) {
        const date = parseDateValue(notification.createdAtUtc);
        const key = date !== null ? formatDateInputValue(date) : 'unknown';
        let group = days.get(key);
        if (group === undefined) {
            const label = labelsByDay.get(key) ?? (date !== null ? dateFormat.format(date) : labels.unknown);
            group = { key, label, items: [] };
            days.set(key, group);
        }
        const dateLabel = date !== null ? timeFormat.format(date) : notification.createdAtUtc;
        const text = [notification.title.trim(), notification.body?.trim(), notification.isRead ? null : labels.unread, dateLabel].filter(
            Boolean,
        );
        group.items.push({ notification, ...notificationPresentation(notification.type), ariaLabel: text.join('. '), dateLabel });
    }
    return [...days.values()];
}
