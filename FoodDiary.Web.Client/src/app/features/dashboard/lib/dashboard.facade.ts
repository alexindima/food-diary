import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Injectable, type ResourceLoaderParams, signal, untracked } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { isUncertainCreateFailure } from 'fd-api/replayable-create';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import type { Observable } from 'rxjs';
import { catchError, defer, finalize, firstValueFrom, forkJoin, map, of, switchMap, throwError } from 'rxjs';

import { NavigationService } from '../../../services/navigation.service';
import { developmentRequestContext } from '../../../shared/development/development-request-context';
import { resolveTranslateLanguage } from '../../../shared/i18n/translate-language.utils';
import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { resolveMealTypeByTime } from '../../../shared/lib/meal-type.util';
import { RequestStateController } from '../../../shared/lib/request-state';
import { runTrackedRequest } from '../../../shared/lib/run-tracked-request';
import { UserFacade } from '../../../shared/lib/user.facade';
import type { CycleResponse } from '../../../shared/models/cycle.data';
import type { DashboardSnapshot } from '../../../shared/models/dashboard.data';
import type { FastingSession } from '../../../shared/models/fasting.data';
import type { HydrationEntry } from '../../../shared/models/hydration.data';
import type { Meal } from '../../../shared/models/meal.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import type { FavoriteMealId, HydrationEntryId, MealId } from '../../../shared/models/semantics/entity-id';
import { NutritionDataInvalidationService } from '../../../shared/state/nutrition-data-invalidation.service';
import { acceptCurrentResourceResult } from '../../../shared/state/resource-result';
import { afterOwnedDialogClosed } from '../../../shared/ui/after-owned-dialog-closed';
import { CALORIE_GOAL_ACTIONS } from '../../goals/contracts/calorie-goal-actions';
import { HYDRATION_ACTIONS } from '../../hydration/contracts/hydration-actions';
import { FAVORITE_MEAL_ACTIONS, MEAL_ACTIONS } from '../../meals/contracts/meal-actions';
import type { MealDetailActionResult } from '../../meals/contracts/meal-detail-actions';
import { DashboardService } from '../api/dashboard.service';
import { dashboardDayQuery, getDashboardDateUtc, getHydrationDateUtc, normalizeDate } from './dashboard-date.utils';
import { DASHBOARD_TREND_DAYS, HYDRATION_UNDO_TOAST_DURATION_MS } from './dashboard-facade.config';
import { DashboardLayoutService } from './dashboard-layout.service';
import { DashboardLocalDayFacade } from './dashboard-local-day.facade';
import {
    createMealPreviewSignal,
    createMealRingSignal,
    createNutrientBarsSignal,
    placeholderIcon,
    placeholderLabel,
} from './dashboard-nutrition.utils';
import { createWaistTrendSignals, createWeightTrendSignals } from './dashboard-trend.utils';
import { completeDashboardMeals, NUTRITION_DAY_PAGE_SIZE } from './nutrition-details.loader';
import { resolveDashboardNutritionInsight } from './nutrition-insight.policy';

type DashboardSnapshotLoad = {
    requestId: number;
    showLoader: boolean;
    query: Parameters<DashboardService['getSnapshot']>[0];
    refreshHydration: boolean;
    onHydrationRefreshed: (() => void) | undefined;
};

type HydrationToast = {
    ref: FdUiToastRef;
    day: string;
    undo: HydrationEntry | null;
    retryAmount?: number;
};

