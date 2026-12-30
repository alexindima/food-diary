import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiPieChartComponent } from 'fd-ui-kit/pie-chart/fd-ui-pie-chart';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { QuickMealService } from '../../lib/quick/quick-meal.service';
import { QuickMealBalanceFacade } from '../../lib/quick/quick-meal-balance.facade';
import { hasQuickMealBalanceData, quickMealNutrition } from '../../lib/quick/quick-meal-nutrition';
import { QUICK_MACROS } from './quick-meal-display';

@Component({
    selector: 'fd-quick-meal-summary',
    imports: [NgTemplateOutlet, FdUiButtonComponent, FdUiIconComponent, FdUiPieChartComponent, LocalizedNumberPipe, TranslatePipe],
    templateUrl: './quick-meal-summary.html',
    styleUrl: './quick-meal-summary.scss',
    providers: [QuickMealBalanceFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickMealSummaryComponent {
    private readonly draft = inject(QuickMealService);
    private readonly translate = inject(TranslateService);
    protected readonly balance = inject(QuickMealBalanceFacade);
    protected readonly language = injectCurrentLanguage();
    protected readonly expanded = signal(false);
    protected readonly macros = QUICK_MACROS;
    protected readonly totals = computed(() => quickMealNutrition(this.draft.items()));
    protected readonly complete = computed(() => this.draft.items().every(hasQuickMealBalanceData));
    protected readonly segments = computed(() => {
        this.language();
        const totals = this.totals();
        return QUICK_MACROS.map(macro => ({
            label: this.translate.instant(macro.label),
            value: Math.round(totals[macro.key] * macro.factor),
            color: `var(--fd-color-nutrition-${macro.key})`,
        }));
    });
    protected readonly remaining = computed(() => {
        const data = this.balance.remaining();
        if (data === null) {
            return null;
        }
        const kcal = Math.round(data.calories);
        return {
            caption: kcal < 0 ? 'QUICK_MEAL.OVER' : kcal > 0 ? 'QUICK_MEAL.LEFT' : 'QUICK_MEAL.REACHED',
            kcal: Math.abs(kcal),
            macros: QUICK_MACROS.map(macro => ({
                label: macro.label,
                amount: Math.abs(data[macro.key]),
                exceeded: data[macro.key] < 0,
            })),
        };
    });
    protected toggle(): void {
        this.expanded.update(value => !value);
    }
}
