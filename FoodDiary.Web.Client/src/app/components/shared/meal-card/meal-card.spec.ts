import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiImagePreviewDialogData } from 'fd-ui-kit/image-preview-dialog/fd-ui-image-preview-dialog';
import { type Observable, of } from 'rxjs';
import { assert, describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
// eslint-disable-next-line scope-imports/shared-ui -- shared card spec needs the concrete feature favorite service token
import { FavoriteMealService } from '../../../features/meals/api/favorite-meal.service';
import { AuthService } from '../../../services/auth.service';
import { utcInstant } from '../../../shared/models/semantics/date-value';
import { entityId } from '../../../shared/models/semantics/entity-id';
import { MealCardComponent, type MealCardItem } from './meal-card';

const ITEM_COUNT = 3;
const AI_ITEM_COUNT = 6;
const MOCK_MEAL: MealCardItem = {
    id: entityId<'meal'>('meal-1'),
    date: utcInstant('2026-03-28T12:30:00'),
    mealType: 'LUNCH',
    comment: 'Late lunch after training',
    totalCalories: 650,
    totalProteins: 30,
    totalFats: 20,
    totalCarbs: 80,
    totalFiber: 5,
    totalAlcohol: 0,
    qualityScore: 42,
    qualityGrade: 'yellow',
    items: [{}, {}, {}],
    aiSessions: null,
};

type MealCardTestContext = {
    component: MealCardComponent;
    dialogService: FdUiDialogService;
    el: HTMLElement;
    fixture: ComponentFixture<MealCardComponent>;
    translateService: TranslateService;
};

async function setupMealCardAsync(): Promise<MealCardTestContext> {
    await TestBed.configureTestingModule({
        imports: [MealCardComponent],
        providers: [
            provideTranslateTesting(),
            {
                provide: FavoriteMealService,
                useValue: {
                    add: (): Observable<{ id: string }> => of({ id: 'favorite-meal-1' }),
                    remove: (): Observable<void> => of(void 0),
                    getAll: (): Observable<[]> => of([]),
                },
            },
            {
                provide: AuthService,
                useValue: {
                    isAuthenticated: signal(true),
                },
            },
        ],
    }).compileComponents();

    const fixture = TestBed.createComponent(MealCardComponent);
    const component = fixture.componentInstance;
    const translateService = TestBed.inject(TranslateService);
    const dialogService = TestBed.inject(FdUiDialogService);
    fixture.componentRef.setInput('meal', MOCK_MEAL);
    const el = fixture.nativeElement as HTMLElement;

    return { component, dialogService, el, fixture, translateService };
}

describe('MealCardComponent diary row', () => {
    it('shows profile time across midnight and marks only incomplete nutrients', async () => {
        const { fixture, el } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            date: '2028-02-29T21:30:00Z',
            totalProteins: 0,
            totalCarbs: 0,
            unknownNutrients: ['proteinsPerBase', 'Fats'],
            items: [{ product: { name: 'Toast' } }],
        });
        fixture.componentRef.setInput('diary', true);
        fixture.componentRef.setInput('timeZoneId', 'Europe/Moscow');
        fixture.detectChanges();
        expect(el.querySelector('.stamp')?.textContent).toBe('00:30');
        fixture.componentRef.setInput('showDate', true);
        fixture.detectChanges();
        expect(el.querySelector('.stamp')?.textContent).toMatch(/Mar 1.*00:30/);
        fixture.componentRef.setInput('showDate', false);
        expect(el.querySelector('.name')?.textContent).toBe('Toast');
        expect(el.querySelector('.calories strong')?.textContent).toBe('650');
        expect(Array.from(el.querySelectorAll('.nutrients span'), item => item.textContent.trim())).toEqual([
            'QUICK_MEAL.PROTEIN —',
            'QUICK_MEAL.FAT ≈20',
            'QUICK_MEAL.CARB 0',
        ]);
        fixture.componentRef.setInput('timeZoneId', 'UTC');
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, date: '2028-02-29T21:30:00Z', unknownNutrients: ['caloriesPerBase'] });
        fixture.detectChanges();
        expect(el.querySelector('.stamp')?.textContent).toBe('21:30');
        expect(el.querySelector('.calories strong')?.textContent).toBe('≈650');
        expect(el.querySelector('.name')?.textContent).toBe(MOCK_MEAL.comment);
    });

    it('keeps open, photo preview, repeat and favorite actions separate in history', async () => {
        const { fixture, component, el, dialogService } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, imageUrl: '/photo.jpg', isFavorite: true });
        fixture.componentRef.setInput('diary', true);
        fixture.componentRef.setInput('history', true);
        fixture.componentRef.setInput('showAction', true);
        const preview = vi.spyOn(dialogService, 'open');
        const opened = vi.fn();
        const toggled = vi.fn();
        const repeated = vi.fn();
        component.open.subscribe(opened);
        component.favoriteToggle.subscribe(toggled);
        component.action.subscribe(repeated);
        fixture.detectChanges();
        const repeat = el.querySelector('.history .repeat button');
        const favorite = el.querySelector('.favorite button');
        const image = el.querySelector('fd-meal-thumbnail [role="button"]');
        const open = el.querySelector('.diary-open');
        assert.instanceOf(repeat, HTMLButtonElement);
        assert.instanceOf(favorite, HTMLButtonElement);
        assert.instanceOf(image, HTMLElement);
        assert.instanceOf(open, HTMLButtonElement);
        expect(repeat.textContent).toContain('MEAL_CARD.REPEAT');
        expect(favorite.getAttribute('aria-pressed')).toBe('true');
        repeat.click();
        favorite.click();
        fixture.componentRef.setInput('favoriteLoading', true);
        fixture.detectChanges();
        expect(favorite.disabled).toBe(true);
        favorite.click();
        expect(repeated).toHaveBeenCalledOnce();
        expect(toggled).toHaveBeenCalledOnce();
        expect(opened).not.toHaveBeenCalled();
        open.click();
        image.click();
        expect(preview).toHaveBeenCalledOnce();
        expect(opened).toHaveBeenCalledOnce();
    });
});

