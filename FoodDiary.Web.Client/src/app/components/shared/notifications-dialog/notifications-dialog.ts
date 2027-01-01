import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, type ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { NavigationStart, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiButtonComponent, FdUiDialogHeaderDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit/menu';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { FdUiToastHostComponent } from 'fd-ui-kit/toast/fd-ui-toast-host';
import { catchError, filter, finalize, forkJoin, interval, map, of, switchMap } from 'rxjs';

import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../../shared/lib/time.constants';
import type { NotificationCategory, NotificationItem } from '../../../shared/models/notification.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import type { NotificationId } from '../../../shared/models/semantics/entity-id';
import { NotificationService } from '../../../shared/notifications/notification.service';
import { NotificationSwipeService } from '../../../shared/notifications/notification-swipe.service';
import { NEXT_NOTIFICATION_TASK } from '../../../shared/notifications/notification-task';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { PageSkeletonComponent } from '../page-skeleton/page-skeleton';
import { SkeletonComponent } from '../skeleton/skeleton';
import { notificationDays, notificationSections } from './notifications-dialog-lib/notification-timeline';
import { NotificationsDialogListComponent } from './notifications-dialog-list/notifications-dialog-list';

@Component({
    selector: 'fd-notifications-dialog',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiDialogHeaderDirective,
        FdUiDialogComponent,
        FdUiToastHostComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        PageSkeletonComponent,
        SkeletonComponent,
        NotificationsDialogListComponent,
    ],
    templateUrl: './notifications-dialog.html',
    styleUrl: './notifications-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotificationsDialogComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogRef = inject<FdUiDialogRef<NotificationsDialogComponent, void>>(FdUiDialogRef);
    private readonly service = inject(NotificationService);
    private readonly swipe = inject(NotificationSwipeService);
    private readonly translate = inject(TranslateService);
    private readonly router = inject(Router);
    private readonly toast = inject(FdUiToastService);
    private readonly today = inject(CurrentLocalDayService).today;
    private readonly nextTask = inject(NEXT_NOTIFICATION_TASK, { optional: true });
    private readonly languageChange = toSignal(this.translate.onLangChange);
    private readonly feed = viewChild<ElementRef<HTMLElement>>('feed');
    private navigationRevision = 0;
    private readonly locale = computed(() => {
        this.languageChange();
        return resolveAppLocale(this.translate.getCurrentLang());
    });
    protected readonly isFetching = this.service.notificationsLoading;
    protected readonly isLoading = computed(() => this.isFetching() && !this.service.notificationsLoaded());
    protected readonly loadFailed = this.service.hasNotificationsLoadError;
    protected readonly isMarkingAllRead = signal(false);
    protected readonly hasMore = this.service.hasMore;
    protected readonly canMarkAll = this.service.canMarkAll;
    protected readonly unreadOnly = computed(() => this.service.feedFilter().unreadOnly);
    private readonly visibleCounts = computed(() => {
        const counts = { ...this.service.unreadByCategory() };
        let total = this.service.unreadCount();
        for (const row of this.service.notifications()) {
            if (!row.isRead && this.swipe.pending().has(row.id)) {
                total = Math.max(0, total - 1);
                if (row.category !== undefined) {
                    counts[row.category] = Math.max(0, (counts[row.category] ?? 0) - 1);
                }
            }
        }
        return { counts, total };
    });
    protected readonly sections = computed(() => notificationSections(this.visibleCounts().total, this.visibleCounts().counts));
    protected readonly selectedSection = computed(() => {
        const key = this.service.feedFilter().category;
        return key !== null ? (this.sections().find(option => option.key === key) ?? null) : null;
    });
    protected readonly unreadCount = computed(() => this.selectedSection()?.unreadCount ?? this.visibleCounts().total);

    private readonly now = toSignal(interval(MS_PER_MINUTE).pipe(map(() => Date.now())), { initialValue: Date.now() });
    private readonly taskWindow = computed(() =>
        this.nextTask !== null && this.service.notificationsLoaded()
            ? { now: this.now(), revision: this.service.notificationsChangedVersion() }
            : null,
    );
    private readonly upcoming = toSignal(
        toObservable(this.taskWindow).pipe(
            switchMap(params =>
                params === null || this.nextTask === null
                    ? of(null)
                    : this.nextTask(
                          utcInstant(new Date(params.now).toISOString()),
                          utcInstant(new Date(params.now + MS_PER_DAY).toISOString()),
                      ).pipe(catchError(() => of(null))),
            ),
        ),
        { initialValue: null },
    );

    private readonly openTaskForSection = computed(() => {
        const category = this.service.feedFilter().category;
        const task = this.upcoming();
        if (category !== null && category !== 'dietitian') {
            return null;
        }
        if (task?.status !== 'Open' || task.isOverdue || !this.service.notificationsLoaded()) {
            return null;
        }
        return task;
    });
    private readonly taskLookup = computed(
        () => {
            const task = this.openTaskForSection();
            return task !== null && this.hasMore() && (this.service.unreadByCategory().dietitian ?? 0) > 0
                ? { id: task.id, revision: this.service.notificationsChangedVersion() }
                : null;
        },
        { equal: (a, b) => a?.id === b?.id && a?.revision === b?.revision },
    );
    private readonly linked = toSignal(
        toObservable(this.taskLookup).pipe(
            switchMap(lookup =>
                lookup === null
                    ? of(null)
                    : this.service.unreadTaskNotifications(lookup.id).pipe(
                          map(ids => ({ lookup, ids })),
                          catchError(() => of({ lookup, ids: null })),
                      ),
            ),
        ),
    );
    private unreadForTask(matching: NotificationItem[]): NotificationId[] {
        const linked = this.linked();
        const pending = new Set(matching.filter(item => !item.isRead).map(item => item.id));
        if (linked?.lookup === this.taskLookup()) {
            for (const id of linked.ids ?? []) {
                if (!matching.some(item => item.id === id && item.isRead)) {
                    pending.add(id);
                }
            }
        }
        return [...pending];
    }

    protected readonly resolvingTask = computed(() => this.taskLookup() !== null && this.linked()?.lookup !== this.taskLookup());
    protected readonly featuredTask = computed(() => {
        const task = this.openTaskForSection();
        if (task === null || task.dueAtUtc === null) {
            return null;
        }
        const date = new Date(task.dueAtUtc);
        if (!this.isUpcoming(date)) {
            return null;
        }
        const target = `/recommendations?taskId=${encodeURIComponent(task.id)}`;
        const matching = this.service
            .notifications()
            .filter(item => item.targetUrl === target && (item.type.code === 'NewClientTask' || item.type.code === 'ClientTaskDueSoon'));
        const pending = this.unreadForTask(matching);
        const isRead = pending.length === 0;
        if (isRead && this.unreadOnly()) {
            return null;
        }
        const time = new Intl.DateTimeFormat(this.locale(), { hour: '2-digit', minute: '2-digit' }).format(date);
        const when =
            formatDateInputValue(date) === formatDateInputValue(this.today()) ? 'NOTIFICATIONS.DUE_TODAY' : 'NOTIFICATIONS.DUE_TOMORROW';
        const name = [task.dietologistFirstName, task.dietologistLastName].filter(Boolean).join(' ');
        return {
            matching,
            pending,
            target,
            isRead,
            title: task.title,
            subtitle:
                name.length > 0
                    ? this.translate.instant('NOTIFICATIONS.TASK_BY', { name })
                    : this.translate.instant('NOTIFICATIONS.TASK_FROM'),
            deadline: this.translate.instant(when, { time }),
        };
    });
    protected readonly days = computed(() => {
        const matching = this.featuredTask()?.matching;
        const staged = this.swipe.pending();
        const items = this.service
            .notifications()
            .filter(item => matching?.includes(item) !== true && !(this.unreadOnly() && staged.has(item.id)))
            .map(item => (staged.has(item.id) ? { ...item, isRead: true } : item));
        return notificationDays(items, this.today(), this.locale(), {
            today: this.translate.instant('NOTIFICATIONS.TODAY'),
            yesterday: this.translate.instant('NOTIFICATIONS.YESTERDAY'),
            unknown: this.translate.instant('NOTIFICATIONS.UNKNOWN_DATE'),
            unread: this.translate.instant('NOTIFICATIONS.UNREAD'),
        });
    });

    public constructor() {
        this.router.events
            .pipe(
                filter(event => event instanceof NavigationStart),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(() => {
                this.navigationRevision++;
            });
        this.service.ensureNotificationsLoaded();
        this.destroyRef.onDestroy(() => {
            this.service.releaseNotifications();
        });
    }

    protected retryLoad(): void {
        this.feed()?.nativeElement.focus();
        this.service.refreshNotifications({ retry: true });
    }

    protected selectSection(category: NotificationCategory | null): void {
        this.service.setFeedFilter({ category, unreadOnly: this.unreadOnly() });
    }

    protected setUnreadOnly(unreadOnly: boolean): void {
        this.service.setFeedFilter({ category: this.service.feedFilter().category, unreadOnly });
    }

    protected loadMore(): void {
        this.service.loadMore();
    }

    protected close(): void {
        this.dialogRef.close();
    }

    protected openSettings(): void {
        this.acknowledge([], '/profile?section=notifications');
    }

    protected openTask(): void {
        const task = this.featuredTask();
        if (task !== null && !this.resolvingTask()) {
            if (this.linked()?.ids === null && this.taskLookup() !== null) {
                this.toast.error(this.translate.instant('NOTIFICATIONS.MARK_READ_ERROR'));
            }
            this.acknowledge(task.pending, task.target);
        }
    }

    protected openNotification(notification: NotificationItem): void {
        this.acknowledge(notification.isRead ? [] : [notification.id], notification.targetUrl);
    }

    protected markAsRead(notification: NotificationItem): void {
        this.acknowledge([notification.id], null);
    }

    private isUpcoming(date: Date): boolean {
        return Number.isFinite(date.getTime()) && date.getTime() >= this.now() && date.getTime() < this.now() + MS_PER_DAY;
    }

    protected swipeRead(notification: NotificationItem): void {
        if (!notification.isRead) {
            this.swipe.stage(notification.id);
        }
    }

    private async openDestinationAsync(target: string): Promise<void> {
        // Closing the last dialog releases its browser history entry. Let redirects
        // and draft confirmations settle first so Back cannot undo the new URL.
        try {
            if (target.startsWith('/profile?section=')) {
                await this.router.navigateByUrl(target, { scroll: 'manual' });
            } else {
                await this.router.navigateByUrl(target);
            }
        } finally {
            if (!this.destroyRef.destroyed) {
                this.close();
            }
        }
    }

    private acknowledge(pending: readonly NotificationId[], target: string | null): void {
        const destination = target !== null && target.trim().length > 0 ? { target, revision: ++this.navigationRevision } : null;
        const navigate = (): void => {
            if (destination?.revision === this.navigationRevision) {
                void this.openDestinationAsync(destination.target);
            }
        };
        if (pending.length === 0) {
            navigate();
            return;
        }
        forkJoin(
            pending.map(id =>
                this.service.markAsRead(id).pipe(
                    map(() => true),
                    catchError(() => of(false)),
                ),
            ),
        )
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(results => {
                if (results.includes(false)) {
                    this.toast.error(this.translate.instant('NOTIFICATIONS.MARK_READ_ERROR'));
                }
                navigate();
            });
    }

    protected markAllAsRead(): void {
        if (this.unreadCount() === 0 || this.isMarkingAllRead() || !this.canMarkAll()) {
            return;
        }
        this.isMarkingAllRead.set(true);
        this.service
            .markAllRead()
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isMarkingAllRead.set(false);
                }),
            )
            .subscribe({
                error: (error: unknown) => {
                    const stale = error instanceof HttpErrorResponse && error.status === HTTP_STATUS.Conflict;
                    this.toast.error(this.translate.instant(stale ? 'NOTIFICATIONS.FEED_CHANGED' : 'NOTIFICATIONS.MARK_ALL_READ_ERROR'));
                    if (stale) {
                        this.service.refreshNotifications({ supersedePending: true });
                    }
                },
            });
    }
}
