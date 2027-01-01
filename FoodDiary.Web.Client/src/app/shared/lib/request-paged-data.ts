import { computed, type Signal, signal } from '@angular/core';

import type { PageOf } from '../models/page-of.data';
import { RequestStateController } from './request-state';

export class RequestPagedData<T> {
    private readonly request = new RequestStateController<PageOf<T>>();
    // Keep pagination metadata available while a new query loads, but render rows only for the accepted key.
    private readonly requestedKey = signal<string | undefined>(undefined);
    private readonly loadedKey = signal<string | undefined>(undefined);
    public readonly hasCurrentData = computed(() => this.request.hasData() && this.requestedKey() === this.loadedKey());
    public readonly state = this.request.state;
    public readonly error = this.request.error;
    public readonly provenance = this.request.provenance;
    public bindRequest(requestId: number): (httpRequestId: number) => void {
        return this.request.bindRequest(requestId);
    }
    public readonly items = computed(() => this.request.data()?.data ?? []);
    public readonly isLoading: Signal<boolean>;

    public constructor(extraLoading?: Signal<boolean>) {
        this.isLoading = extraLoading === undefined ? this.request.isLoading : computed(() => this.request.isLoading() || extraLoading());
    }

    public get currentPage(): number {
        return this.request.data()?.page ?? 1;
    }
    public get totalPages(): number {
        return this.request.data()?.totalPages ?? 0;
    }
    public get totalItems(): number {
        return this.request.data()?.totalItems ?? 0;
    }

    public begin(options: { queryKey?: string } = {}): number {
        this.requestedKey.set(options.queryKey);
        return this.request.begin();
    }
    public succeed(requestId: number, data: PageOf<T>): boolean {
        if (!this.request.succeed(requestId, data)) {
            return false;
        }
        this.loadedKey.set(this.requestedKey());
        return true;
    }
    public fail(requestId: number, error: string): boolean {
        return this.request.fail(requestId, error, { preserveData: false });
    }
    public cancelPending(requestId: number): void {
        // Cancellation may restore a snapshot only if it belongs to this query.
        if (this.request.isCurrent(requestId) && this.request.isLoading() && this.requestedKey() !== this.loadedKey()) {
            this.request.reset();
            return;
        }
        this.request.cancelPending(requestId);
    }
    public isCurrent(requestId: number): boolean {
        return this.request.isCurrent(requestId);
    }

    public setData(data: PageOf<T>): void {
        this.succeed(this.request.begin({ showLoading: false }), data);
    }

    public updateItems(update: (items: T[]) => T[]): void {
        this.request.updateData(data => ({ ...data, data: update(data.data) }));
    }
}
