import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type ActivatedRouteSnapshot, convertToParamMap, provideRouter, Router, type RouterStateSnapshot } from '@angular/router';
import { FD_UI_DIALOG_DATA, FdUiDialogRef, FdUiDialogService, FdUiToastService } from 'fd-ui-kit';
import { firstValueFrom, type Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { NavigationService } from '../../../../../services/navigation.service';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import { type Meal, mealItemFromStored } from '../../../../../shared/models/meal.data';
import { calendarDate, utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { DIARY_TASKS } from '../../../../recommendations/contracts/diary-tasks';
import { MealService } from '../../../api/meal.service';
import { MealTaskConfirmationComponent } from '../../../dialogs/meal-task-confirmation/meal-task-confirmation';
import { diaryOpenPeriod } from '../../../lib/list/diary-calendar';
import { diaryTaskAction } from '../../../lib/list/diary-task-action';
import { DiaryTasksFacade } from '../../../lib/list/diary-tasks.facade';
import { MealTaskConfirmationService } from '../../../lib/meal-task-confirmation.service';
import { mealTaskResolver } from '../../../resolvers/meal-task.resolver';
import { DiaryTaskPickerComponent } from './diary-task-picker';
import { DiaryTasksComponent } from './diary-tasks';

const date = '2026-12-30';
const task: ClientTask = {
    id: entityId<'client-task'>('today'),
    clientUserId: entityId<'user'>('client'),
    dietologistUserId: entityId<'user'>('doctor'),
    recommendationId: entityId<'recommendation'>('advice'),
    title: 'Lunch photo',
    details: null,
    createdAtUtc: utcInstant('2026-12-30T09:00:00Z'),
    dueAtUtc: utcInstant('2026-12-30T20:59:59Z'),
    status: 'Open',
    statusChangedAtUtc: null,
    canChangeStatus: true,
    isOverdue: false,
    mealDate: date,
    mealType: 'Lunch',
    requiresPhoto: true,
};

const meal: Meal = {
    id: entityId<'meal'>('a'),
    date: utcInstant('2026-12-30T11:00:00Z'),
    mealType: 'lunch',
    imageUrl: '/lunch.jpg',
    items: [],
    totalCalories: 420,
    totalCarbs: 50,
    totalProteins: 22,
    totalFats: 16,
    totalFiber: 3,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
};
const another: Meal = { ...meal, id: entityId<'meal'>('b'), imageUrl: null };
const completed: ClientTask = { ...task, status: 'Completed', linkedMealId: meal.id };
const zone = 'Europe/Moscow';

type TaskHarness = {
    api: { getDay: Mock<(query: string) => Observable<ClientTask[]>> };
    getMeal: Mock<(id: Meal['id']) => Observable<Meal | null>>;
    day: WritableSignal<string | undefined>;
    changed: Subject<void>;
    fixture: ComponentFixture<DiaryTasksComponent>;
    node: HTMLElement;
    click: (selector?: string) => void;
    navigation: { navigateToMealAddAsync: Mock; navigateToMealEditAsync: Mock };
    confirmation: { confirm: Mock };
    dialogs: { open: Mock };
    facade: DiaryTasksFacade;
};

function render(entries: Meal[], items: ClientTask[] = [task]): TaskHarness {
    const day = signal<string | undefined>(date);
    const navigation = {
        navigateToMealAddAsync: vi.fn().mockResolvedValue(true),
        navigateToMealEditAsync: vi.fn().mockResolvedValue(undefined),
    };
    const api = { getDay: vi.fn((_date: string): Observable<ClientTask[]> => of(items)) };
    const getMeal = vi.fn((_id: Meal['id']): Observable<Meal | null> => of(null));
    const changed = new Subject<void>();
    const confirmation = { changed$: changed.asObservable(), confirm: vi.fn(() => of(false)) };
    const dialogs = { open: vi.fn(() => ({ afterClosed: (): Observable<Meal> => of(another), close: vi.fn() })) };
    TestBed.configureTestingModule({
        imports: [DiaryTasksComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            DiaryTasksFacade,
            { provide: DIARY_TASKS, useValue: api },
            { provide: MealService, useValue: { getById: getMeal } },
            { provide: MealTaskConfirmationService, useValue: confirmation },
            { provide: NavigationService, useValue: navigation },
            { provide: FdUiDialogService, useValue: dialogs },
        ],
    });
    const facade = TestBed.inject(DiaryTasksFacade);
    facade.bind(day);
    const fixture = TestBed.createComponent(DiaryTasksComponent);
    fixture.componentRef.setInput('date', date);
    fixture.componentRef.setInput('today', true);
    fixture.componentRef.setInput('entries', entries);
    fixture.componentRef.setInput('busy', false);
    fixture.componentRef.setInput('zone', zone);
    fixture.detectChanges();
    const node: unknown = fixture.nativeElement;
    if (!(node instanceof HTMLElement)) {
        throw new Error('Missing task card');
    }
    const click = (selector = '.actions button'): void => {
        const button = node.querySelector(selector);
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error(`Missing button ${selector}`);
        }
        button.click();
    };
    return { api, getMeal, changed, day, confirmation, navigation, dialogs, fixture, click, facade, node };
}

describe('Dietitian tasks in the diary', () => {
    it('scopes candidates to the profile day and explicit meal type, even for a midnight rollover', () => {
        const early = { ...meal, date: utcInstant('2026-12-29T22:00:00Z') };
        expect(diaryTaskAction(task, [early], zone, true)).toMatchObject({ kind: 'link', time: '01:00' });
        expect(diaryTaskAction(task, [early], 'UTC', true).kind).toBe('create');
        expect(diaryTaskAction(task, [{ ...meal, mealType: 'Dinner' }], zone, true)).toMatchObject({ kind: 'create', time: '23:59' });
        expect(diaryTaskAction({ ...task, requiresPhoto: false }, [another], zone, true).kind).toBe('link');
    });
    it('prefills the editor without marking a task complete', async () => {
        const { fixture, click, navigation, confirmation } = render([]);
        await fixture.whenStable();
        click();
        expect(navigation.navigateToMealAddAsync).toHaveBeenCalledWith('LUNCH', expect.objectContaining({ taskId: task.id }));
        expect(confirmation.confirm).not.toHaveBeenCalled();
    });
    it('does not label a next-day deadline as today after a profile time zone change', () => {
        const movedDeadline = { ...task, dueAtUtc: utcInstant('2026-12-30T23:59:59Z') };
        expect(diaryTaskAction(movedDeadline, [], 'UTC', true).hint).toBe('MEAL_LIST.DIARY_TASKS.DUE');
        expect(diaryTaskAction(movedDeadline, [], zone, true).hint).toBe('MEAL_LIST.DIARY_TASKS.NEED_PHOTO');
    });
    it('offers to edit an existing entry without a photo instead of creating another one', async () => {
        const { fixture, click, navigation, confirmation } = render([another]);
        await fixture.whenStable();
        click();
        expect(navigation.navigateToMealEditAsync).toHaveBeenCalledWith(another.id, expect.any(Date), task.id);
        expect(navigation.navigateToMealAddAsync).not.toHaveBeenCalled();
        expect(confirmation.confirm).not.toHaveBeenCalled();
    });
    it('asks for an explicit choice between same-day meals and uses the chosen id', async () => {
        const { fixture, click, navigation, dialogs } = render([meal, another]);
        await fixture.whenStable();
        click();
        await vi.waitFor(() => {
            expect(navigation.navigateToMealEditAsync).toHaveBeenCalledWith(another.id, expect.any(Date), task.id);
        });
        expect(dialogs.open).toHaveBeenCalledWith(
            DiaryTaskPickerComponent,
            expect.objectContaining({ data: { choices: [meal, another], zone, task } }),
        );
    });
});

describe('Diary task status and navigation', () => {
    it('uses confirmation for a matching meal, reflects completion and clears only its badge on undo', async () => {
        const { fixture, click, api, changed, confirmation, facade, navigation } = render([meal]);
        await fixture.whenStable();
        click();
        expect(confirmation.confirm).toHaveBeenCalledWith(task, meal, true);
        expect(navigation.navigateToMealAddAsync).not.toHaveBeenCalled();
        api.getDay.mockReturnValueOnce(of([completed]));
        changed.next();
        await fixture.whenStable();
        expect(facade.linkedMeals().has(meal.id)).toBe(true);
        const opened = vi.fn();
        fixture.componentInstance.mealOpened.subscribe(opened);
        click();
        expect(opened).toHaveBeenCalledWith(meal);
        changed.next();
        await fixture.whenStable();
        expect(facade.linkedMeals().size).toBe(0);
        expect(fixture.componentInstance.entries()).toEqual([meal]);
    });
    it('hides historical, unstructured and cancelled tasks and cancels reads on date changes', async () => {
        const { fixture, api, day, facade, node } = render(
            [meal],
            [
                { ...task, canChangeStatus: false },
                { ...task, mealType: null },
                { ...task, status: 'Cancelled' },
            ],
        );
        await fixture.whenStable();
        expect(facade.tasks()).toEqual([]);
        expect(node.hidden).toBe(true);
        const slow = new Subject<ClientTask[]>();
        api.getDay.mockReturnValueOnce(slow);
        day.set('2026-12-31');
        fixture.detectChanges();
        await vi.waitFor(() => {
            expect(api.getDay).toHaveBeenCalledWith('2026-12-31');
        });
        day.set(undefined);
        fixture.detectChanges();
        slow.next([task]);
        slow.complete();
        await fixture.whenStable();
        expect(facade.tasks()).toEqual([]);
    });
    it('focuses the task requested from recommendations and opens the corresponding discussion', async () => {
        const { fixture, click, node } = render([meal], [{ ...task, id: entityId<'client-task'>('first'), title: 'First task' }, task]);
        fixture.componentRef.setInput('taskId', task.id);
        await fixture.whenStable();
        expect(node.querySelector('h3')?.textContent).toBe(task.title);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        click('.actions fd-ui-button:last-child button');
        expect(navigate).toHaveBeenCalledWith(
            ['/recommendations'],
            expect.objectContaining({ queryParams: { recommendationId: task.recommendationId } }),
        );
    });
});

describe('Completed diary task destinations', () => {
    const movedTask: ClientTask = { ...completed, linkedMealDate: calendarDate('2026-12-31') };
    const movedMeal = { ...meal, date: utcInstant('2026-12-31T11:00:00Z') };
    const secondary = '.actions fd-ui-button:last-child button';

    it('opens the linked meal by id from the original day and keeps discussion separate', async () => {
        const { fixture, click, getMeal, day, node } = render([another], [movedTask]);
        getMeal.mockReturnValue(of(movedMeal));
        const opened = vi.fn();
        fixture.componentInstance.mealOpened.subscribe(opened);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        await fixture.whenStable();
        expect(node.textContent).toContain('MEAL_LIST.DIARY_TASKS.OPEN.OTHER');
        click();
        await vi.waitFor(() => {
            expect(opened).toHaveBeenCalledWith(movedMeal);
        });
        expect(getMeal).toHaveBeenCalledWith(meal.id);
        expect(navigate).not.toHaveBeenCalled();
        expect(day()).toBe(date);
        click(secondary);
        expect(navigate).toHaveBeenCalledWith(
            ['/recommendations'],
            expect.objectContaining({ queryParams: { recommendationId: task.recommendationId } }),
        );
    });

    it.each([null, meal.id])('opens task details when the linked meal is unavailable (link %s)', async linkedMealId => {
        const { fixture, click, getMeal } = render([], [{ ...completed, linkedMealId }]);
        const router = TestBed.inject(Router);
        const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);
        await fixture.whenStable();
        click();
        await vi.waitFor(() => {
            expect(navigate).toHaveBeenCalledWith(['/recommendations'], {
                queryParams: { taskId: task.id },
                state: { recommendationsParent: router.url },
            });
        });
        expect(getMeal).toHaveBeenCalledTimes(linkedMealId === null ? 0 : 1);
        click(secondary);
        expect(navigate).toHaveBeenLastCalledWith(
            ['/recommendations'],
            expect.objectContaining({ queryParams: { recommendationId: task.recommendationId } }),
        );
    });

    it('ignores a late meal lookup after a day change', async () => {
        const { fixture, click, getMeal } = render([], [movedTask]);
        const response = new Subject<Meal | null>();
        getMeal.mockReturnValue(response);
        const opened = vi.fn();
        fixture.componentInstance.mealOpened.subscribe(opened);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        await fixture.whenStable();
        click();
        expect(getMeal).toHaveBeenCalledWith(meal.id);
        fixture.componentRef.setInput('date', '2027-01-01');
        fixture.detectChanges();
        response.next(movedMeal);
        response.complete();
        await fixture.whenStable();
        expect(opened).not.toHaveBeenCalled();
        expect(navigate).not.toHaveBeenCalled();
    });
});

