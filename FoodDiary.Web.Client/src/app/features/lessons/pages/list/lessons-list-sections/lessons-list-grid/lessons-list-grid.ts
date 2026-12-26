import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiLoaderComponent } from 'fd-ui-kit/loader/fd-ui-loader';

import type { LessonId } from '../../../../../../shared/models/semantics/entity-id';
import type { LessonListItemViewModel } from '../../../../lib/lesson-view.mapper';

@Component({
    selector: 'fd-lessons-list-grid',
    imports: [FdUiButtonComponent, TranslatePipe, FdUiIconComponent, FdUiLoaderComponent],
    templateUrl: './lessons-list-grid.html',
    styleUrl: './lessons-list-grid.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonsListGridComponent {
    public readonly isLoading = input.required<boolean>();
    public readonly lessons = input.required<LessonListItemViewModel[]>();
    public readonly canReset = input(false);
    public readonly hasError = input(false);
    public readonly hasNext = input(false);

    public readonly lessonOpen = output<LessonId>();
    public readonly resetFilters = output();
    public readonly retry = output();
}
