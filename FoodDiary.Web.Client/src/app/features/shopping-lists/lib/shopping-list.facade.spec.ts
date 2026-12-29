import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { NEVER, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../../testing/async-testing';
import { requiredItem } from '../../../../testing/required-item';
import { MeasurementUnit } from '../../../shared/models/product.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type { ShoppingList, ShoppingListOverview, ShoppingListSummary } from '../../../shared/models/shopping-list.data';
import { ShoppingListService } from '../api/shopping-list.service';
import { ShoppingListFacade } from './shopping-list.facade';

const AUTOSAVE_DEBOUNCE_MS = 500;
const REVISION_LENGTH = 64;

type ShoppingListServiceMock = {
    create: ReturnType<typeof vi.fn>;
    deleteById: ReturnType<typeof vi.fn>;
    getOverview: ReturnType<typeof vi.fn>;
    getPage: ReturnType<typeof vi.fn>;
    getById: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
};

type ShoppingListFacadeContext = {
    facade: ShoppingListFacade;
    list: ShoppingList;
    shoppingListService: ShoppingListServiceMock;
    toastService: { error: ReturnType<typeof vi.fn>; open: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> };
};

afterEach(() => {
    vi.useRealTimers();
});

describe('ShoppingListFacade navigation and consolidation', () => {
    it('uses summary counts without loading every list', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        shoppingListService.getOverview.mockReturnValueOnce(
            of(
                makeOverview([
                    { id: entityId<'shopping-list'>('list-1'), name: 'Main', createdAt: utcInstant(''), itemsCount: 0, remainingCount: 0 },
                    { id: entityId<'shopping-list'>('list-2'), name: 'Other', createdAt: utcInstant(''), itemsCount: 1, remainingCount: 0 },
                ]),
            ),
        );
        facade.initialize();
        TestBed.tick();
        expect(facade.navigationLists()[1]).toMatchObject({ remainingCount: 0, completed: true });
        expect(shoppingListService.getById).not.toHaveBeenCalled();
    });
    it('distinguishes empty, pending and complete lists immediately', () => {
        const { facade } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        expect(facade.navigationLists()[0]).toMatchObject({ remainingCount: 0, completed: false });
        addMilk(facade);
        expect(facade.navigationLists()[0]).toMatchObject({ remainingCount: 1, completed: false });
        facade.toggleItemChecked(requiredItem(facade.items(), 0).id, true);
        expect(facade.navigationLists()[0]).toMatchObject({ remainingCount: 0, completed: true });
        facade.toggleItemChecked(requiredItem(facade.items(), 0).id, false);
        expect(requiredItem(facade.navigationLists(), 0).remainingCount).toBe(1);
    });
    it('rejects a stale merge preview without overwriting newer edits', () => {
        const { facade } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const expected = facade.items();
        addMilk(facade);
        expect(facade.applyConsolidation(entityId<'shopping-list'>('list-1'), expected, [])).toBe(false);
        expect(facade.items()).toHaveLength(1);
        expect(facade.applyConsolidation(entityId<'shopping-list'>('list-1'), facade.items(), [])).toBe(true);
        expect(facade.items()).toHaveLength(0);
    });
});

describe('ShoppingListFacade repeat purchases', () => {
    const milk = {
        id: entityId<'shopping-list-item'>('milk'),
        shoppingListId: entityId<'shopping-list'>('list-1'),
        productId: entityId<'product'>('product-1'),
        name: 'Milk',
        amount: 1.5,
        unit: MeasurementUnit.ML,
        category: 'Dairy',
        aisle: 'Chilled',
        note: 'Whole milk',
        isChecked: true,
        checkedOnUtc: utcInstant('2026-01-01T01:00:00Z'),
        sortOrder: 1,
    };

    it('refuses to repeat an empty, incomplete, stale or conflicted list', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        facade.repeatPurchases(list.id);
        facade.items.set([{ ...milk, isChecked: false }]);
        facade.repeatPurchases(list.id);
        facade.items.set([milk]);
        facade.repeatPurchases(entityId<'shopping-list'>('other'));
        facade.conflictListId.set(list.id);
        facade.repeatPurchases(list.id);
        expect(shoppingListService.create).not.toHaveBeenCalled();
    });

    it('preserves product details, ignores a double click and leaves the source intact on failure', () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const creating = new Subject<ShoppingList>();
        shoppingListService.create.mockReturnValueOnce(creating);
        facade.initialize();
        TestBed.tick();
        facade.items.set([milk]);
        facade.repeatPurchases(list.id);
        facade.repeatPurchases(list.id);
        const { shoppingListId, ...details } = milk;
        expect(shoppingListService.create).toHaveBeenCalledExactlyOnceWith({
            name: 'Main list (2)',
            allowUnlinkedProducts: true,
            items: [{ ...details, id: null, isChecked: false, checkedOnUtc: null }],
        });
        creating.error(new Error('Offline'));
        expect(toastService.error).toHaveBeenCalledWith('SHOPPING_LIST.CREATE_ERROR');
        expect(facade.list()?.id).toBe(shoppingListId);
        expect(facade.items()).toEqual([milk]);
        expect(facade.isLoading()).toBe(false);
        expect(facade.isCreating()).toBe(false);
        expect(shoppingListService.update).not.toHaveBeenCalled();
        expect(toastService.info).not.toHaveBeenCalled();
    });

    it.each([true, false])('reports only products actually unlinked during repeat (available %s)', available => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const copyId = entityId<'shopping-list'>('copy');
        const copiedMilk = {
            ...milk,
            shoppingListId: copyId,
            productId: available ? milk.productId : null,
            isChecked: false,
            checkedOnUtc: null,
        };
        shoppingListService.create.mockReturnValueOnce(of({ ...list, id: copyId, items: [copiedMilk] }));
        facade.initialize();
        TestBed.tick();
        facade.items.set([milk]);
        facade.repeatPurchases(list.id);
        expect(facade.items()).toEqual([copiedMilk]);
        expect(toastService.info.mock.calls).toEqual(available ? [] : [['SHOPPING_LIST.REPEAT_UNLINKED']]);
        expect(shoppingListService.create).toHaveBeenCalledOnce();
        expect(shoppingListService.update).not.toHaveBeenCalled();
    });
});

describe('ShoppingListFacade loading and selection', () => {
    it('refreshes a known list name and totals from its detail response without moving it in the directory', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const id = entityId<'shopping-list'>('travel');
        const other = { id, name: 'Travel', createdAt: list.createdAt, itemsCount: 1, remainingCount: 1 };
        const overview = makeOverview([{ id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: 0 }, other]);
        shoppingListService.getOverview.mockReturnValueOnce(of({ ...overview, selectedList: list }));
        shoppingListService.getById.mockReturnValueOnce(of({ ...list, id, name: 'Weekend trip' }));
        facade.initialize();
        TestBed.tick();
        facade.selectList(id);
        TestBed.tick();
        const updated = { ...other, name: 'Weekend trip', itemsCount: 0, remainingCount: 0 };
        expect(facade.lists()[1]).toMatchObject(updated);
        expect(facade.navigationLists()[1]).toMatchObject(updated);
        expect(facade.initialPage()?.items[1]).toMatchObject(updated);
    });

    it('does not duplicate an in-flight detail request', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.getById.mockReturnValue(new Subject<ShoppingList>());
        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        expect(shoppingListService.getById).toHaveBeenCalledExactlyOnceWith('list-2');
    });
    it('should load lists and current list on initialize', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();

        facade.initialize();
        TestBed.tick();

        expect(shoppingListService.getOverview).toHaveBeenCalledTimes(1);
        expect(shoppingListService.getPage).not.toHaveBeenCalled();
        facade.selectList(entityId<'shopping-list'>('list-1'));
        TestBed.tick();
        expect(shoppingListService.getById).not.toHaveBeenCalled();
        expect(facade.list()?.id).toBe('list-1');
        expect(facade.selectedListId()).toBe('list-1');
    });
});

