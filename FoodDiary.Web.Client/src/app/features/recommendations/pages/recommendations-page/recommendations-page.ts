import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, type ElementRef, inject, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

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
    providers: [RecommendationsPlanFacade, RecommendationDraftsFacade],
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
    protected readonly showLists = computed(() => {
        const relation = this.plan.relationship;
        return (
            this.plan.archived() ||
            (relation.hasValue() && relation.value()?.status === 'Accepted') ||
            this.plan.advice.rows().length > 0 ||
            this.plan.advice.failed() ||
            this.plan.error() !== undefined ||
            (this.plan.nearest.hasValue() && this.plan.nearest.value() !== null)
        );
    });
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
        this.plan.open(null, null, this.inDetail() && this.plan.archived());
    }
}
