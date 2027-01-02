import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { createEnvironmentInjector, EnvironmentInjector, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { AuthService } from '../../../services/auth.service';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingList, ShoppingListSummary } from '../../../shared/models/shopping-list.data';
import { PublicAuthDialogService } from '../../public/contracts/auth-dialog';
import { ShoppingListService } from '../api/shopping-list.service';
import type { ShoppingListPickerData, ShoppingListTarget } from '../dialogs/shopping-list-picker/shopping-list-picker';
import { SHOPPING_LIST_PICKER_LOADER, ShoppingListAddFacade } from './shopping-list-add.facade';

const REVISION_LENGTH = 64;
const authenticated = signal(true);
const api = { getSelectionPage: vi.fn(), getById: vi.fn(), create: vi.fn(), update: vi.fn(), append: vi.fn() };
const dialogs = { open: vi.fn() };
const authDialog = { openAsync: vi.fn() };
const list: ShoppingList = {
    id: entityId<'shopping-list'>('list-1'),
    revision: 'a'.repeat(REVISION_LENGTH),
    name: 'Soup',
    createdAt: utcInstant(''),
    items: [],
};
let facade: ShoppingListAddFacade;
beforeEach(() => {
    vi.resetAllMocks();
    authenticated.set(true);
    TestBed.configureTestingModule({
        providers: [
            ShoppingListAddFacade,
            provideRouter([]),
            { provide: ShoppingListService, useValue: api },
            { provide: FdUiDialogService, useValue: dialogs },
            { provide: AuthService, useValue: { isAuthenticated: authenticated } },
            { provide: PublicAuthDialogService, useValue: authDialog },
        ],
    });
    api.getSelectionPage.mockReturnValue(of([]));
    api.create.mockReturnValue(of(list));
    api.getById.mockReturnValue(of(list));
    api.update.mockReturnValue(of(list));
    dialogs.open.mockReturnValue({ afterClosed: () => of({ id: null, name: 'Soup' }) });
    facade = TestBed.inject(ShoppingListAddFacade);
    TestBed.tick();
    facade.setScope('recipe-1', 'Soup');
});
describe('reviewed shopping suggestions', () => {
    const items = [{ name: 'Canned beans', amountText: 'one can' }];
    it('requires sign-in and leaves no preview after cancelling the picker', async () => {
        authenticated.set(false);
        await facade.previewAsync();
        expect(api.getSelectionPage).not.toHaveBeenCalled();
        authenticated.set(true);
        dialogs.open.mockReturnValue({ afterClosed: () => of(undefined) });
        await facade.previewAsync();
        expect(facade.previewTarget()).toBeNull();
        expect(facade.message()).toBeNull();
        expect(facade.busy()).toBe(false);
        expect(api.getById).not.toHaveBeenCalled();
    });

    it.each(['different list', 'empty revision', 'read failure'])('rejects a preview after %s', async scenario => {
        dialogs.open.mockReturnValue({ afterClosed: () => of({ id: list.id, name: list.name }) });
        const wrong = { ...list, id: entityId<'shopping-list'>('other') };
        api.getById.mockReturnValue(
            scenario === 'read failure'
                ? throwError(() => new Error('Offline'))
                : of(scenario === 'different list' ? wrong : { ...list, revision: '   ' }),
        );
        await facade.previewAsync();
        expect(facade.previewTarget()).toBeNull();
        expect(facade.message()).toBe('PUBLIC_RECIPES.SHOPPING_ERROR');
        await facade.confirmAsync(items, 'suggestion-1');
        expect(api.append).not.toHaveBeenCalled();
    });

    it.each(['success', 'failure'])('discards a stale preview %s after switching suggestions', async result => {
        dialogs.open.mockReturnValue({ afterClosed: () => of({ id: list.id, name: list.name }) });
        const pending = new Subject<ShoppingList>();
        api.getById.mockReturnValue(pending);
        const read = facade.previewAsync();
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        if (result === 'success') {
            pending.next(list);
        } else {
            pending.error(new Error('Offline'));
        }
        facade.setScope('next', 'New shopping list');
        await read;
        expect(facade.message()).toBeNull();
        expect(facade.previewTarget()).toBeNull();
        expect(facade.busy()).toBe(false);
    });

    it('does not carry a confirmation error into a different suggestion', async () => {
        const pending = new Subject<ShoppingList>();
        api.create.mockReturnValue(pending);
        await facade.previewAsync();
        const saved = facade.confirmAsync(items, 'suggestion-1');
        expect(pending.observed).toBe(true);
        facade.setScope('next', 'New shopping list');
        await saved;
        expect(pending.observed).toBe(false);
        expect(facade.message()).toBeNull();
        expect(facade.confirmed()).toBe(false);
    });
});