describe('MealCardComponent content', () => {
    it('should display calories', async () => {
        const { el, fixture } = await setupMealCardAsync();
        fixture.detectChanges();

        const caloriesEl = el.querySelector('.entity-card__calories-value');
        expect(caloriesEl?.textContent.trim()).toBe('650');
    });

    it('should resolve meal title when api returns mixed-case mealType', async () => {
        const { component, fixture, translateService } = await setupMealCardAsync();
        const instantSpy = vi
            .spyOn(translateService, 'instant')
            .mockImplementation(key => (key === 'MEAL_CARD.MEAL_TYPES.DINNER' ? 'Dinner' : String(key)));

        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, mealType: 'Dinner' });
        fixture.detectChanges();

        expect(component['mealTitle']()).toBe('Dinner');
        expect(instantSpy).toHaveBeenCalledWith('MEAL_CARD.MEAL_TYPES.DINNER');
    });

    it('should include date in title only when requested', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.detectChanges();

        expect(component['mealTime']()).toBe('12:30');

        fixture.componentRef.setInput('showDate', true);
        fixture.detectChanges();

        expect(component['mealTime']()).toContain('12:30');
        expect(component['mealTime']()).toContain('Mar');
    });

    it('should display meal comment', async () => {
        const { el, fixture } = await setupMealCardAsync();
        fixture.detectChanges();

        const commentEl = el.querySelector('.entity-card__comment');
        expect(commentEl).not.toBeNull();
        expect(commentEl?.textContent.trim()).toBe('Late lunch after training');
    });
});

