import { computed, DestroyRef, inject, Injector, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, EMPTY, finalize, from, type Observable, Subject, switchMap, takeUntil, throwError } from 'rxjs';

import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { getLocalizedNumberFormatter } from '../../../../shared/i18n/localized-number-formatter';
import { resolveTranslateLanguage } from '../../../../shared/i18n/translate-language.utils';
import { type MealTypeOption, resolveMealTypeByTime } from '../../../../shared/lib/meal-type.util';
import { nutritionConflictKey } from '../../../../shared/lib/nutrition-conflict';
import { normalizeSatietyLevel } from '../../../../shared/lib/satiety-level.utils';
import { getRecordProperty, getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { Meal, MealItemManageDto, MealManageDto } from '../../../../shared/models/meal.data';
import { type Product, productMeasurement } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { MEAL_FEEDBACK_TOAST_KEY } from '../../../../shared/notifications/meal-feedback.config';
import { isHealthConsentRequiredError } from '../../../../shared/privacy/health-consent-error';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { MealService } from '../../api/meal.service';
import { getDateInputValue, getTimeInputValue, isExistingMealLocalDateTime } from '../meal-date-input.utils';
import { QUICK_MEAL_DEFAULT_ITEM_AMOUNT } from './quick-meal.config';

export function quickProductKey(product: Product): string {
    const revision = product.measurementRevision ?? 0;
    return revision === 0 ? `product-${product.id}` : `product-${product.id}-v${revision}`;
}

export function quickRecipeKey(recipe: Recipe): string {
    const revision = recipe.servingRevision ?? '';
    return revision.length === 0 ? `recipe-${recipe.id}` : `recipe-${recipe.id}-v${revision}`;
}

export type QuickMealItem = {
    key: string;
    amount: number;
    flashId?: number;
} & ({ type: 'product'; product: Product } | { type: 'recipe'; recipe: Recipe });

export type QuickMealDetails = {
    mealType?: MealTypeOption;
    date: string;
    time: string;
    comment: string;
    preMealSatietyLevel: number | null;
    postMealSatietyLevel: number | null;
};

type QuickMealDraft = QuickMealDetails & { suggestedMealType: MealTypeOption };

type PortionUndo = { toast: FdUiToastRef; before: QuickMealItem[]; after: QuickMealItem[] };
const PORTION_UNDO_MS = 6_000;
const PORTION_DIGITS = 3;

@Service()
export class QuickMealService {
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly mealService = inject(MealService);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly toastService = inject(FdUiToastService);
    private readonly translateService = inject(TranslateService);

    private readonly resetDraft = new Subject<void>();

    private readonly itemsSignal = signal<QuickMealItem[]>([]);
    private readonly detailsSignal = signal(this.createDefaultDetails());
    private readonly isSavingSignal = signal(false);
    private nextFlashId = 0;
    private submittedAmounts = new WeakMap<QuickMealItem, number>();
    private portionUndo: PortionUndo | null = null;
    private isPreviewMode = false;
    private createOperation: { fingerprint: string; key: string } | null = null;

    public readonly items = this.itemsSignal.asReadonly();
    public readonly details = computed<QuickMealDetails>(() => {
        const { suggestedMealType, ...draft } = this.detailsSignal();
        return { ...draft, mealType: draft.mealType ?? suggestedMealType };
    });
    public readonly hasItems = computed(() => this.itemsSignal().length > 0);
    public readonly isSaving = this.isSavingSignal.asReadonly();

    public constructor() {
        this.sessionEvents.authenticated$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.clearSessionDraft();
        });
        this.sessionEvents.sessionEnded$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.clearSessionDraft();
        });
    }

    public addProduct(product: Product, preferredAmount?: number): void {
        if (product.id.length > 0) {
            this.addProductToDraft(product, this.resolveProductAmount(product, preferredAmount), false);
        }
    }

    public addProductWithUndo(product: Product, amount: number): boolean {
        if (product.id.length === 0) {
            return false;
        }
        if (!Number.isFinite(amount) || amount <= 0) {
            this.toastService.error(this.translateService.instant('FORM_ERRORS.INVALID_NUMBER'));
            return false;
        }
        const key = quickProductKey(product);
        const existing = this.itemsSignal().find(item => item.key === key);
        if ((existing?.amount ?? 0) + amount > MAXIMUM_CONSUMED_QUANTITY) {
            this.toastService.error(this.translateService.instant('MEAL_MANAGE.MAX_AMOUNT_ERROR', { max: MAXIMUM_CONSUMED_QUANTITY }));
            return false;
        }
        this.addProductToDraft(product, amount, true);
        return true;
    }

    private addProductToDraft(product: Product, amount: number, undoable: boolean): void {
        const before = this.itemsSignal();
        const key = quickProductKey(product);
        this.refreshDetailsForFirstItem();
        this.upsertItem({
            key,
            type: 'product',
            product,
            amount,
        });

        if (this.isPreviewMode) {
            return;
        }

        if (undoable) {
            this.offerPortionUndo(product, amount, before);
        } else {
            this.dismissPortionUndo();
            this.toastService.success(this.translateService.instant('QUICK_MEAL.ADDED_PRODUCT'));
        }
    }

    private offerPortionUndo(product: Product, amount: number, before: QuickMealItem[]): void {
        const message = this.translateService.instant('PRODUCT_LIST.PORTION_ADDED', {
            name: product.name,
            amount: getLocalizedNumberFormatter(resolveTranslateLanguage(this.translateService), 0, PORTION_DIGITS).format(amount),
            unit: this.translateService.instant(`PRODUCT_AMOUNT_UNITS_SHORT.${product.baseUnit}`),
        });
        const toast = this.toastService.success(message, {
            key: 'quick-meal-portion',
            action: this.translateService.instant('PRODUCT_LIST.PORTION_UNDO'),
            duration: PORTION_UNDO_MS,
        });
        // Rapid repeats refresh the same toast. Its single action targets just the newest immutable draft.
        const reused = this.portionUndo?.toast === toast;
        this.portionUndo = { toast, before, after: this.itemsSignal() };
        if (reused) {
            return;
        }
        toast
            .onAction()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                const undo = this.portionUndo;
                if (undo?.toast === toast && this.itemsSignal() === undo.after) {
                    this.itemsSignal.set(undo.before);
                    this.portionUndo = null;
                }
            });
        toast
            .afterDismissed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.portionUndo?.toast === toast) {
                    this.portionUndo = null;
                }
            });
    }

    private dismissPortionUndo(): void {
        this.portionUndo?.toast.dismiss();
        this.portionUndo = null;
    }

    public addRecipe(recipe: Recipe, servings = QUICK_MEAL_DEFAULT_ITEM_AMOUNT): void {
        if (recipe.id.length === 0) {
            return;
        }

        const key = quickRecipeKey(recipe);
        this.dismissPortionUndo();
        this.refreshDetailsForFirstItem();
        this.upsertItem({
            key,
            type: 'recipe',
            recipe,
            amount: Number.isFinite(servings) && servings > 0 ? servings : QUICK_MEAL_DEFAULT_ITEM_AMOUNT,
        });

        if (this.isPreviewMode) {
            return;
        }

        this.toastService.success(this.translateService.instant('QUICK_MEAL.ADDED_RECIPE'));
    }

    public removeItem(key: string): void {
        this.dismissPortionUndo();
        this.itemsSignal.update(items => items.filter(item => item.key !== key));
    }

    /** Returns the replacement key for an applied edit and the original target key otherwise. */
    public updateItem(key: string, item: QuickMealItem): string {
        const source = item.type === 'product' ? item.product : item.recipe;
        const items = this.itemsSignal();
        const originalIndex = items.findIndex(current => current.key === key);
        if (originalIndex === -1 || source.id.length === 0) {
            return key;
        }

        const flashId = ++this.nextFlashId;
        const updated = items.filter(current => current.key !== key);
        const nextKey = item.type === 'recipe' ? quickRecipeKey(item.recipe) : item.key;
        const existingIndex = updated.findIndex(current => current.key === nextKey);
        const existing = updated[existingIndex];
        if (existing !== undefined) {
            updated[existingIndex] = {
                ...existing,
                amount: existing.amount + item.amount,
                flashId,
            };
        } else {
            updated.splice(originalIndex, 0, { ...item, key: nextKey, flashId });
        }
        this.dismissPortionUndo();
        this.itemsSignal.set(updated);
        return nextKey;
    }

    public clear(): void {
        this.dismissPortionUndo();
        this.resetDraft.next();
        this.createOperation = null;
        this.itemsSignal.set([]);
        this.detailsSignal.set(this.createDefaultDetails());
    }

    public updateDetails(details: Partial<QuickMealDetails>): void {
        this.detailsSignal.update(current => {
            const draft = { ...current, ...details };
            if (draft.date !== current.date || draft.time !== current.time) {
                draft.suggestedMealType = resolveMealTypeByTime(this.mealTypeClock(draft));
            }
            return draft;
        });
    }

    public saveDraft(): void {
        if (this.isPreviewMode) {
            return;
        }

        const items = this.itemsSignal();
        if (items.length === 0 || this.isSavingSignal()) {
            return;
        }

        const { date, time } = this.detailsSignal();
        if (!isExistingMealLocalDateTime(date, time)) {
            this.toastService.error(this.translateService.instant('MEAL_MANAGE.NONEXISTENT_TIME'));
            return;
        }

        if (items.some(item => item.amount > MAXIMUM_CONSUMED_QUANTITY)) {
            this.toastService.error(this.translateService.instant('MEAL_MANAGE.MAX_AMOUNT_ERROR', { max: MAXIMUM_CONSUMED_QUANTITY }));
            return;
        }

        const payload = this.toMealDto(items, new Date(`${date}T${time}`));
        const fingerprint = JSON.stringify(payload);
        if (this.createOperation?.fingerprint !== fingerprint) {
            this.createOperation = { fingerprint, key: crypto.randomUUID() };
        }
        const operation = this.createOperation;
        this.dismissPortionUndo();
        this.submittedAmounts = new WeakMap(items.map(item => [item, item.amount]));
        this.isSavingSignal.set(true);
        this.mealService
            .create(payload, operation.key)
            .pipe(
                catchError((error: unknown) =>
                    isHealthConsentRequiredError(error) ? this.retryAfterConsent(payload, operation.key) : throwError(() => error),
                ),
                takeUntil(this.resetDraft),
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.isSavingSignal.set(false);
                }),
            )
            .subscribe({
                next: () => {
                    this.createOperation = null;
                    this.isSavingSignal.set(false);
                    this.toastService.success(this.translateService.instant('QUICK_MEAL.SAVE_SUCCESS'), { key: MEAL_FEEDBACK_TOAST_KEY });
                    this.invalidation.reportMealMutation();
                    this.removeSubmittedAmounts();
                    if (this.itemsSignal().length === 0) {
                        this.detailsSignal.set(this.createDefaultDetails());
                    }
                },
                error: (error: unknown) => {
                    this.isSavingSignal.set(false);
                    const code = getStringProperty(getRecordProperty(error, 'error'), 'error');
                    const key = nutritionConflictKey(code) ?? 'QUICK_MEAL.SAVE_ERROR';
                    this.toastService.error(this.translateService.instant(key));
                },
            });
    }

    private retryAfterConsent(payload: MealManageDto, idempotencyKey: string): Observable<Meal> {
        const privacy = this.injector.get(PrivacyConsentFacade);
        return from(privacy.ensureHealthConsentAsync(true, { acceptLabelKey: 'PRIVACY_CHOICES.ACCEPT_AND_SAVE' })).pipe(
            switchMap(allowed => {
                if (allowed) {
                    return this.mealService.create(payload, idempotencyKey);
                }
                if (privacy.failed()) {
                    this.toastService.error(
                        this.translateService.instant(privacy.needsReload() ? 'PRIVACY_CHOICES.RELOAD' : 'PRIVACY_CHOICES.ERROR'),
                    );
                }
                return EMPTY;
            }),
        );
    }

    public syncPreview(products: readonly Product[], recipes: readonly Recipe[], initialItems: QuickMealItem[]): void {
        if (!this.isPreviewMode) {
            this.setPreviewItems(initialItems);
            return;
        }

        this.itemsSignal.update(items =>
            items.map(item => {
                if (item.type === 'product') {
                    const product = products.find(candidate => quickProductKey(candidate) === quickProductKey(item.product));
                    return product === undefined ? item : { ...item, product };
                }

                const recipe = recipes.find(candidate => quickRecipeKey(candidate) === quickRecipeKey(item.recipe));
                return recipe === undefined ? item : { ...item, recipe };
            }),
        );
    }

    public setPreviewItems(items: QuickMealItem[]): void {
        this.dismissPortionUndo();
        this.isPreviewMode = true;
        this.isSavingSignal.set(false);
        this.itemsSignal.set(items);
        this.detailsSignal.set(this.createDefaultDetails());
    }

    public exitPreview(): void {
        if (!this.isPreviewMode) {
            return;
        }

        this.clear();
        this.isPreviewMode = false;
    }

    private clearSessionDraft(): void {
        this.clear();
        this.isSavingSignal.set(false);
        this.isPreviewMode = false;
    }

    private resolveProductAmount(product: Product, preferredAmount?: number): number {
        if (preferredAmount !== undefined && Number.isFinite(preferredAmount) && preferredAmount > 0) {
            return preferredAmount;
        }

        if (Number.isFinite(product.defaultPortionAmount) && product.defaultPortionAmount > 0) {
            return product.defaultPortionAmount;
        }

        if (Number.isFinite(product.baseAmount) && product.baseAmount > 0) {
            return product.baseAmount;
        }

        return QUICK_MEAL_DEFAULT_ITEM_AMOUNT;
    }

    private refreshDetailsForFirstItem(): void {
        if (this.itemsSignal().length === 0) {
            this.detailsSignal.set(this.createDefaultDetails());
        }
    }

    private upsertItem(newItem: QuickMealItem): void {
        this.itemsSignal.update(items => {
            const flashId = ++this.nextFlashId;
            const existingIndex = items.findIndex(item => item.key === newItem.key);
            const existing = items[existingIndex];
            if (existing !== undefined) {
                const updated = [...items];
                const merged = { ...existing, amount: existing.amount + newItem.amount, flashId };
                updated[existingIndex] = merged;
                const submitted = this.submittedAmounts.get(existing);
                if (submitted !== undefined) {
                    this.submittedAmounts.set(merged, submitted);
                }
                return updated;
            }

            return [...items, { ...newItem, flashId }];
        });
    }

    private removeSubmittedAmounts(): void {
        this.dismissPortionUndo();
        // New or edited entries belong to the next draft; merged additions retain only their unsaved portion.
        this.itemsSignal.update(items =>
            items.flatMap(item => {
                const submitted = this.submittedAmounts.get(item);
                if (submitted === undefined) {
                    return [item];
                }
                const amount = item.amount - submitted;
                return amount > 0 ? [{ ...item, amount }] : [];
            }),
        );
        this.submittedAmounts = new WeakMap<QuickMealItem, number>();
    }

    private toMealDto(items: QuickMealItem[], date: Date): MealManageDto {
        const mappedItems = items.map((item): MealItemManageDto =>
            item.type === 'product'
                ? { productId: item.product.id, recipeId: null, amount: item.amount, ...productMeasurement(item.product) }
                : {
                      productId: null,
                      recipeId: item.recipe.id,
                      expectedRecipeRevision: item.recipe.servingRevision ?? undefined,
                      amount: item.amount,
                  },
        );

        return {
            date,
            mealType: this.details().mealType,
            comment: this.resolveComment(),
            imageUrl: undefined,
            imageAssetId: undefined,
            items: mappedItems,
            isNutritionAutoCalculated: true,
            preMealSatietyLevel: normalizeSatietyLevel(this.detailsSignal().preMealSatietyLevel),
            postMealSatietyLevel: normalizeSatietyLevel(this.detailsSignal().postMealSatietyLevel),
        };
    }

    private mealTypeClock({ date, time }: QuickMealDetails): Date {
        return isExistingMealLocalDateTime(date, time) ? new Date(`${date}T${time}`) : new Date();
    }

    private createDefaultDetails(): QuickMealDraft {
        const now = new Date();
        return {
            suggestedMealType: resolveMealTypeByTime(now),
            date: getDateInputValue(now),
            time: getTimeInputValue(now),
            comment: '',
            preMealSatietyLevel: null,
            postMealSatietyLevel: null,
        };
    }

    private resolveComment(): string | undefined {
        const comment = this.detailsSignal().comment.trim();
        return comment.length > 0 ? comment : undefined;
    }
}
