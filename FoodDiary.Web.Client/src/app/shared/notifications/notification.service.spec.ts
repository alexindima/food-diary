import { type HttpRequest, HttpStatusCode, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { environment } from '../../../environments/environment';
import { waitForAsyncTasksAsync } from '../../../testing/async-testing';
import { requiredItem } from '../../../testing/required-item';
import { SKIP_GLOBAL_LOADING } from '../../constants/global-loading-context.tokens';
import { SKIP_AUTH } from '../../constants/http-context.tokens';
import { authInterceptor } from '../../interceptor/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { BrowserSessionStateService } from '../auth/browser-session-state.service';
import { SessionEventsService } from '../auth/session-events.service';
import type { NotificationItem } from '../models/notification.data';
import { decodeNotificationKind } from '../models/notification-kind';
import { utcInstant } from '../models/semantics/date-value';
import { entityId } from '../models/semantics/entity-id';
import { NotificationService } from './notification.service';

const UNREAD_COUNT_INITIAL = 4;
const UNREAD_COUNT_CONCURRENT = 7;
const UNREAD_COUNT_LOADED = 3;
const UNREAD_COUNT_FORCED = 5;
const UNREAD_COUNT_ALREADY_READ = 3;

const baseUrl = environment.apiUrls.auth.replace('/auth', '/notifications');
const badgeUrl = `${baseUrl}/unread-count?badgeOnly=true`;

let service: NotificationService;
let sessionEvents: SessionEventsService;
let httpMock: HttpTestingController;
let authService: {
    isAuthenticated: ReturnType<typeof vi.fn>;
    getUserId: ReturnType<typeof vi.fn>;
    isImpersonating: ReturnType<typeof vi.fn>;
    getToken: ReturnType<typeof vi.fn>;
    refreshSession: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    authService = {
        isAuthenticated: vi.fn(() => true),
        getUserId: vi.fn(() => 'user-a'),
        isImpersonating: vi.fn(() => false),
        getToken: vi.fn(() => null),
        refreshSession: vi.fn(() => of(true)),
    };

    TestBed.configureTestingModule({
        providers: [NotificationService, provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: authService }],
    });

    service = TestBed.inject(NotificationService);
    sessionEvents = TestBed.inject(SessionEventsService);
    httpMock = TestBed.inject(HttpTestingController);
});

afterEach(() => {
    httpMock.verify();
});

describe('NotificationService push read synchronization', () => {
    const id = entityId<'notification'>('11111111-1111-1111-1111-111111111111');
    const expectedRefreshes = 3;

    it('queries bounded read status through the SDK and normalizes IDs', () => {
        const next = vi.fn();
        service.getReadNotificationIds([id]).subscribe(next);
        const request = httpMock.expectOne(`${baseUrl}/read-status`);
        expect(request.request.method).toBe('POST');
        expect(request.request.body).toEqual({ notificationIds: [id] });
        expect(request.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        request.flush({ readIds: [id.toUpperCase()] });
        expect(next).toHaveBeenCalledExactlyOnceWith([id]);
    });

    it('rejects incomplete status responses instead of inferring reads', () => {
        const error = vi.fn();
        service.getReadNotificationIds([id]).subscribe({ error });
        httpMock.expectOne(`${baseUrl}/read-status`).flush({});
        expect(error).toHaveBeenCalledOnce();
    });

    it('signals only successfully persisted local reads', () => {
        const changed = vi.fn();
        service.readStateChanged$.subscribe(changed);
        service.markAsRead(id).subscribe();
        expect(changed).not.toHaveBeenCalled();
        httpMock.expectOne(`${baseUrl}/${id}/read`).flush(null);
        expect(changed).toHaveBeenCalledOnce();
        service.markAllRead().subscribe({ error: () => {} });
        httpMock.expectOne(`${baseUrl}/read-all`).flush(null, { status: 500, statusText: 'offline' });
        expect(changed).toHaveBeenCalledOnce();
        service.markAllRead().subscribe();
        httpMock.expectOne(`${baseUrl}/read-all`).flush(null);
        expect(changed).toHaveBeenCalledTimes(2);
    });

    it('signals reconciliation even when the remote unread count has not changed', () => {
        const changed = vi.fn();
        service.readStateChanged$.subscribe(changed);
        service.updateCount(1);
        service.updateCount(1);
        service.fetchUnreadCount({ force: true });
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: 1 });
        expect(changed).toHaveBeenCalledTimes(expectedRefreshes);
    });

    it('ignores an old account count that arrives before the session change event', () => {
        service.fetchUnreadCount();
        TestBed.tick();
        const previous = httpMock.expectOne(badgeUrl);
        authService.getUserId.mockReturnValue('user-b');
        previous.flush({ count: UNREAD_COUNT_INITIAL });

        expect(service.unreadCount()).toBe(0);
        sessionEvents.notifyAuthenticated();
        service.fetchUnreadCount();
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: UNREAD_COUNT_FORCED });
        expect(service.unreadCount()).toBe(UNREAD_COUNT_FORCED);
    });
});

describe('NotificationService loading', () => {
    it('should load notifications only once via ensureNotificationsLoaded', () => {
        service.ensureNotificationsLoaded();
        service.ensureNotificationsLoaded();
        TestBed.tick();

        const req = httpMock.expectOne(`${baseUrl}/overview`);
        expect(req.request.method).toBe('GET');
        expect(req.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        req.flush({
            items: [
                {
                    id: 'n1',
                    type: 'info',
                    title: 'Title',
                    body: null,
                    targetUrl: null,
                    referenceId: null,
                    isRead: false,
                    createdAtUtc: '2026-01-01T00:00:00Z',
                },
            ],
            unreadCount: UNREAD_COUNT_INITIAL,
        });

        expect(service.notificationsLoaded()).toBe(true);
        expect(service.unreadCount()).toBe(UNREAD_COUNT_INITIAL);
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        expect(service.notifications()).toHaveLength(1);
    });

    it('preserves a newer realtime count while applying an in-flight feed', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const pending = httpMock.expectOne(`${baseUrl}/overview`);
        service.updateCount(UNREAD_COUNT_FORCED);
        pending.flush({ items: [], unreadCount: 0 });

        expect(service.unreadCount()).toBe(UNREAD_COUNT_FORCED);
        expect(service.notificationsLoaded()).toBe(true);
    });

    it('should update unread count when fetchUnreadCount succeeds', () => {
        service.fetchUnreadCount();
        TestBed.tick();

        const req = httpMock.expectOne(badgeUrl);
        expect(req.request.method).toBe('GET');
        expect(req.request.context.get(SKIP_GLOBAL_LOADING)).toBe(true);
        req.flush({ count: UNREAD_COUNT_INITIAL });

        expect(service.unreadCount()).toBe(UNREAD_COUNT_INITIAL);
    });

    it('should coalesce concurrent unread count requests', () => {
        service.fetchUnreadCount();
        service.fetchUnreadCount();
        service.fetchUnreadCount();
        TestBed.tick();

        const requests = httpMock.match(badgeUrl);
        expect(requests).toHaveLength(1);

        requiredItem(requests, 0).flush({ count: UNREAD_COUNT_CONCURRENT });

        expect(service.unreadCount()).toBe(UNREAD_COUNT_CONCURRENT);
    });

    it('should not refetch unread count after it has been loaded', () => {
        service.fetchUnreadCount();
        TestBed.tick();

        const req = httpMock.expectOne(badgeUrl);
        req.flush({ count: UNREAD_COUNT_LOADED });

        service.fetchUnreadCount();
        TestBed.tick();

        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        expect(service.unreadCount()).toBe(UNREAD_COUNT_LOADED);
    });

    it('should refetch unread count when forced', async () => {
        service.fetchUnreadCount();
        TestBed.tick();

        const firstReq = httpMock.expectOne(badgeUrl);
        firstReq.flush({ count: UNREAD_COUNT_LOADED });
        await waitForAsyncTasksAsync();

        service.fetchUnreadCount({ force: true });
        TestBed.tick();

        const secondReq = httpMock.expectOne(badgeUrl);
        secondReq.flush({ count: UNREAD_COUNT_FORCED });

        expect(service.unreadCount()).toBe(UNREAD_COUNT_FORCED);
    });
});

