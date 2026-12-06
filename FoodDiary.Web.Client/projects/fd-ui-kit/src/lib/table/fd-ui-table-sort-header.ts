import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { FdUiButtonComponent } from '../button/fd-ui-button';

export type FdUiTableSortDirection = 'ascending' | 'descending';

@Component({
    selector: 'th[fdUiTableSort]',
    imports: [FdUiButtonComponent],
    templateUrl: './fd-ui-table-sort-header.html',
    host: {
        scope: 'col',
        '[attr.aria-sort]': 'direction()',
    },
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiTableSortHeaderComponent {
    public readonly direction = input.required<FdUiTableSortDirection | null | undefined>({ alias: 'fdUiTableSort' });
    public readonly label = input.required<string>();
    public readonly fdUiSortSelected = output();

    protected readonly icon = computed(() => {
        switch (this.direction()) {
            case 'ascending': {
                return 'arrow_upward';
            }
            case 'descending': {
                return 'arrow_downward';
            }
            case null:
            case undefined: {
                return 'unfold_more';
            }
        }
    });
}
