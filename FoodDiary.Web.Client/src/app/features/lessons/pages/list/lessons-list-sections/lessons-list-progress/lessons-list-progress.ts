import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardFooterDirective, FdUiCardSurfaceDirective, FdUiLevelIndicatorComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { LessonId } from '../../../../../../shared/models/semantics/entity-id';
import type { LessonListItemViewModel, LessonProgressViewModel } from '../../../../lib/lesson-view.mapper';

@Component({
    selector: 'fd-lessons-list-progress',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardFooterDirective,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiLevelIndicatorComponent,
    ],
    templateUrl: './lessons-list-progress.html',
    styleUrl: './lessons-list-progress.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonsListProgressComponent {
    public readonly progress = input.required<LessonProgressViewModel | null>();
    public readonly nextLesson = input.required<LessonListItemViewModel | null>();
    public readonly inCategory = input(false);
    public readonly resetCategory = output();
    public readonly lessonOpen = output<LessonId>();
    protected readonly headingKey = computed(() => (this.progress()?.read === 0 ? 'LESSONS.START_LEARNING' : 'LESSONS.CONTINUE_LEARNING'));
}