describe('ShoppingListFacade linked lists', () => {
    it('keeps the editor empty until the requested list arrives and drops an obsolete link', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const first = new Subject<ShoppingList>();
        const second = new Subject<ShoppingList>();
        const staleId = entityId<'shopping-list'>('older-plan');
        const currentId = entityId<'shopping-list'>('current-plan');
        shoppingListService.getById.mockReturnValueOnce(first).mockReturnValueOnce(second);

        facade.initialize(staleId);
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.list()).toBeNull();
        facade.initialize(currentId);
        TestBed.tick();
        expect(first.observed).toBe(false);
        expect(second.observed).toBe(true);
        second.next({ ...list, id: currentId });
        second.complete();
        TestBed.tick();
        expect(facade.isLoading()).toBe(false);
        expect(facade.selectedListId()).toBe(currentId);
        expect(facade.lists().map(summary => summary.id)).toEqual([currentId, list.id]);
    });

    it('retries a linked overview with the original list ID', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const id = entityId<'shopping-list'>('from-plan');
        shoppingListService.getOverview.mockReturnValueOnce(throwError(() => new Error('offline')));
        shoppingListService.getById.mockReturnValueOnce(of({ ...list, id }));

        facade.initialize(id);
        TestBed.tick();
        expect(facade.overviewLoadError()).toBe(true);
        facade.initialize();
        TestBed.tick();
        expect(shoppingListService.getById).toHaveBeenCalledExactlyOnceWith(id);
        expect(facade.selectedListId()).toBe(id);
    });

    it.each(['unexpected list', 'offline'] as const)('does not accept a fallback list for a failed link (%s)', reason => {
        const { facade, shoppingListService, list } = setupShoppingListFacade();
        const id = entityId<'shopping-list'>('missing-plan-list');
        shoppingListService.getById.mockReturnValueOnce(reason === 'offline' ? throwError(() => new Error(reason)) : of(list));
        facade.initialize(id);
        TestBed.tick();

        expect(facade.list()).toBeNull();
        expect(facade.selectedListId()).toBeNull();
        expect(facade.overviewLoadError()).toBe(true);
        expect(facade.isLoading()).toBe(false);
        expect(facade.items()).toEqual([]);
    });

    it('cancels a slow linked request when navigating back to the already selected list', () => {
        const { facade, shoppingListService, list } = setupShoppingListFacade();
        const pending = new Subject<ShoppingList>();
        const id = entityId<'shopping-list'>('plan-list');
        shoppingListService.getById.mockReturnValueOnce(pending);
        facade.initialize(list.id);
        TestBed.tick();
        facade.selectList(id, true);
        TestBed.tick();
        expect(pending.observed).toBe(true);
        facade.selectList(list.id, true);
        pending.next({ ...list, id });
        TestBed.tick();
        expect(pending.observed).toBe(false);
        expect(facade.isLoading()).toBe(false);
        expect(facade.selectedListId()).toBe(list.id);
    });
});

describe('ShoppingListFacade empty selections', () => {
    it('should expose empty state when no lists exist', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        shoppingListService.getOverview.mockReturnValueOnce(of(makeOverview([])));

        facade.initialize();
        TestBed.tick();

        expect(shoppingListService.create).not.toHaveBeenCalled();
        expect(facade.lists()).toEqual([]);
        expect(facade.list()).toBeNull();
        expect(facade.items()).toEqual([]);
        expect(facade.selectedListId()).toBeNull();
    });

    it('should ignore empty and already selected list selections', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.getById.mockClear();

        facade.selectList(entityId<'shopping-list'>(''));
        TestBed.tick();
        facade.selectList(entityId<'shopping-list'>('list-1'));
        TestBed.tick();

        expect(shoppingListService.getById).not.toHaveBeenCalled();
    });
});

describe('ShoppingListFacade competing selections', () => {
    it('ignores an old success after the newest selected list has loaded', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const older = new Subject<ShoppingList>();
        const newer = new Subject<ShoppingList>();
        shoppingListService.getById.mockReturnValueOnce(older).mockReturnValueOnce(newer);
        facade.initialize();
        TestBed.tick();

        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        facade.selectList(entityId<'shopping-list'>('list-3'));
        TestBed.tick();
        newer.next({ ...list, id: entityId<'shopping-list'>('list-3'), name: 'Newest' });
        older.next({ ...list, id: entityId<'shopping-list'>('list-2'), name: 'Older' });

        expect(facade.selectedListId()).toBe('list-3');
        expect(facade.list()?.name).toBe('Newest');
        expect(facade.isLoading()).toBe(false);
    });

    it('does not end the newest loading state or clear its deduplication after an old error', () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const older = new Subject<ShoppingList>();
        const newer = new Subject<ShoppingList>();
        shoppingListService.getById.mockReturnValueOnce(older).mockReturnValueOnce(newer);
        facade.initialize();
        TestBed.tick();

        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        facade.selectList(entityId<'shopping-list'>('list-3'));
        TestBed.tick();
        older.error(new Error('old request offline'));
        facade.selectList(entityId<'shopping-list'>('list-3'));
        TestBed.tick();

        expect(facade.isLoading()).toBe(true);
        expect(shoppingListService.getById).toHaveBeenCalledTimes(2);
        expect(toastService.error).not.toHaveBeenCalled();
        newer.next({ ...list, id: entityId<'shopping-list'>('list-3') });
        expect(facade.isLoading()).toBe(false);
        expect(facade.selectedListId()).toBe('list-3');
    });

    it('does not show an old error after the newest selected list has loaded', () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const older = new Subject<ShoppingList>();
        const newer = new Subject<ShoppingList>();
        shoppingListService.getById.mockReturnValueOnce(older).mockReturnValueOnce(newer);
        facade.initialize();
        TestBed.tick();

        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        facade.selectList(entityId<'shopping-list'>('list-3'));
        TestBed.tick();
        newer.next({ ...list, id: entityId<'shopping-list'>('list-3') });
        older.error(new Error('old request offline'));

        expect(facade.selectedListId()).toBe('list-3');
        expect(toastService.error).not.toHaveBeenCalled();
        expect(facade.isLoading()).toBe(false);
    });
});

describe('ShoppingListFacade restoring list availability', () => {
    it('releases loading after a failed overview and retries it without overlapping requests', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const pending = new Subject<ShoppingListOverview>();
        shoppingListService.getOverview.mockReturnValueOnce(pending);
        facade.initialize();
        TestBed.tick();
        expect(facade.isLoading()).toBe(true);
        expect(facade.list()).toBeNull();
        facade.initialize();
        TestBed.tick();
        expect(shoppingListService.getOverview).toHaveBeenCalledOnce();

        pending.error(new Error('offline'));
        expect(facade.isLoading()).toBe(false);
        expect(facade.list()).toBeNull();
        expect(facade.overviewLoadError()).toBe(true);

        facade.initialize();
        TestBed.tick();
        expect(shoppingListService.getOverview).toHaveBeenCalledTimes(2);
        expect(facade.isLoading()).toBe(false);
        expect(facade.list()).toEqual(list);
        expect(facade.selectedListId()).toBe(list.id);
        expect(facade.overviewLoadError()).toBe(false);
    });

    it.each(['success', 'offline'] as const)('saves active-list edits after an inactive list deletion (%s)', outcome => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const inactiveId = entityId<'shopping-list'>('inactive-list');
        const active = { id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: list.items.length };
        const inactive = { id: inactiveId, name: 'Weekend', createdAt: list.createdAt, itemsCount: 0 };
        const overview: ShoppingListOverview = { selectedList: list, lists: { items: [active, inactive], hasMore: false, nextPage: null } };
        shoppingListService.getOverview.mockReturnValueOnce(of(overview));
        const removal = new Subject<void>();
        const directory = new Subject<ShoppingListSummary[]>();
        const saved = new Subject<ShoppingList>();
        shoppingListService.deleteById.mockReturnValueOnce(removal);
        shoppingListService.getPage.mockReturnValueOnce(directory);
        shoppingListService.update.mockReturnValueOnce(saved);
        facade.initialize();
        TestBed.tick();

        facade.deleteListById(inactiveId);
        TestBed.tick();
        expect(facade.lists().map(item => item.id)).toEqual([list.id]);
        expect(facade.isSaving()).toBe(true);
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).not.toHaveBeenCalled();

        if (outcome === 'success') {
            removal.next();
            removal.complete();
            expect(facade.isLoading()).toBe(true);
            vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
            expect(shoppingListService.update).not.toHaveBeenCalled();
            directory.next([active]);
            directory.complete();
            expect(facade.lists().map(item => item.id)).toEqual([list.id]);
            expect(shoppingListService.getPage).toHaveBeenCalledOnce();
            expect(toastService.error).not.toHaveBeenCalled();
        } else {
            removal.error(new Error('offline'));
            expect(facade.lists().map(item => item.id)).toEqual([list.id, inactiveId]);
            expect(shoppingListService.getPage).not.toHaveBeenCalled();
            expect(toastService.error).toHaveBeenCalledExactlyOnceWith('SHOPPING_LIST.DELETE_ERROR');
        }

        expect(shoppingListService.deleteById).toHaveBeenCalledExactlyOnceWith(inactiveId);
        expect(facade.isLoading()).toBe(false);
        expect(facade.selectedListId()).toBe(list.id);
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(list.id, {
            expectedRevision: list.revision,
            items: [expect.objectContaining({ name: 'Milk' })],
        });
        saved.next({ ...list, items: facade.items() });
        saved.complete();
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.hasUnsavedChanges()).toBe(false);
    });
});

