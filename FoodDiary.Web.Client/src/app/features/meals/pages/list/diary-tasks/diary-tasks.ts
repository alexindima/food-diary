import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiDialogService, FdUiIconComponent, FdUiToastService } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { NavigationService } from '../../../../../services/navigation.service';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { parseLocalDateInputValue } from '../../../../../shared/lib/local-date.utils';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import type { Meal } from '../../../../../shared/models/meal.data';
import type { ClientTaskId, RecommendationId } from '../../../../../shared/models/semantics/entity-id';
import { profileMealInstant } from '../../../../../shared/platform/profile-instant';
import { diaryTaskAction } from '../../../lib/list/diary-task-action';
import { DiaryTasksFacade } from '../../../lib/list/diary-tasks.facade';
import { hasMealPhoto } from '../../../lib/meal-task';
import type { DiaryTaskPickerData } from './diary-task-picker';

@Component({
    selector: 'fd-diary-tasks',
    imports: [NgOptimizedImage, TranslatePipe, FdUiCardComponent, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './diary-tasks.html',
    styleUrl: './diary-tasks.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[hidden]': '!current()' },
})
export class DiaryTasksComponent {
    private readonly facade = inject(DiaryTasksFacade);
    private readonly navigation = inject(NavigationService);
    private readonly router = inject(Router);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();

    public readonly date = input.required<string>();
    public readonly taskId = input<string | string[]>();
    public readonly zone = input.required<string>();
    public readonly entries = input.required<readonly Meal[]>();
    public readonly today = input.required<boolean>();
    public readonly busy = input.required<boolean>();
    public readonly editorOpening = output();
    public readonly mealOpened = output<Meal>();
    private readonly pending = signal(false);
    protected readonly loading = computed(() => this.busy() || this.pending() || this.facade.refreshing());
    protected readonly expanded = linkedSignal({ source: this.date, computation: () => false });
    private readonly selected = linkedSignal({
        source: () => ({ date: this.date(), requested: this.taskId() }),
        computation: ({ requested }) => (Array.isArray(requested) ? requested[0] : requested),
    });
    protected readonly tasks = this.facade.tasks;
    protected readonly completed = computed(() => this.tasks().filter(item => item.status === 'Completed').length);
    protected readonly current = computed(() => {
        const rows = this.tasks().filter(task => task.mealDate === this.date());
        const selected = this.selected();
        const task = rows.find(item => item.id === selected) ?? rows.find(item => item.status === 'Open') ?? rows[0];
        if (task === undefined) {
            return null;
        }
        const action = diaryTaskAction(task, this.entries(), this.zone(), this.today());
        return { task, action, others: rows.filter(item => item.id !== task.id) };
    });
    protected readonly moreLabel = computed(() => {
        if (this.expanded()) {
            return 'MEAL_LIST.DIARY_TASKS.LESS';
        }
        const category = new Intl.PluralRules(this.language()).select(this.current()?.others.length ?? 0);
        return `MEAL_LIST.DIARY_TASKS.MORE_${category.toUpperCase()}`;
    });

    protected choose(task: ClientTask): void {
        this.selected.set(task.id);
        this.expanded.set(false);
    }

    protected openAdvice(task: ClientTask): void {
        const recommendationId = task.recommendationId;
        this.openRecommendation(recommendationId !== null && recommendationId !== undefined ? { recommendationId } : { taskId: task.id });
    }

    private openRecommendation(queryParams: { recommendationId: RecommendationId } | { taskId: ClientTaskId }): void {
        void this.router.navigate(['/recommendations'], { queryParams, state: { recommendationsParent: this.router.url } });
    }

    protected async runAsync(): Promise<void> {
        const current = this.current();
        if (current === null || this.loading()) {
            return;
        }
        const { task, action } = current;
        const day = parseLocalDateInputValue(this.date());
        if (day === null) {
            return;
        }
        this.pending.set(true);
        this.selected.set(task.id);
        try {
            await this.executeAsync(task, action, day);
        } catch {
            if (!this.destroyRef.destroyed) {
                this.toast.error(this.translate.instant('MEAL_LIST.OPERATION_ERROR_MESSAGE'));
            }
        } finally {
            this.pending.set(false);
        }
    }

    private async executeAsync(task: ClientTask, action: ReturnType<typeof diaryTaskAction>, day: Date): Promise<void> {
        if (action.kind === 'done') {
            await this.openCompletedAsync(task, action.meal);
            return;
        }
        if (action.kind === 'create') {
            this.editorOpening.emit();
            await this.navigation.navigateToMealAddAsync(normalizeMealType(task.mealType) ?? undefined, {
                day,
                instant: profileMealInstant(day, this.zone()),
                taskId: task.id,
            });
            return;
        }
        const meal = action.kind === 'pick' ? await this.pickAsync({ task, choices: action.choices, zone: this.zone() }) : action.meal;
        await this.linkAsync(task, meal, day);
    }

    private async openCompletedAsync(task: ClientTask, entry: Meal | undefined): Promise<void> {
        if (task.linkedMealId === undefined || task.linkedMealId === null) {
            this.openRecommendation({ taskId: task.id });
            return;
        }
        // The entry may have moved to another day or be outside the current page.
        const meal =
            entry ??
            (await firstValueFrom(this.facade.getLinkedMeal(task.linkedMealId).pipe(takeUntilDestroyed(this.destroyRef)), {
                defaultValue: null,
            }));
        if (this.destroyRef.destroyed || this.busy() || this.current()?.task !== task) {
            return;
        }
        if (meal === null) {
            this.openRecommendation({ taskId: task.id });
            return;
        }
        this.mealOpened.emit(meal);
    }

    private async linkAsync(task: ClientTask, meal: Meal | undefined, day: Date): Promise<void> {
        if (meal === undefined || this.destroyRef.destroyed || this.busy() || this.current()?.task !== task) {
            return;
        }
        const selected = this.entries().find(item => item.id === meal.id && item.revision === meal.revision);
        if (selected === undefined) {
            this.toast.error(this.translate.instant('MEAL_LIST.ENTRY_CHANGED'));
            return;
        }
        if (task.requiresPhoto === true && !hasMealPhoto(selected)) {
            this.editorOpening.emit();
            await this.navigation.navigateToMealEditAsync(selected.id, day, task.id);
            return;
        }
        await firstValueFrom(this.facade.link(task, selected).pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: false });
    }

    private async pickAsync(data: DiaryTaskPickerData): Promise<Meal | undefined> {
        const { DiaryTaskPickerComponent } = await import('./diary-task-picker');
        if (this.destroyRef.destroyed || this.current()?.task !== data.task) {
            return undefined;
        }
        const picker = this.dialogs.open<InstanceType<typeof DiaryTaskPickerComponent>, DiaryTaskPickerData, Meal>(
            DiaryTaskPickerComponent,
            { size: 'sm', data },
        );
        const unregister = this.destroyRef.onDestroy(() => {
            picker.close();
        });
        try {
            return await firstValueFrom(picker.afterClosed(), { defaultValue: undefined });
        } finally {
            unregister();
        }
    }
}