describe('MealCardComponent events', () => {
    it('should emit open on card click', async () => {
        const { component, el, fixture } = await setupMealCardAsync();
        fixture.detectChanges();

        const openSpy = vi.fn();
        component['open'].subscribe(openSpy);

        const card = el.querySelector<HTMLElement>('.entity-card');
        card?.click();

        expect(openSpy).toHaveBeenCalledOnce();
    });

    it('should emit action from card action slot', async () => {
        const { component, fixture } = await setupMealCardAsync();
        const actionSpy = vi.fn();
        component['action'].subscribe(actionSpy);

        fixture.componentRef.setInput('showAction', true);
        fixture.componentRef.setInput('actionIcon', 'replay');
        fixture.componentRef.setInput('actionAriaLabel', 'Repeat meal');
        fixture.detectChanges();

        expect(component['showAction']()).toBe(true);
        expect(component['actionIcon']()).toBe('replay');
        expect(component['actionAriaLabel']()).toBe('Repeat meal');

        component['emitAction']();

        expect(actionSpy).toHaveBeenCalledOnce();
    });
});

describe('MealCardComponent item count', () => {
    it('should calculate itemCount from items array', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.detectChanges();
        expect(component['itemCount']()).toBe(ITEM_COUNT);
    });

    it('should calculate itemCount as 0 when items is null', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, items: null });
        fixture.detectChanges();
        expect(component['itemCount']()).toBe(0);
    });

    it('should include aiSession items in itemCount', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            items: [{}, {}],
            aiSessions: [{ items: [{}, {}, {}] }, { items: [{}] }],
        });
        fixture.detectChanges();
        expect(component['itemCount']()).toBe(AI_ITEM_COUNT);
    });

    it('should handle aiSessions with null items', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            items: [{}],
            aiSessions: [{ items: null }, null],
        });
        fixture.detectChanges();
        expect(component['itemCount']()).toBe(1);
    });
});

describe('MealCardComponent cover image', () => {
    it('should compute coverImage with meal type stub when no imageUrl', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, imageUrl: null, mealType: 'LUNCH' });
        fixture.detectChanges();
        expect(component['coverImage']()).toBe('assets/images/stubs/meals/lunch.svg');
    });

    it('should use item image as cover when no meal image exists', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            imageUrl: null,
            items: [{ product: { imageUrl: 'https://example.com/product.jpg', name: 'Product' } }],
        });
        fixture.detectChanges();

        expect(component['coverImage']()).toBe('https://example.com/product.jpg');
        expect(component['collageImages']()).toEqual([]);
        expect(component['hasPreviewImage']()).toBe(true);
    });

    it('should compute coverImage as fallback when no imageUrl and no mealType', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, imageUrl: null, mealType: null });
        fixture.detectChanges();
        expect(component['coverImage']()).toBe('assets/images/stubs/meals/other.svg');
    });
});

describe('MealCardComponent collage images', () => {
    it('shows the full unique gallery count, not just the four collage tiles', async () => {
        const { fixture, el } = await setupMealCardAsync();
        const items = Array.from({ length: AI_ITEM_COUNT }, (_, index) => ({ product: { imageUrl: `/photo-${index}.jpg` } }));
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, items, aiSessions: [{ imageUrl: '/photo-0.jpg' }] });
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__photo-count')?.textContent.trim()).toBe(String(AI_ITEM_COUNT));
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, items, imageUrl: '/cover.jpg' });
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__photo-count')).toBeNull();
    });

    it('should build collage images from product and recipe items', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', createItemCollageMeal());
        fixture.detectChanges();

        expect(component['coverImage']()).toBeNull();
        expect(component['collageImages']()).toEqual([
            { url: 'https://example.com/product.jpg', alt: 'Product' },
            { url: 'https://example.com/recipe.jpg', alt: 'Recipe' },
        ]);
        expect(component['hasPreviewImage']()).toBe(true);
    });

    it('should open collage preview when meal uses item collage images', async () => {
        const { component, dialogService, fixture } = await setupMealCardAsync();
        const dialogRef = Object.create(null) as ReturnType<FdUiDialogService['open']>;
        const openSpy = vi.spyOn(dialogService, 'open').mockImplementation(() => dialogRef);
        fixture.componentRef.setInput('meal', createItemCollageMeal());
        fixture.detectChanges();

        component['previewCardImage']();

        const call = requiredItem(openSpy.mock.calls, 0);
        const data = call[1]?.data as FdUiImagePreviewDialogData | undefined;

        expect(data?.imageUrl).toBeUndefined();
        expect(data?.collageImages).toEqual([
            { url: 'https://example.com/product.jpg', alt: 'Product' },
            { url: 'https://example.com/recipe.jpg', alt: 'Recipe' },
        ]);
    });

    it('should build collage images from multiple AI session images', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            imageUrl: null,
            aiSessions: [
                { imageUrl: 'https://example.com/ai-meal-1.jpg', notes: 'First photo', items: [{}] },
                { imageUrl: 'https://example.com/ai-meal-2.jpg', notes: 'Second photo', items: [{}] },
            ],
        });
        fixture.detectChanges();

        expect(component['coverImage']()).toBeNull();
        expect(component['collageImages']()).toEqual([
            { url: 'https://example.com/ai-meal-1.jpg', alt: 'First photo' },
            { url: 'https://example.com/ai-meal-2.jpg', alt: 'Second photo' },
        ]);
        expect(component['hasPreviewImage']()).toBe(true);
    });
});

