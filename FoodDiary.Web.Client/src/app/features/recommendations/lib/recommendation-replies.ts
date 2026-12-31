import { computed, DestroyRef, inject, linkedSignal, type Signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { merge, Subject, takeUntil } from 'rxjs';

import { SessionEventsService } from '../../../shared/auth/session-events.service';
import type { RecommendationComment } from '../../../shared/models/dietologist.data';
import type { RecommendationId } from '../../../shared/models/semantics/entity-id';
import { RecommendationsFacade } from './recommendations.facade';

type Reply = {
    text: string;
    sending: boolean;
    failed: boolean;
};

const emptyReply: Reply = { text: '', sending: false, failed: false };

export class RecommendationReplies {
    private readonly facade = inject(RecommendationsFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly sessions = inject(SessionEventsService);
    private readonly sessionChanged = merge(
        this.sessions.sessionEnded$,
        this.sessions.localSessionInvalidating$,
        this.sessions.authenticated$,
    );
    public readonly owner: Signal<string | null>;
    private readonly replies = linkedSignal({
        source: () => this.owner(),
        computation: () => new Map<RecommendationId, Reply>(),
    });

    public readonly draftIds = computed<ReadonlySet<RecommendationId>>(
        () => new Set([...this.replies()].filter(([, reply]) => reply.text.trim().length > 0).map(([id]) => id)),
    );
    private readonly detached = new Subject<RecommendationComment>();
    public readonly detachedReplies = this.detached.asObservable();
    private readonly delivered = new Subject<RecommendationComment>();
    public readonly sent = this.delivered.asObservable();

    public constructor(owner: () => string | null = () => null) {
        this.owner = computed(owner);
        // The route can be inactive during logout, even if the same account signs back in.
        this.sessionChanged.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.replies.set(new Map());
        });
    }

    public get(id: RecommendationId): Reply {
        return this.replies().get(id) ?? emptyReply;
    }

    public update(id: RecommendationId, text: string): void {
        const reply = this.get(id);
        if (!reply.sending && reply.text !== text) {
            this.set(id, { ...reply, text, failed: false });
        }
    }

    public send(id: RecommendationId, text: string, view: DestroyRef, notify: (comment: RecommendationComment) => void): void {
        const reply = this.get(id);
        if (reply.sending) {
            return;
        }

        // A send belongs to this account and conversation even when the mobile detail has been closed.
        const pending = { ...reply, text, sending: true, failed: false };
        this.set(id, pending);
        this.facade
            .createComment(id, { text: text.trim() })
            .pipe(takeUntil(this.sessionChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: comment => {
                    if (this.get(id) === pending) {
                        this.set(id, emptyReply);
                        this.delivered.next(comment);
                        if (view.destroyed) {
                            this.detached.next(comment);
                        } else {
                            notify(comment);
                        }
                    }
                },
                error: () => {
                    if (this.get(id) === pending) {
                        this.set(id, { ...pending, sending: false, failed: true });
                    }
                },
            });
    }

    private set(id: RecommendationId, reply: Reply): void {
        this.replies.update(replies => {
            const next = new Map(replies);
            if (reply.text === '') {
                next.delete(id);
            } else {
                next.set(id, reply);
            }
            return next;
        });
    }
}
