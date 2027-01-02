import { formatDate } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, LOCALE_ID, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { HTTP_STATUS } from 'fd-api/http-status';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { catchError, map, type Observable, of, switchMap, throwError } from 'rxjs';

import {
    ConfirmDeleteDialogComponent,
    type ConfirmDeleteDialogData,
} from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import type { Meal } from '../../../../shared/models/meal.data';
import type { UtcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId, type MealId } from '../../../../shared/models/semantics/entity-id';
import { NutritionDataInvalidationService } from '../../../../shared/state/nutrition-data-invalidation.service';
import { acceptCurrentResourceResult } from '../../../../shared/state/resource-result';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealDetailActionResult } from '../../components/detail/meal-detail-lib/meal-detail.types';

@Injectable()
export class MealDetailFacade {
    private readonly destroyRef = inject(DestroyRef);
    private readonly dialogRef = inject(FdUiDialogRef<unknown, MealDetailActionResult>);
    private readonly fdDialogService = inject(FdUiDialogService);
    private readonly locale = inject(LOCALE_ID);
    private readonly translate = inject(TranslateService);
    private readonly favoriteMealService = inject(FavoriteMealService);
    private readonly toast = inject(FdUiToastService);
    private readonly invalidation = inject(NutritionDataInvalidationService);

    public readonly isFavorite = signal(false);
    public readonly isFavoriteLoading = signal(false);
    public readonly favoriteIcon = computed(() => (this.isFavorite() ? 'star' : 'star_border'));
    public readonly favoriteAriaLabelKey = computed(() => (this.isFavorite() ? 'MEAL_DETAIL.REMOVE_FAVORITE' : 'MEAL_DETAIL.ADD_FAVORITE'));

    private initialFavoriteState = false;
    private favoriteMealId: string | null = null;
    private readonly requestedFavorite = signal<{ id: Meal['id']; fallback: boolean } | undefined>(undefined);
    private readonly favoriteCheck = rxResource({
        params: this.requestedFavorite,
        stream: ({ params, abortSignal }) =>
            this.favoriteMealService.isFavorite(params.id).pipe(
                catchError(() => {
                    this.toast.error(this.translate.instant('MEAL_DETAIL.FAVORITE_CHECK_FAILED'));
                    return of(params.fallback);
                }),
                map(
                    acceptCurrentResourceResult({ params, abortSignal }, this.requestedFavorite, isFavorite => {
                        this.initialFavoriteState = isFavorite;
                        this.isFavorite.set(isFavorite);
                    }),
                ),
            ),
    });

    public initialize(meal: Meal): void {
        this.stopFavoriteCheck();
        this.initialFavoriteState = meal.isFavorite ?? false;
        this.isFavorite.set(this.initialFavoriteState);
        this.favoriteMealId = meal.favoriteMealId ?? null;

        if (meal.isFavorite === undefined) {
            this.requestedFavorite.set({ id: meal.id, fallback: this.initialFavoriteState });
        }
    }

    private stopFavoriteCheck(): void {
        this.requestedFavorite.set(undefined);
        this.favoriteCheck.set(undefined);
    }

    public close(meal: Meal): void {
        if (this.hasFavoriteChanged()) {
            this.dialogRef.close(new MealDetailActionResult(meal.id, 'FavoriteChanged', true));
            return;
        }

        this.dialogRef.close();
    }

    public edit(meal: Meal): void {
        this.dialogRef.close(new MealDetailActionResult(meal.id, 'Edit', this.hasFavoriteChanged()));
    }

    public repeat(meal: Meal, repeatedAt: UtcInstant): void {
        this.dialogRef.close(new MealDetailActionResult(meal.id, 'Repeat', this.hasFavoriteChanged(), repeatedAt));
    }

    public dateLabel(meal: Meal & { displayZone?: string }, withTime = true): string {
        const instant = new Date(meal.date);
        const zone = meal.displayZone;
        const offset =
            zone === undefined
                ? undefined
                : new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' })
                      .formatToParts(instant)
                      .find(part => part.type === 'timeZoneName')?.value;
        return formatDate(instant, withTime ? 'dd.MM.yyyy, HH:mm' : 'dd.MM.yyyy', this.locale, offset);
    }

    public delete(meal: Meal): void {
        const formattedDate = this.dateLabel(meal, false);
        const data: ConfirmDeleteDialogData = {
            title: this.translate.instant('CONFIRM_DELETE.TITLE', {
                type: this.translate.instant('MEAL_DETAIL.ENTITY_NAME'),
            }),
            message: this.translate.instant('CONFIRM_DELETE.MESSAGE', { name: formattedDate }),
            name: formattedDate,
            entityType: this.translate.instant('MEAL_DETAIL.ENTITY_NAME'),
            confirmLabel: this.translate.instant('CONFIRM_DELETE.CONFIRM'),
            cancelLabel: this.translate.instant('CONFIRM_DELETE.CANCEL'),
        };

        const confirmation = this.fdDialogService.open(ConfirmDeleteDialogComponent, { data, size: 'sm' });
        const unregisterClose = this.destroyRef.onDestroy(() => {
            confirmation.close();
        });
        confirmation
            .afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(confirm => {
                if (this.destroyRef.destroyed) {
                    return;
                }
                unregisterClose();
                if (confirm === true) {
                    this.dialogRef.close(new MealDetailActionResult(meal.id, 'Delete', this.hasFavoriteChanged()));
                }
            });
    }

    public toggleFavorite(meal: Meal): void {
        if (this.isFavoriteLoading()) {
            return;
        }

        this.stopFavoriteCheck();
        this.isFavoriteLoading.set(true);

        if (this.isFavorite()) {
            this.removeFavorite(meal);
            return;
        }

        this.favoriteMealService
            .add(meal.id)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: favorite => {
                    this.isFavorite.set(true);
                    this.favoriteMealId = favorite.id;
                    this.isFavoriteLoading.set(false);
                    this.invalidation.reportMealMutation();
                },
                error: () => {
                    this.isFavoriteLoading.set(false);
                    this.toast.error(this.translate.instant('MEAL_DETAIL.FAVORITE_FAILED'));
                },
            });
    }

    private removeFavorite(meal: Meal): void {
        const favoriteId = this.favoriteMealId;
        const removal: Observable<void | null> =
            favoriteId !== null && favoriteId.length > 0
                ? this.favoriteMealService.remove(entityId<'favorite-meal'>(favoriteId)).pipe(
                      catchError((error: unknown) => {
                          if (!(error instanceof HttpErrorResponse) || error.status !== HTTP_STATUS.NotFound) {
                              return throwError(() => error);
                          }

                          this.favoriteMealId = null;
                          return this.removeFavoriteByMealId(meal.id);
                      }),
                  )
                : this.removeFavoriteByMealId(meal.id);

        removal.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.isFavorite.set(false);
                this.favoriteMealId = null;
                this.isFavoriteLoading.set(false);
                this.invalidation.reportMealMutation();
            },
            error: () => {
                this.isFavoriteLoading.set(false);
                this.toast.error(this.translate.instant('MEAL_DETAIL.FAVORITE_FAILED'));
            },
        });
    }

    private removeFavoriteByMealId(mealId: MealId): Observable<void | null> {
        return this.favoriteMealService.getLookupPage([mealId]).pipe(
            switchMap(favorites => {
                const match = favorites.find(favorite => favorite.mealId === mealId);
                return match === undefined ? of(null) : this.favoriteMealService.remove(match.id);
            }),
        );
    }

    private hasFavoriteChanged(): boolean {
        return this.initialFavoriteState !== this.isFavorite();
    }
}
