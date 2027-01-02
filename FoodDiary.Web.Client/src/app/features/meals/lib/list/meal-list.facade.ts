import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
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
import { RequestPagedData } from '../../../../shared/lib/request-paged-data';
import type { FavoriteMeal, Meal, MealDaySummary, MealOverview, MealOverviewFilters } from '../../../../shared/models/meal.data';
import type { UtcInstant } from '../../../../shared/models/semantics/date-value';
import type { FavoriteMealId, MealId } from '../../../../shared/models/semantics/entity-id';
import { resolvePaginationPage } from '../../../../shared/navigation/pagination-query.utils';
import { offsetMinutes, profileStartOfDay } from '../../../../shared/platform/profile-instant';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { afterOwnedDialogClosed } from '../../../../shared/ui/after-owned-dialog-closed';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealService } from '../../api/meal.service';
import type { MealDetailActionResult, MealDetailData } from '../../components/detail/meal-detail-lib/meal-detail.types';
import { MEAL_LIST_OVERVIEW_FAVORITES_LIMIT, MEAL_LIST_PAGE_SIZE } from './meal-list.config';
import { type MealListStructuredFilters, writeMealListQuery } from './meal-list-query';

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
    private readonly resolvedRevision = signal<number | null>(null);
    public readonly hasCurrentOverview = computed(() => this.resolvedRevision() === this.viewRevision);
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
            this.resolvedRevision.set(null);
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

    public async handleMealDetailsAsync(
        meal: Meal,
        filters: MealListStructuredFilters,
        repeatDate = new Date(),
        startInRepeat = false,
    ): Promise<boolean> {
        const revision = this.viewRevision;
        const result = await firstValueFrom(
            this.openDetail({ ...meal, displayZone: filters.timeZoneId, repeatDate, startInRepeat }, revision),
            { defaultValue: undefined },
        );
        if (result === undefined || !this.isCurrentView(revision)) {
            return false;
        }
        if (result.action === 'Repeat') {
            this.recordRepeat(result.repeatedAt);
            return true;
        }
        if (result.action === 'Edit') {
            await this.navigationService.navigateToMealEditAsync(result.id);
        }
        if (result.action !== 'Delete') {
            return false;
        }
        return firstValueFrom(
            this.deleteMeal(result.id, filters, [result.favoriteChanged, meal.isFavorite].includes(true), meal.revision),
            { defaultValue: false },
        );
    }

    private openDetail(data: MealDetailData, revision: number): Observable<MealDetailActionResult | undefined> {
        return defer(async () => import('../../components/detail/meal-detail/meal-detail')).pipe(
            switchMap(({ MealDetailComponent }) => {
                if (!this.isCurrentView(revision)) {
                    return EMPTY;
                }
                const dialog = this.dialogService.open<InstanceType<typeof MealDetailComponent>, MealDetailData, MealDetailActionResult>(
                    MealDetailComponent,
                    { preset: 'detail', size: 'md', data },
                );
                return afterOwnedDialogClosed(dialog, this.destroyRef);
            }),
            takeUntilDestroyed(this.destroyRef),
        );
    }

    private recordRepeat(when: UtcInstant | undefined): void {
        this.repeatedAt.set(when ?? null);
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
            const revision = this.viewRevision;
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
                    this.resolvedRevision.set(revision);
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
                    this.resolvedRevision.set(null);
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
        target: { date: Date; mealType?: string },
        filters: MealListStructuredFilters,
        refreshPicker: () => void,
    ): Observable<boolean> {
        const expectedRevision = favorite.mealRevision;
        if (expectedRevision === undefined || expectedRevision === null || expectedRevision.trim() === '') {
            return this.refreshChangedMeal(filters, refreshPicker);
        }
        const revision = this.viewRevision;
        return this.mealService.getById(favorite.mealId).pipe(
            switchMap(meal => {
                if (!this.isCurrentView(revision)) {
                    return EMPTY;
                }
                if (meal === null) {
                    return of(false);
                }
                if (meal.revision !== expectedRevision) {
                    return this.refreshChangedMeal(filters, refreshPicker);
                }
                const version = this.version();
                return this.openDetail(
                    {
                        ...meal,
                        displayZone: filters.timeZoneId,
                        repeatDate: target.date,
                        repeatType: target.mealType,
                        startInRepeat: true,
                    },
                    revision,
                ).pipe(switchMap(result => this.handleFavoriteResult(result, meal, { filters, revision, version, refreshPicker })));
            }),
            takeUntilDestroyed(this.destroyRef),
        );
    }

    private handleFavoriteResult(
        result: MealDetailActionResult | undefined,
        meal: Meal,
        origin: { filters: MealListStructuredFilters; revision: number; version: number; refreshPicker: () => void },
    ): Observable<boolean> {
        const { filters, revision, version, refreshPicker } = origin;
        if (result?.action === 'Repeat') {
            if (this.isCurrentView(revision)) {
                this.recordRepeat(result.repeatedAt);
            }
            return of(true);
        }
        if (!this.isCurrentView(revision)) {
            return EMPTY;
        }
        if (result?.action === 'Edit') {
            return defer(async () => this.navigationService.navigateToMealEditAsync(meal.id)).pipe(ignoreElements());
        }
        if (result?.action === 'Delete') {
            return this.deleteMeal(meal.id, filters, true, meal.revision).pipe(tap(refreshPicker), ignoreElements());
        }
        if (version !== this.version()) {
            refreshPicker();
        }
        // No emission keeps the original picker open without displaying a save error.
        return EMPTY;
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

    private mutateAndRefresh(request: Observable<unknown>, origin: MutationOrigin): Observable<boolean> {
        return request.pipe(
            switchMap(() => {
                this.invalidation.reportMealMutation();
                if (!this.isCurrentView(origin.revision)) {
                    return of(false);
                }
                return this.loadOverview(this.currentPageIndex() + 1, origin.filters, origin.refreshFavorites).pipe(map(() => true));
            }),
            catchError((error: unknown) => this.handleDetailMutationError(error, origin)),
            takeUntilDestroyed(this.destroyRef),
        );
    }

    private handleDetailMutationError(error: unknown, origin: MutationOrigin): Observable<boolean> {
        const { filters, revision, refreshFavorites } = origin;
        const current = this.isCurrentView(revision);
        if (error instanceof HttpErrorResponse && [HttpStatusCode.Conflict, HttpStatusCode.NotFound].includes(error.status)) {
            return this.refreshChangedMeal(current ? filters : undefined);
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
