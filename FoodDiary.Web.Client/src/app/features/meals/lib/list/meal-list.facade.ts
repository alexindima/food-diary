import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import type { FdUiDateRangeValue } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import {
    catchError,
    defer,
    EMPTY,
    finalize,
    firstValueFrom,
    ignoreElements,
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
import { UserService } from '../../../../shared/api/user.service';
import { toLocalDayStartIso, toNextLocalDayStartIso } from '../../../../shared/lib/local-date.utils';
import { nutritionConflictKey } from '../../../../shared/lib/nutrition-conflict';
import { RequestPagedData } from '../../../../shared/lib/request-paged-data';
import { getStringProperty } from '../../../../shared/lib/unknown-value.utils';
import type { FavoriteMeal, Meal, MealDaySummary, MealOverview, MealOverviewFilters } from '../../../../shared/models/meal.data';
import type { UtcInstant } from '../../../../shared/models/semantics/date-value';
import type { FavoriteMealId, MealId } from '../../../../shared/models/semantics/entity-id';
import { resolvePaginationPage } from '../../../../shared/navigation/pagination-query.utils';
import { offsetMinutes, profileStartOfDay } from '../../../../shared/platform/profile-instant';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealService } from '../../api/meal.service';
import type { MealDetailActionResult } from '../../components/detail/meal-detail-lib/meal-detail.types';
import type { MealRepeatDialogData, MealRepeatDialogResult } from '../../dialogs/meal-repeat-dialog/meal-repeat-dialog';
import { MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, MEAL_LIST_PAGE_SIZE } from './meal-list.config';
import { writeMealListQuery } from './meal-list-query';

export type MealListStructuredFilters = {
    history?: boolean;
    search?: string;
    diaryDate?: string;
    stripStart?: string;
    timeZoneId?: string;
    dateRange: FdUiDateRangeValue | null;
    mealTypes: string[];
    caloriesFrom: number | null;
    caloriesTo: number | null;
    hasImage: boolean | null;
    hasAiSession: boolean | null;
};

type MutationOrigin = {
    filters: MealListStructuredFilters;
    revision: number;
    refreshFavorites: boolean;
};

