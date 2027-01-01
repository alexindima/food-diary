import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { AdviceListComponent } from '../advice-list/advice-list';
import { PlanHeroComponent } from '../plan-hero/plan-hero';
import { RecommendationThreadComponent } from '../recommendation-thread/recommendation-thread';
import { TaskRowsComponent } from '../task-rows/task-rows';

@Component({
    selector: 'fd-plan-detail',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        SkeletonComponent,
        AdviceListComponent,
        PlanHeroComponent,
        RecommendationThreadComponent,
        TaskRowsComponent,
    ],
    templateUrl: './plan-detail.html',
    styleUrl: './plan-detail.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanDetailComponent {
    protected readonly plan = inject(RecommendationsPlanFacade);
    protected readonly record = computed(() => (this.plan.adviceId() !== null ? this.plan.selected : this.plan.detail));
    protected readonly cardLoading = computed(() =>
        fdUiCardLoading(
            this.record().isLoading(),
            this.plan.adviceId() !== null ? this.plan.selected.hasValue() : this.plan.detail.hasValue(),
        ),
    );
    protected readonly loaded = computed(() => {
        if (this.plan.adviceId() !== null) {
            return this.plan.selected.hasValue() && this.plan.selected.value() !== null;
        }
        return this.plan.detail.hasValue() && this.plan.detail.value() !== null;
    });
}
