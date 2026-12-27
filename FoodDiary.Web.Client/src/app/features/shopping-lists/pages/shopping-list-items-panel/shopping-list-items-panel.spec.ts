import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { type FieldTree, form, required } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it, onTestFinished, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { MeasurementUnit } from '../../../../shared/models/product.data';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListItem } from '../../../../shared/models/shopping-list.data';
import type { ShoppingListItemFormModel } from '../../lib/shopping-list-form.types';
import { ShoppingAmountEditorComponent } from './shopping-amount-editor';
import { ShoppingListItemsPanelComponent } from './shopping-list-items-panel';

const CHECKED_SETTLE_MS = 300;
const CHECKED_ITEM: ShoppingListItem = {
    id: entityId<'shopping-list-item'>('item-1'),
    shoppingListId: entityId<'shopping-list'>('list-1'),
    name: 'Milk',
    amount: 2,
    unit: 'l',
    category: 'Dairy',
    aisle: 'Dairy',
    note: null,
    isChecked: true,
    checkedOnUtc: null,
    sources: [],
    sortOrder: 1,
};

function createItemForm(): FieldTree<ShoppingListItemFormModel> {
    const model = signal<ShoppingListItemFormModel>({
        name: '',
        amount: null,
        unit: null,
        category: null,
        note: null,
    });

    return TestBed.runInInjectionContext(() =>
        form(model, path => {
            required(path.name);
        }),
    );
}

