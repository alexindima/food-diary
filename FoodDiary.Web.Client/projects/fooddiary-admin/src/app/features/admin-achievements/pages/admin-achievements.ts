import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, FormField, FormRoot, max, min, pattern, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective, FdUiCheckboxComponent, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiTextareaComponent } from 'fd-ui-kit/textarea/fd-ui-textarea';

import { AdminCatalogFilterComponent, matchesAdminCatalog } from '../../../shared/catalog/admin-catalog-filter';
import { AdminLoadErrorComponent } from '../../../shared/feedback/admin-load-error';
import { adminId } from '../../../shared/models/semantics/admin-meaning';
import { navigateToAdminPage, restoreAdminPage } from '../../../shared/period/admin-pagination';
import { adminPage, firstAdminQueryValue } from '../../../shared/period/admin-query';
import { AdminAchievementsFacade } from '../lib/admin-achievements.facade';
import {
    ACHIEVEMENT_METRICS,
    type AchievementMetric,
    type AdminAchievementDefinition,
    type CreateAdminAchievementDefinitionRequest,
} from '../models/admin-achievement.data';

const INTEGER_MAX_VALUE = 2147483647;
const METRIC_LABELS: Record<AchievementMetric, string> = {
    LongestStreak: 'ADMIN_ACHIEVEMENTS.METRICS.LONGEST_STREAK',
    TotalMeals: 'ADMIN_ACHIEVEMENTS.METRICS.TOTAL_MEALS',
    TotalAcademyArticlesRead: 'ADMIN_ACHIEVEMENTS.METRICS.TOTAL_ACADEMY_ARTICLES_READ',
    TotalDiaryDays: 'ADMIN_ACHIEVEMENTS.METRICS.TOTAL_DIARY_DAYS',
    TotalWaterDays: 'ADMIN_ACHIEVEMENTS.METRICS.TOTAL_WATER_DAYS',
    TotalRecipes: 'ADMIN_ACHIEVEMENTS.METRICS.TOTAL_RECIPES',
};

const EMPTY_MODEL: CreateAdminAchievementDefinitionRequest = {
    key: '',
    category: 'habits',
    metric: 'LongestStreak',
    threshold: 1,
    titleRu: '',
    titleEn: '',
    descriptionRu: '',
    descriptionEn: '',
    icon: 'emoji_events',
    sortOrder: 0,
    isActive: true,
};

