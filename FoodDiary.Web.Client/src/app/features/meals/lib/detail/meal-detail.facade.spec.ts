import { HttpErrorResponse, HttpStatusCode } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { ConfirmDeleteDialogComponent } from '../../../../components/shared/confirm-delete-dialog/confirm-delete-dialog';
import type { FavoriteMeal, Meal } from '../../../../shared/models/meal.data';
import { utcInstant } from '../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import { FavoriteMealService } from '../../api/favorite-meal.service';
import { MealDetailFacade } from './meal-detail.facade';

const favoriteMeal: FavoriteMeal = {
    id: entityId<'favorite-meal'>('favorite-1'),
    mealId: entityId<'meal'>('meal-1'),
    name: 'Lunch',
    createdAtUtc: utcInstant('2026-05-14T10:00:00Z'),
    mealDate: utcInstant('2026-05-14T09:00:00Z'),
    mealType: 'Lunch',
    totalCalories: 500,
    totalProteins: 30,
    totalFats: 20,
    totalCarbs: 50,
    itemCount: 2,
};

const meal: Meal = {
    id: entityId<'meal'>('meal-1'),
    date: utcInstant('2026-05-14T09:00:00Z'),
    mealType: 'Lunch',
    comment: null,
    imageUrl: null,
    imageAssetId: null,
    totalCalories: 500,
    totalProteins: 30,
    totalFats: 20,
    totalCarbs: 50,
    totalFiber: 5,
    totalAlcohol: 0,
    isNutritionAutoCalculated: true,
    preMealSatietyLevel: null,
    postMealSatietyLevel: null,
    items: [],
    aiSessions: [],
    isFavorite: false,
    favoriteMealId: null,
};

let facade: MealDetailFacade;
let dialogRef: { close: ReturnType<typeof vi.fn> };
let dialogService: { open: ReturnType<typeof vi.fn> };
let favoriteMealService: {
    add: ReturnType<typeof vi.fn>;
    getLookupPage: ReturnType<typeof vi.fn>;
    isFavorite: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    dialogRef = {
        close: vi.fn(),
    };
    dialogService = {
        open: vi.fn().mockReturnValue({ afterClosed: () => of(true) }),
    };
    favoriteMealService = {
        add: vi.fn().mockReturnValue(of(favoriteMeal)),
        getLookupPage: vi.fn().mockReturnValue(of([favoriteMeal])),
        isFavorite: vi.fn().mockReturnValue(of(false)),
        remove: vi.fn().mockReturnValue(of(void 0)),
    };

    TestBed.configureTestingModule({
        imports: [],
        providers: [
            provideTranslateTesting(),
            MealDetailFacade,
            { provide: FdUiDialogRef, useValue: dialogRef },
            { provide: FdUiDialogService, useValue: dialogService },
            { provide: FavoriteMealService, useValue: favoriteMealService },
        ],
    });

    facade = TestBed.inject(MealDetailFacade);
});

