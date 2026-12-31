import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { MealTypeOption } from '../../../../shared/lib/meal-type.util';
import { publicRecipeFixture } from '../../lib/public-recipe.test-helper';
import { CatalogPortionComponent, type CatalogPortionData } from './catalog-portion';

const half = 0.5;
const quarter = 0.25;
const threeQuarters = 0.75;
const oneAndQuarter = 1.25;
const recipe = { ...publicRecipeFixture(), missingIngredientCount: 0 };

function openDialog(data: CatalogPortionData): {
    host: HTMLElement;
    close: Mock;
    refresh: () => void;
    click: (selector: string, index: number) => void;
    selectMeal: (meal: MealTypeOption) => void;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [CatalogPortionComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(CatalogPortionComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    function click(selector: string, index: number): void {
        requiredItem(host.querySelectorAll<HTMLButtonElement>(selector), index).click();
        fixture.detectChanges();
    }
    return {
        host,
        close,
        refresh(): void {
            fixture.detectChanges();
        },
        click,
        selectMeal(meal): void {
            click('fd-ui-select button', 0);
            const option = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(item =>
                item.textContent.includes(`MEAL_TYPES.${meal}`),
            );
            if (!(option instanceof HTMLButtonElement)) {
                throw new Error(`Missing option for ${meal}`);
            }
            option.click();
            fixture.detectChanges();
        },
    };
}

describe('Catalog portion recipe details', () => {
    it('shows the cover, combined cooking time and first four distinct available ingredients across steps', () => {
        const step = requiredItem(recipe.steps, 0);
        const rice = { name: ' Rice ', recipeId: null, amount: 100, unit: 'g', amountText: null, isAvailable: true };
        const { host, refresh } = openDialog({
            recipe: {
                ...recipe,
                steps: [
                    {
                        ...step,
                        ingredients: [
                            rice,
                            { ...rice, name: 'Private', isAvailable: false },
                            { ...rice, name: null },
                            { ...rice, name: 'Peas' },
                        ],
                    },
                    {
                        ...step,
                        stepNumber: 2,
                        ingredients: ['Rice', 'Garlic', 'Salt', 'Oil'].map(name => ({ ...rice, name })),
                    },
                ],
            },
            remaining: null,
            portions: 1,
            mealType: 'LUNCH',
        });
        const image = requiredItem(host.querySelectorAll<HTMLImageElement>('.cover img'), 0);
        expect(image.getAttribute('src')).toContain('cover.jpg');
        const details = requiredItem(host.querySelectorAll<HTMLElement>('div.details'), 0);
        expect(details.hidden).toBe(false);
        expect(details.textContent.replaceAll(/\s+/gu, '')).toBe('Rice,Peas,Garlic,Salt·30PUBLIC_RECIPES.PORTION.MINUTES');
        image.dispatchEvent(new Event('error'));
        refresh();
        expect(host.querySelector('.cover')).toBeNull();
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('100 GENERAL.UNITS.KCAL');
    });

    it('keeps the suggested size without inventing a reason, cover or cooking time when the card omits them', () => {
        const { host, click, close } = openDialog({
            recipe: {
                ...recipe,
                imageUrl: null,
                images: [],
                prepTime: null,
                cookTime: null,
                recommendedPortions: threeQuarters,
                portionReason: null,
            },
            remaining: null,
            portions: threeQuarters,
            mealType: 'DINNER',
        });
        expect(host.querySelector('.cover')).toBeNull();
        expect(host.querySelector('.details:not([hidden])')).toBeNull();
        expect(host.querySelector('.step strong')?.textContent).toBe('¾');
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('75 GENERAL.UNITS.KCAL');
        click('[fdUiDialogFooter] button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: threeQuarters, mealType: 'DINNER' });
    });
});

describe('CatalogPortionComponent', () => {
    it('previews the portion and returns the selected meal type and amount', () => {
        const remaining = { calories: 80, protein: 6, fat: 3, carbs: 4 };
        const { host, close, click, selectMeal } = openDialog({ recipe, remaining, portions: 1, mealType: 'BREAKFAST' });
        expect(host.querySelector('.fd-ui-dialog--body-scroll-edge .fd-ui-dialog__body fd-ui-select')?.textContent).toContain(
            'MEAL_TYPES.BREAKFAST',
        );
        selectMeal('DINNER');
        expect(host.querySelector('.energy.over strong')?.textContent).toContain('20 GENERAL.UNITS.KCAL');
        expect(host.querySelector('.macros .over strong')?.textContent).toContain('6 GENERAL.UNITS.G');
        click('.step button', 0);
        expect(host.querySelector('.step strong')?.textContent).toBe('¾');
        expect(host.querySelector('.energy strong')?.textContent).toContain('5 GENERAL.UNITS.KCAL');
        click('.step button', 0);
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('50 GENERAL.UNITS.KCAL');
        expect(host.querySelector('.energy strong')?.textContent).toContain('30 GENERAL.UNITS.KCAL');
        expect(host.querySelector('.macros .over strong')?.textContent).toContain('1 GENERAL.UNITS.G');
        click('.fd-ui-dialog__footer button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: half, mealType: 'DINNER' });
    });

    it('stops at a quarter serving and omits the reset action outside smart search', () => {
        const { host, click, close } = openDialog({ recipe, remaining: null, portions: half, mealType: 'DINNER' });
        click('.step button', 0);
        expect(host.querySelector<HTMLButtonElement>('.step button')?.disabled).toBe(true);
        expect(host.querySelector('.step strong')?.textContent).toBe('¼');
        expect(host.querySelector('.reset:not([hidden])')).toBeNull();
        click('[fdUiDialogFooter] button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: quarter, mealType: 'DINNER' });
    });

    it('starts at the suggested half portion and omits the comparison when goals are unavailable', () => {
        const { host, close, click } = openDialog({ recipe, remaining: null, portions: half, mealType: 'SNACK' });
        expect(host.querySelector('.balance')).toBeNull();
        click('.step button', 1);
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('75 GENERAL.UNITS.KCAL');
        click('[fdUiDialogFooter] button', 0);
        expect(close).toHaveBeenCalledExactlyOnceWith();
    });

    it('prevents logging a recipe with unknown nutrition instead of showing a zero-calorie serving', () => {
        const { host, close, click } = openDialog({
            recipe: { ...recipe, totalCalories: null },
            remaining: null,
            portions: 1,
            mealType: 'LUNCH',
        });
        expect(host.textContent).toContain('PUBLIC_RECIPES.PORTION.UNAVAILABLE');
        expect(host.querySelector('.nutrition')).toBeNull();
        click('[fdUiDialogFooter] button', 1);
        expect(close).not.toHaveBeenCalled();
    });

    it('does not label a floating point difference as an excess of zero grams', () => {
        const remaining = { calories: 100, protein: 5, fat: 2.5, carbs: 9.999999 };
        const { host } = openDialog({ recipe, remaining, portions: 1, mealType: 'LUNCH' });
        expect(host.querySelector('.macros .over')).toBeNull();
        expect(host.querySelector('.macros')?.textContent).toContain('0 GENERAL.UNITS.G');
    });
});

describe('Catalog portion suggestions', () => {
    const remaining = { calories: 150, protein: 6, fat: 4, carbs: 15 };
    const suggested: CatalogPortionData = {
        recipe: {
            ...recipe,
            recommendedPortions: oneAndQuarter,
            portionReason: 'protein',
            alternatePortions: half,
            alternateReason: 'snack',
        },
        remaining,
        portions: oneAndQuarter,
        mealType: 'DINNER',
    };

    it('switches between meal and snack suggestions in both directions, including their reason and impact', () => {
        const { host, close, click, selectMeal } = openDialog(suggested);
        expect(host.querySelector('.step strong')?.textContent).toBe('1¼');
        expect(host.textContent).toContain('PUBLIC_RECIPES.PORTION.REASON.PROTEIN');
        expect(host.querySelector('.energy strong')?.textContent).toContain('25 GENERAL.UNITS.KCAL');
        selectMeal('SNACK');
        expect(host.querySelector('.step strong')?.textContent).toBe('½');
        expect(host.textContent).toContain('PUBLIC_RECIPES.PORTION.REASON.SNACK');
        expect(host.querySelector('.energy strong')?.textContent).toContain('100 GENERAL.UNITS.KCAL');
        selectMeal('LUNCH');
        expect(host.querySelector('.step strong')?.textContent).toBe('1¼');
        click('[fdUiDialogFooter] button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: oneAndQuarter, mealType: 'LUNCH' });
    });

    it('keeps a manual edit after changing meal type until the current suggestion is explicitly restored', () => {
        const { host, click, selectMeal } = openDialog(suggested);
        click('.step button', 0);
        selectMeal('SNACK');
        expect(host.querySelector('.step strong')?.textContent).toBe('1');
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('100 GENERAL.UNITS.KCAL');
        expect(host.textContent).not.toContain('PUBLIC_RECIPES.PORTION.REASON.SNACK');
        click('.reset:not([hidden]) button', 0);
        expect(host.querySelector('.step strong')?.textContent).toBe('½');
        expect(host.textContent).toContain('PUBLIC_RECIPES.PORTION.REASON.SNACK');
        expect(host.querySelector('.reset:not([hidden])')).toBeNull();
        selectMeal('OTHER');
        expect(host.querySelector('.step strong')?.textContent).toBe('1¼');
    });

    it('uses the alternate for a main meal when the card was matched for a snack', () => {
        const { host, selectMeal, click, close } = openDialog({
            ...suggested,
            recipe: {
                ...recipe,
                recommendedPortions: half,
                portionReason: 'snack',
                alternatePortions: threeQuarters,
                alternateReason: 'macros',
            },
            portions: half,
            mealType: 'SNACK',
        });
        selectMeal('BREAKFAST');
        expect(host.textContent).toContain('PUBLIC_RECIPES.PORTION.REASON.MACROS');
        expect(host.querySelector('.step strong')?.textContent).toBe('¾');
        click('[fdUiDialogFooter] button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: threeQuarters, mealType: 'BREAKFAST' });
    });

    it('keeps a usable amount without claiming a match when no snack portion fits', () => {
        const { host, selectMeal, click, close } = openDialog({ ...suggested, recipe: { ...suggested.recipe, alternatePortions: null } });
        selectMeal('SNACK');
        expect(host.textContent).toContain('PUBLIC_RECIPES.PORTION.NO_MATCH');
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('125 GENERAL.UNITS.KCAL');
        click('.step button', 0);
        expect(host.querySelector('.reset:not([hidden])')).toBeNull();
        click('[fdUiDialogFooter] button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: 1, mealType: 'SNACK' });
    });
});