describe('shopping suggestion confirmation', () => {
    const items = [{ name: 'Canned beans', amountText: 'one can' }];
    it.each([
        ['new list', 'suggestion change'],
        ['existing list', 'suggestion change'],
        ['new list', 'logout'],
        ['existing list', 'logout'],
    ])('drops a successful %s confirmation after %s', async (destination, transition) => {
        const response = new Subject<ShoppingList>();
        if (destination === 'existing list') {
            dialogs.open.mockReturnValue({ afterClosed: () => of({ id: list.id, name: list.name }) });
            api.append.mockReturnValue(response);
        } else {
            api.create.mockReturnValue(response);
        }
        await facade.previewAsync();
        const saved = facade.confirmAsync(items, 'suggestion-1');
        expect(response.observed).toBe(true);
        response.next(list);
        if (transition === 'logout') {
            authenticated.set(false);
            TestBed.tick();
        } else {
            facade.setScope('suggestion-2', 'New shopping list');
        }
        await saved;
        expect(facade.confirmed()).toBe(false);
        expect(facade.previewTarget()).toBeNull();
        expect(facade.message()).toBeNull();
    });

    it('does not invent a version for a destination without a reviewed revision', async () => {
        facade.previewTarget.set({ id: list.id, name: list.name });
        api.append.mockReturnValue(throwError(() => new Error('Revision required')));
        await facade.confirmAsync(items, 'suggestion-1');
        expect(api.append).toHaveBeenCalledExactlyOnceWith(list.id, '', items, 'suggestion-1');
        expect(facade.confirmed()).toBe(false);
        expect(facade.previewTarget()).toBeNull();
    });

    it('does not write on preview and sends the original revision once on double confirmation', async () => {
        dialogs.open.mockReturnValue({ afterClosed: () => of({ id: list.id, name: list.name }) });
        const pending = new Subject<ShoppingList>();
        api.append.mockReturnValue(pending);
        await facade.previewAsync();
        expect(api.append).not.toHaveBeenCalled();
        const saved = facade.confirmAsync(items, 'suggestion-1');
        await facade.confirmAsync(items, 'suggestion-1');
        pending.next(list);
        await saved;
        expect(api.append).toHaveBeenCalledExactlyOnceWith(list.id, list.revision, items, 'suggestion-1');
        expect(api.update).not.toHaveBeenCalled();
        expect(facade.confirmed()).toBe(true);
    });
    it('keeps the literal quantity and reuses the message key for a new list', async () => {
        await facade.previewAsync();
        expect(api.create).not.toHaveBeenCalled();
        await facade.confirmAsync(items, 'suggestion-1');
        expect(api.create).toHaveBeenCalledExactlyOnceWith(
            { name: 'Soup', items: [{ name: 'Canned beans', note: 'one can' }] },
            'suggestion-1',
        );
    });
    it('blocks another confirmation after a conflict and resets on a change of suggestion', async () => {
        dialogs.open.mockReturnValue({ afterClosed: () => of({ id: list.id, name: list.name }) });
        api.append.mockReturnValue(throwError(() => new Error('stale')));
        await facade.previewAsync();
        await facade.confirmAsync(items, 'suggestion-1');
        expect(facade.previewTarget()).toBeNull();
        await facade.confirmAsync(items, 'suggestion-1');
        await facade.previewAsync();
        facade.setScope('different', 'Other');
        await facade.confirmAsync(items, 'suggestion-2');
        expect(api.append).toHaveBeenCalledOnce();
    });
});
describe('recipe shopping additions', () => {
    it('adds remaining ingredients in one request and keeps earlier additions', async () => {
        await facade.addAsync(0, { name: 'Rice', amount: 200 });
        dialogs.open.mockReturnValue({ afterClosed: () => of({ id: 'list-1', name: 'Soup' }) });
        api.getById.mockReturnValue(
            of({ ...list, items: [{ id: 'rice', shoppingListId: 'list-1', name: 'Rice', amount: 200, isChecked: true, sortOrder: 1 }] }),
        );
        const entries = [
            { index: 0, item: { name: 'Rice' } },
            { index: 1, item: { name: 'Salt', note: 'to taste' } },
            { index: 2, item: { name: 'Water', amount: 600, unit: 'Ml' } },
        ];
        await facade.addAllAsync(entries);
        expect(api.update).toHaveBeenCalledExactlyOnceWith('list-1', {
            expectedRevision: list.revision,
            items: [
                expect.objectContaining({ id: 'rice', isChecked: true }),
                { name: 'Salt', note: 'to taste', sortOrder: 2 },
                { name: 'Water', amount: 600, unit: 'Ml', sortOrder: 3 },
            ],
        });
        const options = requiredItem(dialogs.open.mock.calls, 1)[1] as { data: ShoppingListPickerData };
        expect(options.data.countForList?.(list.id)).toBe(2);
        expect(options.data.countForList?.(null)).toBe(entries.length);
        expect(facade.isAdded(1)).toBe(true);
        expect(facade.isAdded(2)).toBe(true);
        await facade.addAllAsync(entries);
        expect(api.update).toHaveBeenCalledTimes(1);
    });
    it('does not write a cancelled bulk addition', async () => {
        dialogs.open.mockReturnValue({ afterClosed: () => of(undefined) });
        await facade.addAllAsync([{ index: 0, item: { name: 'Rice' } }]);
        expect(api.create).not.toHaveBeenCalled();
        expect(facade.isAdded(0)).toBe(false);
    });

    it('creates one list with the first item, appends following items and prevents repeat clicks', async () => {
        await facade.addAsync(0, { name: 'Rice', amount: 200, unit: 'g' });
        await facade.addAsync(1, { name: 'Salt', note: 'to taste' });
        await facade.addAsync(1, { name: 'Salt', note: 'to taste' });
        expect(api.create).toHaveBeenCalledExactlyOnceWith({
            name: 'Soup',
            items: [{ name: 'Rice', amount: 200, unit: 'g', sortOrder: 1 }],
        });
        expect(api.update).toHaveBeenCalledExactlyOnceWith('list-1', {
            expectedRevision: list.revision,
            items: [{ name: 'Salt', note: 'to taste', sortOrder: 1 }],
        });
        expect(dialogs.open).toHaveBeenCalledTimes(1);
        expect(facade.isAdded(0)).toBe(true);
        expect(facade.isAdded(1)).toBe(true);
    });
});

