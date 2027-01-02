import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { convertToParamMap, Router } from '@angular/router';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardSurfaceDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiPaginationComponent } from 'fd-ui-kit/pagination/fd-ui-pagination';
import { finalize } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import { PageBodyComponent } from '../../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../../components/shared/page-header/page-header';
import type { MealPlanId } from '../../../../shared/models/semantics/entity-id';
import { LocalizedTourDefinitionService } from '../../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../../shared/ui/layout/page-container.directive';
import { MealPlanBookmarksFacade, savedPlanId } from '../../lib/list/meal-plan-bookmarks.facade';
import { MealPlanListFacade } from '../../lib/list/meal-plan-list.facade';
import { readMealPlanListQuery } from '../../lib/list/meal-plan-list-query';
import { MEAL_PLAN_LIST_QUERY_STATE } from '../../lib/list/meal-plan-list-query-state';
import { MealPlanListRouteStateFacade } from '../../lib/list/meal-plan-list-route-state.facade';
import { buildMealPlanCards } from '../../lib/meal-plan-view.mapper';
import type { DietType, MealPlanSummary } from '../../models/meal-plan.data';
import { MealPlanListContentComponent } from './meal-plan-list-sections/meal-plan-list-content/meal-plan-list-content';
import { MealPlanListFiltersComponent } from './meal-plan-list-sections/meal-plan-list-filters/meal-plan-list-filters';
import { MEAL_PLANS_LIST_TOUR } from './meal-plans-list-tour';

function firstQueryValue(value: string | string[] | undefined): string | undefined {
    return Array.isArray(value) ? value[0] : value;
}

@Component({
    selector: 'fd-meal-plans-list-page',
    imports: [
        FdUiCardSurfaceDirective,
        TranslatePipe,
        FdUiHintDirective,
        FdUiButtonComponent,
        FdUiPaginationComponent,
        PageBodyComponent,
        PageHeaderComponent,
        FdPageContainerDirective,
        MealPlanListFiltersComponent,
        MealPlanListContentComponent,
    ],
    templateUrl: './meal-plans-list-page.html',
    styleUrl: './meal-plans-list-page.scss',
    providers: [
        MealPlanBookmarksFacade,
        MealPlanListFacade,
        MealPlanListRouteStateFacade,
        { provide: MEAL_PLAN_LIST_QUERY_STATE, useExisting: MealPlanListRouteStateFacade },
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPlansListPageComponent {
    private readonly router = inject(Router);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly translate = inject(TranslateService);
    protected readonly facade = inject(MealPlanListFacade);
    protected readonly bookmarks = inject(MealPlanBookmarksFacade);

    public readonly activePlanId = input<MealPlanId | null>(null);
    public readonly page = input(undefined, { transform: firstQueryValue });
    public readonly dietType = input(undefined, { transform: firstQueryValue });
    public readonly source = input(undefined, { transform: firstQueryValue });
    protected readonly planCards = computed(() => buildMealPlanCards(this.facade.plans()));
    protected readonly activeId = linkedSignal({
        source: () => ({ initial: this.activePlanId(), cards: this.facade.plans() }),
        computation: ({ initial, cards }, previous): MealPlanId | null => {
            const active = cards.find(plan => plan.isActive === true);
            if (active !== undefined) {
                return savedPlanId(active);
            }
            const current = previous?.source.initial === initial ? previous.value : initial;
            return cards.some(plan => savedPlanId(plan) === current && plan.isActive === false) ? null : current;
        },
    });
    protected readonly showWelcome = computed(() => this.activeId() === null && this.facade.sourceFilter() !== 'saved');
    private deleteDialog: FdUiDialogRef<ConfirmDeleteDialogComponent, boolean> | null = null;

    public constructor() {
        this.destroyRef.onDestroy(() => this.deleteDialog?.close());
        const routeQuery = computed(() =>
            readMealPlanListQuery(
                convertToParamMap({ page: this.page() ?? null, dietType: this.dietType() ?? null, source: this.source() ?? null }),
            ),
        );
        inject(MealPlanListRouteStateFacade).bind(routeQuery);
    }

    protected filterByDiet(type: DietType | null): void {
        this.facade.loadPlans(type);
    }

    protected createPlan(): void {
        void this.router.navigate(['/meal-plans', 'new']);
    }

    protected openPlan(id: MealPlanId): void {
        void this.router.navigate(['/meal-plans', id], { queryParams: { catalog: '1' }, queryParamsHandling: 'merge' });
    }

    protected toggleBookmark(plan: MealPlanSummary): void {
        if (this.deleteDialog !== null || this.bookmarks.pendingId() !== null || this.facade.isLoading()) {
            return;
        }
        const id = savedPlanId(plan);
        if (id === null) {
            this.bookmarks.save(plan);
            return;
        }
        const messageKey =
            plan.isActive === true || id === this.activeId() ? 'MEAL_PLANS.CATALOG_UI.REMOVE_ACTIVE' : 'MEAL_PLANS.DELETE_CONFIRM_MESSAGE';
        const dialog = this.dialogs.open<ConfirmDeleteDialogComponent, ConfirmDeleteDialogData, boolean>(ConfirmDeleteDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translate.instant('MEAL_PLANS.DELETE_CONFIRM_TITLE'),
                message: this.translate.instant(messageKey, { name: plan.name }),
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
                if (confirmed === true) {
                    this.bookmarks.remove(plan, removed => {
                        if (this.activeId() === removed) {
                            this.activeId.set(null);
                        }
                    });
                }
            });
    }

    protected startMealPlansListTour(force = true): void {
        this.tourService.start(this.localizedTour.build(MEAL_PLANS_LIST_TOUR), { force });
    }
}
