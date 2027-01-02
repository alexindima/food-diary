import { expect, it } from 'vitest';

import { notificationFromSdk } from './notification-sdk.mapper';

it('distinguishes missing categories from known and future notification groups', () => {
    const notification = { id: 'n1', title: 'Week', isRead: false, type: 'WeeklyCheckIn', createdAtUtc: '2026-05-01T00:00:00Z' };
    expect(notificationFromSdk(notification).category).toBeUndefined();
    expect(notificationFromSdk({ ...notification, category: 'weekly' }).category).toBe('weekly');
    expect(notificationFromSdk({ ...notification, category: 'future' }).category).toBe('other');
});
