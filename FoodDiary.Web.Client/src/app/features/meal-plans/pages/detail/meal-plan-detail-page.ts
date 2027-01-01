import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    Injector,
    input,
    linkedSignal,
    untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { finalize } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../../components/shared/page-skeleton/page-skeleton';
import { SkeletonComponent } from '../../../../components/shared/skeleton/skeleton';
import { entityId, type MealPlanId, type RecipeId, type ShoppingListId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { PlanDateDialogComponent, type PlanDateDialogData } from '../../dialogs/plan-date-dialog';
import { PlanEntryDialogComponent, type PlanEntryDialogData } from '../../dialogs/plan-entry-dialog';
import type { PlanEntryDialogResult } from '../../dialogs/plan-entry-frame';
import { PlanProductEntryDialogComponent, type PlanProductEntryDialogData } from '../../dialogs/plan-product-entry-dialog';
import type { PlanRecipePickerComponent } from '../../dialogs/plan-recipe-picker';
import { PlanShoppingDialogComponent, type PlanShoppingDialogData } from '../../dialogs/plan-shopping-dialog';
import type { RecipePlanDialogComponent } from '../../dialogs/recipe-plan/recipe-plan-dialog';
import { MealPlanFacade } from '../../lib/meal-plan.facade';
import { buildMealPlanDetailView } from '../../lib/meal-plan-view.mapper';
import type { MenuMeal, MenuProduct } from '../../lib/plan-calendar';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';
import type { RecipePlanData, RecipePlanResult } from '../../lib/recipe-plan.facade';
import type { MealPlanMeal } from '../../models/meal-plan.data';
import { MealPlanDetailDaysComponent } from './meal-plan-detail-sections/meal-plan-detail-days/meal-plan-detail-days';
import { MealPlanDetailHeaderComponent } from './meal-plan-detail-sections/meal-plan-detail-header/meal-plan-detail-header';
import { MEAL_PLAN_DETAIL_TOUR } from './meal-plan-detail-tour';
import { PlanNavigationComponent } from './plan-navigation';
import { PlanTotalsComponent } from './plan-totals';

@Component({
    selector: 'fd-meal-plan-detail-page',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        PageSkeletonComponent,
        SkeletonComponent,
        FdUiCardComponent,
        PlanNavigationComponent,
        PlanTotalsComponent,
        PageBodyComponent,
        PageHeaderComponent,
        FdPageContainerDirective,
        MealPlanDetailHeaderComponent,
        MealPlanDetailDaysComponent,
    ],
    templateUrl: './meal-plan-detail-page.html',
    styleUrl: './meal-plan-detail-page.scss',
    providers: [MealPlanFacade, PlanMenuFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlanDetailPageComponent {
    private readonly router = inject(Router);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly injector = inject(Injector);
    private readonly translate = inject(TranslateService);
    protected readonly facade = inject(MealPlanFacade);
    protected readonly menu = inject(PlanMenuFacade);
    private readonly toast = inject(FdUiToastService);

    public readonly id = input<string>();
    public readonly day = input<string>();
    private deleteDialog: FdUiDialogRef<ConfirmDeleteDialogComponent, boolean> | null = null;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.facade.isDetailLoading(), this.facade.selectedPlan() !== null));
    protected readonly selectedPlanView = computed(() => buildMealPlanDetailView(this.facade.selectedPlan()));

    // A deep link or a saved edit picks a day once, after the matching menu has loaded.
    private readonly requestedDay = linkedSignal<{ id: string | undefined; day: number } | null>(() => ({
        id: this.id(),
        day: Number(this.day()),
    }));
    private dismiss: (() => void) | null = null;
    public constructor() {
        this.destroyRef.onDestroy(() => this.dismiss?.());
        effect(() => {
            const target = this.requestedDay();
            const plan = this.menu.plan();
            if (target === null || plan === null || target.id !== plan.id || this.facade.isDetailLoading()) {
                return;
            }
            this.requestedDay.set(null);
            if (Number.isInteger(target.day)) {
                untracked(() => {
                    this.menu.pick(target.day);
                });
            }
        });
        effect(() => {
            const personalId = this.facade.personalDestination();
            if (personalId !== null) {
                void this.router.navigate(['/meal-plans', personalId], { replaceUrl: true, queryParamsHandling: 'preserve' });
            }
        });
        effect(() => {
            const key = this.facade.actionErrorKey();
            if (key !== null) {
                untracked(() => this.toast.error(this.translate.instant(key)));
            }
        });

        this.destroyRef.onDestroy(() => this.deleteDialog?.close());
        effect(() => {
            const id = this.id();
            untracked(() => {
                this.dismiss?.();
                this.deleteDialog?.close();
                this.facade.loadPlan(id === undefined || id.trim().length === 0 ? null : entityId<'meal-plan'>(id));
            });
        });
    }

    protected confirmDeletePlan(): void {
        const plan = this.facade.selectedPlan();
        if (
            plan === null ||
            plan.isCurated ||
            plan.isActive === true ||
            this.facade.pendingAction() !== null ||
            this.deleteDialog !== null
        ) {
            return;
        }
        const dialog = this.dialogs.open<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translate.instant('MEAL_PLANS.DELETE_CONFIRM_TITLE'),
                message: this.translate.instant('MEAL_PLANS.DELETE_CONFIRM_MESSAGE', { name: plan.name }),
                confirmLabel: this.translate.instant('MEAL_PLANS.DELETE_PLAN'),
            },
        });
        this.deleteDialog = dialog;
        dialog
            .afterClosed()
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.deleteDialog = null;
                }),
            )
            .subscribe(confirmed => {
                if (confirmed === true && this.facade.selectedPlan()?.id === plan.id) {
                    this.facade.deletePlan(plan.id, () => {
                        this.goBack();
                    });
                }
            });
    }

    protected adopt(): void {
        const plan = this.facade.selectedPlan();
        if (plan === null) {
            return;
        }
        this.facade.adopt(plan.id, () => void this.router.navigate(['/meal-plans'], { queryParams: { source: 'saved' } }));
    }

    protected addMealToDiary(meal: MealPlanMeal): void {
        const day = this.menu.day();
        if (day !== null) {
            this.facade.addMealToDiary(meal, day.date);
        }
    }

    protected createPlan(): void {
        void this.router.navigate(['/meal-plans', 'new']);
    }

    protected goBack(): void {
        void this.router.navigate(['/meal-plans'], { queryParams: { catalog: '1' }, queryParamsHandling: 'merge' });
    }

    private isDialogOpen(): boolean {
        return this.dismiss !== null;
    }
    protected async chooseRecipeAsync(): Promise<void> {
        const plan = this.menu.plan();
        const day = this.menu.selected();
        if (plan === null || typeof plan.revision !== 'string' || plan.isCurated || this.isDialogOpen() || this.menu.busy()) {
            return;
        }
        try {
            const { PlanRecipePickerComponent: picker } = await import('../../dialogs/plan-recipe-picker');
            if (this.destroyRef.destroyed || this.menu.plan() !== plan || this.dismiss !== null) {
                return;
            }
            const ref = this.dialogs.open<PlanRecipePickerComponent, unknown, RecipeId>(picker, { size: 'md' });
            this.watch(ref, plan.id, recipeId => {
                void this.planRecipeAsync({ recipeId, planId: plan.id, day });
            });
        } catch {
            this.toast.error(this.translate.instant('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED'));
        }
    }

    private async planRecipeAsync(data: RecipePlanData & { planId: MealPlanId }): Promise<void> {
        try {
            const { RecipePlanDialogComponent: dialog } = await import('../../dialogs/recipe-plan/recipe-plan-dialog');
            if (this.destroyRef.destroyed || this.menu.plan()?.id !== data.planId || this.dismiss !== null) {
                return;
            }
            const ref = this.dialogs.open<RecipePlanDialogComponent, RecipePlanData, RecipePlanResult>(dialog, { size: 'md', data });
            this.watch(ref, data.planId, result => {
                if (result.id === data.planId) {
                    this.facade.retryPlan();
                    this.requestedDay.set(result);
                }
            });
        } catch {
            this.toast.error(this.translate.instant('MEAL_PLANS.RECIPE_STATUS.LOAD_FAILED'));
        }
    }

    protected schedule(finish = false): void {
        const plan = this.menu.plan();
        if (plan === null || this.dismiss !== null || this.facade.pendingAction() !== null) {
            return;
        }
        const dialog = this.dialogs.open<PlanDateDialogComponent, PlanDateDialogData, MealPlanId | null>(PlanDateDialogComponent, {
            preset: 'confirm',
            data: { plan, today: this.menu.today(), finish },
        });
        this.watch(dialog, plan.id, id => {
            if (id === null) {
                this.goBack();
                return;
            }
            if (id === plan.id) {
                this.facade.retryPlan();
                return;
            }
            void this.router.navigate(['/meal-plans', id], { replaceUrl: true, queryParamsHandling: 'preserve' });
        });
    }
    protected shopping(): void {
        const plan = this.menu.plan();
        if (plan === null || this.dismiss !== null || this.facade.pendingAction() !== null) {
            return;
        }
        const dialog = this.dialogs.open<PlanShoppingDialogComponent, PlanShoppingDialogData, ShoppingListId>(PlanShoppingDialogComponent, {
            preset: 'confirm',
            data: { plan, day: this.menu.selected() },
        });
        this.watch(dialog, plan.id, id => {
            this.openList(id);
        });
    }
    protected entry(meal: MenuMeal): void {
        const day = this.menu.day();
        const plan = this.menu.plan();
        if (plan === null || day === null || this.dismiss !== null) {
            return;
        }
        const caption = day.caption.length > 0 ? day.caption : this.translate.instant('MEAL_PLANS.DAY', { number: day.number });
        const data = {
            meal,
            date: day.date,
            caption,
            readonly: day.date.length === 0 || this.menu.diaryError() || (!Boolean(meal.recipeServingRevision) && meal.entry === null),
        };
        const dialog = this.dialogs.open<PlanEntryDialogComponent, PlanEntryDialogData, PlanEntryDialogResult>(PlanEntryDialogComponent, {
            preset: 'confirm',
            injector: this.injector,
            data,
        });
        this.watchEntry(dialog, plan.id);
    }

    protected productEntry(product: MenuProduct): void {
        const day = this.menu.day();
        const plan = this.menu.plan();
        if (plan === null || day === null || day.date.length === 0 || this.dismiss !== null || this.menu.busy()) {
            return;
        }
        const revision = product.measurementRevision;
        const missingRevision = revision === undefined || !Number.isSafeInteger(revision) || revision < 0;
        const dialog = this.dialogs.open<PlanProductEntryDialogComponent, PlanProductEntryDialogData, PlanEntryDialogResult>(
            PlanProductEntryDialogComponent,
            {
                preset: 'confirm',
                injector: this.injector,
                data: {
                    product,
                    date: day.date,
                    caption: day.caption,
                    readonly: this.menu.diaryError() || (missingRevision && product.entry === null),
                },
            },
        );
        this.watchEntry(dialog, plan.id);
    }

    private watchEntry<C>(dialog: FdUiDialogRef<C, PlanEntryDialogResult>, planId: MealPlanId): void {
        this.watch(dialog, planId, result => {
            if (typeof result === 'object') {
                void this.router.navigate(['/meals'], { queryParams: { dateFrom: result.openDiary, dateTo: result.openDiary } });
                return;
            }
            if (result === 'reloadPlan') {
                this.facade.retryPlan();
                return;
            }
            this.menu.reloadDiary();
        });
    }
    private watch<C, R>(dialog: FdUiDialogRef<C, R>, planId: MealPlanId, accept: (result: R) => void): void {
        this.dismiss = (): void => {
            dialog.close();
        };
        dialog
            .afterClosed()
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.dismiss = null;
                }),
            )
            .subscribe(result => {
                if (result !== undefined && this.menu.plan()?.id === planId) {
                    accept(result);
                }
            });
    }
    private openList(id: ShoppingListId): void {
        if (typeof id === 'string' && id.length > 0) {
            void this.router.navigate(['/shopping-lists'], { queryParams: { listId: id } });
        } else {
            void this.router.navigate(['/shopping-lists']);
        }
    }

    protected startMealPlanDetailTour(force = true): void {
        this.tourService.start(this.localizedTour.build(MEAL_PLAN_DETAIL_TOUR), { force });
    }
}
