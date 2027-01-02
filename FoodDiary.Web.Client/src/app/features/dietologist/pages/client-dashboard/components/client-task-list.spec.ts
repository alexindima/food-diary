import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { ClientTask, DietologistRecommendation } from '../../../../../shared/models/dietologist.data';
import { calendarDate, utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { ClientTaskListComponent } from './client-task-list';
import { ClientTasksPreviewComponent } from './client-tasks-preview';

const advice: DietologistRecommendation = {
    id: entityId<'recommendation'>('advice'),
    dietologistUserId: entityId<'user'>('dietologist'),
    dietologistFirstName: null,
    dietologistLastName: null,
    text: 'Try a new lunch',
    isRead: false,
    createdAtUtc: utcInstant('2026-04-16T02:00:00Z'),
    readAtUtc: null,
};

const task: ClientTask = {
    id: entityId<'client-task'>('lunch'),
    dietologistUserId: advice.dietologistUserId,
    clientUserId: entityId<'user'>('client'),
    title: 'Take a photo',
    details: null,
    dueAtUtc: utcInstant('2026-04-20T03:59:59Z'),
    dueDate: calendarDate('2026-04-19'),
    status: 'Open',
    isOverdue: false,
    createdAtUtc: utcInstant('2026-04-17T02:00:00Z'),
    createdDate: calendarDate('2026-04-16'),
    statusChangedAtUtc: null,
    statusChangedDate: null,
    mealType: 'Lunch',
    mealDate: '2026-04-19',
    requiresPhoto: true,
    recommendationId: advice.id,
};

function setupList(): ComponentFixture<ClientTaskListComponent> {
    const fixture = TestBed.createComponent(ClientTaskListComponent);
    const ref = fixture.componentRef;
    ref.setInput('tasks', [task]);
    ref.setInput('selectedTask', task);
    ref.setInput('busy', false);
    ref.setInput('hasMore', false);
    ref.setInput('shareMeals', true);
    ref.setInput('changingTaskIds', new Set());
    fixture.detectChanges();
    return fixture;
}

beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideTranslateTesting() });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        CLIENT_CARD: { TASK_CREATED: 'Created {{date}}', STATE_Open: 'Open' },
        CLIENT_TASKS: { DUE: 'Due', MEAL: 'Meal', OVERDUE: 'Overdue' },
        MEAL_TYPES: { LUNCH: 'Lunch' },
    });
    translate.use('en');
});

describe('Dietologist client tasks', () => {
    it('uses client dates in both rows and details and normalizes meal names from the API', () => {
        const fixture = setupList();
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('[data-item="task"] .sub')?.textContent).toContain('19 Apr');
        expect(root.querySelector('.detail')?.textContent).toContain('Created Apr 16, 2026');
        expect(root.querySelector('.detail')?.textContent).toContain('Due Apr 19, 2026');
        expect(root.textContent).not.toContain('Apr 20');
        expect(root.querySelector('.task-meta')?.textContent).toContain('Lunch');
        expect(root.textContent).not.toContain('MEAL_TYPES.');
        expect(root.querySelector('fd-ui-status-badge')?.textContent).toContain('Open');
        ref.setInput('selectedTask', { ...task, mealType: 'Unknown', isOverdue: true });
        fixture.detectChanges();
        expect(root.querySelector('.task-meta')?.textContent).toContain('Meal');
        expect(root.textContent).not.toContain('MEAL_TYPES.');
        expect(root.querySelector('fd-ui-status-badge')?.textContent).toContain('Overdue');
    });

    it('opens the exact discussion and only previews advice matching the selected task', () => {
        const fixture = setupList();
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        const selected = vi.fn();
        ref.instance.discussionSelected.subscribe(selected);
        ref.setInput('recommendations', [{ ...advice, id: entityId<'recommendation'>('other') }]);
        fixture.detectChanges();
        expect(root.textContent).not.toContain(advice.text);
        root.querySelector<HTMLButtonElement>('.task-advice button')?.click();
        expect(selected).toHaveBeenCalledExactlyOnceWith(advice.id);
        ref.setInput('recommendations', [advice]);
        fixture.detectChanges();
        expect(root.querySelector('.task-advice')?.textContent).toContain(advice.text);
    });

    it('shows overdue rows without a selection and opens a completed meal only with access', () => {
        const fixture = setupList();
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        const selected = vi.fn();
        ref.instance.mealSelected.subscribe(selected);
        ref.setInput('selectedTask', null);
        ref.setInput('tasks', [{ ...task, isOverdue: true }]);
        fixture.detectChanges();
        expect(root.querySelector('[data-item="task"]')?.textContent).toContain('Overdue');
        expect(root.querySelector('.detail')).toBeNull();
        expect(ref.instance['taskStatus']().tone).toBe('muted');
        const completed = { ...task, status: 'Completed' as const, canViewMeals: true, linkedMealId: entityId<'meal'>('meal') };
        ref.setInput('tasks', [completed]);
        ref.setInput('selectedTask', completed);
        fixture.detectChanges();
        const open = [...root.querySelectorAll('button')].find(button => button.textContent.includes('CLIENT_TASKS.OPEN_MEAL'));
        expect(open).toBeInstanceOf(HTMLButtonElement);
        open?.click();
        expect(selected).toHaveBeenCalledExactlyOnceWith(completed);
        ref.setInput('shareMeals', false);
        fixture.detectChanges();
        expect(root.textContent).not.toContain('CLIENT_TASKS.OPEN_MEAL');
    });
});

describe('Dietologist task preview', () => {
    it('offers assignment only after loading and keeps a single task compact', () => {
        const fixture = TestBed.createComponent(ClientTasksPreviewComponent);
        const ref = fixture.componentRef;
        const root = fixture.nativeElement as HTMLElement;
        const assign = vi.fn();
        ref.instance.assignRequested.subscribe(assign);
        ref.setInput('tasks', []);
        ref.setInput('counts', { open: 0, done: 0 });
        ref.setInput('busy', true);
        fixture.detectChanges();
        const card = fixture.debugElement.query(By.directive(FdUiCardComponent)).injector.get(FdUiCardComponent);
        expect(card.layout()).toBe('fill');
        expect(root.querySelector('.task-empty')).toBeNull();
        ref.setInput('busy', false);
        fixture.detectChanges();
        root.querySelector<HTMLButtonElement>('.task-empty button')?.click();
        expect(assign).toHaveBeenCalledOnce();
        ref.setInput('tasks', [task]);
        ref.setInput('counts', { open: 1, done: 0 });
        fixture.detectChanges();
        expect(root.querySelector('.task-empty')).toBeNull();
        expect(root.querySelector('.preview.compact')).not.toBeNull();
        expect(card.layout()).toBe('stack');
        ref.setInput('tasks', [task, { ...task, id: entityId<'client-task'>('dinner') }]);
        ref.setInput('counts', { open: 2, done: 0 });
        fixture.detectChanges();
        expect(root.querySelector('.preview.compact')).toBeNull();
        expect(card.layout()).toBe('fill');
    });
});
