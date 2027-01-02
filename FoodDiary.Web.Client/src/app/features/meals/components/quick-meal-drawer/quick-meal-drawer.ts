import { DOCUMENT, NgTemplateOutlet } from '@angular/common';
import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    Injector,
    input,
    signal,
    untracked,
    viewChildren,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective, FdUiDateInputComponent, FdUiHintDirective, FdUiIconComponent, FdUiTimeInputComponent } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiConfirmDialogComponent, type FdUiConfirmDialogData } from 'fd-ui-kit/dialog/fd-ui-confirm-dialog';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';

import { MealDetailsFieldsComponent } from '../../../../components/shared/meal-details-fields/meal-details-fields';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { MealSourceType } from '../../../../shared/models/meal.data';
import { recipeServingsFromStored } from '../../../../shared/models/semantics/meal-quantity';
import type {
    ProductDetailActionResult,
    ProductDetailComponent,
    ProductDetailData,
} from '../../../products/contracts/product-portion-dialog';
import { cookedGramsPerServing } from '../../../recipes/contracts/recipe-weight';
import { MEAL_MANAGE_COMMENT_LIMIT } from '../../lib/manage/meal-manage.config';
import { MealManageFacade } from '../../lib/manage/meal-manage.facade';
import { getDateInputValue } from '../../lib/meal-date-input.utils';
import { type QuickMealItem, QuickMealService, quickProductKey, quickRecipeKey } from '../../lib/quick/quick-meal.service';
import { quickMealDisplayNutrition, quickMealItemNutrition } from '../../lib/quick/quick-meal-nutrition';
import { recipeServingsFromInput, servingUnitKey } from '../../lib/recipe-serving/recipe-display-amount';
import type { MealItemFormValues } from '../manage/meal-manage-lib/meal-manage.types';
import { createMealItemValue } from '../manage/meal-manage-lib/meal-manage-form.mapper';
import { buildMealTypeSelectOptions } from '../manage/meal-manage-lib/meal-manage-options.mapper';
import {
    MealManualItemDialogComponent,
    type MealManualItemDialogData,
    type MealManualItemDialogResult,
} from '../manage/meal-manual-item-dialog/meal-manual-item-dialog';
import { quickMealImage } from './quick-meal-display';
import { QuickMealSummaryComponent } from './quick-meal-summary';

type QuickMealItemView = {
    item: QuickMealItem;
    imageUrl: string;
    name: string;
    amount: number;
    unitKey: string;
    trackingKey: string;
    calories: number | null;
    grams: number | null;
};

type QuickMealToggleView = {
    icon: string;
    labelKey: string;
};

type QuickMealEditOperation = {
    item: QuickMealItem | null;
    dialogRef?:
        | FdUiDialogRef<MealManualItemDialogComponent, MealManualItemDialogResult | null>
        | FdUiDialogRef<ProductDetailComponent, ProductDetailActionResult>;
};

