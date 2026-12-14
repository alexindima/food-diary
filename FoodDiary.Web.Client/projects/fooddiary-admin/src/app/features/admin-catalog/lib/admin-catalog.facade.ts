import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, from, map, mergeMap, tap, toArray } from 'rxjs';

import { AdminCatalogService } from '../api/admin-catalog.service';
import { catalogProductReference, decodeCatalogIngredientSource } from '../models/catalog-ingredient-source';
import type { CatalogFile, CatalogKind, CatalogProduct, CatalogRecipe, CatalogReportRow } from '../models/catalog-transfer';
import { MAX_CATALOG_FILE_BYTES, orderCatalogRecipes, parseCatalogFile } from './catalog-file';

const PREVIEW_CONCURRENCY = 8;

@Injectable()
export class AdminCatalogFacade {
    private readonly api = inject(AdminCatalogService);
    private readonly destroyRef = inject(DestroyRef);
    private file: CatalogFile | null = null;
    private orderedRecipes: CatalogRecipe[] = [];

    private readonly busyState = signal(false);
    public readonly busy = this.busyState.asReadonly();
    private readonly errorState = signal<string | null>(null);
    public readonly error = this.errorState.asReadonly();
    private readonly reportState = signal<CatalogReportRow[]>([]);
    public readonly report = this.reportState.asReadonly();
    private readonly completedState = signal(0);
    public readonly completed = this.completedState.asReadonly();
    private readonly totalState = signal(0);
    public readonly total = this.totalState.asReadonly();
    public readonly canImport = computed(
        () =>
            !this.busy() &&
            this.report().length > 0 &&
            !this.report().some(row => row.status === 'invalid') &&
            this.report().some(row => row.status === 'ready' || row.status === 'failed'),
    );

    public async exportAsync(download: (file: CatalogFile) => void): Promise<void> {
        if (this.busy()) {
            return;
        }
        this.busyState.set(true);
        this.errorState.set(null);
        try {
            const catalog = await firstValueFrom(this.api.exportCatalog().pipe(takeUntilDestroyed(this.destroyRef)));
            download({ format: 'fooddiary-catalog', version: 1, ...catalog });
        } catch {
            this.errorState.set('ADMIN_CATALOG_TRANSFER.EXPORT_FAILED');
        } finally {
            this.busyState.set(false);
        }
    }

    public async previewFileAsync(selected: File): Promise<void> {
        if (this.busy()) {
            return;
        }
        this.resetPreview();
        this.busyState.set(true);
        try {
            if (selected.size > MAX_CATALOG_FILE_BYTES) {
                this.errorState.set('ADMIN_CATALOG_TRANSFER.FILE_TOO_LARGE');
                return;
            }
            const file = parseCatalogFile(await selected.text());
            const existing = await firstValueFrom(this.api.exportCatalog().pipe(takeUntilDestroyed(this.destroyRef)));
            this.orderedRecipes = orderCatalogRecipes(file.recipes, new Set(existing.recipes.map(item => item.id)));
            const productIds = new Set([...existing.products, ...file.products].map(item => item.id));
            const newRecipes = file.recipes.filter(item => !existing.recipes.some(current => current.id === item.id));
            if (
                newRecipes.some(item =>
                    item.steps.some(step =>
                        step.ingredients.some(ingredient => {
                            const productId = catalogProductReference(decodeCatalogIngredientSource(ingredient));
                            return productId !== null && !productIds.has(productId);
                        }),
                    ),
                )
            ) {
                this.errorState.set('ADMIN_CATALOG_TRANSFER.PRODUCT_LINKS');
                return;
            }
            const items = [
                ...file.products.map(item => ({ kind: 'products' as const, item })),
                ...file.recipes.map(item => ({ kind: 'recipes' as const, item })),
            ];
            this.totalState.set(items.length);
            const rows = await firstValueFrom(
                from(items).pipe(
                    mergeMap(
                        ({ kind, item }) =>
                            this.api.preview(kind, item).pipe(
                                tap(() => {
                                    this.completedState.update(value => value + 1);
                                }),
                                map(result => ({ ...result, kind, name: item.name })),
                            ),
                        PREVIEW_CONCURRENCY,
                    ),
                    toArray(),
                    takeUntilDestroyed(this.destroyRef),
                ),
            );
            this.file = file;
            this.reportState.set(rows);
        } catch (error: unknown) {
            this.errorState.set(
                error instanceof Error && error.message.startsWith('ADMIN_CATALOG_TRANSFER.')
                    ? error.message
                    : 'ADMIN_CATALOG_TRANSFER.PREVIEW_FAILED',
            );
        } finally {
            this.busyState.set(false);
        }
    }

    public async importAsync(): Promise<void> {
        if (this.file === null || !this.canImport()) {
            return;
        }
        this.busyState.set(true);
        this.errorState.set(null);
        this.completedState.set(0);
        const items: Array<{ kind: CatalogKind; item: CatalogProduct | CatalogRecipe }> = [
            ...this.file.products.map(item => ({ kind: 'products' as const, item })),
            ...this.orderedRecipes.map(item => ({ kind: 'recipes' as const, item })),
        ];
        const pending = items.filter(({ kind, item }) =>
            this.report().some(row => row.kind === kind && row.id === item.id && (row.status === 'ready' || row.status === 'failed')),
        );
        this.totalState.set(pending.length);
        try {
            for (const { kind, item } of pending) {
                try {
                    const result = await firstValueFrom(this.api.importItem(kind, item).pipe(takeUntilDestroyed(this.destroyRef)));
                    this.replaceRow({ ...result, kind, name: item.name });
                    this.completedState.update(value => value + 1);
                    if (result.status === 'invalid') {
                        this.errorState.set('ADMIN_CATALOG_TRANSFER.IMPORT_STOPPED');
                        break;
                    }
                } catch {
                    this.replaceRow({
                        id: item.id,
                        kind,
                        name: item.name,
                        status: 'failed',
                        errors: ['ADMIN_CATALOG_TRANSFER.ITEM_FAILED'],
                    });
                    this.errorState.set('ADMIN_CATALOG_TRANSFER.IMPORT_STOPPED');
                    break;
                }
            }
        } finally {
            this.busyState.set(false);
        }
    }

    private resetPreview(): void {
        this.file = null;
        this.orderedRecipes = [];
        this.reportState.set([]);
        this.errorState.set(null);
        this.completedState.set(0);
        this.totalState.set(0);
    }

    private replaceRow(next: CatalogReportRow): void {
        this.reportState.update(rows => rows.map(row => (row.id === next.id && row.kind === next.kind ? next : row)));
    }
}
