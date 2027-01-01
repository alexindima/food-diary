import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { convertToParamMap, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiFocusWhenDirective,
    FdUiHintDirective,
    FdUiSelectComponent,
    type FdUiSelectOption,
    FdUiSwitchComponent,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { fdUiCoerceInputTextValue, FdUiInputComponent, type FdUiInputValue } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { merge, startWith } from 'rxjs';

import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import type { LessonId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { buildLessonCategoryOptions, buildLessonListItem, buildLessonListItems, buildLessonProgress } from '../../lib/lesson-view.mapper';
import { LessonListFacade } from '../../lib/list/lesson-list.facade';
import { readLessonListQuery, writeLessonListQuery } from '../../lib/list/lesson-list-query';
import { LESSON_LIST_QUERY_STATE } from '../../lib/list/lesson-list-query-state';
import { LessonListRouteStateFacade } from '../../lib/list/lesson-list-route-state.facade';
import { LessonsListFiltersComponent } from './lessons-list-sections/lessons-list-filters/lessons-list-filters';
import { LessonsListGridComponent } from './lessons-list-sections/lessons-list-grid/lessons-list-grid';
import { LessonsListProgressComponent } from './lessons-list-sections/lessons-list-progress/lessons-list-progress';
import { LessonsListSkeletonComponent } from './lessons-list-sections/lessons-list-skeleton/lessons-list-skeleton';
import { LESSONS_LIST_TOUR } from './lessons-list-tour';

function firstQueryValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

@Component({
    selector: 'fd-lessons-list-page',
    imports: [
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        PageBodyComponent,
        PageHeaderComponent,
        PageSkeletonComponent,
        LessonsListSkeletonComponent,
        FdPageContainerDirective,
        LessonsListFiltersComponent,
        LessonsListGridComponent,
        LessonsListProgressComponent,
        FdUiFocusWhenDirective,
        FdUiSwitchComponent,
        NgTemplateOutlet,
        FdUiPaginationComponent,
    ],
    templateUrl: './lessons-list-page.html',
    styleUrl: './lessons-list-page.scss',
    providers: [
        LessonListFacade,
        LessonListRouteStateFacade,
        { provide: LESSON_LIST_QUERY_STATE, useExisting: LessonListRouteStateFacade },
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonsListPageComponent {
    private readonly router = inject(Router);
    private readonly routeState = inject(LessonListRouteStateFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly translateService = inject(TranslateService);
    protected readonly facade = inject(LessonListFacade);
    protected readonly mobile = inject(ViewportService).isMobile;

    public readonly page = input(undefined, { transform: firstQueryValue });
    public readonly search = input(undefined, { transform: firstQueryValue });
    public readonly category = input(undefined, { transform: firstQueryValue });
    public readonly difficulty = input(undefined, { transform: firstQueryValue });
    public readonly sort = input(undefined, { transform: firstQueryValue });
    public readonly unread = input(undefined, { transform: firstQueryValue });
    private readonly translationChange = toSignal(
        merge(this.translateService.onLangChange, this.translateService.onTranslationChange).pipe(startWith(null)),
        { initialValue: null },
    );
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.loading(), !this.facade.initialLoading()));
    protected readonly progress = computed(() => {
        const page = this.facade.catalogue();
        return buildLessonProgress(page.readLessonCount, page.totalLessonCount);
    });
    protected readonly categories = computed(() => {
        this.translationChange();
        const page = this.facade.catalogue();
        return buildLessonCategoryOptions(page.availableCategories, page.categoryProgress ?? [], this.progress(), key =>
            this.translateService.instant(key),
        );
    });
    protected readonly lessons = computed(() => buildLessonListItems(this.facade.lessons(), this.categories()));
    protected readonly selectedCategory = computed(() => {
        const code = this.facade.categoryFilter();
        return this.categories().find(option => option.value?.toLowerCase() === code?.toLowerCase())?.value ?? code;
    });
    protected readonly searchQuery = this.facade.searchQuery;
    protected readonly difficultyFilter = this.facade.difficultyFilter;
    protected readonly sortOrder = this.facade.sortOrder;
    protected readonly difficultyOptions = computed<Array<FdUiSelectOption<string | null>>>(() => {
        this.translationChange();
        return [
            { value: null, label: this.translateService.instant('LESSONS.ALL_LEVELS') },
            { value: 'Beginner', label: this.translateService.instant('LESSONS.DIFFICULTY.Beginner') },
            { value: 'Intermediate', label: this.translateService.instant('LESSONS.DIFFICULTY.Intermediate') },
            { value: 'Advanced', label: this.translateService.instant('LESSONS.DIFFICULTY.Advanced') },
        ];
    });
    protected readonly sortOptions = computed<Array<FdUiSelectOption<'recommended' | 'shortest'>>>(() => {
        this.translationChange();
        return [
            { value: 'recommended', label: this.translateService.instant('LESSONS.SORT_RECOMMENDED') },
            { value: 'shortest', label: this.translateService.instant('LESSONS.SORT_SHORTEST') },
        ];
    });
    protected readonly searchExpanded = signal(false);
    protected readonly showMobileSearch = computed(() => this.mobile() && (this.searchExpanded() || this.searchQuery().length > 0));
    protected readonly filtersExpanded = signal(false);
    protected readonly hasFilters = computed(() => this.difficultyFilter() !== null || this.sortOrder() !== 'recommended');
    protected readonly nextLesson = computed(() => {
        const next = this.facade.page().nextLesson;
        return next !== null && next !== undefined
            ? buildLessonListItem(
                  next,
                  this.categories().find(option => option.value === next.category),
              )
            : null;
    });
    protected readonly selectedProgress = computed(
        () => this.categories().find(option => option.value === this.selectedCategory())?.progress ?? null,
    );
    protected readonly showHero = computed(() => {
        const progress = this.selectedProgress();
        return this.facade.showRecommendation() && progress !== null && (this.nextLesson() !== null || progress.read === progress.total);
    });
    protected readonly loading = computed(() => this.facade.isLoading() && (this.facade.pageIndex() === 0 || this.lessons().length === 0));
    protected readonly onlyRecommendation = computed(
        () =>
            this.nextLesson() !== null &&
            this.lessons().length === 0 &&
            !this.facade.unreadOnly() &&
            !this.facade.isLoading() &&
            !this.facade.hasLoadError(),
    );
    protected readonly canReset = computed(
        () => this.hasFilters() || this.facade.unreadOnly() || this.searchQuery().length > 0 || Boolean(this.selectedCategory()),
    );

    public constructor() {
        const routeQuery = computed(() =>
            readLessonListQuery(
                convertToParamMap({
                    page: this.page() ?? null,
                    search: this.search() ?? null,
                    category: this.category() ?? null,
                    difficulty: this.difficulty() ?? null,
                    sort: this.sort() ?? null,
                    unread: this.unread() ?? null,
                }),
            ),
        );
        this.routeState.bind(routeQuery);
    }

    protected filterByCategory(category: string | null): void {
        this.facade.updateFilters({ category });
    }

    protected updateSearch(value: FdUiInputValue): void {
        this.facade.updateFilters({ search: fdUiCoerceInputTextValue(value) });
    }

    protected resetFilters(): void {
        this.searchExpanded.set(false);
        this.filtersExpanded.set(false);
        this.facade.updateFilters({ category: null, difficulty: null, search: '', sort: 'recommended', unreadOnly: false });
    }

    protected updateDifficulty(value: string | null): void {
        this.facade.updateFilters({ difficulty: value });
    }

    protected updateSortOrder(value: 'recommended' | 'shortest' | null): void {
        this.facade.updateFilters({ sort: value === 'shortest' ? 'shortest' : 'recommended' });
    }

    protected openLesson(id: LessonId): void {
        void this.router.navigate(['/lessons', id], { queryParams: writeLessonListQuery(this.routeState.current()) });
    }

    protected startLessonsListTour(force = true): void {
        this.tourService.start(this.localizedTour.build(LESSONS_LIST_TOUR), { force });
    }
}