describe('recipe shopping bulk destination', () => {
    const other = { ...list, id: entityId<'shopping-list'>('list-2'), name: 'Weekend' };
    const entries = [
        { index: 0, item: { name: 'Rice', productId: 'rice', amount: 100, unit: 'G' } },
        { index: 1, item: { name: 'Water', amount: 600, unit: 'ML' } },
    ];

    it('uses the whole recipe when the picker switches from a partially filled list to a new one', async () => {
        await facade.addAsync(0, requiredItem(entries, 0).item);
        api.create.mockReturnValueOnce(of(other));
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: null, name: other.name }) });
        await facade.addAllAsync(entries);
        expect(api.create).toHaveBeenLastCalledWith({
            name: other.name,
            items: entries.map(({ item }, index) => ({ ...item, sortOrder: index + 1 })),
        });
        expect(facade.target()?.id).toBe(other.id);
        expect(facade.isAdded(0)).toBe(true);
        expect(facade.isAdded(1)).toBe(true);
    });

    it('skips only ingredients already added to the chosen list, retaining purchased rows and merging compatible duplicates', async () => {
        api.create.mockReturnValueOnce(of(other));
        await facade.addAsync(1, requiredItem(entries, 1).item);
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(list) });
        await facade.chooseAsync();
        await facade.addAsync(0, requiredItem(entries, 0).item);
        const rice = requiredItem(entries, 0).item;
        api.getById.mockReturnValueOnce(
            of({
                ...other,
                items: [
                    { ...rice, id: 'done', isChecked: true },
                    { ...rice, id: 'todo', isChecked: false },
                    { ...requiredItem(entries, 1).item, id: 'water', isChecked: false },
                ],
            }),
        );
        api.update.mockReturnValueOnce(of(other));
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(other) });
        await facade.addAllAsync(entries);
        expect(api.update).toHaveBeenLastCalledWith(other.id, {
            expectedRevision: other.revision,
            items: [
                expect.objectContaining({ id: 'done', isChecked: true, amount: 100 }),
                expect.objectContaining({ id: 'todo', isChecked: false, amount: 200 }),
                expect.objectContaining({ id: 'water', amount: 600 }),
            ],
        });
        expect(facade.target()?.id).toBe(other.id);
        expect(facade.isAdded(0)).toBe(true);
        expect(facade.isAdded(1)).toBe(true);
    });
});

