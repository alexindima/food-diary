import { HttpStatusCode } from '@angular/common/http';

import { getNumberProperty, getRecordProperty, getStringProperty } from '../lib/unknown-value.utils';
import type { WebPushConfiguration, WebPushSubscriptionRequest } from '../models/notification.data';

export const PUSH_REQUEST_TIMEOUT_MS = 5000;

export function mapPushSubscription(subscription: PushSubscription, locale: string | null, userAgent: string): WebPushSubscriptionRequest {
    const { p256dh, auth } = { p256dh: '', auth: '', ...subscription.toJSON().keys };
    return {
        endpoint: subscription.endpoint,
        expirationTime: subscription.expirationTime !== null ? new Date(subscription.expirationTime).toISOString() : null,
        keys: { p256dh, auth },
        locale,
        userAgent,
    };
}

export function getSubscriptionPublicKey(configuration: WebPushConfiguration): string | null {
    if (!configuration.enabled || configuration.publicKey === null || configuration.publicKey.length === 0) {
        return null;
    }

    return configuration.publicKey;
}

export function isSubscriptionOwnerConflict(error: unknown): boolean {
    const payload = getRecordProperty(error, 'error');
    return (
        getNumberProperty(error, 'status') === HttpStatusCode.BadRequest &&
        getStringProperty(payload, 'error') === 'Validation.Invalid' &&
        getStringProperty(payload, 'message') === 'Field Endpoint is invalid: Endpoint cannot be registered.'
    );
}

export function subscriptionUsesPublicKey(subscription: PushSubscription, publicKey: string): boolean {
    const applicationServerKey = subscription.options.applicationServerKey;
    if (applicationServerKey === null) {
        return true;
    }

    const binaryKey = Array.from(new Uint8Array(applicationServerKey), byte => String.fromCodePoint(byte)).join('');
    return normalizePublicKey(btoa(binaryKey)) === normalizePublicKey(publicKey);
}

function normalizePublicKey(value: string): string {
    return value.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}
