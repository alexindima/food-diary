import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { computed, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { MS_PER_MINUTE } from '../../../shared/lib/time.constants';
import type { ClientTask } from '../../../shared/models/dietologist.data';
import type { NotificationFilter } from '../../../shared/models/notification.data';
import { decodeNotificationKind } from '../../../shared/models/notification-kind';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { type NotificationItem, NotificationService } from '../../../shared/notifications/notification.service';
import { NEXT_NOTIFICATION_TASK } from '../../../shared/notifications/notification-task';
import { NotificationsDialogComponent } from './notifications-dialog';

type NotificationsDialogComponentTestApi = NotificationsDialogComponent & {
    days: () => Array<{ items: Array<{ icon: string }> }>;
};
type NotificationsDialogTestContext = {
    component: NotificationsDialogComponent;
    dialogRef: { close: ReturnType<typeof vi.fn> };
    fixture: ComponentFixture<NotificationsDialogComponent>;
    notificationService: {
        ensureNotificationsLoaded: ReturnType<typeof vi.fn>;
        markAllRead: ReturnType<typeof vi.fn>;
        refreshNotifications: ReturnType<typeof vi.fn>;
        markAsRead: ReturnType<typeof vi.fn>;
        unreadTaskNotifications: ReturnType<typeof vi.fn>;
        setFeedFilter: ReturnType<typeof vi.fn>;
        loadMore: ReturnType<typeof vi.fn>;
        notificationsChangedVersion: ReturnType<typeof signal<number>>;
        hasMore: ReturnType<typeof signal<boolean>>;
        unreadByCategory: ReturnType<typeof signal<{ dietitian?: number }>>;
        notifications: ReturnType<typeof signal<NotificationItem[]>>;
        notificationsLoading: ReturnType<typeof signal<boolean>>;
        notificationsLoaded: ReturnType<typeof signal<boolean>>;
        hasNotificationsLoadError: ReturnType<typeof signal<boolean>>;
    };
    router: { navigateByUrl: ReturnType<typeof vi.fn> };
};

function setupNotificationsDialog(notifications: NotificationItem[], task: ClientTask | null = null): NotificationsDialogTestContext {
    const dialogRef = { close: vi.fn() };
    const rows = signal(notifications);
    const feedFilter = signal<NotificationFilter>({ category: null, unreadOnly: false });
    const notificationService = {
        unreadByCategory: signal({}),
        feedFilter,
        setFeedFilter: vi.fn((filter: NotificationFilter) => {
            feedFilter.set(filter);
        }),
        loadMore: vi.fn(),
        notificationsChangedVersion: signal(0),
        canMarkAll: signal(true),
        hasMore: signal(false),
        releaseNotifications: vi.fn(),
        refreshNotifications: vi.fn(),
        notifications: rows,
        unreadCount: computed(() => rows().filter(item => !item.isRead).length),
        notificationsLoading: signal(false),
        notificationsLoaded: signal(true),
        hasNotificationsLoadError: signal(false),
        ensureNotificationsLoaded: vi.fn(),
        markAsRead: vi.fn().mockReturnValue(of(void 0)),
        unreadTaskNotifications: vi.fn().mockReturnValue(of([])),
        markAllRead: vi.fn().mockReturnValue(of(void 0)),
    };

    TestBed.configureTestingModule({
        imports: [NotificationsDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: NEXT_NOTIFICATION_TASK, useValue: vi.fn(() => of(task)) },
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: NotificationService, useValue: notificationService },
            provideRouter([]),
        ],
    });

    const router = { navigateByUrl: vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true) };
    const fixture = TestBed.createComponent(NotificationsDialogComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    return { component, dialogRef, fixture, notificationService, router };
}