describe('ShoppingListFacade selection during a directory refresh', () => {
    it('saves the active draft before opening a list chosen during a directory refresh', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const inactive = { id: entityId<'shopping-list'>('inactive'), name: 'Old list', createdAt: list.createdAt, itemsCount: 0 };
        const travel = { ...list, id: entityId<'shopping-list'>('travel'), name: 'Travel' };
        const active = { id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: list.items.length };
        const destination = { id: travel.id, name: travel.name, createdAt: travel.createdAt, itemsCount: travel.items.length };
        const overview: ShoppingListOverview = {
            selectedList: list,
            lists: { items: [active, inactive, destination], hasMore: false, nextPage: null },
        };
        const directory = new Subject<ShoppingListSummary[]>();
        const removing = new Subject<void>();
        const saving = new Subject<ShoppingList>();
        shoppingListService.getOverview.mockReturnValueOnce(of(overview));
        shoppingListService.deleteById.mockReturnValueOnce(removing);
        shoppingListService.getPage.mockReturnValueOnce(directory);
        shoppingListService.update.mockReturnValueOnce(saving);
        shoppingListService.getById.mockReturnValueOnce(of(travel));
        facade.initialize();
        TestBed.tick();

        facade.deleteListById(inactive.id);
        TestBed.tick();
        addMilk(facade);
        removing.next();
        removing.complete();
        expect(facade.isLoading()).toBe(true);

        facade.selectList(travel.id);
        TestBed.tick();
        expect(facade.hasUnsavedChanges()).toBe(true);
        expect(shoppingListService.update).not.toHaveBeenCalled();
        expect(shoppingListService.getById).not.toHaveBeenCalled();

        directory.next([active, destination]);
        directory.complete();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(list.id, {
            expectedRevision: list.revision,
            items: [expect.objectContaining({ name: 'Milk' })],
        });
        expect(shoppingListService.getById).not.toHaveBeenCalled();

        saving.next({ ...list, items: facade.items() });
        saving.complete();
        TestBed.tick();
        expect(shoppingListService.getById).toHaveBeenCalledExactlyOnceWith(travel.id);
        expect(facade.selectedListId()).toBe(travel.id);
        expect(facade.items()).toEqual(travel.items);
        expect(facade.hasUnsavedChanges()).toBe(false);
    });
});

describe('ShoppingListFacade saves before leaving', () => {
    it('reports unsaved changes during debounce and request, then clears after success', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        facade.initialize();
        TestBed.tick();
        expect(facade.hasUnsavedChanges()).toBe(false);
        addMilk(facade);
        expect(facade.hasUnsavedChanges()).toBe(true);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(facade.hasUnsavedChanges()).toBe(true);
        response.next({ ...list, items: facade.items() });
        expect(facade.hasUnsavedChanges()).toBe(false);
    });

    it('flushes a pending edit and waits for its response before leaving', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        let finished = false;
        const navigation = facade.saveBeforeLeaveAsync().then(result => {
            finished = true;
            return result;
        });
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
        await waitForAsyncTasksAsync();
        expect(finished).toBe(false);
        response.next({ ...list, items: facade.items() });
        expect(await navigation).toBe(true);
    });

    it('prevents leaving when the flushed save fails synchronously', async () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        shoppingListService.update.mockReturnValueOnce(throwError(() => new Error('offline')));
        expect(await facade.saveBeforeLeaveAsync()).toBe(false);
    });
});

describe('ShoppingListFacade saves queued edits before leaving', () => {
    it('saves edits made during an in-flight request before leaving', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const first = new Subject<ShoppingList>();
        const second = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(first).mockReturnValueOnce(second);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        facade.toggleItemChecked(requiredItem(facade.items(), 0).id, true);
        const navigation = facade.saveBeforeLeaveAsync();
        first.next({
            ...list,
            items: [{ ...requiredItem(facade.items(), 0), id: entityId<'shopping-list-item'>('saved-item'), isChecked: false }],
        });
        await waitForAsyncTasksAsync();
        expect(shoppingListService.update).toHaveBeenCalledTimes(2);
        second.next({ ...list, items: facade.items() });
        expect(await navigation).toBe(true);
    });

    it('lets simultaneous leave checks share the same pending save', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        const draft = requiredItem(facade.items(), 0);

        const firstCheck = facade.saveBeforeLeaveAsync();
        const secondCheck = facade.saveBeforeLeaveAsync();
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(
            list.id,
            expect.objectContaining({ expectedRevision: list.revision, items: [expect.objectContaining({ name: draft.name })] }),
        );

        const saved = { ...draft, id: entityId<'shopping-list-item'>('saved-milk') };
        response.next({ ...list, items: [saved] });
        response.complete();
        await expect(Promise.all([firstCheck, secondCheck])).resolves.toEqual([true, true]);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
        expect(facade.items()).toEqual([saved]);
        expect(facade.hasUnsavedChanges()).toBe(false);
    });
});

describe('ShoppingListFacade item persistence and errors', () => {
    it('preserves edits made during a save and uses the assigned item id in the next request', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        const draft = requiredItem(facade.items(), 0);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledWith('list-1', expect.objectContaining({ expectedRevision: list.revision }));
        facade.toggleItemChecked(draft.id, true);
        response.next({
            ...list,
            revision: 'b'.repeat(REVISION_LENGTH),
            items: [{ ...draft, id: entityId<'shopping-list-item'>('saved-item') }],
        });
        expect(facade.items()[0]).toMatchObject({ id: 'saved-item', clientId: draft.id, isChecked: true });
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(
            'list-1',
            expect.objectContaining({
                expectedRevision: 'b'.repeat(REVISION_LENGTH),
                items: [expect.objectContaining({ id: 'saved-item', isChecked: true })],
            }),
        );
    });

    it('saves pending edits before switching lists', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        expect(shoppingListService.getById).not.toHaveBeenCalledWith('list-2');
        response.next({ ...list, items: facade.items() });
        TestBed.tick();
        expect(shoppingListService.getById).toHaveBeenLastCalledWith('list-2');
    });

    it('keeps unsaved items and cancels pending navigation on save failure', () => {
        const { facade, shoppingListService, toastService } = setupShoppingListFacade();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.hasUnsavedChanges()).toBe(true);
        expect(facade.saveError()).toBe(true);
        expect(shoppingListService.getById).not.toHaveBeenCalledWith('list-2');
        expect(toastService.error).toHaveBeenCalled();
    });
});

describe('ShoppingListFacade failed save recovery', () => {
    it('retries the retained draft and clears the error only after saving it', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new Error('offline')));
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        const draft = facade.items();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);

        facade.retrySave();

        expect(shoppingListService.update).toHaveBeenLastCalledWith(
            'list-1',
            expect.objectContaining({ items: [expect.objectContaining({ name: 'Milk' })] }),
        );
        expect(facade.hasUnsavedChanges()).toBe(true);
        response.next({ ...list, items: draft });
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(facade.saveError()).toBe(false);
        expect(facade.items()).toEqual(draft);
    });

    it('preserves newer edits after failure and does not automatically repeat failed requests or create a new list', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        facade.toggleItemChecked(requiredItem(facade.items(), 0).id, true);
        facade.createNewList('Next list');
        TestBed.tick();
        response.error(new Error('offline'));
        TestBed.tick();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk', isChecked: true })]);
        expect(facade.hasUnsavedChanges()).toBe(true);
        expect(facade.isCreating()).toBe(false);
        expect(shoppingListService.create).not.toHaveBeenCalled();
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
    });
});

