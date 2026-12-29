import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, map, type Observable, of, switchMap, throwError } from 'rxjs';

import { createAutosaveQueue } from '../../../shared/lib/autosave-queue';
import { createClientId } from '../../../shared/lib/client-id.utils';
import { resolveAppLocale } from '../../../shared/lib/locale.constants';
import type { MeasurementUnit } from '../../../shared/models/product.data';
import { optionalUtcInstant } from '../../../shared/models/semantics/date-value';
import type { ShoppingListId, ShoppingListItemId } from '../../../shared/models/semantics/entity-id';
import { entityId } from '../../../shared/models/semantics/entity-id';
import type {
    ShoppingList,
    ShoppingListCreateDto,
    ShoppingListItem,
    ShoppingListItemDto,
    ShoppingListOverview,
    ShoppingListPage,
    ShoppingListSummary,
} from '../../../shared/models/shopping-list.data';
import { acceptCurrentResourceResult } from '../../../shared/state/resource-result';
import { isMissingShoppingList, ShoppingListService } from '../api/shopping-list.service';
import type { ShoppingListRow } from './shopping-list-form.types';
import { mapShoppingListItemToDto, normalizeShoppingListAmount, rebuildShoppingListSortOrder } from './shopping-list-item.mapper';
import { repeatedListName } from './shopping-list-repeat';

type SelectedListRead = { id: ShoppingListId; conflict: boolean };
type PendingRemoval = {
    listId: ShoppingListId;
    toast: FdUiToastRef;
    entries: Array<{ item: ShoppingListRow; index: number }>;
    cleanAfterRemoval: readonly ShoppingListRow[] | null;
};

const CONFLICT_STATUS = 409;

export type ShoppingListDraftItem = {
    name: string;
    amount: number | null;
    unit: MeasurementUnit | string | null;
    category: string | null;
    note: string | null;
};