describe('Diary task choices and failures', () => {
    it('keeps undated inputs and unknown meal types free of invented deadlines', () => {
        expect(diaryOpenPeriod({ start: null, end: null }, 'en', undefined, 'short')).toBeNull();
        const start = new Date('2026-12-01T00:00');
        const period = diaryOpenPeriod({ start, end: null }, 'en', start.getFullYear(), 'short');
        expect(period?.label).toBe('Dec 1');
        expect(diaryTaskAction({ ...task, mealType: null, dueAtUtc: null, requiresPhoto: false }, [], zone, true)).toMatchObject({
            kind: 'create',
            label: 'MEAL_LIST.DIARY_TASKS.ADD.OTHER',
            icon: 'add',
            hint: 'MEAL_LIST.DIARY_TASKS.NEED_ENTRY',
            time: '',
        });
    });
    it('selects the first requested task, expands the remaining tasks and opens a standalone task', async () => {
        const standalone = { ...task, id: entityId<'client-task'>('other'), title: 'Dinner', recommendationId: null };
        const { fixture, click, node } = render([], [standalone, task]);
        fixture.componentRef.setInput('taskId', [task.id, standalone.id]);
        await fixture.whenStable();
        expect(node.querySelector('h3')?.textContent).toBe(task.title);
        click('.more button');
        fixture.detectChanges();
        expect(node.textContent).toContain('MEAL_LIST.DIARY_TASKS.LESS');
        click('.more fd-ui-button:last-child button');
        fixture.detectChanges();
        expect(node.querySelector('h3')?.textContent).toBe(standalone.title);
        expect(node.querySelectorAll('.more button')).toHaveLength(1);
        const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
        click('.actions fd-ui-button:last-child button');
        expect(navigate).toHaveBeenCalledWith(['/recommendations'], expect.objectContaining({ queryParams: { taskId: standalone.id } }));
    });
    it('offers retry when a task refresh fails and restores the task without changing the day', async () => {
        const { fixture, api, facade } = render([]);
        await fixture.whenStable();
        const toast = TestBed.inject(FdUiToastService);
        const error = vi.spyOn(toast, 'error');
        api.getDay.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.refresh();
        await fixture.whenStable();
        expect(facade.tasks()).toEqual([]);
        expect(error).toHaveBeenCalledWith('MEAL_LIST.DIARY_TASKS.LOAD_ERROR', expect.objectContaining({ action: 'ERRORS.RETRY' }));
        const retry = toast.toasts()[0];
        if (retry === undefined) {
            throw new Error('Missing retry toast');
        }
        toast.triggerAction(retry.id);
        await fixture.whenStable();
        expect(facade.tasks()).toEqual([task]);
    });
    it('does not link meals without the optional task integration', async () => {
        TestBed.configureTestingModule({
            providers: [provideTranslateTesting(), DiaryTasksFacade, { provide: MealService, useValue: {} }],
        });
        const facade = TestBed.inject(DiaryTasksFacade);
        facade.bind(signal(date));
        await expect(firstValueFrom(facade.link(task, meal))).resolves.toBe(false);
        expect(facade.tasks()).toEqual([]);
    });
});

