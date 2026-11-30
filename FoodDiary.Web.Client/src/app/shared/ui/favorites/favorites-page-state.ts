import { computed, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, tap } from 'rxjs';

import type { PageOf } from '../../models/page-of.data';
import { acceptCurrentResourceResult } from '../../state/resource-result';

/** Each picker owns its instance; feature adapters retain API and ID ownership. */
export class FavoritesPageState<T extends { id: string }> {
    public readonly items = signal<T[]>([]);
    public readonly page = signal(1);
    public readonly total = signal(0);
    public readonly search = signal('');
    public readonly pageSize = 10;
    public readonly revision = signal(0);
    public readonly removedIds = signal<ReadonlySet<T['id']>>(new Set());
    public readonly paginationTotal = computed(() => this.total() + this.removedIds().size);
    private readonly requestedPage = signal<{ page: number; search: string } | undefined>(undefined);
    private readonly pageResource = rxResource({
        params: this.requestedPage,
        stream: ({ params, abortSignal }) =>
            this.getPage(params.page, this.pageSize, params.search).pipe(
                tap(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedPage, result => {
                        this.items.set(result.data);
                        this.total.set(result.totalItems);
                    }),
                ),
            ),
    });
    public readonly loading = this.pageResource.isLoading;
    public readonly failed = computed(() => this.pageResource.error() !== undefined);

    public constructor(private readonly getPage: (page: number, size: number, search: string) => Observable<PageOf<T>>) {}

    public markRemoved(id: T['id']): void {
        if (this.removedIds().has(id) || !this.items().some(item => item.id === id)) {
            return;
        }
        this.removedIds.update(ids => new Set([...ids, id]));
        this.total.update(total => Math.max(0, total - 1));
    }

    public markRestored(id: T['id']): void {
        if (!this.removedIds().has(id)) {
            return;
        }
        this.removedIds.update(ids => new Set([...ids].filter(value => value !== id)));
        this.total.update(total => total + 1);
    }

    public load(page = 1, search = this.search()): void {
        if (search.trim() === this.search() && this.removedIds().size > 0) {
            page = Math.min(page, Math.max(1, Math.ceil(this.total() / this.pageSize)));
        }
        this.revision.update(value => value + 1);
        this.removedIds.set(new Set());
        this.search.set(search.trim());
        this.page.set(page);
        this.items.set([]);
        this.pageResource.set(undefined);
        this.requestedPage.set({ page, search: this.search() });
    }
}