describe('measured shopping additions', () => {
    const riceAmount = 150;
    const portions = 2;
    const items = (count: number): Parameters<ShoppingListAddFacade['addAllAsync']>[0] => [
        { index: 0, requiredAmount: riceAmount * count, item: { name: 'Rice', amount: riceAmount * count, unit: 'G', productId: 'rice' } },
        {
            index: 1,
            requiredAmount: count,
            portionNote: amount => `${amount} servings`,
            item: { name: 'Sauce', note: `${count} servings` },
        },
        { index: 2, item: { name: 'Salt', note: 'to taste' } },
    ];

    it('tops up a single ingredient after adding a batch and passes its new total back to bulk additions', async () => {
        await facade.addAllAsync(items(1));
        const larger = requiredItem(items(portions), 0);
        await facade.addAsync(larger.index, larger.item, larger.requiredAmount);
        expect(api.update).toHaveBeenCalledExactlyOnceWith(list.id, {
            expectedRevision: list.revision,
            items: [expect.objectContaining({ name: 'Rice', amount: riceAmount })],
        });
        expect(facade.addedAmount(0)).toBe(riceAmount * portions);
        await facade.addAsync(larger.index, larger.item, larger.requiredAmount);
        await facade.addAllAsync([larger]);
        expect(api.update).toHaveBeenCalledOnce();
    });

    it('records only successful additions and never subtracts a previous amount or repeats a text item', async () => {
        await facade.addAllAsync(items(portions));
        dialogs.open.mockReturnValue({ afterClosed: () => of(list) });
        await facade.addAllAsync(items(1));
        expect(api.update).not.toHaveBeenCalled();
        const more = portions + 1;
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });
        await facade.addAllAsync(items(more));
        expect(api.update).not.toHaveBeenCalled();
        api.update.mockReturnValueOnce(throwError(() => new Error('Failed update')));
        await facade.addAllAsync(items(more));
        expect(facade.addedAmount(0)).toBe(riceAmount * portions);
        await facade.addAllAsync(items(more));
        expect(api.update).toHaveBeenLastCalledWith(list.id, {
            expectedRevision: list.revision,
            items: [
                expect.objectContaining({ name: 'Rice', amount: riceAmount }),
                expect.objectContaining({ name: 'Sauce', note: '1 servings' }),
            ],
        });
        expect(facade.addedAmount(0)).toBe(riceAmount * more);
        await facade.addAllAsync(items(portions));
        await facade.addAllAsync(items(more));
        expect(api.update).toHaveBeenCalledTimes(2);
    });

    it('sends full amounts to a new destination and restores the old amounts on returning to the original list', async () => {
        await facade.addAllAsync(items(1));
        const weekend = { ...list, id: entityId<'shopping-list'>('weekend'), name: 'Weekend' };
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(weekend) });
        api.getById.mockReturnValueOnce(of(weekend));
        api.update.mockReturnValueOnce(of(weekend));
        await facade.addAllAsync(items(portions));
        expect(api.update).toHaveBeenLastCalledWith(weekend.id, {
            expectedRevision: weekend.revision,
            items: items(portions).map(({ item }, index) => ({ ...item, sortOrder: index + 1 })),
        });
        const picker = requiredItem(dialogs.open.mock.calls, 1)[1] as { data: ShoppingListPickerData };
        expect(picker.data.countForList?.(list.id)).toBe(2);
        expect(picker.data.countForList?.(weekend.id)).toBe(items(portions).length);
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(list) });
        await facade.chooseAsync();
        expect(facade.addedAmount(0)).toBe(riceAmount);
        facade.setScope('recipe-2', 'Rice');
        expect(facade.addedAmount(0)).toBeUndefined();
    });
});

