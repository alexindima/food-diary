import { type CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { aiEditableItemError } from '../../../../../shared/lib/ai-photo-edit.utils';
import type { AiEditItemDrop, AiEditItemUpdate, AiEditUnitOption, EditableAiItem } from '../ai-photo-result-lib/ai-photo-result.types';

let uniqueId = 0;

@Component({
    selector: 'fd-ai-photo-edit-list',
    imports: [DragDropModule, TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './ai-photo-edit-list.html',
    styleUrl: '../ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class AiPhotoEditListComponent {
    public readonly showErrors = input(false);

    protected readonly controlIdPrefix = `ai-photo-edit-${uniqueId++}`;

    public readonly items = input.required<EditableAiItem[]>();
    public readonly unitOptions = input.required<AiEditUnitOption[]>();

    public readonly itemDropped = output<AiEditItemDrop>();
    public readonly itemUpdated = output<AiEditItemUpdate>();
    public readonly itemRemoved = output<number>();
    public readonly itemAdded = output();

    protected readonly unitValues = computed(() => new Set(this.unitOptions().map(option => option.value)));
    protected readonly rows = computed(() =>
        this.items().map(item => {
            const name = item.name.trim();
            return {
                ...item,
                error: this.showErrors() ? aiEditableItemError(item) : null,
                removeName: name.length === 0 ? '?' : name,
            };
        }),
    );

    protected onDrop(event: CdkDragDrop<EditableAiItem[]>): void {
        this.itemDropped.emit({
            previousIndex: event.previousIndex,
            currentIndex: event.currentIndex,
        });
    }

    protected updateItem(index: number, field: AiEditItemUpdate['field'], value: string): void {
        this.itemUpdated.emit({ index, field, value });
    }
}
