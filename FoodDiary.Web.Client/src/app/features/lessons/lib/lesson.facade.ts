import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { finalize, type Observable, of, Subject, takeUntil } from 'rxjs';

import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import type { LessonId } from '../../../shared/models/semantics/entity-id';
import { LessonService } from '../api/lesson.service';
import type { LessonDetail } from '../models/lesson.data';
import type { LessonListQuery } from './list/lesson-list-query';

@Injectable()
export class LessonFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly service = inject(LessonService);
    private readonly translate = inject(TranslateService);
    private readonly readingContext = signal<LessonListQuery | null>(null);
    private readonly selectedLessonId = signal<LessonId | null>(null);
    private readonly selectionChanged = new Subject<void>();
    private readonly markedReadIds = signal<Set<LessonId>>(new Set());
    private readonly selectedLessonResource = rxResource({
        params: () => this.selectedLessonId(),
        stream: ({ params }): Observable<LessonDetail | null> => {
            if (params === null || params.length === 0) {
                return of(null);
            }

            return this.service.getById(params);
        },
    });

    public readonly selectedLesson = computed(() => {
        const lesson = this.selectedLessonResource.hasValue() ? (this.selectedLessonResource.value() ?? null) : null;
        if (lesson === null) {
            return null;
        }

        return this.markedReadIds().has(lesson.id) ? { ...lesson, isRead: true } : lesson;
    });
    public readonly isDetailLoading = this.selectedLessonResource.isLoading;
    private readonly followingResource = rxResource({
        params: () => {
            const lesson = this.selectedLesson();
            const filters = this.readingContext();
            return filters !== null && lesson?.isRead === true
                ? { id: lesson.id, filters, locale: resolveTranslateLanguage(this.translate).replace(/[_-].*$/s, '') }
                : undefined;
        },
        stream: ({ params: { filters, locale } }) =>
            this.service.getAll({
                locale,
                category: filters.category ?? undefined,
                difficulty: filters.difficulty ?? undefined,
                search: filters.search.length > 0 ? filters.search : undefined,
                sort: filters.sort,
                unreadOnly: true,
                page: 1,
                pageSize: 1,
            }),
    });
    public readonly followingLesson = computed(() => {
        const next = this.followingResource.hasValue() ? this.followingResource.value().items[0] : null;
        return next !== null && next !== undefined && !next.isRead && next.id !== this.selectedLessonId() ? next : null;
    });
    public readonly hasDetailError = computed(() => this.selectedLessonResource.error() !== undefined);
    public readonly isLessonMissing = computed(() => {
        if (this.selectedLessonId() === null) {
            return true;
        }
        const error = this.selectedLessonResource.error();
        return error instanceof HttpErrorResponse && error.status === HTTP_STATUS.NotFound;
    });
    public readonly isMarkingRead = signal(false);
    public readonly markReadFailed = signal(false);

    public loadLesson(id: LessonId | null, filters?: LessonListQuery): void {
        if (id !== this.selectedLessonId()) {
            this.selectionChanged.next();
        }
        this.markReadFailed.set(false);
        this.readingContext.set(filters ?? null);
        this.selectedLessonId.set(id);
    }

    public retryLesson(): void {
        this.selectedLessonResource.reload();
    }

    public markRead(id: LessonId): void {
        if (this.isMarkingRead() || this.markedReadIds().has(id)) {
            return;
        }
        this.isMarkingRead.set(true);
        this.markReadFailed.set(false);
        this.service
            .markRead(id)
            .pipe(
                takeUntil(this.selectionChanged),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isMarkingRead.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.markedReadIds.update(current => new Set(current).add(id));
                },
                error: () => {
                    this.markReadFailed.set(true);
                },
            });
    }
}
