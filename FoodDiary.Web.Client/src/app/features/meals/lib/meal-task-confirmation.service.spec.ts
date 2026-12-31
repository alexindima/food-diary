import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { ClientTask } from '../../../shared/models/dietologist.data';
import type { Meal } from '../../../shared/models/meal.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { DIARY_TASKS, type DiaryTasks } from '../../recommendations/contracts/diary-tasks';
import { canLinkMealTask } from './meal-task';
import { MealTaskConfirmationService } from './meal-task-confirmation.service';

const zone = 'Asia/Kathmandu';
const task: ClientTask = {
    id: entityId<'client-task'>('dinner'),
    dietologistUserId: entityId<'user'>('owner'),
    clientUserId: entityId<'user'>('user'),
    title: 'Dinner',
    details: null,
    dueAtUtc: null,
    createdAtUtc: utcInstant('2026-05-03T13:00:00Z'),
    statusChangedAtUtc: utcInstant('2026-05-04T13:00:00.123456Z'),
    status: 'Open',
    isOverdue: false,
    canChangeStatus: true,
    mealType: 'Dinner',
    mealDate: '2026-05-05',
    requiresPhoto: true,
};
const meal: Meal = {
    id: entityId<'meal'>('saved'),
    date: utcInstant('2026-05-04T18:15:00Z'),
    mealType: 'DINNER',
    imageUrl: '/dinner.png',
    items: [],
    totalCalories: 400,
    totalProteins: 20,
    totalFats: 15,
    totalCarbs: 46,
    totalAlcohol: 0,
    totalFiber: 5,
    isNutritionAutoCalculated: true,
};

function setup(): {
    service: MealTaskConfirmationService;
    decision: Subject<boolean | undefined>;
    open: () => unknown;
    complete: DiaryTasks['complete'];
    error: () => void;
} {
    const decision = new Subject<boolean | undefined>();
    const open = vi.fn().mockReturnValue({ afterClosed: (): Subject<boolean | undefined> => decision, close: vi.fn() });
    const complete = vi.fn<DiaryTasks['complete']>(() => throwError(() => new Error('stale task')));
    const error = vi.fn();
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: UserFacade, useValue: { user: signal({ timeZoneId: zone }) } },
            { provide: DIARY_TASKS, useValue: { complete } },
            { provide: FdUiDialogService, useValue: { open } },
            { provide: FdUiToastService, useValue: { error } },
        ],
    });
    return { service: TestBed.inject(MealTaskConfirmationService), decision, open, complete, error };
}

describe('Linking an existing meal', () => {
    it('uses the profile day and the meal’s own photo and requires an active task', () => {
        expect(canLinkMealTask(task, meal, zone)).toBe(true);
        expect(canLinkMealTask(task, { ...meal, date: utcInstant('2026-05-04T18:14:59Z') }, zone)).toBe(false);
        expect(canLinkMealTask(task, { ...meal, mealType: 'Lunch' }, zone)).toBe(false);
        expect(canLinkMealTask(task, { ...meal, imageUrl: null }, zone)).toBe(false);
        expect(canLinkMealTask(task, { ...meal, imageUrl: null, imageAssetId: entityId<'image-asset'>('photo') }, zone)).toBe(true);
        expect(canLinkMealTask({ ...task, requiresPhoto: false }, { ...meal, imageUrl: null }, zone)).toBe(true);
        expect(canLinkMealTask({ ...task, canChangeStatus: false }, meal, zone)).toBe(false);
        expect(canLinkMealTask({ ...task, status: 'Cancelled' }, meal, zone)).toBe(false);
        expect(canLinkMealTask({ ...task, status: 'Completed' }, meal, zone)).toBe(false);
    });

    it.each([false, undefined])('does not write on Later or dismissal (%s)', async decision => {
        const ctx = setup();
        const pending = firstValueFrom(ctx.service.confirm(task, meal, true));
        expect(ctx.open).toHaveBeenCalledOnce();
        ctx.decision.next(decision);
        await expect(pending).resolves.toBe(false);
        expect(ctx.complete).not.toHaveBeenCalled();
        expect(ctx.error).not.toHaveBeenCalled();
    });

    it('ignores repeated clicks and refreshes on stale completion without retrying a meal mutation', async () => {
        const ctx = setup();
        const refreshed = firstValueFrom(ctx.service.changed$);
        const pending = firstValueFrom(ctx.service.confirm(task, meal, true));
        await expect(firstValueFrom(ctx.service.confirm(task, meal, true))).resolves.toBe(false);
        expect(ctx.open).toHaveBeenCalledOnce();
        ctx.decision.next(true);
        await expect(pending).resolves.toBe(false);
        await refreshed;
        expect(ctx.complete).toHaveBeenCalledExactlyOnceWith(task.id, meal.id, task.statusChangedAtUtc);
        expect(ctx.error).toHaveBeenCalledOnce();
    });
});
