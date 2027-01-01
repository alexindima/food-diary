import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    ElementRef,
    inject,
    signal,
    type Type,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { form, maxLength, required, validate } from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import {
    FdUiCardContentDirective,
    fdUiCardLoading,
    FdUiCardSkeletonDirective,
    FdUiHintDirective,
    FdUiPreventUnloadDirective,
} from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { type FdUiDialogConfig, FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';
import { distinctUntilChanged, EMPTY, filter, finalize, map, merge, type Observable, pairwise } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import type { ShoppingListId, ShoppingListItemId } from '../../../../shared/models/semantics/entity-id';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { ShoppingItemEditComponent, type ShoppingItemEditData } from '../../dialogs/shopping-item-edit/shopping-item-edit';
import { ShoppingMergePreviewComponent } from '../../dialogs/shopping-merge-preview/shopping-merge-preview';
import { parseShoppingItemName } from '../../lib/shopping-item-name.parser';
import { type ShoppingListDraftItem, ShoppingListFacade } from '../../lib/shopping-list.facade';
import { isShoppingListAmountValid } from '../../lib/shopping-list-amount.validation';
import { planShoppingConsolidation, type ShoppingMergeGroup } from '../../lib/shopping-list-consolidation';
import type { ShoppingListItemFormModel } from '../../lib/shopping-list-form.types';
import { SHOPPING_ITEM_CATEGORY_LIMIT, SHOPPING_ITEM_NAME_LIMIT, SHOPPING_ITEM_NOTE_LIMIT } from '../../lib/shopping-list-input.constants';
import { ShoppingListItemsPanelComponent } from '../shopping-list-items-panel/shopping-list-items-panel';
import { ShoppingListManageControlsComponent } from '../shopping-list-manage-controls/shopping-list-manage-controls';
import { ShoppingListSkeletonComponent } from './shopping-list-skeleton';
import { SHOPPING_LIST_TOUR } from './shopping-list-tour';

const EMPTY_ITEM: ShoppingListItemFormModel = { name: '', amount: null, unit: null, category: null, note: null };
// Allow for the list rail, the card gap and a usable quick-add field in both styles.
const MIN_TWO_COLUMN_WIDTH = 600;

@Component({
    selector: 'fd-shopping-list-page',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiPreventUnloadDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        FdUiCardComponent,
        ShoppingListSkeletonComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        ShoppingListItemsPanelComponent,
        ShoppingListManageControlsComponent,
    ],
    templateUrl: './shopping-list-page.html',
    styleUrl: './shopping-list-page.scss',
    providers: [ShoppingListFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingListPageComponent {
    private readonly translateService = inject(TranslateService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly router = inject(Router);
    private readonly route = inject(ActivatedRoute);
    private readonly viewportService = inject(ViewportService);
    protected readonly facade = inject(ShoppingListFacade);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly approvedDepartureId = signal<number | undefined>(undefined);
    private readonly itemsPanel = viewChild(ShoppingListItemsPanelComponent);
    private readonly flushingEdits = signal(0);
    protected readonly amountEditingBlocked = computed(() => this.facade.isChangingList() || this.flushingEdits() > 0);
    protected readonly hasUnsavedChanges = computed(() => this.facade.hasUnsavedChanges() || this.itemsPanel()?.hasDraftAmount() === true);

    protected readonly isDeparting = computed(() => {
        const approvedId = this.approvedDepartureId();
        return approvedId !== undefined && this.router.currentNavigation()?.id === approvedId;
    });
    private readonly approvedDeparture = toObservable(this.isDeparting).pipe(filter(Boolean));

    protected readonly list = this.facade.list;
    protected readonly linkedListId = signal<ShoppingListId | null>(null);
    private readonly linkPending = computed(
        () => this.facade.isChangingList() && this.linkedListId() !== null && this.linkedListId() !== this.list()?.id,
    );
    private readonly listIdChanges = toObservable(computed(() => this.list()?.id));
    protected readonly items = this.facade.items;
    protected readonly isLoading = this.facade.isLoading;
    protected readonly isSaving = this.facade.isSaving;
    protected readonly isClearing = this.facade.isClearing;
    protected readonly isItemWorkspaceBusy = computed(
        () =>
            this.isDeparting() || this.linkPending() || this.isLoading() || this.isClearing() || (this.list() === null && this.isSaving()),
    );
    protected readonly saveError = this.facade.saveError;
    protected readonly conflictListId = this.facade.conflictListId;
    protected readonly repeatBlocked = computed(
        () => this.amountEditingBlocked() || this.isItemWorkspaceBusy() || this.conflictListId() !== null,
    );
    protected readonly isCreating = this.facade.isCreating;
    protected readonly initialPage = this.facade.initialPage;
    protected readonly lists = this.facade.navigationLists;
    protected readonly renameRequestedListId = this.facade.renameRequestedListId;
    private readonly pageBody = viewChild.required<PageBodyComponent, ElementRef<HTMLElement>>(PageBodyComponent, { read: ElementRef });
    private readonly narrowBody = signal(false);
    protected readonly useTitlePicker = computed(() => this.viewportService.isMobile() || this.narrowBody());
    protected readonly deletedListId = this.facade.deletedListId;
    protected readonly isResolving = computed(() => this.isLoading() || this.isSaving());
    protected readonly conflictMessage = computed(() =>
        this.deletedListId() === null ? 'SHOPPING_LIST.CONFLICT_MESSAGE' : 'SHOPPING_LIST.DELETED_MESSAGE',
    );
    protected readonly conflictAction = computed(() =>
        this.deletedListId() === null ? 'SHOPPING_LIST.CONFLICT_RELOAD' : 'SHOPPING_LIST.SAVE_COPY',
    );
    protected readonly createDisabledReason = computed(() =>
        this.conflictListId() === null ? 'DISABLED_HINTS.OPERATION_BUSY' : this.conflictMessage(),
    );
    protected readonly checkedItemsCount = computed(() => this.items().filter(item => item.isChecked).length);
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.isLoading(), this.initialPage() !== null));
    protected readonly hasLists = computed(() => this.lists().length > 0);
    protected readonly canDeleteList = computed(
        () => this.list() !== null && this.conflictListId() === null && !this.isSaving() && !this.isLoading(),
    );
    private readonly canClearPurchased = computed(() => this.checkedItemsCount() > 0 && !this.isSaving() && !this.isLoading());
    protected readonly selectedListId = this.facade.selectedListId;
    protected readonly itemFormModel = signal<ShoppingListItemFormModel>({ ...EMPTY_ITEM });
    protected readonly itemForm = form(this.itemFormModel, path => {
        required(path.name);
        validate(path.name, ({ value }) => (value().trim().length > 0 ? undefined : { kind: 'required' }));
        maxLength(path.name, SHOPPING_ITEM_NAME_LIMIT);
        validate(path.category, ({ value }) =>
            (value()?.length ?? 0) <= SHOPPING_ITEM_CATEGORY_LIMIT ? undefined : { kind: 'maxLength' },
        );
        validate(path.note, ({ value }) => ((value()?.length ?? 0) <= SHOPPING_ITEM_NOTE_LIMIT ? undefined : { kind: 'maxLength' }));
        validate(path.amount, ({ value }) =>
            isShoppingListAmountValid(value())
                ? undefined
                : { kind: 'amount', message: this.translateService.instant('SHOPPING_LIST.AMOUNT_ERROR') },
        );
    });

    // eslint-disable-next-line local/prefer-protected-template-members -- Router canDeactivate contract is called outside the component.
    public async saveBeforeLeaveAsync(): Promise<boolean> {
        if (!this.commitDraftAmount()) {
            return false;
        }
        const navigationId = this.router.currentNavigation()?.id;
        const canLeave = await this.flushEditsAsync();
        if (canLeave) {
            this.approvedDepartureId.set(navigationId);
        }
        return canLeave;
    }

    public constructor() {
        afterNextRender({
            read: () => {
                if (typeof ResizeObserver === 'undefined') {
                    return;
                }
                const observer = new ResizeObserver(([entry]) => {
                    if (entry !== undefined) {
                        this.narrowBody.set(entry.contentRect.width < MIN_TWO_COLUMN_WIDTH);
                    }
                });
                observer.observe(this.pageBody().nativeElement);
                this.destroyRef.onDestroy(() => {
                    observer.disconnect();
                });
            },
        });
        this.route.queryParamMap
            .pipe(
                map(params => params.get('listId')?.trim() ?? ''),
                distinctUntilChanged(),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(value => {
                this.linkedListId.set(value.length > 0 ? entityId<'shopping-list'>(value) : null);
                this.loadLinkedList();
            });
        effect(() => {
            if (this.linkedListId() === null || this.isResolving() || this.facade.isChangingList() || this.facade.overviewLoadError()) {
                return;
            }
            // Keep the original link until a selection has actually succeeded, including pending autosaves.
            if (this.router.currentNavigation() === null && this.selectedListId() !== this.linkedListId()) {
                this.replaceListLink(this.selectedListId());
            }
        });
        // Switch drafts only when a different list has actually finished loading.
        const drafts = new Map<ShoppingListId, ShoppingListItemFormModel>();
        this.listIdChanges
            .pipe(
                filter(id => id !== undefined),
                distinctUntilChanged(),
                pairwise(),
                takeUntilDestroyed(this.destroyRef),
            )
            .subscribe(([previous, current]) => {
                const draft = this.itemFormModel();
                if (Object.values(draft).some(value => value !== null && value !== '')) {
                    drafts.set(previous, draft);
                }
                this.itemForm().reset(drafts.get(current) ?? { ...EMPTY_ITEM });
                drafts.delete(current);
            });
    }

    protected loadLinkedList(): void {
        const id = this.linkedListId();
        const target = id ?? this.selectedListId();
        if (target === null || this.initialPage() === null) {
            this.facade.initialize(id);
        } else if (target === this.selectedListId() || this.commitDraftAmount()) {
            this.facade.selectList(target, id !== null);
        }
    }

    protected replaceListLink(listId: ShoppingListId | null): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { listId },
            queryParamsHandling: 'merge',
            replaceUrl: true,
        });
    }

    // Commit to the current list before the facade decides whether it needs to wait for an autosave.
    private commitDraftAmount(): boolean {
        return this.itemsPanel()?.commitDraftAmount() ?? true;
    }

    // Ordinary autosaves stay interactive. Only guard the draft while an action waits for a stable list.
    private async flushEditsAsync(repeatListId?: ShoppingListId): Promise<boolean> {
        this.flushingEdits.update(count => count + 1);
        try {
            return repeatListId === undefined
                ? await this.facade.saveBeforeLeaveAsync()
                : await this.facade.saveBeforeRepeatAsync(repeatListId);
        } finally {
            this.flushingEdits.update(count => count - 1);
        }
    }

    protected selectList(id: ShoppingListId): void {
        if (this.commitDraftAmount()) {
            this.facade.selectList(id);
        }
    }

    protected addItem(): void {
        if (this.list() === null) {
            return;
        }

        this.itemForm().markAsTouched();
        if (this.itemForm().invalid()) {
            return;
        }

        const value = this.itemFormModel();
        const parsed = value.amount === null && value.unit === null ? parseShoppingItemName(value.name) : null;
        this.facade.addItem({
            ...value,
            name: value.name.trim(),
            ...parsed,
            category: value.category?.trim() ?? null,
            note: value.note?.trim() ?? null,
        });

        this.itemForm().reset({ ...EMPTY_ITEM });
    }

    protected changeQuantity(itemId: ShoppingListItemId, amount: number | null): void {
        const item = this.items().find(entry => entry.id === itemId);
        if (item === undefined || this.isItemWorkspaceBusy() || !isShoppingListAmountValid(amount) || (item.amount ?? null) === amount) {
            return;
        }
        this.facade.editItem(itemId, {
            name: item.name,
            unit: item.unit ?? null,
            amount,
            category: item.category ?? null,
            note: item.note ?? null,
        });
    }

    protected editItem(itemId: ShoppingListItemId): void {
        const item = this.items().find(entry => entry.id === itemId);
        const listId = this.list()?.id;
        if (item === undefined) {
            return;
        }
        const ownsList = (): boolean => this.list()?.id === listId;
        const ownerLost = this.listIdChanges.pipe(filter(() => !ownsList()));
        this.openRouteDialog<ShoppingItemEditComponent, ShoppingItemEditData, ShoppingListDraftItem>(
            ShoppingItemEditComponent,
            {
                preset: 'form',
                data: {
                    productId: item.productId ?? null,
                    sources: item.sources,
                    initial: {
                        name: item.name,
                        amount: item.amount ?? null,
                        unit: item.unit ?? null,
                        category: item.category ?? null,
                        note: item.note ?? null,
                    },
                    saveBlocked: computed(() => this.isLoading() || !ownsList()),
                },
            },
            ownerLost,
        ).subscribe(draft => {
            if (draft !== undefined && ownsList()) {
                this.facade.editItem(itemId, draft);
            }
        });
    }

    private canApplyBulkAction(listId: ShoppingListId): boolean {
        return !this.destroyRef.destroyed && !this.isLoading() && !this.facade.isChangingList() && this.list()?.id === listId;
    }

    protected async mergeDuplicatesAsync(): Promise<void> {
        const listId = this.list()?.id;
        const amountChanged = this.itemsPanel()?.hasDraftAmount();
        if (listId === undefined || this.isSaving() || this.isLoading() || !this.commitDraftAmount()) {
            return;
        }
        // Wait for the just-edited quantity so its own autosave cannot invalidate the preview.
        if (amountChanged === true && !(await this.flushEditsAsync())) {
            return;
        }
        if (!this.canApplyBulkAction(listId)) {
            return;
        }
        const expected = this.items();
        const plan = planShoppingConsolidation(expected);
        this.openRouteDialog<ShoppingMergePreviewComponent, ShoppingMergeGroup[], boolean>(ShoppingMergePreviewComponent, {
            preset: 'confirm',
            data: plan.groups,
        }).subscribe(confirmed => {
            if (confirmed === true) {
                this.facade.applyConsolidation(listId, expected, plan.items);
            }
        });
    }

    protected removeItem(itemId: ShoppingListItemId): void {
        this.facade.removeItem(itemId);
    }

    protected toggleItemChecked(itemId: ShoppingListItemId, checked: boolean): void {
        this.facade.toggleItemChecked(itemId, checked);
    }

    protected deleteListById(listId: ShoppingListId): void {
        const list = this.lists().find(entry => entry.id === listId);
        if (list === undefined || !this.canDeleteList()) {
            return;
        }

        this.confirmDeleteList(list.id, list.name, list.itemsCount);
    }

    protected renameListById(listId: ShoppingListId, name: string): void {
        this.facade.renameListById(entityId<'shopping-list'>(listId), name);
    }

    protected clearRenameRequest(listId: ShoppingListId): void {
        this.facade.clearRenameRequest(listId);
    }

    private confirmDeleteList(listId: ShoppingListId, listName: string, count: number): void {
        const data: ConfirmDeleteDialogData = {
            title: this.translateService.instant('SHOPPING_LIST.DELETE_TITLE'),
            message: this.translateService.instant(count === 0 ? 'SHOPPING_LIST.DELETE_EMPTY' : 'SHOPPING_LIST.DELETE_WITH_ITEMS', {
                name: listName,
                count,
            }),
        };

        this.openRouteDialog<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data,
        }).subscribe(confirmed => {
            if (confirmed === true) {
                void this.applyConfirmedListChangeAsync(() => {
                    this.facade.deleteListById(listId);
                });
            }
        });
    }

    protected clearListById(listId: ShoppingListId): void {
        const list = this.lists().find(entry => entry.id === listId);
        if (list === undefined || list.itemsCount === 0 || this.isSaving() || this.isLoading()) {
            return;
        }

        this.confirmClearList(list.id, list.name);
    }

    private confirmClearList(listId: ShoppingListId, listName: string): void {
        const data: ConfirmDeleteDialogData = {
            title: this.translateService.instant('SHOPPING_LIST.CLEAR_CONFIRM_TITLE'),
            message: this.translateService.instant('SHOPPING_LIST.CLEAR_CONFIRM_MESSAGE', {
                name: listName,
            }),
            confirmLabel: this.translateService.instant('SHOPPING_LIST.CLEAR_LIST_BUTTON'),
            cancelLabel: this.translateService.instant('CONFIRM_DELETE.CANCEL'),
        };

        this.openRouteDialog<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data,
        }).subscribe(confirmed => {
            if (confirmed === true) {
                void this.applyConfirmedListChangeAsync(() => {
                    this.facade.clearListById(listId);
                });
            }
        });
    }

    private async applyConfirmedListChangeAsync(change: () => void): Promise<void> {
        if (this.isSaving()) {
            const selectedId = this.list()?.id;
            const saved = await this.facade.saveBeforeLeaveAsync();
            if (!saved || this.destroyRef.destroyed || this.list()?.id !== selectedId) {
                return;
            }
        }
        change();
    }

    protected async repeatPurchasesAsync(): Promise<void> {
        const listId = this.list()?.id;
        if (listId === undefined || this.repeatBlocked() || !this.commitDraftAmount()) {
            return;
        }
        if (this.facade.hasUnsavedChanges() && !(await this.flushEditsAsync(listId))) {
            return;
        }
        if (this.canApplyBulkAction(listId)) {
            this.facade.repeatPurchases(listId);
        }
    }

    protected async clearPurchasedAsync(): Promise<void> {
        const current = this.list();
        if (current === null || !this.canClearPurchased() || !this.commitDraftAmount()) {
            return;
        }
        if (this.facade.hasUnsavedChanges() && !(await this.flushEditsAsync())) {
            return;
        }
        if (!this.canApplyBulkAction(current.id)) {
            return;
        }
        const ids = this.items()
            .filter(item => item.isChecked)
            .map(item => item.id);
        if (ids.length === 0) {
            return;
        }
        this.confirmClearPurchased(current.id, ids);
    }

    private confirmClearPurchased(listId: ShoppingListId, ids: ShoppingListItemId[]): void {
        const data: ConfirmDeleteDialogData = {
            title: this.translateService.instant('SHOPPING_LIST.CLEAR_PURCHASED'),
            message: this.translateService.instant('SHOPPING_LIST.CLEAR_PURCHASED_CONFIRM', { count: ids.length }),
            confirmLabel: this.translateService.instant('SHOPPING_LIST.CLEAR_PURCHASED'),
            cancelLabel: this.translateService.instant('CONFIRM_DELETE.CANCEL'),
        };
        this.openRouteDialog<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data,
        }).subscribe(confirmed => {
            if (confirmed === true) {
                this.facade.removePurchased(listId, ids);
            }
        });
    }

    protected createNewList(name?: string | void): void {
        if (this.commitDraftAmount()) {
            this.facade.createNewList(name);
        }
    }

    protected retrySave(): void {
        this.facade.retrySave();
    }

    protected confirmDiscardDraft(): void {
        const listId = this.deletedListId();
        if (listId === null || this.isResolving()) {
            return;
        }
        this.openRouteDialog<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translateService.instant('SHOPPING_LIST.DISCARD_TITLE'),
                message: this.translateService.instant('SHOPPING_LIST.DISCARD_MESSAGE'),
                confirmLabel: this.translateService.instant('SHOPPING_LIST.DISCARD_DRAFT'),
                cancelLabel: this.translateService.instant('CONFIRM_DELETE.CANCEL'),
            },
        }).subscribe(confirmed => {
            if (confirmed === true && this.deletedListId() === listId && !this.isResolving()) {
                this.facade.discardDeletedDraft();
            }
        });
    }

    protected resolveConflict(): void {
        if (this.deletedListId() !== null) {
            if (!this.isResolving() && this.commitDraftAmount()) {
                this.facade.saveDraftAsCopy();
            }
            return;
        }
        this.reloadConflict();
    }

    private reloadConflict(): void {
        const listId = this.conflictListId();
        if (listId === null || this.isLoading() || this.isSaving()) {
            return;
        }
        this.openRouteDialog<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translateService.instant('SHOPPING_LIST.CONFLICT_RELOAD_TITLE'),
                message: this.translateService.instant('SHOPPING_LIST.CONFLICT_RELOAD_MESSAGE'),
                confirmLabel: this.translateService.instant('SHOPPING_LIST.CONFLICT_RELOAD'),
                cancelLabel: this.translateService.instant('CONFIRM_DELETE.CANCEL'),
            },
        }).subscribe(confirmed => {
            if (confirmed === true) {
                this.facade.reloadConflict(listId);
            }
        });
    }

    private openRouteDialog<T, D, R>(
        component: Type<T>,
        config: FdUiDialogConfig<D>,
        additionalClose: Observable<unknown> = EMPTY,
    ): Observable<R | undefined> {
        const dialog = this.dialogService.open<T, D, R>(component, config);
        const close = (): void => {
            dialog.close();
        };
        const unregisterClose = this.destroyRef.onDestroy(close);
        const closeTriggers = merge(this.approvedDeparture, additionalClose).subscribe(close);
        return dialog.afterClosed().pipe(
            takeUntilDestroyed(this.destroyRef),
            finalize(() => {
                closeTriggers.unsubscribe();
                unregisterClose();
            }),
        );
    }

    protected startShoppingListTour(force = true): void {
        this.tourService.start(this.localizedTour.build(SHOPPING_LIST_TOUR), { force });
    }
}