const firstNotice = { ...notificationForSession('First'), type: 'MealReminder', category: 'diary' };
const firstOverview = {
    items: [firstNotice],
    unreadCount: 2,
    unreadByCategory: { diary: 1, other: 1 },
    nextCursor: 'page-2',
    version: 'v1',
    snapshot: 's1',
};
describe('Notification inbox pages', () => {
    it('looks up unread ids for the selected task, including notifications outside the current page', async () => {
        const pending = firstValueFrom(service.unreadTaskNotifications(entityId<'client-task'>('task-id')));
        httpMock.expectOne(`${baseUrl}/tasks/task-id/unread`).flush(['first', 'older']);
        expect(await pending).toEqual(['first', 'older']);
    });

    it.each(['continuation', 'refresh'])('restarts a %s when the server advances a feed snapshot between pages', async phase => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        expect(service.canMarkAll()).toBe(false);
        httpMock.expectOne(`${baseUrl}/overview`).flush(firstOverview);
        expect(service.canMarkAll()).toBe(true);
        const next = (): ReturnType<typeof httpMock.expectOne> => httpMock.expectOne(req => req.params.get('cursor') === 'page-2');
        service.loadMore();
        TestBed.tick();
        if (phase === 'refresh') {
            next().flush({ ...firstOverview, items: [{ ...firstNotice, id: 'old' }], nextCursor: null });
            service.refreshNotifications();
            TestBed.tick();
            httpMock.expectOne(`${baseUrl}/overview`).flush({ ...firstOverview, snapshot: 's2', version: 'v2' });
        }
        const latest = { ...firstOverview, snapshot: 's3', version: 'v3', nextCursor: null };
        next().flush({ ...latest, items: [{ ...firstNotice, id: 'discarded' }] });
        await waitForAsyncTasksAsync();
        TestBed.tick();
        expect(service.notifications().map(item => item.id)).not.toContain('discarded');
        httpMock.expectOne(`${baseUrl}/overview`).flush({ ...latest, items: [{ ...firstNotice, id: 'latest' }] });
        expect(service.notifications().map(item => item.id)).toEqual(['latest']);
    });

    it('preserves other section counts when an older server omits a category total', () => {
        const filter = { category: 'diary', unreadOnly: false } as const;
        service.setFeedFilter(filter);
        TestBed.tick();
        const page = { ...firstOverview, unreadByCategory: { other: 1 }, nextCursor: null };
        httpMock.expectOne(request => request.params.get('category') === 'diary').flush(page);
        service.setFeedFilter({ ...filter });
        TestBed.tick();
        httpMock.expectNone(request => request.url.endsWith('/overview'));
        service.markAsRead(firstNotice.id).subscribe();
        httpMock.expectOne(request => request.method === 'PUT').flush(null);
        expect(service.unreadByCategory()).toEqual({ diary: 0, other: 1 });
        service.refreshNotifications();
        TestBed.tick();
        httpMock.expectOne(request => request.url.endsWith('/overview')).flush({ ...page, snapshot: 's2', version: 'v2' });
        service.markAllRead().subscribe();
        httpMock.expectOne(request => request.method === 'PUT').flush(null);
        expect(service.unreadByCategory()).toEqual({ diary: 0, other: 1 });
        expect(service.unreadCount()).toBe(page.unreadCount);
        TestBed.tick();
        httpMock.expectOne(request => request.url.endsWith('/overview')).flush({ ...page, items: [], unreadCount: 1 });
    });
});

describe('Notification inbox page recovery', () => {
    it('retries the failed continuation and retains the same depth after bulk and remote reads', async () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush(firstOverview);
        const next = (): ReturnType<typeof httpMock.expectOne> => httpMock.expectOne(req => req.params.get('cursor') === 'page-2');
        service.loadMore();
        TestBed.tick();
        next().flush({}, { status: 503, statusText: 'Unavailable' });
        await waitForAsyncTasksAsync();
        TestBed.tick();
        expect(service.hasNotificationsLoadError()).toBe(true);
        service.refreshNotifications({ retry: true });
        TestBed.tick();
        const older = { ...firstNotice, id: 'older', category: 'other' };
        next().flush({ ...firstOverview, items: [older], nextCursor: null });
        service.refreshNotifications();
        TestBed.tick();
        const partial = { ...firstOverview, version: 'v2', unreadCount: 1, unreadByCategory: { diary: 1, other: 0 } };
        httpMock.expectOne(`${baseUrl}/overview`).flush(partial);
        expect(service.notifications()).toHaveLength(2);
        next().flush({ ...partial, items: [{ ...older, isRead: true }], nextCursor: null });
        expect(service.notifications().map(item => item.isRead)).toEqual([false, true]);
        service.markAllRead().subscribe();
        httpMock.expectOne(req => req.method === 'PUT').flush(null);
        TestBed.tick();
        httpMock
            .expectOne(`${baseUrl}/overview`)
            .flush({ ...firstOverview, version: 'v3', unreadCount: 0, items: [{ ...firstNotice, isRead: true }] });
        expect(service.notifications().map(item => [item.id, item.isRead])).toEqual([
            [firstNotice.id, true],
            ['older', true],
        ]);
        expect(service.hasMore()).toBe(false);
    });

    it('tracks a separate lightweight badge revision without treating opening the feed as an arrival', async () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush(firstOverview);
        service.releaseNotifications();
        for (const version of ['badge.2.1', 'badge.2.1', 'badge.2.2']) {
            service.fetchUnreadCount({ force: true });
            TestBed.tick();
            httpMock.expectOne(req => req.params.get('badgeOnly') === 'true').flush({ count: 2, version });
            await waitForAsyncTasksAsync();
        }
        expect(service.notificationsChangedVersion()).toBe(1);
    });
});
describe('Notification inbox selection updates', () => {
    it.each([true, false])('reconciles a remote read when another section receives a new item (unreadOnly=%s)', unreadOnly => {
        service.setFeedFilter({ category: 'diary', unreadOnly });
        TestBed.tick();
        const scopedPage = (): ReturnType<typeof httpMock.expectOne> => httpMock.expectOne(req => req.params.get('category') === 'diary');
        const initial = { ...firstOverview, nextCursor: null };
        scopedPage().flush(initial);
        service.refreshNotifications();
        TestBed.tick();
        scopedPage().flush({
            ...initial,
            items: unreadOnly ? [] : [{ ...firstNotice, isRead: true }],
            version: 'v2',
            unreadByCategory: { diary: 0, other: 2 },
        });
        expect(service.unreadCount()).toBe(2);
        expect(service.unreadByCategory().diary).toBe(0);
        expect(service.notifications().map(item => item.isRead)).toEqual(unreadOnly ? [] : [true]);
    });

    it('clears the unread continuation after a bulk read across multiple pages', () => {
        service.setFeedFilter({ category: null, unreadOnly: true });
        TestBed.tick();
        httpMock.expectOne(req => req.params.get('unreadOnly') === 'true').flush(firstOverview);
        expect(service.hasMore()).toBe(true);
        service.markAllRead().subscribe();
        httpMock.expectOne(req => req.method === 'PUT').flush(null);
        TestBed.tick();
        httpMock
            .expectOne(req => req.params.get('unreadOnly') === 'true')
            .flush({
                ...firstOverview,
                items: [],
                unreadCount: 0,
                unreadByCategory: {},
                nextCursor: null,
                version: 'v2',
            });
        expect(service.notifications()).toEqual([]);
        expect(service.hasMore()).toBe(false);
        service.loadMore();
        TestBed.tick();
        httpMock.expectNone(req => req.params.has('cursor'));
    });

    it('refills an exhausted unread page after the last visible row is read', () => {
        service.setFeedFilter({ category: null, unreadOnly: true });
        TestBed.tick();
        httpMock.expectOne(req => req.params.get('unreadOnly') === 'true').flush(firstOverview);
        service.markAsRead(firstNotice.id).subscribe();
        httpMock.expectOne(req => req.method === 'PUT').flush(null);
        TestBed.tick();
        httpMock
            .expectOne(req => req.params.get('unreadOnly') === 'true')
            .flush({
                ...firstOverview,
                items: [{ ...firstNotice, id: 'older', category: 'other' }],
                unreadCount: 1,
                unreadByCategory: { diary: 0, other: 1 },
                nextCursor: null,
                version: 'v2',
            });
        expect(service.notifications().map(item => item.id)).toEqual(['older']);
        expect(service.hasMore()).toBe(false);
    });
});

