import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { FdUiPreventUnloadDirective } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { of, Subject } from 'rxjs';
import { assert, describe, expect, it, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingList, ShoppingListItem, ShoppingListPage, ShoppingListSummary } from '../../../../shared/models/shopping-list.data';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { type ShoppingListDraftItem, ShoppingListFacade } from '../../lib/shopping-list.facade';
import { ShoppingListPageComponent } from './shopping-list-page';

const FIRST_LIST_ID = 'list-1';
const REVISION_LENGTH = 64;
const SECOND_LIST_ID = 'list-2';
const INVALID_SHOPPING_AMOUNT_ABOVE_MAXIMUM = 1_000_001;
const SHOPPING_ITEM_API_LIMITS = { name: 256, category: 128, note: 512 };
const EDITED_EGG_QUANTITY = 6;

const SHOPPING_LIST_ITEM: ShoppingListItem = {
    id: entityId<'shopping-list-item'>('item-1'),
    shoppingListId: entityId<'shopping-list'>(FIRST_LIST_ID),
    name: 'Eggs',
    amount: 12,
    unit: 'pcs',
    category: 'Dairy',
    aisle: 'Dairy',
    note: null,
    isChecked: false,
    checkedOnUtc: null,
    sources: [],
    sortOrder: 1,
};

const SHOPPING_LIST: ShoppingList = {
    id: entityId<'shopping-list'>(FIRST_LIST_ID),
    revision: 'a'.repeat(REVISION_LENGTH),
    name: 'Groceries',
    createdAt: utcInstant('2026-05-17T00:00:00Z'),
    items: [SHOPPING_LIST_ITEM],
};

const SHOPPING_LISTS: ShoppingListSummary[] = [
    { id: entityId<'shopping-list'>(FIRST_LIST_ID), name: 'Groceries', createdAt: utcInstant('2026-05-17T00:00:00Z'), itemsCount: 1 },
    { id: entityId<'shopping-list'>(SECOND_LIST_ID), name: 'Party', createdAt: utcInstant('2026-05-18T00:00:00Z'), itemsCount: 0 },
];

type ShoppingListFacadeMock = {
    addItem: ReturnType<typeof vi.fn>;
    clearListById: ReturnType<typeof vi.fn>;
    clearRenameRequest: ReturnType<typeof vi.fn>;
    createNewList: ReturnType<typeof vi.fn>;
    deleteListById: ReturnType<typeof vi.fn>;
    editItem: ReturnType<typeof vi.fn>;
    initialize: ReturnType<typeof vi.fn>;
    hasUnsavedChanges: ReturnType<typeof vi.fn>;
    isLoading: ReturnType<typeof signal<boolean>>;
    overviewLoadError: ReturnType<typeof signal<boolean>>;
    isCreating: ReturnType<typeof signal<boolean>>;
    isChangingList: ReturnType<typeof signal<boolean>>;
    isSaving: ReturnType<typeof signal<boolean>>;
    isClearing: ReturnType<typeof signal<boolean>>;
    saveError: ReturnType<typeof signal<boolean>>;
    conflictListId: ReturnType<typeof signal<ShoppingList['id'] | null>>;
    deletedListId: ReturnType<typeof signal<ShoppingList['id'] | null>>;
    saveDraftAsCopy: ReturnType<typeof vi.fn>;
    discardDeletedDraft: ReturnType<typeof vi.fn>;
    reloadConflict: ReturnType<typeof vi.fn>;
    retrySave: ReturnType<typeof vi.fn>;
    repeatPurchases: ReturnType<typeof vi.fn>;
    saveBeforeRepeatAsync: ReturnType<typeof vi.fn>;
    saveBeforeLeaveAsync: ReturnType<typeof vi.fn>;
    items: ReturnType<typeof signal<ShoppingListItem[]>>;
    list: ReturnType<typeof signal<ShoppingList | null>>;
    listName: ReturnType<typeof signal<string>>;
    initialPage: ReturnType<typeof signal<ShoppingListPage | null>>;
    navigationLists: ReturnType<typeof signal<ShoppingListSummary[]>>;
    applyConsolidation: ReturnType<typeof vi.fn>;
    lists: ReturnType<typeof signal<ShoppingListSummary[]>>;
    removeItem: ReturnType<typeof vi.fn>;
    removePurchased: ReturnType<typeof vi.fn>;
    renameListById: ReturnType<typeof vi.fn>;
    renameRequestedListId: ReturnType<typeof signal<string | null>>;
    selectList: ReturnType<typeof vi.fn>;
    selectedListId: ReturnType<typeof signal<string | null>>;
    toggleItemChecked: ReturnType<typeof vi.fn>;
};

type ShoppingListPageTestContext = {
    component: ShoppingListPageComponent;
    dialogService: { open: ReturnType<typeof vi.fn> };
    facade: ShoppingListFacadeMock;
    fixture: ComponentFixture<ShoppingListPageComponent>;
    isMobile: ReturnType<typeof signal<boolean>>;
};

