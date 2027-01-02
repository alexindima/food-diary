import { afterRenderEffect, ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { CalendarDatePipe } from '../../../../shared/i18n/calendar-date.pipe';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { resolveMealImageUrl } from '../../../../shared/lib/meal-image.util';
import { normalizeMealType } from '../../../../shared/lib/meal-type.util';
import { calendarDate } from '../../../../shared/models/semantics/date-value';
import { FavoriteFoodsFacade } from '../../lib/favorites/favorite-foods.facade';
import { MealListFacade } from '../../lib/list/meal-list.facade';
import { FavoriteRowsComponent } from './favorite-rows';
import { FavoriteSummaryComponent } from './favorite-summary';

@Component({
    selector: 'fd-favorite-foods-dialog',
    imports: [
        CalendarDatePipe,
        FavoriteRowsComponent,
        FavoriteSummaryComponent,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiDialogComponent,
        FdUiDialogHeaderDirective,
        FdUiDialogFooterDirective,
        FdUiInputComponent,
        FdUiPaginationComponent,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './favorite-foods-dialog.html',
    styleUrl: './favorite-foods-dialog.scss',
    providers: [FavoriteFoodsFacade, MealListFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FavoriteFoodsDialogComponent {
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    protected readonly vm = inject(FavoriteFoodsFacade);
    private readonly ref = inject(FdUiDialogRef<FavoriteFoodsDialogComponent, boolean>);
    protected readonly language = injectCurrentLanguage();
    protected readonly tabs: FdUiSegmentedToggleOption[] = [
        { value: 'overview', labelKey: 'FAVORITE_FOODS.OVERVIEW' },
        { value: 'products', labelKey: 'MEAL_PICKER.TABS.PRODUCTS' },
        { value: 'recipes', labelKey: 'MEAL_PICKER.TABS.RECIPES' },
        { value: 'meals', labelKey: 'FAVORITE_FOODS.MEALS' },
    ];
    protected readonly date = computed(() => calendarDate(this.vm.balance.day() ?? this.vm.when().date));
    protected readonly meals = computed(() =>
        this.vm.selectedOnly()
            ? []
            : (this.vm.list()?.meals ?? []).map(row => ({
                  row,
                  label: `MEAL_TYPES.${normalizeMealType(row.mealType) ?? 'OTHER'}`,
                  description: row.itemNames?.slice(0, 2).join(', '),
                  image: resolveMealImageUrl(row.imageUrl ?? row.itemImageUrls?.[0], row.mealType),
                  calories: row.unknownNutrients?.some(key => /^calories(PerBase)?$/i.test(key)) === true ? null : row.totalCalories,
              })),
    );

    public constructor() {
        afterRenderEffect(() => {
            const target = this.vm.focus();
            if (target === null || this.vm.pending() || this.vm.loading()) {
                return;
            }
            const button =
                target === 'undo'
                    ? this.host.nativeElement.querySelector<HTMLButtonElement>('.undo button')
                    : [...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('[data-favorite]')].find(
                          el => el.dataset['favorite'] === target,
                      );
            button?.focus();
            this.vm.focus.set(null);
        });
        effect(() => {
            if (!this.vm.active()) {
                this.close();
            }
        });
    }

    protected tab(value: string): void {
        if (value === 'overview' || value === 'products' || value === 'recipes' || value === 'meals') {
            this.vm.tab.set(value);
            this.page(1);
        }
    }
    protected search(value: string | number | null): void {
        this.vm.search.set(String(value ?? ''));
        this.page(1);
    }
    protected page(page: number): void {
        this.vm.selectedOnly.set(false);
        this.vm.page.set(page);
    }
    protected close(repeat = false): void {
        this.ref.close(repeat);
    }
    protected commit(): void {
        this.vm.apply(() => {
            this.close();
        });
    }
    protected repeat(index: number): void {
        const meal = this.meals()[index];
        if (meal !== undefined) {
            this.vm.repeat(meal.row, () => {
                if (this.vm.selected().length === 0) {
                    this.close(true);
                }
            });
        }
    }
}
