import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { QUICK_MACROS } from '../../quick-meal-drawer/quick-meal-display';
import type { NutritionTotals } from '../meal-manage-lib/meal-manage.types';

@Component({
    selector: 'fd-meal-nutrition-compact',
    imports: [FdUiButtonComponent, TranslatePipe, LocalizedNumberPipe],
    templateUrl: './meal-nutrition-compact.html',
    styleUrl: './meal-nutrition-compact.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealNutritionCompactComponent {
    protected readonly language = injectCurrentLanguage();
    public readonly totals = input.required<NutritionTotals>();
    public readonly expanded = input(false);
    public readonly toggleRequested = output();
    protected readonly macros = QUICK_MACROS;
    protected readonly hasMacros = computed(() => QUICK_MACROS.some(macro => this.totals()[macro.key] !== null));
}
