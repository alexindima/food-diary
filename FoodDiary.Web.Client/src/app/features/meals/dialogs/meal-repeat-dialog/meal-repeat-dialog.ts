import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, required } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FD_UI_DIALOG_DATA,
    FdUiButtonComponent,
    FdUiDateInputComponent,
    FdUiDialogFooterDirective,
    FdUiDialogRef,
    FdUiDialogShellComponent,
    FdUiFormDirective,
    FdUiSelectComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { getLocalizedNumberFormatter } from '../../../../shared/i18n/localized-number-formatter';
import { parseLocalDateInputValue } from '../../../../shared/lib/local-date.utils';
import { diaryMealPlate } from '../../../../shared/lib/meal-image.util';
import { type MealTypeOption, normalizeMealType } from '../../../../shared/lib/meal-type.util';
import type { Meal } from '../../../../shared/models/meal.data';
import { type UtcInstant, utcInstant } from '../../../../shared/models/semantics/date-value';
import { profileMealInstant } from '../../../../shared/platform/profile-instant';
import { buildMealItemPreview } from '../../components/detail/meal-detail-lib/meal-detail.mapper';
import { buildMealTypeSelectOptions } from '../../components/manage/meal-manage-lib/meal-manage-options.mapper';

export type MealRepeatDialogData = {
    meal: Meal;
    date: Date;
    mealType?: string;
    timeZoneId?: string;
};

export type MealRepeatDialogResult = { date: UtcInstant; mealType: MealTypeOption; servings: number };

const SERVING_STEP = 0.25;
const MAX_SERVINGS = 5;

@Component({
    selector: 'fd-meal-repeat-dialog',
    imports: [
        FormField,
        FdUiFormDirective,
        FdUiDialogShellComponent,
        FdUiDialogFooterDirective,
        FdUiDateInputComponent,
        FdUiSelectComponent,
        FdUiButtonComponent,
        TranslatePipe,
        LocalizedNumberPipe,
    ],
    templateUrl: './meal-repeat-dialog.html',
    styleUrl: './meal-repeat-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatDialogComponent {
    private readonly data = inject<MealRepeatDialogData>(FD_UI_DIALOG_DATA);
    private readonly ref = inject(FdUiDialogRef<MealRepeatDialogComponent, MealRepeatDialogResult>);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    private readonly meal = this.data.meal;
    private readonly model = signal<{ date: string | Date | null; mealType: MealTypeOption | null }>({
        date: this.data.date,
        mealType: normalizeMealType(this.data.mealType ?? this.meal.mealType) ?? 'OTHER',
    });
    protected readonly form = form(this.model, fields => {
        required(fields.date);
        required(fields.mealType);
    });
    protected readonly mealTypes = computed(() => {
        this.language();
        return buildMealTypeSelectOptions(this.translate);
    });
    protected readonly servings = signal(1);
    protected readonly canDecrease = computed(() => this.servings() > SERVING_STEP);
    protected readonly canIncrease = computed(() => this.servings() < MAX_SERVINGS);
    protected readonly placeholder = diaryMealPlate(this.meal.mealType);
    protected readonly image = signal(
        [
            this.meal.imageUrl,
            ...this.meal.items.map(item => item.product?.imageUrl ?? item.recipe?.imageUrl),
            ...(this.meal.aiSessions ?? []).map(session => session.imageUrl),
        ].find(url => (url?.trim().length ?? 0) > 0) ?? this.placeholder,
    );
    protected readonly preview = computed(() => {
        const language = this.language();
        const items = buildMealItemPreview(this.meal, key => this.translate.instant(key), language);
        const formatter = getLocalizedNumberFormatter(language, 0, 2);
        const amounts = items.map(item => {
            const name = items.length > 1 ? `${item.name} · ` : '';
            const unit = item.unitKey === null ? item.unitText : this.translate.instant(item.unitKey);
            return `${name}${formatter.format(item.amount)} ${unit ?? ''}`.trim();
        });
        return {
            name:
                items.length === 1
                    ? items[0]?.name
                    : this.translate.instant(`MEAL_TYPES.${  normalizeMealType(this.meal.mealType) ?? 'OTHER'}`),
            quantity: [...amounts, this.translate.instant('MEAL_REPEAT.PER_SERVING')].join(' · '),
        };
    });
    protected readonly nutrition = computed(() => {
        const servings = this.servings();
        const scaled = (key: string, value: number): number | null =>
            this.meal.unknownNutrients?.includes(key) === true ? null : value * servings;
        return {
            calories: scaled('caloriesPerBase', this.meal.totalCalories),
            macros: [
                { label: 'PROTEIN', style: 'repeat__protein', value: scaled('proteinsPerBase', this.meal.totalProteins) },
                { label: 'FAT', style: 'repeat__fat', value: scaled('fatsPerBase', this.meal.totalFats) },
                { label: 'CARB', style: 'repeat__carb', value: scaled('carbsPerBase', this.meal.totalCarbs) },
            ],
        };
    });

    protected changeServings(direction: -1 | 1): void {
        this.servings.update(value => Math.min(MAX_SERVINGS, Math.max(SERVING_STEP, value + direction * SERVING_STEP)));
    }

    protected cancel(): void {
        this.ref.close();
    }

    protected save(): void {
        const { date, mealType } = this.model();
        const selected = parseLocalDateInputValue(date);
        if (selected === null || mealType === null || this.form().invalid()) {
            return;
        }
        const timeZone = this.data.timeZoneId ?? new Intl.DateTimeFormat().resolvedOptions().timeZone;
        const instant = profileMealInstant(selected, timeZone);
        this.ref.close({ date: utcInstant(instant.toISOString()), mealType, servings: this.servings() });
    }
}
