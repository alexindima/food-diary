import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { RecipeEditorStubComponent } from '../../../../../../testing/recipe-manage-stub';
import { AuthService } from '../../../../../services/auth.service';
import { RecipeVisibility } from '../../../../../shared/models/recipe.data';
import { utcInstant } from '../../../../../shared/models/semantics/date-value';
import { entityId } from '../../../../../shared/models/semantics/entity-id';
import { RecipeManageComponent } from '../../../components/manage/recipe-manage/recipe-manage';
import { RecipeSuggestion } from '../../../contracts/recipe-suggestion';
import { RecipeAddComponent } from './recipe-add';

describe('RecipeAddComponent', () => {
    it('removes the transient recipe draft when the owner changes', () => {
        const { fixture, owner, info } = setupSuggestion();
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(RecipeEditorStubComponent)).injector.get(RecipeEditorStubComponent);
        expect(editor.suggestion()).toBe(info);
        expect(editor.draft()).toBeNull();
        owner.set('other-owner');
        fixture.detectChanges();
        expect(fixture.debugElement.query(By.directive(RecipeEditorStubComponent))).toBeNull();
    });

    it('keeps the resolved copy independent of a suggestion and its save key', () => {
        const { fixture } = setupSuggestion();
        const draft = {
            id: entityId<'recipe'>('source'),
            name: 'Copied recipe',
            servings: 2,
            visibility: RecipeVisibility.Private,
            usageCount: 0,
            createdAt: utcInstant('2026-01-01T00:00:00Z'),
            isOwnedByCurrentUser: true,
            isNutritionAutoCalculated: true,
            steps: [],
        };
        fixture.componentRef.setInput('draft', draft);
        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(RecipeEditorStubComponent)).injector.get(RecipeEditorStubComponent);
        expect(editor.draft()).toBe(draft);
        expect(editor.recipe()).toBeNull();
        expect(editor.suggestion()).toBeNull();
    });

    it('opens an empty editor and respects a blocked departure', async () => {
        TestBed.configureTestingModule({
            imports: [RecipeAddComponent],
        });
        TestBed.overrideComponent(RecipeAddComponent, {
            remove: { imports: [RecipeManageComponent] },
            add: { imports: [RecipeEditorStubComponent] },
        });

        const fixture = TestBed.createComponent(RecipeAddComponent);

        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(RecipeEditorStubComponent)).injector.get(RecipeManageComponent);
        const canLeave = vi.spyOn(editor, 'canLeaveAsync');
        expect(editor.recipe()).toBeNull();
        await expect(fixture.componentInstance.canLeaveAsync()).resolves.toBe(false);
        expect(canLeave).toHaveBeenCalledOnce();
    });
});

function setupSuggestion(): { fixture: ComponentFixture<RecipeAddComponent>; owner: WritableSignal<string>; info: RecipeSuggestion } {
    const owner = signal('owner');
    const info = new RecipeSuggestion('owner', 'action', {
        name: 'Soup',
        description: null,
        servings: 2,
        ingredients: [],
        steps: [],
        prepMinutes: null,
        cookMinutes: null,
        sourceUrl: null,
        nutrition: null,
        authorNutrition: null,
    });
    TestBed.configureTestingModule({
        providers: [
            { provide: Router, useValue: { currentNavigation: signal({ extras: { info } }) } },
            { provide: AuthService, useValue: { getUserId: owner } },
        ],
    });
    TestBed.overrideComponent(RecipeAddComponent, {
        remove: { imports: [RecipeManageComponent] },
        add: { imports: [RecipeEditorStubComponent] },
    });
    const fixture = TestBed.createComponent(RecipeAddComponent);
    return { fixture, owner, info };
}