describe('recipe shopping conditional append', () => {
    it.each([HttpStatusCode.Conflict, HttpStatusCode.TooManyRequests])(
        'does not mark a failed append (%s) as added and rebuilds the merge from a fresh detail on explicit retry',
        async status => {
            dialogs.open.mockReturnValue({ afterClosed: () => of({ id: list.id, name: list.name }) });
            api.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status })));
            await facade.addAsync(0, { name: 'Rice' });
            expect(facade.isAdded(0)).toBe(false);
            expect(api.update).toHaveBeenCalledExactlyOnceWith(list.id, {
                expectedRevision: list.revision,
                items: [{ name: 'Rice', sortOrder: 1 }],
            });
            const fresh = {
                ...list,
                revision: 'b'.repeat(REVISION_LENGTH),
                items: [{ id: 'new-server-item', shoppingListId: list.id, name: 'Milk', isChecked: true, sortOrder: 1 }],
            };
            api.getById.mockReturnValueOnce(of(fresh));
            api.update.mockReturnValueOnce(of({ ...fresh, revision: 'c'.repeat(REVISION_LENGTH) }));
            await facade.addAsync(0, { name: 'Rice' });
            expect(api.getById).toHaveBeenCalledTimes(2);
            expect(api.update).toHaveBeenLastCalledWith(list.id, {
                expectedRevision: fresh.revision,
                items: [expect.objectContaining({ id: 'new-server-item', name: 'Milk', isChecked: true }), { name: 'Rice', sortOrder: 2 }],
            });
            expect(facade.isAdded(0)).toBe(true);
        },
    );
});

describe('recipe shopping target state', () => {
    it('preserves existing items, IDs and checked state when selecting an existing list', async () => {
        dialogs.open.mockReturnValue({ afterClosed: () => of({ id: 'list-1', name: 'Soup' }) });
        api.getById.mockReturnValue(
            of({
                ...list,
                items: [{ id: 'existing', shoppingListId: 'list-1', name: 'Milk', isChecked: true, sortOrder: 1, note: 'Keep' }],
            }),
        );
        await facade.addAsync(0, { name: 'Rice' });
        expect(api.create).not.toHaveBeenCalled();
        expect(api.update).toHaveBeenCalledWith('list-1', {
            expectedRevision: list.revision,
            items: [
                expect.objectContaining({ id: 'existing', name: 'Milk', isChecked: true, note: 'Keep' }),
                { name: 'Rice', sortOrder: 2 },
            ],
        });
    });
    it('cancels selection without creating an empty list', async () => {
        dialogs.open.mockReturnValue({ afterClosed: () => of(undefined) });
        await facade.addAsync(0, { name: 'Rice' });
        expect(api.create).not.toHaveBeenCalled();
        expect(api.update).not.toHaveBeenCalled();
    });
    it('does not mark a failed addition as added and permits retry', async () => {
        api.create.mockReturnValueOnce(throwError(() => new Error('offline')));
        await facade.addAsync(0, { name: 'Rice' });
        expect(facade.isAdded(0)).toBe(false);
        expect(facade.message()).toBe('PUBLIC_RECIPES.SHOPPING_ERROR');
        await facade.addAsync(0, { name: 'Rice' });
        expect(facade.isAdded(0)).toBe(true);
    });
    it('does not fetch or write lists when a guest cancels sign-in', async () => {
        authenticated.set(false);
        TestBed.tick();
        authDialog.openAsync.mockResolvedValue(null);
        await facade.addAsync(0, { name: 'Rice' });
        expect(api.getSelectionPage).not.toHaveBeenCalled();
        expect(api.create).not.toHaveBeenCalled();
    });
    it('ignores double clicks while selecting and ignores selection after navigating away', async () => {
        const selection = new Subject<ShoppingListTarget | undefined>();
        const close = vi.fn();
        dialogs.open.mockReturnValue({ afterClosed: () => selection, close });
        const pending = facade.addAsync(0, { name: 'Rice' });
        await vi.waitFor(() => {
            expect(dialogs.open).toHaveBeenCalledTimes(1);
        });
        await facade.addAsync(1, { name: 'Salt' });
        facade.setScope('recipe-2', 'Salad');
        expect(close).toHaveBeenCalledExactlyOnceWith();
        selection.next({ id: null, name: 'Soup' });
        await pending;
        expect(api.create).not.toHaveBeenCalled();
        expect(facade.target()).toBeNull();
    });
    it('clears selected list and added state on logout', async () => {
        await facade.addAsync(0, { name: 'Rice' });
        authenticated.set(false);
        TestBed.tick();
        expect(facade.target()).toBeNull();
        expect(facade.isAdded(0)).toBe(false);
    });
});

