import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiActivateDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiLoaderComponent } from 'fd-ui-kit/loader/fd-ui-loader';
import { map } from 'rxjs';

import { LocalizedNumberPipe } from '../../../../../../shared/i18n/localized-number.pipe';
import type { MealPlanId } from '../../../../../../shared/models/semantics/entity-id';
import { FdCardHoverDirective } from '../../../../../../shared/ui/card-hover.directive';
import type { MealPlanSource } from '../../../../lib/list/meal-plan-list-query';
import type { MealPlanCardViewModel } from '../../../../lib/meal-plan-view.mapper';

@Component({
    selector: 'fd-meal-plan-list-content',
    imports: [
        FdUiActivateDirective,
        FdUiButtonComponent,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiIconComponent,
        FdUiLoaderComponent,
        FdCardHoverDirective,
    ],
    templateUrl: './meal-plan-list-content.html',
    styleUrl: '../../meal-plans-list-page.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanListContentComponent {
    private readonly translate = inject(TranslateService);
    protected readonly language = toSignal(this.translate.onLangChange.pipe(map(event => event.lang)), {
        initialValue: this.translate.getCurrentLang() ?? 'en',
    });
    public readonly isLoading = input.required<boolean>();
    public readonly plans = input.required<MealPlanCardViewModel[]>();
    public readonly filtered = input(false);
    public readonly source = input<MealPlanSource>('all');
    protected readonly emptyLabelKey = computed(() => {
        if (this.filtered()) {
            return 'MEAL_PLANS.EMPTY_FILTERED';
        }
        return this.source() === 'saved' ? 'MEAL_PLANS.EMPTY_SAVED' : 'MEAL_PLANS.EMPTY';
    });
    public readonly filterReset = output();
    public readonly planOpen = output<MealPlanId>();

    private readonly pluralRules = computed(() => new Intl.PluralRules(this.language()));
    protected readonly planCards = computed(() => {
        const rules = this.pluralRules();
        return this.plans().map(plan => ({
            ...plan,
            daysLabelKey: `MEAL_PLANS.DAYS_${rules.select(plan.durationDays).toUpperCase()}`,
            recipesLabelKey: `MEAL_PLANS.RECIPES_${rules.select(plan.totalRecipes).toUpperCase()}`,
        }));
    });
}
