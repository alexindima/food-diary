import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiMenuComponent, FdUiMenuItemComponent, FdUiMenuTriggerDirective } from 'fd-ui-kit';

import { PlanBuilderFacade } from '../../lib/builder/plan-builder.facade';
import { BuilderNutritionComponent } from './builder-nutrition';

@Component({
    selector: 'fd-builder-day',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        BuilderNutritionComponent,
    ],
    templateUrl: './builder-day.html',
    styleUrl: './builder-day.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuilderDayComponent {
    protected readonly vm = inject(PlanBuilderFacade);
}
