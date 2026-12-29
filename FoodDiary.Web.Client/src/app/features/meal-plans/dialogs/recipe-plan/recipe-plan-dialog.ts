import { LowerCasePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    createImageFailureState,
    FdUiButtonComponent,
    FdUiDialogComponent,
    FdUiDialogFooterDirective,
    FdUiLoaderComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { servingLabel } from '../../lib/plan-calendar';
import { MAX_SERVINGS, RecipePlanFacade } from '../../lib/recipe-plan.facade';
import { changesDay, type RecipePlanDay } from '../../lib/recipe-plan-preview';
import { RecipePlanEnergyComponent } from './recipe-plan-energy';
import { RecipePlanPickerComponent } from './recipe-plan-picker';

function actionKey(creating: boolean, included: RecipePlanDay[]): string {
    if (creating) {
        return 'MEAL_PLANS.RECIPE.CREATE';
    }
    if (included.some(day => day.replace)) {
        if (included.length > 1) {
            return 'MEAL_PLANS.RECIPE.ADD_REPLACE';
        }
        return included[0]?.occupied?.sameRecipe === true ? 'MEAL_PLANS.RECIPE.CHANGE_SERVINGS' : 'MEAL_PLANS.RECIPE.REPLACE_MEAL';
    }
    return included.length > 1 ? 'MEAL_PLANS.RECIPE.ADD_DAYS' : 'MEAL_PLANS.RECIPE.ADD';
}

@Component({
    selector: 'fd-recipe-plan-dialog',
    imports: [
        LowerCasePipe,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiLoaderComponent,
        RecipePlanPickerComponent,
        RecipePlanEnergyComponent,
    ],
    templateUrl: './recipe-plan-dialog.html',
    styleUrl: './recipe-plan-dialog.scss',
    providers: [RecipePlanFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipePlanDialogComponent {
    protected readonly vm = inject(RecipePlanFacade);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    protected readonly maxServings = MAX_SERVINGS;
    protected readonly macros = [
        { type: 'proteins', key: 'NUTRITION_EDITOR.PROTEINS' },
        { type: 'fats', key: 'NUTRITION_EDITOR.FATS' },
        { type: 'carbs', key: 'NUTRITION_EDITOR.CARBS' },
    ] as const;
    private readonly photo = computed(() => this.vm.recipe()?.imageUrl?.trim() ?? '');
    protected readonly failure = createImageFailureState(() => [this.photo()]);
    protected readonly image = computed(() => {
        const url = this.photo();
        return url.length > 0 && !this.failure.unavailable().has(url) ? url : null;
    });
    protected readonly ready = computed(() => !this.vm.loading() && this.vm.error() === null);
    protected readonly creating = computed(() => this.ready() && this.vm.planId() === null);
    protected readonly summary = computed(() => {
        const language = this.language();
        const selected = this.vm.days().filter(day => day.selected);
        const included = selected.filter(changesDay);
        const count = included.length;
        const portions = count * this.vm.servings();
        const category = new Intl.PluralRules(language).select(count).toUpperCase();
        const days = this.translate.instant(`MEAL_PLANS.DAYS_${category}`, { count });
        const servings = `${portions} ${this.translate.instant(servingLabel(portions, language))}`;
        const meal = this.translate.instant(`MEAL_PLANS.MEAL_TYPE.${this.vm.mealType().toUpperCase()}`);
        return {
            days,
            servings,
            meal,
            action: actionKey(this.creating(), included),
            note: count === 0 ? 'MEAL_PLANS.RECIPE.ALL_SKIPPED' : count === 1 ? 'MEAL_PLANS.RECIPE.TOTAL' : 'MEAL_PLANS.RECIPE.SUMMARY',
            selected,
        };
    });
    protected readonly disabledReason = computed(() => {
        if (!this.ready() || this.vm.saving()) {
            return 'DISABLED_HINTS.OPERATION_BUSY';
        }
        if (this.vm.readOnlyPlan()) {
            return 'MEAL_PLANS.RECIPE_STATUS.INCOMPLETE_PLAN';
        }
        if (this.creating() && this.vm.name().trim().length === 0) {
            return 'MEAL_PLANS.RECIPE.NAME_REQUIRED';
        }
        return this.summary().selected.length === 0 ? 'MEAL_PLANS.RECIPE.NO_DAYS' : 'MEAL_PLANS.RECIPE.ALL_SKIPPED';
    });
}