async function setupShoppingListPageAsync(initialUnsaved = false): Promise<ShoppingListPageTestContext> {
    const facade: ShoppingListFacadeMock = {
        list: signal(SHOPPING_LIST),
        items: signal([SHOPPING_LIST_ITEM]),
        isLoading: signal(false),
        overviewLoadError: signal(false),
        isSaving: signal(false),
        isClearing: signal(false),
        saveError: signal(false),
        conflictListId: signal(null),
        deletedListId: signal(null),
        saveDraftAsCopy: vi.fn(),
        discardDeletedDraft: vi.fn(),
        reloadConflict: vi.fn(),
        retrySave: vi.fn(),
        repeatPurchases: vi.fn(),
        saveBeforeRepeatAsync: vi.fn().mockResolvedValue(true),
        saveBeforeLeaveAsync: vi.fn().mockResolvedValue(true),
        isCreating: signal(false),
        isChangingList: signal(false),
        lists: signal(SHOPPING_LISTS),
        initialPage: signal<ShoppingListPage | null>(null),
        navigationLists: signal(SHOPPING_LISTS),
        applyConsolidation: vi.fn(),
        selectedListId: signal(FIRST_LIST_ID),
        listName: signal(SHOPPING_LIST.name),
        renameRequestedListId: signal(null),
        initialize: vi.fn(),
        hasUnsavedChanges: vi.fn().mockReturnValue(initialUnsaved),
        selectList: vi.fn(),
        createNewList: vi.fn(),
        clearRenameRequest: vi.fn(),
        addItem: vi.fn(),
        removeItem: vi.fn(),
        editItem: vi.fn(),
        removePurchased: vi.fn(),
        toggleItemChecked: vi.fn(),
        clearListById: vi.fn(),
        deleteListById: vi.fn(),
        renameListById: vi.fn(),
    };
    const isMobile = signal(false);
    const dialogService = { open: vi.fn().mockReturnValue({ afterClosed: () => of(true) }) };

    TestBed.overrideComponent(ShoppingListPageComponent, {
        set: {
            providers: [{ provide: ShoppingListFacade, useValue: facade }],
        },
    });

    await TestBed.configureTestingModule({
        imports: [ShoppingListPageComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: FdUiDialogService, useValue: dialogService },
            { provide: ViewportService, useValue: { isMobile } },
        ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ShoppingListPageComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();

    return { component, dialogService, facade, fixture, isMobile };
}

describe('ShoppingListPageComponent rendered shopping actions', () => {
    it('applies an item edit to the original list and ignores an edit submitted after switching lists', async () => {
        const { facade, fixture, dialogService } = await setupShoppingListPageAsync();
        await fixture.whenStable();
        fixture.detectChanges();
        facade.selectList.mockClear();
        const firstEdit = new Subject<ShoppingListDraftItem>();
        const pendingEdit = new Subject<ShoppingListDraftItem>();
        const closePendingEdit = vi.fn();
        dialogService.open
            .mockReturnValueOnce({ afterClosed: () => firstEdit, close: vi.fn() })
            .mockReturnValueOnce({ afterClosed: () => pendingEdit, close: closePendingEdit });
        const draft: ShoppingListDraftItem = {
            name: 'Free-range eggs',
            amount: EDITED_EGG_QUANTITY,
            unit: MeasurementUnit.PCS,
            category: 'Dairy',
            note: null,
        };

        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS: Eggs', 'SHOPPING_LIST.EDIT_ITEM').click();
        firstEdit.next(draft);
        firstEdit.complete();
        expect(facade.editItem).toHaveBeenCalledExactlyOnceWith(SHOPPING_LIST_ITEM.id, draft);

        fixture.detectChanges();
        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS: Eggs', 'SHOPPING_LIST.EDIT_ITEM').click();
        const party = requiredItem(SHOPPING_LISTS, 1);
        facade.selectList.mockImplementation((id: ShoppingList['id']) => {
            if (id === party.id) {
                facade.list.set({ ...SHOPPING_LIST, ...party, items: [] });
                facade.selectedListId.set(party.id);
                facade.items.set([]);
            }
        });
        const page = fixture.nativeElement as HTMLElement;
        const tabs = Array.from(page.querySelectorAll<HTMLButtonElement>('.shopping-list__list-tab button'));
        tabs.find(tab => tab.textContent.includes(party.name))?.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(closePendingEdit).toHaveBeenCalledOnce();
        pendingEdit.next({ ...draft, name: 'Stale edit' });
        pendingEdit.complete();

        expect(facade.selectList).toHaveBeenCalledWith(party.id);
        expect(dialogService.open).toHaveBeenCalledTimes(2);
        expect(facade.editItem).toHaveBeenCalledOnce();
    });

    it('clears only the checked items after the user confirms', async () => {
        const { facade, fixture, dialogService } = await setupShoppingListPageAsync();
        await fixture.whenStable();
        const purchased = { ...SHOPPING_LIST_ITEM, id: entityId<'shopping-list-item'>('purchased-eggs'), isChecked: true };
        facade.items.set([SHOPPING_LIST_ITEM, purchased]);
        fixture.detectChanges();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });

        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.CLEAR_PURCHASED').click();
        expect(facade.removePurchased).not.toHaveBeenCalled();
        fixture.detectChanges();
        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.CLEAR_PURCHASED').click();

        expect(facade.removePurchased).toHaveBeenCalledExactlyOnceWith(SHOPPING_LIST.id, [purchased.id]);
    });

    it('asks for confirmation from the selected list menu before deleting it', async () => {
        const { facade, fixture, dialogService } = await setupShoppingListPageAsync();
        await fixture.whenStable();
        fixture.detectChanges();
        const confirmed = new Subject<boolean>();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => confirmed });

        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.DELETE_LIST_BUTTON').click();
        expect(facade.deleteListById).not.toHaveBeenCalled();
        confirmed.next(true);
        confirmed.complete();

        expect(facade.deleteListById).toHaveBeenCalledExactlyOnceWith(SHOPPING_LIST.id);
    });
});