describe('NotificationsDialogComponent background reconciliation', () => {
    it('preserves the rendered card while a loaded feed refresh is pending and after it fails', () => {
        const { fixture, notificationService } = setupNotificationsDialog([createInvitationNotification()]);
        const host = fixture.nativeElement as HTMLElement;
        const originalCard = host.querySelector('.notifications-dialog__item');
        expect(originalCard).not.toBeNull();

        notificationService.notificationsLoading.set(true);
        fixture.detectChanges();

        expect(host.querySelector('.notifications-dialog__item')).toBe(originalCard);
        expect(host.querySelector('.notifications-dialog__state')).toBeNull();

        notificationService.notificationsLoading.set(false);
        notificationService.hasNotificationsLoadError.set(true);
        fixture.detectChanges();

        expect(host.querySelector('.notifications-dialog__item')).toBe(originalCard);
        expect(host.querySelector('.notifications-dialog__state')).toBeNull();
        expect(host.querySelector('[role="alert"]')).not.toBeNull();
    });

    it('shows initial loading until the first feed load completes', () => {
        const { fixture, notificationService } = setupNotificationsDialog([]);
        const host = fixture.nativeElement as HTMLElement;
        notificationService.notificationsLoaded.set(false);
        notificationService.notificationsLoading.set(true);
        fixture.detectChanges();

        expect(host.querySelector('.notifications-dialog__state')).not.toBeNull();
        expect(host.querySelector('fd-notifications-dialog-list')).toBeNull();

        notificationService.notifications.set([createInvitationNotification()]);
        notificationService.notificationsLoaded.set(true);
        notificationService.notificationsLoading.set(false);
        fixture.detectChanges();

        expect(host.querySelector('.notifications-dialog__item')).not.toBeNull();
        expect(host.querySelector('.notifications-dialog__state')).toBeNull();
    });
});

describe('NotificationsDialogComponent delivery check', () => {
    it('shows the test bell and opens the profile when the user reads the notification', () => {
        const notification: NotificationItem = {
            ...createInvitationNotification(),
            type: decodeNotificationKind('TestNotification'),
            title: 'It works!',
            body: 'Food Diary notifications are connected.',
            targetUrl: '/profile',
            referenceId: 'test-notification:TestNotification:123',
        };
        const { component, fixture, notificationService, router } = setupNotificationsDialog([notification]);
        expect(requiredItem(requiredItem((component as NotificationsDialogComponentTestApi).days(), 0).items, 0).icon).toBe(
            'notifications_active',
        );
        const card = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.notifications-dialog__item');
        assert(card instanceof HTMLButtonElement);
        expect(card.textContent).toContain(notification.title);
        expect(card.querySelector('.notifications-dialog__item-icon')).toBeInstanceOf(HTMLElement);
        card.click();
        expect(notificationService.markAsRead).toHaveBeenCalledExactlyOnceWith(notification.id);
        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/profile');
    });
});

describe('NotificationsDialogComponent invitations', () => {
    it('keeps a future notification generic and follows its server target rather than its reference', () => {
        const notification: NotificationItem = {
            ...createInvitationNotification(),
            type: decodeNotificationKind('FutureNotification'),
            targetUrl: '/profile?from=notice',
            referenceId: 'inv-1',
        };
        const { component, fixture, notificationService, router } = setupNotificationsDialog([notification]);
        expect(requiredItem(requiredItem((component as NotificationsDialogComponentTestApi).days(), 0).items, 0).icon).toBe(
            'notifications',
        );
        const host = fixture.nativeElement as HTMLElement;
        host.querySelector<HTMLButtonElement>('.notifications-dialog__item')?.click();
        expect(notificationService.markAsRead).toHaveBeenCalledWith('n1');
        expect(router.navigateByUrl).toHaveBeenCalledWith('/profile?from=notice');
    });

    it('renders a highlighted dietologist invitation card', () => {
        const { component, fixture } = setupNotificationsDialog([createInvitationNotification()]);

        const host = fixture.nativeElement as HTMLElement;
        const card = host.querySelector('.notifications-dialog__item[data-tone="teal"]');
        expect(card).toBeTruthy();
        expect(card?.getAttribute('aria-label')).toContain('NOTIFICATIONS.UNREAD');
        expect(requiredItem(requiredItem((component as NotificationsDialogComponentTestApi).days(), 0).items, 0).icon).toBe(
            'medical_information',
        );
    });

    it('marks unread invitation as read before navigation', async () => {
        const { dialogRef, fixture, notificationService, router } = setupNotificationsDialog([createInvitationNotification()]);

        const host = fixture.nativeElement as HTMLElement;
        const card = host.querySelector<HTMLButtonElement>('.notifications-dialog__item');
        if (card === null) {
            throw new Error('Expected notification card to exist.');
        }

        card.click();
        fixture.detectChanges();

        expect(notificationService.markAsRead).toHaveBeenCalledWith('n1');
        expect(router.navigateByUrl).toHaveBeenCalledWith('/dietologist-invitations/inv-1');
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalled();
    });
});

