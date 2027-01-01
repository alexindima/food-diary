import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiCardFooterDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';

import type { MealPlanDetailHeaderViewModel } from '../../../../lib/meal-plan-view.mapper';

@Component({
    selector: 'fd-meal-plan-detail-header',
    imports: [
        FdUiCardFooterDirective,
        NgOptimizedImage,
        FdUiCardComponent,
        FdUiIconComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
    ],
    templateUrl: './meal-plan-detail-header.html',
    styleUrl: './meal-plan-detail-header.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanDetailHeaderComponent {
    public readonly range = input('');
    public readonly status = input('PREVIEW');
    public readonly current = input<number | null>(null);
    public readonly total = input(0);
    public readonly saved = input(false);
    public readonly createPlan = output();
    public readonly editDates = output();
    public readonly finishPlan = output();
    public readonly plan = input.required<MealPlanDetailHeaderViewModel>();
    public readonly pendingAction = input<'adopt' | 'delete' | null>(null);
    public readonly adoptPlan = output();
    public readonly shopping = output();
    public readonly deletePlan = output();
}
