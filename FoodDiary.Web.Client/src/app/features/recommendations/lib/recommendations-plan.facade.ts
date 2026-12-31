import { Location } from '@angular/common';
import { computed, DestroyRef, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, map, timer } from 'rxjs';

import { withoutSetItem } from '../../../shared/lib/without-set-item';
import type { ClientTask, RecommendationComment } from '../../../shared/models/dietologist.data';
import { entityId, type RecommendationCommentId, type RecommendationId } from '../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../dietologist/contracts/relationship-actions';
import { RecommendationInbox } from './recommendation-inbox';
import { RecommendationPages } from './recommendation-pages';
import { adviceTitle, shiftDay, WEEK_LENGTH, weekWindow } from './recommendation-view';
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
    public readonly today = inject(CurrentLocalDayService).today;
    private readonly query = toSignal(this.route.queryParamMap, { requireSync: true });

    public readonly now = toSignal(timer(0, CLOCK_INTERVAL).pipe(map(() => Date.now())), { initialValue: Date.now() });
    public readonly archived = computed(() => this.query().get('archive') === '1');
    public readonly taskId = computed(() => this.query().get('taskId'));
    public readonly adviceId = computed(() => (this.taskId() !== null ? null : this.query().get('recommendationId')));
    public readonly week = linkedSignal(() => weekWindow(this.today()));
    public readonly day = linkedSignal<Date | null>(() => this.today());
    public readonly pending = signal<ReadonlySet<string>>(new Set());
    public readonly relationship = rxResource({
        params: () => (this.archived() ? undefined : true),
        stream: () => this.connection.getRelationship(),
    });
    public readonly advice = new RecommendationInbox(this.archived, this.api);
    public readonly tasks = new RecommendationPages(
        () => this.archived(),
        (archived, page) => this.api.taskPage(page, archived ? { archived } : { archived, undatedOnly: true }),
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
        stream: ({ params }) => this.api.taskPage(1, { taskId: entityId<'client-task'>(params) }).pipe(map(items => items[0] ?? null)),
    });
    public readonly nearest = rxResource({
        params: () => (this.archived() ? undefined : true),
        stream: () => this.api.taskPage(1, { archived: false, openOnly: true }, 1).pipe(map(items => items[0] ?? null)),
    });
    public readonly scheduled = rxResource({
        params: () => (this.archived() ? undefined : this.week()),
        stream: ({ params: { fromUtc, toUtc } }) => this.api.getMyTasks({ archived: false, fromUtc, toUtc }),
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
        stream: () => this.api.taskPage(1, { archived: false }, 1).pipe(map(items => items.length > 0)),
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
    public readonly loading = computed(
        () =>
            this.advice.initial() ||
            this.relationship.status() === 'loading' ||
            this.nearest.status() === 'loading' ||
            (this.checkHistory() && !this.hasTaskHistory() && !this.history.hasValue()),
    );
    public readonly error = computed(() => this.relationship.error() ?? this.nearest.error());

    public selectWeek(offset: number): void {
        const next = offset === 0 ? this.today() : shiftDay(this.week().start, offset * WEEK_LENGTH);
        this.week.set(weekWindow(next));
        this.day.set(offset === 0 ? this.today() : null);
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
        this.nearest.reload();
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
        const change = Boolean(task.mealType)
            ? this.api.changeTaskStatus(task.id, status, task.statusChangedAtUtc)
            : this.api.changeTaskStatus(task.id, status);
        change
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.pending.update(ids => withoutSetItem(ids, task.id));
                }),
            )
            .subscribe({
                next: updated => {
                    this.replaceTask({
                        ...task,
                        ...updated,
                        dietologistFirstName: task.dietologistFirstName,
                        dietologistLastName: task.dietologistLastName,
                    });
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
        const swap = (item: ClientTask): ClientTask => (item.id === task.id ? task : item);
        this.tasks.patch(task.id, task);
        this.linked.patch(task.id, task);
        if (this.scheduled.hasValue()) {
            this.scheduled.set(this.scheduled.value().map(swap));
        }
        if (this.detail.hasValue() && this.detail.value()?.id === task.id) {
            this.detail.set(task);
        }
        this.nearest.reload();
    }
}
