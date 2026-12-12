import { describe, expect, it } from 'vitest';

import { renderChildRouteAsync } from '../../../../../testing/container-route';
import { RecipeContainerComponent } from './recipe-container';

describe('RecipeContainerComponent', () => {
    it('renders the active child page inside the recipe outlet', async () => {
        const host = await renderChildRouteAsync(RecipeContainerComponent, 'recipes');
        expect(host?.querySelector('h1')?.textContent).toBe('Nested page');
    });
});