describe('MealDetailFacade favorite state', () => {
    it('restores a usable default when the initial favorite check fails', () => {
        favoriteMealService.isFavorite.mockReturnValue(throwError(() => new Error('offline')));
        facade.initialize({ ...meal, isFavorite: undefined });
        TestBed.tick();
        expect(favoriteMealService.isFavorite).toHaveBeenCalledWith(meal.id);
        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('should initialize favorite state from meal and backend check', () => {
        favoriteMealService.isFavorite.mockReturnValue(of(true));

        facade.initialize({ ...meal, isFavorite: undefined });
        TestBed.tick();

        expect(favoriteMealService.isFavorite).toHaveBeenCalledWith('meal-1');
        expect(facade.isFavorite()).toBe(true);
        expect(facade.favoriteIcon()).toBe('star');
        expect(facade.favoriteAriaLabelKey()).toBe('MEAL_DETAIL.REMOVE_FAVORITE');
    });

    it('should add favorite and store loading state', () => {
        facade.initialize(meal);
        TestBed.tick();

        facade.toggleFavorite(meal);

        expect(favoriteMealService.add).toHaveBeenCalledWith('meal-1');
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('should reset loading state when add favorite fails', () => {
        favoriteMealService.add.mockReturnValue(throwError(() => new Error('fail')));
        facade.initialize(meal);
        TestBed.tick();

        facade.toggleFavorite(meal);

        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('should remove favorite by known favorite id', () => {
        const favoriteMealData = { ...meal, isFavorite: true, favoriteMealId: entityId<'favorite-meal'>('favorite-1') };
        favoriteMealService.isFavorite.mockReturnValue(of(true));
        facade.initialize(favoriteMealData);
        TestBed.tick();

        facade.toggleFavorite(favoriteMealData);

        expect(favoriteMealService.remove).toHaveBeenCalledWith('favorite-1');
        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
    });

    it('should find favorite id before removing when favorite id is missing', () => {
        const favoriteMealData = { ...meal, isFavorite: true, favoriteMealId: null };
        favoriteMealService.isFavorite.mockReturnValue(of(true));
        facade.initialize(favoriteMealData);
        TestBed.tick();

        facade.toggleFavorite(favoriteMealData);

        expect(favoriteMealService.getLookupPage).toHaveBeenCalled();
        expect(favoriteMealService.remove).toHaveBeenCalledWith('favorite-1');
        expect(facade.isFavorite()).toBe(false);
    });

    it('should ignore toggle while favorite request is loading', () => {
        facade.isFavoriteLoading.set(true);

        facade.toggleFavorite(meal);

        expect(favoriteMealService.add).not.toHaveBeenCalled();
        expect(favoriteMealService.remove).not.toHaveBeenCalled();
    });
});

describe('MealDetailFacade actions', () => {
    it('uses the diary date for the preview and deletion near midnight', () => {
        const entry = { ...meal, date: utcInstant('2026-12-31T22:30:00.000Z'), displayZone: 'Asia/Tbilisi' };
        expect(facade.dateLabel(entry)).toBe('01.01.2027, 02:30');
        expect(facade.dateLabel(entry, false)).toBe('01.01.2027');
    });
    it('should close with favorite changed result when favorite state changed', () => {
        facade.initialize(meal);
        TestBed.tick();
        facade.isFavorite.set(true);

        facade.close(meal);

        expect(dialogRef.close).toHaveBeenCalledWith(
            expect.objectContaining({ id: 'meal-1', action: 'FavoriteChanged', favoriteChanged: true }),
        );
    });

    it('should close without payload when favorite state did not change', () => {
        facade.initialize(meal);
        TestBed.tick();

        facade.close(meal);

        expect(dialogRef.close).toHaveBeenCalledWith();
    });

    it('should close with edit and repeat action results', () => {
        facade.initialize(meal);
        TestBed.tick();

        facade.edit(meal);
        facade.repeat(meal, meal.date);

        expect(dialogRef.close).toHaveBeenNthCalledWith(1, expect.objectContaining({ id: 'meal-1', action: 'Edit' }));
        expect(dialogRef.close).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({ id: 'meal-1', action: 'Repeat', repeatedAt: meal.date }),
        );
    });

    const browserLocalDay = '14.05.2026';
    const crossingInstantUtc = '2026-05-13T10:15:00.000Z';
    const crossingInstantLocalDay = new Intl.DateTimeFormat('de-DE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    }).format(new Date(crossingInstantUtc));

    it.each([
        { encoding: 'just after local midnight', date: new Date('2026-05-14T00:15:00').toISOString(), label: browserLocalDay },
        { encoding: 'just before the next local midnight', date: new Date('2026-05-14T23:45:00').toISOString(), label: browserLocalDay },
        { encoding: 'a UTC instant', date: crossingInstantUtc, label: crossingInstantLocalDay },
        {
            encoding: 'the same instant with an offset that changes its written date',
            date: '2026-05-14T00:15:00+14:00',
            label: crossingInstantLocalDay,
        },
    ])('identifies the local day of the meal saved as $encoding before dispatching delete', async ({ date, label }) => {
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { CONFIRM_DELETE: { MESSAGE: 'Delete the meal for {{name}}?' } });
        await firstValueFrom(translate.use('en'));
        facade.initialize(meal);
        TestBed.tick();

        facade.delete({ ...meal, date: utcInstant(date) });

        const data: unknown = expect.objectContaining({ name: label, message: `Delete the meal for ${label}?` });
        expect(dialogService.open).toHaveBeenCalledExactlyOnceWith(ConfirmDeleteDialogComponent, { size: 'sm', data });
        expect(dialogRef.close).toHaveBeenCalledWith(expect.objectContaining({ id: 'meal-1', action: 'Delete' }));
    });

    it('should keep dialog open when delete is cancelled', () => {
        dialogService.open.mockReturnValue({ afterClosed: () => of(false) });
        facade.initialize(meal);
        TestBed.tick();

        facade.delete(meal);

        expect(dialogRef.close).not.toHaveBeenCalled();
    });
});

describe('MealDetailFacade removal failures', () => {
    it.each(['known', 'lookup', 'lookup-remove'])('preserves the favorite and allows retry after %s failure', mode => {
        favoriteMealService.isFavorite.mockReturnValue(of(true));
        facade.initialize({ ...meal, isFavorite: true, favoriteMealId: mode === 'known' ? favoriteMeal.id : null });
        TestBed.tick();
        if (mode === 'lookup') {
            favoriteMealService.getLookupPage.mockReturnValueOnce(throwError(() => new Error('offline')));
        } else {
            favoriteMealService.remove.mockReturnValueOnce(
                throwError(() => new HttpErrorResponse({ status: HttpStatusCode.ServiceUnavailable })),
            );
        }
        facade.toggleFavorite(meal);
        expect(facade.isFavorite()).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(false);
        facade.toggleFavorite(meal);
        expect(facade.isFavorite()).toBe(false);
        expect(facade.isFavoriteLoading()).toBe(false);
        expect(favoriteMealService.getLookupPage).toHaveBeenCalledTimes(mode === 'known' ? 0 : 2);
    });
});

describe('MealDetailFacade delayed favorite initialization', () => {
    it('does not let an older status response overwrite a successful user action', () => {
        const status = new Subject<boolean>();
        favoriteMealService.isFavorite.mockReturnValue(status);
        facade.initialize({ ...meal, isFavorite: undefined });
        TestBed.tick();
        expect(status.observed).toBe(true);
        facade.toggleFavorite(meal);
        status.next(false);
        expect(facade.isFavorite()).toBe(true);
        expect(status.observed).toBe(false);
    });
    it('does not issue another request for a known favorite state', () => {
        facade.initialize({ ...meal, isFavorite: true });
        TestBed.tick();
        expect(favoriteMealService.isFavorite).not.toHaveBeenCalled();
        expect(facade.isFavorite()).toBe(true);
    });
    it('cancels pending mutations when the dialog scope is destroyed', () => {
        const response = new Subject<FavoriteMeal>();
        favoriteMealService.add.mockReturnValue(response);
        facade.initialize(meal);
        TestBed.tick();
        facade.toggleFavorite(meal);
        TestBed.resetTestingModule();
        expect(response.observed).toBe(false);
    });
});

describe('MealDetailFacade stale favorite lookup ownership', () => {
    it('cancels reconciliation when the dialog is destroyed and admits only one removal while pending', () => {
        const lookup = new Subject<FavoriteMeal[]>();
        favoriteMealService.isFavorite.mockReturnValue(of(true));
        favoriteMealService.remove.mockReturnValueOnce(throwError(() => new HttpErrorResponse({ status: HttpStatusCode.NotFound })));
        favoriteMealService.getLookupPage.mockReturnValue(lookup);
        facade.initialize({ ...meal, isFavorite: true, favoriteMealId: favoriteMeal.id });
        TestBed.tick();

        facade.toggleFavorite(meal);
        expect(lookup.observed).toBe(true);
        expect(facade.isFavoriteLoading()).toBe(true);
        facade.toggleFavorite(meal);
        expect(favoriteMealService.remove).toHaveBeenCalledExactlyOnceWith(favoriteMeal.id);
        expect(favoriteMealService.getLookupPage).toHaveBeenCalledOnce();

        TestBed.resetTestingModule();
        expect(lookup.observed).toBe(false);
        lookup.next([{ ...favoriteMeal, id: entityId<'favorite-meal'>('replacement') }]);
        expect(favoriteMealService.remove).toHaveBeenCalledTimes(1);
    });
});
