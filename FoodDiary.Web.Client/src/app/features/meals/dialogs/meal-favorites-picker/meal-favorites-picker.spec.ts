import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { FavoriteMeal } from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealFavoritesPickerComponent } from './meal-favorites-picker';

const SEARCH_DELAY_MS = 300;
const PAGE_SIZE = 10;
const LAST_PAGE = 3;
const SINGLE_LAST_PAGE_TOTAL = 21;

const favorite: FavoriteMeal = {
    id: entityId<'favorite-meal'>('f1'),
    mealId: entityId<'meal'>('m1'),
    name: null,
    itemNames: ['Rice', 'Chicken'],
    createdAtUtc: utcInstant(''),
    mealDate: utcInstant(''),
    mealType: null,
    totalCalories: 500,
    totalProteins: 30,
    totalFats: 10,
    totalCarbs: 50,
    itemCount: 2,
};
const api = { getPage: vi.fn() };
const ref = { close: vi.fn() };
const repeat = vi.fn();
const remove = vi.fn();
const restore = vi.fn();

describe('MealFavoritesPickerComponent', () => {
    beforeEach(() => {
        api.getPage.mockReset().mockReturnValue(of({ data: [favorite], totalItems: 1, page: 1, limit: 10, totalPages: 1 }));
        ref.close.mockReset();
        repeat.mockReset().mockReturnValue(of(true));
        remove.mockReset().mockReturnValue(of(true));
        restore.mockReset().mockReturnValue(of(true));
        TestBed.configureTestingModule({
            imports: [MealFavoritesPickerComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FavoriteMealService, useValue: api },
                { provide: FD_UI_DIALOG_DATA, useValue: { repeat, remove, restore } },
                { provide: FdUiDialogRef, useValue: ref },
            ],
        });
    });
    registerPickerTests();
    registerUndoTests();
    registerUndoRenderingTests();
    registerUndoPositionTests();
    registerPickerAsyncTests();
    registerSearchRecoveryTest();
});

function registerSearchRecoveryTest(): void {
    it('reloads the current favorites page when an outdated meal cannot be repeated', () => {
        repeat.mockImplementationOnce((_item: FavoriteMeal, _type: string, refresh: () => void) => {
            refresh();
            return of(false);
        });
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        api.getPage.mockReturnValueOnce(of({ data: [], totalItems: 0 }));
        component['add'](favorite);
        TestBed.tick();
        expect(api.getPage).toHaveBeenCalledTimes(2);
        expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, '');
        expect(component['facade'].total()).toBe(0);
        expect(ref.close).not.toHaveBeenCalled();
    });

    it('retries a failed favorite-meal search and shows the full list after clearing it', async () => {
        api.getPage
            .mockReturnValueOnce(of({ data: [favorite], totalItems: 1 }))
            .mockReturnValueOnce(throwError(() => new Error('Offline while searching')))
            .mockReturnValueOnce(of({ data: [], totalItems: 0 }));
        vi.useFakeTimers();
        try {
            const fixture = TestBed.createComponent(MealFavoritesPickerComponent);
            TestBed.tick();
            fixture.detectChanges();
            const host = fixture.nativeElement as HTMLElement;
            const input = host.querySelector<HTMLInputElement>('input[aria-label="MEAL_FAVORITES.SEARCH"]');
            if (input === null) {
                throw new Error('Expected the favorite-meal search field');
            }
            expect(host.querySelector('fd-favorite-meal-row')?.textContent).toContain('Rice');

            input.value = '  soup  ';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS);
            TestBed.tick();
            fixture.detectChanges();
            expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, 'soup');
            expect(host.querySelector('[role="alert"]')?.textContent).toContain('MEAL_FAVORITES.LOAD_ERROR');
            const retry = Array.from(host.querySelectorAll('button')).find(button => button.textContent.trim() === 'MEAL_FAVORITES.RETRY');
            if (retry === undefined) {
                throw new Error('Expected a retry action after the search error');
            }
            retry.click();
            fixture.detectChanges();
            expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, 'soup');
            expect(host.textContent).toContain('MEAL_FAVORITES.NO_RESULTS');

            input.value = '';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS);
            TestBed.tick();
            fixture.detectChanges();
            expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, '');
            expect(host.querySelector('[role="alert"]')).toBeNull();
            expect(host.querySelector('fd-favorite-meal-row')?.textContent).toContain('Rice');
        } finally {
            vi.useRealTimers();
        }
    });
}

