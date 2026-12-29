import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent, FdUiSelectComponent, FdUiTextareaComponent } from 'fd-ui-kit';

import { ViewportService } from '../../../shared/platform/viewport.service';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';
import { MESSAGE_LENGTH } from '../models/nutrition-assistant.data';

@Component({
    selector: 'fd-assistant-composer',
    imports: [FormField, TranslatePipe, FdUiButtonComponent, FdUiCheckboxComponent, FdUiSelectComponent, FdUiTextareaComponent],
    templateUrl: './assistant-composer.html',
    styleUrl: './assistant-composer.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantComposerComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    protected readonly mobile = inject(ViewportService).isMobile;
    protected readonly vm = inject(NutritionAssistantFacade);
    private readonly editor = viewChild(FdUiTextareaComponent);
    private readonly dismissed = signal<string | undefined>(undefined);
    public readonly sending = output();
    protected readonly fields = form(this.vm.draft);
    protected readonly limit = MESSAGE_LENGTH;
    protected readonly missingDiary = computed(() => this.vm.draft().attachReport && this.vm.days() === 0);
    protected readonly once = computed(() => this.vm.draft().onceDiaryDays > 0);
    protected readonly hint = computed(() => {
        const last = this.vm.state()?.messages.at(-1);
        if (
            !this.vm.replyHints() ||
            this.vm.busy() ||
            this.vm.draft().text !== '' ||
            last?.role !== 'assistant' ||
            last.id === this.dismissed()
        ) {
            return null;
        }
        return last.suggestedReply;
    });

    protected useHintShortcut(event: KeyboardEvent): void {
        if (this.hint() === null || !isPlainKey(event)) {
            return;
        }
        if (event.key === 'Escape') {
            this.dismissed.set(this.vm.state()?.messages.at(-1)?.id);
        } else if (event.key === 'Tab') {
            event.preventDefault();
            this.insertHint();
        }
    }

    protected insertHint(): void {
        const hint = this.hint();
        if (hint === null) {
            return;
        }
        // The ellipsis marks where the user continues a sentence. It is not part of their answer.
        const text = hint.replace(/\s*(?:…|\.{3})$/u, ' ');
        this.vm.draft.update(current => ({ ...current, text }));
        this.editor()?.focus();
    }

    protected revealComposer(): void {
        if (this.mobile()) {
            this.host.nativeElement.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        }
    }

    protected send(): void {
        if (this.vm.canSend()) {
            this.sending.emit();
            this.vm.send();
        }
    }
}

function isPlainKey(event: KeyboardEvent): boolean {
    return !event.defaultPrevented && !event.isComposing && !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
}
