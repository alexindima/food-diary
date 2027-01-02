import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';
import { of, Subject } from 'rxjs';
import { beforeEach, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { AuthService } from '../../../services/auth.service';
import { SessionEventsService } from '../../../shared/auth/session-events.service';
import { type Recipe, RecipeVisibility } from '../../../shared/models/recipe.data';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { RecipeService } from '../api/recipe.service';
import { RecipeDetailActionResult } from '../components/detail/recipe-detail-lib/recipe-detail.types';
import { RecipePortionDialogService } from './recipe-portion-dialog.service';

const recipe: Recipe = {
    id: entityId<'recipe'>('recipe'),
    name: 'Soup',
    servings: 2,
    visibility: RecipeVisibility.Public,
    usageCount: 0,
    createdAt: utcInstant('2026-09-01T00:00:00Z'),
    isOwnedByCurrentUser: true,
    isNutritionAutoCalculated: true,
    servingRevision: 'active',
    steps: [],
};
const owner = signal<string | null>('owner');
const recipes = { getById: vi.fn<RecipeService['getById']>() };
const dialogs = { open: vi.fn() };
const toast = { error: vi.fn() };
let service: RecipePortionDialogService;

beforeEach(() => {
    vi.resetAllMocks();
    owner.set('owner');
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            { provide: AuthService, useValue: { getUserId: owner } },
            { provide: RecipeService, useValue: recipes },
            { provide: FdUiDialogService, useValue: dialogs },
            { provide: FdUiToastService, useValue: toast },
        ],
    });
    recipes.getById.mockReturnValue(of(recipe));
    service = TestBed.inject(RecipePortionDialogService);
});

it.each([true, false])('opens the active version for review and reports the actual confirmation (%s)', async accepted => {
    const result = accepted ? new RecipeDetailActionResult(recipe.id, 'AddToMeal') : undefined;
    dialogs.open.mockReturnValue({ afterClosed: () => of(result) });
    const options = { expectedRevision: 'shown', recommendedServings: 0.75 };
    await expect(service.openAsync(recipe.id, options)).resolves.toBe(accepted);
    expect(recipes.getById).toHaveBeenCalledExactlyOnceWith(recipe.id);
    expect(dialogs.open).toHaveBeenCalledOnce();
    expect(dialogs.open.mock.calls[0]?.[1]).toMatchObject({ data: { ...recipe, ...options, portionOnly: true } });
});

it('does not load a recipe for a guest or an inactive caller', async () => {
    await expect(service.openAsync(recipe.id, { isCurrent: () => false })).resolves.toBe(false);
    owner.set(null);
    await expect(service.openAsync(recipe.id)).resolves.toBe(false);
    expect(recipes.getById).not.toHaveBeenCalled();
    expect(dialogs.open).not.toHaveBeenCalled();
});

it.each([null, { ...recipe, id: entityId<'recipe'>('other') }])('refuses an unavailable or unrelated recipe', async unavailable => {
    recipes.getById.mockReturnValue(of(unavailable));
    await expect(service.openAsync(recipe.id)).resolves.toBe(false);
    expect(toast.error).toHaveBeenCalledOnce();
    expect(dialogs.open).not.toHaveBeenCalled();
});

it.each(['notifySessionEnded', 'notifyAuthenticated', 'notifyLocalSessionInvalidating'] as const)(
    'cancels an unfinished serving lookup on %s',
    async event => {
        const response = new Subject<Recipe>();
        recipes.getById.mockReturnValue(response);
        const opening = service.openAsync(recipe.id);
        expect(response.observed).toBe(true);
        TestBed.inject(SessionEventsService)[event]();
        expect(response.observed).toBe(false);
        await expect(opening).resolves.toBe(false);
        expect(dialogs.open).not.toHaveBeenCalled();
        expect(toast.error).not.toHaveBeenCalled();
    },
);

it.each(['owner', 'route'])('checks the current %s after the request resolves', async change => {
    const current = signal(true);
    const opening = service.openAsync(recipe.id, { isCurrent: current });
    if (change === 'owner') {
        owner.set('another user');
    } else {
        current.set(false);
    }
    await expect(opening).resolves.toBe(false);
    expect(dialogs.open).not.toHaveBeenCalled();
});

it('closes the mounted portion dialog when the session ends', async () => {
    const closed = new Subject<void>();
    const close = vi.fn(() => {
        closed.complete();
    });
    dialogs.open.mockReturnValue({ close, afterClosed: () => closed });
    const opening = service.openAsync(recipe.id);
    await vi.waitFor(() => {
        expect(closed.observed).toBe(true);
    });
    TestBed.inject(SessionEventsService).notifySessionEnded();
    expect(close).toHaveBeenCalledOnce();
    await expect(opening).resolves.toBe(false);
});