@Injectable()
export class DashboardFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly localDay = inject(DashboardLocalDayFacade);
    private readonly profile = inject(UserFacade);
    private readonly mealService = inject(MEAL_ACTIONS);
    private readonly navigationService = inject(NavigationService);
    private readonly invalidation = inject(NutritionDataInvalidationService);
    private readonly favoriteMealService = inject(FAVORITE_MEAL_ACTIONS);
    private readonly toastService = inject(FdUiToastService);
    private readonly dashboardService = inject(DashboardService);
    private readonly hydrationService = inject(HYDRATION_ACTIONS);
    private readonly goalsService = inject(CALORIE_GOAL_ACTIONS);
    private readonly translateService = inject(TranslateService);
    private readonly dialogService = inject(FdUiDialogService);
    public readonly layout = inject(DashboardLayoutService);

    private readonly profileZone = computed(() => this.profile.user()?.timeZoneId);
    private followsToday = true;
    private observedDashboardVersion = this.invalidation.dashboardVersion();
    public readonly favoriteLoadingIds = signal<ReadonlySet<string>>(new Set());
    private readonly favoriteStates = signal<Record<string, { isFavorite: boolean; favoriteMealId: FavoriteMealId | null }>>({});
    private tdeeGoalRequest: Promise<boolean> | null = null;
    public readonly isApplyingTdeeGoal = signal(false);
    public async openMealDetailsAsync(mealId: string, sourceMeal?: Meal): Promise<void> {
        const meal = sourceMeal ?? this.meals().find(item => item.id === mealId);
        if (meal === undefined) {
            return;
        }
        const { MealDetailComponent } = await import('../../meals/contracts/meal-detail');
        if (this.isDestroyed()) {
            return;
        }
        const dialog = this.dialogService.open<InstanceType<typeof MealDetailComponent>, Meal, MealDetailActionResult>(
            MealDetailComponent,
            {
                preset: 'detail',
                data: meal,
            },
        );
        const result = await firstValueFrom(afterOwnedDialogClosed(dialog, this.destroyRef), { defaultValue: undefined });
        if (result !== undefined && !this.isDestroyed()) {
            await this.applyMealDetailActionAsync(result);
        }
    }

    private async applyMealDetailActionAsync(result: MealDetailActionResult): Promise<void> {
        if (result.favoriteChanged || result.action === 'FavoriteChanged') {
            this.favoriteStates.set({});
            this.reload(false);
        }
        if (result.action === 'Edit') {
            await this.navigationService.navigateToMealEditAsync(result.id);
            return;
        }
        if (result.action === 'FavoriteChanged') {
            return;
        }
        try {
            const targetDate = new Date();
            await firstValueFrom<Meal | void>(
                result.action === 'Repeat'
                    ? this.mealService.repeat(result.id, utcInstant(targetDate.toISOString()), resolveMealTypeByTime(targetDate))
                    : this.mealService.deleteById(result.id),
            );
            this.invalidation.reportMealMutation();
            if (!this.isDestroyed()) {
                this.reload(false);
            }
        } catch {
            if (!this.isDestroyed()) {
                this.toastService.error(this.translateService.instant('MEAL_LIST.OPERATION_ERROR_MESSAGE'));
            }
        }
    }
    private isDestroyed(): boolean {
        return this.destroyRef.destroyed;
    }
    public toggleMealFavorite(mealId: MealId): void {
        const meal = this.meals().find(item => item.id === mealId);
        if (meal === undefined || this.favoriteLoadingIds().has(mealId)) {
            return;
        }
        this.favoriteLoadingIds.update(ids => new Set([...ids, mealId]));
        const request$: Observable<{ isFavorite: boolean; favoriteMealId: FavoriteMealId | null }> =
            meal.isFavorite === true
                ? ((meal.favoriteMealId?.length ?? 0) > 0
                      ? of(meal.favoriteMealId)
                      : this.favoriteMealService
                            .getLookupPage()
                            .pipe(map(favorites => favorites.find(favorite => favorite.mealId === mealId)?.id))
                  ).pipe(
                      switchMap(id =>
                          id !== undefined && id !== null && id.length > 0 ? this.favoriteMealService.remove(id) : of(undefined),
                      ),
                      map(() => ({ isFavorite: false, favoriteMealId: null })),
                  )
                : this.favoriteMealService.add(mealId).pipe(map(favorite => ({ isFavorite: true, favoriteMealId: favorite.id })));
        request$
            .pipe(
                takeUntilDestroyed(this.destroyRef),
                finalize(() => {
                    this.favoriteLoadingIds.update(ids => new Set([...ids].filter(id => id !== mealId)));
                }),
            )
            .subscribe({
                next: state => {
                    this.favoriteStates.update(states => ({ ...states, [mealId]: state }));
                },
                error: () => this.toastService.error(this.translateService.instant('MEAL_LIST.OPERATION_ERROR_MESSAGE')),
            });
    }

    private readonly initialized = signal(false);
    // Keep the cold POST (including its key and timestamp) for this page until its outcome is known.
    private readonly unconfirmedHydration = new Map<string, Observable<HydrationEntry>>();
    private readonly isHydrationUpdating = signal(false);
    private readonly isHydrationRefreshing = signal(false);
    private readonly isHydrationMutationPending = computed(() => this.isHydrationUpdating() || this.isHydrationRefreshing());
    private readonly hydrationUndoEntries = signal<Array<{ day: string; entry: HydrationEntry }>>([]);
    private hydrationToast: HydrationToast | null = null;
    public readonly lastHydrationUndo = computed<HydrationEntry | null>(() => {
        const entries = this.hydrationUndoEntries();
        const day = formatDateInputValue(this.selectedDate());
        for (let index = entries.length - 1; index >= 0; index--) {
            const item = entries[index];
            if (item?.day === day) {
                return item.entry;
            }
        }
        return null;
    });
    private readonly trendDays = DASHBOARD_TREND_DAYS;
    private readonly snapshotRequest = new RequestStateController<DashboardSnapshot, 'DASHBOARD.LOAD_ERROR'>();
    private readonly loadedCycleDay = signal<number | null>(null);
    private readonly requestedSnapshot = signal<DashboardSnapshotLoad | undefined>(undefined);
    private readonly snapshotResource = rxResource({
        params: this.requestedSnapshot,
        stream: resource => this.readDashboardSnapshot(resource, this.requestedSnapshot),
    });
    private readonly requestedHydrationSnapshot = signal<DashboardSnapshotLoad | undefined>(undefined);
    private readonly hydrationSnapshotResource = rxResource({
        params: this.requestedHydrationSnapshot,
        stream: resource => this.readDashboardSnapshot(resource, this.requestedHydrationSnapshot),
    });

    public readonly timeZoneId = this.localDay.timeZoneId;
    public readonly selectedDate = signal(this.localDay.today());
    public readonly isTodaySelected = computed(() => {
        const today = this.localDay.today();
        return this.selectedDate().getTime() === today.getTime();
    });
    public readonly snapshot = this.snapshotRequest.data;
    public readonly requestProvenance = this.snapshotRequest.provenance;
    public readonly isLoading = this.snapshotRequest.isLoading;
    public readonly hasSnapshot = this.snapshotRequest.hasData;
    public readonly loadError = this.snapshotRequest.error;
    public readonly cycleHidden = computed(() => this.snapshot()?.cycleHidden ?? false);
    public readonly cycle = computed<CycleResponse | null>(() => this.snapshot()?.currentCycle ?? null);
    // A retained snapshot only contains quick-edit notes for its own calendar week.
    public readonly isCycleLoading = computed(
        () => this.isLoading() || (this.hasSnapshot() && this.loadedCycleDay() !== getDashboardDateUtc(this.selectedDate()).getTime()),
    );
    public readonly tdeeInsight = computed(() => this.snapshot()?.tdeeInsight ?? null);

    public readonly dailyGoal = computed(() => this.snapshot()?.dailyGoal ?? 0);
    public readonly todayCalories = computed(() => this.snapshot()?.statistics.totalCalories ?? 0);
    public readonly caloriesBurned = computed(() => this.snapshot()?.caloriesBurned ?? 0);
    public readonly meals = computed<Meal[]>(() =>
        (this.snapshot()?.meals.items ?? []).map(meal => ({ ...meal, ...this.favoriteStates()[meal.id] })),
    );
    public readonly latestWeight = computed(() => this.snapshot()?.weight.latest?.weightKg ?? null);
    public readonly latestWeightDate = computed(() => this.snapshot()?.weight.latest?.date ?? null);
    public readonly previousWeight = computed(() => this.snapshot()?.weight.previous?.weightKg ?? null);
    public readonly desiredWeightKg = computed(() => this.snapshot()?.weight.desiredWeightKg ?? null);
    public readonly latestWaist = computed(() => this.snapshot()?.waist.latest?.circumferenceCm ?? null);
    public readonly latestWaistDate = computed(() => this.snapshot()?.waist.latest?.date ?? null);
    public readonly previousWaist = computed(() => this.snapshot()?.waist.previous?.circumferenceCm ?? null);
    public readonly desiredWaistCm = computed(() => this.snapshot()?.waist.desiredWaistCm ?? null);
    public readonly weeklyConsumed = computed(() =>
        (this.snapshot()?.weeklyCalories ?? []).reduce((sum, point) => sum + point.calories, 0),
    );
    public readonly weeklyCalories = computed(() => this.snapshot()?.weeklyCalories ?? []);
    public readonly nutritionInsight = computed(() => resolveDashboardNutritionInsight(this.snapshot()));
    public readonly hydration = computed(() => this.snapshot()?.hydration ?? null);
    public readonly dailyAdvice = computed(() => this.snapshot()?.advice ?? null);
    public readonly currentFastingSession = computed<FastingSession | null>(() => this.snapshot()?.currentFastingSession ?? null);
    private readonly weightTrendPoints = computed(() => this.snapshot()?.weightTrend ?? []);
    private readonly waistTrendPoints = computed(() => this.snapshot()?.waistTrend ?? []);
    public readonly isHydrationLoading = computed(() => this.isLoading() || this.isHydrationMutationPending());
    public readonly isWeightTrendLoading = this.isLoading;
    public readonly isWaistTrendLoading = this.isLoading;
    public readonly isAdviceLoading = this.isLoading;

    public readonly weightTrend = createWeightTrendSignals(this.weightTrendPoints, this.latestWeight);
    public readonly waistTrend = createWaistTrendSignals(this.waistTrendPoints, this.latestWaist);
    public readonly nutrientBars = createNutrientBarsSignal(this.snapshot);
    public readonly mealRingData = createMealRingSignal(this.snapshot, this.weeklyConsumed, this.nutrientBars);
    public readonly mealPreviewEntries = createMealPreviewSignal(this.meals, this.isTodaySelected);
    public readonly fastingIsActive = computed(() => {
        const session = this.currentFastingSession();
        return session?.endedAtUtc === null;
    });
    public readonly placeholderIcon = placeholderIcon;
    public readonly placeholderLabel = placeholderLabel;

    public constructor() {
        this.destroyRef.onDestroy(() => {
            this.dismissHydrationToast();
        });
        effect(() => {
            const version = this.invalidation.dashboardVersion();
            if (version === this.observedDashboardVersion) {
                return;
            }
            this.observedDashboardVersion = version;
            untracked(() => {
                if (this.initialized()) {
                    this.loadDashboardSnapshot(false);
                }
            });
        });
        effect(() => {
            const zone = this.profileZone();
            untracked(() => {
                this.localDay.setTimeZone(zone);
            });
        });
        this.localDay.changes.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(today => {
            if (!this.initialized()) {
                return;
            }
            if (this.followsToday || this.requestedSnapshot()?.query.timeZoneId !== this.timeZoneId()) {
                this.dismissHydrationToast();
                if (this.followsToday) {
                    this.selectedDate.set(today);
                }
                this.loadDashboardSnapshot();
            }
        });
    }

    public initialize(date?: Date): void {
        if (this.initialized()) {
            return;
        }

        this.followsToday = date === undefined;
        this.localDay.setTimeZone(this.profileZone());
        this.observedDashboardVersion = this.invalidation.dashboardVersion();
        this.selectedDate.set(normalizeDate(date ?? this.localDay.refresh()));
        this.initialized.set(true);
        this.loadDashboardSnapshot();

        this.translateService.onLangChange.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
            this.loadDashboardSnapshot(false);
        });
    }

    public setSelectedDate(date?: Date): void {
        this.followsToday = date === undefined;
        const normalized = normalizeDate(date ?? this.localDay.refresh());
        if (normalized.getTime() === this.selectedDate().getTime()) {
            return;
        }

        this.dismissHydrationToast();
        this.selectedDate.set(normalized);
        this.loadDashboardSnapshot();
    }

    public addHydration(amount: number): void {
        if (this.isHydrationLoading()) {
            return;
        }
        this.localDay.refresh();
        this.submitHydration(amount);
    }

    private submitHydration(amount: number): void {
        const previous = this.hydrationToast?.undo ?? null;
        this.dismissHydrationToast();
        const day = formatDateInputValue(this.selectedDate());
        const portion = `${day}/${amount}`;
        const request =
            this.unconfirmedHydration.get(portion) ??
            this.hydrationService.addEntry(amount, getHydrationDateUtc(this.selectedDate(), new Date(), this.timeZoneId()));
        runTrackedRequest(this.destroyRef, this.isHydrationUpdating, request, {
            next: entry => {
                this.unconfirmedHydration.delete(portion);
                this.hydrationUndoEntries.update(entries => [...entries, { day, entry }]);
                this.loadDashboardSnapshot(false, true, () => {
                    this.showHydrationUndoToast(entry, day);
                });
            },
            error: (error: unknown) => {
                if (isUncertainCreateFailure(error)) {
                    this.unconfirmedHydration.set(portion, request);
                    if (day === formatDateInputValue(this.selectedDate())) {
                        this.loadDashboardSnapshot(false, true, () => {
                            this.showHydrationAddFailure(day, amount, true, previous);
                        });
                    }
                    return;
                }
                this.unconfirmedHydration.delete(portion);
                this.showHydrationAddFailure(day, amount, false, previous);
            },
        });
    }

    public deleteHydrationEntries(ids: readonly HydrationEntryId[]): void {
        this.localDay.refresh();
        if (!this.isTodaySelected() || this.isHydrationLoading()) {
            return;
        }
        const day = formatDateInputValue(this.selectedDate());
        const history = this.snapshot()?.hydrationHistory?.entries ?? [];
        const visibleIds = new Set(
            history
                .filter(entry => formatDateInputValue(this.localDay.calendarDay(new Date(entry.timestampUtc))) === day)
                .map(entry => entry.id),
        );
        const selected = [...new Set(ids)].filter(id => visibleIds.has(id));
        if (selected.length === 0) {
            return;
        }

        const restoreUndo = this.hydrationToast !== null && this.hydrationToast.undo !== null;
        this.dismissHydrationToast();
        const batch = defer(() => forkJoin(selected.map(id => this.deleteHydrationEntry(id).pipe(catchError(() => of(null))))));
        runTrackedRequest(this.destroyRef, this.isHydrationUpdating, batch, {
            next: results => {
                const removed = new Set(results.filter(id => id !== null));
                if (removed.size < selected.length && day === formatDateInputValue(this.selectedDate())) {
                    this.toastService.error(this.translateService.instant('HYDRATION_CARD.DELETE_ERROR'));
                }
                this.refreshAfterHydrationDeletion(day, removed, restoreUndo);
            },
            error: () => this.toastService.error(this.translateService.instant('HYDRATION_CARD.DELETE_ERROR')),
        });
    }

    public undoHydration(): void {
        const entry = this.lastHydrationUndo();
        if (entry === null || this.isHydrationMutationPending()) {
            return;
        }
        const day = formatDateInputValue(this.selectedDate());
        this.dismissHydrationToast();
        runTrackedRequest(this.destroyRef, this.isHydrationUpdating, this.deleteHydrationEntry(entry.id), {
            next: removed => {
                this.refreshAfterHydrationDeletion(day, new Set([removed]), true);
            },
            error: () => {
                this.showHydrationUndoToast(entry, day, true);
            },
        });
    }

    private deleteHydrationEntry(id: HydrationEntryId): Observable<HydrationEntryId> {
        // A retry can return 404 when the first deletion succeeded but its response was lost.
        return this.hydrationService.deleteEntry(id).pipe(
            map(() => id),
            catchError((error: unknown) =>
                error instanceof HttpErrorResponse && error.status === HTTP_STATUS.NotFound ? of(id) : throwError(() => error),
            ),
        );
    }

    private refreshAfterHydrationDeletion(day: string, removed: ReadonlySet<HydrationEntryId>, restoreUndo: boolean): void {
        this.hydrationUndoEntries.update(entries => entries.filter(item => !removed.has(item.entry.id)));
        if (day !== formatDateInputValue(this.selectedDate())) {
            return;
        }
        this.loadDashboardSnapshot(false, true, () => {
            if (this.destroyRef.destroyed || day !== formatDateInputValue(this.selectedDate())) {
                return;
            }
            // A failed silent refresh keeps the previous snapshot. Only subtract entries still present in that snapshot.
            this.snapshotRequest.updateData(snapshot => withoutDeletedHydration(snapshot, removed));
            const previous = this.lastHydrationUndo();
            if (restoreUndo && previous !== null) {
                this.showHydrationUndoToast(previous, day);
            }
        });
    }

    private showHydrationAddFailure(day: string, amount: number, unconfirmed: boolean, previous: HydrationEntry | null): void {
        if (this.destroyRef.destroyed || formatDateInputValue(this.selectedDate()) !== day) {
            return;
        }
        const title = unconfirmed ? 'HYDRATION_CARD.ADD_UNCONFIRMED' : 'HYDRATION_CARD.ADD_ERROR';
        const detail = unconfirmed ? 'HYDRATION_CARD.ADD_UNCONFIRMED_DETAIL' : 'HYDRATION_CARD.ADD_ERROR_DETAIL';
        const ref = this.toastService.error(this.translateService.instant(title), {
            key: `hydration-add:${day}:${amount}`,
            detail: this.translateService.instant(detail, { amount: new Intl.NumberFormat(this.getCurrentLocale()).format(amount) }),
            action: this.translateService.instant('ERRORS.RETRY'),
            duration: 0,
        });
        this.ownHydrationToast({ ref, day, undo: previous, retryAmount: amount });
    }

    private showHydrationUndoToast(entry: HydrationEntry, day: string, failed = false): void {
        if (this.destroyRef.destroyed || formatDateInputValue(this.selectedDate()) !== day || this.lastHydrationUndo()?.id !== entry.id) {
            return;
        }
        this.dismissHydrationToast();
        const key = `hydration-undo:${entry.id}`;
        const value = new Intl.NumberFormat(this.getCurrentLocale()).format(entry.amountMl);
        const ref = failed
            ? this.toastService.error(this.translateService.instant('HYDRATION_CARD.UNDO_ERROR'), {
                  key,
                  action: this.translateService.instant('ERRORS.RETRY'),
                  detail: this.translateService.instant('HYDRATION_CARD.UNDO_ERROR_DETAIL', { value }),
                  duration: 0,
              })
            : this.toastService.success(this.translateService.instant('HYDRATION_CARD.ADDED_AMOUNT', { value }), {
                  key,
                  icon: 'water_drop',
                  action: this.translateService.instant('HYDRATION_CARD.UNDO'),
                  duration: HYDRATION_UNDO_TOAST_DURATION_MS,
              });
        this.ownHydrationToast({ ref, day, undo: entry });
    }

    private ownHydrationToast(toast: HydrationToast): void {
        this.hydrationToast = toast;
        const { ref, day, undo, retryAmount } = toast;
        ref.afterDismissed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(({ dismissedByAction }) => {
                if (this.hydrationToast !== toast) {
                    return;
                }
                this.hydrationToast = null;
                if (retryAmount !== undefined && !dismissedByAction && undo !== null) {
                    this.showHydrationUndoToast(undo, day);
                }
            });
        ref.onAction()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                this.localDay.refresh();
                if (
                    this.hydrationToast !== toast ||
                    formatDateInputValue(this.selectedDate()) !== day ||
                    this.isHydrationMutationPending()
                ) {
                    return;
                }
                if (retryAmount === undefined) {
                    this.undoHydration();
                } else if (this.isTodaySelected()) {
                    this.submitHydration(retryAmount);
                }
            });
    }

    private dismissHydrationToast(): void {
        const toast = this.hydrationToast;
        this.hydrationToast = null;
        toast?.ref.dismiss();
    }

    public applyTdeeGoal(target: number): void {
        if (this.isApplyingTdeeGoal()) {
            return;
        }
        void this.applyTdeeGoalAsync(target).then(saved => {
            if (!saved && !this.destroyRef.destroyed) {
                this.toastService.error(this.translateService.instant('TDEE_CARD.APPLY_ERROR'));
            }
        });
    }

    public async applyTdeeGoalAsync(target: number): Promise<boolean> {
        if (this.destroyRef.destroyed) {
            return false;
        }
        if (this.tdeeGoalRequest !== null) {
            return this.tdeeGoalRequest;
        }
        if (!Number.isFinite(target) || target <= 0) {
            return false;
        }
        const insight = this.tdeeInsight();
        if (insight?.currentCalorieTarget === target) {
            return true;
        }
        this.isApplyingTdeeGoal.set(true);
        this.tdeeGoalRequest = this.persistTdeeGoalAsync(target, insight?.goalsRevision).finally(() => {
            this.tdeeGoalRequest = null;
            this.isApplyingTdeeGoal.set(false);
        });
        return this.tdeeGoalRequest;
    }

    private async persistTdeeGoalAsync(target: number, expectedRevision?: string): Promise<boolean> {
        try {
            const goals = await firstValueFrom(
                this.goalsService.updateGoals({ dailyCalorieTarget: target, expectedRevision }).pipe(takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (goals === null || this.destroyRef.destroyed) {
                return false;
            }
            this.loadDashboardSnapshot(false);
            return true;
        } catch {
            return false;
        }
    }

    public reload(showLoader = true): void {
        this.loadDashboardSnapshot(showLoader);
    }

    private loadDashboardSnapshot(showLoader = true, refreshHydration = false, onHydrationRefreshed?: () => void): void {
        this.observedDashboardVersion = this.invalidation.dashboardVersion();
        if (refreshHydration) {
            this.isHydrationRefreshing.set(true);
        }
        const requestId = this.snapshotRequest.begin({ showLoading: showLoader });
        const locale = this.getCurrentLocale();
        const query = {
            ...dashboardDayQuery(this.selectedDate(), this.timeZoneId()),
            page: 1,
            pageSize: NUTRITION_DAY_PAGE_SIZE,
            locale,
            trendDays: this.trendDays,
        };
        const request = { requestId, showLoader, query, refreshHydration, onHydrationRefreshed };
        if (refreshHydration) {
            this.hydrationSnapshotResource.set(undefined);
            this.requestedHydrationSnapshot.set(request);
        } else {
            this.snapshotResource.set(undefined);
            this.requestedSnapshot.set(request);
        }
    }

    private readDashboardSnapshot(
        resource: ResourceLoaderParams<DashboardSnapshotLoad | undefined>,
        current: () => DashboardSnapshotLoad | undefined,
    ): Observable<void> {
        const request = resource.params;
        const context = developmentRequestContext(this.snapshotRequest.bindRequest(request.requestId));
        const response = request.showLoader
            ? this.dashboardService.getSnapshot(request.query, context)
            : this.dashboardService.getSnapshotSilentlyStrict(request.query, context);
        return response.pipe(
            switchMap(snapshot =>
                completeDashboardMeals(snapshot, request.query, query => this.dashboardService.getSnapshotSilentlyStrict(query, context)),
            ),
            catchError(() => of(null)),
            map(
                acceptCurrentResourceResult(resource, current, snapshot => {
                    if (snapshot === null) {
                        this.snapshotRequest.fail(request.requestId, 'DASHBOARD.LOAD_ERROR', { preserveData: !request.showLoader });
                        return;
                    }
                    if (this.snapshotRequest.succeed(request.requestId, snapshot)) {
                        this.loadedCycleDay.set(request.query.date.getTime());
                        this.layout.initializeLayout(snapshot.dashboardLayout ?? null);
                    }
                }),
            ),
            finalize(() => {
                if (request.refreshHydration) {
                    this.isHydrationRefreshing.set(false);
                    request.onHydrationRefreshed?.();
                }
            }),
        );
    }

    private getCurrentLocale(): string {
        const language = resolveTranslateLanguage(this.translateService);
        return language.replace(/[_-].*$/s, '');
    }
}

function withoutDeletedHydration(snapshot: DashboardSnapshot, removed: ReadonlySet<HydrationEntryId>): DashboardSnapshot {
    const history = snapshot.hydrationHistory;
    if (history === null || history === undefined || snapshot.hydration === null || snapshot.hydration === undefined) {
        return snapshot;
    }
    const portions = new Map(history.entries.filter(entry => removed.has(entry.id)).map(entry => [entry.id, entry.amountMl]));
    if (portions.size === 0) {
        return snapshot;
    }
    const removedMl = [...portions.values()].reduce((sum, amount) => sum + amount, 0);
    return {
        ...snapshot,
        hydration: { ...snapshot.hydration, totalMl: Math.max(0, snapshot.hydration.totalMl - removedMl) },
        hydrationHistory: { ...history, entries: history.entries.filter(entry => !removed.has(entry.id)) },
    };
}
