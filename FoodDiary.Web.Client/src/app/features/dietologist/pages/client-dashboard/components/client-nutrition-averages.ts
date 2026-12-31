import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit';

import type { ClientNutritionComparison } from '../client-dashboard-lib/client-nutrition-comparison';

@Component({
    selector: 'fd-client-nutrition-averages',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './client-nutrition-averages.html',
    styleUrl: './client-nutrition-averages.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientNutritionAveragesComponent {
    public readonly data = input.required<ClientNutritionComparison>();
    public readonly formatter = input.required<Intl.NumberFormat>();

    protected readonly periods = computed(() => {
        const { current, currentLabel, previous, previousLabel } = this.data();
        const number = this.formatter();
        return [
            { ...current, label: currentLabel, previous: false },
            { ...previous, label: previousLabel, previous: true },
        ]
            .filter(period => !period.previous || period.count > 0)
            .map(period => ({ ...period, value: period.value === null ? null : number.format(period.value) }));
    });
}
