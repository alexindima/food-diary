import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, untracked, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { entityId, type LessonId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { LessonFacade } from '../../lib/lesson.facade';
import { buildLessonDetailView } from '../../lib/lesson-view.mapper';
import { readLessonListQuery, writeLessonListQuery } from '../../lib/list/lesson-list-query';
import { LessonDetailContentComponent } from './lesson-detail-sections/lesson-detail-content/lesson-detail-content';
import { LessonReaderSettingsComponent } from './lesson-detail-sections/lesson-reader-settings/lesson-reader-settings';
import { LESSON_DETAIL_TOUR } from './lesson-detail-tour';

@Component({
    selector: 'fd-lesson-detail-page',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        PageBodyComponent,
        PageHeaderComponent,
        FdPageContainerDirective,
        LessonDetailContentComponent,
        NgTemplateOutlet,
        LessonReaderSettingsComponent,
    ],
    templateUrl: './lesson-detail-page.html',
    styleUrl: './lesson-detail-page.scss',
    providers: [LessonFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonDetailPageComponent {
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    protected readonly facade = inject(LessonFacade);
    protected readonly mobile = inject(ViewportService).isMobile;

    public readonly id = input<string>();
    protected readonly lesson = computed(() => buildLessonDetailView(this.facade.selectedLesson()));

    protected readonly content = viewChild(LessonDetailContentComponent);
    protected readonly toolbarElement = viewChild<PageHeaderComponent, ElementRef<HTMLElement>>('toolbar', { read: ElementRef });
    public constructor() {
        effect(() => {
            const id = this.id();
            untracked(() => {
                const filters = readLessonListQuery(this.route.snapshot.queryParamMap);
                this.facade.loadLesson(id === undefined || id.trim().length === 0 ? null : entityId<'lesson'>(id), filters);
            });
        });
    }

    protected markRead(): void {
        const lesson = this.facade.selectedLesson();
        if (lesson !== null && !lesson.isRead) {
            this.facade.markRead(lesson.id);
        }
    }

    protected goBack(): void {
        const filters = readLessonListQuery(this.route.snapshot.queryParamMap);
        void this.router.navigate(['/lessons'], { queryParams: writeLessonListQuery(filters) });
    }

    protected openNext(id: LessonId): void {
        const filters = readLessonListQuery(this.route.snapshot.queryParamMap);
        void this.router.navigate(['/lessons', id], { queryParams: writeLessonListQuery(filters) });
    }

    protected startLessonDetailTour(force = true): void {
        this.tourService.start(this.localizedTour.build(LESSON_DETAIL_TOUR), { force });
    }
}