describe('Diary task navigation races', () => {
    it('declines an invalid calendar date and ignores duplicate actions while busy', async () => {
        const invalid = 'not-a-day';
        const { fixture, day, navigation } = render([], [{ ...task, mealDate: invalid }]);
        day.set(invalid);
        fixture.componentRef.setInput('date', invalid);
        await fixture.whenStable();
        expect(fixture.componentInstance['current']()?.task.id).toBe(task.id);
        await fixture.componentInstance['runAsync']();
        fixture.componentRef.setInput('busy', true);
        await fixture.componentInstance['runAsync']();
        expect(navigation.navigateToMealAddAsync).not.toHaveBeenCalled();
        fixture.componentRef.setInput('date', date);
        expect(fixture.componentInstance['moreLabel']()).toContain('MEAL_LIST.DIARY_TASKS.MORE_');
    });
    it.each([true, false])('reports a navigation failure only to a live task card (destroyed=%s)', async destroyed => {
        const { fixture, navigation } = render([]);
        await fixture.whenStable();
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        navigation.navigateToMealAddAsync.mockRejectedValueOnce(new Error('navigation unavailable'));
        const pending = fixture.componentInstance['runAsync']();
        if (destroyed) {
            fixture.destroy();
        }
        await pending;
        expect(error).toHaveBeenCalledTimes(destroyed ? 0 : 1);
    });
    it('does not open a picker after leaving the diary', async () => {
        const { fixture, dialogs, confirmation } = render([meal, another]);
        await fixture.whenStable();
        const pending = fixture.componentInstance['runAsync']();
        fixture.destroy();
        await pending;
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(confirmation.confirm).not.toHaveBeenCalled();
    });
    it('closes an open picker on destruction', async () => {
        const { fixture, dialogs, confirmation } = render([meal, another]);
        await fixture.whenStable();
        const response = new Subject<Meal>();
        const close = vi.fn(() => {
            response.complete();
        });
        dialogs.open.mockReturnValue({ afterClosed: () => response, close });
        const pending = fixture.componentInstance['runAsync']();
        await vi.waitFor(() => {
            expect(dialogs.open).toHaveBeenCalledOnce();
        });
        fixture.destroy();
        await pending;
        expect(close).toHaveBeenCalledOnce();
        expect(confirmation.confirm).not.toHaveBeenCalled();
    });
    it('rejects meals removed while the picker was open', async () => {
        const { fixture, dialogs, confirmation } = render([meal, another]);
        await fixture.whenStable();
        const error = vi.spyOn(TestBed.inject(FdUiToastService), 'error');
        const response = new Subject<Meal>();
        dialogs.open.mockReturnValue({ afterClosed: () => response, close: vi.fn() });
        const pending = fixture.componentInstance['runAsync']();
        await vi.waitFor(() => {
            expect(dialogs.open).toHaveBeenCalledOnce();
        });
        fixture.componentRef.setInput('entries', [another]);
        response.next(meal);
        await pending;
        expect(error).toHaveBeenCalledWith('MEAL_LIST.ENTRY_CHANGED');
        expect(confirmation.confirm).not.toHaveBeenCalled();
    });
});

