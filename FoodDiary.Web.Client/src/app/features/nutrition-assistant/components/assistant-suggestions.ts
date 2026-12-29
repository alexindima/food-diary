import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { AssistantActionsComponent } from '../actions/assistant-actions';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';
import { MEMORY_LIMIT } from '../models/nutrition-assistant.data';

@Component({
    selector: 'fd-assistant-suggestions',
    imports: [TranslatePipe, FdUiButtonComponent, AssistantActionsComponent],
    templateUrl: './assistant-suggestions.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantSuggestionsComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    protected readonly latest = computed(() => this.vm.state()?.messages.at(-1));
    protected readonly memory = computed(() => {
        const value = this.latest()?.suggestedMemory;
        const state = this.vm.state();
        return value !== null &&
            value !== undefined &&
            state?.settings.memoryEnabled === true &&
            state.memories.length < MEMORY_LIMIT &&
            !state.memories.some(item => item.text === value)
            ? value
            : null;
    });
    protected readonly experiment = computed(() => {
        const state = this.vm.state();
        return state?.settings.memoryEnabled === true && state.experiment === null ? this.latest()?.suggestedExperiment : null;
    });
}
