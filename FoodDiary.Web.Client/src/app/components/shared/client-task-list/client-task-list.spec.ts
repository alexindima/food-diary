import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import type { ClientTask } from '../../../shared/models/dietologist.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { ClientTaskListComponent } from './client-task-list';

const task: ClientTask = {
    id: entityId<'client-task'>('first'),
    clientUserId: entityId<'user'>('client'),
    dietologistUserId: entityId<'user'>('owner'),
    title: 'Record lunch',
    details: null,
    status: 'Open',
    createdAtUtc: utcInstant('2026-05-01T09:00:00Z'),
    dueAtUtc: utcInstant('2026-05-01T11:00:00Z'),
    statusChangedAtUtc: null,
    canChangeStatus: true,
    isOverdue: true,
};
const completed: ClientTask = {
    ...task,
    id: entityId<'client-task'>('second'),
    status: 'Completed',
    mealType: 'Lunch',
    mealDate: '2026-05-01',
    linkedMealId: entityId<'meal'>('meal'),
    canViewMeals: true,
};

describe('Shared client tasks', () => {
    it('offers completion and reopening to clients and leaves cancelled entries read-only', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(ClientTaskListComponent);
        const action = vi.fn();
        fixture.componentInstance.actionRequested.subscribe(action);
        fixture.componentRef.setInput('mode', 'client');
        fixture.componentRef.setInput('pendingIds', new Set());
        fixture.componentRef.setInput('tasks', [
            task,
            completed,
            { ...task, id: entityId<'client-task'>('cancelled'), status: 'Cancelled' },
        ]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const rows = root.querySelectorAll('article');
        const statusCount = 3;
        expect(rows).toHaveLength(statusCount);
        expect(rows.item(0).textContent).toContain('CLIENT_TASKS.OVERDUE');
        expect(rows.item(0).textContent).toContain('CLIENT_TASKS.COMPLETE');
        expect(rows.item(1).textContent).toContain('CLIENT_TASKS.REOPEN');
        expect(rows.item(2).querySelector('fd-ui-button:not([hidden])')).toBeNull();
        rows.item(1).querySelector<HTMLButtonElement>('fd-ui-button:not([hidden]) button')?.click();
        expect(action).toHaveBeenCalledExactlyOnceWith(completed);
    });
    it('exposes linked meals only when the dietitian can read them', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(ClientTaskListComponent);
        const opened = vi.fn();
        fixture.componentInstance.mealRequested.subscribe(opened);
        fixture.componentRef.setInput('mode', 'dietologist');
        fixture.componentRef.setInput('pendingIds', new Set());
        fixture.componentRef.setInput('tasks', [completed]);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        expect(root.textContent).toContain('CLIENT_TASKS.CANCEL');
        const meal = root.querySelector('article div:nth-of-type(2) fd-ui-button');
        expect(meal).toBeInstanceOf(HTMLElement);
        expect(meal?.hasAttribute('hidden')).toBe(false);
        meal?.querySelector('button')?.click();
        expect(opened).toHaveBeenCalledExactlyOnceWith(completed);
        fixture.componentRef.setInput('tasks', [{ ...completed, canViewMeals: false }]);
        fixture.detectChanges();
        expect(meal?.hasAttribute('hidden')).toBe(true);
    });
});
