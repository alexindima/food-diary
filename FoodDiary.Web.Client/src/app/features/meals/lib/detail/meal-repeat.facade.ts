import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, required } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { finalize, map } from 'rxjs';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { formatDateInputValue, parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { type MealTypeOption, normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { parseProfileInput, profileInputFields } from '../../../../shared/platform/profile-instant';
import { MealService } from '../../api/meal.service';
import type { MealDetailData } from '../../components/detail/meal-detail-lib/meal-detail.types';
import { servingUnitKey } from '../recipe-serving/recipe-display-amount';
import { matchTargetMeals } from '../repeat-day/meal-repeat-day.preview';
import { MealRepeatDayUndoService } from '../repeat-day/meal-repeat-day-undo.service';
import { MealDetailFacade } from './meal-detail.facade';
import { buildRepeatRows, calculateRepeatNutrition } from './meal-repeat-preview';
import { REPEAT_MAX, REPEAT_STEP, repeatFailure, scaledAmount, totalGrams } from './meal-repeat-selection';
import type { MealRepeatSelectionRequest } from './meal-repeat-selection.types';

const MAX_AMOUNT = 1_000_000;

@Injectable()
export class MealRepeatFacade {
    private readonly meal = inject<MealDetailData>(FD_UI_DIALOG_DATA);
    private readonly details = inject(MealDetailFacade);
    private readonly ref = inject(FdUiDialogRef);
    private readonly service = inject(MealService);
    private readonly undo = inject(MealRepeatDayUndoService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    private readonly zone = this.meal.displayZone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
    private readonly original = new Date(this.meal.date);
    public readonly sameCalendar = this.zone === new Intl.DateTimeFormat().resolvedOptions().timeZone;
    private readonly model = signal<{ date: string | Date | null; time: string | null; mealType: MealTypeOption | null }>({
        date: this.meal.repeatDate ?? profileInputFields(new Date(), this.zone).date,
        time: profileInputFields(this.original, this.zone).time,
        mealType: normalizeMealType(this.meal.repeatType ?? this.meal.mealType) ?? 'OTHER',
    });
    public readonly form = form(this.model, fields => {
        required(fields.date);
        required(fields.time);
        required(fields.mealType);
    });
    public readonly saving = signal(false);
    public readonly servings = signal(1);
    public readonly editable = this.meal.isNutritionAutoCalculated;
    public readonly expanded = signal(true);
    public readonly rows = computed(() => buildRepeatRows(this.meal, key => this.translate.instant(key), this.language()));
    private readonly excluded = signal(new Set<string>());
    private readonly edits = signal(new Map<string, number>());
    private readonly date = computed(() => {
        const parsed = parseLocalDateInputValue(this.model().date);
        return parsed === null ? '' : formatDateInputValue(parsed);
    });
    private readonly instant = computed(() => parseProfileInput(this.date(), this.model().time ?? '', this.zone, this.original));
    public readonly day = rxResource({
        params: () => (this.date() === '' ? undefined : this.date()),
        stream: ({ params: diaryDate }) =>
            this.service.queryOverview(1, 1, { diaryDate, groupByDay: true, timeZoneId: this.zone }, { include: false }).pipe(
                map(overview => {
                    const summary = overview.daySummaries?.find(item => item.date === diaryDate);
                    if (summary === undefined) {
                        throw new Error('Missing diary day');
                    }
                    return { summary, match: matchTargetMeals(overview.allMeals.data) };
                }),
            ),
    });
    public readonly target = computed(() => (this.day.hasValue() ? this.day.value() : undefined));
    public readonly choices = computed(() => {
        const scale = this.servings();
        return this.rows().map(row => {
            const amount = scaledAmount(this.edits().get(row.id) ?? row.amount, scale);
            const unit = row.isRecipe === true ? this.translate.instant(servingUnitKey(amount, this.language())) : row.unit;
            const selected = !this.excluded().has(row.id);
            const valid = amount > 0 && amount <= MAX_AMOUNT;
            const calories =
                valid && row.nutrition.calories !== null && row.amount > 0 ? (row.nutrition.calories * amount) / row.amount : null;
            return { row, amount: amount > 0 ? amount : null, unit, calories, selected, valid, changed: amount !== row.amount };
        });
    });
    public readonly selected = computed(() => this.choices().filter(item => item.selected));
    private readonly amounts = computed(() => {
        if (this.excluded().size === 0 && this.edits().size === 0) {
            return null;
        }
        return new Map(this.selected().map(item => [item.row.id, item.amount ?? 0]));
    });
    public readonly nutrition = computed(() => calculateRepeatNutrition(this.meal, this.rows(), this.amounts(), this.servings()));
    public readonly grams = computed(() => totalGrams(this.rows(), this.amounts(), this.servings()));
    private readonly revision = this.meal.revision ?? '';
    public readonly validation = computed(() => {
        if (this.revision.trim().length === 0) {
            return 'MEAL_REPEAT.CHANGED';
        }
        if (this.form().invalid() || this.instant() === null) {
            return 'MEAL_REPEAT.REQUIRED';
        }
        if (this.editable && this.selected().length === 0) {
            return 'MEAL_REPEAT.EMPTY';
        }
        return this.selected().some(item => !item.valid) ? 'MEAL_REPEAT.INVALID_AMOUNT' : null;
    });
    private readonly request = computed((): MealRepeatSelectionRequest | null => {
        const date = this.instant();
        const type = this.model().mealType;
        if (date === null || type === null || this.validation() !== null) {
            return null;
        }
        const amounts = this.amounts();
        return {
            targetDate: utcInstant(date.toISOString()),
            mealType: type,
            timeZoneId: this.zone,
            expectedRevision: this.revision,
            servings: amounts === null ? this.servings() : 1,
            items: amounts === null ? undefined : Array.from(amounts, ([id, amount]) => ({ id, amount })),
            allowDuplicate: false,
        };
    });
    private readonly rejected = signal<MealRepeatSelectionRequest | null>(null);
    public readonly match = computed(() => {
        const request = this.request();
        if (request === null) {
            return null;
        }
        if (request === this.rejected()) {
            return 'duplicate';
        }
        return this.target()?.match({ ...this.meal, mealType: request.mealType }, request.servings, this.amounts() ?? undefined) ?? null;
    });
    private readonly failure = signal<{ request: MealRepeatSelectionRequest; key: string } | null>(null);
    public readonly problem = computed(() => (this.failure()?.request === this.request() ? this.failure()?.key : null));
    private attempt?: { fingerprint: string; key: string };

    public setServings(value: number): void {
        this.servings.set(Math.min(REPEAT_MAX, Math.max(REPEAT_STEP, value)));
    }

    public changeAmount(id: string, value: unknown): void {
        const amount = typeof value === 'number' ? value : Number(value);
        this.edits.update(edits => new Map(edits).set(id, Number.isFinite(amount) ? amount / this.servings() : 0));
    }

    public select(id: string, selected: boolean): void {
        const next = new Set(this.excluded());
        if (selected) {
            next.delete(id);
        } else {
            next.add(id);
        }
        this.excluded.set(next);
    }

    public reset(): void {
        this.servings.set(1);
        this.excluded.set(new Set());
        this.edits.set(new Map());
    }

    public save(): void {
        const request = this.request();
        if (request === null || this.saving() || this.day.isLoading()) {
            return;
        }
        const payload = { ...request, allowDuplicate: this.match() === 'duplicate' };
        const fingerprint = JSON.stringify(payload);
        if (this.attempt?.fingerprint !== fingerprint) {
            this.attempt = { fingerprint, key: crypto.randomUUID() };
        }
        this.failure.set(null);
        this.saving.set(true);
        const release = this.ref.acquireDismissalLock();
        this.service
            .repeatSelection(this.meal.id, payload, this.attempt.key)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    release();
                    this.saving.set(false);
                }),
            )
            .subscribe({
                next: receipt => {
                    this.undo.offer(receipt, true);
                    this.details.repeat(this.meal, request.targetDate);
                },
                error: (error: unknown) => {
                    const key = repeatFailure(error);
                    if (key === 'MEAL_REPEAT.DUPLICATE') {
                        this.rejected.set(request);
                    } else {
                        this.failure.set({ request, key });
                    }
                },
            });
    }
}
