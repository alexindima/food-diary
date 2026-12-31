import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import type { DietologistInvitationId, UserId } from '../../../../shared/models/semantics/entity-id';

export type BulkRecipient = { id: UserId; invitationId: DietologistInvitationId; label: string; email: string | null };
export type BulkRecommendationReviewData = {
    recipients: readonly BulkRecipient[];
    text: string;
};

@Component({
    selector: 'fd-bulk-recommendation-review',
    imports: [TranslatePipe],
    templateUrl: './bulk-recommendation-review.html',
    styleUrl: './bulk-recommendation-review.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BulkRecommendationReviewComponent {
    public readonly data = input.required<BulkRecommendationReviewData>();
}
