import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, RouterLink } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { publicRecipeFixture } from '../../lib/public-recipe.test-helper';
import { PublicRecipeCardComponent } from './public-card';
import { PublicRecipeCardSkeletonComponent } from './public-card-skeleton';

function createCard(): ReturnType<typeof TestBed.createComponent<PublicRecipeCardComponent>> {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideTranslateTesting()] });
    const fixture = TestBed.createComponent(PublicRecipeCardComponent);
    fixture.componentRef.setInput('recipe', publicRecipeFixture());
    fixture.detectChanges();
    return fixture;
}

describe('PublicRecipeCardComponent actions and nutrition', () => {
    it('keeps the favorite button separate from the recipe link and disables duplicate clicks', () => {
        const fixture = createCard();
        const requested = vi.fn();
        fixture.componentInstance.favoriteRequested.subscribe(requested);
        const element = fixture.nativeElement as HTMLElement;
        const button = element.querySelector<HTMLButtonElement>('.catalog-favorite button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected a favorite action');
        }
        expect(button.closest('a')).toBeNull();
        button.click();
        expect(requested).toHaveBeenCalledTimes(1);
        fixture.componentRef.setInput('busy', true);
        fixture.componentRef.setInput('saved', true);
        fixture.detectChanges();
        expect(button.disabled).toBe(true);
        expect(button.getAttribute('aria-label')).toBe('PUBLIC_RECIPES.UNSAVE');
        expect(button.getAttribute('aria-pressed')).toBe('true');
    });

    it('shows unknown nutrition as missing data while preserving the partial-calculation explanation', () => {
        const fixture = createCard();
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), totalCalories: null });
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.catalog-calories')?.textContent).toContain('PUBLIC_RECIPES.NO_NUTRITION');
        expect(element.querySelector('[aria-label="PUBLIC_RECIPES.PARTIAL"]')).toBeInstanceOf(HTMLButtonElement);
    });
});

it('passes the chosen recommendation to the details screen without putting it in a shared link', () => {
    const fixture = createCard();
    const recommendedPortions = 0.75;
    fixture.componentRef.setInput('recipe', {
        ...publicRecipeFixture(),
        missingIngredientCount: 0,
        recommendedPortions,
        servingRevision: 'shown',
    });
    fixture.componentRef.setInput('portions', recommendedPortions);
    fixture.componentRef.setInput('allowAdd', true);
    fixture.detectChanges();
    const link = fixture.debugElement.query(By.directive(RouterLink)).injector.get(RouterLink);
    expect(link.info).toEqual({ recipeId: 'recipe', servingRevision: 'shown', recommendedPortions });
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.catalog-card-link')?.getAttribute('href')).toBe('/explore/recipe');
    expect(link.state).toBeUndefined();
    fixture.componentRef.setInput('allowAdd', false);
    fixture.detectChanges();
    expect(link.info).toBeUndefined();
});

describe('PublicRecipeCardComponent portion actions', () => {
    it('keeps the portion action separate from the link and updates the entire card for a half serving', () => {
        const fixture = createCard();
        const requested = vi.fn();
        fixture.componentInstance.portionRequested.subscribe(requested);
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), missingIngredientCount: 0 });
        fixture.componentRef.setInput('remaining', { calories: 100, protein: 5, fat: 3, carbs: 10 });
        fixture.componentRef.setInput('allowAdd', true);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.catalog-card-link')?.getAttribute('href')).toBe('/explore/recipe');
        expect(element.querySelector('.catalog-result .matched')?.textContent).toContain('PUBLIC_RECIPES.CARD.PROTEIN_MET');
        expect(element.querySelector('.catalog-portion')).toBeNull();
        const action = element.querySelector('.catalog-add:not([hidden]) button');
        if (!(action instanceof HTMLButtonElement)) {
            throw new Error('Expected an add action');
        }
        expect(action.closest('a')).toBeNull();
        action.click();
        expect(requested).toHaveBeenCalledOnce();
        const half = 0.5;
        fixture.componentRef.setInput('portions', half);
        fixture.detectChanges();
        expect(element.querySelector('.catalog-portion')?.textContent).toContain('PUBLIC_RECIPES.CARD.PORTION');
        expect(element.querySelector('.catalog-calories')?.textContent).toContain('50');
        expect(element.querySelector('.protein')?.textContent).toMatch(/2[.,]5/);
        expect(element.querySelector('.catalog-result')?.textContent).toContain('PUBLIC_RECIPES.CARD.PROTEIN_COVERAGE');
        expect(element.querySelector('.catalog-result .matched')).toBeNull();
    });

    it('keeps the footer and disables adding during portion selection without goal matching', () => {
        const fixture = createCard();
        const requested = vi.fn();
        fixture.componentInstance.portionRequested.subscribe(requested);
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), missingIngredientCount: 0 });
        fixture.componentRef.setInput('allowAdd', true);
        fixture.componentRef.setInput('addDisabled', true);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const button = element.querySelector('.catalog-add:not([hidden]) button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Expected a visible portion action');
        }
        expect(element.querySelector('.catalog-result:not([hidden])')?.textContent).toContain('PUBLIC_RECIPES.PER_SERVING');
        expect(button.disabled).toBe(true);
        button.click();
        expect(requested).not.toHaveBeenCalled();
        fixture.componentRef.setInput('addDisabled', false);
        fixture.detectChanges();
        button.click();
        expect(requested).toHaveBeenCalledOnce();
    });

    it('keeps incomplete recipes available for reading without suggesting diary portions or a goal match', () => {
        const fixture = createCard();
        fixture.componentRef.setInput('remaining', { calories: 450, protein: 4, fat: 3, carbs: 20 });
        fixture.componentRef.setInput('allowAdd', true);
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.catalog-card-link')).toBeInstanceOf(HTMLAnchorElement);
        expect(element.querySelector('.catalog-result[hidden]')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('.catalog-add:not([hidden])')).toBeNull();
        expect(element.querySelector('.catalog-macros')).toBeNull();
    });
});