@Component({
    selector: 'fd-admin-achievements',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCheckboxComponent,
        FdUiIconComponent,
        AdminCatalogFilterComponent,
        AdminLoadErrorComponent,
        FdUiPaginationComponent,
        FormField,
        FormRoot,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiTextareaComponent,
        TranslatePipe,
    ],
    templateUrl: './admin-achievements.html',
    styleUrl: './admin-achievements.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminAchievementsComponent {
    private readonly facade = inject(AdminAchievementsFacade);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly route = inject(ActivatedRoute);
    private readonly router = inject(Router);

    public readonly page = input(undefined, { transform: firstAdminQueryValue });
    public readonly search = input(undefined, { transform: firstAdminQueryValue });
    public readonly locale = input(undefined, { transform: firstAdminQueryValue });
    public readonly category = input(undefined, { transform: firstAdminQueryValue });
    public readonly state = input(undefined, { transform: firstAdminQueryValue });
    private readonly requestVersion = signal(0);
    private readonly definitionsResource = rxResource({
        params: this.requestVersion,
        stream: () => this.facade.getAll(),
        defaultValue: [],
    });
    protected readonly definitions = linkedSignal({
        source: this.definitionsResource.snapshot,
        computation: (snapshot, previous): AdminAchievementDefinition[] =>
            snapshot.status === 'resolved' ? snapshot.value : (previous?.value ?? []),
    }).asReadonly();
    protected readonly editingId = signal<string | null>(null);
    protected readonly editingVersion = signal<number | null>(null);
    protected readonly isLoading = this.definitionsResource.isLoading;
    protected readonly loadFailed = computed(() => this.definitionsResource.error() !== undefined);
    protected readonly isSaving = signal(false);
    protected readonly error = signal<string | null>(null);
    protected readonly metricOptions: Array<FdUiSelectOption<AchievementMetric>> = ACHIEVEMENT_METRICS.map(value => ({
        value,
        label: this.translateMetric(METRIC_LABELS[value]),
    }));
    protected readonly formModel = signal<CreateAdminAchievementDefinitionRequest>({ ...EMPTY_MODEL });
    protected readonly form = form(this.formModel, path => {
        disabled(path, { when: () => this.isSaving() });
        required(path.key);
        pattern(path.key, /^[a-z0-9_-]+$/);
        disabled(path.key, { when: () => this.editingId() !== null });
        required(path.category);
        required(path.metric);
        required(path.threshold);
        min(path.threshold, 1);
        max(path.threshold, INTEGER_MAX_VALUE);
        validate(path.threshold, ({ value }) => (Number.isInteger(value()) ? undefined : { kind: 'integer' }));
        required(path.titleRu);
        required(path.titleEn);
        required(path.descriptionRu);
        required(path.descriptionEn);
        required(path.icon);
        required(path.sortOrder);
        min(path.sortOrder, 0);
        max(path.sortOrder, INTEGER_MAX_VALUE);
        validate(path.sortOrder, ({ value }) => (Number.isInteger(value()) ? undefined : { kind: 'integer' }));
    });
    protected readonly params = computed(() =>
        convertToParamMap({
            page: this.page() ?? null,
            search: this.search() ?? null,
            locale: this.locale() ?? null,
            category: this.category() ?? null,
            state: this.state() ?? null,
        }),
    );
    protected readonly categories = computed(() => [...new Set(this.definitions().map(item => item.category))].sort());
    protected readonly filteredItems = computed(() =>
        this.definitions().filter(item =>
            matchesAdminCatalog(this.params(), {
                text: `${item.key} ${item.titleEn} ${item.titleRu}`,
                category: item.category,
                isActive: item.isActive,
            }),
        ),
    );
    protected readonly pageSize = 20;
    protected readonly requestedPage = computed(() => adminPage(this.page() ?? null) - 1);
    protected readonly pageIndex = computed(() =>
        Math.min(this.requestedPage(), Math.max(0, Math.ceil(this.filteredItems().length / this.pageSize) - 1)),
    );
    protected readonly pageItems = computed(() =>
        this.filteredItems().slice(this.pageIndex() * this.pageSize, (this.pageIndex() + 1) * this.pageSize),
    );
    protected readonly rangeStart = computed(() => (this.filteredItems().length === 0 ? 0 : this.pageIndex() * this.pageSize + 1));
    protected readonly rangeEnd = computed(() => Math.min((this.pageIndex() + 1) * this.pageSize, this.filteredItems().length));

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

    protected load(): void {
        this.requestVersion.update(version => version + 1);
    }

    protected edit(definition: AdminAchievementDefinition): void {
        if (this.isSaving()) {
            return;
        }
        this.error.set(null);
        this.editingId.set(definition.id);
        this.editingVersion.set(definition.version);
        this.formModel.set({
            key: definition.key,
            category: definition.category,
            metric: definition.metric,
            threshold: definition.threshold,
            titleRu: definition.titleRu,
            titleEn: definition.titleEn,
            descriptionRu: definition.descriptionRu,
            descriptionEn: definition.descriptionEn,
            icon: definition.icon,
            sortOrder: definition.sortOrder,
            isActive: definition.isActive,
        });
    }

    protected createNew(): void {
        if (this.isSaving()) {
            return;
        }
        this.error.set(null);
        this.editingId.set(null);
        this.editingVersion.set(null);
        this.form().reset({ ...EMPTY_MODEL });
    }

    protected save(): void {
        if (this.form().invalid() || this.isSaving()) {
            return;
        }
        this.isSaving.set(true);
        this.error.set(null);
        const request = this.formModel();
        const editingId = this.editingId();
        const editingVersion = this.editingVersion();
        const operation =
            editingId === null || editingVersion === null
                ? this.facade.create(request)
                : this.facade.update(adminId<'achievement-definition'>(editingId), {
                      category: request.category,
                      metric: request.metric,
                      threshold: request.threshold,
                      titleRu: request.titleRu,
                      titleEn: request.titleEn,
                      descriptionRu: request.descriptionRu,
                      descriptionEn: request.descriptionEn,
                      icon: request.icon,
                      sortOrder: request.sortOrder,
                      isActive: request.isActive,
                      version: editingVersion,
                  });
        operation.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.isSaving.set(false);
                this.createNew();
                this.load();
            },
            error: () => {
                this.error.set('ADMIN_ACHIEVEMENTS.ERRORS.SAVE');
                this.isSaving.set(false);
            },
        });
    }

    private translateMetric(key: string): string {
        const translation: unknown = this.translate.instant(key);
        return typeof translation === 'string' ? translation : key;
    }
}