describe('Notification inbox selection', () => {
    it('pages the active selection, coalesces clicks and never appends a stale filter', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush(firstOverview);
        service.loadMore();
        service.loadMore();
        TestBed.tick();
        const pending = httpMock.expectOne(request => request.params.get('cursor') === 'page-2');
        service.setFeedFilter({ category: 'diary', unreadOnly: true });
        TestBed.tick();
        expect(pending.cancelled).toBe(true);
        const scoped = httpMock.expectOne(
            request => request.params.get('category') === 'diary' && request.params.get('unreadOnly') === 'true',
        );
        expect(scoped.request.params.has('cursor')).toBe(false);
        scoped.flush({ ...firstOverview, items: [{ ...firstNotice, id: 'old' }] });
        service.loadMore();
        TestBed.tick();
        httpMock
            .expectOne(request => request.params.get('cursor') === 'page-2' && request.params.get('category') === 'diary')
            .flush({
                ...firstOverview,
                items: [firstNotice],
                nextCursor: null,
            });
        expect(service.notifications().map(row => row.id)).toEqual(['old', firstNotice.id]);
        expect(service.hasMore()).toBe(false);
        service.refreshNotifications();
        TestBed.tick();
        httpMock.expectOne(request => request.params.get('category') === 'diary').flush(firstOverview);
        expect(service.notifications().map(row => row.id)).toEqual(['old', firstNotice.id]);
        expect(service.hasMore()).toBe(false);
    });
    it('sends the exact snapshot and category, preserving other unread notifications', () => {
        service.setFeedFilter({ category: 'diary', unreadOnly: true });
        TestBed.tick();
        httpMock.expectOne(request => request.url.endsWith('/overview')).flush(firstOverview);
        service.markAllRead().subscribe();
        const mark = httpMock.expectOne(request => request.url.endsWith('/read-all'));
        expect(mark.request.params.get('category')).toBe('diary');
        expect(mark.request.params.get('snapshot')).toBe('s1');
        mark.flush(null);
        expect(service.unreadCount()).toBe(1);
        expect(service.unreadByCategory()).toEqual({ diary: 0, other: 1 });
        expect(service.notifications()).toHaveLength(0);
        TestBed.tick();
        httpMock
            .expectOne(request => request.params.get('category') === 'diary')
            .flush({
                ...firstOverview,
                items: [],
                version: 'v2',
                unreadByCategory: { diary: 0, other: 1 },
                unreadCount: 1,
                nextCursor: null,
            });
        expect(service.hasMore()).toBe(false);
    });
});

describe('Notification inbox lifecycle', () => {
    it('retains the page cursor after a successful single read', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush(firstOverview);
        service.markAsRead(firstNotice.id).subscribe();
        httpMock.expectOne(request => request.method === 'PUT').flush(null);
        service.loadMore();
        TestBed.tick();
        httpMock
            .expectOne(request => request.params.get('cursor') === 'page-2')
            .flush({
                ...firstOverview,
                items: [{ ...firstNotice, id: 'older' }],
                version: 'v2',
                unreadCount: 1,
                nextCursor: null,
            });
        expect(service.notifications().map(row => [row.id, row.isRead])).toEqual([
            [firstNotice.id, true],
            ['older', false],
        ]);
    });
    it('uses only the badge endpoint on a closed inbox and detects changes at the same count', () => {
        service.fetchUnreadCount();
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: 2, version: 'badge.2.1' });
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush(firstOverview);
        service.releaseNotifications();
        service.fetchUnreadCount({ force: true });
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: 2, version: 'badge.2.2' });
        expect(service.notificationsChangedVersion()).toBe(1);
        service.notifyNotificationsChanged();
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: 2, version: 'badge.2.2' });
        expect(service.notificationsChangedVersion()).toBe(2);
        expect(service.notificationsRequested()).toBe(false);
        expect(service.notifications()).toHaveLength(0);
        httpMock.expectNone(`${baseUrl}/overview`);
    });
});

describe('NotificationService loading errors', () => {
    it('should reset unread count when unauthenticated', () => {
        authService.isAuthenticated.mockReturnValue(false);

        service.fetchUnreadCount();
        TestBed.tick();

        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        expect(service.unreadCount()).toBe(0);
    });

    it('retains both parts of the last overview if the replacement is missing a count', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const item = { ...notificationForSession('Current'), type: 'info' };
        httpMock.expectOne(`${baseUrl}/overview`).flush({ items: [item], unreadCount: 1 });

        service.refreshNotifications();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush({ items: [] });

        expect(service.unreadCount()).toBe(1);
        expect(service.notifications().map(notification => notification.title)).toEqual(['Current']);
        expect(service.notificationsLoading()).toBe(false);
    });

    it('should allow retry after notifications loading fails', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();

        const failedReq = httpMock.expectOne(`${baseUrl}/overview`);
        failedReq.flush(null, { status: 500, statusText: 'Server Error' });

        expect(service.notificationsLoaded()).toBe(false);
        expect(service.notificationsLoading()).toBe(false);

        service.ensureNotificationsLoaded();
        TestBed.tick();

        const retryReq = httpMock.expectOne(`${baseUrl}/overview`);
        expect(retryReq.request.method).toBe('GET');
        retryReq.flush({ items: [], unreadCount: 0 });

        expect(service.notificationsLoaded()).toBe(true);
    });
});

