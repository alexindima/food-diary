import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import type { AiPhotoAnnotation } from '../ai-photo-result-lib/ai-photo-result.types';
import { AiPhotoPreviewComponent } from './ai-photo-preview';

const SIX_PRODUCTS = 6;
const CENTER_STEP = 8;
const IMAGE_LONG_SIDE = 1536;
const IMAGE_SHORT_SIDE = 1024;
const IMAGE_DIMENSIONS: Array<[number, number]> = [
    [IMAGE_LONG_SIDE, IMAGE_SHORT_SIDE],
    [IMAGE_SHORT_SIDE, IMAGE_LONG_SIDE],
    [IMAGE_SHORT_SIDE, IMAGE_SHORT_SIDE],
];

function createAnnotations(count: number): AiPhotoAnnotation[] {
    return Array.from({ length: count }, (_, index) => ({
        id: `food-${index}`,
        name: `Food ${index + 1}`,
        amountLabel: '100 g',
        number: index + 1,
        centerX: (index + 1) * CENTER_STEP,
        centerY: 50,
        calories: 100,
        protein: 10,
        fat: 5,
        carbs: 15,
    }));
}

async function setupAiPhotoPreviewAsync(): Promise<ComponentFixture<AiPhotoPreviewComponent>> {
    await TestBed.configureTestingModule({
        imports: [AiPhotoPreviewComponent],
        providers: [provideTranslateTesting()],
    }).compileComponents();

    return createAiPhotoPreview();
}

function createAiPhotoPreview(): ComponentFixture<AiPhotoPreviewComponent> {
    const fixture = TestBed.createComponent(AiPhotoPreviewComponent);
    fixture.componentRef.setInput('imageUrl', null);
    fixture.componentRef.setInput('sourceText', 'eggs');
    fixture.componentRef.setInput('sourceTextLabelKey', 'AI_INPUT_BAR.TEXT_PREVIEW_LABEL');
    fixture.componentRef.setInput('isAnalyzing', false);
    fixture.componentRef.setInput('isNutritionLoading', false);
    return fixture;
}

describe('AiPhotoPreviewComponent pins', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('selects by id without ResizeObserver and displays only the active caption', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const fixture = await setupAiPhotoPreviewAsync();
        const select = vi.fn<(id: string) => void>();
        fixture.componentInstance.annotationSelected.subscribe(select);
        fixture.componentRef.setInput('imageUrl', 'blob:preview');
        fixture.componentRef.setInput('annotations', createAnnotations(SIX_PRODUCTS));
        fixture.componentRef.setInput('activeAnnotationId', 'food-1');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('.ai-photo-result__annotation-marker')).toHaveLength(SIX_PRODUCTS);
        expect(host.querySelector('[aria-pressed=true]')?.textContent).toContain('2');
        expect(host.querySelector('.ai-photo-result__caption')?.textContent).toContain('Food 2');
        host.querySelector<HTMLButtonElement>('[aria-label="Food 1"]')?.click();
        expect(select).toHaveBeenCalledWith('food-0');
        fixture.componentRef.setInput('annotationsVisible', false);
        fixture.detectChanges();
        expect(host.querySelector('.ai-photo-result__annotations')).toBeNull();
    });
    it('keeps the last decoded aspect ratio when a replacement preview has no height', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'blob:first-preview');
        fixture.componentRef.setInput('annotations', createAnnotations(1));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const image = host.querySelector('.ai-photo-result__preview');
        if (!(image instanceof HTMLImageElement)) {
            throw new Error('Expected a photo preview');
        }
        const orientations: boolean[] = [];
        fixture.componentInstance.imageOrientationChanged.subscribe(value => orientations.push(value));
        Object.defineProperty(image, 'naturalWidth', { value: IMAGE_SHORT_SIDE });
        Object.defineProperty(image, 'naturalHeight', { configurable: true, value: IMAGE_LONG_SIDE });
        image.dispatchEvent(new Event('load'));
        fixture.detectChanges();
        expect(orientations).toEqual([true]);

        fixture.componentRef.setInput('imageUrl', 'blob:replacement-preview');
        fixture.detectChanges();
        Object.defineProperty(image, 'naturalHeight', { value: 0 });
        image.dispatchEvent(new Event('load'));
        fixture.detectChanges();

        expect(orientations).toEqual([true]);
    });

    it('updates the annotation aspect ratio when a different image loads', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'https://example.com/meal.png');
        fixture.componentRef.setInput('annotations', createAnnotations(SIX_PRODUCTS));
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const image = host.querySelector<HTMLImageElement>('.ai-photo-result__preview');
        if (image === null) {
            throw new Error('Expected a photo preview');
        }
        const orientations: boolean[] = [];
        fixture.componentInstance.imageOrientationChanged.subscribe(value => orientations.push(value));

        for (const [width, height] of IMAGE_DIMENSIONS) {
            Object.defineProperty(image, 'naturalWidth', { configurable: true, value: width });
            Object.defineProperty(image, 'naturalHeight', { configurable: true, value: height });
            image.dispatchEvent(new Event('load'));
            fixture.detectChanges();
        }
        expect(orientations).toEqual([false, true, false]);
    });
});

describe('AiPhotoPreviewComponent', () => {
    it('shows a preparation status over the local image preview', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'blob:local-preview');
        fixture.componentRef.setInput('sourceText', null);
        fixture.componentRef.setInput('isPreparing', true);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.ai-photo-result__scan-overlay')).not.toBeNull();
        expect(host.querySelector('[role="status"]')?.textContent).toContain('MEAL_MANAGE.PHOTO_AI_DIALOG.STATUS_PREPARING');
    });

    it('renders source text preview when image is absent', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.detectChanges();

        expect((fixture.nativeElement as HTMLElement).textContent).toContain('eggs');
    });
});
