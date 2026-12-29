import { ChangeDetectionStrategy, Component, computed, DestroyRef, effect, inject, Injector, input, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiHintDirective } from 'fd-ui-kit';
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
import { entityId, type MealPlanId, type ShoppingListId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { PlanDateDialogComponent, type PlanDateDialogData } from '../../dialogs/plan-date-dialog';
import { PlanEntryDialogComponent, type PlanEntryDialogData, type PlanEntryDialogResult } from '../../dialogs/plan-entry-dialog';
import { PlanShoppingDialogComponent, type PlanShoppingDialogData } from '../../dialogs/plan-shopping-dialog';
import { MealPlanFacade } from '../../lib/meal-plan.facade';
import { buildMealPlanDetailView } from '../../lib/meal-plan-view.mapper';
import type { MenuMeal } from '../../lib/plan-calendar';
import { PlanMenuFacade } from '../../lib/plan-menu.facade';
import type { MealPlanMeal } from '../../models/meal-plan.data';
import { MealPlanDetailDaysComponent } from './meal-plan-detail-sections/meal-plan-detail-days/meal-plan-detail-days';
import { MealPlanDetailHeaderComponent } from './meal-plan-detail-sections/meal-plan-detail-header/meal-plan-detail-header';
import { MEAL_PLAN_DETAIL_TOUR } from './meal-plan-detail-tour';
import { PlanNavigationComponent } from './plan-navigation';
import { PlanTotalsComponent } from './plan-totals';

@Component({
    selector: 'fd-meal-plan-detail-page',
    imports: [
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
    private deleteDialog: FdUiDialogRef<ConfirmDeleteDialogComponent, boolean> | null = null;
    protected readonly selectedPlanView = computed(() => buildMealPlanDetailView(this.facade.selectedPlan()));

    private dismiss: (() => void) | null = null;
    public constructor() {
        this.destroyRef.onDestroy(() => this.dismiss?.());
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
        this.facade.addMealToDiary(meal);
    }

    protected goBack(): void {
        void this.router.navigate(['/meal-plans'], { queryParams: { catalog: '1' }, queryParamsHandling: 'merge' });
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
        this.watch(dialog, plan.id, result => {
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
