import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiInputComponent } from 'fd-ui-kit';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { PlanBuilderFacade } from '../../lib/builder/plan-builder.facade';
import { PersonalPlanFacade } from '../../lib/personal-plan.facade';
import { NAME_LIMIT } from '../../lib/recipe-plan.facade';
import { BuilderDayComponent } from './builder-day';
import { BuilderPreviewComponent } from './builder-preview';
import { BuilderSlotComponent } from './builder-slot';

@Component({
    selector: 'fd-meal-plan-builder-page',
    imports: [
        TranslatePipe,
        FormField,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiCardComponent,
        FdPageContainerDirective,
        PageHeaderComponent,
        PageBodyComponent,
        BuilderDayComponent,
        BuilderSlotComponent,
        BuilderPreviewComponent,
    ],
    templateUrl: './meal-plan-builder-page.html',
    styleUrl: './meal-plan-builder-page.scss',
    providers: [PersonalPlanFacade, PlanBuilderFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanBuilderPageComponent {
    protected readonly vm = inject(PlanBuilderFacade);
    protected readonly nameLimit = NAME_LIMIT;
}
