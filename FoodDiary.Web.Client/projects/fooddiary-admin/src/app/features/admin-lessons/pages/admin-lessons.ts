import { DOCUMENT } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    input,
    linkedSignal,
    PendingTasks,
    signal,
} from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiConfirmDialogComponent } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { concatMap, filter, finalize, from, type Observable, switchMap, tap } from 'rxjs';

import { AdminCatalogFilterComponent, matchesAdminCatalog } from '../../../shared/catalog/admin-catalog-filter';
import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { AdminLocalizationService } from '../../../shared/i18n/admin-localization.service';
import { AdminUtcDateTimePipe } from '../../../shared/i18n/admin-utc-date-time.pipe';
import { adminId, adminUtcInstant } from '../../../shared/models/semantics/admin-meaning';
import { navigateToAdminPage, restoreAdminPage } from '../../../shared/period/admin-pagination';
import { adminPage, firstAdminQueryValue } from '../../../shared/period/admin-query';
import {
    AdminDataTableComponent,
    adminTableInstant,
    type AdminTableValue,
    createAdminLocalTable,
} from '../../../shared/table/admin-data-table';
import { AdminDataTableRowComponent } from '../../../shared/table/admin-data-table-row';
import { AdminLessonEditDialogComponent } from '../dialogs/admin-lesson-edit-dialog';
import { AdminLessonsFacade } from '../lib/admin-lessons.facade';
import { categoryCatalog, categoryOptions } from '../lib/lesson-categories';
import { exportLesson, type LessonImportMessage, readLessonFilesAsync } from '../lib/lesson-import';
import type { AdminLesson, AdminLessonDialogData, AdminLessonsImportRequest } from '../models/admin-lesson.data';

const DEFAULT_ESTIMATED_READ_MINUTES = 5;
const EXPORT_DATE_LENGTH = 10;

