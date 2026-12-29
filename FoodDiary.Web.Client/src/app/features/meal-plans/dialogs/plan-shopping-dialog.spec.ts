import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { MealPlanService } from '../api/meal-plan.service';
import { planDurationDaysFromStored } from '../models/meal-plan-values';
import { PlanShoppingDialogComponent, type PlanShoppingDialogData } from './plan-shopping-dialog';

const id = entityId<'meal-plan'>('week');
const WEEK = 7;
const THREE_DAYS = 3;
const startDate = '2026-12-30';

async function openShoppingAsync(
    day: number,
    durationDays: number,
): Promise<{
    host: HTMLElement;
    previews: ReturnType<typeof vi.fn<MealPlanService['previewShoppingList']>>;
    renderAsync: () => Promise<void>;
}> {
    const previews = vi.fn<MealPlanService['previewShoppingList']>().mockReturnValue(of([{ name: 'Rice' }]));
    const data: PlanShoppingDialogData = {
        day,
        plan: {
            id,
            name: 'Menu',
            startDate,
            durationDays: planDurationDaysFromStored(durationDays),
            isCurated: false,
            isActive: true,
            dietType: 'Balanced',
            days: [],
        },
    };
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            { provide: FdUiToastService, useValue: { error: vi.fn(), success: vi.fn() } },
            { provide: MealPlanService, useValue: { previewShoppingList: previews } },
        ],
    });
    const fixture = TestBed.createComponent(PlanShoppingDialogComponent);
    const renderAsync = async (): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await renderAsync();
    return { host: fixture.nativeElement as HTMLElement, previews, renderAsync };
}

describe('Shopping range for an active meal plan', () => {
    it('previews the selected day first and preserves its offset when switching to three days', async () => {
        const dialog = await openShoppingAsync(2, WEEK);
        expect(dialog.previews).toHaveBeenCalledExactlyOnceWith(id, { fromDay: 2, dayCount: 1 });
        expect(dialog.host.querySelector('.summary')?.textContent).toContain('31');
        const three = Array.from(dialog.host.querySelectorAll('fd-ui-segmented-toggle button')).find(item =>
            item.textContent.includes('MEAL_PLANS.UI.THREE'),
        );
        if (!(three instanceof HTMLButtonElement)) {
            throw new Error('Missing three-day range');
        }
        three.click();
        await dialog.renderAsync();
        expect(dialog.previews).toHaveBeenLastCalledWith(id, { fromDay: 2, dayCount: THREE_DAYS });
        expect(dialog.host.querySelector('.summary')?.textContent).toContain('2027');
    });
    it.each([
        { day: 1, duration: 1 },
        { day: 1, duration: THREE_DAYS },
        { day: WEEK, duration: WEEK },
    ])('omits a redundant or out-of-bounds three-day range on day $day of $duration', async ({ day, duration }) => {
        const dialog = await openShoppingAsync(day, duration);
        expect(dialog.previews).toHaveBeenCalledExactlyOnceWith(id, { fromDay: day, dayCount: 1 });
        expect(dialog.host.textContent).not.toContain('MEAL_PLANS.UI.THREE');
        expect(dialog.host.querySelectorAll('fd-ui-segmented-toggle')).toHaveLength(duration === 1 ? 0 : 1);
    });
});
