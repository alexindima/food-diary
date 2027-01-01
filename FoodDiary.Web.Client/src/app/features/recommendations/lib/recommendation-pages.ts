import { computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { finalize, type Observable, type Subscription } from 'rxjs';

import { PLAN_PAGE_SIZE } from './recommendation-page-size';

// A filter change cancels both the first request and any pending continuation.
export class RecommendationPages<K, T extends { id: string }> {
    public readonly rows = signal<readonly T[]>([]);
    public readonly busy = signal(false);
    public readonly failed = signal(false);
    public readonly more = signal(false);
    private readonly hasResult = signal(false);
    private readonly refreshHead = signal(false);
    public readonly initial = computed(() => this.busy() && !this.hasResult());
    public readonly refreshing = computed(() => this.busy() && this.hasResult() && this.refreshHead());
    private request?: Subscription;
    private readonly patches = new Map<string, Partial<T>>();
    private page = 1;
    private current: K | undefined;

    public constructor(
        key: () => K | undefined,
        private readonly load: (key: K, page: number) => Observable<T[]>,
    ) {
        inject(DestroyRef).onDestroy(() => this.request?.unsubscribe());
        const filter = computed(key);
        effect(() => {
            const value = filter();
            untracked(() => {
                this.reset(value);
            });
        });
    }

    public reload(): void {
        if (this.hasResult()) {
            // Reload replaces the collection on arrival, unlike a background head merge after a reply.
            this.page = 1;
            this.refreshFirstPage();
        } else {
            this.reset(this.current);
        }
    }

    protected refreshFirstPage(): void {
        this.request?.unsubscribe();
        this.refreshHead.set(true);
        this.next();
    }

    // A details request can finish before the list request it supersedes.
    public patch(id: string, changes: Partial<T>): void {
        if (this.busy()) {
            this.patches.set(id, { ...this.patches.get(id), ...changes });
        }
        this.rows.update(items => items.map(item => (item.id === id ? { ...item, ...changes } : item)));
    }

    public next(): void {
        const key = this.current;
        if (key === undefined || this.busy()) {
            return;
        }
        this.busy.set(true);
        this.failed.set(false);
        const page = this.refreshHead() ? 1 : this.page;
        this.request = this.load(key, page)
            .pipe(
                finalize(() => {
                    this.busy.set(false);
                    this.patches.clear();
                }),
            )
            .subscribe({
                next: items => {
                    this.receive(page, items);
                },
                error: () => {
                    this.failed.set(true);
                },
            });
    }

    private receive(page: number, items: T[]): void {
        const merged = items.map(item => ({ ...item, ...this.patches.get(item.id) }));
        if (this.refreshHead() && this.page > 1 && items.length === PLAN_PAGE_SIZE) {
            // A reply can move a row from beyond the loaded pages. Keep existing rows and the continuation.
            const ids = new Set(merged.map(item => item.id));
            this.rows.update(previous => [...merged, ...previous.filter(item => !ids.has(item.id))]);
        } else if (this.refreshHead()) {
            this.rows.set(merged);
        } else {
            this.rows.update(previous => [...new Map([...previous, ...merged].map(item => [item.id, item])).values()]);
        }
        this.hasResult.set(true);
        this.refreshHead.set(false);
        if (page + 1 >= this.page || items.length < PLAN_PAGE_SIZE) {
            this.more.set(items.length === PLAN_PAGE_SIZE);
            this.page = page + 1;
        }
    }

    private reset(key: K | undefined): void {
        this.request?.unsubscribe();
        this.page = 1;
        this.hasResult.set(false);
        this.refreshHead.set(false);
        this.current = key;
        this.rows.set([]);
        this.more.set(false);
        this.failed.set(false);
        this.next();
    }
}
