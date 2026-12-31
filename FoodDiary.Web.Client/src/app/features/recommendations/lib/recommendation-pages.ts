import { computed, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { finalize, type Observable, type Subscription } from 'rxjs';

import { PLAN_PAGE_SIZE } from './recommendation-page-size';

// A filter change cancels both the first request and any pending continuation.
export class RecommendationPages<K, T extends { id: string }> {
    public readonly rows = signal<readonly T[]>([]);
    public readonly busy = signal(false);
    public readonly failed = signal(false);
    public readonly more = signal(false);
    public readonly initial = computed(() => this.busy() && this.rows().length === 0);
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
        this.reset(this.current);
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
        this.request = this.load(key, this.page)
            .pipe(
                finalize(() => {
                    this.busy.set(false);
                    this.patches.clear();
                }),
            )
            .subscribe({
                next: items => {
                    const merged = items.map(item => ({ ...item, ...this.patches.get(item.id) }));
                    this.rows.update(previous => [...new Map([...previous, ...merged].map(item => [item.id, item])).values()]);
                    this.more.set(items.length === PLAN_PAGE_SIZE);
                    this.page++;
                },
                error: () => {
                    this.failed.set(true);
                },
            });
    }

    private reset(key: K | undefined): void {
        this.request?.unsubscribe();
        this.page = 1;
        this.current = key;
        this.rows.set([]);
        this.more.set(false);
        this.failed.set(false);
        this.next();
    }
}