describe('Meal choice and confirmation previews', () => {
    const choice: Meal = {
        ...meal,
        items: [mealItemFromStored({ id: entityId<'meal-item'>('missing'), mealId: meal.id }, 1, { product: null, recipe: null })],
    };
    it('marks missing photos and returns only the requested meal', () => {
        const close = vi.fn();
        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: { task, choices: [choice, another], zone } },
                { provide: FdUiDialogRef, useValue: { close } },
            ],
        });
        const picker = TestBed.createComponent(DiaryTaskPickerComponent);
        picker.detectChanges();
        const root = picker.nativeElement as HTMLElement;
        expect(root.querySelector('.items')?.textContent).toContain('MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM');
        expect(root.querySelectorAll('.missing:not([hidden])')).toHaveLength(1);
        root.querySelector('.missing:not([hidden])')?.closest('button')?.click();
        expect(close).toHaveBeenCalledExactlyOnceWith(another);
    });
    it('keeps a deleted product visible as a placeholder when confirming an existing meal', () => {
        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                {
                    provide: FD_UI_DIALOG_DATA,
                    useValue: {
                        task,
                        meal: { ...choice, mealType: null, imageUrl: null, unknownNutrients: ['caloriesPerBase'] },
                        existing: true,
                        zone,
                    },
                },
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            ],
        });
        const confirmation = TestBed.createComponent(MealTaskConfirmationComponent);
        confirmation.detectChanges();
        const root = confirmation.nativeElement as HTMLElement;
        expect(root.textContent).toContain('MEAL_TYPES.OTHER');
        expect(root.textContent).toContain('—');
        expect(root.querySelector('.confirmation__items')?.textContent).toContain('MEAL_DETAIL.SUMMARY.UNKNOWN_ITEM');
    });
});

describe('Opening the diary from a stale recommendation', () => {
    it.each(['removed', 'offline', 'undated'])('keeps the editor usable for an unavailable task (%s)', async reason => {
        const error = vi.fn();
        const getTask = vi.fn(() =>
            reason === 'offline' ? throwError(() => new Error('offline')) : of(reason === 'removed' ? null : { ...task, mealDate: null }),
        );
        TestBed.configureTestingModule({
            providers: [
                provideTranslateTesting(),
                { provide: DIARY_TASKS, useValue: { getTask } },
                { provide: FdUiToastService, useValue: { error } },
            ],
        });
        const route = { queryParamMap: convertToParamMap({ taskId: task.id }) } as unknown as ActivatedRouteSnapshot;
        const resolved = TestBed.runInInjectionContext(
            () => mealTaskResolver(route, {} as unknown as RouterStateSnapshot) as Observable<ClientTask | null>,
        );
        await expect(firstValueFrom(resolved)).resolves.toBeNull();
        expect(error).toHaveBeenCalledExactlyOnceWith('MEAL_TASK_CONFIRM.UNAVAILABLE');
    });
});
