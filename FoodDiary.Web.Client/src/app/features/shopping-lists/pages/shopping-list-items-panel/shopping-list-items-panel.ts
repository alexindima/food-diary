import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';
import { FdUiEmptyStateComponent } from 'fd-ui-kit/empty-state/fd-ui-empty-state';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import type { ShoppingListItemId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListItem } from '../../../../shared/models/shopping-list.data';
import { groupShoppingItems } from '../../lib/shopping-list-departments';
import type { ShoppingListItemFormModel, ShoppingListItemViewModel } from '../../lib/shopping-list-form.types';
import { SHOPPING_ITEM_CATEGORY_LIMIT, SHOPPING_ITEM_NAME_LIMIT, SHOPPING_ITEM_NOTE_LIMIT } from '../../lib/shopping-list-input.constants';
import { buildShoppingListItemViewModels, buildShoppingListUnitOptions, formatShoppingAmount } from '../../lib/shopping-list-item.mapper';
import { ShoppingAmountEditorComponent } from './shopping-amount-editor';

const CHECKED_SETTLE_MS = 300;

@Component({
    selector: 'fd-shopping-list-items-panel',
    imports: [
        NgTemplateOutlet,
        FdUiMenuComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
        FormField,
        FdUiFormDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiCheckboxComponent,
        FdUiEmptyStateComponent,
        ShoppingAmountEditorComponent,
    ],
    templateUrl: './shopping-list-items-panel.html',
    styleUrl: './shopping-list-items-panel.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingListItemsPanelComponent {
    private readonly translateService = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    protected readonly nameLimit = SHOPPING_ITEM_NAME_LIMIT;
    protected readonly categoryLimit = SHOPPING_ITEM_CATEGORY_LIMIT;
    protected readonly noteLimit = SHOPPING_ITEM_NOTE_LIMIT;
    private readonly addItemInput = viewChild.required<FdUiInputComponent>('addItemInput');
    private readonly purchasedToggle = viewChild<FdUiButtonComponent>('purchasedToggle');
    private readonly amountEditor = viewChild(ShoppingAmountEditorComponent);
    // eslint-disable-next-line local/prefer-protected-template-members -- The page checks this before closing a tab.
    public readonly hasDraftAmount = computed(() => {
        const editor = this.amountEditor();
        return editor !== undefined && editor.draftAmount() !== editor.amount();
    });
    protected readonly editingInvalid = computed(() => {
        const editor = this.amountEditor();
        return editor !== undefined && editor.draftAmount() === undefined;
    });
    private readonly activeLang = signal(this.translateService.getCurrentLang());
    private readonly listId = computed(() => this.items()[0]?.shoppingListId);
    protected readonly purchasedOpen = linkedSignal({ source: this.listId, computation: () => false });
    private readonly lastChecked = linkedSignal({ source: this.listId, computation: (): ShoppingListItemId | null => null });
    protected readonly undoItem = computed(() => this.purchasedItems().find(item => (item.clientId ?? item.id) === this.lastChecked()));
    protected readonly editingId = linkedSignal({ source: this.listId, computation: (): ShoppingListItemId | null => null });
    private readonly settlingIds = signal<ReadonlySet<ShoppingListItemId>>(new Set());
    private readonly settleTimers = new Map<ShoppingListItemId, ReturnType<typeof setTimeout>>();
    protected readonly pendingItems = computed(() =>
        this.itemViewModels().filter(item => !item.isChecked || this.settlingIds().has(item.clientId ?? item.id)),
    );
    protected readonly purchasedItems = computed(() =>
        this.itemViewModels().filter(item => item.isChecked && !this.settlingIds().has(item.clientId ?? item.id)),
    );
    protected readonly areDetailsVisible = signal(false);
    protected readonly detailsSummary = computed(() => {
        if (this.areDetailsVisible()) {
            return '';
        }
        const { amount, unit, category, note } = this.itemForm()().value();
        const language = this.activeLang();
        const translate = (key: string): string => this.translateService.instant(key);
        const parts: string[] = [];
        if (amount !== null) {
            const quantity = formatShoppingAmount(amount, unit, translate, language);
            parts.push(unit === null ? `${translate('SHOPPING_LIST.ADD_ITEM_AMOUNT')} ${quantity}` : quantity);
        } else if (unit !== null) {
            parts.push(`${translate('SHOPPING_LIST.ADD_ITEM_UNIT')} ${translate(`GENERAL.UNITS.${unit}`)}`);
        }
        if (category !== null && category.trim().length > 0) {
            parts.push(category.trim());
        }
        if (note !== null && note.trim().length > 0) {
            parts.push(translate('SHOPPING_LIST.ADD_ITEM_NOTE'));
        }
        return parts.join(' · ');
    });

    public readonly itemForm = input.required<FieldTree<ShoppingListItemFormModel>>();
    private readonly draftSubmitted = linkedSignal({ source: () => this.itemForm()().value(), computation: () => false });
    // Quick add refocuses the empty input after a successful submit. Blurring it alone isn't an attempt to add another item.
    protected readonly nameErrorOverride = computed(() => (this.draftSubmitted() || this.itemForm().name().dirty() ? null : ''));
    public readonly items = input.required<readonly ShoppingListItem[]>();
    public readonly isWorkspaceBusy = input(false);
    public readonly amountEditingBlocked = input(false);
    public readonly repeatBlocked = input(false);
    protected readonly amountDisabled = computed(() => this.isWorkspaceBusy() || this.amountEditingBlocked());
    protected readonly unitOptions = computed(() => {
        this.activeLang();
        return buildShoppingListUnitOptions(key => this.translateService.instant(key));
    });
    protected readonly itemViewModels = computed(() => {
        return buildShoppingListItemViewModels(
            this.items(),
            (key, params) => this.translateService.instant(key, params),
            this.activeLang(),
        );
    });
    protected readonly departments = computed(() => groupShoppingItems(this.pendingItems(), key => this.translateService.instant(key)));

    public readonly itemAdd = output();
    public readonly repeatPurchases = output();
    public readonly itemRemove = output<ShoppingListItemId>();
    public readonly itemEdit = output<ShoppingListItemId>();
    public readonly itemQuantityChange = output<{ itemId: ShoppingListItemId; amount: number | null }>();
    public readonly itemCheckedChange = output<{ itemId: ShoppingListItemId; checked: boolean }>();

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.settleTimers.forEach(timer => {
                clearTimeout(timer);
            });
        });
        this.translateService.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(event => {
            this.activeLang.set(event.lang);
        });
    }

    protected toggleChecked(item: ShoppingListItemViewModel, checked: boolean): void {
        this.commitDraftAmount();
        const key = item.clientId ?? item.id;
        this.lastChecked.set(checked ? key : null);
        clearTimeout(this.settleTimers.get(key));
        if (checked) {
            this.settlingIds.update(ids => new Set([...ids, key]));
            const timer = setTimeout(() => {
                const current = this.itemViewModels().find(row => (row.clientId ?? row.id) === key);
                this.focusMovedItem(current?.id ?? item.id);
                this.finishSettling(key);
            }, CHECKED_SETTLE_MS);
            this.settleTimers.set(key, timer);
        } else {
            this.focusMovedItem(item.id);
            this.finishSettling(key);
        }
        this.itemCheckedChange.emit({ itemId: item.id, checked });
    }

    protected undoPurchase(): void {
        const item = this.undoItem();
        if (item !== undefined) {
            this.toggleChecked(item, false);
            afterNextRender(
                () => {
                    this.focusCheckbox(item.id);
                },
                { injector: this.injector },
            );
        }
    }

    protected editQuantity(item: ShoppingListItemViewModel): void {
        if (this.amountDisabled() || item.id.startsWith('temp-') || !this.commitDraftAmount()) {
            return;
        }
        if ((item.amount ?? null) === null && (item.quantity.length > 0 || (item.unit?.trim() ?? '').length === 0)) {
            this.itemEdit.emit(item.id);
            return;
        }
        this.editingId.set(item.id);
    }

    protected togglePurchased(): void {
        if (this.commitDraftAmount()) {
            this.purchasedOpen.update(open => !open);
        }
    }

    // Moving a row destroys its editor. Save a valid draft before changing the group or focused item.
    // eslint-disable-next-line local/prefer-protected-template-members -- The page commits the editor before navigation via viewChild.
    public commitDraftAmount(): boolean {
        const id = this.editingId();
        if (id === null) {
            return true;
        }
        const item = this.itemViewModels().find(entry => entry.id === id);
        if (item === undefined) {
            this.editingId.set(null);
            return true;
        }
        const amount = this.amountEditor()?.draftAmount();
        if (amount === undefined) {
            this.amountEditor()?.focus();
            return false;
        }
        if (this.isWorkspaceBusy()) {
            return false;
        }
        this.closeQuantity(item, amount, false);
        return true;
    }

    protected closeQuantity(item: ShoppingListItemViewModel, amount?: number | null, restoreFocus = true): void {
        if (amount !== undefined && amount !== (item.amount ?? null) && !this.isWorkspaceBusy()) {
            this.itemQuantityChange.emit({ itemId: item.id, amount });
        }
        this.editingId.set(null);
        if (!restoreFocus) {
            return;
        }
        afterNextRender(
            () => {
                const button = [
                    ...this.host.nativeElement.querySelectorAll<HTMLButtonElement>('.shopping-list__item-quantity button'),
                ].find(entry => entry.closest('li')?.getAttribute('data-row-id') === item.id);
                button?.focus();
            },
            { injector: this.injector },
        );
    }

    private finishSettling(itemId: ShoppingListItemId): void {
        this.settlingIds.update(ids => new Set([...ids].filter(id => id !== itemId)));
        this.settleTimers.delete(itemId);
    }

    private focusCheckbox(itemId: ShoppingListItemId): void {
        const checkbox = [...this.host.nativeElement.querySelectorAll('fd-ui-checkbox[data-item-id]')]
            .find(item => item.getAttribute('data-item-id') === itemId)
            ?.querySelector<HTMLInputElement>('input[type="checkbox"]:not(:disabled)');
        (checkbox ?? this.purchasedToggle() ?? this.addItemInput()).focus();
    }

    private focusMovedItem(itemId: ShoppingListItemId): void {
        const focused = this.document.activeElement;
        const host = this.host.nativeElement;
        if (
            !(focused instanceof HTMLInputElement) ||
            !host.contains(focused) ||
            focused.closest('fd-ui-checkbox')?.getAttribute('data-item-id') !== itemId
        ) {
            return;
        }

        afterNextRender(
            () => {
                if (focused.isConnected || this.document.activeElement !== this.document.body) {
                    return;
                }
                this.focusCheckbox(itemId);
            },
            { injector: this.injector },
        );
    }

    protected toggleDetails(): void {
        this.areDetailsVisible.update(value => !value);
    }

    protected clearDetails(): void {
        const fields = this.itemForm();
        fields.amount().reset(null);
        fields.unit().reset(null);
        fields.category().reset(null);
        fields.note().reset(null);
        this.addItemInput().focus();
    }

    protected onItemFormSubmit(event: SubmitEvent): void {
        event.preventDefault();
        if (this.itemForm()().invalid()) {
            this.draftSubmitted.set(true);
            if (this.itemForm().amount().invalid() || this.itemForm().category().invalid() || this.itemForm().note().invalid()) {
                this.areDetailsVisible.set(true);
            }
            return;
        }
        this.itemAdd.emit();
    }
}
