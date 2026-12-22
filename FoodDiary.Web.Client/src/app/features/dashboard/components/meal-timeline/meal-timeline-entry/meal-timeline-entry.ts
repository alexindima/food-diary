import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent } from 'fd-ui-kit';

import { MealThumbnailComponent } from '../../../../../components/shared/meal-card/meal-thumbnail/meal-thumbnail';
import { NutrientBadgesComponent } from '../../../../../components/shared/nutrient-badges/nutrient-badges';
import { AuthService } from '../../../../../services/auth.service';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import { normalizeQualityScore } from '../../../../../shared/lib/quality-score.utils';
import type { Meal } from '../../../../../shared/models/meal.data';
import { buildMealTimelineItems } from '../../../lib/meal-timeline-items';
import { MealTimelineDetailsComponent } from '../meal-timeline-details/meal-timeline-details';

const WIDE_NAME_LIMIT = 4;
const WIDE_NAME_LIMIT_WITH_COUNT = 3;

@Component({
    selector: 'fd-meal-timeline-entry',
    imports: [
        UserDateTimePipe,
        DecimalPipe,
        TranslatePipe,
        FdUiHintDirective,
        FdUiIconComponent,
        NutrientBadgesComponent,
        MealThumbnailComponent,
        MealTimelineDetailsComponent,
    ],
    templateUrl: './meal-timeline-entry.html',
    styleUrl: './meal-timeline-entry.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealTimelineEntryComponent {
    private readonly authenticated = inject(AuthService).isAuthenticated;
    protected readonly locale = injectCurrentLanguage();
    public readonly meal = input.required<Meal>();
    public readonly title = input.required<string>();
    public readonly expanded = input(false);
    public readonly favoriteLoading = input(false);
    public readonly toggleDetails = output();
    public readonly open = output();
    public readonly favoriteToggle = output();

    protected readonly detailsId = computed(() => `meal-composition-${this.meal().id}`);
    protected readonly canFavorite = computed(() => this.authenticated() && this.meal().id.length > 0);
    protected readonly favoriteLabel = computed(() =>
        this.meal().isFavorite === true ? 'MEAL_DETAIL.REMOVE_FAVORITE' : 'MEAL_DETAIL.ADD_FAVORITE',
    );
    protected readonly quality = computed(() => {
        const { qualityGrade, qualityScore } = this.meal();
        if (qualityGrade === null || qualityGrade === undefined || qualityScore === null || qualityScore === undefined) {
            return null;
        }
        return { grade: qualityGrade, score: normalizeQualityScore(qualityScore) };
    });
    protected readonly items = computed(() => buildMealTimelineItems(this.meal(), this.locale()));
    protected readonly descriptions = computed(() => {
        const names = this.items()
            .map(item => item.name)
            .filter(Boolean);
        const preview = (count: number): { text: string; rest: number } => ({
            text: names.length > 0 ? names.slice(0, count).join(', ') : (this.meal().comment?.trim() ?? ''),
            rest: names.length > 0 ? this.items().length - Math.min(names.length, count) : 0,
        });
        const wideCount = names.length <= WIDE_NAME_LIMIT ? WIDE_NAME_LIMIT : WIDE_NAME_LIMIT_WITH_COUNT;
        return [preview(wideCount), preview(2), preview(1)];
    });
    protected readonly fallbackKey = computed(() => {
        if (this.items().length > 0) {
            return 'MEAL_TIMELINE.UNAVAILABLE';
        }
        return this.meal().isNutritionAutoCalculated ? 'MEAL_TIMELINE.NO_ITEMS' : 'MEAL_TIMELINE.MANUAL';
    });
}
