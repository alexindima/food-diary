import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideChildTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { optimizeAiPhotoAnnotationLayout } from '../ai-photo-result-lib/ai-photo-annotation-layout';
import type { AiPhotoAnnotation } from '../ai-photo-result-lib/ai-photo-result.types';
import { AiPhotoPreviewComponent } from './ai-photo-preview';

const SIX_PRODUCTS = 6;
const SEVEN_PRODUCTS = 7;
const MOBILE_CARD_COUNT = 4;
const MOBILE_MARKER_COUNT = 3;
const CENTER_X_START = 10;
const CENTER_X_STEP = 8;
const CENTER_Y_START = 20;
const CENTER_Y_STEP = 5;
const RIGHT_CARD_X = 70;
const CARD_Y_START = 4;
const CARD_Y_STEP = 20;
const CARD_WIDTH = 28;
const CARD_HEIGHT = 15;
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
        centerX: CENTER_X_START + index * CENTER_X_STEP,
        centerY: CENTER_Y_START + index * CENTER_Y_STEP,
        cardX: index % 2 === 0 ? 2 : RIGHT_CARD_X,
        cardY: CARD_Y_START + Math.floor(index / 2) * CARD_Y_STEP,
        cardWidth: CARD_WIDTH,
        cardHeight: CARD_HEIGHT,
        connectorPoints: [
            { x: CENTER_X_START + index * CENTER_X_STEP, y: CENTER_Y_START + index * CENTER_Y_STEP },
            { x: index % 2 === 0 ? CARD_WIDTH + 2 : RIGHT_CARD_X, y: CARD_Y_START + index * CARD_Y_STEP },
        ],
        connectorPath: '',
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

function renderAfterResize(callbacks: ReadonlyArray<() => void>): void {
    for (const callback of callbacks) {
        callback();
    }
    TestBed.tick();
}

describe('AiPhotoPreviewComponent without ResizeObserver', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('reports initial card space even when ResizeObserver is unavailable', async () => {
        vi.stubGlobal('ResizeObserver', undefined);
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'blob:local-preview');
        fixture.componentRef.setInput('annotations', createAnnotations(1));
        const outsideCardSpace = vi.fn<(fits: boolean) => void>();
        fixture.componentInstance.outsideCardSpaceChanged.subscribe(outsideCardSpace);

        fixture.detectChanges();
        TestBed.tick();

        expect(outsideCardSpace).toHaveBeenLastCalledWith(false);
    });
});

describe('AiPhotoPreviewComponent image geometry', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    /* eslint-disable @typescript-eslint/no-magic-numbers -- Independent pixel measurements reproduce the rendered card geometry. */
    it.each(['desktop', 'mobile'])('connects to the rendered %s card edge after rendering and resizing', async variant => {
        let frame = new DOMRect(200, 100, 600, 800);
        let paneWidth = 830;
        let card = new DOMRect(8, 116, 180, 56);
        const resizeCallbacks: Array<() => void> = [];
        const observe = vi.fn();
        const disconnect = vi.fn();
        vi.stubGlobal(
            'ResizeObserver',
            class {
                public constructor(callback: () => void) {
                    resizeCallbacks.push(callback);
                }
                public observe = observe;
                public disconnect = disconnect;
            },
        );
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            if (this.classList.contains('ai-photo-result__annotations')) {
                return new DOMRect(0, 100, paneWidth, 800);
            }
            return this.classList.contains('ai-photo-result__annotation-frame') ? frame : card;
        });
        const annotation: AiPhotoAnnotation = {
            ...requiredItem(createAnnotations(1), 0),
            centerX: 50,
            centerY: 18,
            cardX: -32,
            cardY: 2,
            cardWidth: 30,
            connectorPoints: [
                { x: 50, y: 18 },
                { x: -2, y: 9.5 },
            ],
            connectorPath: '50,18 -2,9.5',
        };
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'blob:local-preview');
        fixture.componentRef.setInput('annotations', [annotation]);
        fixture.componentRef.setInput('mobileAnnotations', [annotation]);
        const outsideCardSpace = vi.fn<(fits: boolean) => void>();
        fixture.componentInstance.outsideCardSpaceChanged.subscribe(outsideCardSpace);
        fixture.detectChanges();
        TestBed.tick();
        const host = fixture.nativeElement as HTMLElement;
        const connector = host.querySelector(`.ai-photo-result__annotation-connector-core.ai-photo-result__annotation-${variant}`);

        expect(observe).toHaveBeenCalledWith(host.querySelector('.ai-photo-result__annotations'));
        expect(outsideCardSpace).toHaveBeenLastCalledWith(false);
        expect(connector?.getAttribute('points'), 'connector must meet the actual card midpoint').toBe('50,18 -2,5.5');

        paneWidth = 1000;
        renderAfterResize(resizeCallbacks);
        expect(outsideCardSpace).toHaveBeenLastCalledWith(true);
        expect(connector?.getAttribute('points')).toBe('50,18 -2,5.5');

        frame = new DOMRect(100, 50, 300, 400);
        card = new DOMRect(4, 58, 90, 64);
        renderAfterResize(resizeCallbacks);
        expect(connector?.getAttribute('points')).toBe('50,18 -2,10');
        // A responsive card can temporarily have no layout while the preview remains mounted.
        card = new DOMRect();
        renderAfterResize(resizeCallbacks);
        expect(connector?.getAttribute('points')).toBe(annotation.connectorPath);

        fixture.componentRef.setInput('annotationsVisible', false);
        fixture.detectChanges();
        TestBed.tick();
        expect(disconnect).toHaveBeenCalled();
        expect(host.querySelector('polyline')).toBeNull();
    });
    /* eslint-enable @typescript-eslint/no-magic-numbers -- End of pixel geometry regression. */
});