describe('ShoppingListFacade immediate failed save recovery', () => {
    it('retains a failed navigation draft without retrying when its original debounce expires', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new Error('offline')));
        addMilk(facade);

        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
        expect(shoppingListService.getById).not.toHaveBeenCalledWith('list-2');
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.saveError()).toBe(true);
        expect(facade.hasUnsavedChanges()).toBe(true);
    });

    it('cancels a pending creation when its immediate prerequisite save fails synchronously', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new Error('offline')));
        addMilk(facade);

        facade.createNewList('Next list');
        TestBed.tick();
        TestBed.tick();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        expect(shoppingListService.create).not.toHaveBeenCalled();
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
        expect(facade.isCreating()).toBe(false);
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.saveError()).toBe(true);
        expect(facade.hasUnsavedChanges()).toBe(true);
    });
});

describe('ShoppingListFacade persistence operations', () => {
    it('should add item and persist after debounce', async () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        await waitForAsyncTasksAsync();

        addMilk(facade);

        expect(facade.items()).toHaveLength(1);

        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
    });

    it('should restore current list when delete fails', async () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        shoppingListService.deleteById.mockReturnValueOnce(throwError(() => new Error('delete failed')));
        facade.initialize();
        TestBed.tick();
        await waitForAsyncTasksAsync();

        facade.deleteListById(list.id);
        TestBed.tick();

        expect(shoppingListService.deleteById).toHaveBeenCalledWith('list-1');
        expect(facade.list()).toEqual(list);
        expect(facade.items()).toEqual([]);
        expect(facade.selectedListId()).toBe('list-1');
        expect(toastService.error).toHaveBeenCalledWith('SHOPPING_LIST.DELETE_ERROR');
    });
});

describe('ShoppingListFacade removing lists and items', () => {
    it('ignores a repeated delete of an inactive list without replacing the current list', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const deletedId = entityId<'shopping-list'>('list-2');
        shoppingListService.getOverview.mockReturnValueOnce(
            of(
                makeOverview([
                    { id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: list.items.length },
                    { id: deletedId, name: 'Weekend', createdAt: utcInstant(''), itemsCount: 0 },
                ]),
            ),
        );
        facade.initialize();
        TestBed.tick();
        await waitForAsyncTasksAsync();

        facade.deleteListById(deletedId);
        TestBed.tick();
        expect(facade.lists().map(entry => entry.id)).toEqual([list.id]);
        facade.deleteListById(deletedId);
        TestBed.tick();

        expect(shoppingListService.deleteById).toHaveBeenCalledExactlyOnceWith(deletedId);
        expect(shoppingListService.getPage).toHaveBeenCalledOnce();
        expect(shoppingListService.getById).not.toHaveBeenCalled();
        expect(facade.list()).toEqual(list);
        expect(facade.selectedListId()).toBe('list-1');
    });

    it('should delete the last selected list and keep empty state', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        shoppingListService.getPage.mockReturnValueOnce(of([]));
        facade.initialize();
        TestBed.tick();
        await waitForAsyncTasksAsync();

        facade.deleteListById(list.id);
        TestBed.tick();
        await waitForAsyncTasksAsync();

        expect(shoppingListService.deleteById).toHaveBeenCalledWith('list-1');
        expect(facade.lists()).toEqual([]);
        expect(facade.list()).toBeNull();
        expect(facade.selectedListId()).toBeNull();
    });

    it('should keep current items and show error when clearing list fails', () => {
        const { facade, shoppingListService, toastService } = setupShoppingListFacade();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new Error('clear failed')));
        facade.initialize();
        TestBed.tick();

        addMilk(facade);
        facade.clearListById(entityId<'shopping-list'>('list-1'));

        expect(shoppingListService.update).toHaveBeenCalledWith('list-1', {
            expectedRevision: 'a'.repeat(REVISION_LENGTH),
            name: 'Main list',
            items: [],
        });
        expect(facade.items()).toHaveLength(1);
        expect(facade.isSaving()).toBe(false);
        expect(toastService.error).toHaveBeenCalledWith('SHOPPING_LIST.CLEAR_ERROR');
    });
});

function setupRemoval(): ShoppingListFacadeContext & {
    toast: FdUiToastRef;
    dismiss: ReturnType<typeof vi.fn>;
    items: ShoppingList['items'];
} {
    const context = setupShoppingListFacade();
    const { list, facade, toastService } = context;
    const dismiss = vi.fn();
    const toast = new FdUiToastRef(dismiss);
    toastService.open.mockReturnValue(toast);
    const items = ['Milk', 'Bread', 'Eggs'].map((name, index) => ({
        id: entityId<'shopping-list-item'>(name),
        shoppingListId: list.id,
        name,
        sortOrder: index + 1,
        isChecked: index === 0,
        sources: [{ id: 'src', sourceType: 'Recipe', recipeId: 'recipe', label: 'Breakfast', amount: 1 }],
    }));
    list.items = items;
    facade.initialize();
    TestBed.tick();
    return { ...context, toast, dismiss, items };
}

describe('ShoppingListFacade undo removal', () => {
    it('groups consecutive removals and restores original positions, sources and purchase state without a write', () => {
        const { facade, shoppingListService, items, toastService, toast } = setupRemoval();
        facade.removeItem(requiredItem(items, 0).id);
        facade.removeItem(requiredItem(items, 1).id);
        expect(toastService.open).toHaveBeenLastCalledWith(
            'SHOPPING_LIST.ITEMS_REMOVED',
            expect.objectContaining({ action: 'SHOPPING_LIST.UNDO_REMOVE' }),
        );
        expect(facade.items()).toHaveLength(1);
        expect(facade.hasUnsavedChanges()).toBe(true);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        toast.notifyAction();
        toast.notifyDismiss(true);
        expect(facade.items()).toEqual(items);
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(shoppingListService.update).not.toHaveBeenCalled();
    });

    it('keeps newer purchases when restoring a deleted row', () => {
        const { facade, list, shoppingListService, items, toast } = setupRemoval();
        facade.removeItem(requiredItem(items, 1).id);
        facade.toggleItemChecked(requiredItem(items, 2).id, true);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).not.toHaveBeenCalled();
        toast.notifyAction();
        toast.notifyDismiss(true);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(
            list.id,
            expect.objectContaining({
                items: [
                    expect.objectContaining({ name: 'Milk' }),
                    expect.objectContaining({ name: 'Bread' }),
                    expect.objectContaining({ name: 'Eggs', isChecked: true }),
                ],
            }),
        );
    });

    it('restores the assigned ID if the new item was removed during its first save', () => {
        const { facade, list, shoppingListService, toast } = setupRemoval();
        const save = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(save);
        addMilk(facade);
        const added = requiredItem(facade.items(), list.items.length);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        facade.removeItem(added.id);
        const id = entityId<'shopping-list-item'>('assigned-milk');
        save.next({ ...list, revision: 'c'.repeat(REVISION_LENGTH), items: [...list.items, { ...added, id }] });
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledOnce();
        toast.notifyAction();
        toast.notifyDismiss(true);
        expect(facade.items().at(-1)).toMatchObject({ id, clientId: added.id });
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update.mock.lastCall).toMatchObject([
            list.id,
            { items: [...list.items.map(item => ({ id: item.id })), { id }] },
        ]);
    });

    it('saves before switching lists and ignores a late undo from the old list', () => {
        const { facade, list, items, shoppingListService, toast, dismiss } = setupRemoval();
        const otherId = entityId<'shopping-list'>('another');
        const save = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(save);
        shoppingListService.getById.mockReturnValueOnce(of({ ...list, id: otherId, items: [] }));
        facade.removeItem(requiredItem(items, 0).id);
        facade.selectList(otherId);
        expect(dismiss).toHaveBeenCalledOnce();
        expect(shoppingListService.getById).not.toHaveBeenCalled();
        save.next({ ...list, items: facade.items() });
        TestBed.tick();
        toast.notifyAction();
        toast.notifyDismiss(true);
        expect(facade.selectedListId()).toBe(otherId);
        expect(facade.items()).toEqual([]);
        expect(shoppingListService.update).toHaveBeenCalledOnce();
    });
});

