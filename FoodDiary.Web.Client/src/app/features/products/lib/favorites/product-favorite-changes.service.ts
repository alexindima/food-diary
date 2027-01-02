import { Service } from '@angular/core';
import { Subject } from 'rxjs';

import type { Product } from '../../../../shared/models/product.data';

/** A detail dialog can be opened by the draft, and dismissal need not have a result. */
@Service()
export class ProductFavoriteChangesService {
    private readonly changes = new Subject<{ product: Product; wasFavorite: boolean }>();
    public readonly changes$ = this.changes.asObservable();

    public report(product: Product, wasFavorite: boolean): void {
        this.changes.next({ product, wasFavorite });
    }
}
