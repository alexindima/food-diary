import { computed, DestroyRef, effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { isUncertainCreateFailure } from 'fd-api/replayable-create';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { resolveMealTypeByTime } from '../../../shared/lib/meal-type.util';
import { nutritionConflictKey } from '../../../shared/lib/nutrition-conflict';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import type { MealManageDto } from '../../../shared/models/meal.data';
import { isHealthConsentRequiredError } from '../../../shared/privacy/health-consent-error';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { MEAL_ACTIONS } from '../../meals/contracts/meal-actions';
import type { CatalogPortionData } from '../dialogs/catalog-portion/catalog-portion';
import type { PublicRecipe } from '../models/public-recipe.data';
import type { CatalogNutrition } from './catalog-nutrition';

type PendingEntry = { owner: string; recipeId: string; revision: string; portions: number; payload: MealManageDto; key: string };

@Injectable()
export class CatalogDiaryFacade {
    private readonly injector = inject(Injector);
    private readonly auth = inject(AuthService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly owner = computed(() => (this.auth.isAuthenticated() ? this.auth.getUserId() : null));
    private readonly accountChanged = new Subject<void>();
    private pending: PendingEntry | null = null;
    private activeOwner: string | null = null;
    private closeDialog?: () => void;
    public readonly busy = signal(false);

    public constructor() {
        effect(() => {
            const owner = this.owner();
            if (this.pending !== null && this.pending.owner !== owner) {
                this.pending = null;
            }
            if (this.activeOwner !== null && this.activeOwner !== owner) {
                this.activeOwner = null;
                untracked(() => {
                    this.accountChanged.next();
                    this.closeDialog?.();
                });
            }
        });
        this.destroyRef.onDestroy(() => this.closeDialog?.());
    }

    public async chooseAsync(recipe: PublicRecipe, remaining: CatalogNutrition | null, portions: number): Promise<boolean> {
        const owner = this.owner();
        if (owner === null || owner === '' || this.busy()) {
            return false;
        }
        this.activeOwner = owner;
        this.busy.set(true);
        const active = (): boolean => !this.destroyRef.destroyed && this.activeOwner === owner && this.owner() === owner;
        try {
            const amount = await this.chooseAmountAsync({ recipe, remaining, portions }, active);
            if (amount === undefined || !active()) {
                return false;
            }
            await this.saveAsync(this.entry(owner, recipe, amount), active);
            return false;
        } catch (error) {
            if (!active()) {
                return false;
            }
            const conflict = nutritionConflictKey(getStringProperty(getRecordProperty(error, 'error'), 'error'));
            this.toast.error(this.translate.instant(conflict ?? 'QUICK_MEAL.SAVE_ERROR'));
            return conflict !== undefined;
        } finally {
            this.closeDialog = undefined;
            this.activeOwner = null;
            this.busy.set(false);
        }
    }

    private async chooseAmountAsync(data: CatalogPortionData, active: () => boolean): Promise<number | undefined> {
        const { CatalogPortionComponent } = await import('../dialogs/catalog-portion/catalog-portion');
        if (!active()) {
            return undefined;
        }
        const ref = this.injector
            .get(FdUiDialogService)
            .open<InstanceType<typeof CatalogPortionComponent>, CatalogPortionData, number>(CatalogPortionComponent, {
                width: 'min(100%, 460px)',
                data,
            });
        this.closeDialog = (): void => {
            ref.close();
        };
        const amount = await firstValueFrom(ref.afterClosed().pipe(takeUntil(this.accountChanged), takeUntilDestroyed(this.destroyRef)), {
            defaultValue: undefined,
        });
        this.closeDialog = undefined;
        return typeof amount === 'number' && amount > 0 && Number.isFinite(amount) ? amount : undefined;
    }

    private async saveAsync(op: PendingEntry, active: () => boolean): Promise<void> {
        try {
            await this.createAsync(op);
        } catch (error) {
            if (!isHealthConsentRequiredError(error) || !active()) {
                throw error;
            }
            const allowed = await this.injector
                .get(PrivacyConsentFacade)
                .ensureHealthConsentAsync(true, { acceptLabelKey: 'PRIVACY_CHOICES.ACCEPT_AND_SAVE' });
            if (!allowed || !active()) {
                return;
            }
            await this.createAsync(op);
        }
        if (this.owner() === op.owner) {
            this.invalidation.reportMealMutation();
        }
        if (active()) {
            this.toast.success(this.translate.instant('QUICK_MEAL.SAVE_SUCCESS'));
        }
    }

    private async createAsync(op: PendingEntry): Promise<void> {
        this.pending = null;
        try {
            await firstValueFrom(this.injector.get(MEAL_ACTIONS).create(op.payload, op.key).pipe(takeUntil(this.accountChanged)));
        } catch (error) {
            // Keep the timestamp and key only if the write may have succeeded without a response.
            if (
                this.activeOwner === op.owner &&
                (isUncertainCreateFailure(error) || (error instanceof Error && error.name === 'TimeoutError'))
            ) {
                this.pending = op;
            }
            throw error;
        }
    }

    private entry(owner: string, recipe: PublicRecipe, portions: number): PendingEntry {
        const revision = recipe.servingRevision ?? '';
        const date = new Date();
        const last = this.pending;
        if (
            last?.owner === owner &&
            last.recipeId === recipe.id &&
            last.revision === revision &&
            last.portions === portions &&
            last.payload.date.toDateString() === date.toDateString()
        ) {
            return last;
        }
        const payload: MealManageDto = {
            date,
            mealType: resolveMealTypeByTime(date),
            isNutritionAutoCalculated: true,
            items: [
                { recipeId: recipe.id, productId: null, expectedRecipeRevision: revision === '' ? undefined : revision, amount: portions },
            ],
        };
        return { owner, recipeId: recipe.id, revision, portions, payload, key: crypto.randomUUID() };
    }
}