describe('ShoppingListFacade item editing and deletion', () => {
    it('retains a physical aisle when the category is unchanged, and saves the final edit after removal', () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const toast = new FdUiToastRef(vi.fn());
        toastService.open.mockReturnValue(toast);
        const milk = {
            id: entityId<'shopping-list-item'>('milk'),
            shoppingListId: list.id,
            name: 'Milk',
            category: 'Dairy',
            aisle: 'Refrigerated aisle',
            isChecked: false,
            sortOrder: 1,
        };
        const rice = { ...milk, id: entityId<'shopping-list-item'>('rice'), name: 'Rice', category: 'Pantry', aisle: 'Bulk', sortOrder: 2 };
        const overview = makeOverview([{ id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: 2 }]);
        shoppingListService.getOverview.mockReturnValueOnce(of({ ...overview, selectedList: { ...list, items: [milk, rice] } }));
        facade.initialize();
        TestBed.tick();

        facade.editItem(milk.id, { name: '  Oat milk ', category: 'Dairy', note: ' Unsweetened ', unit: null, amount: 2 });
        expect(facade.items()[0]).toMatchObject({ name: 'Oat milk', aisle: milk.aisle, note: 'Unsweetened' });
        facade.editItem(milk.id, { name: '  ', category: null, note: null, unit: null, amount: null });
        expect(requiredItem(facade.items(), 0).name).toBe('Oat milk');
        facade.editItem(rice.id, { name: 'Brown rice', category: ' Organic ', note: null, unit: null, amount: null });
        facade.removeItem(milk.id);

        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).not.toHaveBeenCalled();
        toast.notifyDismiss(false);
        expect(shoppingListService.update).toHaveBeenCalledOnce();
        expect(shoppingListService.update.mock.lastCall).toMatchObject([
            list.id,
            {
                expectedRevision: list.revision,
                items: [{ id: rice.id, name: 'Brown rice', category: 'Organic', aisle: 'Organic', sortOrder: 1 }],
            },
        ]);
    });

    it('resumes saving the restored draft after a selected list deletion fails past the debounce', () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const deletion = new Subject<void>();
        shoppingListService.deleteById.mockReturnValueOnce(deletion);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        facade.deleteListById(list.id);
        TestBed.tick();
        expect(facade.list()).toBeNull();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).not.toHaveBeenCalled();

        deletion.error(new Error('offline'));
        expect(facade.selectedListId()).toBe(list.id);
        expect(requiredItem(facade.items(), 0).name).toBe('Milk');
        expect(toastService.error).toHaveBeenCalledWith('SHOPPING_LIST.DELETE_ERROR');
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        expect(shoppingListService.update).toHaveBeenCalledOnce();
        expect(shoppingListService.update.mock.lastCall).toMatchObject([list.id, { items: [{ name: 'Milk' }] }]);
    });

    it('does not carry a pending draft to the next list after deletion succeeds', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const deletion = new Subject<void>();
        const next = { ...list, id: entityId<'shopping-list'>('weekend'), name: 'Weekend' };
        shoppingListService.deleteById.mockReturnValueOnce(deletion);
        shoppingListService.getPage.mockReturnValueOnce(of([{ id: next.id, name: next.name, createdAt: next.createdAt, itemsCount: 0 }]));
        shoppingListService.getById.mockReturnValueOnce(of(next));
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        facade.deleteListById(list.id);
        TestBed.tick();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        deletion.next();
        deletion.complete();
        TestBed.tick();
        expect(facade.selectedListId()).toBe(next.id);
        expect(facade.items()).toEqual([]);
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(shoppingListService.update).not.toHaveBeenCalled();
    });
});

describe('ShoppingListFacade pending clear', () => {
    it.each(['success', 'failure'])('locks item editing until a pending clear finishes with %s', outcome => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const cleared = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(cleared);
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        const items = facade.items();

        facade.clearListById(list.id);
        expect(facade.isClearing()).toBe(true);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        if (outcome === 'success') {
            cleared.next(list);
            expect(facade.items()).toEqual([]);
            expect(facade.hasUnsavedChanges()).toBe(false);
        } else {
            cleared.error(new Error('offline'));
            expect(facade.items()).toEqual(items);
            vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
            expect(shoppingListService.update).toHaveBeenLastCalledWith(
                list.id,
                expect.objectContaining({ items: [expect.objectContaining({ name: 'Milk' })] }),
            );
        }
        expect(facade.isClearing()).toBe(false);
    });
});

describe('ShoppingListFacade autosave', () => {
    it('updates a renamed list when the initial directory snapshot is no longer available', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        await waitForAsyncTasksAsync();
        facade.initialPage.set(null);
        shoppingListService.update.mockReturnValueOnce(of({ ...list, name: 'Renamed' }));
        facade.renameListById(list.id, 'Renamed');
        expect(facade.list()?.name).toBe('Renamed');
        expect(facade.initialPage()).toBeNull();
        expect(await facade.saveBeforeRepeatAsync(entityId<'shopping-list'>('stale'))).toBe(false);
    });

    it('should rename list by id immediately', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        shoppingListService.update.mockReturnValueOnce(of({ ...list, name: 'Inline rename' }));
        facade.initialize();
        TestBed.tick();
        await waitForAsyncTasksAsync();

        facade.renameListById(entityId<'shopping-list'>('list-1'), ' Inline rename ');

        expect(shoppingListService.update).toHaveBeenCalledWith('list-1', { expectedRevision: list.revision, name: 'Inline rename' });
        expect(facade.list()?.name).toBe('Inline rename');
    });

    it.each(['before', 'during'])('preserves item edits made %s an inline rename and saves them afterward', timing => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const renamed = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(renamed);
        facade.initialize();
        TestBed.tick();
        if (timing === 'before') {
            addMilk(facade);
        }

        facade.renameListById(list.id, 'Renamed');
        if (timing === 'during') {
            addMilk(facade);
        }
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        renamed.next({ ...list, name: 'Renamed' });

        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.list()?.name).toBe('Renamed');
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(list.id, {
            expectedRevision: list.revision,
            items: [expect.objectContaining({ name: 'Milk' })],
        });
    });

    it('keeps newer item edits and resumes their save when an inline rename fails', () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        const renamed = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(renamed);
        facade.initialize();
        TestBed.tick();
        facade.renameListById(list.id, 'Renamed');
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);

        renamed.error(new Error('offline'));

        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.list()?.name).toBe(list.name);
        expect(toastService.error).toHaveBeenCalledWith('SHOPPING_LIST.SAVE_ERROR');
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(list.id, {
            expectedRevision: list.revision,
            items: [expect.objectContaining({ name: 'Milk' })],
        });
    });
});

