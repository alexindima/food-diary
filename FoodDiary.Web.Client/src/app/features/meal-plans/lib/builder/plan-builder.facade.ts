import { computed, DestroyRef, effect, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { form } from '@angular/forms/signals';
import { Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, finalize, of } from 'rxjs';

import { SessionEventsService } from '../../../../shared/auth/session-events.service';
import type { ItemSelectDialogComponent } from '../../../../shared/dialogs/item-select-dialog/item-select-dialog';
import type {
    ItemSelectDialogData,
    ItemSelectResult,
} from '../../../../shared/dialogs/item-select-dialog/item-select-dialog-lib/item-select-dialog.types';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { afterOwnedDialogClosed } from '../../../../shared/ui/after-owned-dialog-closed';
import { NUTRITION_GOAL_LOOKUP } from '../../../goals/contracts/nutrition-goal-lookup';
import { PersonalPlanFacade } from '../personal-plan.facade';
import {
    addPlanSelection,
    buildDraft,
    copyDay,
    type DraftItem,
    itemNutrition,
    MEAL_SLOTS,
    type MealSlot,
    type Nutrition,
    PLAN_DAYS,
    type PlanFood,
    planPickerOptions,
    totals,
    validAmount,
} from './plan-draft';

type BuilderItem = {
    index: number;
    key: string;
    name: string;
    mealType: MealSlot;
    product: boolean;
    unit: string;
    invalid: boolean;
    nutrition: Nutrition;
};

export type BuilderSlot = (typeof MEAL_SLOTS)[number] & {
    items: BuilderItem[];
    calories: number | null;
    hasRecipe: boolean;
    productCount: number;
};

function rowView(item: DraftItem, index: number): BuilderItem {
    const { food } = item;
    const product = food.type === 'Product';
    return {
        index,
        key: [item.day, item.mealType, food.type, product ? food.product.id : food.recipe.id].join('/'),
        name: product ? food.product.name : food.recipe.name,
        mealType: item.mealType,
        product,
        unit: product ? `GENERAL.UNITS.${food.product.baseUnit}` : 'MEAL_PLANS.UI.PORTIONS',
        invalid: !validAmount(item),
        nutrition: itemNutrition(item),
    };
}

function buildSlots(entries: BuilderItem[]): BuilderSlot[] {
    return MEAL_SLOTS.map(slot => {
        const items = entries.filter(entry => entry.mealType === slot.type);
        return {
            ...slot,
            items,
            calories: totals(items.map(item => item.nutrition)).calories,
            hasRecipe: items.some(item => !item.product),
            productCount: items.filter(item => item.product).length,
        };
    });
}

@Injectable()
export class PlanBuilderFacade {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroy = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly toast = inject(FdUiToastService);
    private readonly router = inject(Router);
    private readonly loadGoals = inject(NUTRITION_GOAL_LOOKUP);
    private readonly session = inject(SessionEventsService);
    public readonly plan = inject(PersonalPlanFacade);
    private readonly language = injectCurrentLanguage();
    private readonly goals = toSignal(this.loadGoals().pipe(catchError(() => of(null))));
    private readonly rows = signal<DraftItem[]>([]);
    private readonly name = signal('');
    private readonly picking = signal(false);
    private closePicker?: () => void;
    private operation: { revision: string; key: string } | null = null;
    public readonly goal = computed(() => this.goals()?.dailyCalorieTarget ?? null);
    public readonly day = signal(1);
    public readonly nameField = form(this.name);
    public readonly fields = form(this.rows);
    public readonly busy = computed(() => this.plan.busy() || this.picking() || this.plan.saved() !== null);
    public readonly draft = computed(() => {
        this.language();
        const name = this.name().trim();
        return buildDraft(name.length > 0 ? name : this.translate.instant('MEAL_PLANS.RECIPE_STATUS.DEFAULT_NAME'), this.rows());
    });
    public readonly days = computed(() =>
        PLAN_DAYS.map(number => {
            const rows = this.rows().filter(row => row.day === number);
            return { number, filled: rows.length > 0, invalid: rows.some(row => !validAmount(row)) };
        }),
    );
    public readonly copyTargets = computed(() => this.days().filter(day => !day.filled));
    public readonly invalidDay = computed(() => this.days().find(day => day.invalid)?.number);
    private readonly current = computed(() => this.rows().flatMap((row, index) => (row.day === this.day() ? [rowView(row, index)] : [])));
    public readonly slots = computed(() => buildSlots(this.current()));
    public readonly nutrition = computed(() => totals(this.current().map(item => item.nutrition)));
    public readonly canCopy = computed(
        () => this.current().length > 0 && this.copyTargets().length > 0 && !this.current().some(item => item.invalid),
    );

    public constructor() {
        this.session.sessionEnded$.pipe(takeUntilDestroyed()).subscribe(() => {
            this.operation = null;
            this.picking.set(false);
            this.closePicker?.();
            this.rows.set([]);
            this.name.set('');
        });
        effect(() => {
            const saved = this.plan.saved();
            if (saved !== null) {
                void this.router.navigate(['/meal-plans', saved.id], { replaceUrl: true });
            }
        });
    }

    public async pickAsync(mealType: MealSlot, initialTab: PlanFood['type']): Promise<void> {
        if (this.busy() || this.plan.preview() !== null) {
            return;
        }
        const target = { day: this.day(), mealType, initialTab };
        const data = planPickerOptions(this.rows(), target);
        if (data.maxItems !== undefined && data.maxItems <= 0) {
            this.toast.error(this.translate.instant('MEAL_PLANS.BUILDER.PRODUCT_LIMIT'));
            return;
        }
        this.picking.set(true);
        try {
            const { ItemSelectDialogComponent: picker } = await import('../../../../shared/dialogs/item-select-dialog/item-select-dialog');
            if (this.destroy.destroyed || !this.picking()) {
                return;
            }
            const dialog = this.dialogs.open<ItemSelectDialogComponent, ItemSelectDialogData, ItemSelectResult | null>(picker, {
                size: 'lg',
                data,
            });
            this.closePicker = (): void => {
                dialog.close();
            };
            afterOwnedDialogClosed(dialog, this.destroy)
                .pipe(
                    finalize(() => {
                        this.picking.set(false);
                        this.closePicker = undefined;
                    }),
                )
                .subscribe(item => {
                    if (item === null || item === undefined || item.type === 'Text' || !this.picking()) {
                        return;
                    }
                    const rows = addPlanSelection(this.rows(), target, item);
                    if (initialTab === 'Product' && rows === this.rows()) {
                        this.toast.error(this.translate.instant('MEAL_PLANS.BUILDER.DUPLICATE'));
                    }
                    this.rows.set(rows);
                });
        } catch {
            this.picking.set(false);
            this.toast.error(this.translate.instant('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED'));
        }
    }

    public remove(index: number): void {
        this.rows.update(rows => rows.filter((_, i) => i !== index));
    }

    public copy(to: number): void {
        if (this.canCopy() && this.copyTargets().some(target => target.number === to)) {
            this.rows.update(rows => copyDay(rows, this.day(), to));
            this.day.set(to);
        }
    }

    public review(): void {
        const draft = this.draft();
        if (draft !== null && !this.busy()) {
            this.plan.review(draft);
        }
    }

    public confirm(): void {
        const preview = this.plan.preview();
        if (preview === null || this.busy()) {
            return;
        }
        if (this.operation?.revision !== preview.revision) {
            this.operation = { revision: preview.revision, key: crypto.randomUUID() };
        }
        this.plan.confirm(this.operation.key);
    }

    public back(): void {
        if (this.plan.preview() !== null) {
            this.plan.reset();
            return;
        }
        void this.router.navigate(['/meal-plans'], { queryParams: { catalog: '1' } });
    }
}
