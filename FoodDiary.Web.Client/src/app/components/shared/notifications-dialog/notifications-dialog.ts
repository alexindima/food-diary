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
import { catchError, filter, finalize, forkJoin, interval, map, of, switchMap } from 'rxjs';

import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import { MS_PER_DAY, MS_PER_MINUTE } from '../../../shared/lib/time.constants';
import type { NotificationCategory, NotificationItem } from '../../../shared/models/notification.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { NotificationService } from '../../../shared/notifications/notification.service';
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
    protected readonly sections = computed(() => notificationSections(this.service.unreadCount(), this.service.unreadByCategory()));
    protected readonly selectedSection = computed(() => {
        const key = this.service.feedFilter().category;
        return key !== null ? (this.sections().find(option => option.key === key) ?? null) : null;
    });
    protected readonly unreadCount = computed(() => this.selectedSection()?.unreadCount ?? this.service.unreadCount());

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
        const isRead = matching.every(item => item.isRead);
        if (isRead && this.unreadOnly()) {
            return null;
        }
        const time = new Intl.DateTimeFormat(this.locale(), { hour: '2-digit', minute: '2-digit' }).format(date);
        const when =
            formatDateInputValue(date) === formatDateInputValue(this.today()) ? 'NOTIFICATIONS.DUE_TODAY' : 'NOTIFICATIONS.DUE_TOMORROW';
        const name = [task.dietologistFirstName, task.dietologistLastName].filter(Boolean).join(' ');
        return {
            matching,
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
        const items = this.service.notifications().filter(item => matching?.includes(item) !== true);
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
        this.service.refreshNotifications();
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
        if (task !== null) {
            this.acknowledge(task.matching, task.target);
        }
    }

    protected openNotification(notification: NotificationItem): void {
        this.acknowledge([notification], notification.targetUrl);
    }

    protected markAsRead(notification: NotificationItem): void {
        this.acknowledge([notification], null);
    }

    private isUpcoming(date: Date): boolean {
        return Number.isFinite(date.getTime()) && date.getTime() >= this.now() && date.getTime() < this.now() + MS_PER_DAY;
    }

    private acknowledge(items: readonly NotificationItem[], target: string | null): void {
        const destination = target !== null && target.trim().length > 0 ? { target, revision: ++this.navigationRevision } : null;
        const navigate = (): void => {
            if (destination?.revision === this.navigationRevision) {
                if (destination.target.startsWith('/profile?section=')) {
                    void this.router.navigateByUrl(destination.target, { scroll: 'manual' });
                } else {
                    void this.router.navigateByUrl(destination.target);
                }
                this.close();
            }
        };
        const pending = items.filter(item => !item.isRead);
        if (pending.length === 0) {
            navigate();
            return;
        }
        forkJoin(
            pending.map(item =>
                this.service.markAsRead(item.id).pipe(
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
