import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import type { FdUiDateRangeValue } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import {
    catchError,
    defer,
    finalize,
    firstValueFrom,
    map,
    type Observable,
    of,
    Subject,
    type Subscription,
    switchMap,
    take,
    takeUntil,
    tap,
} from 'rxjs';

import { NavigationService } from '../../../../services/navigation.service';
import { toLocalDayStartIso, toNextLocalDayStartIso } from '../../../../shared/lib/local-date.utils';
import { resolveMealTypeByTime } from '../../../../shared/lib/meal-type.util';
import { RequestPagedData } from '../../../../shared/lib/request-paged-data';
import type { FavoriteMeal, Meal, MealDaySummary, MealOverview, MealOverviewFilters } from '../../../../shared/models/meal.data';
import { type UtcInstant, utcInstant } from '../../../../shared/models/semantics/date-value';
import type { FavoriteMealId, MealId } from '../../../../shared/models/semantics/entity-id';
import { resolvePaginationPage } from '../../../../shared/navigation/pagination-query.utils';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealService } from '../../api/meal.service';
import type { MealDetailActionResult } from '../../components/detail/meal-detail-lib/meal-detail.types';
import { MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, MEAL_LIST_PAGE_SIZE } from './meal-list.config';

export type MealListStructuredFilters = {
    dateRange: FdUiDateRangeValue | null;
    mealTypes: string[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
    hasAiSession: boolean | null;
};

@Injectable()
export class MealListFacade {
    private readonly mealService = inject(MealService);
    private readonly favoriteMealService = inject(FavoriteMealService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly navigationService = inject(NavigationService);
    private readonly invalidation = inject(NutritionDataInvalidationService);

    private readonly overviewRequests = new Subject<void>();
    private favoriteCountRead: Subscription | null = null;
    private favoriteCountRevision = 0;
    private favoriteOverviewPending = false;

    public readonly daySummaries = signal<MealDaySummary[]>([]);
    public readonly pageSize = MEAL_LIST_PAGE_SIZE;
    public readonly mealData = new RequestPagedData<Meal>();
    private readonly currentPageIndexState = signal(0);
    public readonly currentPageIndex = this.currentPageIndexState.asReadonly();
    public readonly errorKey = this.mealData.error;
    public readonly favoriteTotalCount = signal(0);
    private readonly favoriteLoadingIdsState = signal<ReadonlySet<string>>(new Set<string>());
    public readonly favoriteLoadingIds = this.favoriteLoadingIdsState.asReadonly();

    public restorePage(page: number): void {
        this.currentPageIndexState.set(page - 1);
    }

    public loadFavorites(): void {
        this.favoriteCountRevision++;
        this.favoriteCountRead?.unsubscribe();
        this.favoriteCountRead = this.favoriteMealService
            .getPage(1, 1)
            .pipe(take(1), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: page => {
                    this.favoriteTotalCount.set(page.totalItems);
                },
                error: () => {
                    this.showOperationError();
                },
            });
    }

    public loadMeals(page: number, filtersModel: MealListStructuredFilters): Observable<void> {
        return this.loadOverview(page, filtersModel, false);
    }

    public async handleMealDetailsAsync(meal: Meal, filters: MealListStructuredFilters): Promise<boolean> {
        const { MealDetailComponent } = await import('../../components/detail/meal-detail/meal-detail');
        if (this.isDestroyed()) {
            return false;
        }

        const dialog = this.dialogService.open<InstanceType<typeof MealDetailComponent>, Meal, MealDetailActionResult>(
            MealDetailComponent,
            {
                preset: 'detail',
                data: meal,
            },
        );
        const unregisterClose = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        const result = await firstValueFrom(
            dialog.afterClosed().pipe(
                finalize(() => {
                    if (!this.isDestroyed()) {
                        unregisterClose();
                    }
                }),
            ),
            { defaultValue: undefined },
        );
        if (result === undefined || this.isDestroyed()) {
            return false;
        }
        if (result.action === 'FavoriteChanged') {
            await firstValueFrom(this.loadOverview(this.currentPageIndex() + 1, filters, true), { defaultValue: undefined });
            return false;
        }
        if (result.action === 'Edit') {
            if (result.favoriteChanged) {
                await firstValueFrom(this.loadOverview(this.currentPageIndex() + 1, filters, true), { defaultValue: undefined });
            }
            if (this.isDestroyed()) {
                return false;
            }
            await this.navigationService.navigateToMealEditAsync(result.id);
            return false;
        }
        if (result.action === 'Repeat') {
            const targetDate = new Date();
            return firstValueFrom(
                this.repeatMealAndReload(
                    result.id,
                    { date: utcInstant(targetDate.toISOString()), mealType: resolveMealTypeByTime(targetDate) },
                    filters,
                    result.favoriteChanged,
                ),
                {
                    defaultValue: false,
                },
            );
        }
        return firstValueFrom(this.deleteMeal(result.id, filters, result.favoriteChanged), { defaultValue: false });
    }

    private isDestroyed(): boolean {
        return this.destroyRef.destroyed;
    }

    public loadInitialOverview(filtersModel: MealListStructuredFilters, page = 1): Observable<void> {
        return this.loadOverview(page, filtersModel, true);
    }

    private loadOverview(page: number, filtersModel: MealListStructuredFilters, includeFavorites: boolean): Observable<void> {
        return defer(() => {
            const requestId = this.mealData.begin();
            this.overviewRequests.next();
            const favoriteCountRevision = includeFavorites ? this.favoriteCountRevision : null;
            this.favoriteOverviewPending = includeFavorites;
            return this.queryOverview(page, filtersModel, includeFavorites).pipe(
                switchMap(data => {
                    const resolvedPage = resolvePaginationPage(page, data.allMeals.totalPages);
                    return resolvedPage === page ? of(data) : this.queryOverview(resolvedPage, filtersModel, includeFavorites);
                }),
                tap(data => {
                    if (!this.mealData.succeed(requestId, data.allMeals)) {
                        return;
                    }
                    this.daySummaries.set(data.daySummaries ?? []);
                    this.currentPageIndexState.set(data.allMeals.page - 1);
                    if (favoriteCountRevision === this.favoriteCountRevision) {
                        this.favoriteCountRead?.unsubscribe();
                        this.favoriteTotalCount.set(data.favoriteTotalCount);
                    }
                }),
                map(() => void 0),
                catchError(() => {
                    if (!this.mealData.fail(requestId, 'ERRORS.LOAD_FAILED_TITLE')) {
                        return of(void 0);
                    }
                    this.daySummaries.set([]);
                    if (favoriteCountRevision === this.favoriteCountRevision) {
                        this.favoriteTotalCount.set(0);
                    }
                    return of(void 0);
                }),
                finalize(() => {
                    if (this.mealData.isCurrent(requestId)) {
                        this.favoriteOverviewPending = false;
                        this.mealData.cancelPending(requestId);
                    }
                }),
                takeUntil(this.overviewRequests),
                takeUntilDestroyed(this.destroyRef),
            );
        });
    }

    private queryOverview(page: number, filters: MealListStructuredFilters, includeFavorites: boolean): Observable<MealOverview> {
        return this.mealService.queryOverview(page, this.pageSize, this.buildFilters(filters), {
            limit: MEAL_LIST_OVERVIEW_FAVORITES_LIMIT,
            include: includeFavorites,
        });
    }

    public repeatMeal(
        mealId: MealId,
        targetDate: UtcInstant,
        mealType: string,
        filtersModel: MealListStructuredFilters,
    ): Observable<boolean> {
        return this.repeatMealAndReload(mealId, { date: targetDate, mealType }, filtersModel, false);
    }

    private repeatMealAndReload(
        mealId: MealId,
        target: { date: UtcInstant; mealType: string },
        filtersModel: MealListStructuredFilters,
        refreshFavorites: boolean,
    ): Observable<boolean> {
        return this.mealService.repeat(mealId, target.date, target.mealType).pipe(
            tap(() => {
                this.invalidation.reportMealMutation();
            }),
            switchMap(() => this.loadOverview(this.currentPageIndex() + 1, filtersModel, refreshFavorites)),
            map(() => true),
            catchError(() => this.handleDetailMutationError(filtersModel, refreshFavorites)),
        );
    }

    public deleteMeal(mealId: MealId, filtersModel: MealListStructuredFilters, refreshFavorites = false): Observable<boolean> {
        return this.mealService.deleteById(mealId).pipe(
            tap(() => {
                this.invalidation.reportMealMutation();
            }),
            switchMap(() => this.loadOverview(this.currentPageIndex() + 1, filtersModel, refreshFavorites)),
            map(() => true),
            catchError(() => this.handleDetailMutationError(filtersModel, refreshFavorites)),
        );
    }

    private handleDetailMutationError(filters: MealListStructuredFilters, refreshFavorites: boolean): Observable<boolean> {
        this.showOperationError();
        return refreshFavorites ? this.loadOverview(this.currentPageIndex() + 1, filters, true).pipe(map(() => false)) : of(false);
    }

    public removeFavoriteRequest(favorite: FavoriteMeal): Observable<boolean> {
        return this.favoriteMealService.remove(favorite.id).pipe(
            tap(() => {
                this.favoriteTotalCount.update(count => Math.max(0, count - 1));
                this.syncMealFavoriteState(favorite.mealId, false, null);
                // The local count may precede an earlier mutation whose count is still loading.
                if (this.favoriteCountRead?.closed === false || this.favoriteOverviewPending) {
                    this.loadFavorites();
                }
            }),
            map(() => true),
            catchError(() => {
                this.showOperationError();
                return of(false);
            }),
        );
    }

    public restoreFavoriteRequest(favorite: FavoriteMeal): Observable<boolean> {
        return this.favoriteMealService.restore(favorite.id).pipe(
            tap(restored => {
                this.syncMealFavoriteState(favorite.mealId, true, restored.id);
                this.loadFavorites();
            }),
            map(() => true),
            catchError(() => of(false)),
        );
    }

    public toggleMealFavorite(meal: Meal): void {
        if (this.favoriteLoadingIds().has(meal.id)) {
            return;
        }

        this.setFavoriteLoading(meal.id, true);

        if (meal.isFavorite === true) {
            this.removeMealFavorite(meal);
            return;
        }

        this.favoriteMealService
            .add(meal.id)
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.setFavoriteLoading(meal.id, false);
                }),
            )
            .subscribe({
                next: favorite => {
                    this.syncMealFavoriteState(meal.id, true, favorite.id);
                    this.loadFavorites();
                },
                error: () => {
                    this.showOperationError();
                },
            });
    }

    public syncMealFavoriteState(mealId: string, isFavorite: boolean, favoriteMealId: FavoriteMealId | null): void {
        this.mealData.updateItems(items => items.map(item => (item.id === mealId ? { ...item, isFavorite, favoriteMealId } : item)));
    }

    private removeMealFavorite(meal: Meal): void {
        const favoriteId = meal.favoriteMealId;
        if (favoriteId === null || favoriteId === undefined || favoriteId.length === 0) {
            this.setFavoriteLoading(meal.id, false);
            this.showOperationError();
            return;
        }
        const request$ = this.favoriteMealService.remove(favoriteId);

        request$
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.setFavoriteLoading(meal.id, false);
                }),
            )
            .subscribe({
                next: () => {
                    this.syncMealFavoriteState(meal.id, false, null);
                    this.loadFavorites();
                },
                error: () => {
                    this.showOperationError();
                },
            });
    }

    private setFavoriteLoading(mealId: string, isLoading: boolean): void {
        this.favoriteLoadingIdsState.update(current => {
            const next = new Set(current);
            if (isLoading) {
                next.add(mealId);
            } else {
                next.delete(mealId);
            }

            return next;
        });
    }

    private buildFilters(filtersModel: MealListStructuredFilters): MealOverviewFilters {
        const { start, end } = filtersModel.dateRange ?? { start: null, end: null };
        const filters: MealOverviewFilters = {
            dateFrom: toLocalDayStartIso(start),
            ...(end !== null ? { dateTo: toNextLocalDayStartIso(end), dateToExclusive: true } : { dateTo: undefined }),
        };

        if (filtersModel.mealTypes.length > 0) {
            filters.mealTypes = filtersModel.mealTypes.join(',');
        }
        if (filtersModel.caloriesFrom !== null) {
            filters.caloriesFrom = filtersModel.caloriesFrom;
        }
        if (filtersModel.caloriesTo !== null) {
            filters.caloriesTo = filtersModel.caloriesTo;
        }
        if (filtersModel.hasImage !== null) {
            filters.hasImage = filtersModel.hasImage;
        }
        if (filtersModel.hasAiSession !== null) {
            filters.hasAiSession = filtersModel.hasAiSession;
        }

        return filters;
    }

    private showOperationError(): void {
        this.toastService.error(this.translateService.instant('MEAL_LIST.OPERATION_ERROR_MESSAGE'));
    }
}
