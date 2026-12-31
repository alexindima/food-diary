import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { catchError, EMPTY, finalize, forkJoin, map, type Observable, Subject, switchMap } from 'rxjs';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { Meal, MealDaySummary, MealOverview } from '../../../../shared/models/meal.data';
import { parseProfileInput, profileInputFields } from '../../../../shared/platform/profile-instant';
import { MealService } from '../../api/meal.service';
import { DAY_REPEAT_LIMIT, dayRepeatTotals, matchTargetMeals, previewRow } from './meal-repeat-day.preview';
import type {
    DayMealChoice,
    MealDayVersion,
    MealRepeatDayDialogData,
    MealRepeatDayRequest,
    MealRepeatDayResult,
} from './meal-repeat-day.types';
import { MealRepeatDayUndoService } from './meal-repeat-day-undo.service';

const SERVING_STEP = 0.25;
const MAX_SERVINGS = 5;
const PREFIX = 'MEAL_LIST.REPEAT_DAY.';

function validDate(date: string): boolean {
    const parsed = parseLocalDateInputValue(date);
    return parsed !== null && formatDateInputValue(parsed) === date;
}

function readDay(overview: MealOverview, date: string): { meals: Meal[]; summary: MealDaySummary } {
    const summary = overview.daySummaries?.find(day => day.date === date);
    const meals = overview.allMeals.data;
    if (summary?.mealCount !== meals.length || meals.some(meal => (meal.revision?.trim().length ?? 0) === 0)) {
        throw new Error('Incomplete diary day');
    }
    return { meals, summary };
}

function versionOf(meal: Meal): MealDayVersion {
    return { mealId: meal.id, expectedRevision: meal.revision ?? '' };
}

@Injectable()
export class MealRepeatDayFacade {
    private readonly data = inject<MealRepeatDayDialogData>(FD_UI_DIALOG_DATA);
    private readonly ref = inject(FdUiDialogRef<unknown, MealRepeatDayResult>);
    private readonly destroyRef = inject(DestroyRef);
    private readonly meals = inject(MealService);
    private readonly undo = inject(MealRepeatDayUndoService);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    private readonly requests = new Subject<boolean>();
    private readonly choices = signal<DayMealChoice[]>([]);
    private readonly prior = signal<MealDaySummary | undefined>(undefined);
    private match = matchTargetMeals([]);
    private targetMeals: MealDayVersion[] = [];
    private operationKey: string | undefined;
    private readonly problem = signal<string | null>(null);

    public readonly sourceDate = signal(this.data.sourceDate);
    public readonly showFilterHint = computed(() => this.data.filteredSource === true && this.sourceDate() === this.data.sourceDate);
    public readonly targetDate = signal(this.data.targetDate);
    public readonly today = this.data.today;
    public readonly loading = signal(false);
    public readonly saving = signal(false);
    public readonly rows = computed(() => {
        const language = this.language();
        return this.choices().map(choice => previewRow(choice, language, key => this.translate.instant(key)));
    });
    public readonly summary = computed(() => dayRepeatTotals(this.choices(), this.prior()));
    public readonly hasDuplicateSelected = computed(() => this.choices().some(item => item.selected && item.match === 'duplicate'));
    public readonly allSelected = computed(() => this.choices().length > 0 && this.summary().count === this.choices().length);
    public readonly mixed = computed(() => this.summary().count > 0 && !this.allSelected());
    public readonly canToggleAll = computed(
        () => !this.saving() && (this.summary().count > 0 || this.choices().some(item => item.match !== 'duplicate')),
    );
    private readonly invalidTime = computed(() => this.choices().some(item => item.selected && !item.validTime));
    public readonly errorKey = computed(() => {
        if (this.invalidTime()) {
            return `${PREFIX}INVALID_TIME`;
        }
        return this.problem() ?? (this.summary().count > DAY_REPEAT_LIMIT ? `${PREFIX}LIMIT` : null);
    });
    public readonly canRetry = computed(() => this.problem() === `${PREFIX}LOAD_ERROR` || this.problem() === `${PREFIX}CHANGED`);
    public readonly canSave = computed(() => {
        const count = this.summary().count;
        return count > 0 && count <= DAY_REPEAT_LIMIT && !this.saving() && !this.loading() && !this.canRetry() && !this.invalidTime();
    });