@Injectable()
export class MealListFacade {
    private readonly profiles = inject(UserService);
    private readonly mealService = inject(MealService);
    private readonly favoriteMealService = inject(FavoriteMealService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translateService = inject(TranslateService);
    private readonly toastService = inject(FdUiToastService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly navigationService = inject(NavigationService);
    private readonly invalidation = inject(NutritionDataInvalidationService);

    public readonly profileZone = computed(() => this.profiles.user()?.timeZoneId);
    public readonly version = this.invalidation.mealsVersion;
    private readonly overviewRequests = new Subject<void>();
    private viewRevision = 0;
    private viewKey = '';
    private favoriteCountRead: Subscription | null = null;
    private favoriteCountRevision = 0;
    private favoriteOverviewPending = false;

    public readonly datesWithMeals = signal<string[]>([]);
    public readonly repeatedAt = signal<UtcInstant | null>(null);
    public lastRequestedVersion = 0;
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

    // Invalidate dialog continuations as soon as the page changes, even before rxResource subscribes.
    public noteOverviewRequested(page: number, filters: MealListStructuredFilters): void {
        const key = JSON.stringify([writeMealListQuery({ ...filters, page }), filters.diaryDate, filters.timeZoneId]);
        if (key !== this.viewKey) {
            this.viewKey = key;
            this.viewRevision++;
            this.repeatedAt.set(null);
        }
        this.lastRequestedVersion = this.version();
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
        return this.requestOverview(page, filtersModel, false);
    }

    public async handleMealDetailsAsync(meal: Meal, filters: MealListStructuredFilters, repeatDate = new Date()): Promise<boolean> {
        const revision = this.viewRevision;
        const { MealDetailComponent } = await import('../../components/detail/meal-detail/meal-detail');
        if (!this.isCurrentView(revision)) {
            return false;
        }

        const dialog = this.dialogService.open<
            InstanceType<typeof MealDetailComponent>,
            Meal & { displayZone?: string },
            MealDetailActionResult
        >(MealDetailComponent, {
            preset: 'detail',
            data: filters.timeZoneId === undefined ? meal : { ...meal, displayZone: filters.timeZoneId },
        });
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
        if (result === undefined || !this.isCurrentView(revision)) {
            return false;
        }
        if (result.action === 'FavoriteChanged' || result.action === 'Edit') {
            await this.handleDetailNavigationAsync(result, filters);
            return false;
        }
        if (result.action === 'Repeat') {
            return this.openRepeatAsync(meal, repeatDate, filters, result.favoriteChanged);
        }
        return firstValueFrom(
            this.deleteMeal(result.id, filters, [result.favoriteChanged, meal.isFavorite].includes(true), meal.revision),
            {
                defaultValue: false,
            },
        );
    }

    public async openRepeatAsync(meal: Meal, date: Date, filters: MealListStructuredFilters, favoriteChanged = false): Promise<boolean> {
        const revision = this.viewRevision;
        const { MealRepeatDialogComponent } = await import('../../dialogs/meal-repeat-dialog/meal-repeat-dialog');
        if (!this.isCurrentView(revision)) {
            return false;
        }
        const dialog = this.dialogService.open<
            InstanceType<typeof MealRepeatDialogComponent>,
            MealRepeatDialogData,
            MealRepeatDialogResult
        >(MealRepeatDialogComponent, { preset: 'form', size: 'sm', data: { meal, date, timeZoneId: filters.timeZoneId } });
        const release = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        const result = await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: undefined });
        if (this.isDestroyed()) {
            return false;
        }
        release();
        if (!this.isCurrentView(revision)) {
            return false;
        }
        if (result === undefined) {
            if (favoriteChanged) {
                await firstValueFrom(this.loadOverview(this.currentPageIndex() + 1, filters, true), { defaultValue: undefined });
            }
            return false;
        }
        return firstValueFrom(
            this.mealService
                .repeat(meal.id, result.date, result.mealType, { servings: result.servings, expectedRevision: meal.revision })
                .pipe(
                    map(() => {
                        this.invalidation.reportMealMutation();
                        if (!this.isCurrentView(revision)) {
                            return false;
                        }
                        this.repeatedAt.set(result.date);
                        this.lastRequestedVersion = this.version();
                        return true;
                    }),
                    catchError((error: unknown) =>
                        this.handleDetailMutationError(error, { filters, revision, refreshFavorites: favoriteChanged }),
                    ),
                    takeUntilDestroyed(this.destroyRef),
                ),
            { defaultValue: false },
        );
    }

    private async handleDetailNavigationAsync(result: MealDetailActionResult, filters: MealListStructuredFilters): Promise<void> {
        const revision = this.viewRevision;
        if (result.action === 'FavoriteChanged' || result.favoriteChanged) {
            await firstValueFrom(this.loadOverview(this.currentPageIndex() + 1, filters, true), { defaultValue: undefined });
        }
        if (result.action === 'Edit' && this.isCurrentView(revision)) {
            await this.navigationService.navigateToMealEditAsync(result.id);
        }
    }

    private isCurrentView(revision: number): boolean {
        return !this.isDestroyed() && this.viewRevision === revision;
    }

    private isDestroyed(): boolean {
        return this.destroyRef.destroyed;
    }

    public loadInitialOverview(filtersModel: MealListStructuredFilters, page = 1): Observable<void> {
        return this.requestOverview(page, filtersModel, true);
    }

    private requestOverview(page: number, filters: MealListStructuredFilters, includeFavorites: boolean): Observable<void> {
        return defer(() => {
            this.noteOverviewRequested(page, filters);
            return this.loadOverview(page, filters, includeFavorites);
        });
    }