function openShoppingMenu(
    fixture: ComponentFixture<ShoppingListPageComponent>,
    triggerLabel: string,
    actionLabel: string,
): HTMLButtonElement {
    const host = fixture.nativeElement as HTMLElement;
    const region = triggerLabel === 'COMMON.MORE_ACTIONS' ? 'fd-shopping-list-manage-controls' : 'fd-shopping-list-items-panel';
    host.querySelector<HTMLButtonElement>(`${region} button[aria-label="${triggerLabel}"]`)?.click();
    fixture.detectChanges();
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]'));
    const button = items.find(item => item.textContent.trim().endsWith(actionLabel));
    if (button === undefined) {
        throw new Error(`Shopping list menu item "${actionLabel}" was not found`);
    }
    return button;
}

describe('ShoppingListPageComponent pending clear', () => {
    it('blocks item controls during clearing while allowing edits during ordinary autosave', async () => {
        const { facade, fixture } = await setupShoppingListPageAsync();
        const host = fixture.nativeElement as HTMLElement;
        const fieldset = host.querySelector('fieldset');
        if (fieldset === null) {
            throw new Error('Expected item controls fieldset.');
        }
        facade.isSaving.set(true);
        fixture.detectChanges();
        expect(fieldset.disabled).toBe(false);

        facade.isClearing.set(true);
        fixture.detectChanges();
        expect(fieldset.disabled).toBe(true);

        facade.isClearing.set(false);
        fixture.detectChanges();
        expect(fieldset.disabled).toBe(false);
    });
});

describe('ShoppingListPageComponent quick entry and quantities', () => {
    it('restores unsubmitted fields only for the list that owns the draft', async () => {
        const { fixture, facade, component } = await setupShoppingListPageAsync();
        fixture.detectChanges();
        const draft = { name: 'Milk', amount: 1, unit: null, category: 'Dairy', note: 'Oat' };
        component['itemFormModel'].set(draft);
        facade.list.set({ ...SHOPPING_LIST, id: entityId<'shopping-list'>(SECOND_LIST_ID) });
        fixture.detectChanges();
        expect(component['itemFormModel']()).toEqual({ name: '', amount: null, unit: null, category: null, note: null });
        facade.list.set(SHOPPING_LIST);
        fixture.detectChanges();
        expect(component['itemFormModel']()).toEqual(draft);
    });

    it('parses quick quantities and respects explicit amount fields', async () => {
        const { facade, component } = await setupShoppingListPageAsync();
        const name = 'Молоко 1,5 л';
        component['itemFormModel'].update(value => ({ ...value, name }));
        component['addItem']();
        expect(facade.addItem).toHaveBeenCalledWith(expect.objectContaining({ name: 'Молоко', amount: 1500, unit: 'ML' }));
        component['itemFormModel'].update(value => ({ ...value, name, amount: 2 }));
        component['addItem']();
        expect(facade.addItem).toHaveBeenLastCalledWith(expect.objectContaining({ name, amount: 2, unit: null }));
    });

    it('preserves details on an inline quantity change', async () => {
        const { fixture, facade } = await setupShoppingListPageAsync();
        const amount = 0.25;
        const item = { ...SHOPPING_LIST_ITEM, name: 'Cheese', unit: 'kg', note: 'Gouda' };
        facade.items.set([item]);
        fixture.detectChanges();
        const panel = fixture.debugElement.query(By.css('fd-shopping-list-items-panel'));
        panel.triggerEventHandler('itemQuantityChange', { itemId: item.id, amount });
        expect(facade.editItem).toHaveBeenCalledExactlyOnceWith(item.id, {
            name: item.name,
            amount,
            unit: item.unit,
            category: item.category,
            note: item.note,
        });
    });
});

