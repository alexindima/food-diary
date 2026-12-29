import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { ErrorStateComponent } from '../../../components/shared/error-state/error-state';
import { PageSkeletonComponent } from '../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../components/shared/skeleton/skeleton';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';

@Component({
    selector: 'fd-assistant-unavailable',
    imports: [
        RouterLink,
        TranslatePipe,
        FdUiCardComponent,
        FdUiIconComponent,
        PageSkeletonComponent,
        ErrorStateComponent,
        SkeletonComponent,
    ],
    templateUrl: './assistant-unavailable.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantUnavailableComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
}
