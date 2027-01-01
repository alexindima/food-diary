import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardContentDirective, type FdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';

import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import type { CycleNutritionSummaryViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';
import { CycleNutritionComparisonComponent } from './cycle-nutrition-comparison';

@Component({
    selector: 'fd-cycle-nutrition-summary-card',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        NgOptimizedImage,
        RouterLink,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        SkeletonComponent,
        CycleNutritionComparisonComponent,
    ],
    templateUrl: './cycle-nutrition-summary-card.html',
    styleUrl: './cycle-nutrition-summary-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleNutritionSummaryCardComponent {
    public readonly loading = input.required<FdUiCardLoading>();
    public readonly summary = input.required<CycleNutritionSummaryViewModel | null>();
    public readonly consentRevoked = input(false);
    public readonly loadError = input<string | null>(null);
    public readonly retry = output();
}
