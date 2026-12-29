import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import type { MealPlanSource } from '../../../../lib/list/meal-plan-list-query';
import { buildMealPlanDietFilterOptions } from '../../../../lib/meal-plan-view.mapper';
import type { DietType } from '../../../../models/meal-plan.data';

@Component({
    selector: 'fd-meal-plan-list-filters',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './meal-plan-list-filters.html',
    styleUrl: './meal-plan-list-filters.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanListFiltersComponent {
    private readonly translate = inject(TranslateService);
    private readonly languageChange = toSignal(this.translate.onLangChange);
    public readonly selectedType = input.required<DietType | null>();
    public readonly selectedSource = input<MealPlanSource>('all');
    public readonly savedCount = input<number | null>(null);
    public readonly sourceChange = output<MealPlanSource>();
    public readonly filterChange = output<DietType | null>();
    protected readonly sourceOptions = computed<Array<FdUiSegmentedToggleOption<MealPlanSource>>>(() => {
        this.languageChange();
        const count = this.savedCount();
        return [
            { value: 'curated', labelKey: 'MEAL_PLANS.CATALOG_UI.CATALOG' },
            {
                value: 'saved',
                label: this.translate.instant(count === null ? 'MEAL_PLANS.CATALOG_UI.MINE' : 'MEAL_PLANS.CATALOG_UI.MINE_COUNT', {
                    count,
                }),
            },
        ];
    });
    protected readonly source = computed(() => (this.selectedSource() === 'saved' ? 'saved' : 'curated'));
    protected readonly options = computed(() => buildMealPlanDietFilterOptions(this.selectedType()));
    protected readonly selectedLabelKey = computed(() =>
        this.selectedType() === null ? null : this.options().find(item => item.value === this.selectedType())?.labelKey,
    );
}