describe('AiPhotoPreviewComponent with local translations', () => {
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('keeps scoped accessible labels, connector geometry and selection with the rendered photo', async () => {
        await TestBed.configureTestingModule({
            imports: [AiPhotoPreviewComponent],
            providers: [provideTranslateTesting({ lang: 'en' })],
        })
            .overrideComponent(AiPhotoPreviewComponent, { add: { providers: provideChildTranslateService() } })
            .compileComponents();

        const rootTranslations = TestBed.inject(TranslateService);
        rootTranslations.setTranslation('en', {
            AI_INPUT_BAR: { PHOTO_PREVIEW_ALT: 'Meal photo' },
            MEAL_MANAGE: { PHOTO_AI_DIALOG: { ANNOTATIONS_LABEL: 'Annotations' } },
        });

        let measuredCard = DOMRect.fromRect({ x: 8, y: 116, width: 180, height: 56 });
        const frameBounds = DOMRect.fromRect({ x: 200, y: 100, width: 600, height: 800 });
        const observe = vi.fn();
        const disconnect = vi.fn();
        const resizeCallbacks: Array<() => void> = [];
        vi.stubGlobal(
            'ResizeObserver',
            class {
                public constructor(callback: () => void) {
                    resizeCallbacks.push(callback);
                }

                public observe = observe;
                public disconnect = disconnect;
            },
        );
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
            return this.classList.contains('ai-photo-result__annotation-frame') ? frameBounds : measuredCard;
        });

        const fixture = createAiPhotoPreview();
        const localTranslations = fixture.debugElement.injector.get(TranslateService);
        localTranslations.setTranslation('en', { MEAL_MANAGE: { PHOTO_AI_DIALOG: { ANNOTATIONS_LABEL: 'Photo ingredients' } } });
        const annotation: AiPhotoAnnotation = { ...requiredItem(createAnnotations(1), 0), centerX: 50, centerY: 18 };
        fixture.componentRef.setInput('imageUrl', 'blob:local-preview');
        fixture.componentRef.setInput('annotations', [annotation]);
        fixture.detectChanges();
        TestBed.tick();

        const host = fixture.nativeElement as HTMLElement;
        const frame = host.querySelector('.ai-photo-result__annotation-frame');
        const card = host.querySelector<HTMLButtonElement>('button[aria-label="Food 1"]');
        const connector = host.querySelector('.ai-photo-result__annotation-connector-core');
        expect(host.querySelector('.ai-photo-result__annotations')?.getAttribute('aria-label')).toBe('Photo ingredients');
        expect(rootTranslations.instant('MEAL_MANAGE.PHOTO_AI_DIALOG.ANNOTATIONS_LABEL')).toBe('Annotations');
        expect(host.querySelector('img')?.getAttribute('alt')).toBe('Meal photo');
        expect(observe).toHaveBeenCalledWith(frame);
        expect(observe).toHaveBeenCalledWith(card);
        expect(connector?.getAttribute('points')).toBe('50,18 -2,5.5');

        measuredCard = DOMRect.fromRect({ x: 8, y: 140, width: 180, height: 56 });
        renderAfterResize(resizeCallbacks);
        expect(connector?.getAttribute('points')).toBe('50,18 -2,8.5');

        const selected = vi.fn<(id: string) => void>();
        fixture.componentInstance.annotationSelected.subscribe(selected);
        card?.click();
        expect(selected).toHaveBeenCalledExactlyOnceWith(annotation.id);

        fixture.destroy();
        expect(disconnect).toHaveBeenCalledOnce();
    });
});