describe('ShoppingListFacade directory refresh after mutations', () => {
    it('loads the replacement selection after deleting the selected list', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const replacement = { ...list, id: entityId<'shopping-list'>('list-2'), name: 'Weekend' };
        shoppingListService.getPage.mockReturnValueOnce(
            of([{ id: replacement.id, name: replacement.name, createdAt: replacement.createdAt, itemsCount: 0 }]),
        );
        shoppingListService.getById.mockReturnValueOnce(of(replacement));
        facade.initialize();
        TestBed.tick();

        facade.deleteListById(list.id);
        TestBed.tick();

        expect(shoppingListService.getById).toHaveBeenCalledExactlyOnceWith(replacement.id);
        expect(facade.list()).toEqual(replacement);
        expect(facade.selectedListId()).toBe(replacement.id);
    });

    it.each([true, false])('keeps the created detail if the directory includes the new list: %s', listed => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const created = { ...list, id: entityId<'shopping-list'>('list-2'), name: 'New list' };
        const directory = [listed ? created : list];
        shoppingListService.create.mockReturnValueOnce(of(created));
        shoppingListService.getPage.mockReturnValueOnce(
            of(directory.map(({ id, name, createdAt }) => ({ id, name, createdAt, itemsCount: 0 }))),
        );
        facade.initialize();
        TestBed.tick();

        facade.createNewList();
        TestBed.tick();

        expect(shoppingListService.getPage).toHaveBeenCalledOnce();
        expect(shoppingListService.getById).not.toHaveBeenCalled();
        expect(facade.list()).toEqual(created);
        expect(facade.selectedListId()).toBe(created.id);
        expect(facade.isLoading()).toBe(false);
    });

    it('should expose a newly created list summary before the list reload finishes', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        const createdList: ShoppingList = {
            id: entityId<'shopping-list'>('list-2'),
            revision: 'a'.repeat(REVISION_LENGTH),
            name: 'New list',
            createdAt: utcInstant('2026-06-06T00:00:00Z'),
            items: [],
        };
        shoppingListService.create.mockReturnValueOnce(of(createdList));
        shoppingListService.getPage.mockReturnValueOnce(NEVER);

        facade.createNewList();
        TestBed.tick();

        expect(facade.selectedListId()).toBe(createdList.id);
        expect(facade.renameRequestedListId()).toBe(createdList.id);
        expect(facade.lists()[0]).toEqual({
            id: createdList.id,
            name: createdList.name,
            createdAt: createdList.createdAt,
            itemsCount: 0,
        });

        facade.clearRenameRequest(entityId<'shopping-list'>('older-list'));
        expect(facade.renameRequestedListId()).toBe(createdList.id);

        facade.clearRenameRequest(createdList.id);

        expect(facade.renameRequestedListId()).toBeNull();
    });
});

describe('ShoppingListFacade localized names', () => {
    it.each([
        ['ru', '30.09.2026'],
        ['en', '9/30/2026'],
    ])('uses the %s app language for the default date', (language, dateLabel) => {
        const { facade, shoppingListService } = setupShoppingListFacade(language);
        vi.setSystemTime(new Date('2026-09-30T12:00:00Z'));

        facade.createNewList();
        TestBed.tick();

        expect(shoppingListService.create).toHaveBeenCalledWith({ name: `SHOPPING_LIST.NEW_LIST ${dateLabel}` });
    });
});

describe('ShoppingListFacade item and name draft boundaries', () => {
    it('keeps the list empty through an early add and a whitespace-only name, then accepts a valid item', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const overview = new Subject<ShoppingListOverview>();
        shoppingListService.getOverview.mockReturnValueOnce(overview);
        facade.initialize();
        TestBed.tick();
        expect(facade.list()).toBeNull();
        addMilk(facade);
        expect(facade.items()).toEqual([]);

        overview.next(makeOverview([{ id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: 0 }]));
        overview.complete();
        facade.addItem({ name: '   ', amount: null, unit: null, category: null, note: null });
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(facade.items()).toEqual([]);
        expect(shoppingListService.update).not.toHaveBeenCalled();

        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(
            list.id,
            expect.objectContaining({
                expectedRevision: list.revision,
                items: [expect.objectContaining({ name: 'Milk' })],
            }),
        );
    });

    it('keeps the admitted inline rename while the request is pending and rejects a later blank name', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        const renamed = new Subject<ShoppingList>();
        const acceptedName = 'Weekend shopping';
        shoppingListService.update.mockReturnValueOnce(renamed);
        facade.initialize();
        TestBed.tick();
        facade.renameListById(list.id, acceptedName);
        expect(facade.isSaving()).toBe(true);
        facade.renameListById(list.id, 'Repeated rename');
        expect(facade.list()?.name).toBe(acceptedName);

        renamed.next({ ...list, name: acceptedName });
        renamed.complete();
        expect(facade.isSaving()).toBe(false);
        facade.renameListById(list.id, '  ');

        expect(facade.list()?.name).toBe(acceptedName);
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(list.id, {
            expectedRevision: list.revision,
            name: acceptedName,
        });
    });
});

it('keeps an item that was unchecked before a previously confirmed purchased cleanup is applied', () => {
    const { facade, list, shoppingListService } = setupShoppingListFacade();
    const itemId = entityId<'shopping-list-item'>('milk-item');
    const purchased = { id: itemId, shoppingListId: list.id, name: 'Milk', isChecked: true, sortOrder: 1 };
    const overview = makeOverview([{ id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: 1, remainingCount: 0 }]);
    shoppingListService.getOverview.mockReturnValueOnce(of({ ...overview, selectedList: { ...list, items: [purchased] } }));
    facade.initialize();
    TestBed.tick();
    const confirmedIds = facade
        .items()
        .filter(item => item.isChecked)
        .map(item => item.id);
    expect(confirmedIds).toEqual([itemId]);

    const saved = { ...list, revision: 'b'.repeat(REVISION_LENGTH), items: [{ ...purchased, isChecked: false }] };
    shoppingListService.update.mockReturnValueOnce(of(saved));
    facade.toggleItemChecked(itemId, false);
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(
        list.id,
        expect.objectContaining({ items: [expect.objectContaining({ id: itemId, isChecked: false })] }),
    );

    facade.removePurchased(list.id, confirmedIds);
    vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
    expect(facade.items()).toEqual(saved.items);
    expect(facade.hasUnsavedChanges()).toBe(false);
    expect(shoppingListService.update).toHaveBeenCalledOnce();
});

function setupShoppingListFacade(language = 'ru'): ShoppingListFacadeContext {
    vi.useFakeTimers();

    const list: ShoppingList = {
        id: entityId<'shopping-list'>('list-1'),
        revision: 'a'.repeat(REVISION_LENGTH),
        name: 'Main list',
        createdAt: utcInstant('2026-01-01T00:00:00Z'),
        items: [],
    };
    const shoppingListService = createShoppingListServiceMock(list);
    const toastService = { open: vi.fn(), error: vi.fn(), info: vi.fn() };

    TestBed.configureTestingModule({
        providers: [
            ShoppingListFacade,
            { provide: ShoppingListService, useValue: shoppingListService },
            { provide: TranslateService, useValue: { instant: (key: string): string => key, getCurrentLang: (): string => language } },
            { provide: FdUiToastService, useValue: toastService },
        ],
    });

    return {
        facade: TestBed.inject(ShoppingListFacade),
        list,
        shoppingListService,
        toastService,
    };
}

function createShoppingListServiceMock(list: ShoppingList): ShoppingListServiceMock {
    return {
        getOverview: vi.fn().mockReturnValue(
            of({
                selectedList: list,
                lists: {
                    items: [{ id: list.id, name: list.name, createdAt: list.createdAt, itemsCount: list.items.length, remainingCount: 0 }],
                    hasMore: false,
                    nextPage: null,
                },
            }),
        ),
        getPage: vi
            .fn()
            .mockReturnValue(
                of([{ id: entityId<'shopping-list'>('list-1'), name: 'Main list', createdAt: utcInstant(''), itemsCount: 0 }]),
            ),
        getById: vi.fn().mockReturnValue(of(list)),
        create: vi.fn().mockReturnValue(of(list)),
        update: vi.fn().mockReturnValue(of(list)),
        deleteById: vi.fn().mockReturnValue(of(void 0)),
    };
}

function addMilk(facade: ShoppingListFacade): void {
    facade.addItem({
        name: 'Milk',
        amount: 1,
        unit: MeasurementUnit.ML,
        category: 'Dairy',
        note: null,
    });
}

describe('Shopping list creation during navigation', () => {
    it('keeps creation available while loading and queues a single request', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        facade.isLoading.set(true);
        expect(facade.isCreating()).toBe(false);
        facade.createNewList();
        TestBed.tick();
        facade.createNewList();
        TestBed.tick();
        expect(facade.isCreating()).toBe(true);
        expect(shoppingListService.create).not.toHaveBeenCalled();
        facade.isLoading.set(false);
        TestBed.tick();
        expect(shoppingListService.create).toHaveBeenCalledTimes(1);
        expect(facade.isCreating()).toBe(false);
    });
    it('unblocks creation after a failed request', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.create.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.createNewList();
        TestBed.tick();
        expect(facade.isCreating()).toBe(false);
        expect(facade.isLoading()).toBe(false);
    });
});