    private loadOverview(page: number, filtersModel: MealListStructuredFilters, includeFavorites: boolean): Observable<void> {
        return defer(() => {
            this.lastRequestedVersion = this.invalidation.mealsVersion();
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
                    this.datesWithMeals.set(data.datesWithMeals ?? []);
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
                    this.datesWithMeals.set([]);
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
        favorite: FavoriteMeal,
        target: { date: UtcInstant; mealType: string },
        filtersModel: MealListStructuredFilters,
        refreshPicker: () => void,
    ): Observable<boolean> {
        const expectedRevision = favorite.mealRevision;
        if (expectedRevision === undefined || expectedRevision === null || expectedRevision.trim() === '') {
            return this.refreshChangedMeal(filtersModel, refreshPicker);
        }
        return this.mutateAndRefresh(
            this.mealService.repeat(favorite.mealId, target.date, target.mealType, { servings: 1, expectedRevision }),
            { filters: filtersModel, revision: this.viewRevision, refreshFavorites: false },
            refreshPicker,
        );
    }

    public deleteMeal(
        mealId: MealId,
        filtersModel: MealListStructuredFilters,
        refreshFavorites = false,
        revision?: string | null,
    ): Observable<boolean> {
        return this.mutateAndRefresh(this.mealService.deleteById(mealId, revision), {
            filters: filtersModel,
            revision: this.viewRevision,
            refreshFavorites,
        });
    }

    private mutateAndRefresh(request: Observable<unknown>, origin: MutationOrigin, refreshPicker?: () => void): Observable<boolean> {
        return request.pipe(
            switchMap(() => {
                // Keep the write, but let the page invalidate its current selection if the user moved on.
                this.invalidation.reportMealMutation();
                if (!this.isCurrentView(origin.revision)) {
                    return of(refreshPicker !== undefined);
                }
                return this.loadOverview(this.currentPageIndex() + 1, origin.filters, origin.refreshFavorites).pipe(map(() => true));
            }),
            catchError((error: unknown) => this.handleDetailMutationError(error, origin, refreshPicker)),
            takeUntilDestroyed(this.destroyRef),
        );
    }

    private handleDetailMutationError(error: unknown, origin: MutationOrigin, refreshPicker?: () => void): Observable<boolean> {
        const { filters, revision, refreshFavorites } = origin;
        const current = this.isCurrentView(revision);
        if (error instanceof HttpErrorResponse && [HttpStatusCode.Conflict, HttpStatusCode.NotFound].includes(error.status)) {
            const key = nutritionConflictKey(getStringProperty(error.error, 'error'));
            if (key !== undefined) {
                this.toastService.error(this.translateService.instant(key));
                return refreshPicker !== undefined ? EMPTY : of(false);
            }
            return this.refreshChangedMeal(current ? filters : undefined, refreshPicker);
        }
        this.showOperationError();
        return current && refreshFavorites
            ? this.loadOverview(this.currentPageIndex() + 1, filters, true).pipe(map(() => false))
            : of(false);
    }

    private refreshChangedMeal(filters: MealListStructuredFilters | undefined, refreshPicker?: () => void): Observable<boolean> {
        this.toastService.error(this.translateService.instant('MEAL_LIST.ENTRY_CHANGED'));
        const refresh = filters === undefined ? of(void 0) : this.loadOverview(this.currentPageIndex() + 1, filters, true);
        if (refreshPicker !== undefined) {
            // Refresh the open picker without turning the conflict into a second generic save error.
            refreshPicker();
            return refresh.pipe(ignoreElements());
        }
        return refresh.pipe(map(() => false));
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

        return this.applyProfileFilters(filtersModel, filters);
    }
    private applyProfileFilters(filtersModel: MealListStructuredFilters, filters: MealOverviewFilters): MealOverviewFilters {
        const zone = filtersModel.timeZoneId;
        const { start, end } = filtersModel.dateRange ?? { start: null, end: null };
        if (zone !== undefined) {
            filters.groupByDay = true;
            filters.timeZoneId = zone;
            filters.timeZoneOffsetMinutes = offsetMinutes(zone, Date.now());
            if (filtersModel.diaryDate !== undefined) {
                filters.diaryDate = filtersModel.diaryDate;
                filters.stripStart = filtersModel.stripStart;
                delete filters.dateFrom;
                delete filters.dateTo;
                delete filters.dateToExclusive;
                return filters;
            }
            if (start !== null) {
                filters.dateFrom = profileStartOfDay(start, zone).toISOString();
            }
            if (end !== null) {
                const next = new Date(end);
                next.setDate(next.getDate() + 1);
                filters.dateTo = profileStartOfDay(next, zone).toISOString();
            }
        }
        return this.applySearchFilters(filtersModel, filters);
    }
    private applySearchFilters(filtersModel: MealListStructuredFilters, filters: MealOverviewFilters): MealOverviewFilters {
        if (filtersModel.search !== undefined && filtersModel.search.trim().length > 0) {
            filters.search = filtersModel.search.trim();
        }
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
