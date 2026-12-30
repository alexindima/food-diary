import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';

import { resolvePaginationPage } from '../../../../shared/navigation/pagination-query.utils';
import { type CatalogFilters, catalogParams } from '../../lib/catalog-filters';

const MAX_VISIBLE_PAGES = 5;
const SIDE_PAGES = 2;

@Component({
    selector: 'fd-catalog-pager',
    imports: [RouterLink, TranslatePipe],
    templateUrl: './catalog-pager.html',
    styleUrl: './catalog-pager.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogPagerComponent {
    public readonly page = input.required<number>();
    public readonly totalPages = input.required<number>();
    public readonly filters = input.required<CatalogFilters>();
    public readonly appLanguage = input.required<string>();

    protected readonly pages = computed(() => {
        const count = resolvePaginationPage(this.totalPages(), this.totalPages());
        const first = Math.max(1, Math.min(this.page() - SIDE_PAGES, count - MAX_VISIBLE_PAGES + 1));
        const filters = this.filters();
        return Array.from({ length: Math.min(count, MAX_VISIBLE_PAGES) }, (_, offset) => {
            const number = first + offset;
            const params = catalogParams(filters, number);
            if (filters.language === this.appLanguage()) {
                params['language'] = null;
            }
            return { number, params };
        });
    });
}
