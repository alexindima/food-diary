import { computed, DestroyRef, effect, inject, Injector, Service, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import {
    catchError,
    EMPTY,
    finalize,
    from,
    merge,
    type Observable,
    Subject,
    type Subscription,
    switchMap,
    takeUntil,
    throwError,
    timer,
} from 'rxjs';

import { AuthService } from '../../../../services/auth.service';
import { BrowserSessionStateService } from '../../../../shared/auth/browser-session-state.service';
import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import { resolveMealTypeByTime } from '../../../../shared/lib/meal-type.util';
import { nutritionConflictKey } from '../../../../shared/lib/nutrition-conflict';
import { normalizeSatietyLevel } from '../../../../shared/lib/satiety-level.utils';
import { getRecordProperty, getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { Meal, MealItemManageDto, MealManageDto } from '../../../../shared/models/meal.data';
import { type Product, productMeasurement } from '../../../../shared/models/product.data';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { MAXIMUM_CONSUMED_QUANTITY } from '../../../../shared/models/semantics/meal-quantity';
import { MEAL_FEEDBACK_TOAST_KEY } from '../../../../shared/notifications/meal-feedback.config';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import { isHealthConsentRequiredError } from '../../../../shared/privacy/health-consent-error';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { MealService } from '../../api/meal.service';
import { MEAL_MANAGE_COMMENT_LIMIT } from '../manage/meal-manage.config';
import { getDateInputValue, getTimeInputValue, isExistingMealLocalDateTime } from '../meal-date-input.utils';
import { QUICK_MEAL_DEFAULT_ITEM_AMOUNT } from './quick-meal.config';
import {
    QUICK_MEAL_SESSION_KEY,
    type QuickMealDetails,
    type QuickMealDraft,
    type QuickMealItem,
    readSessionDraft,
    type SessionDraft,
    sessionItem,
} from './quick-meal-session';

export type { QuickMealDetails, QuickMealDraft, QuickMealItem } from './quick-meal-session';

export function quickProductKey(product: Product): string {
    const revision = product.measurementRevision ?? 0;
    return revision === 0 ? `product-${product.id}` : `product-${product.id}-v${revision}`;
}

export function quickRecipeKey(recipe: Recipe): string {
    const revision = recipe.servingRevision ?? '';
    return revision.length === 0 ? `recipe-${recipe.id}` : `recipe-${recipe.id}-v${revision}`;
}

type UndoKind = 'add' | 'remove' | 'clear';
type DraftUndo = SessionDraft & { kind: UndoKind };
const UNDO_MS = 7_000;

@Service()
export class QuickMealService {
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly mealService = inject(MealService);
    private readonly sessionEvents = inject(SessionEventsService);
    private readonly browserSession = inject(BrowserSessionStateService);
    private readonly storage = inject(BrowserStorageService);
    private readonly toastService = inject(FdUiToastService);
    private readonly translateService = inject(TranslateService);

    private readonly resetDraft = new Subject<void>();

    private readonly itemsSignal = signal<QuickMealItem[]>([]);
    private readonly detailsSignal = signal(this.createDefaultDetails());
    private readonly isSavingSignal = signal(false);
    private readonly undo = signal<DraftUndo | null>(null);
    private readonly owner = computed(() => {
        if (this.browserSession.contextId() !== null || (this.browserSession.sessionId() === null && !this.browserSession.telegram)) {
            return null;
        }
        return this.injector.get(AuthService).getUserId();
    });
    private draftOwner = this.owner();
    private nextFlashId = 0;
    private submittedAmounts = new WeakMap<QuickMealItem, number>();
    private undoExpiry: Subscription | undefined;
    private isPreviewMode = false;
    private createOperation: SessionDraft['operation'] = null;

    public readonly items = this.itemsSignal.asReadonly();
    public readonly details = computed<QuickMealDetails>(() => {
        const { suggestedMealType, ...draft } = this.detailsSignal();
        return { ...draft, mealType: draft.mealType ?? suggestedMealType };
    });
    public readonly hasItems = computed(() => this.itemsSignal().length > 0);
    public readonly isSaving = this.isSavingSignal.asReadonly();
    public readonly undoKind = computed(() => this.undo()?.kind ?? null);

    public constructor() {
        this.restoreDraft();
        merge(this.sessionEvents.authenticated$, this.sessionEvents.sessionEnded$, this.sessionEvents.localSessionInvalidating$)
            .pipe(takeUntilDestroyed())
            .subscribe(() => {
                this.clearSessionDraft();
                this.draftOwner = this.owner();
            });
        effect(() => {
            const owner = this.owner();
            untracked(() => {
                if (this.draftOwner !== owner) {
                    if (this.draftOwner !== null) {
                        this.clearSessionDraft();
                    } else if (!this.isPreviewMode) {
                        this.resetMemory();
                    }
                    this.draftOwner = owner;
                    this.restoreDraft();
                }
            });
        });
    }

    public addProduct(product: Product, preferredAmount?: number): void {
        if (product.id.length > 0) {
            this.addProductToDraft(product, this.resolveProductAmount(product, preferredAmount));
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
        this.addProductToDraft(product, amount);
        return true;
    }

    private addProductToDraft(product: Product, amount: number): void {
        const key = quickProductKey(product);
        this.upsertItem({
            key,
            type: 'product',
            product,
            amount,
        });
    }

    private offerUndo(kind: UndoKind): void {
        this.dismissUndo();
        if (this.isPreviewMode) {
            return;
        }
        this.undo.set({ kind, items: this.itemsSignal(), details: this.detailsSignal(), operation: this.createOperation });
        this.undoExpiry = timer(UNDO_MS)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.undo.set(null);
            });
    }

    private dismissUndo(): void {
        this.undoExpiry?.unsubscribe();
        this.undo.set(null);
    }

    public undoLast(): void {
        const before = this.undo();
        if (before === null || this.draftOwner !== this.owner()) {
            return;
        }
        this.dismissUndo();
        if (!this.hasItems()) {
            this.detailsSignal.set(before.details);
            this.createOperation = before.operation;
        }
        this.itemsSignal.set(before.items);
        this.persistDraft();
    }

    public clearWithUndo(): void {
        if (!this.hasItems() || this.isSaving()) {
            return;
        }
        this.offerUndo('clear');
        this.itemsSignal.set([]);
        this.detailsSignal.set(this.createDefaultDetails());
        this.createOperation = null;
        this.persistDraft();
    }

    public addRecipe(recipe: Recipe, servings = QUICK_MEAL_DEFAULT_ITEM_AMOUNT): void {
        if (recipe.id.length === 0) {
            return;
        }

        const key = quickRecipeKey(recipe);
        this.upsertItem({
            key,
            type: 'recipe',
            recipe,
            amount: Number.isFinite(servings) && servings > 0 ? servings : QUICK_MEAL_DEFAULT_ITEM_AMOUNT,
        });
    }

    public removeItem(key: string): void {
        const next = this.itemsSignal().filter(item => item.key !== key);
        if (next.length === this.itemsSignal().length) {
            return;
        }
        this.offerUndo('remove');
        this.itemsSignal.set(next);
        if (next.length === 0) {
            this.detailsSignal.set(this.createDefaultDetails());
            this.createOperation = null;
        }
        this.persistDraft();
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
        const nextKey = item.type === 'recipe' ? quickRecipeKey(item.recipe) : quickProductKey(item.product);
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
        this.dismissUndo();
        this.itemsSignal.set(updated);
        this.persistDraft();
        return nextKey;
    }

    public clear(): void {
        this.resetMemory();
        this.persistDraft();
    }

    private resetMemory(): void {
        this.dismissUndo();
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
        this.persistDraft();
    }

    public saveDraft(): void {
        if (this.isPreviewMode || this.draftOwner !== this.owner()) {
            return;
        }

        const items = this.itemsSignal();
        if (items.length === 0 || this.isSavingSignal()) {
            return;
        }

        if (this.detailsSignal().comment.length > MEAL_MANAGE_COMMENT_LIMIT) {
            this.toastService.error(this.translateService.instant('QUICK_MEAL.COMMENT_TOO_LONG', { max: MEAL_MANAGE_COMMENT_LIMIT }));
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
        this.dismissUndo();
        this.persistDraft();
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
                    this.persistDraft();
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
        this.resetMemory();
        this.isPreviewMode = true;
        this.itemsSignal.set(items);
    }

    public exitPreview(): void {
        if (!this.isPreviewMode) {
            return;
        }

        this.resetMemory();
        this.isPreviewMode = false;
        this.restoreDraft();
    }

    private clearSessionDraft(): void {
        this.isPreviewMode = false;
        this.resetMemory();
        this.storage.removeItem('session', QUICK_MEAL_SESSION_KEY);
    }

    private restoreDraft(): void {
        if (this.draftOwner === null || this.isPreviewMode) {
            return;
        }
        const value = this.storage.getJson('session', QUICK_MEAL_SESSION_KEY);
        const draft = readSessionDraft(value, this.draftOwner);
        if (draft === null || !this.hasValidKeys(draft.items)) {
            this.storage.removeItem('session', QUICK_MEAL_SESSION_KEY);
            return;
        }
        this.itemsSignal.set(draft.items);
        this.detailsSignal.set(draft.details);
        this.createOperation = draft.operation;
    }

    private hasValidKeys(items: QuickMealItem[]): boolean {
        const keys = new Set(items.map(item => item.key));
        return (
            keys.size === items.length &&
            items.every(item => item.key === (item.type === 'product' ? quickProductKey(item.product) : quickRecipeKey(item.recipe)))
        );
    }

    private persistDraft(): void {
        if (this.isPreviewMode || this.draftOwner === null || this.draftOwner !== this.owner()) {
            return;
        }
        if (!this.hasItems()) {
            this.storage.removeItem('session', QUICK_MEAL_SESSION_KEY);
            return;
        }
        this.storage.setJson('session', QUICK_MEAL_SESSION_KEY, {
            owner: this.draftOwner,
            items: this.itemsSignal().map(sessionItem),
            details: this.detailsSignal(),
            operation: this.createOperation,
        });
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
        this.offerUndo('add');
        this.refreshDetailsForFirstItem();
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
        this.persistDraft();
    }

    private removeSubmittedAmounts(): void {
        this.dismissUndo();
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
