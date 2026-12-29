import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { publicRecipeFixture } from '../../lib/public-recipe.test-helper';
import { CatalogPortionComponent, type CatalogPortionData } from './catalog-portion';

const half = 0.5;
const recipe = { ...publicRecipeFixture(), missingIngredientCount: 0 };

function openDialog(data: CatalogPortionData): { host: HTMLElement; close: Mock; click: (selector: string, index: number) => void } {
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
    return {
        host,
        close,
        click(selector, index): void {
            requiredItem(host.querySelectorAll<HTMLButtonElement>(selector), index).click();
            fixture.detectChanges();
        },
    };
}

describe('CatalogPortionComponent', () => {
    it('previews the portion and returns the selected meal type and amount', () => {
        const remaining = { calories: 80, protein: 6, fat: 3, carbs: 4 };
        const { host, close, click } = openDialog({ recipe, remaining, portions: 1, mealType: 'BREAKFAST' });
        expect(host.querySelector('fd-ui-select')?.textContent).toContain('MEAL_TYPES.BREAKFAST');
        click('fd-ui-select button', 0);
        const dinner = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(option =>
            option.textContent.includes('MEAL_TYPES.DINNER'),
        );
        expect(dinner).toBeDefined();
        dinner?.click();
        expect(host.querySelector('.energy.over strong')?.textContent).toContain('20 GENERAL.UNITS.KCAL');
        expect(host.querySelector('.macros .over strong')?.textContent).toContain('6 GENERAL.UNITS.G');
        click('.step button', 0);
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('50 GENERAL.UNITS.KCAL');
        expect(host.querySelector('.energy strong')?.textContent).toContain('30 GENERAL.UNITS.KCAL');
        expect(host.querySelector('.macros .over strong')?.textContent).toContain('1 GENERAL.UNITS.G');
        expect(host.querySelector<HTMLButtonElement>('.step button')?.disabled).toBe(true);
        click('[fdUiDialogFooter] button', 1);
        expect(close).toHaveBeenCalledExactlyOnceWith({ portions: half, mealType: 'DINNER' });
    });

    it('starts at the suggested half portion and omits the comparison when goals are unavailable', () => {
        const { host, close, click } = openDialog({ recipe, remaining: null, portions: half, mealType: 'SNACK' });
        expect(host.querySelector('.balance')).toBeNull();
        click('.step button', 1);
        expect(host.querySelector('.nutrition strong')?.textContent).toContain('100 GENERAL.UNITS.KCAL');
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
