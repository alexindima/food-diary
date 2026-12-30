import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { form, required } from '@angular/forms/signals';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, type Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ImageGalleryEditorComponent } from '../../../../../components/shared/image-gallery-editor/image-gallery-editor';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import type { RecipeFormValues } from '../recipe-manage-lib/recipe-manage.types';
import { createRecipeFormValue } from '../recipe-manage-lib/recipe-manage-form.mapper';
import { RecipeBasicInfoComponent } from './recipe-basic-info';

describe('RecipeBasicInfoComponent', () => {
    it('counts the current photos and offers a single add slot until the five-photo limit', async () => {
        const { fixture, formModel } = setupComponent();
        const translations = TestBed.inject(TranslateService);
        translations.setTranslation('en', { RECIPE_MANAGE: { EDITOR: { PHOTO_COUNT: 'Photos · {{count}} of {{max}}' } } });
        await firstValueFrom(translations.use('en'));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const count = (): string | undefined => host.querySelector('.photo-count')?.textContent.trim();
        const gallery = fixture.debugElement.query(By.directive(ImageGalleryEditorComponent)).injector.get(ImageGalleryEditorComponent);
        expect(count()).toBe('Photos · 0 of 5');
        expect(host.querySelector('.recognition-photos--strip input[type="file"][multiple]')).toBeInstanceOf(HTMLInputElement);
        const photos = Array.from({ length: 5 }, (_, index) => imageSelection(`/${index}.jpg`, `photo-${index}`));
        gallery.photos.set(photos);
        fixture.detectChanges();
        expect(count()).toBe('Photos · 5 of 5');
        expect(host.querySelectorAll('.recognition-photos__preview')).toHaveLength(photos.length);
        expect(host.querySelector('.recognition-photos__empty, input[type="file"]')).toBeNull();
        gallery.photos.set(photos.slice(1));
        fixture.detectChanges();
        expect(count()).toBe('Photos · 4 of 5');
        expect(formModel().imageUrl).toEqual(photos[1]);
        expect(host.querySelectorAll('.recognition-photos__empty')).toHaveLength(1);
    });

    it('keeps the cover and photo order in sync when photos are added, reordered and removed', () => {
        const { fixture, formModel } = setupComponent();
        const gallery = fixture.debugElement.query(By.directive(ImageGalleryEditorComponent))
            .componentInstance as ImageGalleryEditorComponent;
        const first = imageSelection('/first.jpg', 'first');
        const second = imageSelection('/second.jpg', 'second');
        gallery.photos.set([first, second]);
        fixture.detectChanges();
        expect(formModel().imageUrl).toEqual(first);
        gallery.cover.set(second);
        fixture.detectChanges();
        expect(formModel().images).toEqual([second, first]);
        expect(formModel().imageUrl).toEqual(second);
        gallery.cover.set(null);
        expect(formModel().images).toEqual([second, first]);
        gallery.photos.set([]);
        fixture.detectChanges();
        expect(formModel().images).toEqual([]);
        expect(formModel().imageUrl).toBeNull();
    });
});

describe('RecipeBasicInfoComponent photo edit state', () => {
    it('marks the provided form dirty when a photo is added', () => {
        const { fixture, recipeForm } = setupComponent();
        const gallery = fixture.debugElement.query(By.directive(ImageGalleryEditorComponent))
            .componentInstance as ImageGalleryEditorComponent;
        expect(recipeForm().dirty()).toBe(false);

        gallery.photos.set([imageSelection('/first.jpg', 'first')]);
        fixture.detectChanges();

        expect(recipeForm().dirty()).toBe(true);
    });

    it('marks the provided form dirty when the cover changes', () => {
        const { fixture, formModel, recipeForm } = setupComponent();
        const first = imageSelection('/first.jpg', 'first');
        const second = imageSelection('/second.jpg', 'second');
        formModel.update(value => ({ ...value, images: [first, second], imageUrl: first }));
        fixture.detectChanges();
        expect(recipeForm().dirty()).toBe(false);
        const gallery = fixture.debugElement.query(By.directive(ImageGalleryEditorComponent))
            .componentInstance as ImageGalleryEditorComponent;

        gallery.cover.set(second);
        fixture.detectChanges();

        expect(formModel().imageUrl).toEqual(second);
        expect(recipeForm().dirty()).toBe(true);
    });

    it('materializes an equivalent legacy cover without making the form dirty or touched', () => {
        const { fixture, formModel, recipeForm } = setupComponent();
        const legacyCover = imageSelection(null, 'legacy-recipe-cover');
        formModel.update(value => ({ ...value, imageUrl: legacyCover }));
        fixture.detectChanges();
        const gallery = fixture.debugElement.query(By.directive(ImageGalleryEditorComponent)).injector.get(ImageGalleryEditorComponent);
        expect(gallery.photos()).toEqual([legacyCover]);
        expect(formModel().images).toBeUndefined();
        const equivalent = [imageSelection(null, 'legacy-recipe-cover')];

        gallery.photos.set(equivalent);
        fixture.detectChanges();

        expect(formModel().images).toBe(equivalent);
        expect(formModel().imageUrl).toBe(equivalent[0]);
        expect({ dirty: recipeForm().dirty(), touched: recipeForm().touched() }).toEqual({ dirty: false, touched: false });
    });
});

describe('RecipeBasicInfoComponent fields', () => {
    it('resolves field errors from provided form group', () => {
        const { component, recipeForm, fixture } = setupComponent();
        recipeForm.name().value.set('');
        recipeForm.name().markAsTouched();
        fixture.detectChanges();

        expect(component['fieldErrors']().name).toBe('FORM_ERRORS.REQUIRED');
    });
});

function setupComponent(): {
    component: RecipeBasicInfoComponent;
    fixture: ComponentFixture<RecipeBasicInfoComponent>;
    formModel: ReturnType<typeof signal<RecipeFormValues>>;
    recipeForm: ReturnType<typeof form<RecipeFormValues>>;
} {
    TestBed.configureTestingModule({
        imports: [RecipeBasicInfoComponent],
        providers: [
            provideTranslateTesting(),
            provideRouter([]),
            { provide: ImageUploadFacade, useValue: { getOwnerPreview: (): Observable<string> => of('data:image/webp;base64,UklGRg==') } },
        ],
    });

    const fixture = TestBed.createComponent(RecipeBasicInfoComponent);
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
