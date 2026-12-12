import { describe, expect, it } from 'vitest';

import { renderChildRouteAsync } from '../../../../../testing/container-route';
import { MealContainerComponent } from './meal-container';

describe('MealContainerComponent', () => {
    it('renders the active child page inside the meal outlet', async () => {
        const host = await renderChildRouteAsync(MealContainerComponent, 'meals');
        expect(host?.querySelector('h1')?.textContent).toBe('Nested page');
    });
});
