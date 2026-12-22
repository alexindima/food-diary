import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiImagePreviewDialogComponent } from 'fd-ui-kit/image-preview-dialog/fd-ui-image-preview-dialog';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { MealCardItem } from '../meal-card.types';
import { MealThumbnailComponent } from './meal-thumbnail';

const COLLAGE_TILE_COUNT = 4;
const MEAL: MealCardItem = {
    id: 'meal-1',
    date: '2026-07-05',
    mealType: 'Breakfast',
    totalCalories: 400,
    totalProteins: 10,
    totalFats: 10,
    totalCarbs: 30,
    totalFiber: 5,
    totalAlcohol: 0,
};

function setup(meal: MealCardItem): {
    fixture: ComponentFixture<MealThumbnailComponent>;
    root: HTMLElement;
    open: ReturnType<typeof vi.fn>;
} {
    const open = vi.fn();
    TestBed.configureTestingModule({
        imports: [MealThumbnailComponent],
        providers: [provideTranslateTesting(), { provide: FdUiDialogService, useValue: { open } }],
    });
    const fixture = TestBed.createComponent(MealThumbnailComponent);
    fixture.componentRef.setInput('meal', meal);
    fixture.componentRef.setInput('title', 'Завтрак');
    fixture.detectChanges();
    return { fixture, root: fixture.nativeElement as HTMLElement, open };
}

function previewButton(root: HTMLElement): HTMLElement {
    const button = root.querySelector<HTMLElement>('[role="button"]');
    if (button === null) {
        throw new Error('Expected a preview button');
    }
    return button;
}

describe('MealThumbnailComponent', () => {
    it('opens the meal photo without activating the row and releases the thumbnail when the photo is removed', () => {
        const { fixture, root, open } = setup({ ...MEAL, imageUrl: ' /cover.jpg ', aiSessions: [{ imageUrl: '/other.jpg' }] });
        const rowClick = vi.fn();
        root.addEventListener('click', rowClick);
        const button = previewButton(root);
        expect(button.getAttribute('aria-label')).toContain('Завтрак');
        expect(button.querySelector('img')?.getAttribute('src')).toBe('/cover.jpg');
        button.click();
        expect(rowClick).not.toHaveBeenCalled();
        expect(open.mock.calls[0]).toMatchObject([
            FdUiImagePreviewDialogComponent,
            { data: { imageUrl: '/cover.jpg', title: 'Завтрак', collageImages: [] } },
        ]);
        fixture.componentRef.setInput('meal', MEAL);
        button.click();
        expect(open).toHaveBeenCalledOnce();
        fixture.detectChanges();
        expect(root.querySelector('[role="button"]')).toBeNull();
        expect(root.classList.contains('meal-thumbnail--previewable')).toBe(false);
        expect(root.querySelector('img')?.getAttribute('src')).toBe('assets/images/stubs/meals/breakfast.svg');
    });

    it('shows four tiles and opens the entire deduplicated gallery by keyboard', () => {
        const { root, open } = setup({
            ...MEAL,
            items: [null, { product: { imageUrl: '/bread.jpg', name: 'Bread' } }, { recipe: { imageUrl: '/soup.jpg', name: 'Soup' } }],
            aiSessions: [null, { imageUrl: ' /bread.jpg ' }, { imageUrl: '/tea.jpg' }, { imageUrl: '/milk.jpg' }, { imageUrl: '/jam.jpg' }],
        });
        const button = previewButton(root);
        expect(button.querySelectorAll('img')).toHaveLength(COLLAGE_TILE_COUNT);
        expect(root.querySelector('.meal-thumbnail__count')?.textContent.trim()).toBe('5');
        button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(open.mock.calls[0]).toMatchObject([
            FdUiImagePreviewDialogComponent,
            {
                data: {
                    collageImages: [
                        { url: '/bread.jpg', alt: 'Bread' },
                        { url: '/soup.jpg', alt: 'Soup' },
                        { url: '/tea.jpg', alt: 'Завтрак' },
                        { url: '/milk.jpg', alt: 'Завтрак' },
                        { url: '/jam.jpg', alt: 'Завтрак' },
                    ],
                },
            },
        ]);
    });
});