describe('NotificationsDialogComponent password reminders', () => {
    it('renders a highlighted password setup reminder card', () => {
        const { component, fixture } = setupNotificationsDialog([createPasswordSetupNotification()]);

        const host = fixture.nativeElement as HTMLElement;
        const card = host.querySelector('.notifications-dialog__item[data-tone="amber"]');
        expect(card).toBeTruthy();
        expect(card?.getAttribute('aria-label')).toContain('NOTIFICATIONS.UNREAD');
        expect(requiredItem(requiredItem((component as NotificationsDialogComponentTestApi).days(), 0).items, 0).icon).toBe('password');
    });
});

describe('NotificationsDialogComponent recommendations', () => {
    it('renders recommendation notification as an actionable dietologist card', () => {
        const { component, fixture } = setupNotificationsDialog([createRecommendationNotification()]);

        const host = fixture.nativeElement as HTMLElement;
        const card = host.querySelector('.notifications-dialog__item[data-tone="teal"]');
        expect(card).toBeTruthy();
        expect(card?.getAttribute('aria-label')).toContain('NOTIFICATIONS.UNREAD');
        expect(requiredItem(requiredItem((component as NotificationsDialogComponentTestApi).days(), 0).items, 0).icon).toBe(
            'medical_information',
        );
    });
});

describe('Notifications inbox bulk acknowledgment', () => {
    it('deduplicates bulk acknowledgment before redraw and permits retry after a failure', () => {
        const items = [createInvitationNotification(), createRecommendationNotification()];
        const { fixture, notificationService } = setupNotificationsDialog(items);
        const host = fixture.nativeElement as HTMLElement;
        const bulkRead = noticeButton(host, '.notifications-dialog__mark-all button');
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const firstAttempt = new Subject<void>();
        const retry = new Subject<void>();
        notificationService.markAllRead.mockReturnValueOnce(firstAttempt).mockReturnValueOnce(retry);

        expect(bulkRead.disabled).toBe(false);
        bulkRead.click();
        expect(firstAttempt.observed).toBe(true);
        expect(bulkRead.disabled).toBe(false);
        bulkRead.click();
        expect(notificationService.markAllRead).toHaveBeenCalledOnce();
        fixture.detectChanges();
        expect(bulkRead.disabled).toBe(true);
        firstAttempt.error(new Error('Read status unavailable'));
        fixture.detectChanges();
        expect(toast).toHaveBeenCalledWith('NOTIFICATIONS.MARK_ALL_READ_ERROR');
        expect(host.querySelectorAll('.notifications-dialog__item:not(.is-read)')).toHaveLength(items.length);
        expect(bulkRead.disabled).toBe(false);

        bulkRead.click();
        expect(notificationService.markAllRead).toHaveBeenCalledTimes(2);
        expect(retry.observed).toBe(true);
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-toast-item[role="alert"]')?.textContent).toContain('NOTIFICATIONS.MARK_ALL_READ_ERROR');
        expect(host.querySelector('fd-ui-dialog [role="alert"]:not([hidden])')).toBeNull();
        expect(bulkRead.disabled).toBe(true);
        notificationService.notifications.set(items.map(item => ({ ...item, isRead: true })));
        retry.next();
        retry.complete();
        fixture.detectChanges();
        expect(host.querySelectorAll('.notifications-dialog__item.is-read')).toHaveLength(items.length);
        expect(bulkRead.closest('fd-ui-button')?.hasAttribute('hidden')).toBe(true);
    });
});