function registerUndoPositionTests(): void {
    it('keeps a tombstone on the last page without fetching replacement rows', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['facade'].load(LAST_PAGE, 'rice');
        TestBed.tick();
        component['facade'].total.set(SINGLE_LAST_PAGE_TOTAL);
        component['remove'](favorite);
        expect(component['facade'].page()).toBe(LAST_PAGE);
        expect(component['facade'].total()).toBe(SINGLE_LAST_PAGE_TOTAL - 1);
        expect(component['facade'].paginationTotal()).toBe(SINGLE_LAST_PAGE_TOTAL);
        expect(api.getPage).toHaveBeenCalledTimes(2);
        component['undoRemoval'](favorite);
        expect(component['facade'].total()).toBe(SINGLE_LAST_PAGE_TOTAL);
        expect(api.getPage).toHaveBeenCalledTimes(2);
    });
    it('clears undo rows on navigation and clamps a page that no longer exists', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['facade'].total.set(1);
        component['remove'](favorite);
        component['load'](2);
        TestBed.tick();
        expect(component['facade'].removedIds().size).toBe(0);
        expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, '');
        component['undoRemoval'](favorite);
        expect(restore).not.toHaveBeenCalled();
    });
    it('ignores a removal response arriving after a debounced search has changed', () => {
        const pending = new Subject<boolean>();
        remove.mockReturnValue(pending);
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        component['load'](1, 'chicken');
        TestBed.tick();
        pending.next(true);
        pending.complete();
        expect(component['facade'].removedIds().size).toBe(0);
        expect(component['facade'].total()).toBe(1);
    });
}

function registerPickerTests(): void {
    it('loads only one page on opening', () => {
        const fixture = TestBed.createComponent(MealFavoritesPickerComponent);
        TestBed.tick();
        expect(fixture.componentInstance).toBeTruthy();
        expect(api.getPage).toHaveBeenCalledExactlyOnceWith(1, PAGE_SIZE, '');
    });
    it('blocks double submission and closes only after successful adding', () => {
        const pending = new Subject<boolean>();
        repeat.mockReturnValue(pending);
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['add'](favorite);
        component['add'](favorite);
        expect(repeat).toHaveBeenCalledTimes(1);
        expect(ref.close).not.toHaveBeenCalled();
        pending.next(true);
        pending.complete();
        expect(ref.close).toHaveBeenCalledWith(true);
        expect(component['savingId']()).toBeNull();
    });
    it('retains the dialog and allows retry after an add failure', () => {
        repeat.mockReturnValueOnce(of(false));
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['add'](favorite);
        expect(component['saveFailed']()).toBe(true);
        expect(ref.close).not.toHaveBeenCalled();
        component['add'](favorite);
        expect(component['saveFailed']()).toBe(false);
        expect(ref.close).toHaveBeenCalledWith(true);
    });
    it('removes once, blocks adding during removal, without reloading or closing', () => {
        const pending = new Subject<boolean>();
        remove.mockReturnValue(pending);
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        component['remove'](favorite);
        component['add'](favorite);
        expect(remove).toHaveBeenCalledExactlyOnceWith(favorite);
        expect(repeat).not.toHaveBeenCalled();
        pending.next(true);
        pending.complete();
        expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, '');
        expect(ref.close).not.toHaveBeenCalled();
        expect(component['busy']()).toBe(false);
    });
    it('preserves the row and offers retry after removal fails', () => {
        remove.mockReturnValueOnce(of(false));
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        expect(component['removeFailed']()).toBe(true);
        expect(api.getPage).toHaveBeenCalledTimes(1);
        component['remove'](favorite);
        expect(component['removeFailed']()).toBe(false);
        expect(ref.close).not.toHaveBeenCalled();
    });
}

function registerUndoTests(): void {
    it('restores any removed row independently and preserves every original slot', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        const second = { ...favorite, id: entityId<'favorite-meal'>('f2'), mealId: entityId<'meal'>('m2'), name: 'Saved dinner' };
        component['facade'].items.set([favorite, second]);
        component['facade'].total.set(2);
        component['remove'](favorite);
        component['remove'](second);
        expect([...component['facade'].removedIds()]).toEqual(['f1', 'f2']);
        component['undoRemoval'](favorite);
        expect(restore).toHaveBeenLastCalledWith(favorite);
        expect([...component['facade'].removedIds()]).toEqual(['f2']);
        component['undoRemoval'](second);
        expect(component['facade'].removedIds().size).toBe(0);
        expect(component['facade'].items()).toEqual([favorite, second]);
        expect(component['facade'].total()).toBe(2);
        expect(api.getPage).toHaveBeenCalledTimes(1);
    });
    it('keeps a failed row available for retry and blocks competing mutations', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        const pending = new Subject<boolean>();
        restore.mockReturnValueOnce(pending);
        component['undoRemoval'](favorite);
        component['undoRemoval'](favorite);
        component['remove'](favorite);
        component['add'](favorite);
        component['changePage'](2);
        TestBed.tick();
        expect(restore).toHaveBeenCalledTimes(1);
        expect(remove).toHaveBeenCalledTimes(1);
        expect(repeat).not.toHaveBeenCalled();
        expect(api.getPage).toHaveBeenCalledTimes(1);
        pending.next(false);
        pending.complete();
        expect(component['restoreErrors']().has(favorite.id)).toBe(true);
        expect(component['facade'].removedIds().has(favorite.id)).toBe(true);
        component['undoRemoval'](favorite);
        expect(component['facade'].removedIds().size).toBe(0);
        expect(component['restoreErrors']().size).toBe(0);
    });
    it('isolates network errors to the affected row and clears errors on search', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        restore.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['undoRemoval'](favorite);
        expect([...component['restoreErrors']()]).toEqual([favorite.id]);
        expect(component['busy']()).toBe(false);
        component['load'](1, 'new search');
        TestBed.tick();
        expect(component['restoreErrors']().size).toBe(0);
        expect(component['facade'].removedIds().size).toBe(0);
    });
    it('cancels a pending restore when the dialog is destroyed', () => {
        const fixture = TestBed.createComponent(MealFavoritesPickerComponent);
        TestBed.tick();
        const pending = new Subject<boolean>();
        restore.mockReturnValue(pending);
        fixture.componentInstance['remove'](favorite);
        fixture.componentInstance['undoRemoval'](favorite);
        fixture.destroy();
        expect(pending.observed).toBe(false);
    });
}