describe('AiPhotoPreviewComponent image aspect ratio', () => {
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

        const ratio = host.querySelector<HTMLElement>('.ai-photo-result__annotations')?.style.getPropertyValue('--ai-photo-aspect-ratio');
        expect(Number(ratio)).toBeCloseTo(IMAGE_SHORT_SIDE / IMAGE_LONG_SIDE);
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

            const annotations = host.querySelector<HTMLElement>('.ai-photo-result__annotations');
            expect(Number(annotations?.style.getPropertyValue('--ai-photo-aspect-ratio'))).toBeCloseTo(width / height);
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

    it('shows every annotation card when there are six products', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'https://example.com/meal.png');
        fixture.componentRef.setInput('sourceText', null);
        fixture.componentRef.setInput('annotations', createAnnotations(SIX_PRODUCTS));
        fixture.componentRef.setInput('mobileAnnotations', createAnnotations(SIX_PRODUCTS));
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('.ai-photo-result__annotation-card.ai-photo-result__annotation-desktop')).toHaveLength(SIX_PRODUCTS);
        expect(host.querySelectorAll('.ai-photo-result__annotation-point.ai-photo-result__annotation-desktop')).toHaveLength(SIX_PRODUCTS);
        expect(host.querySelectorAll('.ai-photo-result__annotation-connector-outline.ai-photo-result__annotation-desktop')).toHaveLength(
            SIX_PRODUCTS,
        );
        expect(host.querySelectorAll('.ai-photo-result__annotation-connector-core.ai-photo-result__annotation-desktop')).toHaveLength(
            SIX_PRODUCTS,
        );
        expect(host.querySelectorAll('.ai-photo-result__annotation-marker.ai-photo-result__annotation-desktop')).toHaveLength(0);
    });

    it('shows one active card and compact markers above six products', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'https://example.com/meal.png');
        fixture.componentRef.setInput('sourceText', null);
        fixture.componentRef.setInput('annotations', createAnnotations(SEVEN_PRODUCTS));
        fixture.componentRef.setInput('mobileAnnotations', createAnnotations(SEVEN_PRODUCTS));
        fixture.componentRef.setInput('activeAnnotationId', 'food-2');
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelectorAll('.ai-photo-result__annotation-card.ai-photo-result__annotation-desktop')).toHaveLength(1);
        expect(host.querySelector('.ai-photo-result__annotation-card.ai-photo-result__annotation-desktop')?.textContent).toContain(
            'Food 3',
        );
        expect((fixture.nativeElement as HTMLElement).querySelector('.ai-photo-result__annotation-card--active')).not.toBeNull();
        expect(host.querySelectorAll('.ai-photo-result__annotation-marker.ai-photo-result__annotation-desktop')).toHaveLength(SIX_PRODUCTS);
    });

    it('renders the fitted mobile cards and turns the remaining products into markers', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'https://example.com/meal.png');
        fixture.componentRef.setInput('sourceText', null);
        fixture.componentRef.setInput('annotations', createAnnotations(SEVEN_PRODUCTS));
        fixture.componentRef.setInput('mobileAnnotations', createAnnotations(SEVEN_PRODUCTS).slice(0, MOBILE_CARD_COUNT));
        fixture.componentRef.setInput('activeAnnotationId', 'food-5');
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const mobileCards = host.querySelectorAll('.ai-photo-result__annotation-card--mobile');
        expect(mobileCards).toHaveLength(MOBILE_CARD_COUNT);
        expect(requiredItem(mobileCards, 0).textContent).toContain('Food 1');
        expect(host.querySelectorAll('.ai-photo-result__annotation-marker.ai-photo-result__annotation-mobile')).toHaveLength(
            MOBILE_MARKER_COUNT,
        );
    });

    it('highlights the selected card when all annotations are expanded', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'https://example.com/meal.png');
        fixture.componentRef.setInput('sourceText', null);
        fixture.componentRef.setInput('annotations', createAnnotations(SIX_PRODUCTS));
        fixture.componentRef.setInput('mobileAnnotations', createAnnotations(SIX_PRODUCTS));
        fixture.componentRef.setInput('activeAnnotationId', 'food-4');
        fixture.detectChanges();

        const activeCard = (fixture.nativeElement as HTMLElement).querySelector('.ai-photo-result__annotation-card--active');
        expect(activeCard?.textContent).toContain('Food 5');
    });
});

