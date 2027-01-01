import {
    NOTIFICATION_CATEGORIES,
    type NotificationItem,
    type NotificationPreferences,
    type WebPushSubscriptionItem,
} from '../../models/notification.data';
import { decodeNotificationKind } from '../../models/notification-kind';
import { utcInstant } from '../../models/semantics/date-value';
import { entityId } from '../../models/semantics/entity-id';
import type { NotificationHttpResponse } from './generated/model/notification-http-response';
import type { NotificationPreferencesHttpResponse } from './generated/model/notification-preferences-http-response';
import type { WebPushSubscriptionHttpResponse } from './generated/model/web-push-subscription-http-response';
import { requireSdkFields, sdkNullableFields } from './sdk-response';

export function notificationFromSdk(response: NotificationHttpResponse): NotificationItem {
    const value = sdkNullableFields(requireSdkFields(response, ['id', 'type', 'title', 'isRead', 'createdAtUtc']), [
        'body',
        'targetUrl',
        'referenceId',
    ]);
    return {
        ...value,
        category: response.category === undefined ? undefined : (NOTIFICATION_CATEGORIES.find(key => key === response.category) ?? 'other'),
        id: entityId<'notification'>(value.id),
        type: decodeNotificationKind(value.type),
        createdAtUtc: utcInstant(value.createdAtUtc),
    };
}

export function notificationPreferencesFromSdk(value: NotificationPreferencesHttpResponse): NotificationPreferences {
    return requireSdkFields({ ...value, weeklyAnalysisPushEnabled: value.weeklyAnalysisPushEnabled ?? false }, [
        'pushNotificationsEnabled',
        'fastingPushNotificationsEnabled',
        'socialPushNotificationsEnabled',
        'fastingCheckInReminderHours',
        'fastingCheckInFollowUpReminderHours',
        'mealReminderEnabled',
        'mealReminderMinuteOfDay',
        'weightReminderEnabled',
        'weightReminderMinuteOfDay',
        'weightReminderIsoDayOfWeek',
    ]);
}

export function webPushSubscriptionFromSdk(response: WebPushSubscriptionHttpResponse): WebPushSubscriptionItem {
    const value = sdkNullableFields(requireSdkFields(response, ['endpoint', 'endpointHost', 'createdAtUtc', 'revision']), [
        'expirationTimeUtc',
        'locale',
        'userAgent',
        'updatedAtUtc',
    ]);
    if (value.revision.trim().length === 0) {
        throw new Error('Invalid push subscription revision.');
    }
    return {
        revision: value.revision,
        endpoint: value.endpoint,
        endpointHost: value.endpointHost,
        expirationTimeUtc: value.expirationTimeUtc,
        locale: value.locale,
        userAgent: value.userAgent,
        createdAtUtc: value.createdAtUtc,
        updatedAtUtc: value.updatedAtUtc,
    };
}