function registerUndoRenderingTests(): void {
    it('renders several inline undo rows and restores the clicked row in place', async () => {
        const second = { ...favorite, id: entityId<'favorite-meal'>('f2'), name: 'Dinner' };
        api.getPage.mockReturnValue(of({ data: [favorite, second], totalItems: 2 }));
        const fixture = TestBed.createComponent(MealFavoritesPickerComponent);
        TestBed.tick();
        fixture.detectChanges();
        fixture.componentInstance['remove'](favorite);
        fixture.componentInstance['remove'](second);
        fixture.detectChanges();
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelectorAll('.favorite-row__undo')).toHaveLength(2);
        expect(element.querySelector('footer .favorite-row__undo')).toBeNull();
        element.querySelector<HTMLButtonElement>('.favorite-row__undo button')?.click();
        fixture.detectChanges();
        await fixture.whenStable();
        const rows = element.querySelectorAll('fd-favorite-meal-row');
        expect(requiredItem(rows, 0).querySelector('.favorite-row__undo')).toBeNull();
        expect(requiredItem(rows, 1).querySelector('.favorite-row__undo')).not.toBeNull();
        expect(restore).toHaveBeenCalledExactlyOnceWith(favorite);
    });
}

function registerPickerAsyncTests(): void {
    it('debounces and trims searches, skips duplicates, and drops old undo rows', async () => {
        vi.useFakeTimers();
        try {
            const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
            TestBed.tick();
            component['remove'](favorite);
            component['search'](' r');
            component['search'](' rice ');
            await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS);
            TestBed.tick();
            expect(api.getPage).toHaveBeenLastCalledWith(1, PAGE_SIZE, 'rice');
            expect(component['facade'].removedIds().size).toBe(0);
            component['search']('rice');
            await vi.advanceTimersByTimeAsync(SEARCH_DELAY_MS);
            TestBed.tick();
            expect(api.getPage).toHaveBeenCalledTimes(2);
        } finally {
            vi.useRealTimers();
        }
    });
    it.each([true, false])('ignores stale restoration responses, success=%s', success => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        const pending = new Subject<boolean>();
        restore.mockReturnValue(pending);
        component['undoRemoval'](favorite);
        component['load'](1, 'changed');
        TestBed.tick();
        pending.next(success);
        pending.complete();
        expect(component['restoreErrors']().size).toBe(0);
        expect(component['facade'].total()).toBe(1);
    });
    it('ignores late restoration and removal errors after a search changed', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        component['remove'](favorite);
        const pendingRestore = new Subject<boolean>();
        restore.mockReturnValue(pendingRestore);
        component['undoRemoval'](favorite);
        component['load'](1, 'changed');
        TestBed.tick();
        pendingRestore.error(new Error('offline'));
        expect(component['restoreErrors']().size).toBe(0);
        const pendingRemove = new Subject<boolean>();
        remove.mockReturnValue(pendingRemove);
        component['remove'](favorite);
        component['load'](1, 'again');
        TestBed.tick();
        pendingRemove.error(new Error('offline'));
        expect(component['removeFailed']()).toBe(false);
    });
    it('surfaces thrown add and removal errors, allowing retry', () => {
        const component = TestBed.createComponent(MealFavoritesPickerComponent).componentInstance;
        TestBed.tick();
        repeat.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['add'](favorite);
        expect(component['operationErrorKey']()).toBe('MEAL_FAVORITES.ADD_ERROR');
        component['load'](1);
        TestBed.tick();
        remove.mockReturnValueOnce(throwError(() => new Error('offline')));
        component['remove'](favorite);
        expect(component['operationErrorKey']()).toBe('MEAL_FAVORITES.REMOVE_ERROR');
        expect(component['busy']()).toBe(false);
        component['changePage'](2);
        TestBed.tick();
        expect(api.getPage).toHaveBeenLastCalledWith(2, PAGE_SIZE, '');
    });
}