describe('PublicRecipeCardComponent serving hints', () => {
    const balance = { calories: 200, protein: 5, fat: 4, carbs: 10 };
    it.each([
        { remaining: { protein: 20 }, label: 'PROTEIN_COVERAGE', amount: 25 },
        { remaining: { protein: 25 }, label: 'PROTEIN_COVERAGE', amount: 20 },
        { remaining: { protein: 50 }, label: 'CALORIES_LEFT', amount: 100 },
        { remaining: { protein: 50, calories: 1200 }, label: 'PROTEIN_LEFT', amount: 45 },
        { remaining: { protein: 0 }, label: 'CALORIES_LEFT', amount: 100 },
        { remaining: { protein: -5 }, label: 'CALORIES_LEFT', amount: 100 },
        { remaining: { calories: -10 }, label: 'CALORIES_OVER', amount: 110 },
        { remaining: { fat: -1 }, label: 'FAT_OVER', amount: 3.5 },
        { remaining: { carbs: -4 }, label: 'CARBS_OVER', amount: 14 },
        { remaining: { carbs: 9, protein: 10 }, label: 'CARBS_OVER', amount: 1 },
    ])('shows $label with the projected amount for $remaining', async ({ remaining, label, amount }) => {
        const fixture = createCard();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { PUBLIC_RECIPES: { CARD: { [label]: 'amount {{value}}' } } });
        await firstValueFrom(translate.use('en'));
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), missingIngredientCount: 0 });
        fixture.componentRef.setInput('remaining', { ...balance, ...remaining });
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        const hint = element.querySelector('.catalog-result span');
        expect(hint?.textContent.trim().endsWith(`amount ${amount}`)).toBe(true);
        expect(hint?.classList.contains('over')).toBe(label.endsWith('_OVER'));
    });

    it('avoids an excess of zero at display precision and clears the hint when matching is disabled', () => {
        const fixture = createCard();
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), missingIngredientCount: 0 });
        fixture.componentRef.setInput('remaining', { ...balance, calories: 99.99, fat: 2.4999, protein: 0 });
        fixture.detectChanges();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.catalog-result .matched')?.textContent).toContain('PUBLIC_RECIPES.CARD.CALORIES_MET');
        fixture.componentRef.setInput('remaining', null);
        fixture.detectChanges();
        expect(element.querySelector('.catalog-result[hidden]')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('.catalog-result .matched')).toBeNull();
    });
});

describe('PublicRecipeCardComponent loading and covers', () => {
    it('keeps the loading card inert and reserves a footer for personalized results', () => {
        const fixture = TestBed.createComponent(PublicRecipeCardSkeletonComponent);
        fixture.componentRef.setInput('showFooter', true);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.querySelector('.catalog-card[aria-hidden="true"]')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('.catalog-result:not([hidden]) fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(host.querySelector('a,button')).toBeNull();
    });

    it('loads only the prioritized cover eagerly', () => {
        const fixture = createCard();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('img')?.getAttribute('loading')).toBe('lazy');
        fixture.componentRef.setInput('priority', true);
        fixture.detectChanges();
        expect(element.querySelector('img')?.getAttribute('loading')).toBe('eager');
    });
    it('replaces a failed cover and retries when the image URL changes', () => {
        const fixture = createCard();
        const element = fixture.nativeElement as HTMLElement;
        expect(element.querySelector('.catalog-cover--loading')).not.toBeNull();
        element.querySelector('img')?.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(element.querySelector('img')).toBeNull();
        expect(element.querySelector('.catalog-placeholder')).not.toBeNull();
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), imageUrl: 'https://test/new.jpg' });
        fixture.detectChanges();
        expect(element.querySelector('.catalog-cover--loading')).not.toBeNull();
        element.querySelector('img')?.dispatchEvent(new Event('load'));
        fixture.detectChanges();
        expect(element.querySelector('.catalog-cover--loading')).toBeNull();
        expect(element.querySelector('.catalog-image--loaded')).not.toBeNull();
    });
});

describe('Public recipe time', () => {
    it.each([
        { cookTime: null, prepTime: 10 },
        { prepTime: null, cookTime: 10 },
    ])('shows the available time for %o', timing => {
        const fixture = createCard();
        fixture.componentRef.setInput('recipe', { ...publicRecipeFixture(), ...timing });
        expect(fixture.componentInstance['time']()).toBe(timing.cookTime ?? timing.prepTime);
    });
});
