import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, type Observable, of } from 'rxjs';
import { describe, expect, it, type Mock, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import { type ImageSelection, imageSelection } from '../../../../../shared/models/image-upload.data';
import { RecipeStepCardComponent, type RecipeStepCardState } from './recipe-step-card';

function stepFixture(overrides: Partial<RecipeStepCardState> = {}): ComponentFixture<RecipeStepCardComponent> {
    TestBed.configureTestingModule({
        imports: [RecipeStepCardComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting({ fallbackLang: 'en' }),
            {
                provide: ImageUploadFacade,
                useValue: { getOwnerPreview: (assetId: string): Observable<string> => of(stepPhotoPreview(assetId)) },
            },
        ],
    });
    const fixture = TestBed.createComponent(RecipeStepCardComponent);
    const initial: RecipeStepCardState = {
        title: { value: 'Prepare rice', error: null },
        imageUrl: { value: null, error: null },
        description: { value: '', error: null },
        ingredients: [],
        ...overrides,
    };
    fixture.componentRef.setInput('step', initial);
    fixture.componentRef.setInput('stepIndex', 0);
    fixture.componentRef.setInput('isExpanded', true);
    fixture.componentRef.setInput('dragDisabled', false);
    fixture.detectChanges();
    return fixture;
}

function stepPhotoPreview(assetId: string): string {
    return `data:image/png;base64,${btoa(assetId)}`;
}

function element<T extends HTMLElement>(root: ParentNode, selector: string, type: abstract new () => T): T {
    const found = root.querySelector(selector);
    if (!(found instanceof type)) {
        throw new Error(`Expected recipe step element ${selector}`);
    }
    return found;
}

function typeText(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function openTitleEditor(fixture: ComponentFixture<RecipeStepCardComponent>, root: HTMLElement): HTMLInputElement {
    element(root, 'button[aria-label="RECIPE_MANAGE.STEP_ACTIONS"]', HTMLButtonElement).click();
    fixture.detectChanges();
    const rename = [...document.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].find(
        button => button.textContent.trim() === 'RECIPE_MANAGE.EDIT_STEP_TITLE',
    );
    if (rename === undefined) {
        throw new Error('Expected the rendered step rename action');
    }
    rename.click();
    fixture.detectChanges();
    return element(root, '.recipe-step-card__title-input input', HTMLInputElement);
}

it('edits a title from the menu, trims it on blur, and restores the numbered fallback after clearing', async () => {
    const fixture = stepFixture();
    const root = fixture.nativeElement as HTMLElement;
    const step = fixture.componentInstance;
    const titles = vi.fn<(value: string | null) => void>();
    step.stepTitleChange.subscribe(value => {
        titles(value);
        fixture.componentRef.setInput('step', { ...step.step(), title: { value, error: null } });
    });

    const editor = openTitleEditor(fixture, root);
    await fixture.whenStable();
    expect(document.activeElement).toBe(editor);
    typeText(editor, '  Simmer the rice  ');
    expect(titles).toHaveBeenLastCalledWith('  Simmer the rice  ');
    editor.blur();
    fixture.detectChanges();
    expect(titles).toHaveBeenLastCalledWith('Simmer the rice');
    expect(element(root, '.recipe-step-card__title', HTMLElement).textContent.trim()).toBe('Simmer the rice');

    const clearing = openTitleEditor(fixture, root);
    await fixture.whenStable();
    typeText(clearing, '');
    expect(titles).toHaveBeenLastCalledWith('');
    clearing.blur();
    fixture.detectChanges();
    expect(titles).toHaveBeenLastCalledWith(null);
    expect(element(root, '.recipe-step-card__title', HTMLElement).textContent.trim()).toBe('RECIPE_MANAGE.STEP_TITLE');
});

it('preserves the description and assigned ingredient when collapsing and reopening a step', () => {
    const fixture = stepFixture();
    const root = fixture.nativeElement as HTMLElement;
    const step = fixture.componentInstance;
    const rice = { key: {}, label: 'Rice', stepIndex: 0, ingredientIndex: 0 };
    const salt = { key: {}, label: 'Salt', stepIndex: 1, ingredientIndex: 0 };
    fixture.componentRef.setInput('choices', [rice, salt]);
    fixture.detectChanges();
    step.stepDescriptionChange.subscribe(value => {
        fixture.componentRef.setInput('step', { ...step.step(), description: { value, error: null } });
    });
    step.toggleExpanded.subscribe(() => {
        fixture.componentRef.setInput('isExpanded', !step.isExpanded());
    });

    typeText(element(root, '.recipe-step-card__description textarea', HTMLTextAreaElement), '  Stir gently.  ');
    const toggle = element(root, 'button[aria-label="RECIPE_MANAGE.TOGGLE_STEP"]', HTMLButtonElement);
    toggle.click();
    fixture.detectChanges();
    expect(element(root, '.recipe-step-card__summary-description', HTMLElement).textContent.trim()).toBe('Stir gently.');
    expect(element(root, '.step-tag:not([hidden])', HTMLElement).textContent.trim()).toBe('Rice');
    expect(root.querySelector('.recipe-step-card__tags button')).toBeNull();
    toggle.click();
    fixture.detectChanges();
    expect(element(root, '.recipe-step-card__description textarea', HTMLTextAreaElement).value).toBe('  Stir gently.  ');
    expect(element(root, '.step-tag:not([hidden])', HTMLElement).textContent.trim()).toBe('Rice');
    expect(element(root, '.recipe-step-card__tags button', HTMLButtonElement).textContent).toContain('Salt');
});

it('updates the empty description of the same collapsed step when the language changes', async () => {
    const fixture = stepFixture();
    const root = fixture.nativeElement as HTMLElement;
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { RECIPE_MANAGE: { STEP_NO_DESCRIPTION: 'No instructions yet' } });
    translate.setTranslation('ru', { RECIPE_MANAGE: { STEP_NO_DESCRIPTION: 'Описание пока отсутствует' } });
    await firstValueFrom(translate.use('en'));
    fixture.componentRef.setInput('isExpanded', false);
    fixture.detectChanges();
    const summary = element(root, '.recipe-step-card__summary-description', HTMLElement);
    expect(summary.textContent.trim()).toBe('No instructions yet');

    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();
    expect(summary.textContent.trim()).toBe('Описание пока отсутствует');
});

describe('Recipe step photo actions', () => {
    it('counts an existing asset without a URL and preserves its preview when a new photo is added', async () => {
        const legacy = imageSelection(null, 'original-asset');
        const added = imageSelection('/second.jpg', 'second-asset');
        const fixture = stepFixture({ imageUrl: { value: legacy, error: null } });
        const root = fixture.nativeElement as HTMLElement;
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('ru', { RECIPE_MANAGE: { EDITOR: { PHOTO_COUNT: 'Фото · {{count}} из {{max}}' } } });
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        const count = (): string => element(root, '.photo-count', HTMLElement).textContent.trim();
        expect(count()).toBe('Фото · 1 из 5');
        expect(visibleStepPhotoUrls(root)).toEqual([stepPhotoPreview('original-asset')]);
        expect(root.querySelectorAll('.recognition-photos--strip .recognition-photos__empty')).toHaveLength(1);
        fixture.componentRef.setInput('step', { ...fixture.componentInstance.step(), images: [legacy, added] });
        fixture.detectChanges();
        expect(count()).toBe('Фото · 2 из 5');
        expect(visibleStepPhotoUrls(root)).toEqual([stepPhotoPreview('original-asset'), stepPhotoPreview('second-asset')]);
        fixture.componentRef.setInput('isExpanded', false);
        fixture.detectChanges();
        expect(count()).toBe('Фото · 2 из 5');
        expect(root.querySelector('fd-image-gallery-editor')).toBeNull();
    });

    it('removes a URL-only photo from a legacy step and leaves its empty gallery editable', () => {
        const legacy = imageSelection('https://example.test/legacy.jpg', null);
        const fixture = stepFixture({ imageUrl: { value: legacy, error: null } });
        const root = fixture.nativeElement as HTMLElement;
        const changed = bindGalleryPhotos(fixture);
        expect(visibleStepPhotoUrls(root)).toEqual([legacy.url]);

        chooseStepPhotoAction(fixture, root, 0, 'IMAGE_UPLOAD_FIELD.REMOVE');

        expect(changed).toHaveBeenCalledExactlyOnceWith([]);
        expect(visibleStepPhotoUrls(root)).toEqual([]);
        expect(root.querySelector('fd-image-upload-field input[type="file"]')).not.toBeNull();
    });

    it('promotes a selected photo to cover and keeps the original when the new cover is removed', () => {
        const originalId = 'start-image';
        const alternateId = 'final-image';
        const original = imageSelection('https://example.test/start.jpg', originalId);
        const alternate = imageSelection('https://example.test/final.jpg', alternateId);
        const fixture = stepFixture({ images: [original, alternate], imageUrl: { value: original, error: null } });
        const root = fixture.nativeElement as HTMLElement;
        const changed = bindGalleryPhotos(fixture);
        expect(visibleStepPhotoUrls(root)).toEqual([stepPhotoPreview(originalId), stepPhotoPreview(alternateId)]);

        chooseStepPhotoAction(fixture, root, 1, 'PRODUCT_AI_DIALOG.CHOOSE_COVER');
        expect(changed).toHaveBeenCalledExactlyOnceWith([alternate, original]);
        expect(visibleStepPhotoUrls(root)).toEqual([stepPhotoPreview(alternateId), stepPhotoPreview(originalId)]);

        chooseStepPhotoAction(fixture, root, 0, 'IMAGE_UPLOAD_FIELD.REMOVE');
        expect(changed).toHaveBeenLastCalledWith([original]);
        expect(visibleStepPhotoUrls(root)).toEqual([stepPhotoPreview(originalId)]);
    });
});

describe('Recipe step native field choices', () => {
    it('keeps the default numbered title when an unnamed step is opened and left untouched', async () => {
        const fixture = stepFixture({ title: { value: null, error: null } });
        const root = fixture.nativeElement as HTMLElement;
        const changed = vi.fn();
        fixture.componentInstance.stepTitleChange.subscribe(changed);
        const title = openTitleEditor(fixture, root);
        await fixture.whenStable();
        expect(document.activeElement).toBe(title);
        expect(title.value).toBe('');

        title.blur();
        fixture.detectChanges();

        expect(changed).toHaveBeenCalledExactlyOnceWith(null);
        expect(root.querySelector('.recipe-step-card__title-input')).toBeNull();
        expect(element(root, '.recipe-step-card__title', HTMLElement).textContent.trim()).toBe('RECIPE_MANAGE.STEP_TITLE');
    });
});

function bindGalleryPhotos(fixture: ComponentFixture<RecipeStepCardComponent>): Mock<(photos: ImageSelection[]) => void> {
    const step = fixture.componentInstance;
    const changed = vi.fn<(photos: ImageSelection[]) => void>();
    step.stepPhotosChange.subscribe(photos => {
        changed(photos);
        fixture.componentRef.setInput('step', {
            ...step.step(),
            images: photos,
            imageUrl: { value: photos[0] ?? null, error: null },
        });
    });
    return changed;
}

function visibleStepPhotoUrls(root: HTMLElement): Array<string | null> {
    return [...root.querySelectorAll('.recognition-photos__preview img')].map(image => image.getAttribute('src'));
}

function chooseStepPhotoAction(fixture: ComponentFixture<RecipeStepCardComponent>, root: HTMLElement, index: number, label: string): void {
    const trigger = [...root.querySelectorAll<HTMLButtonElement>('.recognition-photos__preview button')].at(index);
    if (trigger === undefined) {
        throw new Error('Expected a rendered step photo action button');
    }
    trigger.click();
    fixture.detectChanges();
    const action = [...document.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]')].find(
        button => button.textContent.trim() === label,
    );
    if (action === undefined) {
        throw new Error(`Expected the native step photo menu action: ${label}`);
    }
    action.click();
    fixture.detectChanges();
}