function enterInlineAmount(fixture: ComponentFixture<ShoppingListPageComponent>, amount: number): HTMLInputElement {
    const host = fixture.nativeElement as HTMLElement;
    const edit = host.querySelector('.shopping-list__item-quantity button');
    assert.instanceOf(edit, HTMLButtonElement);
    edit.click();
    fixture.detectChanges();
    const input = host.querySelector('fd-shopping-amount-editor input');
    assert.instanceOf(input, HTMLInputElement);
    input.value = String(amount);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    return input;
}

describe('ShoppingListPageComponent inline quantity before leaving a list', () => {
    it('keeps invalid quantities on the original list when opening a link', async () => {
        const { fixture, facade, component } = await setupShoppingListPageAsync();
        facade.initialPage.set({ items: SHOPPING_LISTS, hasMore: false, nextPage: null });
        enterInlineAmount(fixture, 0);
        component['linkedListId'].set(entityId<'shopping-list'>(SECOND_LIST_ID));
        component['loadLinkedList']();
        expect(facade.selectList).not.toHaveBeenCalled();
        expect(facade.editItem).not.toHaveBeenCalled();
    });

    it('blocks item edits only while a different linked list is loading', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        facade.isChangingList.set(true);
        component['linkedListId'].set(SHOPPING_LIST.id);
        expect(component['isItemWorkspaceBusy']()).toBe(false);
        const target = entityId<'shopping-list'>(SECOND_LIST_ID);
        component['linkedListId'].set(target);
        expect(component['isItemWorkspaceBusy']()).toBe(true);
        facade.list.set({ ...SHOPPING_LIST, id: target });
        expect(component['isItemWorkspaceBusy']()).toBe(false);
    });
    it.each([false, true])('commits the amount before switching lists on mobile=%s', async mobile => {
        const { fixture, facade, dialogService, isMobile } = await setupShoppingListPageAsync();
        isMobile.set(mobile);
        fixture.detectChanges();
        enterInlineAmount(fixture, EDITED_EGG_QUANTITY);

        dialogService.open.mockReturnValueOnce({ afterClosed: () => of({ id: SECOND_LIST_ID }), close: vi.fn() });
        const host = fixture.nativeElement as HTMLElement;
        const target = host.querySelector(mobile ? '.shopping-list__picker button' : '.shopping-list__list-tab:last-child button');
        assert.instanceOf(target, HTMLButtonElement);
        target.click();

        expect(facade.editItem).toHaveBeenCalledExactlyOnceWith(
            SHOPPING_LIST_ITEM.id,
            expect.objectContaining({ amount: EDITED_EGG_QUANTITY }),
        );
        expect(facade.selectList).toHaveBeenCalledExactlyOnceWith(SECOND_LIST_ID);
        expect(facade.editItem).toHaveBeenCalledBefore(facade.selectList);
    });

    it('commits before requesting a new list', async () => {
        const { fixture, component, facade } = await setupShoppingListPageAsync();
        enterInlineAmount(fixture, EDITED_EGG_QUANTITY);
        component['createNewList']('Weekend');
        expect(facade.createNewList).toHaveBeenCalledExactlyOnceWith('Weekend');
        expect(facade.editItem).toHaveBeenCalledBefore(facade.createNewList);
    });

    it('protects the unsaved amount on unload and commits before the route guard flushes the list', async () => {
        const { fixture, component, facade } = await setupShoppingListPageAsync();
        enterInlineAmount(fixture, EDITED_EGG_QUANTITY);
        const unload = fixture.debugElement.query(By.directive(FdUiPreventUnloadDirective)).injector.get(FdUiPreventUnloadDirective);
        expect(unload.fdUiPreventUnload()).toBe(true);
        facade.saveBeforeLeaveAsync.mockResolvedValueOnce(false);
        expect(await component.saveBeforeLeaveAsync()).toBe(false);
        expect(facade.saveBeforeLeaveAsync).toHaveBeenCalledOnce();
        expect(facade.editItem).toHaveBeenCalledBefore(facade.saveBeforeLeaveAsync);
    });

    it('keeps an invalid amount in the editor while blocking list changes and bulk actions', async () => {
        const { fixture, facade, component, dialogService } = await setupShoppingListPageAsync();
        facade.items.set([SHOPPING_LIST_ITEM, { ...SHOPPING_LIST_ITEM, id: entityId<'shopping-list-item'>('bought'), isChecked: true }]);
        fixture.detectChanges();
        const input = enterInlineAmount(fixture, 0);
        await component['mergeDuplicatesAsync']();
        await component['clearPurchasedAsync']();
        expect(dialogService.open).not.toHaveBeenCalled();
        component['selectList'](entityId<'shopping-list'>(SECOND_LIST_ID));
        component['createNewList']();
        expect(await component.saveBeforeLeaveAsync()).toBe(false);
        fixture.detectChanges();
        expect(input.isConnected).toBe(true);
        expect(input.value).toBe('0');
        expect(facade.editItem).not.toHaveBeenCalled();
        expect(facade.selectList).not.toHaveBeenCalled();
        expect(facade.createNewList).not.toHaveBeenCalled();
        expect(facade.saveBeforeLeaveAsync).not.toHaveBeenCalled();
    });
});

