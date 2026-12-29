import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiTextareaComponent } from 'fd-ui-kit';

import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';
import { type AssistantMemoryId, MEMORY_LENGTH, MEMORY_LIMIT } from '../models/nutrition-assistant.data';
import { AssistantConfirmComponent } from './assistant-confirm';

@Component({
    selector: 'fd-assistant-memory',
    imports: [FormField, TranslatePipe, FdUiButtonComponent, FdUiCardComponent, FdUiTextareaComponent, AssistantConfirmComponent],
    templateUrl: './assistant-memory.html',
    styleUrl: './assistant-memory.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantMemoryComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    protected readonly limit = MEMORY_LENGTH;
    protected readonly memories = computed(() => this.vm.state()?.memories ?? []);
    protected readonly editing = linkedSignal({ source: this.memories, computation: (): AssistantMemoryId | null => null });
    protected readonly model = linkedSignal({ source: this.memories, computation: () => ({ text: '' }) });
    protected readonly fields = form(this.model);
    protected readonly allowed = computed(() => this.vm.canChat() && this.vm.state()?.settings.memoryEnabled === true);
    protected readonly full = computed(() => this.memories().length >= MEMORY_LIMIT && this.editing() === null);
    protected readonly canSave = computed(() => !this.vm.busy() && this.allowed() && !this.full() && this.model().text.trim().length > 0);

    protected edit(id: AssistantMemoryId | null, text: string): void {
        this.editing.set(id);
        this.model.set({ text });
    }

    protected save(): void {
        if (!this.canSave()) {
            return;
        }
        const id = this.editing();
        this.vm.manage({ kind: 'saveMemory', text: this.model().text.trim(), ...(id === null ? {} : { id }) }, () => {
            this.edit(null, '');
        });
    }
}
