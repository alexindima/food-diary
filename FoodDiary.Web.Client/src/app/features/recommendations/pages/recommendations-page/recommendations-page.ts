import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, type ElementRef, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { AdviceListComponent } from '../../components/advice-list/advice-list';
import { PlanDetailComponent } from '../../components/plan-detail/plan-detail';
import { PlanHeroComponent } from '../../components/plan-hero/plan-hero';
import { TaskWeekComponent } from '../../components/task-week/task-week';
import { RecommendationDraftsFacade } from '../../lib/recommendation-drafts.facade';
import { RecommendationsPlanFacade } from '../../lib/recommendations-plan.facade';
import { RECOMMENDATIONS_TOUR } from './recommendations-tour';

@Component({
    selector: 'fd-recommendations-page',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        PageBodyComponent,
        PageHeaderComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        FdPageContainerDirective,
        PlanDetailComponent,
        PlanHeroComponent,
        AdviceListComponent,
        TaskWeekComponent,
    ],
    templateUrl: './recommendations-page.html',
    styleUrl: './recommendations-page.scss',
    providers: [RecommendationsPlanFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecommendationsPageComponent {
    private readonly tour = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    protected readonly plan = inject(RecommendationsPlanFacade);
    private readonly focusTarget = viewChild<ElementRef<HTMLElement>>('focusTarget');
    protected readonly inDetail = computed(() => Boolean(this.plan.taskId()) || Boolean(this.plan.adviceId()));
    protected readonly title = computed(() => {
        if (this.plan.taskId() !== null) {
            return 'RECOMMENDATIONS.PLAN.TASK';
        }
        if (this.plan.adviceId() !== null) {
            return 'RECOMMENDATIONS.DISCUSSION.TITLE';
        }
        return this.plan.archived() ? 'RECOMMENDATIONS.PLAN.ARCHIVE' : 'RECOMMENDATIONS.TITLE';
    });
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.plan.initial() || this.plan.refreshing(), !this.plan.initial()));
    protected readonly cards = computed(() => (this.plan.archived() ? ['advice', 'week'] : ['hero', 'advice', 'week']));
    public constructor() {
        inject(RecommendationDraftsFacade)
            .detachedReplies.pipe(takeUntilDestroyed())
            .subscribe(reply => {
                this.plan.replied(reply);
            });
        afterRenderEffect(() => {
            this.plan.taskId();
            this.plan.adviceId();
            this.focusTarget()?.nativeElement.focus();
        });
    }
    protected startTour(): void {
        this.tour.start(this.localizedTour.build(RECOMMENDATIONS_TOUR), { force: true });
    }
    protected back(): void {
        this.plan.back();
    }
}