async function setupItemsPanelAsync(items: ShoppingListItem[] = [CHECKED_ITEM]): Promise<{
    component: ShoppingListItemsPanelComponent;
    fixture: ComponentFixture<ShoppingListItemsPanelComponent>;
}> {
    await TestBed.configureTestingModule({
        imports: [ShoppingListItemsPanelComponent],
        providers: [provideTranslateTesting(), provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(ShoppingListItemsPanelComponent);
    fixture.componentRef.setInput('itemForm', createItemForm());
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture };
}

describe('ShoppingListItemsPanelComponent', () => {
    it('renders the purchased toggle only when it has items', async () => {
        const { fixture } = await setupItemsPanelAsync([{ ...CHECKED_ITEM, isChecked: false }]);
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.shopping-list__purchased-toggle')).toBeNull();

        fixture.componentRef.setInput('items', [CHECKED_ITEM]);
        fixture.detectChanges();
        expect(element.querySelectorAll('.shopping-list__purchased-toggle')).toHaveLength(1);

        fixture.componentRef.setInput('items', [{ ...CHECKED_ITEM, isChecked: false }]);
        fixture.detectChanges();
        expect(element.querySelector('.shopping-list__purchased-toggle')).toBeNull();
    });

    it('separates purchased items and returns unchecked items to the shopping rows', async () => {
        const { component, fixture } = await setupItemsPanelAsync([
            CHECKED_ITEM,
            { ...CHECKED_ITEM, id: entityId<'shopping-list-item'>('pending'), isChecked: false },
        ]);
        expect(component['purchasedItems']().map(item => item.id)).toEqual(['item-1']);
        expect(component['pendingItems']().map(item => item.id)).toEqual(['pending']);
        fixture.componentRef.setInput('items', [{ ...CHECKED_ITEM, isChecked: false }]);
        fixture.detectChanges();
        expect(component['purchasedItems']()).toEqual([]);
        expect(requiredItem(component['pendingItems'](), 0).id).toBe('item-1');
    });

    it('exposes purchased group expansion on the focusable toggle', async () => {
        const { fixture } = await setupItemsPanelAsync();
        const element = fixture.nativeElement as HTMLElement;
        const toggle = element.querySelector<HTMLButtonElement>('.shopping-list__purchased-toggle button');
        if (toggle === null) {
            throw new Error('Purchased group toggle is missing');
        }
        expect(toggle.getAttribute('aria-expanded')).toBe('false');
        expect(element.querySelectorAll('.shopping-list__purchased li')).toHaveLength(0);
        toggle.click();
        fixture.detectChanges();
        expect(toggle.getAttribute('aria-expanded')).toBe('true');
        expect(element.querySelectorAll('.shopping-list__purchased li')).toHaveLength(1);
    });

    it('builds localized unit options and item view models', async () => {
        const { component } = await setupItemsPanelAsync();

        expect(component['unitOptions']().length).toBeGreaterThan(0);
        expect(component['itemViewModels']()[0]).toMatchObject({
            id: CHECKED_ITEM.id,
            name: CHECKED_ITEM.name,
            isChecked: true,
        });
        expect(requiredItem(component['itemViewModels'](), 0).quantity).toContain('2');
    });

    it('emits add, remove, and checked change events', async () => {
        const { component } = await setupItemsPanelAsync();
        const addSpy = vi.fn();
        const removeSpy = vi.fn();
        const checkedSpy = vi.fn();
        component.itemAdd.subscribe(addSpy);
        component.itemRemove.subscribe(removeSpy);
        component.itemCheckedChange.subscribe(checkedSpy);

        component.itemAdd.emit();
        component.itemRemove.emit(CHECKED_ITEM.id);
        component.itemCheckedChange.emit({ itemId: CHECKED_ITEM.id, checked: false });

        expect(addSpy).toHaveBeenCalledOnce();
        expect(removeSpy).toHaveBeenCalledWith(CHECKED_ITEM.id);
        expect(checkedSpy).toHaveBeenCalledWith({ itemId: CHECKED_ITEM.id, checked: false });
    });

    it('renders empty state view model for empty items', async () => {
        const { component, fixture } = await setupItemsPanelAsync([]);

        expect(component['itemViewModels']()).toEqual([]);
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.shopping-list__purchased-toggle')).toBeNull();
        expect(element.querySelector<HTMLInputElement>('.shopping-list__quick-add-input input')?.placeholder).toBe(
            'SHOPPING_LIST.ADD_ITEM_NAME_PLACEHOLDER',
        );
    });
});

describe('ShoppingListItemsPanelComponent quick-add details', () => {
    it('shows active collapsed details and clears only the options without submitting the item', async () => {
        const { fixture, component } = await setupItemsPanelAsync([]);
        const host = fixture.nativeElement as HTMLElement;
        const summary = host.querySelector<HTMLElement>('.shopping-list__details-summary');
        if (summary === null) {
            throw new Error('Missing quick-add summary');
        }
        const toggle = buttonIn('.shopping-list__details-button button', host);
        const submit = buttonIn('.shopping-list__quick-add-button button', host);
        const add = vi.fn();
        component.itemAdd.subscribe(add);
        expect(summary.hidden).toBe(true);
        toggle.click();
        fixture.detectChanges();
        const draft = { name: 'Milk 1.5 l', amount: 2, unit: MeasurementUnit.PCS, category: 'Dairy', note: 'Buy chilled' };
        component.itemForm()().value.set(draft);
        fixture.detectChanges();
        expect(summary.hidden).toBe(true);
        toggle.click();
        fixture.detectChanges();
        expect(component.itemForm()().value()).toEqual(draft);
        expect(summary.hidden).toBe(false);
        expect(submit.getAttribute('aria-describedby')).toContain('shopping-item-summary');
        expect(summary.textContent).toContain('2');
        expect(summary.textContent).toContain('PCS');
        expect(summary.textContent).toContain('Dairy');
        expect(summary.textContent).toContain('SHOPPING_LIST.ADD_ITEM_NOTE');
        expect(summary.textContent).not.toContain(draft.note);
        buttonIn('.shopping-list__clear-details button', host).click();
        fixture.detectChanges();
        expect(component.itemForm()().value()).toEqual({ name: draft.name, amount: null, unit: null, category: null, note: null });
        expect(summary.hidden).toBe(true);
        expect(submit.getAttribute('aria-describedby') ?? '').not.toContain('shopping-item-summary');
        expect(document.activeElement).toBe(host.querySelector('.shopping-list__quick-add-input input'));
        expect(add).not.toHaveBeenCalled();
    });

    it('identifies amount-only and unit-only overrides when a draft is restored', async () => {
        const { fixture, component } = await setupItemsPanelAsync([]);
        const fields = component.itemForm();
        const fractionalAmount = 2.5;
        fields.amount().value.set(fractionalAmount);
        const translate = TestBed.inject(TranslateService);
        translate.use('ru');
        fixture.detectChanges();
        expect(component['detailsSummary']()).toContain('2,5');
        translate.use('en');
        fixture.detectChanges();
        expect(component['detailsSummary']()).toContain('2.5');
        fields.amount().value.set(null);
        fields.unit().value.set(MeasurementUnit.ML);
        fixture.detectChanges();
        expect(component['detailsSummary']()).toContain('ML');
    });
});

describe('ShoppingListItemsPanelComponent departments and quantities', () => {
    const pending = { ...CHECKED_ITEM, isChecked: false };

    it('groups by normalized department and keeps unclassified items last', async () => {
        const { component } = await setupItemsPanelAsync([
            { ...pending, id: entityId<'shopping-list-item'>('a'), category: null, aisle: null },
            { ...pending, id: entityId<'shopping-list-item'>('b'), category: ' Cold   shelf ' },
            { ...pending, id: entityId<'shopping-list-item'>('c'), category: null, aisle: 'COLD shelf' },
            CHECKED_ITEM,
        ]);
        expect(component['departments']().map(group => [group.label, group.items.map(item => item.id)])).toEqual([
            ['Cold shelf', ['b', 'c']],
            ['SHOPPING_LIST.UNCATEGORIZED', ['a']],
        ]);
    });

    it('edits a decimal amount with a comma and allows a fractional step before saving', async () => {
        const { component, fixture } = await setupItemsPanelAsync([{ ...pending, amount: 2.5 }]);
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.itemQuantityChange.subscribe(save);
        buttonIn('.shopping-list__item-quantity button', host).click();
        fixture.detectChanges();
        const input = host.querySelector<HTMLInputElement>('fd-shopping-amount-editor input');
        if (input === null) {
            throw new Error('Quantity editor is missing');
        }
        input.value = '2,51234';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        buttonIn('fd-shopping-amount-editor button[aria-label="SHOPPING_LIST.INCREASE"]', host).click();
        fixture.detectChanges();
        expect(save).not.toHaveBeenCalled();
        buttonIn('fd-shopping-amount-editor button[type="submit"]', host).click();
        fixture.detectChanges();
        expect(save).toHaveBeenCalledExactlyOnceWith({ itemId: pending.id, amount: 2.61234 });
        expect(document.activeElement).toBe(buttonIn('.shopping-list__item-quantity button', host));
    });

    it('keeps invalid quantities out of the list and cancels on Escape', async () => {
        const { component, fixture } = await setupItemsPanelAsync([pending]);
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.itemQuantityChange.subscribe(save);
        buttonIn('.shopping-list__item-quantity button', host).click();
        fixture.detectChanges();
        const input = host.querySelector<HTMLInputElement>('fd-shopping-amount-editor input');
        if (input === null) {
            throw new Error('Quantity editor is missing');
        }
        input.value = '0';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        fixture.detectChanges();
        buttonIn('fd-shopping-amount-editor button[type="submit"]', host).click();
        fixture.detectChanges();
        expect(host.querySelector('fd-shopping-amount-editor [role="alert"]')?.textContent).toContain('SHOPPING_LIST.AMOUNT_ERROR');
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        fixture.detectChanges();
        expect(host.querySelector('fd-shopping-amount-editor')).toBeNull();
        expect(save).not.toHaveBeenCalled();
    });

    it('opens the full editor to choose a quantity with its unit for a bare item', async () => {
        const { component, fixture } = await setupItemsPanelAsync([{ ...pending, amount: null, unit: null }]);
        const host = fixture.nativeElement as HTMLElement;
        const edit = vi.fn();
        component.itemEdit.subscribe(edit);
        buttonIn('.shopping-list__item-quantity button', host).click();
        fixture.detectChanges();
        expect(edit).toHaveBeenCalledExactlyOnceWith(pending.id);
        expect(host.querySelector('fd-shopping-amount-editor')).toBeNull();
    });
});

describe('ShoppingListItemsPanelComponent editing another row', () => {
    it.each(['quantity', 'checkbox'])('keeps the draft when clicking another %s', async action => {
        const pending = { ...CHECKED_ITEM, isChecked: false };
        const other = { ...pending, id: entityId<'shopping-list-item'>('other') };
        const { component, fixture } = await setupItemsPanelAsync([pending, other]);
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.itemQuantityChange.subscribe(save);
        buttonIn('.shopping-list__item-quantity button', host).click();
        fixture.detectChanges();
        buttonIn('fd-shopping-amount-editor button[aria-label="SHOPPING_LIST.INCREASE"]', host).click();
        fixture.detectChanges();
        const row = '[data-row-id="other"]';
        if (action === 'checkbox') {
            checkboxIn(row, host).click();
        } else {
            buttonIn(`${row} .shopping-list__item-quantity button`, host).click();
        }
        fixture.detectChanges();
        expect(save).toHaveBeenCalledExactlyOnceWith({ itemId: pending.id, amount: 3 });
        expect(component['editingId']()).toBe(action === 'checkbox' ? null : other.id);
    });
});

describe('ShoppingListItemsPanelComponent localization', () => {
    it('updates fractional quantities when the interface language changes', async () => {
        const { fixture } = await setupItemsPanelAsync([{ ...CHECKED_ITEM, amount: 2.5, isChecked: false }]);
        const translateService = TestBed.inject(TranslateService);
        const element = fixture.nativeElement as HTMLElement;
        translateService.use('ru');
        fixture.detectChanges();
        expect(element.querySelector('.shopping-list__item-quantity')?.textContent.trim()).toBe('2,5 l');
        translateService.use('en');
        fixture.detectChanges();
        expect(element.querySelector('.shopping-list__item-quantity')?.textContent.trim()).toBe('2.5 l');
    });
});

describe('ShoppingListItemsPanelComponent focus after moving an item', () => {
    it.each([true, false])('focuses the same item when its purchased state becomes %s', async checked => {
        const { fixture, component } = await setupItemsPanelAsync([{ ...CHECKED_ITEM, isChecked: !checked }]);
        component['purchasedOpen'].set(true);
        fixture.detectChanges();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const host = fixture.nativeElement as HTMLElement;
        component.itemCheckedChange.subscribe(event => {
            fixture.componentRef.setInput('items', [{ ...CHECKED_ITEM, isChecked: event.checked }]);
        });
        const source = checkboxIn(checked ? '.shopping-list__items' : '.shopping-list__purchased', host);
        source.focus();
        source.click();
        fixture.detectChanges();
        vi.advanceTimersByTime(CHECKED_SETTLE_MS);
        fixture.detectChanges();

        const destination = checkboxIn(checked ? '.shopping-list__purchased' : '.shopping-list__items', host);
        expect(source.isConnected).toBe(false);
        expect(destination.checked).toBe(checked);
        expect(document.activeElement).toBe(destination);
    });

    it('leaves focus where the user moved it before the checked item settles', async () => {
        const { fixture, component } = await setupItemsPanelAsync([{ ...CHECKED_ITEM, isChecked: false }]);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const host = fixture.nativeElement as HTMLElement;
        component.itemCheckedChange.subscribe(() => {
            fixture.componentRef.setInput('items', [CHECKED_ITEM]);
        });
        const source = checkboxIn('.shopping-list__items', host);
        source.focus();
        source.click();
        fixture.detectChanges();
        const outside = host.querySelector<HTMLInputElement>('.shopping-list__quick-add-input input');
        outside?.focus();
        vi.advanceTimersByTime(CHECKED_SETTLE_MS);
        fixture.detectChanges();

        expect(source.isConnected).toBe(false);
        expect(document.activeElement).toBe(outside);
    });
});

describe('ShoppingListItemsPanelComponent focus with a changing list', () => {
    it.each([true, false])('moves focus to the add field only if the original item is removed (%s)', async removed => {
        const pending = { ...CHECKED_ITEM, isChecked: false };
        const { fixture } = await setupItemsPanelAsync([pending]);
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        const host = fixture.nativeElement as HTMLElement;
        const source = checkboxIn('.shopping-list__items', host);
        source.focus();
        source.click();
        fixture.detectChanges();
        vi.advanceTimersByTime(CHECKED_SETTLE_MS);
        if (removed) {
            fixture.componentRef.setInput('items', []);
        }
        fixture.detectChanges();

        const addInput = host.querySelector<HTMLInputElement>('.shopping-list__quick-add-input input');
        expect(source.isConnected).toBe(!removed);
        expect(document.activeElement).toBe(removed ? addInput : source);
    });
});

it('focuses the purchased toggle when the moved checkbox is in a collapsed group', async () => {
    const pending = { ...CHECKED_ITEM, id: entityId<'shopping-list-item'>('pending'), isChecked: false };
    const { fixture, component } = await setupItemsPanelAsync([pending, CHECKED_ITEM]);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(() => {
        vi.useRealTimers();
    });
    const host = fixture.nativeElement as HTMLElement;
    const toggle = buttonIn('.shopping-list__purchased-toggle button', host);
    component.itemCheckedChange.subscribe(event => {
        fixture.componentRef.setInput('items', [{ ...pending, isChecked: event.checked }, CHECKED_ITEM]);
    });

    const source = checkboxIn('.shopping-list__items', host);
    source.focus();
    source.click();
    fixture.detectChanges();
    vi.advanceTimersByTime(CHECKED_SETTLE_MS);
    fixture.detectChanges();

    expect(source.isConnected).toBe(false);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    buttonIn('.shopping-list__undo button', host).click();
    fixture.detectChanges();
    expect(document.activeElement).toBe(checkboxIn('.shopping-list__items', host));
    expect(component['undoItem']()).toBeUndefined();
});

function buttonIn(selector: string, host: HTMLElement): HTMLButtonElement {
    const button = host.querySelector<HTMLButtonElement>(selector);
    if (button === null) {
        throw new Error(`Expected button for ${selector}`);
    }
    return button;
}

function checkboxIn(selector: string, host: HTMLElement): HTMLInputElement {
    const checkbox = host.querySelector<HTMLInputElement>(`${selector} input[type="checkbox"]`);
    if (checkbox === null) {
        throw new Error(`Expected a checkbox in ${selector}`);
    }
    return checkbox;
}

describe('Shopping quantity limits and recovery', () => {
    const item = { ...CHECKED_ITEM, isChecked: false };
    it.each([
        { unit: MeasurementUnit.G, amount: 20, expected: 30 },
        { unit: MeasurementUnit.ML, amount: 100, expected: 150 },
        { unit: MeasurementUnit.G, amount: null, expected: 1 },
    ])('uses the unit and current amount for an increment from $amount $unit', async ({ unit, amount, expected }) => {
        const { component, fixture } = await setupItemsPanelAsync([{ ...item, unit, amount }]);
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.itemQuantityChange.subscribe(save);
        buttonIn('.shopping-list__item-quantity button', host).click();
        fixture.detectChanges();
        buttonIn('fd-shopping-amount-editor button[aria-label="SHOPPING_LIST.INCREASE"]', host).click();
        fixture.detectChanges();
        expect(component.commitDraftAmount()).toBe(true);
        expect(save).toHaveBeenCalledExactlyOnceWith({ itemId: item.id, amount: expected });
    });

    it('preserves the editor when the workspace becomes busy and drops a vanished row without saving', async () => {
        const { component, fixture } = await setupItemsPanelAsync([item]);
        const host = fixture.nativeElement as HTMLElement;
        const save = vi.fn();
        component.itemQuantityChange.subscribe(save);
        buttonIn('.shopping-list__item-quantity button', host).click();
        fixture.detectChanges();
        fixture.componentRef.setInput('isWorkspaceBusy', true);
        fixture.detectChanges();
        const open = component['purchasedOpen']();
        component['togglePurchased']();
        expect(component['purchasedOpen']()).toBe(open);
        expect(component.commitDraftAmount()).toBe(false);
        fixture.componentRef.setInput('items', []);
        expect(component.commitDraftAmount()).toBe(true);
        expect(save).not.toHaveBeenCalled();
    });

    it('ignores stale quantity clicks and undo after a checked item is removed during the animation', async () => {
        const { component, fixture } = await setupItemsPanelAsync([item]);
        const row = requiredItem(component['itemViewModels'](), 0);
        const changed = vi.fn();
        component.itemCheckedChange.subscribe(changed);
        fixture.componentRef.setInput('amountEditingBlocked', true);
        component['editQuantity'](row);
        expect(component['editingId']()).toBeNull();
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        onTestFinished(() => {
            vi.useRealTimers();
        });
        component['toggleChecked'](row, true);
        fixture.componentRef.setInput('items', []);
        vi.advanceTimersByTime(CHECKED_SETTLE_MS);
        component['undoPurchase']();
        expect(changed).toHaveBeenCalledOnce();
    });
});

it('drops a stale draft if the edited row disappeared before list navigation', async () => {
    const { component, fixture } = await setupItemsPanelAsync([{ ...CHECKED_ITEM, isChecked: false }]);
    const save = vi.fn();
    component.itemQuantityChange.subscribe(save);
    buttonIn('.shopping-list__item-quantity button', fixture.nativeElement as HTMLElement).click();
    fixture.detectChanges();
    expect(component['editingId']()).toBe(CHECKED_ITEM.id);
    const replacement = { ...CHECKED_ITEM, id: entityId<'shopping-list-item'>('replacement') };
    fixture.componentRef.setInput('items', [replacement]);
    expect(component.commitDraftAmount()).toBe(true);
    expect(component['editingId']()).toBeNull();
    expect(save).not.toHaveBeenCalled();
});
it('ignores a stale decrement once the minimum amount is reached', () => {
    TestBed.configureTestingModule({ imports: [ShoppingAmountEditorComponent], providers: [provideTranslateTesting()] });
    const fixture = TestBed.createComponent(ShoppingAmountEditorComponent);
    fixture.componentRef.setInput('amount', 1);
    fixture.detectChanges();
    const editor = fixture.componentInstance;
    expect(editor['previous']()).toBeNull();
    editor['adjust'](editor['previous']());
    expect(editor.draftAmount()).toBe(1);
});
