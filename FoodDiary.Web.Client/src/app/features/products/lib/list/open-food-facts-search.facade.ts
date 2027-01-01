import { computed, inject, Injectable, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';

import { OpenFoodFactsService } from '../../api/open-food-facts.service';
import { PRODUCT_LIST_OFF_SEARCH_LIMIT, PRODUCT_LIST_OFF_SEARCH_MIN_LENGTH } from '../../components/list/product-list.config';

@Injectable()
export class OpenFoodFactsSearchFacade {
    private readonly service = inject(OpenFoodFactsService);
    private readonly query = signal<string | undefined>(undefined);
    private readonly request = rxResource({
        params: this.query,
        stream: ({ params }) => this.service.search(params, PRODUCT_LIST_OFF_SEARCH_LIMIT),
        defaultValue: [],
    });

    public readonly products = computed(() => (this.request.hasValue() ? this.request.value() : []));
    public readonly loading = this.request.isLoading;
    public readonly failed = computed(() => this.request.error() !== undefined);

    public search(value: string | null): void {
        const trimmed = value?.trim();
        this.query.set(trimmed === undefined || trimmed.length < PRODUCT_LIST_OFF_SEARCH_MIN_LENGTH ? undefined : trimmed);
    }

    public retry(): void {
        this.request.reload();
    }
}
