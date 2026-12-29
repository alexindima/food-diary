import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { MealPlanService } from '../api/meal-plan.service';
import type { MealPlan } from '../models/meal-plan.data';
import { planDurationDaysFromStored } from '../models/meal-plan-values';
import { PlanDateDialogComponent } from './plan-date-dialog';

const today = '2026-12-29';
const PLAN_DURATION = 7;
const REVISION_LENGTH = 64;
const preview: MealPlan = {
    id: entityId<'meal-plan'>('template'),
    isCurated: true,
    name: 'New plan',
    days: [],
    durationDays: planDurationDaysFromStored(PLAN_DURATION),
    dietType: 'Keto',
};
const active: MealPlan = {
    ...preview,
    id: entityId<'meal-plan'>('personal'),
    name: 'Current plan',
    isCurated: false,
    isActive: true,
    startDate: today,
    scheduleRevision: 'a'.repeat(REVISION_LENGTH),
};

type ScheduleHarness = {
    api: { [K in 'start' | 'finish' | 'getActive']: Mock<MealPlanService[K]> };
    host: HTMLElement;
    toast: { success: Mock; error: Mock };
    close: Mock;
    click: (key: string) => void;
    renderAsync: () => Promise<void>;
};

function openSchedule(plan: MealPlan, finish = false): ScheduleHarness {
    const api = {
        start: vi.fn<MealPlanService['start']>().mockReturnValue(of(active)),
        finish: vi.fn<MealPlanService['finish']>().mockReturnValue(of(undefined)),
        getActive: vi.fn<MealPlanService['getActive']>().mockReturnValue(of(active)),
    };
    const close = vi.fn();
    const toast = { success: vi.fn(), error: vi.fn() };
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: { plan, today, finish } },
            { provide: MealPlanService, useValue: api },
            { provide: FdUiToastService, useValue: toast },
            { provide: FdUiDialogRef, useValue: { close, acquireDismissalLock: (): Mock => vi.fn() } },
        ],
    });
    const fixture = TestBed.createComponent(PlanDateDialogComponent);
    const host = fixture.nativeElement as HTMLElement;
    const click = (key: string): void => {
        const button = [...host.querySelectorAll('button')].find(item => item.textContent.includes(`MEAL_PLANS.${key}`));
        if (button === undefined) {
            throw new Error(`Missing action ${key}`);
        }
        button.click();
    };
    const renderAsync = async (): Promise<void> => {
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { api, host, close, toast, click, renderAsync };
}

describe('Meal plan schedule confirmation', () => {
    it.each([
        { kind: 'saved plan', plan: { ...preview, id: active.id, isCurated: false, isActive: false } },
        { kind: 'catalog template', plan: preview },
    ])('reloads a $kind started in another tab before opening the start prompt', async ({ plan }) => {
        const dialog = openSchedule(plan);
        dialog.api.getActive.mockReturnValue(of({ ...active, sourcePlanId: preview.id, startDate: '2027-01-04' }));
        await dialog.renderAsync();
        dialog.click('UI.START');
        expect(dialog.api.getActive).toHaveBeenCalledOnce();
        expect(dialog.api.start).not.toHaveBeenCalled();
        expect(dialog.toast.error).toHaveBeenCalledExactlyOnceWith('MEAL_PLANS.UI.SCHEDULE_CONFLICT');
        expect(dialog.close).toHaveBeenCalledExactlyOnceWith(plan.id);
    });

    it('preserves the displayed date and revision when editing an existing schedule', async () => {
        const startDate = '2027-01-04';
        const dialog = openSchedule({ ...active, startDate });
        await dialog.renderAsync();
        dialog.click('UI.SAVE');
        expect(dialog.api.getActive).not.toHaveBeenCalled();
        expect(dialog.api.start).toHaveBeenCalledExactlyOnceWith(active.id, startDate, active.scheduleRevision);
        expect(dialog.toast.error).not.toHaveBeenCalled();
    });

    it('ends only the schedule displayed on the page after explicit confirmation', async () => {
        const dialog = openSchedule(active, true);
        await dialog.renderAsync();
        expect(dialog.host.querySelector('fd-ui-date-input')).toBeNull();
        expect(dialog.api.finish).not.toHaveBeenCalled();
        dialog.click('UI.FINISH');
        expect(dialog.api.getActive).not.toHaveBeenCalled();
        expect(dialog.api.finish).toHaveBeenCalledExactlyOnceWith(active.id, active.scheduleRevision);
        expect(dialog.close).toHaveBeenCalledWith(null);
    });

    it('rejects an outdated date change without rebasing or retrying it', async () => {
        const dialog = openSchedule(active);
        dialog.api.start.mockReturnValue(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        await dialog.renderAsync();
        dialog.click('UI.SAVE');
        expect(dialog.api.start).toHaveBeenCalledExactlyOnceWith(active.id, today, active.scheduleRevision);
        expect(dialog.api.getActive).not.toHaveBeenCalled();
        expect(dialog.toast.success).not.toHaveBeenCalled();
        expect(dialog.toast.error).toHaveBeenCalledWith('MEAL_PLANS.UI.SCHEDULE_CONFLICT');
        expect(dialog.close).toHaveBeenCalledWith(active.id);
    });

    it('binds a replacement to the active plan seen in the confirmation', async () => {
        const dialog = openSchedule(preview);
        await dialog.renderAsync();
        expect(dialog.host.textContent).toContain('MEAL_PLANS.UI.REPLACE');
        dialog.click('UI.START');
        expect(dialog.api.start).toHaveBeenCalledExactlyOnceWith(preview.id, today, active.scheduleRevision);
    });

    it('requires a successful empty schedule read before a first start', async () => {
        const dialog = openSchedule(preview);
        dialog.api.getActive.mockReturnValueOnce(throwError(() => new Error('Offline'))).mockReturnValueOnce(of(null));
        await dialog.renderAsync();
        expect(dialog.host.querySelector('[role=alert]')?.textContent).toContain('MEAL_PLANS.UI.CHECK_ERROR');
        expect(dialog.api.getActive).toHaveBeenCalledOnce();
        expect(dialog.close).not.toHaveBeenCalled();
        expect(dialog.api.start).not.toHaveBeenCalled();
        dialog.click('RETRY');
        await dialog.renderAsync();
        dialog.click('UI.START');
        expect(dialog.api.start).toHaveBeenCalledExactlyOnceWith(preview.id, today, 'none');
    });
});
