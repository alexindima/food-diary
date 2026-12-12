import { computed, DestroyRef, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, switchMap, takeUntil, timer } from 'rxjs';

export class AutosaveQueue<T> {
    private readonly queue = new Subject<void>();
    private readonly cancelPendingFlush = new Subject<void>();
    private readonly pending = signal<{ value: T } | null>(null);
    public readonly hasPending = computed(() => this.pending() !== null);

    public constructor(
        destroyRef: DestroyRef,
        private readonly debounceMs: number,
        private readonly isBusy: () => boolean,
        private readonly persist: (value: T) => void,
    ) {
        this.queue
            .pipe(
                switchMap(() => timer(this.debounceMs).pipe(takeUntil(this.cancelPendingFlush))),
                takeUntilDestroyed(destroyRef),
            )
            .subscribe(() => {
                this.flush();
            });
    }

    public schedule(value: T): void {
        this.pending.set({ value });

        if (this.isBusy()) {
            return;
        }

        this.queue.next();
    }

    public flushNow(value: T): void {
        this.clear();
        this.persist(value);
    }

    public restore(value: T): void {
        if (untracked(this.hasPending)) {
            return;
        }

        this.pending.set({ value });
    }

    public scheduleIfPending(): void {
        if (!untracked(this.hasPending)) {
            return;
        }

        this.queue.next();
    }

    public clearPending(): void {
        this.clear();
    }

    private flush(): void {
        const pending = untracked(this.pending);
        if (pending === null || this.isBusy()) {
            return;
        }

        this.clear();
        this.persist(pending.value);
    }

    private clear(): void {
        this.pending.set(null);
        this.cancelPendingFlush.next();
    }
}

export function createAutosaveQueue<T>(options: {
    debounceMs: number;
    isBusy: () => boolean;
    persist: (value: T) => void;
}): AutosaveQueue<T> {
    return new AutosaveQueue<T>(inject(DestroyRef), options.debounceMs, options.isBusy, options.persist);
}