describe('ShoppingListPageComponent form and item actions', () => {
    it('passes the product link to the item editor', async () => {
        const { component, facade, dialogService } = await setupShoppingListPageAsync();
        facade.items.set([{ ...SHOPPING_LIST_ITEM, productId: entityId<'product'>('product-1') }]);
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(undefined) });

        component['editItem'](SHOPPING_LIST_ITEM.id);

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(dialogService.open.mock.calls[0]?.[1]).toMatchObject({ data: { productId: 'product-1' } });
    });

    it('initializes facade and mirrors selected list/name into controls', async () => {
        const { component, facade } = await setupShoppingListPageAsync();

        expect(facade.initialize).toHaveBeenCalledOnce();
        expect(component['selectedListId']()).toBe(FIRST_LIST_ID);
    });

    it('delegates list select changes to facade', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        component['selectList'](entityId<'shopping-list'>(SECOND_LIST_ID));

        expect(facade.selectList).toHaveBeenCalledWith(SECOND_LIST_ID);
    });

    it('adds trimmed item draft and resets form', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        component['itemFormModel'].set({
            name: ' Milk ',
            amount: 2,
            unit: MeasurementUnit.ML,
            category: ' Dairy ',
            note: ' Carton ',
        });

        component['addItem']();

        expect(facade.addItem).toHaveBeenCalledWith({
            name: 'Milk',
            amount: 2,
            unit: MeasurementUnit.ML,
            category: 'Dairy',
            note: 'Carton',
        });
        expect(component['itemFormModel']().name).toBe('');
        expect(component['itemFormModel']().amount).toBeNull();
        expect(component['itemForm']().touched(), 'New shopping item draft must be untouched').toBe(false);
    });

    it('adds an item from quick add input submit', async () => {
        const { facade, fixture } = await setupShoppingListPageAsync();
        const host = fixture.nativeElement as HTMLElement;
        const nameInput = host.querySelector<HTMLInputElement>('.shopping-list__quick-add-input input');
        const submitButton = host.querySelector<HTMLButtonElement>('.shopping-list__quick-add-button button');

        if (nameInput === null || submitButton === null) {
            throw new Error('Expected quick add controls to exist.');
        }

        nameInput.value = 'Wine';
        nameInput.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();

        submitButton.click();

        expect(facade.addItem).toHaveBeenCalledWith({
            name: 'Wine',
            amount: null,
            unit: null,
            category: null,
            note: null,
        });
    });

    it('does not add invalid or blank items', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        component['itemFormModel'].set({ name: '   ', amount: null, unit: null, category: null, note: null });

        component['addItem']();

        expect(facade.addItem).not.toHaveBeenCalled();
    });

    it('delegates item remove and checked changes', async () => {
        const { component, facade } = await setupShoppingListPageAsync();

        component['removeItem'](SHOPPING_LIST_ITEM.id);
        component['toggleItemChecked'](SHOPPING_LIST_ITEM.id, true);

        expect(facade.removeItem).toHaveBeenCalledWith(SHOPPING_LIST_ITEM.id);
        expect(facade.toggleItemChecked).toHaveBeenCalledWith(SHOPPING_LIST_ITEM.id, true);
    });
});

describe('ShoppingListPageComponent API text limits', () => {
    it.each([
        { field: 'name' as const, limit: 256 },
        { field: 'category' as const, limit: 128 },
        { field: 'note' as const, limit: 512 },
    ])('keeps oversized $field out of the autosaved list', async ({ field, limit }) => {
        const { component, facade, fixture } = await setupShoppingListPageAsync();
        component['itemFormModel'].set({
            name: 'Milk',
            amount: null,
            unit: null,
            category: null,
            note: null,
            [field]: 'A'.repeat(limit + 1),
        });
        fixture.detectChanges();

        component['addItem']();

        expect(facade.addItem).not.toHaveBeenCalled();
        expect(component['itemForm'][field]().invalid()).toBe(true);
        expect(component['itemFormModel']()[field]).toHaveLength(limit + 1);
    });

    it('accepts text fields at the API limits', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        const item = {
            name: 'A'.repeat(SHOPPING_ITEM_API_LIMITS.name),
            amount: null,
            unit: null,
            category: 'B'.repeat(SHOPPING_ITEM_API_LIMITS.category),
            note: 'C'.repeat(SHOPPING_ITEM_API_LIMITS.note),
        };
        component['itemFormModel'].set(item);

        component['addItem']();

        expect(facade.addItem).toHaveBeenCalledWith(item);
    });
});