describe('shopping list selection and request lifetime', () => {
    it('chooses an existing destination without writing items and can retry a failed lookup', async () => {
        api.getSelectionPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        await facade.chooseAsync();
        expect(facade.message()).toBe('PUBLIC_RECIPES.SHOPPING_ERROR');
        expect(facade.busy()).toBe(false);

        dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: list.id, name: list.name }) });
        await facade.chooseAsync();
        expect(facade.target()).toEqual({ id: list.id, name: list.name });
        expect(facade.message()).toBeNull();
        expect(api.create).not.toHaveBeenCalled();
        expect(api.update).not.toHaveBeenCalled();
    });

    it('retains an in-progress destination lookup when the current recipe title refreshes', async () => {
        const response = new Subject<ShoppingListSummary[]>();
        api.getSelectionPage.mockReturnValueOnce(response);
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: list.id, name: list.name }) });
        const choosing = facade.chooseAsync();
        await vi.waitFor(() => {
            expect(response.observed).toBe(true);
        });

        facade.setScope('recipe-1', 'Winter soup');
        response.next([]);
        response.complete();
        await choosing;

        const options = requiredItem(dialogs.open.mock.calls, 0)[1] as { data: ShoppingListPickerData };
        expect(options.data.name).toBe('Winter soup');
        expect(facade.target()).toEqual({ id: list.id, name: list.name });
        expect(facade.busy()).toBe(false);
    });

    it.each(['navigation', 'logout'])('keeps stale save errors out of the current view after %s', async transition => {
        const response = new Subject<ShoppingList>();
        api.create.mockReturnValueOnce(response);
        const pending = facade.addAsync(0, { name: 'Rice' });
        await vi.waitFor(() => {
            expect(api.create).toHaveBeenCalledOnce();
        });

        if (transition === 'navigation') {
            facade.setScope('recipe-2', 'Salad');
        } else {
            authenticated.set(false);
            TestBed.tick();
        }
        response.error(new Error('offline'));
        await pending;

        expect(facade.message()).toBeNull();
        expect(facade.target()).toBeNull();
        expect(facade.isAdded(0)).toBe(false);
        expect(facade.busy()).toBe(false);
    });
});

describe('shopping list add recovery', () => {
    it('keeps the chosen destination after a temporary read failure', async () => {
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: list.id, name: list.name }) });
        api.getById.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable })));
        await facade.addAsync(0, { name: 'Rice' });
        expect(facade.message()).toBe('PUBLIC_RECIPES.SHOPPING_ERROR');
        expect(facade.target()?.id).toBe(list.id);
        expect(api.update).not.toHaveBeenCalled();
        await facade.addAsync(0, { name: 'Rice' });
        expect(api.update).toHaveBeenCalledOnce();
        expect(dialogs.open).toHaveBeenCalledOnce();
    });

    it('waits for the sign-in dialog to finish before creating a destination', async () => {
        authenticated.set(false);
        TestBed.tick();
        const closed = new Subject<void>();
        authDialog.openAsync.mockResolvedValueOnce({ afterClosed: () => closed });
        const adding = facade.addAsync(0, { name: 'Rice' });
        await vi.waitFor(() => {
            expect(closed.observed).toBe(true);
        });
        expect(authDialog.openAsync).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mode: 'login' }));
        expect(api.getSelectionPage).not.toHaveBeenCalled();
        expect(api.create).not.toHaveBeenCalled();

        authenticated.set(true);
        TestBed.tick();
        closed.next();
        closed.complete();
        await adding;

        expect(api.getSelectionPage).toHaveBeenCalledOnce();
        expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: list.name, items: [{ name: 'Rice', sortOrder: 1 }] });
        expect(facade.isAdded(0)).toBe(true);
    });

    it.each(['empty response', 'missing list'])(
        'clears an unavailable destination after %s without losing the ingredient',
        async result => {
            const replaced = { ...list, id: entityId<'shopping-list'>('replacement'), name: 'Market' };
            const ingredient = { name: 'Rice', note: 'Long grain' };
            dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: list.id, name: list.name }) });
            api.getById.mockReturnValueOnce(
                result === 'empty response' ? of(null) : throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound })),
            );
            await facade.addAsync(0, ingredient);

            expect(api.getById).toHaveBeenCalledExactlyOnceWith(list.id);
            expect(api.update).not.toHaveBeenCalled();
            expect(facade.target()).toBeNull();
            expect(facade.isAdded(0)).toBe(false);
            expect(facade.message()).toBe('PUBLIC_RECIPES.SHOPPING_ERROR');

            dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: null, name: replaced.name }) });
            api.create.mockReturnValueOnce(of(replaced));
            await facade.addAsync(0, ingredient);

            expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: replaced.name, items: [{ ...ingredient, sortOrder: 1 }] });
            expect(facade.target()).toEqual({ id: replaced.id, name: replaced.name });
            expect(facade.isAdded(0)).toBe(true);
            expect(facade.message()).toBe('PUBLIC_RECIPES.SHOPPING_SUCCESS');
        },
    );

    it('keeps a delayed destination lookup error off a newly opened recipe', async () => {
        const pending = new Subject<ShoppingListSummary[]>();
        api.getSelectionPage.mockReturnValueOnce(pending);
        const selecting = facade.chooseAsync();
        await vi.waitFor(() => {
            expect(pending.observed).toBe(true);
        });
        facade.setScope('recipe-2', 'Salad');
        pending.error(new Error('old recipient lookup failed'));
        await selecting;

        expect(facade.message()).toBeNull();
        expect(facade.target()).toBeNull();
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(facade.busy()).toBe(false);
    });
});

