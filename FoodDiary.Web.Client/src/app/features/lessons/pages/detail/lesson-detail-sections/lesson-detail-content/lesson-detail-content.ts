import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    type ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    type TemplateRef,
    untracked,
    viewChild,
    viewChildren,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
    FdUiDropdownComponent,
    FdUiLevelIndicatorComponent,
} from 'fd-ui-kit';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import type { LessonId } from '../../../../../../shared/models/semantics/entity-id';
import { scrollElementIntoView } from '../../../../../../shared/ui/scroll/scroll-element-into-view';
import { parseLessonArticle } from '../../../../lib/lesson-article';
import type { LessonDetailViewModel } from '../../../../lib/lesson-view.mapper';
import type { LessonSummary } from '../../../../models/lesson.data';
import { observeReadingPosition, type ReadingPosition } from '../../lesson-reader-position';
import { LessonDetailSkeletonComponent } from '../lesson-detail-skeleton/lesson-detail-skeleton';
import { LessonReaderActionsComponent } from '../lesson-reader-actions/lesson-reader-actions';
import { LessonReaderContentsComponent, TAKEAWAY_INDEX } from '../lesson-reader-contents/lesson-reader-contents';

@Component({
    selector: 'fd-lesson-detail-content',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiEmptyStateComponent,
        FdUiIconComponent,
        FdUiLevelIndicatorComponent,
        FdUiButtonComponent,
        FdUiDropdownComponent,
        LessonDetailSkeletonComponent,
        LessonReaderActionsComponent,
        LessonReaderContentsComponent,
    ],
    templateUrl: './lesson-detail-content.html',
    styleUrls: ['../../_lesson-reader-layout.scss', './lesson-detail-content.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonDetailContentComponent {
    private readonly injector = inject(Injector);
    private readonly root = viewChild<ElementRef<HTMLElement>>('readingArea');
    private readonly takeaway = viewChild<ElementRef<HTMLDetailsElement>>('takeaway');
    private readonly chapters = viewChildren<ElementRef<HTMLElement>>('chapter');
    public readonly isLoading = input.required<boolean>();
    public readonly lesson = input.required<LessonDetailViewModel | null>();
    public readonly isMarkingRead = input(false);
    public readonly markReadFailed = input(false);
    public readonly followingLesson = input<LessonSummary | null>(null);
    public readonly fontSize = input<number>();
    public readonly serif = input(false);
    public readonly toolbar = input<HTMLElement>();
    public readonly openNext = output<LessonId>();
    public readonly markRead = output();
    public readonly backToList = output();
    protected readonly takeawayIndex = TAKEAWAY_INDEX;
    private readonly lessonId = computed(() => this.lesson()?.id);
    private readonly html = computed(() => this.lesson()?.content ?? '');
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.lesson() !== null));
    protected readonly article = computed(() => parseLessonArticle(this.html()));
    protected readonly hasContents = computed(() => this.article().sections.length > 0 || this.article().takeaway !== null);
    private readonly firstSection = computed(() => (this.article().takeaway === null ? 0 : TAKEAWAY_INDEX));
    protected readonly position = linkedSignal<ReadingPosition>(() => ({
        active: this.firstSection(),
        progress: 0,
        toolbarHeight: 0,
        viewportHeight: 0,
    }));
    protected readonly active = computed(() => this.position().active);
    public readonly mobileMenu = viewChild<TemplateRef<unknown>>('mobileMenu');
    protected readonly indexOpen = signal(false);

    public constructor() {
        effect(() => {
            this.lessonId();
            this.indexOpen.set(false);
            const details = this.takeaway()?.nativeElement;
            if (details !== undefined) {
                details.open = false;
            }
        });
        effect(() => {
            this.fontSize();
            this.serif();
            untracked(() => {
                this.keepReadingPosition();
            });
        });
        afterRenderEffect(onCleanup => {
            const root = this.root()?.nativeElement;
            if (root === undefined) {
                return;
            }
            const headings = this.chapters().map(chapter => chapter.nativeElement);
            onCleanup(
                observeReadingPosition({ article: root, toolbar: this.toolbar(), headings, start: this.firstSection() }, value => {
                    this.position.update(previous =>
                        previous.active === value.active &&
                        previous.progress === value.progress &&
                        previous.toolbarHeight === value.toolbarHeight &&
                        previous.viewportHeight === value.viewportHeight
                            ? previous
                            : value,
                    );
                }),
            );
        });
    }

    protected jump(index: number): void {
        this.indexOpen.set(false);
        const details = this.takeaway()?.nativeElement;
        if (index === TAKEAWAY_INDEX && details !== undefined) {
            details.open = true;
        }
        const target = index === TAKEAWAY_INDEX ? details?.querySelector('summary') : this.chapters()[index]?.nativeElement;
        if (target !== null && target !== undefined) {
            target.focus({ preventScroll: true });
            scrollElementIntoView(target);
        }
    }

    private keepReadingPosition(): void {
        const heading = this.chapters()[this.active()]?.nativeElement;
        const viewport = heading?.closest<HTMLElement>('.fd-root__viewport');
        if (heading === undefined || viewport === undefined || viewport === null) {
            return;
        }
        const before = heading.getBoundingClientRect().top;
        afterNextRender(
            () => {
                if (heading.isConnected) {
                    viewport.scrollTop += heading.getBoundingClientRect().top - before;
                }
            },
            { injector: this.injector },
        );
    }
}
