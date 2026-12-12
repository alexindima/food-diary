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
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import type { ShoppingListItemId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListItem } from '../../../../shared/models/shopping-list.data';
import type { ShoppingListItemFormModel } from '../../lib/shopping-list-form.types';
import { SHOPPING_ITEM_CATEGORY_LIMIT, SHOPPING_ITEM_NAME_LIMIT, SHOPPING_ITEM_NOTE_LIMIT } from '../../lib/shopping-list-input.constants';
import { buildShoppingListItemViewModels, buildShoppingListUnitOptions } from '../../lib/shopping-list-item.mapper';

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
    ],
    templateUrl: './shopping-list-items-panel.html',
    styleUrl: '../shopping-list-page/shopping-list-page.scss',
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
    private readonly activeLang = signal(this.translateService.getCurrentLang());
    protected readonly purchasedOpen = signal(true);
    private readonly settlingIds = signal<ReadonlySet<ShoppingListItemId>>(new Set());
    private readonly settleTimers = new Set<ReturnType<typeof setTimeout>>();
    protected readonly pendingItems = computed(() =>
        this.itemViewModels().filter(item => !item.isChecked || this.settlingIds().has(item.id)),
    );
    protected readonly purchasedItems = computed(() =>
        this.itemViewModels().filter(item => item.isChecked && !this.settlingIds().has(item.id)),
    );
    protected readonly areDetailsVisible = signal(false);

    public readonly itemForm = input.required<FieldTree<ShoppingListItemFormModel>>();
    public readonly items = input.required<readonly ShoppingListItem[]>();
    public readonly isWorkspaceBusy = input(false);
    protected readonly unitOptions = computed(() => {
        this.activeLang();
        return buildShoppingListUnitOptions(key => this.translateService.instant(key));
    });
    protected readonly itemViewModels = computed(() => {
        return buildShoppingListItemViewModels(this.items(), key => this.translateService.instant(key), this.activeLang());
    });

    public readonly itemAdd = output();
    public readonly itemRemove = output<ShoppingListItemId>();
    public readonly itemEdit = output<ShoppingListItemId>();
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

    protected toggleChecked(itemId: ShoppingListItemId, checked: boolean): void {
        if (checked) {
            this.settlingIds.update(ids => new Set([...ids, itemId]));
            const timer = setTimeout(() => {
                this.focusMovedItem(itemId);
                this.settlingIds.update(ids => new Set([...ids].filter(id => id !== itemId)));
                this.settleTimers.delete(timer);
            }, CHECKED_SETTLE_MS);
            this.settleTimers.add(timer);
        } else {
            this.focusMovedItem(itemId);
        }
        this.itemCheckedChange.emit({ itemId, checked });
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
                const checkbox = [...host.querySelectorAll('fd-ui-checkbox[data-item-id]')]
                    .find(item => item.getAttribute('data-item-id') === itemId)
                    ?.querySelector<HTMLInputElement>('input[type="checkbox"]:not(:disabled)');
                (checkbox ?? this.purchasedToggle() ?? this.addItemInput()).focus();
            },
            { injector: this.injector },
        );
    }

    protected toggleDetails(): void {
        this.areDetailsVisible.update(value => !value);
    }

    protected onItemFormSubmit(event: SubmitEvent): void {
        event.preventDefault();
        if (this.itemForm()().invalid()) {
            return;
        }
        this.itemAdd.emit();
    }
}
