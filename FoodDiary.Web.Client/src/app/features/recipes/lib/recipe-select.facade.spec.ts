import { TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { RecipeService } from '../api/recipe.service';
import { RecipeSelectFacade } from './recipe-select.facade';

const FIRST_PAGE = 1;
const FIRST_LIMIT = 10;
const SECOND_PAGE = 2;
const SECOND_LIMIT = 5;

describe('RecipeSelectFacade', () => {
    it.each([
        { page: FIRST_PAGE, limit: FIRST_LIMIT, filters: { search: 'eggs' }, includePublic: undefined, expected: true },
        { page: SECOND_PAGE, limit: SECOND_LIMIT, filters: undefined, includePublic: false, expected: false },
    ])('queries page $page with includePublic=$expected', async ({ page, limit, filters, includePublic, expected }) => {
        const response = { data: [], page, limit, totalItems: 0, totalPages: 0 };
        const queryForPicker = vi.fn().mockReturnValue(of(response));
        TestBed.configureTestingModule({
            providers: [
                RecipeSelectFacade,
                { provide: RecipeService, useValue: { queryForPicker } },
                { provide: FdUiDialogService, useValue: { open: vi.fn() } },
            ],
        });

        const result = await firstValueFrom(TestBed.inject(RecipeSelectFacade).query(page, limit, filters, includePublic));

        expect(result).toBe(response);
        expect(queryForPicker).toHaveBeenCalledExactlyOnceWith(page, limit, filters, expected);
    });

    it('opens filters through the dialog service', async () => {
        const filters = {
            onlyMine: false,
            category: null,
            maxTotalTime: null,
            caloriesFrom: null,
            caloriesTo: null,
            hasImage: null,
        };
        const result = { ...filters, onlyMine: true };
        const dialogService = {
            open: vi.fn().mockReturnValue({ afterClosed: () => of(result) }),
        };
        TestBed.configureTestingModule({
            providers: [
                RecipeSelectFacade,
                { provide: RecipeService, useValue: {} },
                { provide: FdUiDialogService, useValue: dialogService },
            ],
        });

        const emitted = await firstValueFrom(TestBed.inject(RecipeSelectFacade).openFilters(filters));

        expect(dialogService.open).toHaveBeenCalledWith(expect.any(Function), { preset: 'form', data: filters });
        expect(emitted).toEqual(result);
    });
});