describe('NotificationService acknowledgement refresh', () => {
    it('cancels pre-click count reads and accepts only the acknowledgement refresh', () => {
        service.fetchUnreadCount();
        TestBed.tick();
        const stale = httpMock.expectOne(badgeUrl);
        service.fetchUnreadCount({ force: true, supersedePending: true });
        TestBed.tick();
        const fresh = httpMock.match(badgeUrl);
        expect(fresh, 'acknowledgement must replace pending count reads').toHaveLength(1);
        requiredItem(fresh, 0).flush({ count: 0 });
        expect(stale.cancelled).toBe(true);
        expect(service.unreadCount()).toBe(0);
    });

    it('coalesces further count reads while the acknowledgement refresh is pending', () => {
        service.fetchUnreadCount();
        TestBed.tick();
        const stale = httpMock.expectOne(badgeUrl);
        service.fetchUnreadCount({ force: true, supersedePending: true });
        TestBed.tick();
        const fresh = httpMock.match(badgeUrl);
        expect(fresh, 'acknowledgement must replace pending count reads').toHaveLength(1);
        expect(stale.cancelled).toBe(true);
        service.fetchUnreadCount();
        TestBed.tick();
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        requiredItem(fresh, 0).flush({ count: 0 });
        expect(service.unreadCount()).toBe(0);
    });

    it('discards a pre-click feed and reloads it after the pending read finishes', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const stale = httpMock.expectOne(`${baseUrl}/overview`);
        service.notifyNotificationsChanged();
        TestBed.tick();
        stale.flush({ items: [notificationForSession('Clicked notification')], unreadCount: 1 });
        expect(service.notifications(), 'a pre-click feed must not restore an unread notification').toEqual([]);
        TestBed.tick();
        const fresh = httpMock.expectOne(`${baseUrl}/overview`);
        fresh.flush({ items: [{ ...notificationForSession('Clicked notification'), isRead: true }], unreadCount: 0 });
        expect(requiredItem(service.notifications(), 0).isRead).toBe(true);
    });
});

describe('NotificationService session ownership', () => {
    it('reads cached state without HTTP and clears the previous owner synchronously', () => {
        service.notifications.set([notificationForSession('Private title')]);
        service.notificationsLoaded.set(true);
        service.updateCount(UNREAD_COUNT_INITIAL);
        expect(service.readState()).toMatchObject({ unreadCount: UNREAD_COUNT_INITIAL, loaded: true });
        authService.getUserId.mockReturnValue('user-b');
        expect(service.readState()).toMatchObject({ unreadCount: null, items: [], loaded: false, requested: false });
        httpMock.expectNone(`${baseUrl}/overview`);
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
    });

    it.each(['authentication', 'session end', 'account change'] as const)('cancels pending reads after %s', boundary => {
        service.fetchUnreadCount();
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        const oldList = httpMock.expectOne(`${baseUrl}/overview`);

        if (boundary === 'authentication') {
            sessionEvents.notifyAuthenticated();
        } else if (boundary === 'session end') {
            sessionEvents.notifySessionEnded();
        } else {
            authService.getUserId.mockReturnValue('user-b');
        }
        service.fetchUnreadCount();
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const currentList = httpMock.expectOne(`${baseUrl}/overview`);

        expect(oldList.cancelled).toBe(true);

        expect(service.unreadCount()).toBe(0);
        expect(service.notifications()).toEqual([]);
        expect(service.notificationsLoaded()).toBe(false);
        expect(service.notificationsLoading()).toBe(true);
        service.fetchUnreadCount({ force: true });
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        httpMock.expectNone(`${baseUrl}/overview`);

        currentList.flush({ items: [notificationForSession('Current session')], unreadCount: UNREAD_COUNT_FORCED });

        expect(service.unreadCount()).toBe(UNREAD_COUNT_FORCED);
        expect(requiredItem(service.notifications(), 0).title).toBe('Current session');
        expect(service.notificationsLoaded()).toBe(true);
        expect(service.notificationsLoading()).toBe(false);
    });

    it('keeps current data after account relogin cancels older requests', () => {
        service.fetchUnreadCount();
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const oldList = httpMock.expectOne(`${baseUrl}/overview`);

        sessionEvents.notifySessionEnded();
        sessionEvents.notifyAuthenticated();
        service.fetchUnreadCount();
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock
            .expectOne(`${baseUrl}/overview`)
            .flush({ items: [notificationForSession('Relogged-in session')], unreadCount: UNREAD_COUNT_FORCED });

        expect(oldList.cancelled).toBe(true);

        expect(service.unreadCount()).toBe(UNREAD_COUNT_FORCED);
        expect(requiredItem(service.notifications(), 0).title).toBe('Relogged-in session');
        service.fetchUnreadCount();
        TestBed.tick();
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
    });
});

describe('NotificationService mutation session ownership', () => {
    it.each(['one', 'all'] as const)('ignores late mark-%s-read effects after same-account relogin', action => {
        const request = action === 'one' ? service.markAsRead(entityId<'notification'>('n1')) : service.markAllRead();
        request.subscribe();
        const pending = httpMock.expectOne(`${baseUrl}/${action === 'one' ? 'n1/read' : 'read-all'}`);

        sessionEvents.notifySessionEnded();
        sessionEvents.notifyAuthenticated();
        service.notifications.set([notificationForSession('Relogged-in session')]);
        service.updateCount(UNREAD_COUNT_FORCED);
        pending.flush(null);

        expect(service.unreadCount()).toBe(UNREAD_COUNT_FORCED);
        expect(requiredItem(service.notifications(), 0).isRead).toBe(false);
    });

    it('clears all loaded state and ignores in-flight results after logout', () => {
        service.notifications.set([notificationForSession('Old session')]);
        service.notificationsLoaded.set(true);
        service.notificationsRequested.set(true);
        service.updateCount(UNREAD_COUNT_INITIAL);
        service.notifyNotificationsChanged();
        service.fetchUnreadCount({ force: true });
        TestBed.tick();
        const pendingList = httpMock.expectOne(`${baseUrl}/overview`);

        sessionEvents.notifySessionEnded();
        authService.isAuthenticated.mockReturnValue(false);
        expect(pendingList.cancelled).toBe(true);

        expect(service.notifications()).toEqual([]);
        expect(service.unreadCount()).toBe(0);
        expect(service.notificationsLoading()).toBe(false);
        expect(service.notificationsLoaded()).toBe(false);
        expect(service.notificationsChangedVersion()).toBe(0);
        service.ensureNotificationsLoaded();
        service.fetchUnreadCount();
        TestBed.tick();
        httpMock.expectNone(`${baseUrl}/overview`);
        httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
    });
});