describe('AiPhotoPreviewComponent dense layout', () => {
    it.each(['food-0', 'food-5'])('fits dense six-product labels and keeps the selected %s accessible', async selectedId => {
        /* eslint-disable @typescript-eslint/no-magic-numbers -- Coordinates reproduce the browser audit's overlapping layout. */
        const centers = [
            [25, 25],
            [65, 20],
            [35, 45],
            [70, 48],
            [25, 70],
            [70, 75],
        ];
        /* eslint-enable @typescript-eslint/no-magic-numbers -- End of browser fixture coordinates. */
        const annotations = optimizeAiPhotoAnnotationLayout(
            createAnnotations(SIX_PRODUCTS).map((annotation, index) => ({
                ...annotation,
                centerX: requiredItem(requiredItem(centers, index), 0),
                centerY: requiredItem(requiredItem(centers, index), 1),
            })),
        );
        const fixture = await setupAiPhotoPreviewAsync();
        fixture.componentRef.setInput('imageUrl', 'blob:local-preview');
        fixture.componentRef.setInput('annotations', annotations);
        fixture.componentRef.setInput('activeAnnotationId', selectedId);
        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const cards = [
            ...host.querySelectorAll<HTMLButtonElement>('.ai-photo-result__annotation-card.ai-photo-result__annotation-desktop'),
        ];
        const markers = host.querySelectorAll('.ai-photo-result__annotation-marker.ai-photo-result__annotation-desktop');
        expect(cards.length, 'Dense AI preview must avoid overlapping labels').toBeLessThan(SIX_PRODUCTS);
        expect(cards.length + markers.length).toBe(SIX_PRODUCTS);
        expect(cards.some(card => card.classList.contains('ai-photo-result__annotation-card--active'))).toBe(true);
        for (const [index, card] of cards.entries()) {
            const x = Number.parseFloat(card.style.left);
            const y = Number.parseFloat(card.style.top);
            const width = Number.parseFloat(card.style.width);
            const height = requiredItem(annotations, 0).cardHeight;
            for (const other of cards.slice(index + 1)) {
                const otherX = Number.parseFloat(other.style.left);
                const otherY = Number.parseFloat(other.style.top);
                const otherWidth = Number.parseFloat(other.style.width);
                expect(x < otherX + otherWidth && x + width > otherX && y < otherY + height && y + height > otherY).toBe(false);
            }
        }
    });
});
describe('AiPhotoPreviewComponent changing recognition results', () => {
    it('shows the first compact card when a prior selection is absent and emits a new marker selection', async () => {
        const fixture = await setupAiPhotoPreviewAsync();
        const annotations = createAnnotations(SEVEN_PRODUCTS);
        fixture.componentRef.setInput('imageUrl', 'blob:replacement-preview');
        fixture.componentRef.setInput('annotations', annotations);
        fixture.componentRef.setInput('activeAnnotationId', 'previous-photo-food');
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const desktopCardSelector = '.ai-photo-result__annotation-card.ai-photo-result__annotation-desktop';
        expect(host.querySelector(desktopCardSelector)?.getAttribute('aria-label')).toBe(requiredItem(annotations, 0).name);

        const selected: string[] = [];
        fixture.componentInstance.annotationSelected.subscribe(value => selected.push(value));
        const marker = host.querySelector<HTMLButtonElement>('.ai-photo-result__annotation-marker.ai-photo-result__annotation-desktop');
        marker?.click();
        expect(selected).toEqual([requiredItem(annotations, 1).id]);

        fixture.componentRef.setInput('activeAnnotationId', selected[0]);
        fixture.detectChanges();
        expect(host.querySelector(desktopCardSelector)?.getAttribute('aria-label')).toBe(requiredItem(annotations, 1).name);
    });
});
