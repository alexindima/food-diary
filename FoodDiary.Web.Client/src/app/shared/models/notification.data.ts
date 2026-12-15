import type { NotificationKind } from './notification-kind';
import type { UtcInstant } from './semantics/date-value';
import type { NotificationId } from './semantics/entity-id';

export type NotificationItem = {
    id: NotificationId;
    type: NotificationKind;
    title: string;
    body: string | null;
    targetUrl: string | null;
    referenceId: string | null;
    isRead: boolean;
    createdAtUtc: UtcInstant;
};

export type ScheduleTestNotificationRequest = {
    delaySeconds: number;
    type: string;
};

export type ScheduledNotificationResponse = {
    type: string;
    delaySeconds: number;
    scheduledAtUtc: string;
};

export type WebPushConfiguration = {
    enabled: boolean;
    publicKey: string | null;
};

export type WebPushSubscriptionRequest = {
    endpoint: string;
    expirationTime: string | null;
    keys: {
        p256dh: string;
        auth: string;
    };
    locale: string | null;
    userAgent: string | null;
};

export type NotificationPreferences = {
    pushNotificationsEnabled: boolean;
    fastingPushNotificationsEnabled: boolean;
    socialPushNotificationsEnabled: boolean;
    fastingCheckInReminderHours: number;
    fastingCheckInFollowUpReminderHours: number;
};

export type WebPushSubscriptionItem = {
    revision: string;
    endpoint: string;
    endpointHost: string;
    expirationTimeUtc: string | null;
    locale: string | null;
    userAgent: string | null;
    createdAtUtc: string;
    updatedAtUtc: string | null;
};

export type UpdateNotificationPreferencesRequest = {
    pushNotificationsEnabled?: boolean;
    fastingPushNotificationsEnabled?: boolean;
    socialPushNotificationsEnabled?: boolean;
    fastingCheckInReminderHours?: number;
    fastingCheckInFollowUpReminderHours?: number;
};
