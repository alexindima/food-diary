import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiSwitchComponent } from 'fd-ui-kit';

import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { CatalogGoalsFacade } from '../../lib/catalog-goals.facade';
@Component({
    selector: 'fd-catalog-balance',
    imports: [DecimalPipe, TranslatePipe, FdUiButtonComponent, FdUiSwitchComponent, PageSkeletonComponent],
    templateUrl: './catalog-balance.html',
    styleUrl: './catalog-balance.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogBalanceComponent {
    protected readonly goals = inject(CatalogGoalsFacade);
    public readonly match = model.required<boolean>();
    public readonly appLanguage = input.required<string>();
}