describe('Named creation and purchased cleanup', () => {
    it('preserves a queued custom name and does not request renaming', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        facade.isLoading.set(true);
        facade.createNewList('  Weekend  ');
        TestBed.tick();
        facade.createNewList('Ignored');
        TestBed.tick();
        facade.isLoading.set(false);
        TestBed.tick();
        expect(shoppingListService.create).toHaveBeenCalledWith({ name: 'Weekend' });
        expect(facade.renameRequestedListId()).toBeNull();
    });
    it('removes only confirmed items still checked in the same list', () => {
        const { facade } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const row = { shoppingListId: 'list-1', name: 'Milk', sortOrder: 0 };
        facade.items.set([
            {
                ...row,
                id: entityId<'shopping-list-item'>('confirmed'),
                isChecked: true,
                shoppingListId: entityId<'shopping-list'>(row.shoppingListId),
            },
            {
                ...row,
                id: entityId<'shopping-list-item'>('unchecked'),
                isChecked: false,
                shoppingListId: entityId<'shopping-list'>(row.shoppingListId),
            },
            {
                ...row,
                id: entityId<'shopping-list-item'>('newly-checked'),
                isChecked: true,
                shoppingListId: entityId<'shopping-list'>(row.shoppingListId),
            },
        ]);
        facade.removePurchased(entityId<'shopping-list'>('other-list'), [entityId<'shopping-list-item'>('confirmed')]);
        expect(facade.items().map(item => item.id)).toEqual(['confirmed', 'unchecked', 'newly-checked']);
        facade.removePurchased(entityId<'shopping-list'>('list-1'), [
            entityId<'shopping-list-item'>('confirmed'),
            entityId<'shopping-list-item'>('unchecked'),
        ]);
        expect(facade.items().map(item => item.id)).toEqual(['unchecked', 'newly-checked']);
    });
});

function makeOverview(items: ShoppingListSummary[]): ShoppingListOverview {
    const first = items.at(0);
    return {
        selectedList:
            first === undefined
                ? null
                : { id: first.id, revision: 'a'.repeat(REVISION_LENGTH), name: first.name, createdAt: first.createdAt, items: [] },
        lists: { items, hasMore: false, nextPage: null },
    };
}

describe('ShoppingListFacade conditional updates', () => {
    it('resumes the selected draft autosave after a nonselected clear finishes past the debounce', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const other = { ...list, id: entityId<'shopping-list'>('list-2'), revision: 'b'.repeat(REVISION_LENGTH) };
        facade.lists.update(lists => [...lists, { id: other.id, name: other.name, createdAt: other.createdAt, itemsCount: 1 }]);
        shoppingListService.getById.mockReturnValueOnce(of(other));
        const cleared = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(cleared);
        addMilk(facade);
        facade.clearListById(other.id);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
        cleared.next({ ...other, revision: 'c'.repeat(REVISION_LENGTH) });
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(
            list.id,
            expect.objectContaining({ expectedRevision: list.revision, items: [expect.objectContaining({ name: 'Milk' })] }),
        );
        expect(shoppingListService.update).toHaveBeenCalledTimes(2);
    });
    it.each(['rename', 'clear'] as const)('loads the target detail revision before a nonselected %s', operation => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const target = {
            ...list,
            id: entityId<'shopping-list'>('list-2'),
            name: 'Other saved list',
            revision: 'b'.repeat(REVISION_LENGTH),
        };
        facade.lists.update(lists => [...lists, { id: target.id, name: 'Old summary name', createdAt: target.createdAt, itemsCount: 1 }]);
        const baseline = new Subject<ShoppingList>();
        shoppingListService.getById.mockReturnValueOnce(baseline);
        shoppingListService.update.mockReturnValueOnce(of({ ...target, revision: 'c'.repeat(REVISION_LENGTH) }));

        if (operation === 'rename') {
            facade.renameListById(target.id, 'Renamed target');
        } else {
            facade.clearListById(target.id);
        }
        expect(shoppingListService.getById).toHaveBeenCalledExactlyOnceWith(target.id);
        expect(shoppingListService.update).not.toHaveBeenCalled();
        baseline.next(target);
        expect(shoppingListService.update).toHaveBeenCalledExactlyOnceWith(
            target.id,
            operation === 'rename'
                ? { expectedRevision: target.revision, name: 'Renamed target' }
                : { expectedRevision: target.revision, name: target.name, items: [] },
        );
        expect(facade.list()).toEqual(list);
    });

    it('uses the new revision without renaming again when saving an item added during rename', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        facade.renameListById(list.id, 'First rename');
        addMilk(facade);
        response.next({ ...list, name: 'First rename', revision: 'b'.repeat(REVISION_LENGTH) });
        expect(facade.list()?.name).toBe('First rename');
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(list.id, {
            expectedRevision: 'b'.repeat(REVISION_LENGTH),
            items: [expect.objectContaining({ name: 'Milk' })],
        });
    });
});

describe('ShoppingListFacade unavailable update baseline', () => {
    it.each(['rename', 'clear'] as const)(
        'does not borrow the selected revision for a nonselected %s when detail loading fails',
        operation => {
            const { facade, list, shoppingListService } = setupShoppingListFacade();
            facade.initialize();
            TestBed.tick();
            const otherId = entityId<'shopping-list'>('list-2');
            facade.lists.update(lists => [...lists, { id: otherId, name: 'Other', createdAt: list.createdAt, itemsCount: 1 }]);
            shoppingListService.getById.mockReturnValueOnce(of(null));
            if (operation === 'rename') {
                facade.renameListById(otherId, 'Draft rename');
            } else {
                facade.clearListById(otherId);
            }
            expect(shoppingListService.update).not.toHaveBeenCalled();
            expect(facade.list()).toEqual(list);
            expect(facade.isSaving()).toBe(false);
            expect(facade.isClearing()).toBe(false);
        },
    );
});

describe('ShoppingListFacade revision conflict recovery', () => {
    it('keeps the nonselected conflict target distinct and reloads that target after confirmation', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const other = { ...list, id: entityId<'shopping-list'>('list-2'), name: 'Other', revision: 'b'.repeat(REVISION_LENGTH) };
        facade.lists.update(lists => [...lists, { id: other.id, name: other.name, createdAt: other.createdAt, itemsCount: 0 }]);
        shoppingListService.getById.mockReturnValueOnce(of(other));
        shoppingListService.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        facade.renameListById(other.id, 'Draft other name');
        expect(facade.conflictListId()).toBe(other.id);
        expect(facade.list()).toEqual(list);
        expect(facade.lists().find(summary => summary.id === other.id)?.name).toBe('Draft other name');
        facade.reloadConflict(list.id);
        TestBed.tick();
        expect(shoppingListService.getById).toHaveBeenCalledTimes(1);
        const fresh = { ...other, name: 'Other client name', revision: 'c'.repeat(REVISION_LENGTH) };
        shoppingListService.getById.mockReturnValueOnce(of(fresh));
        facade.reloadConflict(other.id);
        TestBed.tick();
        expect(facade.list()).toEqual(fresh);
        expect(facade.selectedListId()).toBe(other.id);
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(facade.conflictListId()).toBeNull();
    });
    it('retains a conflicted draft and stops autosave, retries, navigation and queued creation', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const response = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(response);
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        facade.toggleItemChecked(requiredItem(facade.items(), 0).id, true);
        facade.createNewList('Next');
        TestBed.tick();
        response.error(new HttpErrorResponse({ status: HttpStatusCode.Conflict }));
        TestBed.tick();
        facade.retrySave();
        facade.selectList(entityId<'shopping-list'>('list-2'));
        TestBed.tick();
        facade.createNewList('Blocked');
        TestBed.tick();
        expect(await facade.saveBeforeLeaveAsync()).toBe(false);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS * 2);

        expect(facade.conflictListId()).toBe(list.id);
        expect(facade.list()?.name).toBe(list.name);
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk', isChecked: true })]);
        expect(facade.hasUnsavedChanges()).toBe(true);
        expect(facade.saveError()).toBe(false);
        expect(facade.isCreating()).toBe(false);
        expect(shoppingListService.create).not.toHaveBeenCalled();
        expect(shoppingListService.getById).not.toHaveBeenCalled();
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
    });
});