@Injectable()
export class ShoppingListFacade {
    private readonly shoppingListService = inject(ShoppingListService);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly requestedOverview = signal<{ id: ShoppingListId | null } | undefined>(undefined);
    private readonly overviewResource = rxResource({
        params: this.requestedOverview,
        stream: ({ params, abortSignal }) =>
            this.shoppingListService.getOverview().pipe(
                switchMap(overview => this.selectOverviewList(overview, params.id)),
                catchError(() => of(null)),
                map(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedOverview, overview => {
                        this.acceptOverview(overview);
                    }),
                ),
            ),
    });
    private readonly requestedDirectory = signal<number | undefined>(undefined);
    private readonly directoryResource = rxResource({
        params: this.requestedDirectory,
        stream: ({ params, abortSignal }) =>
            this.shoppingListService.getPage().pipe(
                catchError(() => of(null)),
                map(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedDirectory, lists => {
                        this.acceptDirectory(lists);
                    }),
                ),
            ),
    });
    private readonly requestedList = signal<SelectedListRead | undefined>(undefined);
    private readonly listResource = rxResource({
        params: this.requestedList,
        stream: ({ params, abortSignal }) =>
            this.shoppingListService.getById(params.id).pipe(
                catchError((error: unknown) => of(params.conflict && isMissingShoppingList(error) ? ('deleted' as const) : null)),
                map(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedList, list => {
                        this.acceptSelectedList(params, list);
                    }),
                ),
            ),
    });
    private removal: PendingRemoval | null = null;
    private readonly saveQueue = createAutosaveQueue<void>({
        debounceMs: 500,
        // PATCH replaces the collection. Once a row is deleted its recipe and meal plan sources cannot be recreated.
        isBusy: () => this.removal !== null || !this.canPersistList(this.list()),
        persist: () => {
            this.persistList();
        },
    });

    private readonly lastLoadedListId = signal<ShoppingListId | null>(null);
    private pendingSave = false;
    private readonly pendingSelection = signal<ShoppingListId | null>(null);
    private activeSave: Promise<boolean> | null = null;
    private activeRename: Promise<boolean> | null = null;

    // Repeat needs the confirmed list name. Navigation retains its existing guard during a rename.
    public async saveBeforeRepeatAsync(listId: ShoppingListId): Promise<boolean> {
        if (this.activeRename !== null && !(await this.activeRename)) {
            return false;
        }
        if (this.destroyRef.destroyed || this.list()?.id !== listId || this.isChangingList() || this.isLoading()) {
            return false;
        }
        return this.saveBeforeLeaveAsync();
    }

    public async saveBeforeLeaveAsync(): Promise<boolean> {
        if (this.conflictListId() !== null) {
            return false;
        }
        this.dismissRemoval();
        while (this.activeSave !== null || this.saveQueue.hasPending()) {
            const save = this.activeSave;
            if (save === null) {
                if (!this.canPersistList(this.list())) {
                    return false;
                }
                this.saveQueue.flushNow();
                continue;
            }

            const success = await save;
            if (this.activeSave === save) {
                this.activeSave = null;
            }
            if (!success) {
                return false;
            }
        }
        return !this.isSaving();
    }

    public readonly list = signal<ShoppingList | null>(null);
    public readonly items = signal<ShoppingListRow[]>([]);
    public readonly isLoading = signal(false);
    public readonly overviewLoadError = signal(false);
    public readonly isSaving = signal(false);
    public readonly isClearing = signal(false);
    public readonly saveError = signal(false);
    public readonly conflictListId = signal<ShoppingListId | null>(null);
    public readonly deletedListId = signal<ShoppingListId | null>(null);
    private readonly copyingDraft = computed(() => this.deletedListId() !== null && this.isLoading());
    public readonly hasUnsavedChanges = computed(() => this.conflictListId() !== null || this.saveQueue.hasPending() || this.isSaving());
    public readonly initialPage = signal<ShoppingListPage | null>(null);
    private loadingListId: ShoppingListId | null = null;
    private linkedSelectionId: ShoppingListId | null = null;
    public readonly lists = signal<ShoppingListSummary[]>([]);
    private readonly listCounts = signal<Partial<Record<ShoppingListId, { remaining: number; total: number }>>>({});
    public readonly navigationLists = computed(() =>
        this.lists().map(summary => {
            const counts =
                summary.id === this.list()?.id
                    ? { remaining: this.items().filter(item => !item.isChecked).length, total: this.items().length }
                    : this.listCounts()[summary.id];
            const itemsCount = counts?.total ?? summary.itemsCount;
            const remainingCount = counts?.remaining ?? summary.remainingCount;
            return {
                ...summary,
                itemsCount,
                remainingCount,
                completed: itemsCount > 0 && remainingCount === 0,
            };
        }),
    );

    public applyConsolidation(listId: ShoppingListId, expected: readonly ShoppingListItem[], items: ShoppingListItem[]): boolean {
        if (
            this.conflictListId() !== null ||
            this.list()?.id !== listId ||
            this.items() !== expected ||
            this.isLoading() ||
            this.isSaving()
        ) {
            this.toastService.error(this.translateService.instant('SHOPPING_LIST.MERGE_STALE'));
            return false;
        }
        this.dismissRemoval();
        this.items.set(items);
        this.scheduleSave();
        return true;
    }

    private storeListCounts(list: ShoppingList): void {
        this.listCounts.update(counts => ({
            ...counts,
            [list.id]: {
                remaining: list.items.filter(item => !item.isChecked).length,
                total: list.items.length,
            },
        }));
    }
    public readonly selectedListId = signal<ShoppingListId | null>(null);
    public readonly renameRequestedListId = signal<ShoppingListId | null>(null);

    private readonly pendingCreate = signal(false);
    private readonly creating = signal(false);
    public readonly isCreating = computed(() => this.pendingCreate() || this.creating());
    public readonly isChangingList = computed(() => this.pendingSelection() !== null || this.isCreating());

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.dismissRemoval();
        });
        // A selection may be waiting on an item save or a list operation such as a rename.
        effect(() => {
            const id = this.pendingSelection();
            if (id !== null && !this.isSaving() && !this.isLoading() && !this.saveQueue.hasPending()) {
                untracked(() => {
                    this.pendingSelection.set(null);
                    this.loadListById(id);
                });
            }
        });
        effect(() => {
            if (this.pendingCreate() && !this.isLoading() && !this.isSaving() && this.conflictListId() === null) {
                untracked(() => {
                    if (this.saveQueue.hasPending()) {
                        this.saveQueue.flushNow();
                    }
                    if (this.pendingCreate() && !this.isSaving()) {
                        this.pendingCreate.set(false);
                        this.performCreate();
                    }
                });
            }
        });
    }

    public initialize(id: ShoppingListId | null = this.overviewLoadError() ? (this.requestedOverview()?.id ?? null) : null): void {
        if (this.isLoading() && (this.initialPage() !== null || this.requestedOverview()?.id === id)) {
            return;
        }
        this.overviewLoadError.set(false);
        this.isLoading.set(true);
        this.overviewResource.set(undefined);
        this.requestedOverview.set({ id });
    }

    private selectOverviewList(overview: ShoppingListOverview, id: ShoppingListId | null): Observable<ShoppingListOverview | null> {
        if (id === null || id === overview.selectedList?.id) {
            return of(overview);
        }
        // A deep link must never open the default list under the requested ID.
        return this.shoppingListService.getById(id).pipe(map(list => (list?.id === id ? { ...overview, selectedList: list } : null)));
    }

    private acceptOverview(overview: ShoppingListOverview | null): void {
        if (overview === null) {
            this.overviewLoadError.set(true);
        } else {
            this.initialPage.set(overview.lists);
            this.replaceDirectorySummaries(overview.lists.items);
            if (overview.selectedList !== null) {
                this.applyList(overview.selectedList);
            } else {
                this.applyEmptyListState();
            }
        }
        this.isLoading.set(false);
    }

    public selectList(id: ShoppingListId, fromLink = false): void {
        if (this.conflictListId() !== null || id.length === 0) {
            return;
        }
        this.overviewLoadError.set(false);
        if (id === this.lastLoadedListId()) {
            this.cancelSelection();
            return;
        }
        this.linkedSelectionId = fromLink ? id : null;
        if (id === this.loadingListId) {
            return;
        }

        this.dismissRemoval();
        if (this.isSaving() || this.saveQueue.hasPending()) {
            this.pendingSelection.set(id);
            if (!this.isSaving()) {
                this.saveQueue.flushNow();
            }
            return;
        }
        this.pendingSelection.set(null);
        this.loadListById(id);
    }

    private cancelSelection(): void {
        this.linkedSelectionId = null;
        this.pendingSelection.set(null);
        if (this.loadingListId !== null) {
            this.requestedList.set(undefined);
            this.loadingListId = null;
            this.isLoading.set(false);
        }
    }

    public renameListById(listId: ShoppingListId, name: string): void {
        const trimmedName = name.trim();
        if (this.conflictListId() !== null || listId.length === 0 || trimmedName.length === 0 || this.isSaving() || this.isLoading()) {
            return;
        }

        const previousList = this.list();
        const previousLists = this.lists();
        this.lists.set(previousLists.map(entry => (entry.id === listId ? { ...entry, name: trimmedName } : entry)));
        if (previousList?.id === listId) {
            this.list.set({ ...previousList, name: trimmedName });
        }

        this.isSaving.set(true);
        let finishRename!: (success: boolean) => void;
        this.activeRename = new Promise<boolean>(resolve => {
            finishRename = resolve;
        });
        this.readUpdateBaseline(listId, previousList)
            .pipe(
                switchMap(baseline => this.shoppingListService.update(listId, { expectedRevision: baseline.revision, name: trimmedName })),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: list => {
                    this.isSaving.set(false);
                    if (this.selectedListId() === list.id) {
                        this.list.set(list);
                    }
                    this.updateListSummary(list);
                    this.pendingSave = false;
                    this.saveQueue.scheduleIfPending();
                    this.activeRename = null;
                    finishRename(true);
                },
                error: (error: unknown) => {
                    this.isSaving.set(false);
                    this.activeRename = null;
                    finishRename(false);
                    if (this.handleWriteConflict(error, listId)) {
                        return;
                    }
                    this.lists.set(previousLists);
                    this.list.set(previousList);
                    this.pendingSave = false;
                    this.saveQueue.scheduleIfPending();
                    this.toastService.error(this.translateService.instant('SHOPPING_LIST.SAVE_ERROR'));
                },
            });
    }

    private requestedCreateName: string | undefined;

    public createNewList(name?: string | void): void {
        if (this.isCreating() || this.conflictListId() !== null) {
            return;
        }
        this.dismissRemoval();
        const trimmedName = name?.trim() ?? '';
        this.requestedCreateName = trimmedName.length === 0 ? undefined : trimmedName;
        if (this.isLoading() || this.isSaving() || this.saveQueue.hasPending()) {
            this.pendingCreate.set(true);
            return;
        }
        this.performCreate();
    }

    public repeatPurchases(listId: ShoppingListId): void {
        const list = this.list();
        const items = this.items();
        if (list?.id !== listId || this.isLoading() || this.isChangingList() || this.hasUnsavedChanges()) {
            return;
        }
        if (items.length === 0 || items.some(item => !item.isChecked)) {
            return;
        }
        this.dismissRemoval();
        this.performCreate({
            name: repeatedListName(list.name, this.lists()),
            allowUnlinkedProducts: true,
            items: items.map((item, index) => ({
                ...mapShoppingListItemToDto(item, index),
                id: null,
                isChecked: false,
                checkedOnUtc: null,
            })),
        });
    }

    private performCreate(data?: ShoppingListCreateDto & { items: ShoppingListItemDto[] }, deletedDraftId?: ShoppingListId): void {
        this.creating.set(true);
        const explicitName = data?.name ?? this.requestedCreateName;
        this.requestedCreateName = undefined;
        this.isLoading.set(true);
        this.shoppingListService
            .create(data ?? { name: explicitName ?? this.buildNewListName() })
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: list => {
                    if (deletedDraftId !== undefined) {
                        this.finishDeletedDraft(deletedDraftId);
                    }
                    this.overviewLoadError.set(false);
                    this.creating.set(false);
                    this.isLoading.set(false);
                    this.renameRequestedListId.set(explicitName === undefined ? list.id : null);
                    this.applyList(list);
                    this.loadLists();
                    if (data?.allowUnlinkedProducts === true && this.hasDetachedProducts(data.items, list)) {
                        this.toastService.info(this.translateService.instant('SHOPPING_LIST.REPEAT_UNLINKED'));
                    }
                },
                error: () => {
                    this.creating.set(false);
                    this.isLoading.set(false);
                    this.toastService.error(this.translateService.instant('SHOPPING_LIST.CREATE_ERROR'));
                },
            });
    }

    private hasDetachedProducts(items: ShoppingListItemDto[], list: ShoppingList): boolean {
        const linked = items.filter(item => item.productId !== null && item.productId !== undefined).length;
        return list.items.filter(item => item.productId !== null && item.productId !== undefined).length < linked;
    }

    public addItem(draft: ShoppingListDraftItem): void {
        const current = this.list();
        if (current === null || this.copyingDraft()) {
            return;
        }

        const name = draft.name.trim();
        if (name.length === 0) {
            return;
        }

        const category = draft.category?.trim() ?? null;
        const id = entityId<'shopping-list-item'>(this.createTempId());
        const nextItems = [
            ...this.items(),
            {
                id,
                clientId: id,
                shoppingListId: current.id,
                name,
                amount: normalizeShoppingListAmount(draft.amount),
                unit: draft.unit ?? null,
                category,
                aisle: category,
                note: draft.note?.trim() ?? null,
                productId: null,
                isChecked: false,
                checkedOnUtc: null,
                sources: [],
                sortOrder: this.items().length + 1,
            },
        ];

        this.items.set(nextItems);
        this.scheduleSave();
    }

    public clearRenameRequest(listId: ShoppingListId): void {
        if (this.renameRequestedListId() === listId) {
            this.renameRequestedListId.set(null);
        }
    }

    public editItem(itemId: ShoppingListItemId, draft: ShoppingListDraftItem): void {
        const name = draft.name.trim();
        if (this.copyingDraft() || name.length === 0 || !this.items().some(item => item.id === itemId)) {
            return;
        }
        this.items.update(items =>
            items.map(item =>
                item.id === itemId
                    ? {
                          ...item,
                          name,
                          amount: normalizeShoppingListAmount(draft.amount),
                          unit: draft.unit,
                          category: draft.category?.trim() ?? null,
                          aisle: draft.category === item.category ? item.aisle : (draft.category?.trim() ?? null),
                          note: draft.note?.trim() ?? null,
                      }
                    : item,
            ),
        );
        this.scheduleSave();
    }

    public removePurchased(listId: ShoppingListId, itemIds: readonly ShoppingListItemId[]): void {
        if (this.list()?.id !== listId || this.isLoading() || this.isSaving()) {
            return;
        }
        const ids = new Set(itemIds);
        const remaining = this.items().filter(item => !item.isChecked || !ids.has(item.id));
        if (remaining.length === this.items().length) {
            return;
        }
        this.dismissRemoval();
        this.items.set(rebuildShoppingListSortOrder(remaining));
        this.scheduleSave();
    }

    public removeItem(itemId: ShoppingListItemId): void {
        const current = this.list();
        const items = this.items();
        const index = items.findIndex(item => item.id === itemId);
        const item = items[index];
        if (current === null || item === undefined || this.isLoading() || this.isClearing()) {
            return;
        }
        const previous = this.removal;
        const entries = [...(previous?.entries ?? []), { item, index }];
        const toast = this.openRemovalToast(current.id, item.name, entries.length);
        const remaining = rebuildShoppingListSortOrder(items.filter(row => row.id !== itemId));
        const clean = previous === null ? !this.hasUnsavedChanges() : previous.cleanAfterRemoval === items;
        this.removal = { listId: current.id, toast, entries, cleanAfterRemoval: clean ? remaining : null };
        this.items.set(remaining);
        this.scheduleSave();
    }

    private listenForRemovalUndo(toast: FdUiToastRef): void {
        toast
            .onAction()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.undoRemoval(toast);
            });
        toast
            .afterDismissed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.removal?.toast === toast) {
                    this.removal = null;
                    this.retrySave();
                }
            });
    }

    private openRemovalToast(listId: ShoppingListId, name: string, count: number): FdUiToastRef {
        const message =
            count === 1
                ? this.translateService.instant('SHOPPING_LIST.ITEM_REMOVED', { name })
                : this.translateService.instant('SHOPPING_LIST.ITEMS_REMOVED', { count });
        const toast = this.toastService.open(message, {
            key: `shopping-remove-${listId}`,
            icon: 'delete',
            messageLines: 2,
            action: this.translateService.instant('SHOPPING_LIST.UNDO_REMOVE'),
        });
        // A keyed toast is refreshed in place when several items are removed in succession.
        if (toast !== this.removal?.toast) {
            this.listenForRemovalUndo(toast);
        }
        return toast;
    }

    private undoRemoval(toast: FdUiToastRef): void {
        const pending = this.removal;
        if (pending?.toast !== toast || pending.listId !== this.list()?.id) {
            return;
        }
        this.removal = null;
        const items = this.items();
        const restored = [...items];
        for (const { index, item } of pending.entries.reverse()) {
            restored.splice(index, 0, item);
        }
        this.items.set(rebuildShoppingListSortOrder(restored));
        if (pending.cleanAfterRemoval === items) {
            this.saveQueue.clearPending();
        } else {
            this.scheduleSave();
        }
    }

    private dismissRemoval(): void {
        const pending = this.removal;
        this.removal = null;
        pending?.toast.dismiss();
    }

    public toggleItemChecked(itemId: ShoppingListItemId, checked: boolean): void {
        const items = this.items();
        if (this.copyingDraft() || !items.some(item => item.id === itemId)) {
            return;
        }
        const nextItems = items.map(entry =>
            entry.id === itemId
                ? {
                      ...entry,
                      isChecked: checked,
                      checkedOnUtc: optionalUtcInstant(checked ? new Date().toISOString() : null),
                  }
                : entry,
        );
        this.items.set(nextItems);
        this.scheduleSave();
    }

    public clearListById(listId: ShoppingListId): void {
        const current = this.list();
        const summary = this.lists().find(entry => entry.id === listId);
        const listName = current?.id === listId ? current.name : summary?.name;
        if (listName === undefined || this.conflictListId() !== null || this.isSaving() || this.isLoading()) {
            return;
        }

        this.isSaving.set(true);
        if (current?.id === listId) {
            this.dismissRemoval();
        }
        this.isClearing.set(true);
        this.readUpdateBaseline(listId, current)
            .pipe(
                switchMap(baseline =>
                    this.shoppingListService.update(listId, { expectedRevision: baseline.revision, name: baseline.name, items: [] }),
                ),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
                next: list => {
                    this.isSaving.set(false);
                    this.isClearing.set(false);
                    if (this.selectedListId() === list.id) {
                        this.applyList(list);
                        this.discardPendingSave();
                    } else {
                        this.updateListSummary(list);
                        this.pendingSave = false;
                        this.saveQueue.scheduleIfPending();
                    }
                },
                error: (error: unknown) => {
                    this.isSaving.set(false);
                    this.isClearing.set(false);
                    if (this.handleWriteConflict(error, listId)) {
                        return;
                    }
                    this.pendingSave = false;
                    this.saveQueue.scheduleIfPending();
                    this.toastService.error(this.translateService.instant('SHOPPING_LIST.CLEAR_ERROR'));
                },
            });
    }

    public deleteListById(listId: ShoppingListId): void {
        if (this.conflictListId() !== null) {
            return;
        }
        const current = this.list();
        if (current?.id === listId) {
            this.deleteSelectedList(current);
            return;
        }

        const previousLists = this.lists();
        if (!previousLists.some(list => list.id === listId)) {
            return;
        }

        this.lists.set(previousLists.filter(list => list.id !== listId));
        this.isSaving.set(true);
        this.shoppingListService
            .deleteById(listId)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.isSaving.set(false);
                    this.pendingSave = false;
                    this.removeDeletedListSummary(listId);
                    this.loadLists();
                },
                error: () => {
                    this.isSaving.set(false);
                    this.lists.set(previousLists);
                    this.pendingSave = false;
                    this.saveQueue.scheduleIfPending();
                    this.toastService.error(this.translateService.instant('SHOPPING_LIST.DELETE_ERROR'));
                },
            });
    }

    private deleteSelectedList(current: ShoppingList): void {
        this.dismissRemoval();
        const previousItems = this.items();
        const previousSelectedListId = this.selectedListId();
        this.pendingSave = false;
        this.list.set(null);
        this.items.set([]);
        this.lastLoadedListId.set(null);
        this.selectedListId.set(null);
        this.isSaving.set(true);

        this.shoppingListService
            .deleteById(current.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: () => {
                    this.discardPendingSave();
                    this.isSaving.set(false);
                    this.removeDeletedListSummary(current.id);
                    this.loadLists();
                },
                error: () => {
                    this.isSaving.set(false);
                    this.list.set(current);
                    this.items.set(previousItems);
                    this.lastLoadedListId.set(current.id);
                    this.selectedListId.set(previousSelectedListId);
                    this.saveQueue.scheduleIfPending();
                    this.toastService.error(this.translateService.instant('SHOPPING_LIST.DELETE_ERROR'));
                },
            });
    }

    private removeDeletedListSummary(id: ShoppingListId): void {
        this.lists.update(lists => lists.filter(list => list.id !== id));
        this.initialPage.update(page => {
            if (page === null) {
                return page;
            }
            const items = page.items.filter(list => list.id !== id);
            if (items.length === page.items.length) {
                return page;
            }
            // An item from page two may have shifted into the first page after deletion.
            return { ...page, items, nextPage: page.hasMore ? 1 : null };
        });
    }

    private loadLists(): void {
        this.isLoading.set(true);
        this.directoryResource.set(undefined);
        this.requestedDirectory.update(version => (version ?? 0) + 1);
    }

    private acceptDirectory(lists: ShoppingListSummary[] | null): void {
        this.isLoading.set(false);
        this.saveQueue.scheduleIfPending();
        if (lists === null) {
            this.toastService.error(this.translateService.instant('SHOPPING_LIST.LOAD_ERROR'));
            return;
        }
        const [first] = lists;
        if (first === undefined) {
            // The create response may arrive before the new list appears in the directory.
            if (this.list() === null) {
                this.applyEmptyListState();
            }
            return;
        }

        const pageSize = 20;
        this.initialPage.set({ items: lists, hasMore: lists.length === pageSize, nextPage: lists.length === pageSize ? 2 : null });
        const selected = this.list();
        this.replaceDirectorySummaries(lists);
        if (selected !== null && !lists.some(entry => entry.id === selected.id)) {
            this.upsertListSummary(selected);
        }
        if (selected !== null || this.saveQueue.hasPending()) {
            return;
        }
        this.loadListById(first.id);
    }

    private replaceDirectorySummaries(summaries: ShoppingListSummary[]): void {
        this.listCounts.update(counts => {
            const compatible = { ...counts };
            for (const summary of summaries) {
                // Keep an older detail count only when the new summary omits it and the total still agrees.
                if (summary.remainingCount !== undefined || compatible[summary.id]?.total !== summary.itemsCount) {
                    Reflect.deleteProperty(compatible, summary.id);
                }
            }
            return compatible;
        });
        this.lists.set(summaries);
    }

    private loadListById(id: ShoppingListId): void {
        this.loadingListId = id;
        this.isLoading.set(true);
        this.listResource.set(undefined);
        this.requestedList.set({ id, conflict: false });
    }

    private acceptSelectedList(request: SelectedListRead, list: ShoppingList | 'deleted' | null): void {
        this.loadingListId = null;
        this.isLoading.set(false);
        if (list === 'deleted') {
            if (this.list()?.id === request.id) {
                this.deletedListId.set(request.id);
            } else {
                // A different list was renamed or cleared. Keep any pending edits on the active list.
                this.removeDeletedListSummary(request.id);
                this.conflictListId.set(null);
                this.saveQueue.scheduleIfPending();
            }
            return;
        }
        if (list?.id !== request.id) {
            if (!request.conflict && this.linkedSelectionId === request.id) {
                this.overviewLoadError.set(true);
            } else {
                this.toastService.error(this.translateService.instant('SHOPPING_LIST.LOAD_ERROR'));
            }
            return;
        }
        if (request.conflict) {
            this.discardPendingSave();
            this.pendingSelection.set(null);
            this.conflictListId.set(null);
        }
        this.applyList(list);
    }

    private applyEmptyListState(): void {
        this.saveError.set(false);
        this.lists.set([]);
        this.list.set(null);
        this.items.set([]);
        this.selectedListId.set(null);
        this.lastLoadedListId.set(null);
    }

    private applyList(list: ShoppingList, submitted?: readonly ShoppingListRow[]): void {
        this.saveError.set(false);
        if (this.lists().some(entry => entry.id === list.id)) {
            this.updateListSummary(list);
        } else {
            this.upsertListSummary(list);
            this.storeListCounts(list);
        }
        this.list.set(list);
        const rows = list.items.map((item, index) => {
            const clientId = submitted?.[index]?.clientId;
            return clientId === undefined ? item : { ...item, clientId };
        });
        this.items.set(rebuildShoppingListSortOrder(rows));
        this.selectedListId.set(list.id);
        this.lastLoadedListId.set(list.id);
    }

    private updateListSummary(list: ShoppingList): void {
        this.storeListCounts(list);
        const refresh = (entry: ShoppingListSummary): ShoppingListSummary =>
            entry.id === list.id
                ? { ...entry, name: list.name, itemsCount: list.items.length, remainingCount: this.listCounts()[list.id]?.remaining }
                : entry;
        this.lists.update(lists => lists.map(refresh));
        this.initialPage.update(page => (page === null ? null : { ...page, items: page.items.map(refresh) }));
    }

    private upsertListSummary(list: ShoppingList): void {
        const nextSummary: ShoppingListSummary = {
            id: list.id,
            name: list.name,
            createdAt: list.createdAt,
            itemsCount: list.items.length,
        };
        const previousLists = this.lists().filter(entry => entry.id !== list.id);
        this.lists.set([nextSummary, ...previousLists]);
    }

    private buildNewListName(): string {
        const base = this.translateService.instant('SHOPPING_LIST.NEW_LIST');
        const dateLabel = new Date().toLocaleDateString(resolveAppLocale(this.translateService.getCurrentLang()));
        return `${base} ${dateLabel}`;
    }

    private scheduleSave(): void {
        if (this.isSaving()) {
            this.pendingSave = true;
        }

        this.saveQueue.schedule();
    }

    private discardPendingSave(): void {
        this.dismissRemoval();
        this.saveQueue.clearPending();
        this.pendingSave = false;
        this.activeSave = null;
    }

    public retrySave(): void {
        if (this.canPersistList(this.list()) && this.saveQueue.hasPending()) {
            this.saveQueue.flushNow();
        }
    }

    private canPersistList(current: ShoppingList | null): current is ShoppingList {
        return current !== null && this.conflictListId() === null && !this.isSaving() && !this.isLoading();
    }

    private persistList(): void {
        const current = this.list();
        if (!this.canPersistList(current)) {
            // An immediate flush clears the queue before attempting to persist the draft.
            this.saveQueue.restore();
            return;
        }

        this.dismissRemoval();
        this.isSaving.set(true);
        this.saveError.set(false);
        const submittedItems = this.items();
        let finishSave!: (success: boolean) => void;
        this.activeSave = new Promise<boolean>(resolve => {
            finishSave = resolve;
        });
        const payload = {
            expectedRevision: current.revision,
            items: submittedItems.map((item, index) => mapShoppingListItemToDto(item, index)),
        };

        this.shoppingListService
            .update(current.id, payload)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: list => {
                    this.isSaving.set(false);
                    if (this.pendingSave) {
                        this.updateListSummary(list);
                        // Match the submitted order, not the current rows which may have changed during the request.
                        const ids = new Map(submittedItems.map((item, index) => [item.id, list.items[index]?.id]));
                        const reconcile = (item: ShoppingListRow): ShoppingListRow => {
                            const id = ids.get(item.id);
                            return id === undefined || id === item.id ? item : { ...item, id };
                        };
                        this.list.set(list);
                        this.items.update(items => items.map(reconcile));
                        for (const entry of this.removal?.entries ?? []) {
                            entry.item = reconcile(entry.item);
                        }
                        this.pendingSave = false;
                        this.saveQueue.scheduleIfPending();
                    } else {
                        this.applyList(list, submittedItems);
                    }
                    finishSave(true);
                },
                error: (error: unknown) => {
                    this.isSaving.set(false);
                    this.pendingSave = false;
                    this.pendingSelection.set(null);
                    this.pendingCreate.set(false);
                    this.requestedCreateName = undefined;
                    this.saveQueue.restore();
                    if (!this.handleWriteConflict(error, current.id)) {
                        this.saveError.set(true);
                        this.toastService.error(this.translateService.instant('SHOPPING_LIST.SAVE_ERROR'));
                    }
                    finishSave(false);
                },
            });
    }

    private createTempId(): string {
        return createClientId('temp');
    }

    private readUpdateBaseline(listId: ShoppingListId, current: ShoppingList | null): Observable<ShoppingList> {
        const baseline = current?.id === listId ? of(current) : this.shoppingListService.getById(listId);
        return baseline.pipe(switchMap(list => (list === null ? throwError(() => new Error('Shopping list unavailable')) : of(list))));
    }

    private handleWriteConflict(error: unknown, listId: ShoppingListId): boolean {
        if (!(error instanceof HttpErrorResponse)) {
            return false;
        }
        const deleted = this.list()?.id === listId && isMissingShoppingList(error);
        if (!deleted && error.status !== CONFLICT_STATUS) {
            return false;
        }
        this.deletedListId.set(deleted ? listId : null);
        this.conflictListId.set(listId);
        this.saveError.set(false);
        this.pendingSave = false;
        this.pendingSelection.set(null);
        this.pendingCreate.set(false);
        this.requestedCreateName = undefined;
        if (this.list()?.id === listId) {
            this.saveQueue.clearPending();
            this.saveQueue.restore();
        }
        return true;
    }

    public reloadConflict(listId: ShoppingListId): void {
        if (this.conflictListId() !== listId || this.deletedListId() !== null || this.isLoading() || this.isSaving()) {
            return;
        }
        this.isLoading.set(true);
        this.listResource.set(undefined);
        this.requestedList.set({ id: listId, conflict: true });
    }

    public saveDraftAsCopy(): void {
        const current = this.list();
        if (current !== null && this.canResolveDeletedDraft(current.id)) {
            this.dismissRemoval();
            // Keep checkmarks and edits made during the failed PATCH, but not the deleted list's item IDs.
            const items = this.items().map((item, index) => ({ ...mapShoppingListItemToDto(item, index), id: null }));
            this.performCreate({ name: current.name, items }, current.id);
        }
    }

    public discardDeletedDraft(): void {
        const current = this.list();
        if (current === null || !this.canResolveDeletedDraft(current.id)) {
            return;
        }
        this.finishDeletedDraft(current.id);
        this.applyEmptyListState();
        this.initialize();
    }

    private canResolveDeletedDraft(id: ShoppingListId): boolean {
        return this.deletedListId() === id && this.conflictListId() === id && !this.isLoading() && !this.isSaving();
    }

    private finishDeletedDraft(id: ShoppingListId): void {
        this.discardPendingSave();
        this.deletedListId.set(null);
        this.conflictListId.set(null);
        this.removeDeletedListSummary(id);
    }
}
