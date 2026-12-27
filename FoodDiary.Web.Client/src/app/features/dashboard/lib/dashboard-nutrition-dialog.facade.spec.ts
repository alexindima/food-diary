import { signal, type WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { nutritionMealFixture } from '../../../../testing/nutrition-details.fixtures';
import { NavigationService } from '../../../services/navigation.service';
import type { NutritionDetailsAction } from '../models/nutrition-details.types';
import { DashboardFacade } from './dashboard.facade';
import { DashboardLayoutService } from './dashboard-layout.service';
import { DashboardNutritionDialogFacade } from './dashboard-nutrition-dialog.facade';

function setup(): {
    facade: DashboardNutritionDialogFacade;
    date: Date;
    dashboard: { openMealDetailsAsync: ReturnType<typeof vi.fn> };
    layout: { isEditingLayout: WritableSignal<boolean> };
    navigation: { navigateToMealListAsync: ReturnType<typeof vi.fn>; navigateToGoalsAsync: ReturnType<typeof vi.fn> };
    dialog: { open: ReturnType<typeof vi.fn> };
} {
    const date = new Date('2026-10-28T00:00:00');
    const dashboard = { selectedDate: signal(date), timeZoneId: signal('Asia/Tokyo'), openMealDetailsAsync: vi.fn() };
    const layout = { isEditingLayout: signal(false) };
    const navigation = { navigateToMealListAsync: vi.fn(), navigateToGoalsAsync: vi.fn() };
    const dialog = { open: vi.fn() };
    TestBed.configureTestingModule({
        providers: [
            DashboardNutritionDialogFacade,
            { provide: DashboardFacade, useValue: dashboard },
            { provide: DashboardLayoutService, useValue: layout },
            { provide: NavigationService, useValue: navigation },
            { provide: FdUiDialogService, useValue: dialog },
        ],
    });
    return { facade: TestBed.inject(DashboardNutritionDialogFacade), date, dashboard, layout, navigation, dialog };
}

describe('Dashboard nutrition dialog facade', () => {
    it('opens one selected-day dialog and then the chosen meal even outside the dashboard preview', async () => {
        const { dialog, facade, dashboard, date } = setup();
        const closed = new Subject<NutritionDetailsAction | undefined>();
        dialog.open.mockReturnValue({ afterClosed: () => closed });
        const first = facade.openAsync('protein');
        await facade.openAsync('protein');
        await vi.waitFor(() => {
            expect(dialog.open).toHaveBeenCalledOnce();
        });
        expect(dialog.open).toHaveBeenCalledWith(
            expect.anything(),
            expect.objectContaining({ data: { date, metric: 'protein', timeZoneId: 'Asia/Tokyo' } }),
        );
        const meal = nutritionMealFixture({ id: 'outside-preview' });
        closed.next({ kind: 'meal', meal });
        await first;
        expect(dashboard.openMealDetailsAsync).toHaveBeenCalledExactlyOnceWith(meal.id, meal);
    });

    it.each(['diary', 'goals'] as const)('continues to the existing %s flow after closing', async kind => {
        const { dialog, facade, navigation, date } = setup();
        dialog.open.mockReturnValue({ afterClosed: () => of({ kind }) });
        await facade.openAsync('calories');
        if (kind === 'diary') {
            expect(navigation.navigateToMealListAsync).toHaveBeenCalledExactlyOnceWith(date);
        } else {
            expect(navigation.navigateToGoalsAsync).toHaveBeenCalledOnce();
        }
    });

    it('does not open metric details while rearranging the dashboard', async () => {
        const { dialog, facade, layout } = setup();
        layout.isEditingLayout.set(true);
        await facade.openAsync('protein');
        expect(dialog.open).not.toHaveBeenCalled();
    });
});

it('does not create a dialog after navigation during the lazy import', async () => {
    const { dialog, facade } = setup();
    const pending = facade.openAsync('protein');
    TestBed.resetTestingModule();
    await pending;
    expect(dialog.open).not.toHaveBeenCalled();
});

it('closes the active dialog when the dashboard is destroyed and ignores late actions', async () => {
    const { dialog, facade, navigation } = setup();
    const closed = new Subject<NutritionDetailsAction | undefined>();
    const close = vi.fn();
    dialog.open.mockReturnValue({ close, afterClosed: () => closed });
    const pending = facade.openAsync('calories');
    await vi.waitFor(() => {
        expect(dialog.open).toHaveBeenCalledOnce();
    });
    TestBed.resetTestingModule();
    closed.next({ kind: 'diary' });
    await pending;
    expect(close).toHaveBeenCalledOnce();
    expect(navigation.navigateToMealListAsync).not.toHaveBeenCalled();
});
