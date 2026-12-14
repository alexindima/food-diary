import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';

import { resolveTranslateLanguage } from '../../../../../shared/i18n/translate-language.utils';
import { UserDateTimePipe } from '../../../../../shared/i18n/user-date-time.pipe';
import type { Meal } from '../../../../../shared/models/meal.data';
import { ChartColorsService } from '../../../../../shared/theme/chart-colors.service';
import { MealDetailFacade } from '../../../lib/detail/meal-detail.facade';
import { buildMealDetailViewModel } from '../meal-detail-lib/meal-detail.mapper';
import { MealDetailSummaryComponent } from '../meal-detail-summary/meal-detail-summary';

@Component({
    selector: 'fd-meal-detail',
    imports: [
        TranslatePipe,
        UserDateTimePipe,
        FdUiHintDirective,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiDialogHeaderDirective,
        FdUiButtonComponent,
        MealDetailSummaryComponent,
    ],
    templateUrl: './meal-detail.html',
    styleUrl: './meal-detail.scss',
    providers: [MealDetailFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealDetailComponent {
    protected readonly meal = inject<Meal>(FD_UI_DIALOG_DATA);
    private readonly palette = inject(ChartColorsService).palette;
    private readonly translate = inject(TranslateService);
    private readonly mealDetailFacade = inject(MealDetailFacade);

    protected readonly isFavorite = this.mealDetailFacade.isFavorite;
    protected readonly isFavoriteLoading = this.mealDetailFacade.isFavoriteLoading;
    protected readonly favoriteIcon = this.mealDetailFacade.favoriteIcon;
    protected readonly favoriteAriaLabelKey = this.mealDetailFacade.favoriteAriaLabelKey;

    protected readonly isItemPreviewExpanded = signal(false);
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
        this.mealDetailFacade.repeat(this.meal);
    }

    protected onEdit(): void {
        this.mealDetailFacade.edit(this.meal);
    }

    protected onDelete(): void {
        this.mealDetailFacade.delete(this.meal);
    }
}
