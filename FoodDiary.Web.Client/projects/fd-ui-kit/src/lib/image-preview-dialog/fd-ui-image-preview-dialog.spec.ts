import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../src/testing/required-item';
import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FD_UI_DIALOG_DATA } from '../dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from '../dialog/fd-ui-dialog-ref';
import { FdUiImagePreviewDialogComponent, type FdUiImagePreviewDialogData } from './fd-ui-image-preview-dialog';

const PHOTO_COUNT = 6;
const INVALID_LARGE_INDEX = 99;
const INVALID_FRACTIONAL_INDEX = 0.5;
const SWIPE_START = 100;
const SWIPE_LEFT = 10;
const SWIPE_RIGHT = 200;
const SCROLL_END_X = 110;
const SCROLL_END_Y = 220;
function setup(data: FdUiImagePreviewDialogData): {
    fixture: ComponentFixture<FdUiImagePreviewDialogComponent>;
    component: FdUiImagePreviewDialogComponent;
    host: HTMLElement;
    close: ReturnType<typeof vi.fn>;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [FdUiImagePreviewDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(FdUiImagePreviewDialogComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, host: fixture.nativeElement as HTMLElement, close };
}
const images = [
    { url: '/first.jpg', alt: 'First photo' },
    { url: '/second.jpg', alt: 'Second photo' },
];
describe('Image preview gallery', () => {
    it('selects a photo through thumbnails and updates the highlighted pressed state', () => {
        const { fixture, host } = setup({ collageImages: images });
        const thumbnails = host.querySelectorAll<HTMLButtonElement>('.fd-ui-image-preview-dialog__thumbnail');
        expect(thumbnails).toHaveLength(images.length);
        expect(requiredItem(thumbnails, 0).getAttribute('aria-pressed')).toBe('true');
        requiredItem(thumbnails, 1).click();
        fixture.detectChanges();
        expect(host.querySelector<HTMLImageElement>('.fd-ui-image-preview-dialog__image')?.src).toContain('/second.jpg');
        expect(requiredItem(thumbnails, 0).getAttribute('aria-pressed')).toBe('false');
        expect(requiredItem(thumbnails, 1).getAttribute('aria-pressed')).toBe('true');
        expect(requiredItem(thumbnails, 1).classList.contains('fd-ui-image-preview-dialog__thumbnail--active')).toBe(true);
    });

    it('hides arrows and thumbnails for a single gallery image', () => {
        const { host } = setup({ collageImages: [requiredItem(images, 0)] });
        expect(host.querySelectorAll('img')).toHaveLength(1);
        expect(host.querySelector('.fd-ui-image-preview-dialog__arrow')).toBeNull();
        expect(host.querySelector('.fd-ui-image-preview-dialog__navigation')).toBeNull();
    });

    it('navigates individual originals with keyboard and wraps in both directions', () => {
        const { fixture, host } = setup({ collageImages: images });
        expect(host.querySelector('img')?.alt).toBe('First photo');
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
        fixture.detectChanges();
        expect(host.querySelector('img')?.alt).toBe('Second photo');
        expect(requiredItem(host.querySelectorAll('.fd-ui-image-preview-dialog__thumbnail'), 1).getAttribute('aria-pressed')).toBe('true');
        expect(host.textContent).toContain('2 / 2');
        host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        fixture.detectChanges();
        expect(host.querySelector('img')?.alt).toBe('First photo');
    });
    it('uses the original cover without gallery controls and closes through the shared dialog', () => {
        const { host, close } = setup({ imageUrl: '/cover.jpg', alt: 'Meal', collageImages: images });
        expect(host.querySelectorAll('img')).toHaveLength(1);
        expect(host.querySelector('.fd-ui-image-preview-dialog__navigation')).toBeNull();
        host.querySelector<HTMLButtonElement>('.fd-ui-dialog__close-button')?.click();
        expect(close).toHaveBeenCalledOnce();
    });
    it('ignores blank images and retains more than four originals', () => {
        const { component } = setup({
            collageImages: [{ url: ' ' }, ...Array.from({ length: PHOTO_COUNT }, (_, i) => ({ url: `/photo-${i}.jpg` }))],
        });
        expect(component['images']).toHaveLength(PHOTO_COUNT);
    });
    it('supports horizontal swipes without interpreting vertical scroll as navigation', () => {
        const { component } = setup({ collageImages: images });
        const swipe = (x: number, y: number): void => {
            component['startSwipe']({
                touches: { length: 1, item: () => ({ clientX: SWIPE_START, clientY: SWIPE_START }) },
            } as unknown as TouchEvent);
            component['endSwipe']({ changedTouches: { item: () => ({ clientX: x, clientY: y }) } } as unknown as TouchEvent);
        };
        swipe(SWIPE_LEFT, SWIPE_START);
        expect(component['activeIndex']()).toBe(1);
        swipe(SCROLL_END_X, SCROLL_END_Y);
        expect(component['activeIndex']()).toBe(1);
        swipe(SWIPE_RIGHT, SWIPE_START);
        expect(component['activeIndex']()).toBe(0);
    });
    it('handles absent images without navigation errors', () => {
        const { component, host } = setup({});
        component['navigate'](1);
        expect(component['activeImage']()).toBeUndefined();
        expect(host.querySelector('img')).toBeNull();
    });
});

describe('Image preview initial selection', () => {
    it('opens the requested image and highlights its thumbnail', () => {
        const { host } = setup({ collageImages: images, initialIndex: 1 });
        expect(host.querySelector('img')?.alt).toBe('Second photo');
        expect(requiredItem(host.querySelectorAll('.fd-ui-image-preview-dialog__thumbnail'), 1).getAttribute('aria-pressed')).toBe('true');
    });
    it.each([-1, INVALID_LARGE_INDEX, INVALID_FRACTIONAL_INDEX, NaN])('falls back to the cover for invalid index %s', initialIndex => {
        const { host } = setup({ collageImages: images, initialIndex });
        expect(host.querySelector('img')?.alt).toBe('First photo');
    });
});

describe('Image preview gesture boundaries', () => {
    it('ignores pinch gestures and unmatched touch ends, then accepts a fresh horizontal swipe', () => {
        const { host, fixture } = setup({ collageImages: images });
        const viewport = host.querySelector('.fd-ui-image-preview-dialog__viewport');
        if (viewport === null) {
            throw new Error('Expected the image preview gallery viewport.');
        }
        const initialTouch = { clientX: SWIPE_START, clientY: SWIPE_START };
        const swipeEnd = { clientX: SWIPE_LEFT, clientY: SWIPE_START };

        dispatchGalleryTouch(viewport, 'touchend', [swipeEnd]);
        dispatchGalleryTouch(viewport, 'touchstart', [initialTouch, { clientX: SWIPE_RIGHT, clientY: SWIPE_START }]);
        dispatchGalleryTouch(viewport, 'touchend', [swipeEnd]);
        dispatchGalleryTouch(viewport, 'touchstart', [initialTouch]);
        dispatchGalleryTouch(viewport, 'touchend', []);
        dispatchGalleryTouch(viewport, 'touchend', [swipeEnd]);
        fixture.detectChanges();
        expect(host.querySelector('img')?.alt).toBe('First photo');
        expect(host.querySelector('[aria-live="polite"]')?.textContent.trim()).toBe('1 / 2');

        dispatchGalleryTouch(viewport, 'touchstart', [initialTouch]);
        dispatchGalleryTouch(viewport, 'touchend', [swipeEnd]);
        fixture.detectChanges();
        expect(host.querySelector('img')?.alt).toBe('Second photo');
        expect(host.querySelector('[aria-live="polite"]')?.textContent.trim()).toBe('2 / 2');
    });
});

type GalleryTouch = { clientX: number; clientY: number };

function dispatchGalleryTouch(viewport: Element, type: 'touchstart' | 'touchend', points: readonly GalleryTouch[]): void {
    const event = new Event(type, { bubbles: true });
    Object.defineProperty(event, type === 'touchstart' ? 'touches' : 'changedTouches', {
        value: { length: points.length, item: (index: number): GalleryTouch | null => points[index] ?? null },
    });
    viewport.dispatchEvent(event);
}
