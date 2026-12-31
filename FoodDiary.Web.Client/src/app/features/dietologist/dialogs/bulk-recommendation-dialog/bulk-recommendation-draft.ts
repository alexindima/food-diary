import { computed, signal } from '@angular/core';

import type { BulkRecommendationResult, ClientSummary } from '../../../../shared/models/dietologist.data';
import type { DietologistInvitationId, UserId } from '../../../../shared/models/semantics/entity-id';
import type { BulkRecipient, BulkRecommendationReviewData } from '../bulk-recommendation-review/bulk-recommendation-review';

export const MAX_BULK_RECIPIENTS = 100;

/** Owned by the directory page. Closing the dialog must not forget a dispatch whose response was lost. */
export class BulkRecommendationDraft {
    public readonly message = signal({ text: '' });
    public readonly selected = signal<ReadonlyMap<UserId, DietologistInvitationId>>(new Map());
    public readonly isDirty = computed(() => this.message().text.length > 0 || this.selected().size > 0);
    public readonly failedOnly = signal(false);
    private readonly pending = new Map<string, string>();

    public reconcile(clients: readonly ClientSummary[]): void {
        const current = this.selected();
        const eligible = clients.filter(
            client => current.get(client.userId) === client.invitationId && Object.values(client.permissions).some(Boolean),
        );
        this.selected.set(new Map(eligible.map(client => [client.userId, client.invitationId])));
    }

    public toggle(recipient: BulkRecipient, checked: boolean): void {
        const next = new Map(this.selected());
        if (checked) {
            if (next.size >= MAX_BULK_RECIPIENTS) {
                return;
            }
            next.set(recipient.id, recipient.invitationId);
        } else {
            next.delete(recipient.id);
        }
        this.failedOnly.set(false);
        this.selected.set(next);
    }

    public begin(review: BulkRecommendationReviewData): string {
        const fingerprint = this.fingerprint(review);
        const key = this.pending.get(fingerprint) ?? crypto.randomUUID();
        this.pending.set(fingerprint, key);
        return key;
    }

    public complete(review: BulkRecommendationReviewData, result: BulkRecommendationResult): number | null {
        const fingerprint = this.fingerprint(review);
        const recipients = new Map(result.recipients.map(item => [item.clientUserId, item.succeeded]));
        if (
            result.idempotencyKey !== this.pending.get(fingerprint) ||
            recipients.size !== review.recipients.length ||
            result.recipients.length !== recipients.size ||
            review.recipients.some(item => !recipients.has(item.id))
        ) {
            return null;
        }

        this.pending.delete(fingerprint);
        const failed = review.recipients.filter(item => recipients.get(item.id) === false);
        this.selected.set(new Map(failed.map(item => [item.id, item.invitationId])));
        this.failedOnly.set(failed.length > 0);
        return failed.length;
    }

    private fingerprint(review: BulkRecommendationReviewData): string {
        const identities = review.recipients.map(item => [item.id, item.invitationId] as const).sort(([a], [b]) => a.localeCompare(b));
        return JSON.stringify([review.text, identities]);
    }
}
