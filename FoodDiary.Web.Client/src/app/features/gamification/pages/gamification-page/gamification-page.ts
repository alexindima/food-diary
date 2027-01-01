import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
    FdUiIconComponent,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { GamificationFacade } from '../../lib/gamification.facade';
import { buildBadgeCollection } from '../../lib/gamification-badge-view';
import { GamificationHabitPathComponent } from '../gamification-page-sections/habit-path/gamification-habit-path';
import { GamificationSkeletonComponent } from '../gamification-page-sections/habit-path/gamification-skeleton';
import { GAMIFICATION_TOUR } from './gamification-tour';

@Component({
    selector: 'fd-gamification-page',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        PageHeaderComponent,
        PageBodyComponent,
        PageSkeletonComponent,
        FdPageContainerDirective,
        GamificationHabitPathComponent,
        GamificationSkeletonComponent,
    ],
    templateUrl: './gamification-page.html',
    styleUrl: './gamification-page.scss',
    providers: [GamificationFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GamificationPageComponent {
    private readonly facade = inject(GamificationFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);

    protected readonly cardLoading = computed(() => fdUiCardLoading(this.facade.isLoading(), this.facade.hasProgress()));
    protected readonly hasError = computed(() => !this.facade.isLoading() && this.facade.hasError());
    protected readonly currentStreak = this.facade.currentStreak;
    protected readonly longestStreak = this.facade.longestStreak;
    protected readonly totalMealsLogged = this.facade.totalMealsLogged;
    private readonly language = injectCurrentLanguage();
    protected readonly collection = computed(() =>
        buildBadgeCollection(this.facade.badges(), this.currentStreak(), this.totalMealsLogged(), this.language()),
    );
    protected readonly showSummary = computed(() => this.cardLoading() !== 'initial' && !this.hasError() && this.collection().total > 0);

    public constructor() {
        this.facade.initialize();
    }

    protected retryLoad(): void {
        this.facade.initialize();
    }

    protected startGamificationTour(force = true): void {
        this.tourService.start(this.localizedTour.build(GAMIFICATION_TOUR), { force });
    }
}