function notificationForSession(title: string): NotificationItem {
    return {
        id: entityId<'notification'>('n1'),
        type: decodeNotificationKind('info'),
        title,
        body: null,
        targetUrl: null,
        referenceId: null,
        isRead: false,
        createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
    };
}

describe('NotificationService read acknowledgement ordering', () => {
    it.each(['one', 'all'] as const)('keeps a confirmed mark-%s-read over pending count and feed responses', action => {
        const first = notificationForSession('Opened notification');
        const second = { ...notificationForSession('Another notification'), id: entityId<'notification'>('n2') };
        const unread = [first, second];
        const unreadResponse = unread.map(item => ({ ...item, type: 'info' }));
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush({ items: unreadResponse, unreadCount: unread.length });

        service.fetchUnreadCount({ force: true });
        service.refreshNotifications();
        TestBed.tick();
        const staleFeed = httpMock.expectOne(`${baseUrl}/overview`);

        const write = action === 'one' ? service.markAsRead(first.id) : service.markAllRead();
        write.subscribe();
        httpMock.expectOne(`${baseUrl}/${action === 'one' ? `${first.id}/read` : 'read-all'}`).flush(null);

        // Try delivering the older overview before Angular starts the replacement request.
        if (!staleFeed.cancelled) {
            staleFeed.flush({ items: unreadResponse, unreadCount: unread.length });
        }
        const remaining = action === 'one' ? 1 : 0;
        const acknowledged = [
            { ...first, isRead: true },
            { ...second, isRead: action === 'all' },
        ];
        expect(service.unreadCount()).toBe(remaining);
        expect(service.notifications()).toEqual(acknowledged);

        TestBed.tick();
        const newest = { ...notificationForSession('New notification'), id: entityId<'notification'>('n3') };
        httpMock
            .expectOne(`${baseUrl}/overview`)
            .flush({ items: [newest, ...acknowledged].map(item => ({ ...item, type: 'info' })), unreadCount: remaining + 1 });
        expect(service.unreadCount()).toBe(remaining + 1);
        expect(service.notifications()).toEqual([newest, ...acknowledged]);
    });
});

describe('NotificationService read state', () => {
    it('should mark notification as read and update local state', () => {
        service.notifications.set([
            {
                id: entityId<'notification'>('n1'),
                type: decodeNotificationKind('info'),
                title: 'Title',
                body: null,
                targetUrl: null,
                referenceId: null,
                isRead: false,
                createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
            },
        ]);
        service.unreadCount.set(1);

        service.markAsRead(entityId<'notification'>('n1')).subscribe();

        const req = httpMock.expectOne(`${baseUrl}/n1/read`);
        expect(req.request.method).toBe('PUT');
        req.flush(null);

        expect(service.unreadCount()).toBe(0);
        expect(requiredItem(service.notifications(), 0).isRead).toBe(true);
    });

    it('should not decrement unread count when notification is already read locally', () => {
        service.notifications.set([
            {
                id: entityId<'notification'>('n1'),
                type: decodeNotificationKind('info'),
                title: 'Title',
                body: null,
                targetUrl: null,
                referenceId: null,
                isRead: true,
                createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
            },
        ]);
        service.unreadCount.set(UNREAD_COUNT_ALREADY_READ);

        service.markAsRead(entityId<'notification'>('n1')).subscribe();

        const req = httpMock.expectOne(`${baseUrl}/n1/read`);
        expect(req.request.method).toBe('PUT');
        req.flush(null);

        expect(service.unreadCount()).toBe(UNREAD_COUNT_ALREADY_READ);
        expect(requiredItem(service.notifications(), 0).isRead).toBe(true);
    });

    it('should mark all notifications as read and clear unread count', () => {
        service.notifications.set([
            {
                id: entityId<'notification'>('n1'),
                type: decodeNotificationKind('info'),
                title: 'Title',
                body: null,
                targetUrl: null,
                referenceId: null,
                isRead: false,
                createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
            },
            {
                id: entityId<'notification'>('n2'),
                type: decodeNotificationKind('info'),
                title: 'Title 2',
                body: null,
                targetUrl: null,
                referenceId: null,
                isRead: false,
                createdAtUtc: utcInstant('2026-01-01T00:00:00Z'),
            },
        ]);
        service.unreadCount.set(2);

        service.markAllRead().subscribe();

        const req = httpMock.expectOne(`${baseUrl}/read-all`);
        expect(req.request.method).toBe('PUT');
        req.flush(null);

        expect(service.unreadCount()).toBe(0);
        expect(service.notifications().every(x => x.isRead)).toBe(true);
    });
});

describe('NotificationService server counts during read acknowledgement', () => {
    it.each(['SignalR', 'HTTP'] as const)('reconciles the %s count without decrementing it twice', channel => {
        const opened = notificationForSession('Opened');
        const other = { ...notificationForSession('Unread'), id: entityId<'notification'>('n2') };
        service.notifications.set([opened, other]);
        service.updateCount(2);

        service.markAsRead(opened.id).subscribe();
        const write = httpMock.expectOne(`${baseUrl}/${opened.id}/read`);
        if (channel === 'SignalR') {
            service.updateCount(1);
        } else {
            service.fetchUnreadCount({ force: true });
            TestBed.tick();
            httpMock.expectOne(badgeUrl).flush({ count: 1 });
        }
        write.flush(null);

        expect(service.unreadCount()).toBe(1);
        expect(service.notifications()).toEqual([{ ...opened, isRead: true }, other]);
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: 1 });
        expect(service.unreadCount()).toBe(1);
    });
});

