import { describe, expect, it, vi } from 'vitest';

import {
    buildPrimarySidebarNavItems,
    focusFirstSidebarInteractiveElement,
    getSidebarMobileSheetLabelKey,
    getSidebarMobileSheetRouteItems,
    isSidebarActionItem,
    isSidebarRouteItem,
} from './sidebar-view.utils';

describe('sidebar view utils', () => {
    it('builds primary navigation by role', () => {
        const adminItems = buildPrimarySidebarNavItems(true, true);

        expect(adminItems.map(item => item.id)).toEqual(['dashboard', 'dietologist', 'admin']);
        expect(adminItems.filter(isSidebarRouteItem).map(item => item.id)).toEqual(['dashboard', 'dietologist']);
        expect(adminItems.filter(isSidebarActionItem).map(item => item.id)).toEqual(['admin']);
        expect(adminItems.find(item => item.id === 'dashboard')).toMatchObject({ route: '/dashboard', exact: true });
    });

    it('resolves mobile sheet labels and route item groups', () => {
        const food = [{ id: 'meals', icon: 'restaurant', labelKey: 'SIDEBAR.FOOD_DIARY', route: '/meals' }];
        const body = [{ id: 'weight', icon: 'monitor_weight', labelKey: 'SIDEBAR.WEIGHT', route: '/weight-history' }];
        const reports = [{ id: 'statistics', icon: 'bar_chart', labelKey: 'SIDEBAR.REPORTS', route: '/statistics' }];

        expect(getSidebarMobileSheetLabelKey('food')).toBe('SIDEBAR.FOOD_TRACKING');
        expect(getSidebarMobileSheetLabelKey(null)).toBe('');
        expect(getSidebarMobileSheetRouteItems('body', food, body, reports)).toBe(body);
        expect(getSidebarMobileSheetRouteItems('user', food, body, reports)).toEqual([]);
    });

    it('focuses the first interactive element when available', () => {
        const container = document.createElement('div');
        const button = document.createElement('button');
        const focusSpy = vi.spyOn(button, 'focus');
        container.append(button);

        focusFirstSidebarInteractiveElement(container);

        expect(focusSpy).toHaveBeenCalledOnce();
    });
});
