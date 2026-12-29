import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiSwitchComponent } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { CatalogGoalsFacade } from '../../lib/catalog-goals.facade';
import { searchBudget } from '../../lib/catalog-nutrition';
@Component({
    selector: 'fd-catalog-balance',
    imports: [DecimalPipe, TranslatePipe, FdUiButtonComponent, FdUiSwitchComponent, PageSkeletonComponent],
    templateUrl: './catalog-balance.html',
    styleUrl: './catalog-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogBalanceComponent {
    protected readonly goals = inject(CatalogGoalsFacade);
    protected readonly budget = computed(() => {
        const balance = this.goals.remaining();
        return balance !== null ? searchBudget(balance) : null;
    });
    public readonly match = model.required<boolean>();
    public readonly appLanguage = input.required<string>();
}