describe('Notifications inbox filters and swipes', () => {
    it('deducts only unread swipes and removes staged rows from unread-only mode', () => {
        const notice: NotificationItem = { ...createInvitationNotification(), category: 'dietitian' };
        const second = createRecommendationNotification();
        const { component, notificationService } = setupNotificationsDialog([notice, second]);
        component['swipeRead']({ ...notice, isRead: true });
        expect(component['unreadCount']()).toBe(2);
        component['swipeRead'](notice);
        expect(component['unreadCount']()).toBe(1);
        expect(
            component['days']()
                .flatMap(day => day.items)
                .find(row => row.notification.id === notice.id)?.notification.isRead,
        ).toBe(true);
        notificationService.unreadByCategory.set({ dietitian: 2 });
        component['selectSection']('dietitian');
        expect(component['selectedSection']()?.unreadCount).toBe(1);
        component['setUnreadOnly'](true);
        expect(notificationService.setFeedFilter).toHaveBeenLastCalledWith({ category: 'dietitian', unreadOnly: true });
        expect(component['days']().flatMap(day => day.items.map(row => row.notification.id))).toEqual([second.id]);
        component['loadMore']();
        expect(notificationService.loadMore).toHaveBeenCalledOnce();
        component['swipeRead'](second);
        component['selectSection'](null);
        expect(component['unreadCount']()).toBe(0);
        expect(component['days']()).toEqual([]);
    });

    it('marks one row without navigating away from its current section', () => {
        const notice = createInvitationNotification();
        const { component, notificationService, router } = setupNotificationsDialog([notice]);
        component['markAsRead'](notice);
        expect(notificationService.markAsRead).toHaveBeenCalledExactlyOnceWith(notice.id);
        expect(router.navigateByUrl).not.toHaveBeenCalled();
    });
});

function taskDueAt(due: Date): ClientTask {
    return {
        id: entityId<'client-task'>('t1'),
        title: 'Walk',
        clientUserId: entityId<'user'>('client'),
        dietologistUserId: entityId<'user'>('dietitian'),
        dietologistFirstName: 'Anna',
        status: 'Open',
        isOverdue: false,
        createdAtUtc: utcInstant(new Date().toISOString()),
        dueAtUtc: utcInstant(due.toISOString()),
        statusChangedAtUtc: null,
        details: null,
    };
}

