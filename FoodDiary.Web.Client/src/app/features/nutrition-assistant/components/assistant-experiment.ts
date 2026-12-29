import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiTextareaComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { parseLocalDateInputValue } from '../../../shared/lib/local-date.utils';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';
import { EXPERIMENT_LENGTH, FEEDBACK_LENGTH } from '../models/nutrition-assistant.data';
import { AssistantConfirmComponent } from './assistant-confirm';

@Component({
    selector: 'fd-assistant-experiment',
    imports: [TranslatePipe, FormField, FdUiButtonComponent, FdUiCardComponent, FdUiTextareaComponent, AssistantConfirmComponent],
    templateUrl: './assistant-experiment.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantExperimentComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    private readonly language = injectCurrentLanguage();
    protected readonly experiment = computed(() => this.vm.state()?.experiment ?? null);
    protected readonly limit = computed(() => (this.experiment() !== null ? FEEDBACK_LENGTH : EXPERIMENT_LENGTH));
    protected readonly due = computed(() => {
        const day = parseLocalDateInputValue(this.experiment()?.dueDate ?? '');
        return day === null ? '' : new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'long' }).format(day);
    });
    protected readonly model = linkedSignal({
        source: () => this.experiment()?.text,
        computation: () => ({ text: '' }),
    });
    protected readonly fields = form(this.model);

    protected readonly hasText = computed(() => this.model().text.trim().length > 0);

    protected save(): void {
        const text = this.model().text.trim();
        if (text.length > 0 && text.length <= this.limit()) {
            this.vm.manage({ kind: this.experiment() !== null ? 'feedback' : 'startExperiment', text }, () => {
                this.model.set({ text: '' });
            });
        }
    }
}
