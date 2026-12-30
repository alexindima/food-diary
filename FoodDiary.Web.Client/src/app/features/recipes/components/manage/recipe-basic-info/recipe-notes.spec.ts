import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, required } from '@angular/forms/signals';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { RecipeVisibility } from '../../../../../shared/models/recipe.data';
import type { RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeFormValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import { RecipeNotesComponent } from './recipe-notes';

describe('RecipeNotesComponent', () => {
    it('keeps the selected visibility and summary label in sync when switching language', () => {
        const { fixture, recipeForm } = setupComponent();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { RECIPE_VISIBILITY: { Private: 'Private', Public: 'Public' } });
        translate.setTranslation('ru', { RECIPE_VISIBILITY: { Private: 'Личный', Public: 'Публичный' } });
        translate.use('en');
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const summary = host.querySelector('.recipe-basic-info__additional summary');
        const status = host.querySelector('.access');
        const label = [...host.querySelectorAll('label')].find(element => element.textContent.includes('RECIPE_MANAGE.VISIBILITY'));
        const trigger = label?.control;
        if (!(summary instanceof HTMLElement) || !(trigger instanceof HTMLButtonElement)) {
            throw new Error('Expected the recipe visibility summary and control');
        }
        expect(status?.textContent).toContain('Private');
        summary.click();
        trigger.click();
        fixture.detectChanges();
        const options = document.querySelectorAll<HTMLButtonElement>('[role="listbox"][aria-label="RECIPE_MANAGE.VISIBILITY"] button');
        const publicOption = [...options].find(option => option.textContent.trim() === 'Public');
        if (publicOption === undefined) {
            throw new Error('Expected the public recipe visibility option');
        }
        publicOption.click();
        fixture.detectChanges();
        expect(recipeForm.visibility().value()).toBe(RecipeVisibility.Public);
        expect(status?.textContent).toContain('Public');

        translate.use('ru');
        fixture.detectChanges();
        expect(status?.textContent).toContain('Публичный');
        expect(trigger.textContent).toContain('Публичный');
    });
    it('builds visibility options inside the component', () => {
        const { component } = setupComponent();

        expect(component['visibilitySelectOptions']()).toEqual([
            { value: RecipeVisibility.Private, label: 'RECIPE_VISIBILITY.Private' },
            { value: RecipeVisibility.Public, label: 'RECIPE_VISIBILITY.Public' },
        ]);
    });
});

function setupComponent(): {
    component: RecipeNotesComponent;
    fixture: ComponentFixture<RecipeNotesComponent>;
    formModel: ReturnType<typeof signal<RecipeFormValues>>;
    recipeForm: ReturnType<typeof form<RecipeFormValues>>;
} {
    TestBed.configureTestingModule({
        imports: [RecipeNotesComponent],
        providers: [provideTranslateTesting(), provideRouter([])],
    });

    const fixture = TestBed.createComponent(RecipeNotesComponent);
    const formModel = signal(createRecipeFormValue());
    const recipeForm = TestBed.runInInjectionContext(() =>
        form(formModel, path => {
            required(path.name);
        }),
    );
    fixture.componentRef.setInput('form', recipeForm);
    fixture.detectChanges();

    return { component: fixture.componentInstance, fixture, formModel, recipeForm };
}
