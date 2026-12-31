import { computed, DestroyRef, inject, linkedSignal, type Signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import type { RecommendationComment } from '../../../shared/models/dietologist.data';
import type { RecommendationId } from '../../../shared/models/semantics/entity-id';
import type { RecommendationReplies } from './recommendation-replies';
import { RecommendationsFacade } from './recommendations.facade';

type Earlier = {
    data: RecommendationComment[];
    next: number | null;
    loading: boolean;
    failed: boolean;
};

function uniqueComments(comments: RecommendationComment[]): RecommendationComment[] {
    return Array.from(new Map(comments.map(comment => [comment.id, comment])).values());
}

export class RecommendationMessages {
    private readonly facade = inject(RecommendationsFacade);
    private readonly destroy = inject(DestroyRef);
    private readonly first = rxResource({
        params: () => ({ id: this.id(), paged: this.paged(), owner: this.replies.owner() }),
        stream: ({ params }) =>
            params.paged
                ? this.facade.getCommentPage(params.id, 1).pipe(
                      map(page => ({
                          data: [...page.data].reverse(),
                          next: page.page < page.totalPages ? page.page + 1 : null,
                      })),
                  )
                : this.facade.getComments(params.id).pipe(map(data => ({ data, next: null }))),
    });
    private readonly latest = computed(() => (this.first.hasValue() ? this.first.value() : undefined));
    public readonly loading = this.first.isLoading;
    public readonly failed = computed(() => this.first.error() !== undefined);
    public readonly earlier = linkedSignal({
        source: this.latest,
        computation: (page): Earlier => ({ data: [], next: page?.next ?? null, loading: false, failed: false }),
    });
    private readonly sent = linkedSignal({
        source: () => ({ account: this.replies.owner(), id: this.id() }),
        computation: (): RecommendationComment[] => [],
    });

    public readonly comments = computed(() => {
        const page = this.latest();
        if (page === undefined) {
            return [];
        }
        // A new reply can move a message between two pages while the reader loads earlier messages.
        return uniqueComments([...this.earlier().data, ...page.data, ...this.sent()]);
    });

    public readonly opened = computed(() => {
        const page = this.latest();
        return page !== undefined && this.paged() ? { recommendationId: this.id(), lastCommentId: page.data.at(-1)?.id ?? null } : null;
    });

    public constructor(
        private readonly id: Signal<RecommendationId>,
        private readonly paged: Signal<boolean>,
        private readonly replies: RecommendationReplies,
    ) {
        this.replies.sent.pipe(takeUntilDestroyed(this.destroy)).subscribe(comment => {
            if (comment.recommendationId === this.id()) {
                this.sent.update(comments => [...comments, comment]);
            }
        });
    }

    public retry(): void {
        this.first.reload();
    }

    public loadEarlier(): void {
        const state = this.earlier();
        if (state.loading || state.next === null) {
            return;
        }
        const pending = { ...state, loading: true, failed: false };
        this.earlier.set(pending);
        this.facade
            .getCommentPage(this.id(), state.next)
            .pipe(takeUntilDestroyed(this.destroy))
            .subscribe({
                next: page => {
                    if (this.earlier() === pending) {
                        this.earlier.set({
                            data: [...page.data].reverse().concat(state.data),
                            next: page.page < page.totalPages ? page.page + 1 : null,
                            loading: false,
                            failed: false,
                        });
                    }
                },
                error: () => {
                    if (this.earlier() === pending) {
                        this.earlier.set({ ...state, failed: true });
                    }
                },
            });
    }
}
