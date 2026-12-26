import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import type { LessonId } from '../../../../../../shared/models/semantics/entity-id';
import type { LessonSummary } from '../../../../models/lesson.data';

@Component({
    selector: 'fd-lesson-reader-actions',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './lesson-reader-actions.html',
    styleUrl: './lesson-reader-actions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonReaderActionsComponent {
    public readonly isRead = input.required<boolean>();
    public readonly isMarkingRead = input(false);
    public readonly markReadFailed = input(false);
    public readonly followingLesson = input<LessonSummary | null>(null);
    public readonly hasTakeaway = input(false);

    public readonly openNext = output<LessonId>();
    public readonly markRead = output();
    public readonly backToList = output();
    public readonly showTakeaway = output();
}
