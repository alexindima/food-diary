import { computed, DestroyRef, inject, Injectable, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, map, timer } from 'rxjs';

import { withoutSetItem } from '../../../shared/lib/without-set-item';
import type { ClientTask, DietologistRecommendation, RecommendationComment } from '../../../shared/models/dietologist.data';
import { entityId, type RecommendationCommentId, type RecommendationId } from '../../../shared/models/semantics/entity-id';
import { CurrentLocalDayService } from '../../../shared/platform/current-local-day.service';
import { DIETOLOGIST_RELATIONSHIP_ACTIONS } from '../../dietologist/contracts/relationship-actions';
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
    public readonly advice = new RecommendationPages(
        () => this.archived(),
        (archived, page) => this.api.advicePage(page, { archived }),
    );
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
    public readonly loading = computed(
        () => this.advice.initial() || this.relationship.status() === 'loading' || this.nearest.status() === 'loading',
    );
    public readonly error = computed(() => this.relationship.error() ?? this.nearest.error());

    public selectWeek(offset: number): void {
        const next = offset === 0 ? this.today() : shiftDay(this.week().start, offset * WEEK_LENGTH);
        this.week.set(weekWindow(next));
        this.day.set(offset === 0 ? this.today() : null);
    }
    public open(adviceId: string | null = null, taskId: string | null = null, archive = this.archived()): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { recommendationId: adviceId, taskId, archive: archive ? '1' : null },
            queryParamsHandling: 'merge',
        });
    }
    public retry(): void {
        this.relationship.reload();
        this.nearest.reload();
    }
    public toggle(task: ClientTask): void {
        if (this.archived() || task.canChangeStatus !== true || task.status === 'Cancelled' || this.pending().has(task.id)) {
            return;
        }
        this.pending.update(ids => new Set(ids).add(task.id));
        this.api
            .changeTaskStatus(task.id, task.status === 'Open' ? 'Completed' : 'Open')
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
                },
            });
    }
    public acknowledge(event: { recommendationId: RecommendationId; lastCommentId: RecommendationCommentId | null }): void {
        const current = this.selected.hasValue() ? this.selected.value() : null;
        if (current?.id !== event.recommendationId || (current.isRead && current.hasUnreadReplies !== true)) {
            return;
        }
        this.api
            .markAsRead(current.id, event.lastCommentId ?? undefined)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.patchAdvice(current.id, { isRead: true, hasUnreadReplies: false });
                },
                error: () => this.toast.error(this.translate.instant('RECOMMENDATIONS.MARK_READ_ERROR')),
            });
    }
    public replied(reply: RecommendationComment): void {
        const row = this.advice.rows().find(item => item.id === reply.recommendationId);
        this.patchAdvice(reply.recommendationId, {
            lastCommentText: reply.text,
            lastCommentAtUtc: reply.createdAtUtc,
            lastCommentAuthorUserId: reply.authorUserId,
            lastCommentId: reply.id,
            commentCount: (row?.commentCount ?? 0) + 1,
        });
    }
    private patchAdvice(id: RecommendationId, patch: Partial<DietologistRecommendation>): void {
        this.advice.rows.update(items => items.map(item => (item.id === id ? { ...item, ...patch } : item)));
    }
    private replaceTask(task: ClientTask): void {
        const swap = (item: ClientTask): ClientTask => (item.id === task.id ? task : item);
        this.tasks.rows.update(items => items.map(swap));
        this.linked.rows.update(items => items.map(swap));
        if (this.scheduled.hasValue()) {
            this.scheduled.set(this.scheduled.value().map(swap));
        }
        if (this.detail.hasValue() && this.detail.value()?.id === task.id) {
            this.detail.set(task);
        }
        this.nearest.reload();
    }
}