describe('shopping list writes across recipe changes', () => {
    it('does not append to the selected list if the recipe changes during the destination read', async () => {
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: list.id, name: list.name }) });
        await facade.chooseAsync();
        const reading = new Subject<ShoppingList>();
        api.getById.mockReturnValueOnce(reading);
        const adding = facade.addAsync(0, { name: 'Rice' });
        await vi.waitFor(() => {
            expect(reading.observed).toBe(true);
        });

        reading.next(list);
        reading.complete();
        facade.setScope('recipe-2', 'Salad');
        await adding;

        expect(reading.observed).toBe(false);
        expect(api.update).not.toHaveBeenCalled();
        expect(facade.target()).toBeNull();
        expect(facade.isAdded(0)).toBe(false);
        expect(facade.message()).toBeNull();
    });

    it('does not open the picker if the recipe changes while its dialog is loading', async () => {
        let release = (): void => {};
        const loading = new Promise<void>(resolve => {
            release = resolve;
        });
        const loadPicker = vi.fn(async () => {
            await loading;
            return import('../dialogs/shopping-list-picker/shopping-list-picker');
        });
        const scope = createEnvironmentInjector(
            [ShoppingListAddFacade, { provide: SHOPPING_LIST_PICKER_LOADER, useValue: loadPicker }],
            TestBed.inject(EnvironmentInjector),
        );
        onTestFinished(() => {
            scope.destroy();
        });
        const shopping = scope.get(ShoppingListAddFacade);
        shopping.setScope('recipe-1', 'Soup');
        const choosing = shopping.chooseAsync();
        try {
            await vi.waitFor(() => {
                expect(loadPicker).toHaveBeenCalledOnce();
            });
            shopping.setScope('recipe-2', 'Salad');
        } finally {
            release();
            await choosing;
        }

        expect(dialogs.open).not.toHaveBeenCalled();
        expect(shopping.target()).toBeNull();
        expect(shopping.busy()).toBe(false);
    });
});