describe('ShoppingListPageComponent failed autosave', () => {
    it('keeps the list visible and exposes the retry action', async () => {
        const { facade, fixture } = await setupShoppingListPageAsync();
        facade.saveError.set(true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const alert = host.querySelector('fd-ui-inline-alert[role="alert"]');
        expect(alert?.textContent).toContain('SHOPPING_LIST.SAVE_ERROR');
        expect(host.querySelector('.shopping-list__items')).not.toBeNull();

        alert?.querySelector('button')?.click();

        expect(facade.retrySave).toHaveBeenCalledOnce();
    });
});

describe('ShoppingListPageComponent invalid quantity', () => {
    it.each([0, -1, INVALID_SHOPPING_AMOUNT_ABOVE_MAXIMUM])(
        'explains invalid quantity %s and accepts a localized decimal correction',
        async amount => {
            const { component, facade, fixture } = await setupShoppingListPageAsync();
            component['itemFormModel'].update(value => ({ ...value, name: 'Oats' }));
            fixture.detectChanges();
            const element = fixture.nativeElement as HTMLElement;
            const details = element.querySelector<HTMLButtonElement>('button[aria-label="SHOPPING_LIST.ADD_ITEM_DETAILS"]');
            if (details === null) {
                throw new Error('Missing shopping item details button');
            }
            details.click();
            fixture.detectChanges();
            const input = element.querySelector<HTMLInputElement>('.shopping-list__add-details input[inputmode="decimal"]');
            if (input === null) {
                throw new Error('Missing shopping quantity input');
            }
            input.value = String(amount);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('blur'));
            fixture.detectChanges();
            await fixture.whenStable();
            expect(element.querySelector('[role="alert"]')?.textContent).toContain('SHOPPING_LIST.AMOUNT_ERROR');
            expect(input.getAttribute('aria-invalid')).toBe('true');
            const form = element.querySelector('form.shopping-list__add-form');
            assert.instanceOf(form, HTMLFormElement);
            form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            expect(facade.addItem).not.toHaveBeenCalled();
            const correctedAmount = 1.5;
            input.value = correctedAmount.toLocaleString('ru-RU');
            input.dispatchEvent(new Event('input', { bubbles: true }));
            fixture.detectChanges();
            await fixture.whenStable();
            expect(component['itemFormModel']().amount).toBe(correctedAmount);
            expect(element.querySelector('[role="alert"]')).toBeNull();
            expect(input.getAttribute('aria-invalid')).not.toBe('true');
        },
    );

    it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('preserves invalid amount %s and does not submit it', async amount => {
        const { component, facade } = await setupShoppingListPageAsync();
        component['itemFormModel'].set({ name: 'Oats', amount, unit: null, category: null, note: null });
        component['addItem']();
        expect(facade.addItem).not.toHaveBeenCalled();
        expect(component['itemForm'].amount().invalid()).toBe(true);
        expect(component['itemFormModel']().amount).toBe(amount);
    });
});

describe('ShoppingListPageComponent native submit behavior', () => {
    it('prevents native quick add form submit when adding an item', async () => {
        const { component, facade, fixture } = await setupShoppingListPageAsync();
        component['itemFormModel'].update(value => ({ ...value, name: 'Bread' }));
        fixture.detectChanges();

        const form = (fixture.nativeElement as HTMLElement).querySelector('.shopping-list__add-form');
        expect(form).not.toBeNull();

        const submitEvent = new Event('submit', { bubbles: true, cancelable: true });
        const wasNotCancelled = form?.dispatchEvent(submitEvent);
        await fixture.whenStable();

        expect(wasNotCancelled).toBe(false);
        expect(submitEvent.defaultPrevented).toBe(true);
        expect(facade.addItem).toHaveBeenCalledWith({
            name: 'Bread',
            amount: null,
            unit: null,
            category: null,
            note: null,
        });
    });
});

describe('ShoppingListPageComponent browser navigation', () => {
    it.each([true, false])('requests unload confirmation only while unsaved=%s', async unsaved => {
        const { fixture } = await setupShoppingListPageAsync(unsaved);
        await fixture.whenStable();
        const unload = fixture.debugElement.query(By.directive(FdUiPreventUnloadDirective)).injector.get(FdUiPreventUnloadDirective);
        expect(unload.fdUiPreventUnload()).toBe(unsaved);
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(unsaved);
    });
});