@Component({
    selector: 'fd-admin-lessons',
    imports: [
        AdminDataTableComponent,
        AdminDataTableRowComponent,
        AdminUtcDateTimePipe,
        AdminCatalogFilterComponent,
        AdminLoadErrorComponent,
        FdUiPaginationComponent,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
    ],
    templateUrl: './admin-lessons.html',
    styleUrl: './admin-lessons.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLessonsComponent {
    private readonly lessonsFacade = inject(AdminLessonsFacade);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly translate = inject(TranslateService);
    private readonly language = inject(AdminLocalizationService).language;
    private readonly destroyRef = inject(DestroyRef);
    private readonly pendingTasks = inject(PendingTasks);
    private readonly document = inject(DOCUMENT);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);

    protected readonly lessonsTable = createAdminLocalTable<AdminLesson>(
        'lessons',
        'ADMIN_NAV.LESSONS',
        [
            ['title', 'ADMIN_LESSONS.TITLE', 'title'],
            ['locale', 'ADMIN_LESSONS.LOCALE', 'locale'],
            ['category', 'ADMIN_LESSONS.CATEGORY', (row): AdminTableValue => this.categoryName(row)],
            ['difficulty', 'ADMIN_LESSONS.DIFFICULTY', 'difficulty'],
            ['estimatedReadMinutes', 'ADMIN_LESSONS.READ_MIN', 'estimatedReadMinutes'],
            ['sortOrder', 'ADMIN_LESSONS.ORDER', 'sortOrder'],
            ['isPublished', 'ADMIN_LESSONS.PUBLICATION_TITLE', (row): AdminTableValue => row.isPublished ?? true],
            ['completedCount', 'ADMIN_LESSONS.COMPLETED', (row): AdminTableValue => row.completedCount ?? 0, 'desc'],
            [
                'updated',
                'ADMIN_LESSONS.UPDATED',
                (row): AdminTableValue => adminTableInstant(row.modifiedOnUtc ?? row.createdOnUtc),
                'desc',
            ],
            ['actions', 'ADMIN_LESSONS.ACTIONS'],
        ],
        () => {
            this.goToPage(0);
        },
    );

    public readonly page = input(undefined, { transform: firstAdminQueryValue });
    public readonly search = input(undefined, { transform: firstAdminQueryValue });
    public readonly locale = input(undefined, { transform: firstAdminQueryValue });
    public readonly category = input(undefined, { transform: firstAdminQueryValue });
    public readonly state = input(undefined, { transform: firstAdminQueryValue });
    private readonly reloadVersion = signal(0);
    private readonly lessonsResource = rxResource({
        params: this.reloadVersion,
        stream: () => this.lessonsFacade.getAll(),
        defaultValue: [],
    });

    protected readonly lessons = linkedSignal({
        source: this.lessonsResource.snapshot,
        computation: (snapshot, previous): AdminLesson[] => {
            if (snapshot.status === 'loading') {
                return previous?.value ?? [];
            }
            return snapshot.status === 'resolved' ? snapshot.value : [];
        },
    }).asReadonly();
    protected readonly isLoading = this.lessonsResource.isLoading;
    protected readonly loadFailed = computed(() => this.lessonsResource.error() !== undefined);
    protected readonly isImporting = signal(false);
    protected readonly importMessage = signal<LessonImportMessage | null>(null);
    protected readonly deleteError = signal<string | null>(null);
    protected readonly appliedFilters = computed(() =>
        convertToParamMap({
            page: this.page() ?? null,
            search: this.search() ?? null,
            locale: this.locale() ?? null,
            category: this.categoryLookup().get(this.category()?.toLowerCase() ?? '')?.value ?? this.category() ?? null,
            state: this.state() ?? null,
        }),
    );
    private readonly catalog = computed(() => categoryCatalog(this.lessons()));
    protected readonly categories = computed(() =>
        categoryOptions(this.catalog(), this.locale() ?? this.language(), key => String(this.translate.instant(key))),
    );
    private readonly categoryLookup = computed(() => new Map(this.categories().map(item => [item.value.toLowerCase(), item])));
    protected readonly filteredItems = computed(() =>
        this.lessons().filter(item =>
            matchesAdminCatalog(this.appliedFilters(), {
                text: `${item.title} ${item.summary ?? ''} ${item.category} ${this.categoryName(item)}`,
                locale: item.locale,
                category: this.categoryLookup().get(item.category.toLowerCase())?.value,
                isActive: item.isPublished ?? true,
            }),
        ),
    );
    protected readonly canExport = computed(
        () => !this.isImporting() && !this.isLoading() && !this.loadFailed() && this.filteredItems().length > 0,
    );
    protected readonly pageSize = 20;
    protected readonly requestedPage = computed(() => adminPage(this.page() ?? null) - 1);
    protected readonly pageIndex = computed(() =>
        Math.min(this.requestedPage(), Math.max(0, Math.ceil(this.filteredItems().length / this.pageSize) - 1)),
    );
    protected readonly pageItems = computed(() =>
        this.lessonsTable
            .rows(this.filteredItems())
            .slice(this.pageIndex() * this.pageSize, (this.pageIndex() + 1) * this.pageSize)
            .map(lesson => ({ ...lesson, categoryName: this.categoryName(lesson) })),
    );
    protected readonly rangeStart = computed(() => (this.filteredItems().length === 0 ? 0 : this.pageIndex() * this.pageSize + 1));
    protected readonly rangeEnd = computed(() => Math.min((this.pageIndex() + 1) * this.pageSize, this.filteredItems().length));

    private categoryName(item: AdminLesson): string {
        return item.categoryLabel ?? this.categoryLookup().get(item.category.toLowerCase())?.label ?? item.category;
    }

    protected goToPage(pageIndex: number): void {
        navigateToAdminPage(this.router, this.route, pageIndex + 1);
    }

    public constructor() {
        effect(() => {
            if (!this.isLoading() && !this.loadFailed()) {
                restoreAdminPage(this.router, this.route, this.pageIndex() + 1, {
                    totalItems: this.filteredItems().length,
                    pageSize: this.pageSize,
                });
            }
        });
    }

    protected loadLessons(): void {
        this.reloadVersion.update(version => version + 1);
    }

    protected openCreate(): void {
        const dialogData: AdminLessonDialogData = {
            id: adminId<'lesson'>(''),
            title: '',
            content: '',
            summary: null,
            locale: 'ru',
            category: 'NutritionBasics',
            difficulty: 'Beginner',
            estimatedReadMinutes: DEFAULT_ESTIMATED_READ_MINUTES,
            sortOrder: 0,
            isPublished: false,
            createdOnUtc: adminUtcInstant(new Date().toISOString()),
            modifiedOnUtc: null,
            isNew: true,
            categories: this.catalog(),
        };

        const dialogRef = this.dialogService.open(AdminLessonEditDialogComponent, {
            ariaLabel: String(this.translate.instant('ADMIN_LESSONS.CREATE_DIALOG_TITLE')),
            size: 'lg',
            panelClass: ['fd-admin-lesson-dialog', 'fd-admin-lesson-dialog--fullscreen'],
            data: dialogData,
        });
        this.afterClosedWithOwner(dialogRef).subscribe(updated => {
            if (updated === true) {
                this.loadLessons();
            }
        });
    }

    protected openEdit(lesson: AdminLesson): void {
        const dialogRef = this.dialogService.open(AdminLessonEditDialogComponent, {
            ariaLabel: String(this.translate.instant('ADMIN_LESSONS.EDIT_DIALOG_TITLE')),
            size: 'lg',
            panelClass: ['fd-admin-lesson-dialog', 'fd-admin-lesson-dialog--fullscreen'],
            data: { ...lesson, categories: this.catalog() },
        });
        this.afterClosedWithOwner(dialogRef).subscribe(updated => {
            if (updated === true) {
                this.loadLessons();
            }
        });
    }

    protected deleteLesson(lesson: AdminLesson): void {
        const dialogRef = this.dialogService.open(FdUiConfirmDialogComponent, {
            size: 'sm',
            data: {
                title: String(this.translate.instant('ADMIN_LESSONS.DELETE_TITLE')),
                message: String(this.translate.instant('ADMIN_LESSONS.DELETE_CONFIRM', { title: lesson.title })),
                confirmLabel: String(this.translate.instant('COMMON.DELETE')),
                danger: true,
            },
        });
        this.afterClosedWithOwner(dialogRef)
            .pipe(
                filter((confirmed): confirmed is true => confirmed === true),
                tap(() => {
                    this.deleteError.set(null);
                }),
                switchMap(() => this.lessonsFacade.delete(lesson.id)),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: () => {
                    this.loadLessons();
                },
                error: () => {
                    this.deleteError.set('ADMIN_LESSONS.DELETE_ERROR');
                },
            });
    }

    private afterClosedWithOwner<T, R>(dialogRef: FdUiDialogRef<T, R>): Observable<R | undefined> {
        const unregisterCleanup = this.destroyRef.onDestroy(() => {
            dialogRef.close();
        });
        return dialogRef.afterClosed().pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterCleanup));
    }

    protected exportLessons(): void {
        if (!this.canExport()) {
            return;
        }
        const payload: AdminLessonsImportRequest = {
            version: 1,
            lessons: this.filteredItems().map(exportLesson),
        };
        const fileName = `fooddiary-lessons-${new Date().toISOString().slice(0, EXPORT_DATE_LENGTH)}.json`;
        const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = this.document.createElement('a');
        anchor.href = url;
        anchor.download = fileName;
        anchor.click();
        URL.revokeObjectURL(url);
    }

    protected importLessons(fileInput: HTMLInputElement): void {
        const files = Array.from(fileInput.files ?? []);
        if (files.length === 0 || this.isImporting()) {
            return;
        }

        fileInput.value = '';
        this.importMessage.set(null);
        this.isImporting.set(true);
        this.pendingTasks.run(async () => this.importLessonFilesAsync(files));
    }

    private async importLessonFilesAsync(files: File[]): Promise<void> {
        const selection = await readLessonFilesAsync(files);
        if (this.destroyRef.destroyed) {
            return;
        }
        if ('error' in selection) {
            this.importMessage.set(selection.error);
            this.isImporting.set(false);
            return;
        }
        this.submitImport(selection.batches, selection.total);
    }

    private submitImport(batches: AdminLessonsImportRequest[], total: number): void {
        const totals = { count: 0, created: 0, updated: 0, unchanged: 0, total };
        from(batches)
            .pipe(
                concatMap(batch => this.lessonsFacade.importLessons(batch)),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isImporting.set(false);
                    if (totals.count > 0 && !this.destroyRef.destroyed) {
                        this.loadLessons();
                    }
                }),
            )
            .subscribe({
                next: response => {
                    totals.count += response.importedCount;
                    totals.created += response.createdCount;
                    totals.updated += response.updatedCount;
                    totals.unchanged += response.unchangedCount;
                    this.importMessage.set({ key: 'ADMIN_LESSONS.IMPORT_PROGRESS', params: { ...totals } });
                },
                complete: () => {
                    this.importMessage.set({ key: 'ADMIN_LESSONS.IMPORTED', params: totals });
                },
                error: () => {
                    this.importMessage.set({
                        key: totals.count > 0 ? 'ADMIN_LESSONS.IMPORT_PARTIAL' : 'ADMIN_LESSONS.IMPORT_FAILED',
                        params: totals,
                    });
                },
            });
    }
}