describe('MealCardComponent collage ownership', () => {
    it('ignores the mounted collage preview after a refreshed meal loses its item photos', async () => {
        const { component, dialogService, el, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', createItemCollageMeal());
        fixture.detectChanges();
        const preview = vi.spyOn(dialogService, 'open');
        const opened = vi.fn();
        component.open.subscribe(opened);

        const thumbnail = el.querySelector<HTMLElement>('.entity-card__thumb[role="button"]');
        if (thumbnail === null) {
            throw new Error('Expected the meal collage to be interactive');
        }
        expect(thumbnail.querySelector('.entity-card__collage')).not.toBeNull();

        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, imageUrl: null });
        expect(thumbnail.isConnected).toBe(true);
        expect(thumbnail.getAttribute('role')).toBe('button');
        thumbnail.click();

        expect(preview).not.toHaveBeenCalled();
        expect(opened).not.toHaveBeenCalled();
        fixture.detectChanges();
        expect(el.querySelector('.entity-card__collage')).toBeNull();
        expect(el.querySelector('.entity-card__thumb img')?.getAttribute('src')).toBe('assets/images/stubs/meals/lunch.svg');
        expect(el.querySelector('.entity-card__thumb[role="button"]')).toBeNull();
    });
});

describe('MealCardComponent AI images', () => {
    it('should use AI session image when meal imageUrl is empty', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            imageUrl: null,
            aiSessions: [{ imageUrl: 'https://example.com/ai-meal.jpg', items: [{}] }],
        });
        fixture.detectChanges();
        expect(component['coverImage']()).toBe('https://example.com/ai-meal.jpg');
        expect(component['collageImages']()).toEqual([]);
        expect(component['hasPreviewImage']()).toBe(true);
    });

    it('should keep explicit meal image over AI collage images', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            imageUrl: 'https://example.com/meal-cover.jpg',
            aiSessions: [
                { imageUrl: 'https://example.com/ai-meal-1.jpg', items: [{}] },
                { imageUrl: 'https://example.com/ai-meal-2.jpg', items: [{}] },
            ],
        });
        fixture.detectChanges();

        expect(component['coverImage']()).toBe('https://example.com/meal-cover.jpg');
        expect(component['collageImages']()).toEqual([]);
    });
});

describe('MealCardComponent quality', () => {
    it('should display quality score progress', async () => {
        const { el, fixture } = await setupMealCardAsync();
        fixture.detectChanges();

        const labelEl = el.querySelector('.entity-card__quality-label');
        const valueEl = el.querySelector('.entity-card__quality-value');
        const fillEl = el.querySelector<HTMLElement>('.entity-card__quality-fill');

        expect(labelEl?.textContent.trim()).toBe('PRODUCT_CARD.QUALITY_SCORE');
        expect(valueEl?.textContent.trim()).toBe('42');
        expect(fillEl?.style.width).toBe('42%');
    });

    it('should apply red quality fill class for low quality score', async () => {
        const { el, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            qualityScore: 26,
            qualityGrade: 'red',
        });
        fixture.detectChanges();

        const fillEl = el.querySelector<HTMLElement>('.entity-card__quality-fill');

        expect(fillEl?.classList.contains('entity-card__quality-fill--red')).toBe(true);
        expect(fillEl?.style.width).toBe('26%');
    });
});