describe('NotificationService new notifications during a bulk read', () => {
    it.each([
        { incomingCount: 1, source: 'a count update and a refreshed feed' },
        { incomingCount: undefined, source: 'a refreshed feed alone' },
    ])('keeps the new unread notification after $source arrives before the write response', ({ incomingCount }) => {
        const original = notificationForSession('Previous notification');
        const other = { ...original, id: entityId<'notification'>('n2'), title: 'Another previous notification' };
        const newest = { ...original, id: entityId<'notification'>('n3'), title: 'Just arrived' };
        const previous = [original, other];
        service.notificationsRequested.set(true);
        service.notifications.set(previous);
        service.updateCount(previous.length);

        service.markAllRead().subscribe();
        const write = httpMock.expectOne(`${baseUrl}/read-all`);
        if (incomingCount !== undefined) {
            service.updateCount(incomingCount);
        }
        service.notifyNotificationsChanged();
        TestBed.tick();
        const refreshed = [newest, ...previous.map(item => ({ ...item, isRead: true }))];
        const response = refreshed.map(item => ({ ...item, type: 'info' }));
        httpMock.expectOne(`${baseUrl}/overview`).flush({ items: response, unreadCount: 1 });
        write.flush(null);

        expect(service.unreadCount()).toBe(1);
        expect(service.notifications()).toEqual(refreshed);

        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush({ items: response, unreadCount: 1 });
        expect(service.unreadCount()).toBe(1);
        expect(service.notifications()).toEqual(refreshed);
    });

    it('reconciles only the updated count if the feed stayed unchanged', () => {
        const original = notificationForSession('Previous notification');
        service.notifications.set([original]);
        service.updateCount(1);

        service.markAllRead().subscribe();
        const write = httpMock.expectOne(`${baseUrl}/read-all`);
        service.updateCount(1);
        write.flush(null);

        expect(service.unreadCount()).toBe(1);
        expect(service.notifications()).toEqual([{ ...original, isRead: true }]);
        TestBed.tick();
        httpMock.expectOne(badgeUrl).flush({ count: 1 });
        httpMock.expectNone(`${baseUrl}/overview`);
    });

    it('reconciles the badge if only a feed request is pending when the write succeeds', () => {
        const original = notificationForSession('Previous notification');
        const newest = { ...original, id: entityId<'notification'>('n2'), title: 'Just arrived' };
        service.notifications.set([original]);
        service.updateCount(1);
        service.refreshNotifications();
        TestBed.tick();
        const staleFeed = httpMock.expectOne(`${baseUrl}/overview`);

        service.markAllRead().subscribe();
        httpMock.expectOne(`${baseUrl}/read-all`).flush(null);
        staleFeed.flush({ items: [{ ...original, type: 'info' }], unreadCount: 1 });
        expect(service.notifications()).toEqual([{ ...original, isRead: true }]);

        TestBed.tick();
        const refreshed = [newest, { ...original, isRead: true }];
        httpMock.expectOne(`${baseUrl}/overview`).flush({ items: refreshed.map(item => ({ ...item, type: 'info' })), unreadCount: 1 });
        expect(service.notifications()).toEqual(refreshed);
        expect(service.unreadCount()).toBe(1);
    });
});

function flushPushSnapshot(endpoint: string): HttpRequest<unknown> {
    const request = httpMock.expectOne({ method: 'GET', url: `${baseUrl}/push/subscriptions` });
    request.flush([{ endpoint, endpointHost: 'push.example.com', createdAtUtc: '2026-05-27T09:15:00Z', revision: 'snapshot' }]);
    return request.request;
}

function pushMutationUrl(action: 'upsert' | 'remove'): string {
    return `${baseUrl}/push/subscription${action === 'remove' ? '?expectedRevision=snapshot' : ''}`;
}

describe('NotificationService push request session ownership', () => {
    const capturedAccessToken = 'test-header.account-a.test-signature';

    it.each([
        { credential: 'browser session ID', token: 'session-a', sessionHeader: 'session-a', authorization: null },
        {
            credential: 'legacy access token',
            token: capturedAccessToken,
            sessionHeader: null,
            authorization: `Bearer ${capturedAccessToken}`,
        },
    ])('uses the captured $credential for logout cleanup after the account changes', ({ token, sessionHeader, authorization }) => {
        const endpoint = 'https://push.example.com/subscriptions/account-a';
        const pending = service.removeWebPushSubscription(endpoint, token);

        authService.getUserId.mockReturnValue('user-b');
        sessionEvents.notifyAuthenticated();
        pending.subscribe();

        const snapshot = flushPushSnapshot(endpoint);
        expect(snapshot.headers.get('X-FoodDiary-Session')).toBe(sessionHeader);
        expect(snapshot.headers.get('Authorization')).toBe(authorization);
        expect(snapshot.context.get(SKIP_AUTH)).toBe(true);
        const request = httpMock.expectOne(pushMutationUrl('remove'));
        expect(request.request.method).toBe('DELETE');
        expect(request.request.body).toEqual({ endpoint });
        expect(request.request.headers.get('X-FoodDiary-Session')).toBe(sessionHeader);
        expect(request.request.headers.get('Authorization')).toBe(authorization);
        expect(request.request.context.get(SKIP_AUTH)).toBe(true);
        request.flush(null);
    });

    it.each(['upsert', 'remove'] as const)('preserves the normal authentication path for push %s without a captured token', action => {
        const endpoint = 'https://push.example.com/subscriptions/current';
        const request$ =
            action === 'upsert'
                ? service.upsertWebPushSubscription({
                      endpoint,
                      expirationTime: null,
                      keys: { p256dh: 'p256', auth: 'auth' },
                      locale: 'en',
                      userAgent: 'Chrome',
                  })
                : service.removeWebPushSubscription(endpoint);
        request$.subscribe();

        flushPushSnapshot(endpoint);
        const request = httpMock.expectOne(pushMutationUrl(action));
        expect(request.request.headers.has('Authorization')).toBe(false);
        expect(request.request.context.get(SKIP_AUTH)).toBe(false);
        request.flush(null);
    });
});

describe('NotificationService push token refresh', () => {
    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                NotificationService,
                provideHttpClient(withInterceptors([authInterceptor])),
                provideHttpClientTesting(),
                { provide: AuthService, useValue: authService },
            ],
        });
        service = TestBed.inject(NotificationService);
        sessionEvents = TestBed.inject(SessionEventsService);
        httpMock = TestBed.inject(HttpTestingController);
    });

    it('does not renew the current session when the old session push cleanup is rejected', async () => {
        const priorSessionId = '2d4a73f6-bfea-4db9-88d4-7fc7b760ad74';
        const currentSessionId = '8d076aa8-2cd0-4c14-a4fd-2c460a06e798';
        const endpoint = 'https://push.example.com/subscriptions/account-a';
        const pushUrl = pushMutationUrl('remove');
        const browserSession = TestBed.inject(BrowserSessionStateService);
        browserSession.sessionId.set(priorSessionId);
        const cleanup = service.removeWebPushSubscription(endpoint, priorSessionId);

        browserSession.sessionId.set(currentSessionId);
        authService.getUserId.mockReturnValue('user-b');
        sessionEvents.notifyAuthenticated();
        const result = expect(firstValueFrom(cleanup)).rejects.toMatchObject({ status: HttpStatusCode.Unauthorized, url: pushUrl });
        const snapshot = flushPushSnapshot(endpoint);
        expect(snapshot.headers.get('X-FoodDiary-Session')).toBe(priorSessionId);
        const request = httpMock.expectOne({ method: 'DELETE', url: pushUrl });
        expect(request.request.body).toEqual({ endpoint });
        expect(request.request.headers.get('X-FoodDiary-Session')).toBe(priorSessionId);
        expect(request.request.headers.get('X-Requested-With')).toBe('XMLHttpRequest');
        expect(request.request.headers.has('Authorization')).toBe(false);
        expect(request.request.withCredentials).toBe(true);

        request.flush(null, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });
        await result;

        expect(authService.refreshSession).not.toHaveBeenCalled();
        expect(browserSession.sessionId()).toBe(currentSessionId);
        httpMock.expectNone(pushUrl);
    });

    it.each(['upsert', 'remove'] as const)('refreshes an expired token and retries a normal push %s request', action => {
        const endpoint = 'https://push.example.com/subscriptions/current';
        const request$ =
            action === 'upsert'
                ? service.upsertWebPushSubscription({
                      endpoint,
                      expirationTime: null,
                      keys: { p256dh: 'p256', auth: 'auth' },
                      locale: 'en',
                      userAgent: 'Chrome',
                  })
                : service.removeWebPushSubscription(endpoint);
        const completed = vi.fn();
        request$.subscribe({ complete: completed });

        flushPushSnapshot(endpoint);
        const initial = httpMock.expectOne(pushMutationUrl(action));
        expect(initial.request.headers.has('Authorization')).toBe(false);
        expect(initial.request.context.get(SKIP_AUTH)).toBe(false);
        initial.flush(null, { status: HttpStatusCode.Unauthorized, statusText: 'Unauthorized' });

        expect(authService.refreshSession).toHaveBeenCalledTimes(1);
        const retried = httpMock.expectOne(pushMutationUrl(action));
        expect(retried.request.body).toEqual(initial.request.body);
        expect(retried.request.method).toBe(action === 'upsert' ? 'PUT' : 'DELETE');
        expect(retried.request.headers.has('Authorization')).toBe(false);
        expect(retried.request.context.get(SKIP_AUTH)).toBe(false);
        retried.flush(null);
        expect(completed).toHaveBeenCalledTimes(1);
    });
});