describe('Notifications inbox deadline refresh', () => {
    it('skips opening a pending task and ignores a read row in an older lookup result', () => {
        const task = taskDueAt(new Date(Date.now() + MS_PER_MINUTE));
        const notice = {
            ...createInvitationNotification(),
            type: decodeNotificationKind('NewClientTask'),
            targetUrl: '/recommendations?taskId=t1',
        };
        const { component, fixture, notificationService, router } = setupNotificationsDialog([notice], task);
        const lookup = new Subject<string[]>();
        notificationService.hasMore.set(true);
        notificationService.unreadByCategory.set({ dietitian: 2 });
        notificationService.unreadTaskNotifications.mockReturnValue(lookup);
        fixture.detectChanges();
        component['openTask']();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        notificationService.notifications.set([{ ...notice, isRead: true }]);
        lookup.next([notice.id, 'earlier']);
        fixture.detectChanges();
        component['openTask']();
        expect(notificationService.markAsRead).toHaveBeenCalledExactlyOnceWith('earlier');
        expect(router.navigateByUrl).toHaveBeenCalledWith(notice.targetUrl);
    });
    it('applies tomorrow, section and read filters, then removes a task after its deadline', () => {
        vi.useFakeTimers();
        try {
            vi.setSystemTime(new Date('2026-10-12T23:59:30'));
            const task = taskDueAt(new Date(Date.now() + MS_PER_MINUTE));
            const { component, fixture, notificationService } = setupNotificationsDialog([], task);
            notificationService.hasMore.set(true);
            fixture.detectChanges();
            expect(component['featuredTask']()?.deadline).toBe('NOTIFICATIONS.DUE_TOMORROW');
            expect(component['featuredTask']()?.subtitle).toBe('NOTIFICATIONS.TASK_BY');
            component['selectSection']('other');
            expect(component['featuredTask']()).toBeNull();
            component['selectSection']('dietitian');
            component['setUnreadOnly'](true);
            expect(component['featuredTask']()).toBeNull();
            component['setUnreadOnly'](false);
            expect(component['featuredTask']()?.deadline).toBe('NOTIFICATIONS.DUE_TOMORROW');
            vi.advanceTimersByTime(MS_PER_MINUTE * 2);
            fixture.detectChanges();
            expect(component['featuredTask']()).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });
});

describe('Notifications inbox task failures', () => {
    it('keeps rows available after the next task request fails and retries on the next revision', () => {
        const task = taskDueAt(new Date(Date.now() + MS_PER_MINUTE));
        const { component, fixture, notificationService } = setupNotificationsDialog([createInvitationNotification()], task);
        const lookup = vi.mocked(TestBed.inject(NEXT_NOTIFICATION_TASK));
        lookup.mockReturnValueOnce(throwError(() => new Error('offline')));
        notificationService.notificationsChangedVersion.set(1);
        fixture.detectChanges();
        expect(component['featuredTask']()).toBeNull();
        expect(component['days']()).toHaveLength(1);
        notificationService.notificationsChangedVersion.set(2);
        fixture.detectChanges();
        expect(component['featuredTask']()?.title).toBe(task.title);
    });
    it('still navigates and acknowledges visible reminders if lookup for earlier pages fails', () => {
        const task = taskDueAt(new Date(Date.now() + MS_PER_MINUTE));
        const notice = {
            ...createInvitationNotification(),
            type: decodeNotificationKind('NewClientTask'),
            targetUrl: '/recommendations?taskId=t1',
        };
        const { component, fixture, notificationService, router } = setupNotificationsDialog([notice], task);
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        notificationService.hasMore.set(true);
        notificationService.unreadByCategory.set({ dietitian: 2 });
        notificationService.unreadTaskNotifications.mockReturnValue(throwError(() => new Error('offline')));
        fixture.detectChanges();
        notificationService.notificationsChangedVersion.set(1);
        fixture.detectChanges();
        expect(notificationService.unreadTaskNotifications).toHaveBeenCalledTimes(2);
        component['openTask']();
        expect(toast).toHaveBeenCalledWith('NOTIFICATIONS.MARK_READ_ERROR');
        expect(notificationService.markAsRead).toHaveBeenCalledExactlyOnceWith(notice.id);
        expect(router.navigateByUrl).toHaveBeenCalledWith(notice.targetUrl);
    });
});

describe('Notifications inbox task and snapshot', () => {
    it('acknowledges both the visible reminder and a linked notice beyond page one', () => {
        const task: ClientTask = {
            title: 'Add a photo',
            id: entityId<'client-task'>('t1'),
            clientUserId: entityId<'user'>('client'),
            dietologistUserId: entityId<'user'>('dietitian'),
            status: 'Open',
            isOverdue: false,
            createdAtUtc: utcInstant(new Date().toISOString()),
            dueAtUtc: utcInstant(new Date(Date.now() + MS_PER_MINUTE).toISOString()),
            statusChangedAtUtc: null,
            details: null,
        };
        const notice = {
            ...createRecommendationNotification(),
            type: decodeNotificationKind('ClientTaskDueSoon'),
            targetUrl: '/recommendations?taskId=t1',
        };
        const { fixture, notificationService, router } = setupNotificationsDialog([notice], task);
        notificationService.hasMore.set(true);
        notificationService.unreadByCategory.set({ dietitian: 2 });
        notificationService.unreadTaskNotifications.mockReturnValue(of([notice.id, 'out-of-view']));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        noticeButton(host, '.notifications-dialog__feature button').click();
        expect(notificationService.markAsRead.mock.calls).toEqual([[notice.id], ['out-of-view']]);
        expect(router.navigateByUrl).toHaveBeenCalledWith(notice.targetUrl);
    });

    it('shows one active task without repeating its notice, and keeps it after read', () => {
        const task: ClientTask = {
            title: 'Add a photo',
            id: entityId<'client-task'>('t1'),
            clientUserId: entityId<'user'>('client'),
            dietologistUserId: entityId<'user'>('dietitian'),
            status: 'Open',
            isOverdue: false,
            createdAtUtc: utcInstant(new Date().toISOString()),
            dueAtUtc: utcInstant(new Date(Date.now() + MS_PER_MINUTE).toISOString()),
            statusChangedAtUtc: null,
            details: null,
        };
        const notification = {
            ...createRecommendationNotification(),
            type: decodeNotificationKind('NewClientTask'),
            targetUrl: '/recommendations?taskId=t1',
        };
        const { fixture, notificationService, router } = setupNotificationsDialog([notification], task);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.notifications-dialog__feature')?.textContent).toContain(task.title);
        expect(host.querySelector('.notifications-dialog__item')).toBeNull();
        notificationService.notifications.set([{ ...notification, isRead: true }]);
        fixture.detectChanges();
        noticeButton(host, '.notifications-dialog__feature button').click();
        expect(router.navigateByUrl).toHaveBeenCalledWith(notification.targetUrl);
        expect(notificationService.markAsRead).not.toHaveBeenCalled();
    });
    it('reloads a stale bulk snapshot without automatically repeating the write', () => {
        const { fixture, notificationService } = setupNotificationsDialog([createRecommendationNotification()]);
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const pending = new Subject<void>();
        notificationService.markAllRead.mockReturnValueOnce(pending);
        noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__mark-all button').click();
        pending.error(new HttpErrorResponse({ status: HttpStatusCode.Conflict }));
        expect(toast).toHaveBeenCalledWith('NOTIFICATIONS.FEED_CHANGED');
        expect(notificationService.refreshNotifications).toHaveBeenCalledWith({ supersedePending: true });
        expect(notificationService.markAllRead).toHaveBeenCalledOnce();
    });
});

describe('Notifications inbox row actions', () => {
    it('lets the profile scroll to notification settings without resetting the viewport', () => {
        const { fixture, router } = setupNotificationsDialog([]);
        noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__header fd-ui-button[icon="settings"] button').click();
        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/profile?section=notifications', { scroll: 'manual' });
    });

    it.each([null, '  '])('acknowledges a notice without navigating when its destination is %s', targetUrl => {
        const notice = { ...createRecommendationNotification(), targetUrl };
        const { fixture, dialogRef, notificationService, router } = setupNotificationsDialog([notice]);
        const host = fixture.nativeElement as HTMLElement;
        const row = noticeButton(host, '.notifications-dialog__item');
        row.click();
        expect(notificationService.markAsRead).toHaveBeenCalledExactlyOnceWith(notice.id);

        notificationService.notifications.set([{ ...notice, isRead: true }]);
        fixture.detectChanges();
        expect(row.classList.contains('is-read')).toBe(true);
        row.click();
        expect(notificationService.markAsRead).toHaveBeenCalledOnce();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();
    });

    it('opens the chosen destination after the read acknowledgment fails', async () => {
        const notice = createRecommendationNotification();
        const { fixture, dialogRef, notificationService, router } = setupNotificationsDialog([notice]);
        const pending = new Subject<void>();
        const toast = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        notificationService.markAsRead.mockReturnValueOnce(pending);
        noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item').click();
        expect(notificationService.markAsRead).toHaveBeenCalledExactlyOnceWith(notice.id);
        expect(router.navigateByUrl).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();

        pending.error(new Error('Read acknowledgment unavailable'));
        expect(toast).toHaveBeenCalledWith('NOTIFICATIONS.MARK_READ_ERROR');
        expect(notificationService.notifications()[0]?.isRead).toBe(false);
        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(notice.targetUrl);
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalledOnce();
    });

    it('opens the destination of an already-read notification immediately', async () => {
        const notice = { ...createPasswordSetupNotification(), isRead: true };
        const { fixture, dialogRef, notificationService, router } = setupNotificationsDialog([notice]);
        noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item').click();

        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(notice.targetUrl);
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalledOnce();
        expect(notificationService.markAsRead).not.toHaveBeenCalled();
    });
    it('holds the dialog history entry until an editor redirect settles', async () => {
        const notice = { ...createRecommendationNotification(), isRead: true };
        const { fixture, dialogRef, router } = setupNotificationsDialog([notice]);
        const navigation = new Subject<boolean>();
        router.navigateByUrl.mockReturnValueOnce(firstValueFrom(navigation));
        noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item').click();
        await fixture.whenStable();
        expect(dialogRef.close).not.toHaveBeenCalled();
        navigation.next(true);
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalledOnce();
    });

    it('cancels a pending read acknowledgment if the user dismisses the inbox', () => {
        const { fixture, notificationService, router } = setupNotificationsDialog([createInvitationNotification()]);
        const pending = new Subject<void>();
        notificationService.markAsRead.mockReturnValueOnce(pending);
        noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item').click();
        expect(pending.observed).toBe(true);
        fixture.destroy();
        expect(pending.observed).toBe(false);
        pending.next();
        pending.complete();
        expect(router.navigateByUrl).not.toHaveBeenCalled();
    });
});

describe('Notifications inbox destination ownership', () => {
    it('does not close an already dismissed inbox when navigation finishes', async () => {
        const { fixture, component, dialogRef, router } = setupNotificationsDialog([]);
        const navigation = new Subject<boolean>();
        const pending = firstValueFrom(navigation);
        router.navigateByUrl.mockReturnValueOnce(pending);
        component['openSettings']();
        fixture.destroy();
        navigation.next(true);
        await pending;
        expect(router.navigateByUrl).toHaveBeenCalledOnce();
        expect(dialogRef.close).not.toHaveBeenCalled();
    });
    it.each(['success', 'failure'] as const)('ignores the former destination when its acknowledgement ends in %s', async outcome => {
        const older = createInvitationNotification();
        const newer = createRecommendationNotification();
        const { fixture, dialogRef, notificationService, router } = setupNotificationsDialog([older, newer]);
        const oldAcknowledgement = new Subject<void>();
        const newAcknowledgement = new Subject<void>();
        notificationService.markAsRead.mockReturnValueOnce(oldAcknowledgement).mockReturnValueOnce(newAcknowledgement);
        const host = fixture.nativeElement as HTMLElement;

        noticeButton(host, `.notifications-dialog__item[aria-label^="${older.title}"]`).click();
        noticeButton(host, `.notifications-dialog__item[aria-label^="${newer.title}"]`).click();
        expect(notificationService.markAsRead.mock.calls).toEqual([[older.id], [newer.id]]);
        expect(router.navigateByUrl).not.toHaveBeenCalled();

        if (outcome === 'success') {
            oldAcknowledgement.next();
            oldAcknowledgement.complete();
        } else {
            oldAcknowledgement.error(new Error('Earlier read request failed'));
        }

        expect(router.navigateByUrl).not.toHaveBeenCalled();
        expect(dialogRef.close).not.toHaveBeenCalled();

        newAcknowledgement.next();
        newAcknowledgement.complete();
        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(newer.targetUrl);
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalledOnce();
    });

    it('preserves a pending destination when the next action only marks a targetless row read', async () => {
        const destination = createInvitationNotification();
        const notice = { ...createRecommendationNotification(), targetUrl: null };
        const { fixture, dialogRef, notificationService, router } = setupNotificationsDialog([destination, notice]);
        const pending = new Subject<void>();
        notificationService.markAsRead.mockReturnValueOnce(pending);
        const host = fixture.nativeElement as HTMLElement;

        noticeButton(host, `.notifications-dialog__item[aria-label^="${destination.title}"]`).click();
        noticeButton(host, `.notifications-dialog__item[aria-label^="${notice.title}"]`).click();
        expect(notificationService.markAsRead.mock.calls).toEqual([[destination.id], [notice.id]]);
        expect(router.navigateByUrl).not.toHaveBeenCalled();

        pending.next();
        pending.complete();
        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(destination.targetUrl);
        await fixture.whenStable();
        expect(dialogRef.close).toHaveBeenCalledOnce();
    });
});

describe('Notifications inbox locale', () => {
    it('reformats a retained row when the language changes without loading the inbox again', async () => {
        const entry = {
            ...createRecommendationNotification(),
            title: '  New recommendation  ',
            body: '  Review the new suggestion.  ',
            createdAtUtc: utcInstant('2026-04-15T12:30:00Z'),
        };
        const { fixture, notificationService } = setupNotificationsDialog([entry]);
        const translate = TestBed.inject(TranslateService);
        const originalRow = noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item');
        await firstValueFrom(translate.use('en'));
        fixture.detectChanges();
        const date = originalRow.querySelector('.notifications-dialog__item-date');
        const originalDate = date?.textContent.trim();
        expect(originalDate).toBe(formatNoticeTimestamp(entry.createdAtUtc, 'en-US'));
        expect(originalRow.getAttribute('aria-label')).toContain('New recommendation. Review the new suggestion.');

        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(date?.textContent.trim()).toBe(formatNoticeTimestamp(entry.createdAtUtc, 'ru-RU'));
        expect(date?.textContent.trim()).not.toBe(originalDate);
        expect(noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item')).toBe(originalRow);
        expect(notificationService.ensureNotificationsLoaded).toHaveBeenCalledOnce();
    });

    it('retains the notification when a stored timestamp cannot be formatted', () => {
        const notice = { ...createPasswordSetupNotification(), createdAtUtc: utcInstant('timestamp unavailable') };
        const { fixture, router } = setupNotificationsDialog([notice]);
        const row = noticeButton(fixture.nativeElement as HTMLElement, '.notifications-dialog__item');
        expect(row.querySelector('.notifications-dialog__item-date')?.textContent.trim()).toBe(notice.createdAtUtc);
        row.click();
        expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith(notice.targetUrl);
    });
});

function noticeButton(root: HTMLElement, selector: string): HTMLButtonElement {
    const button = root.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected the inbox control ${selector}`);
    }
    return button;
}

function formatNoticeTimestamp(value: string, locale: string): string {
    return new Intl.DateTimeFormat(locale, {
        hour: '2-digit',
        minute: '2-digit',
    }).format(new Date(value));
}

function createInvitationNotification(): NotificationItem {
    return {
        id: entityId<'notification'>('n1'),
        type: decodeNotificationKind('DietologistInvitationReceived'),
        title: 'Dietologist invitation',
        body: 'Client invited you',
        targetUrl: '/dietologist-invitations/inv-1',
        referenceId: 'inv-1',
        isRead: false,
        createdAtUtc: utcInstant('2026-04-15T00:00:00Z'),
    };
}

function createPasswordSetupNotification(): NotificationItem {
    return {
        id: entityId<'notification'>('n2'),
        type: decodeNotificationKind('PasswordSetupSuggested'),
        title: 'Add a backup password',
        body: 'Set a password to keep a backup sign-in method besides Google.',
        targetUrl: '/profile?intent=set-password',
        referenceId: 'password-setup:user-1',
        isRead: false,
        createdAtUtc: utcInstant('2026-04-15T00:00:00Z'),
    };
}

function createRecommendationNotification(): NotificationItem {
    return {
        id: entityId<'notification'>('n3'),
        type: decodeNotificationKind('NewRecommendation'),
        title: 'New recommendation',
        body: null,
        targetUrl: '/recommendations?recommendationId=rec-1',
        referenceId: 'rec-1',
        isRead: false,
        createdAtUtc: utcInstant('2026-04-15T00:00:00Z'),
    };
}
