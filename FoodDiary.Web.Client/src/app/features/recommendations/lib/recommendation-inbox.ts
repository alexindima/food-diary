import { computed, DestroyRef, inject, type Signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize, map, switchMap } from 'rxjs';

import type { DietologistRecommendation, RecommendationComment } from '../../../shared/models/dietologist.data';
import type { RecommendationCommentId, RecommendationId } from '../../../shared/models/semantics/entity-id';
import { RecommendationPages } from './recommendation-pages';
import type { RecommendationsFacade } from './recommendations.facade';

export function isUnread(item: DietologistRecommendation): boolean {
    return !item.isRead || item.hasUnreadReplies === true;
}

export class RecommendationInbox extends RecommendationPages<boolean, DietologistRecommendation> {
    private readonly destroy = inject(DestroyRef);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly confirmations = new Map<RecommendationId, { replied: boolean }>();

    public readonly unread = computed(() => this.rows().filter(isUnread).length);
    private readonly remaining = rxResource({
        params: () => (this.more() && this.unread() === 0 ? this.archived() : undefined),
        stream: ({ params }) => this.api.advicePage(1, { archived: params, unreadOnly: true }, 1).pipe(map(rows => rows.length > 0)),
    });
    public readonly hasUnread = computed(() => this.unread() > 0 || (this.remaining.hasValue() && this.remaining.value()));

    public constructor(
        private readonly archived: Signal<boolean>,
        private readonly api: RecommendationsFacade,
    ) {
        super(archived, (history, page) => api.advicePage(page, { archived: history }));
    }

    public acknowledge(item: DietologistRecommendation, visibleId: RecommendationCommentId | null): void {
        if (!isUnread(item) && (visibleId === null || item.lastCommentId === visibleId)) {
            return;
        }
        const id = item.id;
        const attempt = { replied: false };
        this.confirmations.set(id, attempt);
        this.api
            .markAsRead(id, visibleId ?? undefined)
            .pipe(
                // A 204 may also mean a newer reply has already superseded the visible one.
                switchMap(() => this.api.advicePage(1, { recommendationId: id })),
                takeUntilDestroyed(this.destroy),
                finalize(() => {
                    if (this.confirmations.get(id) === attempt) {
                        this.confirmations.delete(id);
                    }
                }),
            )
            .subscribe({
                next: ([latest]) => {
                    if (this.confirmations.get(id) !== attempt || latest?.id !== id) {
                        return;
                    }
                    // A delayed read confirmation must not replace a newer sent reply.
                    if (attempt.replied) {
                        this.refreshFirstPage();
                    } else {
                        this.patch(id, latest);
                    }
                    this.remaining.reload();
                },
                error: () => this.toast.error(this.translate.instant('RECOMMENDATIONS.MARK_READ_ERROR')),
            });
    }

    public replied(reply: RecommendationComment): void {
        if (this.archived()) {
            return;
        }
        const id = reply.recommendationId;
        const confirmation = this.confirmations.get(id);
        if (confirmation !== undefined) {
            confirmation.replied = true;
        }
        const row = this.rows().find(item => item.id === id);
        if (row !== undefined && row.lastCommentId !== reply.id) {
            this.patch(id, {
                lastCommentText: reply.text,
                lastCommentAtUtc: reply.createdAtUtc,
                lastCommentAuthorUserId: reply.authorUserId,
                lastCommentId: reply.id,
                commentCount: (row.commentCount ?? 0) + 1,
            });
        }
        // The server orders by activity, including discussions opened directly from the diary.
        this.refreshFirstPage();
    }
}
