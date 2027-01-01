import { ChangeDetectionStrategy, Component, computed, input, linkedSignal, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import type { FoodClarification, FoodClarificationOption } from '../../../../shared/models/ai.data';
@Component({
    selector: 'fd-ai-clarifications',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './ai-clarifications.html',
    styleUrl: './ai-clarifications.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AiClarificationsComponent {
    public readonly questions = input.required<FoodClarification[]>();
    public readonly recognitionId = input<string | null>();
    public readonly answered = output<{ step: number; choice: FoodClarificationOption }>();
    protected readonly step = linkedSignal({ source: this.recognitionId, computation: () => 0 });
    protected readonly question = computed(() => this.questions()[this.step()]);
    protected advance(choice?: FoodClarificationOption): void {
        if (choice !== undefined) {
            this.answered.emit({ step: this.step(), choice });
        }
        this.step.update(n => n + 1);
    }
}
