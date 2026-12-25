import { ChangeDetectionStrategy, Component, computed, type ElementRef, input, model, output, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent, FdUiIconComponent, FdUiSegmentedToggleComponent, type FdUiSegmentedToggleOption } from 'fd-ui-kit';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import type { MacroKey, MacroPresetKey } from '../../lib/goals.facade';
import { GoalsBalanceActionsComponent } from './goals-balance-actions';
import {
    calculateMacroDistribution,
    type GoalNumberKey,
    type GoalsDraft,
    type GoalsMacroDraft,
    isGoalNumberValid,
} from './goals-editor.models';
import { GoalsMacroControlComponent } from './goals-macro-control';
import { GoalsNumberInputDirective } from './goals-number-input.directive';
import type { RecalculationCommand } from './goals-recalculation';

const ARC_GAP = 0.44;

@Component({
    selector: 'fd-goals-nutrition-card',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        GoalsBalanceActionsComponent,
        FdUiCardComponent,
        FdUiSelectComponent,
        FdUiSegmentedToggleComponent,
        FdUiIconComponent,
        FdUiFormErrorComponent,
        GoalsNumberInputDirective,
        GoalsMacroControlComponent,
    ],
    templateUrl: './goals-nutrition-card.html',
    styleUrl: './goals-nutrition-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsNutritionCardComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('heading');
    public readonly draft = input.required<GoalsDraft>();
    public readonly canUndo = input(false);
    public readonly recalculate = output<RecalculationCommand>();
    public readonly selectedDayName = input<string | null>(null);
    public readonly toggleBase = output();
    public readonly calories = input.required<number>();
    public readonly macros = input.required<GoalsMacroDraft[]>();
    public readonly incompleteNumbers = input.required<ReadonlySet<GoalNumberKey>>();
    public readonly presetChange = output<MacroPresetKey>();
    public readonly presetOptions = input.required<Array<FdUiSelectOption<MacroPresetKey>>>();
    public readonly percentMode = model.required<boolean>();
    public readonly caloriesChange = output<number | null>();
    public readonly macroChange = output<{ key: MacroKey; value: number | null }>();
    protected readonly units: Array<FdUiSegmentedToggleOption<'grams' | 'percent'>> = [
        { value: 'grams', labelKey: 'GENERAL.UNITS.G' },
        { value: 'percent', label: '%' },
    ];
    protected readonly caloriesIncomplete = computed(() => this.incompleteNumbers().has('calories'));
    protected readonly caloriesInvalid = computed(() => this.caloriesIncomplete() || !isGoalNumberValid(this.calories()));
    protected readonly noBase = computed(() => this.caloriesInvalid() || this.calories() === 0);
    protected readonly energyLabel = computed(() => (this.draft().cyclingEnabled ? 'GOALS_PAGE.BALANCE.BASE' : 'GOALS_PAGE.DAILY_TARGET'));
    protected readonly allocation = computed(() => calculateMacroDistribution(this.macros(), this.calories()));
    protected readonly scaledDay = computed(
        () => this.draft().cyclingEnabled && this.selectedDayName() !== null && this.draft().scaleMacros,
    );
    protected readonly difference = computed(() => Math.round(this.calories()) - this.allocation().allocated);
    protected readonly balance = computed(() => {
        if (this.noBase()) {
            return { key: 'GOALS_PAGE.BALANCE.NO_BASE', icon: 'info', type: 'empty' };
        }
        if (this.difference() > 0) {
            return { key: 'GOALS_PAGE.BALANCE.REMAINING', icon: 'radio_button_unchecked', type: 'remaining' };
        }
        if (this.difference() < 0) {
            return { key: 'GOALS_PAGE.BALANCE.EXCESS', icon: 'error_outline', type: 'over' };
        }
        return { key: 'GOALS_PAGE.BALANCE.FULL', icon: 'check_circle_outline', type: 'full' };
    });
    protected readonly excessArc = computed(() => {
        const width = this.noBase() ? 0 : Math.min(PERCENT_MULTIPLIER, (this.allocation().excess / this.calories()) * PERCENT_MULTIPLIER);
        return `${width} 100`;
    });
    protected readonly arcs = computed(() => {
        let offset = 0;
        const parts = this.allocation().segments;
        return (['fats', 'carbs', 'protein'] as const).flatMap(key => {
            const segment = parts.find(item => item.key === key);
            if (segment === undefined) {
                return [];
            }
            const width = this.noBase() ? 0 : segment.width;
            const arc = { key, color: segment.accent, offset: -offset, dash: `${Math.max(0, width - ARC_GAP)} 100` };
            offset += width;
            return [arc];
        });
    });
    protected readonly editableMacros = computed(() =>
        this.macros().map(macro => {
            const incomplete = this.incompleteNumbers().has(macro.key);
            const percent = this.percentMode() && macro.key !== 'fiber';
            const segment = this.allocation().segments.find(s => s.key === macro.key);
            const invalid = incomplete || !isGoalNumberValid(macro.value);
            const locked = this.scaledDay() && macro.key !== 'fiber';
            return {
                ...macro,
                incomplete,
                invalid,
                percentMode: percent,
                locked,
                disabled: locked || (percent && this.noBase()),
                display: percent && !invalid ? macro.percent : macro.value,
                energy: segment?.energy ?? null,
            };
        }),
    );
}