describe('NotificationService settings endpoints', () => {
    it('should call preferences and subscription endpoints with expected payloads', () => {
        service.getNotificationPreferences().subscribe();
        httpMock.expectOne(`${baseUrl}/preferences`).flush({
            pushNotificationsEnabled: true,
            fastingPushNotificationsEnabled: false,
            socialPushNotificationsEnabled: true,
            fastingCheckInReminderHours: 12,
            fastingCheckInFollowUpReminderHours: 20,
            mealReminderEnabled: false,
            mealReminderMinuteOfDay: 1200,
            weightReminderEnabled: false,
            weightReminderMinuteOfDay: 540,
            weightReminderIsoDayOfWeek: 7,
        });

        service.updateNotificationPreferences({ pushNotificationsEnabled: false }).subscribe();
        const updateReq = httpMock.expectOne(`${baseUrl}/preferences`);
        expect(updateReq.request.method).toBe('PUT');
        expect(updateReq.request.body).toEqual({ pushNotificationsEnabled: false });
        updateReq.flush({
            pushNotificationsEnabled: false,
            fastingPushNotificationsEnabled: true,
            socialPushNotificationsEnabled: true,
            fastingCheckInReminderHours: 12,
            fastingCheckInFollowUpReminderHours: 20,
            mealReminderEnabled: false,
            mealReminderMinuteOfDay: 1200,
            weightReminderEnabled: false,
            weightReminderMinuteOfDay: 540,
            weightReminderIsoDayOfWeek: 7,
        });

        service.getWebPushSubscriptions().subscribe();
        httpMock.expectOne(`${baseUrl}/push/subscriptions`).flush([]);
    });

    it('should call push config upsert and remove endpoints', () => {
        service.getWebPushConfiguration().subscribe();
        httpMock.expectOne(`${baseUrl}/push/config`).flush({ enabled: true, publicKey: 'key' });

        service
            .upsertWebPushSubscription({
                endpoint: 'https://push.example.com/subscriptions/1',
                expirationTime: null,
                keys: { p256dh: 'p256', auth: 'auth' },
                locale: 'en',
                userAgent: 'Chrome',
            })
            .subscribe();
        httpMock.expectOne(`${baseUrl}/push/subscriptions`).flush([]);
        const upsertReq = httpMock.expectOne(`${baseUrl}/push/subscription`);
        expect(upsertReq.request.body).toMatchObject({ keys: { p256Dh: 'p256', auth: 'auth' } });
        expect(upsertReq.request.body).not.toHaveProperty('expectedRevision', expect.any(String));
        expect(upsertReq.request.method).toBe('PUT');
        upsertReq.flush(null);

        service.removeWebPushSubscription('https://push.example.com/subscriptions/1').subscribe();
        flushPushSnapshot('https://push.example.com/subscriptions/1');
        const removeReq = httpMock.expectOne(pushMutationUrl('remove'));
        expect(removeReq.request.method).toBe('DELETE');
        expect(removeReq.request.body).toEqual({ endpoint: 'https://push.example.com/subscriptions/1' });
        removeReq.flush(null);
    });

    it('should increment notificationsChangedVersion when notifications change is reported', () => {
        expect(service.notificationsChangedVersion()).toBe(0);

        service.notifyNotificationsChanged();
        TestBed.tick();

        expect(service.notificationsChangedVersion()).toBe(1);
        const req = httpMock.expectOne(badgeUrl);
        expect(req.request.method).toBe('GET');
        req.flush({ count: 0, version: 'initial' });
    });
});

describe('NotificationService saved push subscriptions', () => {
    const endpoint = 'https://push.example.test/subscriptions/device-1';
    const endpointHost = 'push.example.test';
    const createdAtUtc = '2026-05-27T09:15:00Z';

    it('rejects a blank push revision before it can be used as an update precondition', async () => {
        const pending = firstValueFrom(service.getWebPushSubscriptions());
        httpMock.expectOne(`${baseUrl}/push/subscriptions`).flush([{ endpoint, endpointHost, createdAtUtc, revision: '   ' }]);
        await expect(pending).rejects.toThrow('Invalid push subscription revision.');
    });

    it('does not delete an endpoint that is already absent from the account snapshot', async () => {
        const pending = firstValueFrom(service.removeWebPushSubscription(endpoint));
        httpMock.expectOne(`${baseUrl}/push/subscriptions`).flush([]);
        await expect(pending).resolves.toBeUndefined();
        httpMock.expectNone(request => request.method === 'DELETE');
    });

    it('rejects a profile row without a revision before mutation', async () => {
        const pending = firstValueFrom(service.getWebPushSubscriptions());
        httpMock.expectOne(`${baseUrl}/push/subscriptions`).flush([{ endpoint, endpointHost, createdAtUtc }]);
        await expect(pending).rejects.toThrow('missing required field: revision');
    });
});

describe('NotificationService push subscription mutations', () => {
    const endpoint = 'https://push.example.test/subscriptions/device-1';

    it('keeps the original update snapshot on conflict, even if the caller subscribes again', async () => {
        const update = service.upsertWebPushSubscription({
            endpoint,
            expirationTime: null,
            keys: { p256dh: 'browser-key', auth: 'auth' },
            locale: 'ru',
            userAgent: 'test',
        });
        for (const attempt of [1, 2]) {
            const pending = firstValueFrom(update);
            if (attempt === 1) {
                flushPushSnapshot(endpoint);
            }
            const mutation = httpMock.expectOne(pushMutationUrl('upsert'));
            expect(mutation.request.body).toMatchObject({ expectedRevision: 'snapshot' });
            mutation.flush(null, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
            await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.Conflict });
        }
    });

    it('does not target another owner if the session changes during the snapshot read', async () => {
        const pending = firstValueFrom(service.removeWebPushSubscription(endpoint));
        authService.getUserId.mockReturnValue('user-b');
        flushPushSnapshot(endpoint);
        await expect(pending).rejects.toThrow('The push session has changed.');
    });

    it('sends the displayed revision directly and never retries a stale delete', async () => {
        const pending = firstValueFrom(service.removeWebPushSubscription(endpoint, undefined, 'snapshot'));
        const mutation = httpMock.expectOne(pushMutationUrl('remove'));
        expect(mutation.request.body).toEqual({ endpoint });
        mutation.flush(null, { status: HttpStatusCode.Conflict, statusText: 'Conflict' });
        await expect(pending).rejects.toMatchObject({ status: HttpStatusCode.Conflict });
    });
});

