import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';

import { resolveTranslateLanguage } from '../../../../../shared/i18n/translate-language.utils';
import { ChartColorsService } from '../../../../../shared/theme/chart-colors.service';
import { MealRepeatDialogComponent } from '../../../dialogs/meal-repeat-dialog/meal-repeat-dialog';
import { MealDetailFacade } from '../../../lib/detail/meal-detail.facade';
import { MealRepeatFacade } from '../../../lib/detail/meal-repeat.facade';
import { buildRepeatRows } from '../../../lib/detail/meal-repeat-preview';
import { buildMealDetailViewModel } from '../meal-detail-lib/meal-detail.mapper';
import type { MealDetailData } from '../meal-detail-lib/meal-detail.types';
import { MealDetailSummaryComponent } from '../meal-detail-summary/meal-detail-summary';

@Component({
    selector: 'fd-meal-detail',
    imports: [
        TranslatePipe,
        FdUiHintDirective,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiDialogHeaderDirective,
        FdUiButtonComponent,
        MealDetailSummaryComponent,
        MealRepeatDialogComponent,
    ],
    templateUrl: './meal-detail.html',
    styleUrl: './meal-detail.scss',
    providers: [MealDetailFacade, MealRepeatFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealDetailComponent {
    protected readonly meal = inject<MealDetailData>(FD_UI_DIALOG_DATA);
    private readonly palette = inject(ChartColorsService).palette;
    private readonly translate = inject(TranslateService);
    private readonly mealDetailFacade = inject(MealDetailFacade);
    protected readonly repeating = signal(this.meal.startInRepeat === true);

    protected readonly dateLabel = computed(() => this.mealDetailFacade.dateLabel(this.meal));
    protected readonly isFavorite = this.mealDetailFacade.isFavorite;
    protected readonly isFavoriteLoading = this.mealDetailFacade.isFavoriteLoading;
    protected readonly favoriteIcon = this.mealDetailFacade.favoriteIcon;
    protected readonly favoriteAriaLabelKey = this.mealDetailFacade.favoriteAriaLabelKey;

    protected readonly isItemPreviewExpanded = signal(false);
    protected readonly rows = computed(() => {
        this.translate.currentLang();
        return buildRepeatRows(this.meal, key => this.translate.instant(key), resolveTranslateLanguage(this.translate));
    });
    protected readonly title = computed(() => (this.rows().length === 1 ? this.rows()[0]?.name : this.viewModel().mealTypeLabel));
    protected readonly items = computed(() =>
        this.rows().map(row => ({
            name: row.name,
            unitKey: null,
            unitText: row.unit,
            amount: row.amount,
            calories: this.meal.isNutritionAutoCalculated ? row.nutrition.calories : null,
            grams: row.gramsPerUnit === null ? null : row.gramsPerUnit * row.amount,
            isRecipe: row.isRecipe,
        })),
    );
    protected readonly viewModel = computed(() => {
        this.translate.currentLang();
        return buildMealDetailViewModel(
            this.meal,
            key => this.translate.instant(key),
            {
                ...this.palette,
                proteins: 'var(--fd-color-primary-600)',
                fats: 'var(--fd-color-orange-500)',
                carbs: 'var(--fd-color-sky-500)',
                fiber: 'var(--fd-color-rose-500)',
            },
            resolveTranslateLanguage(this.translate),
        );
    });
    protected readonly macroSummaryBlocks = computed(() =>
        this.viewModel().macroBlocks.filter(macro => macro.labelKey !== 'GENERAL.NUTRIENTS.ALCOHOL' || macro.value !== 0),
    );

    public constructor() {
        this.mealDetailFacade.initialize(this.meal);
    }

    protected close(): void {
        this.mealDetailFacade.close(this.meal);
    }

    protected toggleFavorite(): void {
        this.mealDetailFacade.toggleFavorite(this.meal);
    }

    protected toggleItemPreviewExpanded(): void {
        this.isItemPreviewExpanded.update(isExpanded => !isExpanded);
    }

    protected onRepeat(): void {
        this.repeating.set(true);
    }

    protected onEdit(): void {
        this.mealDetailFacade.edit(this.meal);
    }

    protected onDelete(): void {
        this.mealDetailFacade.delete(this.meal);
    }
}
