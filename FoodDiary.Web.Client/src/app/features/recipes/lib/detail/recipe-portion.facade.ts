import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form } from '@angular/forms/signals';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { firstValueFrom } from 'rxjs';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { getLocalizedNumberFormatter } from '../../../../shared/i18n/localized-number-formatter';
import type { Recipe } from '../../../../shared/models/recipe.data';
import { isConsumedQuantity } from '../../../../shared/models/semantics/meal-quantity';
import { injectRecipePortionDraft } from '../../../meals/contracts/quick-meal';
import { RecipeService } from '../../api/recipe.service';
import { cookedGramsPerServing } from '../recipe-weight';
import { RecipeDetailFacade } from './recipe-detail.facade';

type DetailInput = Recipe & {
    openCooking?: boolean;
    onFavoriteChange?: (changed: boolean) => void;
    portionOnly?: boolean;
    editDraft?: boolean;
    rowKey?: string;
    recommendedServings?: number | null;
    expectedRevision?: string | null;
    isCurrent?: () => boolean;
};
type Unit = 'servings' | 'grams';
const PRECISION = 6;
const DISPLAY_PRECISION = 2;
const MIN_DISPLAY_AMOUNT = 0.01;
const SERVING_STEP = 0.25;
const GRAMS_STEP = 10;

@Injectable()
export class RecipePortionFacade {
    private readonly service = inject(RecipeService);
    private readonly detail = inject(RecipeDetailFacade);
    private readonly destroy = inject(DestroyRef);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    public readonly initial = inject<DetailInput>(FD_UI_DIALOG_DATA);
    public readonly language = injectCurrentLanguage();
    public readonly recipe = signal<Recipe>(this.initial);
    public readonly tab = signal(this.initial.openCooking === true ? 'cook' : 'portion');
    public readonly checking = signal(false);
    public readonly changed = signal(
        Boolean(this.initial.expectedRevision) && this.initial.expectedRevision !== this.initial.servingRevision,
    );
    public readonly recommended = computed(() =>
        !this.changed() && isConsumedQuantity(this.initial.recommendedServings) ? this.initial.recommendedServings : null,
    );
    public readonly grams = computed(() => cookedGramsPerServing(this.recipe()));
    public readonly mode = signal<'add' | 'replace'>('add');
    public readonly unit = signal<Unit>('servings');
    public readonly input = signal<number | null>(
        this.recommended() ?? (isConsumedQuantity(this.initial.preferredServings) ? this.initial.preferredServings : 1),
    );
    public readonly fields = form(this.input);
    public readonly step = computed(() => (this.unit() === 'grams' ? GRAMS_STEP : SERVING_STEP));
    private readonly factor = computed(() => (this.unit() === 'grams' ? (this.grams() ?? 1) : 1));
    // Preserve the unrounded number of servings across a display-unit round trip.
    private readonly original = signal<{ value: number; servings: number } | undefined>(undefined);
    public readonly amount = computed(() => {
        const value = this.input();
        if (value === null) {
            return null;
        }
        const exact = this.original();
        return exact?.value === value ? exact.servings : value / this.factor();
    });
    public readonly draft = injectRecipePortionDraft(this.recipe, this.amount, this.mode, {
        rowKey: this.initial.rowKey,
        enabled: () => this.tab() === 'portion',
    });
    public readonly currentLabel = computed(() => this.label(this.draft.currentAmount(), this.draft.stale()));
    public readonly selectedLabel = computed(() => this.label(this.amount(), false, true));
    public readonly finalLabel = computed(() => this.label(this.draft.totalAmount()));
    public readonly equivalent = computed(() => (this.grams() === null ? '' : this.label(this.amount(), this.unit() === 'grams')));
    public readonly error = computed(() => {
        if (this.draft.conflict()) {
            return 'RECIPE_PORTION.CONFLICT';
        }
        if (this.draft.totalAmount() === null) {
            return 'RECIPE_PORTION.INVALID';
        }
        return null;
    });

