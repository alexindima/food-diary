import { type CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective, FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { aiEditableItemError } from '../../../../../shared/lib/ai-photo-edit.utils';
import type {
    EditableAiItem,
    PhotoAiEditItemDrop,
    PhotoAiEditItemUpdate,
    ResolutionOptionView,
    UnitOptionView,
} from '../meal-photo-recognition-dialog-lib/meal-photo-recognition-dialog.types';

@Component({
    selector: 'fd-meal-photo-edit-list',
    imports: [FdUiCardSurfaceDirective, DragDropModule, TranslatePipe, FdUiButtonComponent, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './meal-photo-edit-list.html',
    styleUrl: '../meal-photo-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class MealPhotoEditListComponent {
    public readonly showErrors = input(false);
    public readonly items = input.required<EditableAiItem[]>();
    public readonly unitOptions = input.required<readonly UnitOptionView[]>();
    public readonly resolutionOptions = input.required<readonly ResolutionOptionView[]>();

    protected readonly itemErrors = computed(() => (this.showErrors() ? this.items().map(item => aiEditableItemError(item)) : []));

    public readonly itemDropped = output<PhotoAiEditItemDrop>();
    public readonly itemUpdated = output<PhotoAiEditItemUpdate>();
    public readonly itemRemoved = output<number>();
    public readonly itemAdded = output();

    protected onDrop(event: CdkDragDrop<EditableAiItem[]>): void {
        this.itemDropped.emit({
            previousIndex: event.previousIndex,
            currentIndex: event.currentIndex,
        });
    }

    protected updateItem(index: number, field: PhotoAiEditItemUpdate['field'], value: string): void {
        this.itemUpdated.emit({ index, field, value });
    }
}