describe('shopping list additions across recipe changes', () => {
    it.each(['choose a list', 'add an ingredient'])('does not resume an obsolete request to %s after signing in', async action => {
        authenticated.set(false);
        TestBed.tick();
        const closed = new Subject<void>();
        authDialog.openAsync.mockResolvedValueOnce({ afterClosed: () => closed });
        const pending = action === 'choose a list' ? facade.chooseAsync() : facade.addAsync(0, { name: 'Rice' });
        await vi.waitFor(() => {
            expect(closed.observed).toBe(true);
        });

        facade.setScope('recipe-2', 'Salad');
        authenticated.set(true);
        TestBed.tick();
        closed.next();
        closed.complete();
        await pending;

        expect(api.getSelectionPage).not.toHaveBeenCalled();
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(api.create).not.toHaveBeenCalled();
        expect(facade.target()).toBeNull();
        expect(facade.message()).toBeNull();
        expect(facade.busy()).toBe(false);

        const saladList = { ...list, name: 'Salad' };
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of({ id: null, name: saladList.name }) });
        api.create.mockReturnValueOnce(of(saladList));
        await facade.addAsync(0, { name: 'Lettuce' });

        expect(dialogs.open).toHaveBeenCalledOnce();
        const options = requiredItem(dialogs.open.mock.calls, 0)[1] as { data: ShoppingListPickerData };
        expect(options.data).toMatchObject({ name: 'Salad', item: { name: 'Lettuce' } });
        expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Salad', items: [{ name: 'Lettuce', sortOrder: 1 }] });
        expect(facade.isAdded(0)).toBe(true);
    });

    it('coalesces repeated list selection and suppresses a finished lookup after the recipe changes', async () => {
        const response = new Subject<ShoppingListSummary[]>();
        api.getSelectionPage.mockReturnValueOnce(response);
        const choosing = facade.chooseAsync();
        await vi.waitFor(() => {
            expect(response.observed).toBe(true);
        });
        await facade.chooseAsync();
        expect(api.getSelectionPage).toHaveBeenCalledOnce();

        response.next([]);
        response.complete();
        facade.setScope('recipe-2', 'Salad');
        await choosing;

        expect(dialogs.open).not.toHaveBeenCalled();
        expect(facade.target()).toBeNull();
        expect(facade.busy()).toBe(false);
    });

    it('keeps a successful save for the previous recipe out of the next recipe’s ingredient state', async () => {
        const response = new Subject<ShoppingList>();
        api.create.mockReturnValueOnce(response);
        const adding = facade.addAsync(0, { name: 'Rice' });
        await vi.waitFor(() => {
            expect(api.create).toHaveBeenCalledExactlyOnceWith({ name: 'Soup', items: [{ name: 'Rice', sortOrder: 1 }] });
        });

        facade.setScope('recipe-2', 'Salad');
        response.next(list);
        response.complete();
        await adding;

        expect(facade.target()).toBeNull();
        expect(facade.isAdded(0)).toBe(false);
        expect(facade.message()).toBeNull();
        expect(facade.busy()).toBe(false);
    });
});

describe('Recipe ingredient additions at the shopping quantity limit', () => {
    it.each([
        { incomingAmount: 100, savedAmount: 1_000_000, separateAmount: null },
        { incomingAmount: 200, savedAmount: 999_900, separateAmount: 200 },
    ])('adds $incomingAmount grams without changing the linked to-taste row', async ({ incomingAmount, savedAmount, separateAmount }) => {
        const productId = entityId<'product'>('sea-salt');
        const toTaste = {
            id: entityId<'shopping-list-item'>('salt-to-taste'),
            shoppingListId: list.id,
            productId,
            name: 'Sea salt',
            note: 'to taste',
            amount: null,
            unit: 'G',
            sortOrder: 1,
            isChecked: false,
        };
        const measured = {
            ...toTaste,
            id: entityId<'shopping-list-item'>('salt-measured'),
            note: null,
            amount: 999_900,
            sortOrder: 2,
        };
        const ingredient = { productId, name: 'Sea salt', amount: incomingAmount, unit: 'G', isChecked: false };
        const target: ShoppingListTarget = { id: list.id, name: list.name };
        dialogs.open.mockReturnValueOnce({ afterClosed: () => of(target) });
        api.getById.mockReturnValueOnce(of({ ...list, items: [toTaste, measured] }));

        await facade.addAsync(0, ingredient);

        const quantities = [
            expect.objectContaining({ id: toTaste.id, productId, amount: null, note: 'to taste', sortOrder: 1 }),
            expect.objectContaining({ id: measured.id, productId, amount: savedAmount, note: null, sortOrder: 2 }),
        ];
        if (separateAmount !== null) {
            quantities.push(expect.objectContaining({ productId, amount: separateAmount, sortOrder: 3 }));
        }
        expect(api.update).toHaveBeenCalledExactlyOnceWith(list.id, { expectedRevision: list.revision, items: quantities });
        expect(facade.isAdded(0)).toBe(true);
    });
});
