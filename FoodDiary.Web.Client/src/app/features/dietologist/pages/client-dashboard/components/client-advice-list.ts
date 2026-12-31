import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { ClientTask, DietologistRecommendation, RecommendationComment } from '../../../../../shared/models/dietologist.data';
import type { RecommendationCommentId, RecommendationId } from '../../../../../shared/models/semantics/entity-id';
import { RecommendationThreadComponent } from '../../../../recommendations/contracts/recommendation-thread';
import { ClientMealLinkComponent } from './client-meal-link';

@Component({
    selector: 'fd-client-advice-list',
    imports: [
        ClientMealLinkComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiIconComponent,
        RecommendationThreadComponent,
        SkeletonComponent,
        TranslatePipe,
        UserDateTimePipe,
    ],
    templateUrl: './client-advice-list.html',
    styleUrl: '../client-dashboard-sections.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientAdviceListComponent {
    public readonly recommendations = input.required<readonly DietologistRecommendation[]>();
    public readonly selectedTopic = input.required<DietologistRecommendation | null>();
    public readonly busy = input.required<boolean>();
    public readonly hasMore = input.required<boolean>();
    public readonly shareMeals = input.required<boolean>();
    public readonly relatedTasks = input.required<readonly ClientTask[]>();
    public readonly relatedBusy = input(false);
    public readonly moreRelated = input(false);
    public readonly loadRelated = output();
    public readonly loadMore = output();
    public readonly discussionSelected = output<RecommendationId>();
    public readonly backRequested = output();
    public readonly mealSelected = output<DietologistRecommendation>();
    public readonly taskSelected = output<ClientTask>();
    public readonly taskRequested = output<RecommendationId>();
    public readonly opened = output<{ recommendationId: RecommendationId; lastCommentId: RecommendationCommentId | null }>();
    public readonly replied = output<RecommendationComment>();
    protected readonly locale = injectCurrentLanguage();
}
