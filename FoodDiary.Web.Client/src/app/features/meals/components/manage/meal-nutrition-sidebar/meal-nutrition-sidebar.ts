import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    ElementRef,
    inject,
    input,
    model,
    viewChild,
} from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FD_VALIDATION_ERRORS, type FdValidationErrors, resolveSignalFormFieldError } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';

import {
    NutritionEditorComponent,
    type NutritionEditorFieldErrors,
    type NutritionEditorSignalForm,
    type NutritionEditorWarning,
} from '../../../../../components/shared/nutrition-editor/nutrition-editor';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import { MANUAL_NUTRITION_MAX_CALORIES, MANUAL_NUTRITION_MAX_NUTRIENT } from '../../../../../shared/lib/nutrition.constants';
import type { Meal } from '../../../../../shared/models/meal.data';
import { scrollElementIntoView } from '../../../../../shared/ui/scroll/scroll-element-into-view';
import { injectMealDayBalance } from '../../../lib/quick/quick-meal-balance.facade';
import { hasQuickMealBalanceData } from '../../../lib/quick/quick-meal-nutrition';
import { QUICK_MACROS } from '../../quick-meal-drawer/quick-meal-display';
import type {
    CalorieMismatchWarning,
    MacroBarState,
    MealFormValues,
    NutritionMode,
    NutritionTotals,
} from '../meal-manage-lib/meal-manage.types';
import { buildMealNutritionModeOptions } from '../meal-manage-lib/meal-manage-options.mapper';
import { mealDayPreview } from './meal-day-preview';
import { MealDaySummaryComponent } from './meal-day-summary';

@Component({
    selector: 'fd-meal-nutrition-sidebar',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        LocalizedNumberPipe,
        MealDaySummaryComponent,
        NutritionEditorComponent,
    ],
    templateUrl: './meal-nutrition-sidebar.html',
    styleUrl: './meal-nutrition-sidebar.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealNutritionSidebarComponent {
    private readonly translateService = inject(TranslateService);
    private readonly validationErrors = inject<FdValidationErrors>(FD_VALIDATION_ERRORS, { optional: true });
    protected readonly language = injectCurrentLanguage();

    public readonly mealForm = input.required<FieldTree<MealFormValues>>();
    public readonly initialInstant = input<Date | null>(null);
    public readonly meal = input<Meal | null>(null);
    public readonly totals = input.required<NutritionTotals>();
    public readonly macroBarState = input.required<MacroBarState>();
    public readonly nutritionMode = model.required<NutritionMode>();
    public readonly nutritionWarning = input.required<CalorieMismatchWarning | null>();
    public readonly caloriesError = input.required<string | null>();
    public readonly macrosError = input.required<string | null>();
    public readonly expanded = model(false);
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
    private readonly card = viewChild.required<FdUiCardComponent, ElementRef<HTMLElement>>('nutritionCard', { read: ElementRef });

    protected readonly maxCalories = MANUAL_NUTRITION_MAX_CALORIES;
    protected readonly maxNutrient = MANUAL_NUTRITION_MAX_NUTRIENT;
    protected readonly macros = QUICK_MACROS;
    private readonly complete = computed(() => hasQuickMealBalanceData(this.totals()));
    protected readonly diary = injectMealDayBalance(
        () => ({
            date: this.mealForm().date().value(),
            time: this.mealForm().time().value(),
            original: this.meal()?.date ?? this.initialInstant(),
        }),
        this.complete,
    );
    protected readonly preview = computed(() =>
        mealDayPreview({
            balance: this.diary.result(),
            day: this.diary.day(),
            calendar: this.diary.calendar(),
            original: this.meal(),
            totals: this.totals(),
        }),
    );
    protected readonly mealLabel = computed(() => {
        const type = normalizeMealType(this.mealForm().mealType().value());
        return type === null ? 'MEAL_NUTRITION.TITLE' : `MEAL_TYPES.${type}`;
    });
    protected readonly dayStatus = computed(() => {
        if (!this.complete()) {
            return 'QUICK_MEAL.PARTIAL';
        }
        if (this.diary.day() === undefined) {
            return 'MEAL_NUTRITION.INVALID_DATE';
        }
        if (this.diary.loading()) {
            return 'COMMON.LOADING';
        }
        return this.diary.result() === 'incomplete' ? 'NUTRITION_COMPLETENESS.DAY_PARTIAL' : 'MEAL_NUTRITION.NO_GOAL';
    });
    protected readonly modeLabel = computed(() =>
        this.nutritionMode() === 'auto' ? 'MEAL_MANAGE.NUTRITION_MODE.AUTO' : 'MEAL_MANAGE.NUTRITION_MODE.MANUAL',
    );
    protected readonly nutritionForm = computed<NutritionEditorSignalForm>(() => {
        const form = this.mealForm();
        return {
            calories: form.manualCalories,
            proteins: form.manualProteins,
            fats: form.manualFats,
            carbs: form.manualCarbs,
            fiber: form.manualFiber,
            alcohol: form.manualAlcohol,
        };
    });
    protected readonly nutritionModeOptions = computed(() => {
        this.language();
        return buildMealNutritionModeOptions(this.translateService);
    });
    protected readonly nutritionEditorWarning = computed<NutritionEditorWarning | null>(() => {
        const warning = this.nutritionWarning();
        return warning === null ? null : { kind: 'caloriesMismatch', ...warning };
    });
    protected readonly nutritionFieldErrors = computed<NutritionEditorFieldErrors>(() => {
        if (this.nutritionMode() === 'auto') {
            return {};
        }

        const form = this.mealForm();
        return {
            calories: this.getFieldError(form.manualCalories),
            proteins: this.getFieldError(form.manualProteins),
            fats: this.getFieldError(form.manualFats),
            carbs: this.getFieldError(form.manualCarbs),
            fiber: this.getFieldError(form.manualFiber),
            alcohol: this.getFieldError(form.manualAlcohol),
        };
    });
    protected readonly isNutritionReadonly = computed(() => this.nutritionMode() === 'auto');
    protected readonly showManualNutritionHint = computed(() => !this.isNutritionReadonly());
    private readonly hasManualError = computed(
        () =>
            !this.isNutritionReadonly() &&
            (this.caloriesError() !== null ||
                this.macrosError() !== null ||
                Object.values(this.nutritionFieldErrors()).some(message => message !== null)),
    );

    public constructor() {
        effect(() => {
            if (this.hasManualError() && !this.expanded()) {
                this.expanded.set(true);
            }
        });
        afterRenderEffect(() => {
            if (this.expanded()) {
                this.revealHeading();
            }
        });
    }

    private revealHeading(): void {
        const heading = this.heading().nativeElement;
        const view = heading.ownerDocument.defaultView;
        if (view === null) {
            return;
        }
        // The mobile scroll margins reserve space for the page header and fixed save controls.
        const style = view.getComputedStyle(heading);
        const top = Number.parseFloat(style.scrollMarginBlockStart);
        const bottom = view.innerHeight - Number.parseFloat(style.scrollMarginBlockEnd);
        const rect = this.card().nativeElement.getBoundingClientRect();
        if (top > 0 && (rect.top < top || rect.bottom > bottom)) {
            scrollElementIntoView(heading);
        }
    }

    protected toggleDetails(): void {
        this.expanded.update(value => !value);
    }

    protected onNutritionModeChange(nextMode: NutritionMode): void {
        this.nutritionMode.set(nextMode);
    }

    private getFieldError(field: NutritionEditorSignalForm[keyof NutritionEditorSignalForm]): string | null {
        return resolveSignalFormFieldError(field, this.validationErrors, this.translateService);
    }
}
