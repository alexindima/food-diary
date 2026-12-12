import { describe, expect, it } from 'vitest';

import { renderChildRouteAsync } from '../../../../../testing/container-route';
import { ProductContainerComponent } from './product-container';

describe('ProductContainerComponent', () => {
    it('renders the active child page inside the product outlet', async () => {
        const host = await renderChildRouteAsync(ProductContainerComponent, 'products');
        expect(host?.querySelector('h1')?.textContent).toBe('Nested page');
    });
});