describe('ShoppingListFacade conflicted mutations', () => {
    it.each(['rename', 'clear'] as const)('retains selected draft after a %s conflict', operation => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        addMilk(facade);
        shoppingListService.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        if (operation === 'rename') {
            facade.renameListById(list.id, 'Draft rename');
        } else {
            facade.clearListById(list.id);
        }
        const draft = facade.items();
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(facade.conflictListId()).toBe(list.id);
        expect(facade.items()).toEqual(draft);
        expect(facade.items()).toHaveLength(1);
        expect(facade.list()?.name).toBe(operation === 'rename' ? 'Draft rename' : list.name);
        expect(facade.hasUnsavedChanges()).toBe(true);
        expect(shoppingListService.update).toHaveBeenCalledTimes(1);
    });

    it.each([null, 'error'] as const)('keeps the draft and conflict when confirmed reload returns %s', result => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        const draft = facade.items();
        shoppingListService.getById.mockReturnValueOnce(result === null ? of(null) : throwError(() => new Error('offline')));
        facade.reloadConflict(list.id);
        TestBed.tick();
        expect(facade.items()).toEqual(draft);
        expect(facade.conflictListId()).toBe(list.id);
        expect(facade.hasUnsavedChanges()).toBe(true);
        expect(facade.isLoading()).toBe(false);
    });

    it('replaces a draft only after a successful confirmed reload and uses the returned revision', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        const fresh = { ...list, name: 'Other client saved', revision: 'b'.repeat(REVISION_LENGTH) };
        shoppingListService.getById.mockReturnValueOnce(of(fresh));
        facade.reloadConflict(list.id);
        TestBed.tick();
        expect(facade.items()).toEqual([]);
        expect(facade.list()?.name).toBe(fresh.name);
        expect(facade.conflictListId()).toBeNull();
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(await facade.saveBeforeLeaveAsync()).toBe(true);
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(list.id, {
            expectedRevision: fresh.revision,
            items: [expect.objectContaining({ name: 'Milk' })],
        });
    });
});

describe('ShoppingListFacade recovery after remote deletion', () => {
    it('copies the latest draft once with new identities, even when the original was deleted during autosave', async () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        list.items.push({
            id: entityId<'shopping-list-item'>('bread'),
            shoppingListId: list.id,
            name: 'Bread',
            productId: entityId<'product'>('whole-wheat'),
            note: 'Sliced',
            sortOrder: 1,
            isChecked: false,
        });
        facade.initialize();
        TestBed.tick();
        const update = new Subject<ShoppingList>();
        shoppingListService.update.mockReturnValueOnce(update);
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        facade.toggleItemChecked(requiredItem(facade.items(), 0).id, true);
        facade.selectList(entityId<'shopping-list'>('other'));
        update.error(missingShoppingList());
        expect(facade.deletedListId()).toBe(list.id);
        expect(facade.conflictListId()).toBe(list.id);
        expect(facade.saveError()).toBe(false);
        expect(await facade.saveBeforeLeaveAsync()).toBe(false);
        facade.retrySave();
        facade.reloadConflict(list.id);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenCalledOnce();
        expect(shoppingListService.getById).not.toHaveBeenCalled();

        const create = new Subject<ShoppingList>();
        const copy = { ...list, id: entityId<'shopping-list'>('copy'), revision: 'c'.repeat(REVISION_LENGTH) };
        shoppingListService.create.mockReturnValueOnce(create);
        shoppingListService.getPage.mockReturnValueOnce(of([]));
        facade.saveDraftAsCopy();
        facade.saveDraftAsCopy();
        facade.discardDeletedDraft();
        addMilk(facade);
        expect(facade.items()).toHaveLength(2);
        expect(facade.deletedListId()).toBe(list.id);
        expect(shoppingListService.create).toHaveBeenCalledExactlyOnceWith({
            name: list.name,
            items: [
                expect.objectContaining({
                    id: null,
                    name: 'Bread',
                    note: 'Sliced',
                    productId: 'whole-wheat',
                    isChecked: true,
                    sortOrder: 1,
                }),
                expect.objectContaining({ id: null, name: 'Milk', isChecked: false, amount: 1, category: 'Dairy', sortOrder: 2 }),
            ],
        });
        create.next(copy);
        TestBed.tick();
        expect(facade.list()).toEqual(copy);
        expect(facade.lists().map(item => item.id)).toEqual([copy.id]);
        expect(facade.deletedListId()).toBeNull();
        expect(facade.conflictListId()).toBeNull();
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(await facade.saveBeforeLeaveAsync()).toBe(true);
    });
});

describe('ShoppingListFacade discard after remote deletion', () => {
    it('keeps the draft on creation failure and can discard it without deleting anything on the server', async () => {
        const { facade, list, shoppingListService, toastService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(missingShoppingList));
        addMilk(facade);
        facade.renameListById(list.id, 'Local name');
        shoppingListService.create.mockReturnValueOnce(throwError(() => new Error('offline')));
        facade.saveDraftAsCopy();
        expect(toastService.error).toHaveBeenCalledWith('SHOPPING_LIST.CREATE_ERROR');
        expect(facade.list()?.name).toBe('Local name');
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.deletedListId()).toBe(list.id);
        expect(await facade.saveBeforeLeaveAsync()).toBe(false);
        shoppingListService.getOverview.mockReturnValueOnce(
            of({ selectedList: null, lists: { items: [], hasMore: false, nextPage: null } }),
        );
        facade.discardDeletedDraft();
        TestBed.tick();
        expect(facade.list()).toBeNull();
        expect(facade.items()).toEqual([]);
        expect(facade.deletedListId()).toBeNull();
        expect(facade.hasUnsavedChanges()).toBe(false);
        expect(await facade.saveBeforeLeaveAsync()).toBe(true);
        expect(shoppingListService.deleteById).not.toHaveBeenCalled();
    });
});

describe('ShoppingListFacade missing list detection', () => {
    it('offers to copy the existing draft if the list is deleted between a revision conflict and reload', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(facade.deletedListId()).toBeNull();
        shoppingListService.getById.mockReturnValueOnce(throwError(missingShoppingList));
        facade.reloadConflict(list.id);
        TestBed.tick();
        expect(shoppingListService.getById).toHaveBeenCalledExactlyOnceWith(list.id);
        expect(facade.deletedListId()).toBe(list.id);
        expect(facade.conflictListId()).toBe(list.id);
        expect(facade.items()).toEqual([expect.objectContaining({ name: 'Milk' })]);
        expect(facade.isLoading()).toBe(false);
    });

    it('removes only a deleted nonselected conflict target and continues saving the active draft', () => {
        const { facade, list, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        const other = { ...list, id: entityId<'shopping-list'>('other') };
        facade.lists.update(lists => [...lists, { id: other.id, name: other.name, createdAt: other.createdAt, itemsCount: 0 }]);
        shoppingListService.getById.mockReturnValueOnce(of(other)).mockReturnValueOnce(throwError(missingShoppingList));
        shoppingListService.update.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.Conflict })));
        addMilk(facade);
        facade.renameListById(other.id, 'Other');
        facade.reloadConflict(other.id);
        TestBed.tick();
        expect(facade.deletedListId()).toBeNull();
        expect(facade.conflictListId()).toBeNull();
        expect(facade.lists().map(entry => entry.id)).toEqual([list.id]);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(shoppingListService.update).toHaveBeenLastCalledWith(list.id, {
            expectedRevision: list.revision,
            items: [expect.objectContaining({ name: 'Milk' })],
        });
    });

    it('keeps normal retry handling for an unrelated missing product', () => {
        const { facade, shoppingListService } = setupShoppingListFacade();
        facade.initialize();
        TestBed.tick();
        shoppingListService.update.mockReturnValueOnce(
            throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound, error: { code: 'Product.NotFound' } })),
        );
        addMilk(facade);
        vi.advanceTimersByTime(AUTOSAVE_DEBOUNCE_MS);
        expect(facade.deletedListId()).toBeNull();
        expect(facade.conflictListId()).toBeNull();
        expect(facade.saveError()).toBe(true);
        facade.retrySave();
        expect(shoppingListService.update).toHaveBeenCalledTimes(2);
    });
});

function missingShoppingList(): HttpErrorResponse {
    return new HttpErrorResponse({ status: HttpStatusCode.NotFound, error: { code: 'ShoppingList.NotFound' } });
}
