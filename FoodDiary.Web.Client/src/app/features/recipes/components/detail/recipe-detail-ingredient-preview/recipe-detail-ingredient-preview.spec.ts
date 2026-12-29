import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { IngredientPreviewItem } from '../recipe-detail-lib/recipe-detail.types';
import { RecipeDetailIngredientPreviewComponent } from './recipe-detail-ingredient-preview';

describe('RecipeDetailIngredientPreviewComponent', () => {
    it('renders ingredient preview rows with amounts and units', async () => {
        const fixture = await setupComponentAsync([
            { name: 'flour (GF)', amount: 200, unitKey: 'GENERAL.UNITS.G' },
            { name: 'закваска', amount: 1, unitKey: null },
        ]);

        const text = getTextContent(fixture);

        expect(text).toContain('Flour (GF)');
        expect(text).toContain('200');
        expect(text).toContain('GENERAL.UNITS.G');
        expect(text).toContain('Закваска');
        expect(requiredItem(fixture.componentInstance.ingredients(), 0).name).toBe('flour (GF)');
    });

    it('shows the entire shopping selection and toggles only the requested ingredient', async () => {
        const count = 7;
        const fixture = await setupComponentAsync(
            Array.from({ length: count }, (_, index) => ({ name: `Ingredient ${index}`, amount: 1, unitKey: null })),
        );
        const element = fixture.nativeElement as HTMLElement;
        const boxes = element.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
        expect(boxes).toHaveLength(count);
        const last = requiredItem(boxes, count - 1);
        last.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.atHome()).toEqual(new Set([count - 1]));
        last.click();
        fixture.detectChanges();
        expect(fixture.componentInstance.atHome().size).toBe(0);
    });

    it('shows an empty state when the ingredient list is empty', async () => {
        const fixture = await setupComponentAsync([]);

        expect(getTextContent(fixture)).toContain('RECIPE_DETAIL.NO_INGREDIENTS');
    });
});

async function setupComponentAsync(
    ingredients: readonly IngredientPreviewItem[],
): Promise<ComponentFixture<RecipeDetailIngredientPreviewComponent>> {
    await TestBed.configureTestingModule({
        imports: [RecipeDetailIngredientPreviewComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(RecipeDetailIngredientPreviewComponent);
    fixture.componentRef.setInput('ingredients', ingredients);
    fixture.detectChanges();

    return fixture;
}

function getTextContent(fixture: ComponentFixture<RecipeDetailIngredientPreviewComponent>): string {
    return (fixture.nativeElement as HTMLElement).textContent;
}
