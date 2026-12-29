import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, untracked } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiFocusWhenDirective,
    FdUiIconComponent,
    FdUiInputComponent,
    FdUiSelectComponent,
    FdUiTextEnterDirective,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { dateCaption, dateSpan, DAYS_IN_WEEK } from '../../lib/plan-calendar';
import { NAME_LIMIT, RecipePlanFacade } from '../../lib/recipe-plan.facade';

@Component({
    selector: 'fd-recipe-plan-picker',
    imports: [
        TranslatePipe,
        FormField,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiIconComponent,
        FdUiButtonComponent,
        FdUiFocusWhenDirective,
        FdUiTextEnterDirective,
    ],
    templateUrl: './recipe-plan-picker.html',
    styleUrl: './recipe-plan-picker.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RecipePlanPickerComponent {
    protected readonly vm = inject(RecipePlanFacade);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    protected readonly name = form(this.vm.name);
    protected readonly emptyName = computed(() => this.vm.name().trim().length === 0);
    protected readonly nameLimit = NAME_LIMIT;
    protected readonly meals = [
        { type: 'Breakfast', label: 'MEAL_PLANS.MEAL_TYPE.BREAKFAST', icon: 'coffee' },
        { type: 'Lunch', label: 'MEAL_PLANS.MEAL_TYPE.LUNCH', icon: 'wb_sunny' },
        { type: 'Dinner', label: 'MEAL_PLANS.MEAL_TYPE.DINNER', icon: 'nights_stay' },
        { type: 'Snack', label: 'MEAL_PLANS.MEAL_TYPE.SNACK', icon: 'cookie' },
    ];
    protected readonly options = computed(() => {
        this.language();
        return [
            ...this.vm.plans().map(plan => ({ value: plan.id, label: plan.name })),
            { value: null, label: this.translate.instant('MEAL_PLANS.RECIPE.NEW') },
        ];
    });
    private previousPlan: string | null = null;
    protected readonly offset = linkedSignal({
        source: this.vm.planId,
        computation: () => {
            const first = untracked(this.vm.days).findIndex(day => day.selected);
            return Math.floor(Math.max(first, 0) / DAYS_IN_WEEK) * DAYS_IN_WEEK;
        },
    });
    protected readonly weekSize = DAYS_IN_WEEK;
    protected readonly week = computed(() => {
        const language = this.language();
        const days = this.vm.days();
        const visible = days.slice(this.offset(), this.offset() + DAYS_IN_WEEK);
        const start = visible[0]?.date ?? '';
        const meal = this.translate.instant(`MEAL_PLANS.MEAL_TYPE.${this.vm.mealType().toUpperCase()}`);
        const heading = start.length > 0 ? dateSpan(start, visible.length, language) : this.translate.instant('MEAL_PLANS.RECIPE.DAYS');
        return {
            heading,
            undated: start.length === 0,
            last: this.offset() + visible.length,
            more: days.length > DAYS_IN_WEEK,
            numbers: visible.map(day => day.number),
            allKey: visible.every(day => day.selected)
                ? 'MEAL_PLANS.RECIPE.CLEAR'
                : visible.length === DAYS_IN_WEEK
                  ? 'MEAL_PLANS.RECIPE.WHOLE_WEEK'
                  : 'MEAL_PLANS.UI.ALL_DAYS',
            hasOccupied: visible.some(day => day.occupied !== null),
            dates: visible.map(day => {
                const weekday = dateCaption(day.date, language, { weekday: 'short' });
                const date = dateCaption(day.date, language, { weekday: 'long', day: 'numeric', month: 'long' });
                const label = date.length > 0 ? date : this.translate.instant('MEAL_PLANS.DAY', { number: day.number });
                return {
                    number: day.number,
                    title: weekday.length > 0 ? weekday : this.translate.instant('MEAL_PLANS.UI.DAY'),
                    value: day.date.length > 0 ? dateCaption(day.date, language, { day: 'numeric' }) : day.number,
                    selected: day.selected,
                    occupied: day.occupied !== null,
                    label: day.occupied === null ? label : this.translate.instant('MEAL_PLANS.RECIPE.CONFLICT', { day: label, meal }),
                };
            }),
        };
    });

    protected selectPlan(id: string | null): void {
        this.previousPlan = this.vm.planId();
        this.vm.selectPlan(id);
    }

    protected back(): void {
        const id = this.previousPlan ?? this.vm.plans()[0]?.id;
        if (id !== undefined) {
            this.vm.selectPlan(id);
        }
    }
}
