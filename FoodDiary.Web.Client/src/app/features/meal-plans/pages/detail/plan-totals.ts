import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { type MenuDay, totalOf } from '../../lib/plan-calendar';

const MACROS = [
    { key: 'proteins', label: 'GENERAL.NUTRIENTS.PROTEIN', factor: 4 },
    { key: 'fats', label: 'GENERAL.NUTRIENTS.FAT', factor: 9 },
    { key: 'carbs', label: 'GENERAL.NUTRIENTS.CARB', factor: 4 },
] as const;

@Component({
    selector: 'fd-plan-totals',
    imports: [FdUiCardComponent, FdUiIconComponent, FdUiButtonComponent, TranslatePipe, LocalizedNumberPipe],
    templateUrl: './plan-totals.html',
    styleUrl: './plan-totals.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlanTotalsComponent {
    public readonly day = input.required<MenuDay>();
    public readonly singleDay = input(false);
    public readonly target = input<number | null | undefined>();
    public readonly shopping = output();
    protected readonly language = injectCurrentLanguage();
    protected readonly macros = computed(() => {
        const day = this.day();
        return day.hasUnavailableMeals
            ? []
            : MACROS.map(macro => ({ ...macro, value: totalOf([...day.meals, ...(day.products ?? [])], macro.key) }));
    });
    protected readonly complete = computed(() => {
        const macros = this.macros();
        return (
            macros.every((macro): macro is typeof macro & { value: number } => macro.value !== null) &&
            macros.some(macro => macro.value > 0)
        );
    });
}