describe('ShoppingListPageComponent list management', () => {
    it('enables clearing purchased when the only list has a checked item', async () => {
        const { facade, fixture } = await setupShoppingListPageAsync();
        facade.navigationLists.set([requiredItem(SHOPPING_LISTS, 0)]);
        await fixture.whenStable();
        fixture.detectChanges();

        const clear = openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.CLEAR_PURCHASED');
        expect(clear.disabled).toBe(true);

        facade.items.set([{ ...SHOPPING_LIST_ITEM, isChecked: true }]);
        fixture.detectChanges();
        expect(clear.disabled).toBe(false);
    });

    it('allows deleting the only list after confirmation from its menu', async () => {
        const { dialogService, facade, fixture } = await setupShoppingListPageAsync();
        facade.navigationLists.set([requiredItem(SHOPPING_LISTS, 0)]);
        await fixture.whenStable();
        fixture.detectChanges();

        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.DELETE_LIST_BUTTON').click();

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(facade.deleteListById).toHaveBeenCalledWith(FIRST_LIST_ID);
    });

    it('does not delete when confirmation is cancelled', async () => {
        const { dialogService, facade, fixture } = await setupShoppingListPageAsync();
        await fixture.whenStable();
        fixture.detectChanges();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });

        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.DELETE_LIST_BUTTON').click();

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(facade.deleteListById).not.toHaveBeenCalled();
    });

    it('confirms before clearing the only current list', async () => {
        const { dialogService, facade, fixture } = await setupShoppingListPageAsync();
        facade.navigationLists.set([requiredItem(SHOPPING_LISTS, 0)]);
        await fixture.whenStable();
        fixture.detectChanges();

        openShoppingMenu(fixture, 'COMMON.MORE_ACTIONS', 'SHOPPING_LIST.CLEAR_LIST_BUTTON').click();

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(facade.clearListById).toHaveBeenCalledWith(FIRST_LIST_ID);
    });

    it('confirms before clearing a list by id', async () => {
        const { component, dialogService, facade } = await setupShoppingListPageAsync();

        component['clearListById'](entityId<'shopping-list'>(FIRST_LIST_ID));

        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(facade.clearListById).toHaveBeenCalledWith(FIRST_LIST_ID);
    });

    it('switches between the mobile title picker and desktop navigation', async () => {
        const { fixture, isMobile } = await setupShoppingListPageAsync();
        const host = fixture.nativeElement as HTMLElement;
        isMobile.set(true);
        fixture.detectChanges();
        expect(host.querySelector('.shopping-list__picker:not([hidden])')?.textContent).toContain(SHOPPING_LIST.name);
        expect(host.querySelector('.shopping-list__rail:not([hidden])')).toBeNull();
        isMobile.set(false);
        fixture.detectChanges();
        expect(host.querySelector('.shopping-list__picker:not([hidden])')).toBeNull();
        expect(host.querySelector('.shopping-list__rail:not([hidden])')?.textContent).toContain(SHOPPING_LIST.name);
    });

    it('creates new list through facade', async () => {
        const { component, facade } = await setupShoppingListPageAsync();

        component['createNewList']();

        expect(facade.createNewList).toHaveBeenCalledOnce();
    });

    it('renames list through facade', async () => {
        const { component, facade } = await setupShoppingListPageAsync();

        component['renameListById'](entityId<'shopping-list'>(SECOND_LIST_ID), 'Weekend groceries');

        expect(facade.renameListById).toHaveBeenCalledWith(SECOND_LIST_ID, 'Weekend groceries');
    });
});

describe('Shopping list merge preview', () => {
    it('applies the preview only after confirmation', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        const original = [SHOPPING_LIST_ITEM, { ...SHOPPING_LIST_ITEM, id: entityId<'shopping-list-item'>('duplicate') }];
        facade.items.set(original);
        await component['mergeDuplicatesAsync']();
        expect(facade.applyConsolidation).toHaveBeenCalledWith(FIRST_LIST_ID, original, [expect.objectContaining({ amount: 24 })]);
    });
    it('leaves items unchanged when cancelled', async () => {
        const { component, facade, dialogService } = await setupShoppingListPageAsync();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        await component['mergeDuplicatesAsync']();
        expect(facade.applyConsolidation).not.toHaveBeenCalled();
    });
});

