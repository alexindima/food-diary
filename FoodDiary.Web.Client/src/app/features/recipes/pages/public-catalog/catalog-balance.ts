import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardComponent,
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiCardSurfaceDirective,
    FdUiSelectComponent,
    FdUiSwitchComponent,
} from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { getLocalizedNumberFormatter } from '../../../../shared/i18n/localized-number-formatter';
import { MEAL_TYPE_OPTIONS, type MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { CatalogGoalsFacade } from '../../lib/catalog-goals.facade';
import { searchBudget, snackLimit } from '../../lib/catalog-nutrition';

@Component({
    selector: 'fd-catalog-balance',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        DecimalPipe,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiSelectComponent,
        FdUiSwitchComponent,
        PageSkeletonComponent,
    ],
    templateUrl: './catalog-balance.html',
    styleUrl: './catalog-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogBalanceComponent {
    protected readonly goals = inject(CatalogGoalsFacade);
    private readonly translate = inject(TranslateService);
    public readonly match = model.required<boolean>();
    public readonly mealType = model.required<MealTypeOption>();
    public readonly appLanguage = input.required<string>();
    private readonly balance = computed(() => {
        const result = this.goals.displayed();
        return result === 'incomplete' ? null : (result ?? null);
    });
    protected readonly budget = computed(() => {
        const balance = this.balance();
        return balance !== null ? searchBudget(balance) : null;
    });
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.goals.loading(), this.goals.displayed() !== undefined));
    protected readonly mealTypes = computed(() => {
        const balance = this.balance();
        if (balance === null || !this.match()) {
            return null;
        }
        const limit = Math.max(0, Math.min(balance.calories, snackLimit(balance)));
        const calories = getLocalizedNumberFormatter(this.appLanguage(), 0, 1).format(limit);
        return MEAL_TYPE_OPTIONS.map(value => ({
            value,
            label:
                value === 'SNACK'
                    ? this.translate.instant('PUBLIC_RECIPES.CATALOG_UI.SNACK_LIMIT', { value: calories })
                    : this.translate.instant(`MEAL_TYPES.${value}`),
        }));
    });
}
