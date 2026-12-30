import { InjectionToken } from '@angular/core';
import type { Observable } from 'rxjs';

import type { Product } from '../../../shared/models/product.data';
import type { ProductId } from '../../../shared/models/semantics/entity-id';

export type ProductLookup = (id: ProductId) => Observable<Product | null>;
export const PRODUCT_LOOKUP = new InjectionToken<ProductLookup>('ProductLookup');

export type RecentProducts = (limit: number) => Observable<Product[]>;
export const RECENT_PRODUCTS = new InjectionToken<RecentProducts>('RecentProducts');
