import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    type ElementRef,
    inject,
    input,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective, FdUiFocusWhenDirective, FdUiTextEnterDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiMenuComponent } from 'fd-ui-kit/menu/fd-ui-menu';
import { FdUiMenuDividerComponent } from 'fd-ui-kit/menu/fd-ui-menu-divider';
import { FdUiMenuItemComponent } from 'fd-ui-kit/menu/fd-ui-menu-item';
import { FdUiMenuTriggerDirective } from 'fd-ui-kit/menu/fd-ui-menu-trigger.directive';
import { finalize } from 'rxjs';

import type { ShoppingListId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListPage, ShoppingListSummary } from '../../../../shared/models/shopping-list.data';
import { ShoppingListBrowserComponent } from '../../components/shopping-list-browser/shopping-list-browser';
import {
    type ShoppingListBrowserData,
    ShoppingListBrowserDialogComponent,
    type ShoppingListBrowserResult,
} from '../../dialogs/shopping-list-browser-dialog/shopping-list-browser-dialog';
import { SHOPPING_LIST_NAME_LIMIT } from '../../lib/shopping-list-input.constants';

const QUICK_LIST_LIMIT = 6;
const LIST_SEARCH_THRESHOLD = 3;
const PERCENT_SCALE = 100;

@Component({
    selector: 'fd-shopping-list-manage-controls',
    imports: [
        FdUiCardSurfaceDirective,
        FdUiFocusWhenDirective,
        FdUiTextEnterDirective,
        TranslatePipe,
        ShoppingListBrowserComponent,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiHintDirective,
        FdUiIconComponent,
        FdUiMenuComponent,
        FdUiMenuDividerComponent,
        FdUiMenuItemComponent,
        FdUiMenuTriggerDirective,
    ],
    templateUrl: './shopping-list-manage-controls.html',
    styleUrl: './shopping-list-manage-controls.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingListManageControlsComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly slots = signal<ShoppingListId[]>([]);
    private readonly recency = signal<ShoppingListId[]>([]);
    private readonly tabNames = viewChildren<ElementRef<HTMLElement>>('tabName');
    protected readonly tabHints = signal<ReadonlyArray<string | null>>([]);

    public readonly selectedListId = input.required<ShoppingListId | null>();
    public readonly initialPage = input<ShoppingListPage | null>(null);
    protected readonly maxNameLength = SHOPPING_LIST_NAME_LIMIT;
    public readonly lists = input.required<readonly ShoppingListSummary[]>();
    public readonly isLoading = input.required<boolean>();
    public readonly hasConflict = input(false);
    public readonly isSaving = input(false);
    public readonly canDeleteList = input.required<boolean>();
    public readonly isMobile = input(false);
    public readonly renameRequestedListId = input<ShoppingListId | null>(null);
    private readonly isSelectionBlocked = computed(() => this.isLoading() || this.hasConflict());
    protected readonly isBusy = computed(() => this.isSelectionBlocked() || this.isSaving());
    protected readonly selectedList = computed(() => this.lists().find(list => list.id === this.selectedListId()));
    protected readonly quickLists = computed(() => {
        const available = this.lists();
        const ids = [...this.slots(), ...available.map(list => list.id)];
        return [...new Set(ids)]
            .map(id => available.find(list => list.id === id))
            .filter((list): list is ShoppingListSummary => list !== undefined)
            .slice(0, QUICK_LIST_LIMIT);
    });
    protected readonly listsCount = computed(() => this.lists().length);
    protected readonly canBrowse = computed(() => this.listsCount() > LIST_SEARCH_THRESHOLD || this.initialPage()?.hasMore === true);
    protected readonly showPicker = computed(() => this.isMobile() && (this.listsCount() > 1 || this.initialPage()?.hasMore === true));
    protected readonly progress = computed(() => {
        const current = this.selectedList();
        if (current === undefined) {
            return null;
        }
        const total = current.itemsCount;
        const remaining = current.remainingCount ?? total;
        const checked = total - remaining;
        return {
            total,
            checked,
            remainingLabel: remaining > 0 ? ` ${remaining}` : '',
            percent: total > 0 ? (checked * PERCENT_SCALE) / total : 0,
            status: total === 0 ? 'SHOPPING_LIST.EMPTY_TITLE' : remaining > 0 ? 'SHOPPING_LIST.REMAINING_ITEMS' : 'SHOPPING_LIST.ALL_DONE',
        };
    });
    protected readonly editingListId = linkedSignal<boolean, ShoppingListId | null>({
        source: this.hasConflict,
        computation: (hasConflict, previous) => (hasConflict ? (previous?.value ?? null) : null),
    });
    protected readonly renameDraft = signal('');

    public readonly mergeDuplicates = output();
    public readonly listSelected = output<ShoppingListId>();
    public readonly createList = output<string | void>();
    public readonly canClearPurchased = input(false);
    public readonly clearPurchased = output();
    public readonly clearListById = output<ShoppingListId>();
    public readonly deleteListById = output<ShoppingListId>();
    public readonly renameListById = output<{ listId: ShoppingListId; name: string }>();
    public readonly renameRequestHandled = output<ShoppingListId>();

    public constructor() {
        afterRenderEffect({
            read: onCleanup => {
                if (this.isMobile()) {
                    return;
                }
                // Track renames even when Angular reuses the same tab elements.
                this.quickLists();
                const labels = this.tabNames().map(label => label.nativeElement);
                const measure = (): void => {
                    this.tabHints.set(labels.map(label => (label.scrollHeight > label.clientHeight ? label.textContent : null)));
                };
                measure();
                if (typeof ResizeObserver !== 'undefined') {
                    const observer = new ResizeObserver(measure);
                    for (const label of labels) {
                        observer.observe(label);
                    }
                    onCleanup(() => {
                        observer.disconnect();
                    });
                }
            },
        });
        effect(() => {
            const id = this.selectedListId();
            const available = this.lists();
            if (id !== null && available.some(list => list.id === id)) {
                untracked(() => {
                    this.recordUse(id);
                });
            }
        });
        effect(() => {
            const requestedListId = this.renameRequestedListId();
            if (requestedListId === null || this.editingListId() === requestedListId) {
                return;
            }

            const list = this.lists().find(entry => entry.id === requestedListId);
            if (list === undefined) {
                return;
            }

            this.startRename(list);
            this.renameRequestHandled.emit(requestedListId);
        });
    }

    protected selectList(listId: ShoppingListId): void {
        // A list chosen from an open picker can wait for the current autosave in the facade.
        if (this.isSelectionBlocked() || listId === this.selectedListId()) {
            return;
        }

        this.recordUse(listId);
        this.listSelected.emit(listId);
    }

    private recordUse(id: ShoppingListId): void {
        const slots: ShoppingListId[] = this.quickLists().map(list => list.id);
        if (!slots.includes(id)) {
            const recency = this.recency();
            const unused = [...slots].reverse().find(entry => !recency.includes(entry));
            const replacement = unused ?? [...recency].reverse().find(entry => slots.includes(entry));
            const index = slots.findIndex(entry => entry === replacement);
            slots.splice(Math.max(0, index), 1, id);
        }
        this.slots.set(slots);
        this.recency.update(ids => [id, ...ids.filter(entry => entry !== id)]);
    }

    protected openMobileLists(): void {
        if (!this.isMobile()) {
            return;
        }
        const dialog = this.dialogs.open<ShoppingListBrowserDialogComponent, ShoppingListBrowserData, ShoppingListBrowserResult>(
            ShoppingListBrowserDialogComponent,
            {
                preset: 'form',
                autoFocus: 'dialog',
                data: { lists: this.lists, initialPage: this.initialPage, selectedId: this.selectedListId() },
            },
        );
        const unregisterClose = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        dialog
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef), finalize(unregisterClose))
            .subscribe(result => {
                if (result !== undefined) {
                    if ('create' in result) {
                        this.createList.emit(result.name);
                    } else {
                        this.selectList(result.id);
                    }
                }
            });
    }

    protected startRename(list: ShoppingListSummary): void {
        this.editingListId.set(list.id);
        this.renameDraft.set(list.name);
    }

    protected saveRename(listId: ShoppingListId): void {
        if (this.editingListId() !== listId) {
            return;
        }

        const name = this.renameDraft().trim();
        if (name.length === 0) {
            return;
        }

        const list = this.lists().find(entry => entry.id === listId);
        if (list !== undefined && name !== list.name) {
            if (this.isBusy()) {
                return;
            }
            this.renameListById.emit({ listId, name });
        }
        this.editingListId.set(null);
    }

    protected cancelRename(): void {
        this.editingListId.set(null);
    }
}