describe('Shopping list conflict confirmation', () => {
    it('offers a copy of a deleted list and requires confirmation to discard it', async () => {
        const { fixture, facade, dialogService } = await setupShoppingListPageAsync();
        facade.conflictListId.set(SHOPPING_LIST.id);
        facade.deletedListId.set(SHOPPING_LIST.id);
        fixture.detectChanges();
        const alert = fixture.debugElement.query(By.css('fd-ui-inline-alert[role="alert"]'));
        alert.triggerEventHandler('primaryAction');
        expect(facade.saveDraftAsCopy).toHaveBeenCalledOnce();
        expect(facade.reloadConflict).not.toHaveBeenCalled();
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        alert.triggerEventHandler('secondaryAction');
        expect(facade.discardDeletedDraft).not.toHaveBeenCalled();
        alert.triggerEventHandler('secondaryAction');
        expect(facade.discardDeletedDraft).toHaveBeenCalledOnce();
    });

    it('shows a reload action and preserves the draft when confirmation is cancelled', async () => {
        const { fixture, facade, dialogService } = await setupShoppingListPageAsync();
        facade.conflictListId.set(SHOPPING_LIST.id);
        dialogService.open.mockReturnValueOnce({ afterClosed: () => of(false) });
        fixture.detectChanges();
        const alert = fixture.debugElement.query(By.css('fd-ui-inline-alert[role="alert"]'));
        expect(alert).not.toBeNull();
        alert.triggerEventHandler('primaryAction');
        expect(dialogService.open).toHaveBeenCalledOnce();
        expect(facade.reloadConflict).not.toHaveBeenCalled();
        expect(facade.items()).toEqual([SHOPPING_LIST_ITEM]);
    });

    it('reloads the captured conflict target only after confirmation', async () => {
        const { component, facade } = await setupShoppingListPageAsync();
        facade.conflictListId.set(SHOPPING_LIST.id);
        component['resolveConflict']();
        expect(facade.reloadConflict).toHaveBeenCalledExactlyOnceWith(SHOPPING_LIST.id);
    });
});

describe('Shopping list actions across saves', () => {
    it('ignores a redundant empty quantity and allows adding the first amount', async () => {
        const { fixture, facade } = await setupShoppingListPageAsync();
        facade.items.set([{ ...SHOPPING_LIST_ITEM, amount: null }]);
        fixture.componentInstance['changeQuantity'](SHOPPING_LIST_ITEM.id, null);
        expect(facade.editItem).not.toHaveBeenCalled();
        fixture.componentInstance['changeQuantity'](SHOPPING_LIST_ITEM.id, 1);
        expect(facade.editItem).toHaveBeenCalledOnce();
    });

    it.each([false, true])('skips the merge preview when a save fails or the list changes after saving (%s)', async saved => {
        const { fixture, facade, dialogService } = await setupShoppingListPageAsync(true);
        enterInlineAmount(fixture, EDITED_EGG_QUANTITY);
        facade.saveBeforeLeaveAsync.mockResolvedValueOnce(saved);
        const pending = fixture.componentInstance['mergeDuplicatesAsync']();
        if (saved) {
            facade.list.set(null);
        }
        await pending;
        expect(facade.saveBeforeLeaveAsync).toHaveBeenCalledOnce();
        expect(dialogService.open).not.toHaveBeenCalled();
    });

    it('does not repeat purchases if the active list changes while saving', async () => {
        const { fixture, facade } = await setupShoppingListPageAsync(true);
        const pending = fixture.componentInstance['repeatPurchasesAsync']();
        facade.list.set(null);
        await pending;
        await fixture.componentInstance['repeatPurchasesAsync']();
        expect(facade.saveBeforeRepeatAsync).toHaveBeenCalledOnce();
        expect(facade.repeatPurchases).not.toHaveBeenCalled();
    });

    it('blocks both deletion recovery actions during an active save', async () => {
        const { fixture, facade, dialogService } = await setupShoppingListPageAsync();
        facade.deletedListId.set(SHOPPING_LIST.id);
        facade.isSaving.set(true);
        fixture.componentInstance['confirmDiscardDraft']();
        fixture.componentInstance['resolveConflict']();
        expect(dialogService.open).not.toHaveBeenCalled();
        expect(facade.saveDraftAsCopy).not.toHaveBeenCalled();
    });
});

it('keeps desktop navigation usable without ResizeObserver', async () => {
    vi.stubGlobal('ResizeObserver', undefined);
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const { component, isMobile } = await setupShoppingListPageAsync();
    expect(component['useTitlePicker']()).toBe(false);
    isMobile.set(true);
    expect(component['useTitlePicker']()).toBe(true);
});

it('switches to the title picker only below the two-column body width and releases the observer', async () => {
    const disconnect = vi.fn();
    type Entries = Array<{ contentRect: { width: number } }>;
    let resize = (entries: Entries): void => {
        throw new Error(`Observer missing for ${entries.length} entries`);
    };
    class BodyObserver {
        public constructor(private readonly notify: (entries: Entries) => void) {}
        public observe(target: Element): void {
            if (!target.matches('fd-page-body')) {
                return;
            }
            resize = this.notify;
        }
        public disconnect = disconnect;
        public unobserve = vi.fn();
    }
    vi.stubGlobal('ResizeObserver', BodyObserver);
    onTestFinished(() => {
        vi.unstubAllGlobals();
    });
    const { component, fixture } = await setupShoppingListPageAsync();
    const limit = 600;
    resize([{ contentRect: { width: limit - 1 } }]);
    expect(component['useTitlePicker']()).toBe(true);
    resize([]);
    expect(component['useTitlePicker']()).toBe(true);
    resize([{ contentRect: { width: limit } }]);
    expect(component['useTitlePicker']()).toBe(false);
    fixture.destroy();
    expect(disconnect).toHaveBeenCalled();
});