function createItemCollageMeal(): MealCardItem {
    return {
        ...MOCK_MEAL,
        imageUrl: null,
        items: [
            { product: { imageUrl: 'https://example.com/product.jpg', name: 'Product' } },
            { recipe: { imageUrl: 'https://example.com/recipe.jpg', name: 'Recipe' } },
        ],
    };
}

describe('MealCardComponent item description', () => {
    it('counts accepted water and legacy entries but excludes rejected estimates from the description', async () => {
        const { component, fixture } = await setupMealCardAsync();
        const items = [{ nameEn: 'Soup', resolution: 'Rejected' }, { nameEn: 'Water', resolution: 'Accepted' }, { nameEn: 'Tea' }];
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, items: [], aiSessions: [{ items }] });

        expect(component['description']()).toBe('Water, Tea');
        expect(component['itemCount']()).toBe(items.length - 1);
        expect(requiredItem(items, 0).nameEn).toBe('Soup');
    });

    it('capitalizes recognized names without changing their remaining spelling or stored values', async () => {
        const { component, fixture } = await setupMealCardAsync();
        const recognizedItems = [{ nameLocal: '  груша  ' }, { nameEn: 'iPhone-shaped cake' }, { nameEn: 'BBQ chicken' }];
        fixture.componentRef.setInput('meal', { ...MOCK_MEAL, items: [], aiSessions: [{ items: recognizedItems }] });

        expect(component['description']()).toBe('Груша, IPhone-shaped cake, BBQ chicken');
        expect(requiredItem(recognizedItems, 0).nameLocal).toBe('  груша  ');
    });

    it('summarizes manual and recognized food names', async () => {
        const { component, fixture } = await setupMealCardAsync();
        fixture.componentRef.setInput('meal', {
            ...MOCK_MEAL,
            items: [{ product: { name: 'Rice' } }],
            aiSessions: [{ items: [{ nameEn: 'Chicken', nameLocal: 'Курица' }] }],
        });
        expect(component['description']()).toBe('Rice, Курица');
    });
});

describe('Meal card photo and favorite controls', () => {
    it('opens the selected cover photo through its native control without opening the meal', async () => {
        const { fixture, el, component, dialogService } = await setupMealCardAsync();
        const photoUrl = '/meal-cover.jpg';
        const openedMeal = vi.fn();
        const dialogRef = Object.create(null) as ReturnType<FdUiDialogService['open']>;
        const preview = vi.spyOn(dialogService, 'open').mockReturnValue(dialogRef);
        component.open.subscribe(openedMeal);
        fixture.componentRef.setInput('meal', { ...createItemCollageMeal(), imageUrl: photoUrl });
        fixture.detectChanges();
        const cover = el.querySelector<HTMLElement>('.entity-card__thumb[role="button"]');

        cover?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

        expect(preview).toHaveBeenCalledOnce();
        expect(preview.mock.calls[0]?.[1]?.data).toMatchObject({ imageUrl: photoUrl, collageImages: [] });
        expect(openedMeal).not.toHaveBeenCalled();
    });

    it('suppresses a repeat favorite click when loading starts ahead of the next render', async () => {
        const { fixture, el, component } = await setupMealCardAsync();
        const toggle = vi.fn();
        const open = vi.fn();
        component.favoriteToggle.subscribe(toggle);
        component.open.subscribe(open);
        fixture.detectChanges();
        const button = el.querySelector<HTMLButtonElement>('.entity-card__favorite-button');

        expect(button?.disabled).toBe(false);
        button?.click();
        expect(toggle).toHaveBeenCalledOnce();

        fixture.componentRef.setInput('favoriteLoading', true);
        button?.click();
        expect(toggle).toHaveBeenCalledOnce();
        fixture.detectChanges();
        expect(button?.disabled).toBe(true);

        fixture.componentRef.setInput('favoriteLoading', false);
        fixture.detectChanges();
        button?.click();

        expect(toggle).toHaveBeenCalledTimes(2);
        expect(open).not.toHaveBeenCalled();
    });
});
