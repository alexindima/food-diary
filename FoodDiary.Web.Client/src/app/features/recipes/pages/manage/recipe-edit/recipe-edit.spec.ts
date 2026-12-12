import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import { RecipeEditorStubComponent } from '../../../../../../testing/recipe-manage-stub';
import { RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { RecipeManageComponent } from '../../../components/manage/recipe-manage/recipe-manage';
import { RecipeEditComponent } from './recipe-edit';

describe('RecipeEditComponent', () => {
    it('passes the resolved recipe to the editor and respects a blocked departure', async () => {
        TestBed.configureTestingModule({
            imports: [RecipeEditComponent],
        });
        TestBed.overrideComponent(RecipeEditComponent, {
            remove: { imports: [RecipeManageComponent] },
            add: { imports: [RecipeEditorStubComponent] },
        });

        const fixture = TestBed.createComponent(RecipeEditComponent);
        const recipe = {
            id: entityId<'recipe'>('recipe-1'),
            name: 'Recipe',
            servings: 2,
            visibility: RecipeVisibility.Private,
            usageCount: 0,
            createdAt: utcInstant('2026-01-01T00:00:00Z'),
            isOwnedByCurrentUser: true,
            isNutritionAutoCalculated: true,
            steps: [],
        };
        fixture.componentRef.setInput('recipe', recipe);
        fixture.detectChanges();

        const editor = fixture.debugElement.query(By.directive(RecipeEditorStubComponent)).injector.get(RecipeManageComponent);
        const canLeave = vi.spyOn(editor, 'canLeaveAsync');
        expect(editor.recipe()).toBe(recipe);
        await expect(fixture.componentInstance.canLeaveAsync()).resolves.toBe(false);
        expect(canLeave).toHaveBeenCalledOnce();
    });
});
