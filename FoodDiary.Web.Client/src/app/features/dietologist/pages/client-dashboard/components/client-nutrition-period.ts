import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { periodLabel } from '../client-dashboard-lib/client-nutrition-days';

@Component({
    selector: 'fd-client-nutrition-period',
    imports: [FdUiButtonComponent, FdUiIconComponent, TranslatePipe],
    templateUrl: './client-nutrition-period.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClientNutritionPeriodComponent {
    private readonly locale = injectCurrentLanguage();
    public readonly dateFrom = input.required<string>();
    public readonly dateTo = input.required<string>();
    public readonly choosePeriod = output();
    protected readonly range = computed(() => periodLabel(this.dateFrom(), this.dateTo(), this.locale()));
}
