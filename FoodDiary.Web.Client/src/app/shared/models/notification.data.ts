import type { NotificationKind } from './notification-kind';
import type { UtcInstant } from './semantics/date-value';
import type { NotificationId } from './semantics/entity-id';

export const NOTIFICATION_CATEGORIES = ['dietitian', 'weekly', 'recipes', 'diary', 'other'] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];
export type NotificationFilter = { category: NotificationCategory | null; unreadOnly: boolean };

export type NotificationItem = {
    category?: NotificationCategory;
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

export type MealReminderSettings = {
    mealReminderEnabled: boolean;
    mealReminderMinuteOfDay: number;
};

export type WeightReminderSettings = {
    weightReminderEnabled: boolean;
    weightReminderMinuteOfDay: number;
    weightReminderIsoDayOfWeek: number;
};

export type PersonalReminderChange = MealReminderSettings | WeightReminderSettings;
export type PersonalReminderSettings = MealReminderSettings & WeightReminderSettings;

export const DEFAULT_PERSONAL_REMINDERS: Readonly<PersonalReminderSettings> = {
    mealReminderEnabled: false,
    mealReminderMinuteOfDay: 1200,
    weightReminderEnabled: false,
    weightReminderMinuteOfDay: 540,
    weightReminderIsoDayOfWeek: 7,
};

export type NotificationPreferences = PersonalReminderSettings & {
    pushNotificationsEnabled: boolean;
    fastingPushNotificationsEnabled: boolean;
    socialPushNotificationsEnabled: boolean;
    weeklyAnalysisPushEnabled?: boolean;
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

export type UpdateNotificationPreferencesRequest = Partial<NotificationPreferences>;