describe('NotificationService push subscription metadata', () => {
    const endpoint = 'https://push.example.test/subscriptions/device-1';
    const endpointHost = 'push.example.test';
    const createdAtUtc = '2026-05-27T09:15:00Z';
    const updatedAtUtc = '2026-06-04T13:25:00+04:00';

    it('keeps identifying fields for legacy subscriptions while normalizing optional metadata', async () => {
        const pending = firstValueFrom(service.getWebPushSubscriptions());
        const legacy = { endpoint, endpointHost, createdAtUtc, revision: 'snapshot' };
        const current = {
            ...legacy,
            endpoint: 'https://push.example.test/subscriptions/device-2',
            updatedAtUtc,
            locale: 'ru',
            userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/133.0',
            expirationTimeUtc: null,
        };
        httpMock
            .expectOne({ method: 'GET', url: `${baseUrl}/push/subscriptions` })
            .flush([{ ...legacy, auth: 'sensitive', p256Dh: 'sensitive', keys: { auth: 'sensitive' } }, current]);

        await expect(pending).resolves.toEqual([
            { ...legacy, updatedAtUtc: null, locale: null, userAgent: null, expirationTimeUtc: null },
            current,
        ]);
    });

    it('rejects a list containing a subscription with no endpoint to identify the device', async () => {
        const pending = firstValueFrom(service.getWebPushSubscriptions());
        const response = [
            { endpoint, endpointHost, createdAtUtc, revision: 'snapshot' },
            { endpointHost, createdAtUtc, revision: 'snapshot' },
        ];
        httpMock.expectOne({ method: 'GET', url: `${baseUrl}/push/subscriptions` }).flush(response);

        await expect(pending).rejects.toThrow('missing required field: endpoint');
    });
});

describe('NotificationService scheduling and acknowledgement contracts', () => {
    const delaySeconds = 20;

    it('sends the selected reminder type and delay and returns the scheduled timestamp', async () => {
        const schedule = { type: 'FastingCompleted', delaySeconds };
        const pending = firstValueFrom(service.scheduleTestNotification(schedule));
        const request = httpMock.expectOne({ method: 'POST', url: `${baseUrl}/test/schedule` });
        expect(request.request.body).toEqual(schedule);
        const scheduled = { ...schedule, scheduledAtUtc: '2026-05-27T09:15:20Z' };
        request.flush(scheduled);

        await expect(pending).resolves.toEqual(scheduled);
    });

    it('rejects an incomplete schedule response rather than reporting success to the caller', async () => {
        const schedule = { type: 'FastingCompleted', delaySeconds };
        const pending = firstValueFrom(service.scheduleTestNotification(schedule));
        httpMock.expectOne({ method: 'POST', url: `${baseUrl}/test/schedule` }).flush(schedule);

        await expect(pending).rejects.toThrow('missing required field: scheduledAtUtc');
    });

    it('rejects mixed read acknowledgements when one response ID is invalid', async () => {
        const first = entityId<'notification'>('11111111-1111-1111-1111-111111111111');
        const second = entityId<'notification'>('22222222-2222-2222-2222-222222222222');
        const pending = firstValueFrom(service.getReadNotificationIds([first, second]));
        httpMock.expectOne({ method: 'POST', url: `${baseUrl}/read-status` }).flush({ readIds: [first, 'invalid'] });

        await expect(pending).rejects.toThrow('invalid notification id');
    });

    it('updates only the confirmed read item and keeps other loaded notifications unread', async () => {
        const marked = notificationForSession('Opened notification');
        const unrelated = { ...notificationForSession('Unopened notification'), id: entityId<'notification'>('n2') };
        service.ensureNotificationsLoaded();
        TestBed.tick();
        httpMock.expectOne(`${baseUrl}/overview`).flush({
            items: [
                { ...marked, type: 'info' },
                { ...unrelated, type: 'info' },
            ],
            unreadCount: 2,
        });
        service.updateCount(2);

        const pending = firstValueFrom(service.markAsRead(marked.id));
        httpMock.expectOne({ method: 'PUT', url: `${baseUrl}/${marked.id}/read` }).flush(null);
        await pending;

        expect(service.notifications()).toEqual([{ ...marked, isRead: true }, unrelated]);
        expect(service.unreadCount()).toBe(1);
    });
});

describe('NotificationService events before an owner is established', () => {
    it('ignores count and feed hints delivered after sign-out', () => {
        service.updateCount(UNREAD_COUNT_INITIAL);
        authService.isAuthenticated.mockReturnValue(false);
        sessionEvents.notifySessionEnded();
        const readStateChanged = vi.fn();
        const subscription = service.readStateChanged$.subscribe(readStateChanged);

        try {
            service.updateCount(UNREAD_COUNT_INITIAL);
            service.notifyNotificationsChanged();
            TestBed.tick();
            expect(service.unreadCount()).toBe(0);
            expect(service.notifications()).toEqual([]);
            expect(readStateChanged).not.toHaveBeenCalled();
            httpMock.expectNone(`${baseUrl}/overview`);
            httpMock.expectNone(request => request.url === `${baseUrl}/unread-count`);
        } finally {
            subscription.unsubscribe();
        }
    });

    it('discards a feed started before the authenticated account ID was known', () => {
        authService.getUserId.mockReturnValue(null);
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const unowned = httpMock.expectOne(`${baseUrl}/overview`);
        authService.getUserId.mockReturnValue('user-a');
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const account = httpMock.expectOne(`${baseUrl}/overview`);

        expect(unowned.cancelled).toBe(true);
        expect(service.notifications()).toEqual([]);
        account.flush({ items: [{ ...notificationForSession('Account notification'), type: 'info' }], unreadCount: 1 });

        expect(service.notifications().map(item => item.title)).toEqual(['Account notification']);
    });

    it('isolates an impersonated feed from the same account’s earlier ordinary request', () => {
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const ordinary = httpMock.expectOne(`${baseUrl}/overview`);
        authService.isImpersonating.mockReturnValue(true);
        service.ensureNotificationsLoaded();
        TestBed.tick();
        const impersonated = httpMock.expectOne(`${baseUrl}/overview`);

        impersonated.flush({ items: [{ ...notificationForSession('Current session notification'), type: 'info' }], unreadCount: 1 });
        expect(ordinary.cancelled).toBe(true);

        expect(service.notifications().map(item => item.title)).toEqual(['Current session notification']);
    });
});

it('queues a superseding badge refresh while the notifications feed is loading', () => {
    service.ensureNotificationsLoaded();
    TestBed.tick();
    const original = httpMock.expectOne(`${baseUrl}/overview`);
    service.fetchUnreadCount({ force: true, supersedePending: true });
    original.flush({ items: [], unreadCount: 0 });
    TestBed.tick();
    httpMock.expectOne(`${baseUrl}/overview`).flush({ items: [], unreadCount: 2 });
    expect(service.unreadCount()).toBe(2);
});
