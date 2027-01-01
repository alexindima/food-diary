import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';

import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { normalizeQualityScore } from '../../../../../shared/lib/quality-score.utils';
import type { Meal } from '../../../../../shared/models/meal.data';
import { mealPreviewImage } from '../../../lib/repeat-day/meal-repeat-day.preview';
import { MealDetailItemPreviewComponent } from '../meal-detail-item-preview/meal-detail-item-preview';
import { MEAL_DETAIL_DEFAULT_QUALITY_GRADE } from '../meal-detail-lib/meal-detail.config';
import type { MealDetailItemPreview, MealMacroBlock, MealSatietyMeta } from '../meal-detail-lib/meal-detail.types';

@Component({
    selector: 'fd-meal-detail-summary',
    imports: [LocalizedNumberPipe, TranslatePipe, FdUiHintDirective, MealDetailItemPreviewComponent],
    templateUrl: './meal-detail-summary.html',
    styleUrl: '../meal-detail/meal-detail.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-stack fd-gap-card-group' },
})
export class MealDetailSummaryComponent {
    protected readonly translateService = inject(TranslateService);
    public readonly meal = input.required<Meal>();
    public readonly macroSummaryBlocks = input.required<readonly MealMacroBlock[]>();
    public readonly preMealSatietyMeta = input.required<MealSatietyMeta>();
    public readonly postMealSatietyMeta = input.required<MealSatietyMeta>();
    public readonly itemPreview = input.required<readonly MealDetailItemPreview[]>();
    public readonly isItemPreviewExpanded = input.required<boolean>();

    protected readonly picture = computed(() => mealPreviewImage(this.meal()));
    protected readonly brokenImage = signal(false);
    protected readonly calories = computed(() =>
        this.meal().unknownNutrients?.includes('caloriesPerBase') === true ? null : this.meal().totalCalories,
    );
    protected readonly shownMacros = computed(() => {
        const keys: Record<string, string> = {
            'GENERAL.NUTRIENTS.PROTEIN': 'proteinsPerBase',
            'GENERAL.NUTRIENTS.FAT': 'fatsPerBase',
            'GENERAL.NUTRIENTS.CARB': 'carbsPerBase',
            'GENERAL.NUTRIENTS.FIBER': 'fiberPerBase',
            'GENERAL.NUTRIENTS.ALCOHOL': 'alcoholPerBase',
        };
        return this.macroSummaryBlocks().map(macro => ({
            ...macro,
            value: this.meal().unknownNutrients?.includes(keys[macro.labelKey] ?? '') === true ? null : macro.value,
        }));
    });
    protected readonly showQuality = computed(
        () =>
            (this.meal().qualityScore ?? null) !== null &&
            (this.meal().qualityGrade ?? null) !== null &&
            (this.meal().unknownNutrients?.length ?? 0) === 0,
    );
    protected readonly satiety = computed(() =>
        [
            { label: 'MEAL_DETAIL.SUMMARY.HUNGER_BEFORE', value: this.meal().preMealSatietyLevel, meta: this.preMealSatietyMeta() },
            { label: 'MEAL_DETAIL.SUMMARY.SATIETY_AFTER', value: this.meal().postMealSatietyLevel, meta: this.postMealSatietyMeta() },
        ].filter(entry => (entry.value ?? 0) > 0),
    );
    protected readonly qualityGrade = computed(() => this.meal().qualityGrade ?? MEAL_DETAIL_DEFAULT_QUALITY_GRADE);
    protected readonly qualityScore = computed(() => normalizeQualityScore(this.meal().qualityScore));
    protected readonly qualityHintKey = computed(() => `QUALITY.${this.qualityGrade().toUpperCase()}`);

    public readonly itemPreviewExpandedToggle = output();
}
