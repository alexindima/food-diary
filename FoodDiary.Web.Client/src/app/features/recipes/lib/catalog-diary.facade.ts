import { computed, DestroyRef, effect, inject, Injectable, Injector, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { isUncertainCreateFailure } from 'fd-api/replayable-create';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';

import { AuthService } from '../../../services/auth.service';
import { fastingMinute } from '../../../shared/lib/fasting-time';
import { isMealTypeOption, type MealTypeOption, resolveMealTypeByTime } from '../../../shared/lib/meal-type.util';
import { nutritionConflictKey } from '../../../shared/lib/nutrition-conflict';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import type { MealManageDto } from '../../../shared/models/meal.data';
import { dateInProfileZone, profileDayFormatter } from '../../../shared/platform/profile-calendar-day';
import { isHealthConsentRequiredError } from '../../../shared/privacy/health-consent-error';
import { PrivacyConsentFacade } from '../../../shared/privacy/privacy-consent.facade';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { MEAL_ACTIONS } from '../../meals/contracts/meal-actions';
import type { CatalogPortionData, CatalogPortionSelection } from '../dialogs/catalog-portion/catalog-portion';
import type { PublicRecipe } from '../models/public-recipe.data';
import { CatalogGoalsFacade } from './catalog-goals.facade';
import type { CatalogNutrition } from './catalog-nutrition';

type PendingEntry = {
    owner: string;
    day: string;
    recipeId: string;
    revision: string;
    portions: number;
    payload: MealManageDto;
    key: string;
};

export function mealTypeAt(instant: Date, calendar: Intl.DateTimeFormat | null): MealTypeOption {
    if (calendar === null) {
        return resolveMealTypeByTime(instant);
    }
    // Project only the clock used for suggesting the type. The diary stores the actual instant.
    const clock = new Date(0);
    clock.setHours(0, fastingMinute(instant, calendar.resolvedOptions().timeZone));
    return resolveMealTypeByTime(clock);
}

@Injectable()
export class CatalogDiaryFacade {
    private readonly injector = inject(Injector);
    private readonly auth = inject(AuthService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly goals = inject(CatalogGoalsFacade);
    private readonly calendar = computed(() => profileDayFormatter(this.goals.zone()));
    private readonly day = computed(() => this.goals.day().toDateString());
    private readonly owner = computed(() => (this.auth.isAuthenticated() ? this.auth.getUserId() : null));
    private readonly interrupted = new Subject<void>();
    private pending: PendingEntry | null = null;
    private activeOwner: string | null = null;
    private dialog?: { day: string; close: () => void };
    public readonly busy = signal(false);

    public constructor() {
        effect(() => {
            const owner = this.owner();
            const day = this.day();
            if (this.pending !== null && (this.pending.owner !== owner || this.pending.day !== day)) {
                this.pending = null;
            }
            if (this.activeOwner !== null && this.activeOwner !== owner) {
                this.activeOwner = null;
                untracked(() => {
                    this.interrupt(false);
                });
            } else if (this.dialog !== undefined && this.dialog.day !== day) {
                untracked(() => {
                    this.interrupt(true);
                });
            }
        });
        this.destroyRef.onDestroy(() => this.dialog?.close());
    }

    private interrupt(dayChanged: boolean): void {
        this.interrupted.next();
        this.dialog?.close();
        this.dialog = undefined;
        if (dayChanged) {
            this.notifyNewDay();
        }
    }

    private notifyNewDay(): void {
        this.toast.info(this.translate.instant('PUBLIC_RECIPES.PORTION.DAY_CHANGED'));
    }

    private sameDay(day: string, now: Date): boolean {
        // A suspended tab or the midnight timer can leave the signal briefly behind the clock.
        const calendar = this.calendar();
        const actual = calendar === null ? now : dateInProfileZone(calendar, now.getTime());
        if (this.day() === day && actual.toDateString() === day) {
            return true;
        }
        this.notifyNewDay();
        return false;
    }

    public async chooseAsync(
        recipe: PublicRecipe,
        remaining: CatalogNutrition | null,
        portions: number,
        mealType?: MealTypeOption,
    ): Promise<boolean> {
        const owner = this.owner();
        if (owner === null || owner === '' || this.busy()) {
            return false;
        }
        this.activeOwner = owner;
        this.busy.set(true);
        const active = (): boolean => !this.destroyRef.destroyed && this.activeOwner === owner && this.owner() === owner;
        try {
            const day = this.day();
            const initialType = mealType ?? mealTypeAt(new Date(), this.calendar());
            const selection = await this.chooseAmountAsync({ recipe, remaining, portions, mealType: initialType }, day, active);
            if (selection === undefined || !active()) {
                return false;
            }
            const now = new Date();
            if (this.sameDay(day, now)) {
                await this.saveAsync(this.entry(owner, recipe, selection, now), active);
            }
            return false;
        } catch (error) {
            if (!active()) {
                return false;
            }
            return this.reportFailure(error);
        } finally {
            this.dialog = undefined;
            this.activeOwner = null;
            this.busy.set(false);
        }
    }

    private reportFailure(error: unknown): boolean {
        const conflict = nutritionConflictKey(getStringProperty(getRecordProperty(error, 'error'), 'error'));
        this.toast.error(this.translate.instant(conflict ?? 'QUICK_MEAL.SAVE_ERROR'));
        return conflict !== undefined;
    }

    private async chooseAmountAsync(
        data: CatalogPortionData,
        day: string,
        active: () => boolean,
    ): Promise<CatalogPortionSelection | undefined> {
        const { CatalogPortionComponent } = await import('../dialogs/catalog-portion/catalog-portion');
        if (!active() || !this.sameDay(day, new Date())) {
            return undefined;
        }
        const ref = this.injector
            .get(FdUiDialogService)
            .open<InstanceType<typeof CatalogPortionComponent>, CatalogPortionData, CatalogPortionSelection>(CatalogPortionComponent, {
                width: 'min(100%, 460px)',
                data,
            });
        this.dialog = {
            day,
            close: (): void => {
                ref.close();
            },
        };
        const choice = await firstValueFrom(ref.afterClosed().pipe(takeUntil(this.interrupted), takeUntilDestroyed(this.destroyRef)), {
            defaultValue: undefined,
        });
        this.dialog = undefined;
        return choice !== undefined && choice.portions > 0 && Number.isFinite(choice.portions) && isMealTypeOption(choice.mealType)
            ? choice
            : undefined;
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
            if (!allowed || !active() || !this.sameDay(op.day, new Date())) {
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
            await firstValueFrom(this.injector.get(MEAL_ACTIONS).create(op.payload, op.key).pipe(takeUntil(this.interrupted)));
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

    private entry(owner: string, recipe: PublicRecipe, selection: CatalogPortionSelection, date: Date): PendingEntry {
        const day = this.day();
        const { portions, mealType } = selection;
        const revision = recipe.servingRevision ?? '';
        const last = this.pending;
        if (
            last?.owner === owner &&
            last.recipeId === recipe.id &&
            last.revision === revision &&
            last.portions === portions &&
            last.day === day &&
            last.payload.mealType === mealType
        ) {
            return last;
        }
        const payload: MealManageDto = {
            date,
            mealType,
            isNutritionAutoCalculated: true,
            items: [
                { recipeId: recipe.id, productId: null, expectedRecipeRevision: revision === '' ? undefined : revision, amount: portions },
            ],
        };
        return { owner, day, recipeId: recipe.id, revision, portions, payload, key: crypto.randomUUID() };
    }
}
