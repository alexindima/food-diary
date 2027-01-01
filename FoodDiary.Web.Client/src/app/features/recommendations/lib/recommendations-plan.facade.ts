import { Location } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, signal, untracked } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, map, type Observable, startWith, Subject, switchMap, take, timer } from 'rxjs';

import { UserService } from '../../../shared/api/user.service';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { withoutSetItem } from '../../../shared/lib/without-set-item';
import type { ClientTask, RecommendationComment } from '../../../shared/models/dietologist.data';
import { entityId, type RecommendationCommentId, type RecommendationId } from '../../../shared/models/semantics/entity-id';
import { injectProfileCalendarDay } from '../../../shared/platform/profile-calendar-day';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../dietologist/contracts/relationship-actions';
import { DIARY_TASKS } from '../contracts/diary-tasks';
import { InitialTaskPlan } from './initial-task-plan';
import { RecommendationInbox } from './recommendation-inbox';
import { RecommendationPages } from './recommendation-pages';
import { adviceTitle, calendarDate, shiftDay, WEEK_LENGTH, weekWindow } from './recommendation-view';
import { RecommendationsFacade } from './recommendations.facade';

const CLOCK_INTERVAL = 30000;
@Injectable()
export class RecommendationsPlanFacade {
    private readonly api = inject(RecommendationsFacade);
    private readonly connection = inject(DIETOLOGIST_RELATIONSHIP_ACTIONS);
    private readonly destroyRef = inject(DestroyRef);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);
    private readonly location = inject(Location);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly profiles = inject(UserService);
    public readonly zone = computed(() => {
        const timeZone = this.profiles.user()?.timeZoneId ?? 'UTC';
        try {
            return new Intl.DateTimeFormat('en', { timeZone }).resolvedOptions().timeZone;
        } catch {
            // Match the server's calendar fallback when the profile has no usable zone.
            return 'UTC';
        }
    });
    public readonly today = injectProfileCalendarDay(this.zone);
    private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });

    public readonly now = toSignal(timer(0, CLOCK_INTERVAL).pipe(map(() => Date.now())), { initialValue: Date.now() });
    public readonly archived = computed(() => this.query().get('archive') === '1');
    public readonly taskId = computed(() => this.query().get('taskId'));
    public readonly adviceId = computed(() => (this.taskId() !== null ? null : this.query().get('recommendationId')));
    private readonly selectedWeek = computed(() => calendarDate(this.query().get('week')));
    private readonly calendarAnchor = computed(() => this.selectedWeek() ?? calendarDate(this.query().get('day')) ?? this.today());
    public readonly day = computed(() => (this.selectedWeek() === null ? this.calendarAnchor() : null));
    public readonly week = computed(() => weekWindow(this.calendarAnchor(), this.zone()), {
        equal: (a, b) => a.fromUtc === b.fromUtc && a.toUtc === b.toUtc,
    });
    public readonly pending = signal<ReadonlySet<string>>(new Set());
    private readonly taskChanges = new Subject<void>();
    public readonly relationship = rxResource({
        params: () => (this.archived() ? undefined : true),
        stream: () => this.connection.getRelationship(),
    });
    public readonly advice = new RecommendationInbox(this.archived, this.api);
    private readonly planAttempt = signal(0);
    private readonly initialPlan = computed(() => {
        if (this.archived()) {
            return undefined;
        }
        this.planAttempt();
        const week = untracked(this.week);
        return new InitialTaskPlan(week, this.api.taskPlan(week).pipe(takeUntilDestroyed(this.destroyRef)));
    });
    public readonly tasks = new RecommendationPages(
        () => this.initialPlan() ?? null,
        (plan, page) => {
            if (plan === null) {
                return this.api.taskPage(page, { archived: true });
            }
            const first = page === 1 ? plan.take('undated') : undefined;
            return first ?? this.api.taskPage(page, { archived: false, undatedOnly: true });
        },
    );
    public readonly selected = rxResource({
        params: () => this.adviceId() ?? undefined,
        stream: ({ params }) =>
            this.api.advicePage(1, { recommendationId: entityId<'recommendation'>(params) }).pipe(map(items => items[0] ?? null)),
    });
    public readonly selectedTitle = computed(() => {
        const item = this.selected.hasValue() ? this.selected.value() : null;
        return item !== null ? adviceTitle(item) : '';
    });
    public readonly linked = new RecommendationPages(
        () => this.adviceId() ?? undefined,
        (id, page) => this.api.taskPage(page, { recommendationId: entityId<'recommendation'>(id) }),
    );
    public readonly detail = rxResource({
        params: () => this.taskId() ?? undefined,
        stream: ({ params }) =>
            this.latestTaskRead(() => this.api.taskPage(1, { taskId: entityId<'client-task'>(params) })).pipe(
                map(items => items[0] ?? null),
            ),
    });
    public readonly nearest = rxResource({
        params: this.initialPlan,
        stream: ({ params }) =>
            this.latestTaskRead(
                () =>
                    params.take('nearest') ??
                    this.api.taskPage(1, { archived: false, openOnly: true }, 1).pipe(map(items => items[0] ?? null)),
            ),
    });
    public readonly scheduled = rxResource({
        params: () => {
            const plan = this.initialPlan();
            return plan === undefined ? undefined : { plan, week: this.week() };
        },
        stream: ({
            params: {
                plan,
                week: { fromUtc, toUtc },
            },
        }) =>
            this.latestTaskRead(() => {
                const filter = { archived: false, fromUtc, toUtc };
                const first = plan.take('scheduled', filter);
                return first !== undefined
                    ? first.pipe(switchMap(items => this.api.getMyTasks(filter, items)))
                    : this.api.getMyTasks(filter);
            }),
    });
    public readonly dates = computed(() =>
        (this.scheduled.hasValue() ? this.scheduled.value() : []).filter(task => task.status !== 'Cancelled'),
    );
    // A completely empty week may still have completed tasks outside the current window.
    private readonly checkHistory = computed(
        () =>
            this.relationship.hasValue() &&
            this.relationship.value()?.status === 'Accepted' &&
            this.nearest.hasValue() &&
            this.nearest.value() === null &&
            !this.advice.initial() &&
            !this.advice.failed() &&
            this.advice.rows().length === 0 &&
            !this.archived(),
    );
    private readonly history = rxResource({
        params: () => (this.checkHistory() ? true : undefined),
        stream: () =>
            this.initialPlan()?.take('hasTasks') ?? this.api.taskPage(1, { archived: false }, 1).pipe(map(items => items.length > 0)),
    });
    private readonly hasTaskHistory = computed(
        () =>
            this.history.error() !== undefined ||
            (this.history.hasValue() && this.history.value()) ||
            this.tasks.failed() ||
            this.tasks.rows().length > 0 ||
            this.scheduled.error() !== undefined ||
            this.dates().length > 0,
    );
    public readonly showLists = computed(
        () =>
            this.archived() ||
            this.advice.rows().length > 0 ||
            this.advice.failed() ||
            this.error() !== undefined ||
            (this.nearest.hasValue() && this.nearest.value() !== null) ||
            (this.checkHistory() && this.hasTaskHistory()),
    );
    public readonly initial = computed(
        () =>
            this.advice.initial() ||
            this.relationship.status() === 'loading' ||
            this.nearest.status() === 'loading' ||
            (this.checkHistory() && !this.hasTaskHistory() && !this.history.hasValue()),
    );
    public readonly refreshing = computed(
        () => this.advice.refreshing() || this.relationship.isLoading() || this.nearest.isLoading() || this.history.isLoading(),
    );
    public readonly error = computed(() => this.relationship.error() ?? this.nearest.error());

    public constructor() {
        inject(DIARY_TASKS, { optional: true })
            ?.changed$.pipe(takeUntilDestroyed())
            .subscribe(task => {
                if (!this.archived()) {
                    this.replaceTask(task);
                }
            });
    }

    // A status change supersedes a read started before it. Settled lists are patched in place instead.
    private latestTaskRead<T>(load: () => Observable<T>): Observable<T> {
        return this.taskChanges.pipe(startWith(undefined), switchMap(load), take(1));
    }

    public selectDay(day: Date | null): void {
        this.setCalendar(day, null);
    }
    public selectWeek(offset: number): void {
        this.setCalendar(null, shiftDay(this.week().start, offset * WEEK_LENGTH));
    }
    private setCalendar(day: Date | null, week: Date | null): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { day: day === null ? null : formatDateInputValue(day), week: week === null ? null : formatDateInputValue(week) },
            queryParamsHandling: 'merge',
            replaceUrl: true,
            state: { recommendationsParent: this.parentUrl() },
        });
    }
    public back(): void {
        if (this.parentUrl() !== null) {
            this.location.back();
            return;
        }
        const detail = this.adviceId() !== null || this.taskId() !== null;
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { recommendationId: null, taskId: null, archive: detail && this.archived() ? '1' : null },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }
    private parentUrl(): string | null {
        const state = this.location.getState();
        return state !== null &&
            typeof state === 'object' &&
            'recommendationsParent' in state &&
            typeof state.recommendationsParent === 'string'
            ? state.recommendationsParent
            : null;
    }
    public open(adviceId: string | null = null, taskId: string | null = null, archive = this.archived()): void {
        const target = this.router.createUrlTree([], {
            relativeTo: this.route,
            queryParams: { recommendationId: adviceId, taskId, archive: archive ? '1' : null },
            queryParamsHandling: 'merge',
        });
        if (this.router.serializeUrl(target) === this.parentUrl()) {
            this.location.back();
            return;
        }
        void this.router.navigateByUrl(target, { state: { recommendationsParent: this.router.url } });
    }
    public retry(): void {
        this.relationship.reload();
        if (this.nearest.error() !== undefined && this.scheduled.error() !== undefined && this.tasks.failed()) {
            this.planAttempt.update(attempt => attempt + 1);
            return;
        }
        this.nearest.reload();
        if (this.scheduled.error() !== undefined) {
            this.scheduled.reload();
        }
        if (this.tasks.failed()) {
            this.tasks.reload();
        }
    }
    public toggle(task: ClientTask): void {
        if (this.archived() || task.canChangeStatus !== true || task.status === 'Cancelled' || this.pending().has(task.id)) {
            return;
        }
        if (task.status === 'Open' && Boolean(task.mealDate) && Boolean(task.mealType)) {
            void this.router.navigate(['/meals'], {
                queryParams: { dateFrom: task.mealDate, dateTo: task.mealDate, taskId: task.id },
            });
            return;
        }
        this.pending.update(ids => new Set(ids).add(task.id));
        const status = task.status === 'Open' ? 'Completed' : 'Open';
        this.api
            .changeTaskStatus(task.id, status, task.statusChangedAtUtc)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.pending.update(ids => withoutSetItem(ids, task.id));
                }),
            )
            .subscribe({
                next: updated => {
                    this.replaceTask(updated);
                },
                error: () => {
                    this.toast.error(this.translate.instant('CLIENT_TASKS.CHANGE_ERROR'));
                    this.detail.reload();
                    this.nearest.reload();
                    this.scheduled.reload();
                    if (
                        this.adviceId() !== null &&
                        (task.recommendationId === this.adviceId() || this.linked.rows().some(item => item.id === task.id))
                    ) {
                        this.linked.reload();
                    }
                    if (task.dueAtUtc === null) {
                        this.tasks.reload();
                    }
                },
            });
    }
    public acknowledge(event: { recommendationId: RecommendationId; lastCommentId: RecommendationCommentId | null }): void {
        const current = this.selected.hasValue() ? this.selected.value() : null;
        if (current?.id === event.recommendationId) {
            this.advice.acknowledge(current, event.lastCommentId);
        }
    }
    public replied(reply: RecommendationComment): void {
        this.advice.replied(reply);
    }
    private replaceTask(task: ClientTask): void {
        const changes = {
            status: task.status,
            statusChangedAtUtc: task.statusChangedAtUtc,
            isOverdue: task.isOverdue,
            linkedMealId: task.linkedMealId ?? null,
            linkedMealDate: task.linkedMealDate ?? null,
            canViewMeals: task.canViewMeals,
        };
        const swap = (item: ClientTask): ClientTask => (item.id === task.id ? { ...item, ...changes } : item);
        this.tasks.patch(task.id, changes);
        this.linked.patch(task.id, changes);
        if (this.scheduled.hasValue() && this.scheduled.value().some(item => item.id === task.id)) {
            this.scheduled.set(this.scheduled.value().map(swap));
        }
        const detail = this.detail.hasValue() ? this.detail.value() : null;
        if (detail?.id === task.id) {
            this.detail.set(swap(detail));
        }
        if (!this.nearest.isLoading()) {
            this.nearest.reload();
        }
        this.taskChanges.next();
    }
}