@Component({
    selector: 'fd-quick-meal-drawer',
    imports: [
        FdUiCardSurfaceDirective,
        NgTemplateOutlet,
        LocalizedNumberPipe,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiSelectComponent,
        MealDetailsFieldsComponent,
        FdUiDateInputComponent,
        FdUiTimeInputComponent,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiIconComponent,
        QuickMealSummaryComponent,
    ],
    templateUrl: './quick-meal-drawer.html',
    styleUrl: './quick-meal-drawer.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class QuickMealDrawerComponent {
    private static nextId = 0;

    protected readonly quickService = inject(QuickMealService);
    protected readonly dialog = inject(FdUiDialogRef<QuickMealDrawerComponent>, { optional: true });
    private readonly translateService = inject(TranslateService);
    private readonly toast = inject(FdUiToastService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly mealManageFacade = inject(MealManageFacade);

    private readonly editActions = viewChildren<FdUiButtonComponent>('editAction');
    protected readonly commentLimit = MEAL_MANAGE_COMMENT_LIMIT;
    private confirmation?: FdUiDialogRef<FdUiConfirmDialogComponent, boolean>;
    private activeEdit: QuickMealEditOperation | undefined;

    public readonly forceShow = input(false);
    public readonly layout = input<'dialog' | 'inline'>('dialog');
    public readonly allowEditAndSave = input(true);
    protected readonly titleId = `fd-quick-meal-title-${QuickMealDrawerComponent.nextId++}`;
    protected readonly bodyId = `${this.titleId}-body`;

    protected readonly items = this.quickService.items;
    protected readonly language = injectCurrentLanguage();
    protected readonly mealTypeOptions = computed(() => {
        this.language();
        return buildMealTypeSelectOptions(this.translateService);
    });
    protected readonly itemsLabelKey = computed(
        () => `QUICK_MEAL.ITEMS_${new Intl.PluralRules(this.language()).select(this.items().length).toUpperCase()}`,
    );
    protected readonly details = this.quickService.details;
    protected readonly hasItems = this.quickService.hasItems;
    protected readonly isSaving = this.quickService.isSaving;
    protected readonly editingItemKey = signal<string | null>(null);
    protected readonly isDetailsExpanded = signal(false);
    protected readonly isCollapsed = signal(false);

    protected readonly shouldRender = computed(() => this.forceShow() || this.hasItems());
    protected readonly isInline = computed(() => this.layout() === 'inline');
    protected readonly collapsedToggleView = computed<QuickMealToggleView>(() =>
        this.isCollapsed()
            ? {
                  icon: 'expand_less',
                  labelKey: 'QUICK_MEAL.EXPAND',
              }
            : {
                  icon: 'expand_more',
                  labelKey: 'QUICK_MEAL.COLLAPSE',
              },
    );
    protected readonly detailsToggleView = computed<QuickMealToggleView>(() =>
        this.isDetailsExpanded()
            ? {
                  icon: 'expand_less',
                  labelKey: 'MEAL_DETAILS.HIDE',
              }
            : {
                  icon: 'expand_more',
                  labelKey: 'MEAL_DETAILS.ADD',
              },
    );
    protected readonly bodyInert = computed(() => (this.isCollapsed() ? '' : null));
    protected readonly itemViews = computed<QuickMealItemView[]>(() =>
        this.items().map(item => ({
            item,
            imageUrl: quickMealImage(item),
            calories: quickMealItemNutrition(item).calories,
            grams: this.recipeGrams(item),
            name: this.itemName(item),
            amount: item.amount,
            unitKey: this.unitKeyFor(item),
            trackingKey: `${item.key}-${item.flashId ?? 0}`,
        })),
    );

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.cancelEdit();
            this.confirmation?.close(false);
        });
        let hadItems = this.hasItems();
        effect(() => {
            const items = this.items();
            const hasItems = items.length > 0;
            untracked(() => {
                if (!hasItems) {
                    this.resetUiState();
                    if (!this.isInline()) {
                        this.confirmation?.close(false);
                        this.dialog?.close();
                    }
                } else if (!hadItems) {
                    this.isCollapsed.set(false);
                }

                const edit = this.activeEdit;
                if (edit !== undefined && edit.item !== null && !items.includes(edit.item)) {
                    this.cancelEdit();
                }
                hadItems = hasItems;
            });
        });
    }

    private recipeGrams(item: QuickMealItem): number | null {
        const grams = item.type === 'recipe' ? cookedGramsPerServing(item.recipe) : null;
        return grams === null ? null : grams * item.amount;
    }

    private itemName(item: QuickMealItem): string {
        return item.type === 'product' ? item.product.name : item.recipe.name;
    }

    private unitKeyFor(item: QuickMealItem): string {
        if (item.type === 'product') {
            return `GENERAL.UNITS.${item.product.baseUnit}`;
        }

        return servingUnitKey(item.amount, this.language());
    }

    protected updateDate(value: string | Date | null): void {
        this.quickService.updateDetails({ date: value instanceof Date ? getDateInputValue(value) : (value ?? '') });
    }

    protected updateTime(value: string): void {
        this.quickService.updateDetails({ time: value });
    }

    protected updateComment(value: string): void {
        this.quickService.updateDetails({ comment: value });
    }

    protected toggleDetails(): void {
        this.isDetailsExpanded.update(value => !value);
    }

    protected toggleCollapsed(): void {
        this.isCollapsed.update(value => !value);
    }

    protected updatePreMealSatietyLevel(value: number | null): void {
        this.quickService.updateDetails({ preMealSatietyLevel: value });
    }

    protected updateMealType(mealType: MealTypeOption): void {
        this.quickService.updateDetails({ mealType });
    }

    protected updatePostMealSatietyLevel(value: number | null): void {
        this.quickService.updateDetails({ postMealSatietyLevel: value });
    }

    protected edit(item: QuickMealItem | null): void {
        if (
            this.activeEdit !== undefined ||
            this.isSaving() ||
            !this.allowEditAndSave() ||
            !this.hasItems() ||
            (item !== null && !this.items().includes(item))
        ) {
            return;
        }
        const operation: QuickMealEditOperation = { item };
        this.activeEdit = operation;
        this.editingItemKey.set(item?.key ?? 'add');
        void this.openEditDialogAsync(operation);
    }

    protected editPortion(item: QuickMealItem): void {
        if (this.activeEdit !== undefined || this.isSaving() || !this.allowEditAndSave() || !this.items().includes(item)) {
            return;
        }
        const operation = { item };
        this.activeEdit = operation;
        this.editingItemKey.set(item.key);
        void this.openPortionAsync(operation);
    }

    private async openPortionAsync(operation: QuickMealEditOperation): Promise<void> {
        const { item } = operation;
        try {
            if (item?.type === 'recipe') {
                await this.openRecipePortionAsync(operation, item);
                return;
            }
            const dialog = await import('../../../products/contracts/product-portion-dialog');
            if (item?.type !== 'product' || !this.isCurrentEdit(operation) || !this.allowEditAndSave()) {
                return;
            }
            operation.dialogRef = this.fdDialogService.open<ProductDetailComponent, ProductDetailData, ProductDetailActionResult>(
                dialog.ProductDetailComponent,
                { preset: 'detail', data: { product: item.product, preferredAmount: item.amount, edit: true } },
            );
            await firstValueFrom(operation.dialogRef.afterClosed(), { defaultValue: null });
        } catch {
            if (this.isCurrentEdit(operation)) {
                this.toast.error(this.translateService.instant('ERRORS.LOAD_FAILED_TITLE'));
            }
        } finally {
            this.finishEdit(operation, item?.key);
        }
    }

    private async openRecipePortionAsync(
        operation: QuickMealEditOperation,
        item: Extract<QuickMealItem, { type: 'recipe' }>,
    ): Promise<void> {
        const { RecipePortionDialogService } = await import('../../../recipes/contracts/recipe-detail');
        const isCurrent = (): boolean => this.isCurrentEdit(operation) && this.allowEditAndSave();
        if (isCurrent()) {
            await this.injector.get(RecipePortionDialogService).openAsync(item.recipe.id, { editDraft: true, rowKey: item.key, isCurrent });
        }
    }

    protected remove(key: string): void {
        if (this.activeEdit?.item?.key === key) {
            this.cancelEdit();
        }
        this.quickService.removeItem(key);
    }

    protected clear(): void {
        this.cancelEdit();
        if (this.isInline()) {
            this.quickService.clear();
        } else {
            this.quickService.clearWithUndo();
        }
    }

    protected confirmClear(): void {
        if (this.confirmation !== undefined || this.isSaving()) {
            return;
        }
        if (this.isInline()) {
            this.clear();
            return;
        }
        this.cancelEdit();
        const items = this.items();
        this.confirmation = this.fdDialogService.open<FdUiConfirmDialogComponent, FdUiConfirmDialogData, boolean>(
            FdUiConfirmDialogComponent,
            {
                preset: 'confirm',
                data: {
                    title: this.translateService.instant('QUICK_MEAL.CONFIRM_CLEAR'),
                    message: this.translateService.instant('QUICK_MEAL.CONFIRM_CLEAR_BODY'),
                    confirmLabel: this.translateService.instant('QUICK_MEAL.DISCARD'),
                    danger: true,
                },
            },
        );
        this.confirmation
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(confirmed => {
                this.confirmation = undefined;
                if (confirmed === true && !this.isSaving() && this.items() === items) {
                    this.clear();
                }
            });
    }

    protected save(): void {
        if (this.activeEdit !== undefined) {
            return;
        }
        this.quickService.saveDraft();
    }

    private resetUiState(): void {
        this.cancelEdit();
        this.isCollapsed.set(false);
        this.isDetailsExpanded.set(false);
    }

    private async openEditDialogAsync(operation: QuickMealEditOperation): Promise<void> {
        const items = this.items();
        let focusKey = operation.item?.key;
        try {
            const dialogItem = operation.item === null ? createMealItemValue() : await this.createDialogItemAsync(operation.item);
            if (!this.isCurrentEdit(operation)) {
                return;
            }
            operation.dialogRef = this.fdDialogService.open<
                MealManualItemDialogComponent,
                MealManualItemDialogData,
                MealManualItemDialogResult | null
            >(MealManualItemDialogComponent, {
                preset: 'form',
                size: operation.item === null ? 'xl' : 'md',
                data: this.dialogData(dialogItem, operation.item, items),
            });
            const result = await firstValueFrom(operation.dialogRef.afterClosed());
            if (result === null || result === undefined || !this.isCurrentEdit(operation)) {
                return;
            }
            focusKey = this.applySelection(operation.item, items, result, dialogItem);
        } finally {
            this.finishEdit(operation, focusKey);
        }
    }

    private finishEdit(operation: QuickMealEditOperation, focusKey: string | undefined): void {
        if (this.activeEdit !== operation) {
            return;
        }
        this.activeEdit = undefined;
        this.editingItemKey.set(null);
        if (focusKey !== undefined && operation.dialogRef !== undefined) {
            this.restoreEditFocusAfterRender(focusKey);
        }
    }

    private dialogData(
        item: MealItemFormValues,
        original: QuickMealItem | null,
        items: readonly QuickMealItem[],
    ): MealManualItemDialogData {
        if (original !== null) {
            return { item, edit: true };
        }
        const { date, time, mealType } = this.quickService.details();
        return {
            item,
            edit: false,
            picker: {
                date,
                time,
                mealType: mealType ?? null,
                calorieOffset: quickMealDisplayNutrition(items).calories,
                existing: new Map(items.map(row => [row.key, row.amount])),
            },
        };
    }

    private applySelection(
        original: QuickMealItem | null,
        initialItems: readonly QuickMealItem[],
        result: MealManualItemDialogResult,
        dialogItem: MealItemFormValues,
    ): string | undefined {
        const next = this.toQuickMealItem(result, dialogItem);
        if (original !== null) {
            return this.quickService.updateItem(original.key, next);
        }
        if (this.items() === initialItems) {
            if (result.additional !== undefined && result.additional.length > 0) {
                this.quickService.addItems([next, ...result.additional.map(row => this.toQuickMealItem(row, dialogItem))]);
            } else if (next.type === 'product') {
                this.quickService.addProductWithUndo(next.product, next.amount);
            } else {
                this.quickService.addRecipe(next.recipe, next.amount);
            }
        }
        return undefined;
    }

    private restoreEditFocusAfterRender(key: string): void {
        afterNextRender(
            () => {
                if (this.activeEdit !== undefined || this.document.activeElement !== this.document.body) {
                    return;
                }

                const index = this.items().findIndex(item => item.key === key);
                this.editActions()[index]?.focus();
            },
            { injector: this.injector },
        );
    }

    private isCurrentEdit(operation: QuickMealEditOperation): boolean {
        return (
            this.activeEdit === operation &&
            !this.destroyRef.destroyed &&
            !this.isSaving() &&
            (operation.item === null ? this.hasItems() : this.items().includes(operation.item))
        );
    }

    private cancelEdit(): void {
        const operation = this.activeEdit;
        this.activeEdit = undefined;
        this.editingItemKey.set(null);
        operation?.dialogRef?.close();
    }

    private async createDialogItemAsync(item: QuickMealItem): Promise<MealItemFormValues> {
        if (item.type === 'product') {
            return createMealItemValue(item.product, null, item.amount);
        }

        return this.mealManageFacade.prepareRecipeItemAsync(item.recipe, recipeServingsFromStored(item.amount));
    }

    private toQuickMealItem(item: MealManualItemDialogResult, initial: MealItemFormValues): QuickMealItem {
        if (item.sourceType === MealSourceType.Product) {
            return {
                key: quickProductKey(item.product),
                type: 'product',
                product: item.product,
                amount: item.amount,
            };
        }

        return {
            key: quickRecipeKey(item.recipe),
            type: 'recipe',
            recipe: item.recipe,
            amount: recipeServingsFromInput(
                item.amount,
                item.recipeMass,
                item.recipe === initial.recipe ? initial.originalRecipeServings : undefined,
            ),
        };
    }
}
