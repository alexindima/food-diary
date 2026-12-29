import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';

@Component({
    selector: 'fd-assistant-confirm',
    imports: [TranslatePipe, FdUiButtonComponent],
    templateUrl: './assistant-confirm.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantConfirmComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    public readonly label = input.required<string>();
    public readonly description = input.required<string>();
    public readonly confirmed = output();
    protected readonly open = signal(false);
}