    public constructor() {
        this.requests
            .pipe(
                switchMap(valid => {
                    if (!valid) {
                        return EMPTY;
                    }
                    const source = this.sourceDate();
                    const target = this.targetDate();
                    return forkJoin({ source: this.loadDay(source), target: this.loadDay(target) }).pipe(
                        catchError(() => {
                            this.loading.set(false);
                            this.problem.set(`${PREFIX}LOAD_ERROR`);
                            return EMPTY;
                        }),
                    );
                }),
                takeUntilDestroyed(),
            )
            .subscribe(({ source, target }) => {
                this.match = matchTargetMeals(target.meals);
                this.targetMeals = target.meals.map(versionOf);
                this.prior.set(target.summary);
                const ordered = [...source.meals].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
                this.choices.set(
                    ordered.map(meal => {
                        const match = this.match(meal, 1);
                        const { time } = profileInputFields(new Date(meal.date), this.data.timeZoneId);
                        const validTime = parseProfileInput(target.summary.date, time, this.data.timeZoneId) !== null;
                        return {
                            meal,
                            time,
                            validTime,
                            selected: match === null && ordered.length <= DAY_REPEAT_LIMIT,
                            servings: 1,
                            match,
                        };
                    }),
                );
                this.loading.set(false);
            });
        if (this.data.sourceDate !== '') {
            this.retry();
        }
    }

    private loadDay(diaryDate: string): Observable<ReturnType<typeof readDay>> {
        return this.meals
            .queryOverview(1, 1, { diaryDate, groupByDay: true, timeZoneId: this.data.timeZoneId }, { include: false })
            .pipe(map(overview => readDay(overview, diaryDate)));
    }

    public setDates(sourceDate: string, targetDate: string): void {
        if (this.saving() || (sourceDate === this.sourceDate() && targetDate === this.targetDate())) {
            return;
        }
        this.sourceDate.set(sourceDate);
        this.targetDate.set(targetDate);
        this.retry();
    }

    public retry(): void {
        if (this.saving()) {
            return;
        }
        this.operationKey = undefined;
        this.choices.set([]);
        this.prior.set(undefined);
        this.targetMeals = [];
        const same = this.sourceDate() !== '' && this.sourceDate() === this.targetDate();
        const valid = !same && validDate(this.sourceDate()) && validDate(this.targetDate());
        this.problem.set(valid ? null : PREFIX + (same ? 'SAME_DATE' : 'NO_DATE'));
        this.loading.set(valid);
        this.requests.next(valid);
    }

    public toggleAll(): void {
        const select = this.choices().some(item => !item.selected && item.match !== 'duplicate');
        this.changeChoices(item => ({ ...item, selected: select && (item.match !== 'duplicate' || item.selected) }));
    }

    public toggle(id: string): void {
        this.changeChoices(item => (item.meal.id === id ? { ...item, selected: !item.selected } : item));
    }

    public changeServings(id: string, direction: 1 | -1): void {
        this.changeChoices(item => {
            if (item.meal.id !== id) {
                return item;
            }
            const servings = Math.max(SERVING_STEP, Math.min(MAX_SERVINGS, item.servings + SERVING_STEP * direction));
            const match = this.match(item.meal, servings);
            // A formerly distinct portion may now exactly match an existing entry.
            return { ...item, servings, match, selected: item.selected && (match !== 'duplicate' || servings === item.servings) };
        });
    }

    private changeChoices(change: (choice: DayMealChoice) => DayMealChoice): void {
        if (this.saving() || this.canRetry()) {
            return;
        }
        this.operationKey = undefined;
        this.problem.set(null);
        this.choices.update(items => items.map(change));
    }

    public save(): void {
        if (!this.canSave()) {
            return;
        }
        const request: MealRepeatDayRequest = {
            sourceDate: this.sourceDate(),
            targetDate: this.targetDate(),
            timeZoneId: this.data.timeZoneId,
            items: this.choices()
                .filter(item => item.selected)
                .map(({ meal, servings, match }) => ({
                    ...versionOf(meal),
                    servings,
                    allowDuplicate: match === 'duplicate',
                })),
            targetMeals: this.targetMeals,
        };
        this.saving.set(true);
        this.problem.set(null);
        const unlock = this.ref.acquireDismissalLock();
        this.operationKey ??= crypto.randomUUID();
        this.meals
            .repeatDay(request, this.operationKey)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.saving.set(false);
                    unlock();
                }),
            )
            .subscribe({
                next: receipt => {
                    this.undo.offer(receipt);
                    this.ref.close({ targetDate: request.targetDate });
                },
                error: (error: unknown) => {
                    if (error instanceof HttpErrorResponse && getStringProperty(error.error, 'error') === 'Recipe.ServingConflict') {
                        this.problem.set(`${PREFIX}RECIPE_CHANGED`);
                        return;
                    }
                    const stale =
                        error instanceof HttpErrorResponse && [HttpStatusCode.Conflict, HttpStatusCode.NotFound].includes(error.status);
                    this.problem.set(PREFIX + (stale ? 'CHANGED' : 'SAVE_ERROR'));
                },
            });
    }
}