    public constructor() {
        if (this.draft.stale() || this.initial.editDraft === true) {
            this.mode.set('replace');
            this.input.set(this.draft.currentAmount());
        }
    }
    public switchUnit(unit: Unit): void {
        if (unit === this.unit() || this.grams() === null) {
            return;
        }
        const amount = this.amount();
        this.unit.set(unit);
        if (amount !== null) {
            this.choose(amount);
        }
    }
    public choose(servings: number): void {
        const value = Number((servings * this.factor()).toFixed(PRECISION));
        this.original.set({ value, servings });
        this.input.set(value);
    }
    public stepBy(direction: number): void {
        this.original.set(undefined);
        this.input.set(Number(((this.input() ?? 0) + direction * this.step()).toFixed(PRECISION)));
    }
    public async applyAsync(): Promise<void> {
        if (!this.canSubmit()) {
            return;
        }
        this.checking.set(true);
        const shown = this.recipe();
        const selection = this.amount(),
            mode = this.mode(),
            day = this.draft.day();
        try {
            const fresh = await firstValueFrom(this.service.getById(shown.id, true).pipe(takeUntilDestroyed(this.destroy)), {
                defaultValue: null,
            });
            if (!this.current()) {
                return;
            }
            if (!this.acceptSnapshot(fresh, shown)) {
                return;
            }
            if (this.amount() !== selection || this.mode() !== mode || this.draft.day() !== day || !this.draft.valid()) {
                return;
            }
            if (this.draft.apply(fresh)) {
                this.detail.addToMeal(fresh);
            } else {
                this.toast.error(this.translate.instant('RECIPE_PORTION.CONFLICT'));
            }
        } finally {
            this.checking.set(false);
        }
    }

    private acceptSnapshot(fresh: Recipe | null, shown: Recipe): fresh is Recipe {
        if (fresh?.id !== shown.id || !Boolean(fresh.servingRevision)) {
            this.toast.error(this.translate.instant('ERRORS.LOAD_FAILED_MESSAGE'));
            return false;
        }
        if (
            fresh.servingRevision !== shown.servingRevision ||
            cookedGramsPerServing(fresh) !== this.grams() ||
            fresh.servings !== shown.servings
        ) {
            const previousAmount = this.amount();
            this.changed.set(true);
            this.recipe.set(fresh);
            this.detail.initialize(fresh, this.initial.onFavoriteChange);
            if (this.draft.stale()) {
                this.mode.set('replace');
            }
            // Keep the quantity in the unit the user entered when the yield changes.
            if (this.unit() === 'grams') {
                this.original.set(undefined);
                if (this.grams() === null) {
                    this.unit.set('servings');
                    this.input.set(previousAmount);
                }
            }
            return false;
        }
        return true;
    }
    private canSubmit(): boolean {
        return !this.checking() && this.draft.valid() && this.current();
    }
    private current(): boolean {
        return !this.destroy.destroyed && this.initial.isCurrent?.() !== false;
    }
    private label(amount: number | null, servings = false, action = false): string {
        const lang = this.language();
        if (!isConsumedQuantity(amount)) {
            return '—';
        }
        const grams = servings ? null : this.grams();
        const quantity = grams === null ? amount : amount * grams;
        const precision = quantity >= MIN_DISPLAY_AMOUNT && (grams !== null || servings) ? DISPLAY_PRECISION : PRECISION;
        const value = getLocalizedNumberFormatter(lang, 0, precision).format(quantity);
        if (grams !== null) {
            return `${value} ${this.translate.instant('GENERAL.UNITS.G')}`;
        }
        const unit = servingUnit(lang, quantity, precision, action);
        return `${value} ${this.translate.instant(unit)}`;
    }
}

function servingUnit(language: string, quantity: number, precision: number, action: boolean): string {
    const plural = new Intl.PluralRules(language, { maximumFractionDigits: precision }).select(quantity);
    return action && plural === 'one' ? 'RECIPE_PORTION.ONE' : `QUICK_MEAL.SERVINGS_${plural.toUpperCase()}`;
}
