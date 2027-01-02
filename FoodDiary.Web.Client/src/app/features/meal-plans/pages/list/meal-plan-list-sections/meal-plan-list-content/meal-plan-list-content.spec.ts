import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const TEST_PLAN_DURATION_DAYS = 7;

import { provideTranslateTesting } from '../../../../../../../testing/translate-testing.module';
import { entityId } from '../../../../../../shared/models/semantics/entity-id';
import type { MealPlanCardViewModel } from '../../../../lib/meal-plan-view.mapper';
import { planDurationDaysFromStored } from '../../../../models/meal-plan-values';
import { MealPlanListContentComponent } from './meal-plan-list-content';

beforeEach(() => {
    TestBed.configureTestingModule({
        imports: [MealPlanListContentComponent],
        providers: [provideTranslateTesting(), provideRouter([])],
    });
});

describe('MealPlanListContentComponent', () => {
    it('counts recipes and individual products together when meals per day are not known', () => {
        const fixture = createComponent({ plans: [{ ...createPlanCard(), totalRecipes: 1, totalProducts: 1 }] });
        expect(getElement(fixture).textContent).toContain('MEAL_PLANS.FOODS_OTHER');
        expect(getElement(fixture).textContent).not.toContain('MEAL_PLANS.RECIPES_ONE');
    });

    it('opens the saved copy for an inactive catalog card even if its template has changed', () => {
        const card = { ...createPlanCard(), savedPlanId: entityId<'meal-plan'>('mine'), isActive: false };
        const fixture = createComponent({ plans: [card] });
        const link = getElement(fixture).querySelector('a');
        expect(link?.getAttribute('href')).toBe('/meal-plans/mine?catalog=1');
    });

    it('renders empty state when there are no plans', () => {
        const fixture = createComponent({ plans: [] });
        const element = getElement(fixture);

        expect(element.querySelector('.meal-plans-list__empty')).not.toBeNull();
        expect(element.querySelector('.meal-plan-card')).toBeNull();
    });

    it.each([true, false])('links the plan and handles bookmarks separately with isCurated=%s', isCurated => {
        const fixture = createComponent({ plans: [{ ...createPlanCard(), isCurated }] });
        const element = getElement(fixture);
        const toggle = vi.fn();
        fixture.componentInstance.bookmarkToggle.subscribe(toggle);
        const button = element.querySelector('.meal-plan-card__bookmark button');
        if (!(button instanceof HTMLButtonElement)) {
            throw new Error('Missing bookmark');
        }
        expect(button.getAttribute('aria-pressed')).toBe(String(!isCurated));
        expect(button.closest('article.meal-plan-card.fd-ui-card-surface')).toBeInstanceOf(HTMLElement);
        expect(button.closest('a')).toBeNull();
        button.click();
        expect(toggle).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'plan-1' }));
        expect(element.querySelector('.meal-plan-card__name')?.textContent).toContain('Keto plan');
        expect(element.querySelector('a')?.getAttribute('href')).toBe('/meal-plans/plan-1?catalog=1');
    });
});

describe('Loading meal plans', () => {
    it('renders a non-interactive skeleton during the initial request', () => {
        const fixture = createComponent({ isLoading: true, hasResult: false, plans: [] });
        const element = getElement(fixture);

        expect(element.querySelector('.meal-plans-list__loading')).not.toBeNull();
        expect(element.querySelector('fd-page-skeleton [inert] fd-skeleton')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('.meal-plans-list__loading .meal-plan-card.fd-ui-card-surface')).toBeInstanceOf(HTMLDivElement);
        expect(element.querySelector('button,a')).toBeNull();
    });

    it('keeps navigation available but blocks duplicate bookmarks during a refresh', () => {
        const fixture = createComponent({ isLoading: true });
        const element = getElement(fixture);
        expect(element.querySelector('fd-ui-card [aria-busy="true"] a[href]')).toBeInstanceOf(HTMLAnchorElement);
        expect(element.querySelector('[inert] a')).toBeNull();
        expect(element.querySelector('fd-ui-loader [role="status"]')).toBeInstanceOf(HTMLElement);
        expect(element.querySelector('button:disabled')).toBeInstanceOf(HTMLButtonElement);
        expect(element.querySelector('fd-page-skeleton')).toBeNull();

        fixture.componentRef.setInput('plans', [{ ...createPlanCard(), id: entityId<'meal-plan'>('saved-2') }]);
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(element.querySelector('[inert], fd-ui-loader')).toBeNull();
        expect(element.querySelector('a')?.getAttribute('href')).toBe('/meal-plans/saved-2?catalog=1');
        expect(element.querySelector('button:enabled')).toBeInstanceOf(HTMLButtonElement);
    });

    it('keeps a resolved empty catalogue mounted while refreshing the same query', () => {
        const fixture = createComponent({ plans: [] });
        const element = getElement(fixture);
        const empty = element.querySelector('.meal-plans-list__empty');
        expect(empty).toBeInstanceOf(HTMLElement);
        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(element.querySelector('.meal-plans-list__empty')).toBe(empty);
        expect(element.querySelector('fd-page-skeleton')).toBeNull();
        expect(element.querySelectorAll('fd-ui-loader')).toHaveLength(1);
    });
});

describe('Meal plan covers', () => {
    it('shows meals per day and falls back to an illustrated plate if the photo fails', () => {
        const fixture = createComponent({ plans: [{ ...createPlanCard(), coverImageUrl: '/missing.jpg', mealsPerDay: 1 }] });
        const host = getElement(fixture);
        const photo = host.querySelector('img');
        if (!(photo instanceof HTMLImageElement)) {
            throw new Error('Missing meal plan cover');
        }
        expect(photo.getAttribute('src')).toBe('/missing.jpg');
        photo.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(photo.getAttribute('src')).toBe('/assets/images/meal-plans/plate-1.svg');
        photo.dispatchEvent(new Event('error'));
        fixture.detectChanges();
        expect(photo.getAttribute('src')).toBe('/assets/images/meal-plans/plate-1.svg');
        expect(host.textContent).toContain('MEAL_PLANS.CATALOG_UI.MEALS_ONE');
        expect(host.textContent).not.toContain('MEAL_PLANS.RECIPES');
    });
});

describe('Localized meal plan summaries', () => {
    it('updates calorie grouping when the interface language changes', () => {
        const fixture = createComponent();
        const element = getElement(fixture);
        const translateService = TestBed.inject(TranslateService);

        translateService.use('ru');
        fixture.detectChanges();
        expect(element.textContent).toContain('1\u00A0800');
        expect(element.textContent).not.toContain('1,800');
        translateService.use('en');
        fixture.detectChanges();
        expect(element.textContent).toContain('1,800');
        expect(element.textContent).not.toContain('2,000');
    });

    /* eslint-disable @typescript-eslint/no-magic-numbers -- Counts cover English and Russian plural boundaries. */
    it.each([
        ['en', 1, 'ONE'],
        ['en', 2, 'OTHER'],
        ['ru', 1, 'ONE'],
        ['ru', 2, 'FEW'],
        ['ru', 5, 'MANY'],
        ['ru', 11, 'MANY'],
        ['ru', 21, 'ONE'],
    ])('updates card plural labels for %s count %i', (language, count, category) => {
        const fixture = createComponent({
            plans: [{ ...createPlanCard(), durationDays: planDurationDaysFromStored(Number(count)), totalRecipes: Number(count) }],
        });
        TestBed.inject(TranslateService).use(String(language));
        fixture.detectChanges();
        const text = getElement(fixture).querySelector('.meal-plan-card__meta')?.textContent;
        expect(text).toContain(`MEAL_PLANS.DAYS_${category}`);
        expect(text).toContain(`MEAL_PLANS.RECIPES_${category}`);
    });
    /* eslint-enable @typescript-eslint/no-magic-numbers -- Restore the rule after plural boundary cases. */
});

function createComponent(
    overrides: Partial<{ isLoading: boolean; hasResult: boolean; plans: MealPlanCardViewModel[] }> = {},
): ComponentFixture<MealPlanListContentComponent> {
    const fixture = TestBed.createComponent(MealPlanListContentComponent);
    fixture.componentRef.setInput('hasResult', overrides.hasResult ?? true);
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('plans', overrides.plans ?? [createPlanCard()]);
    fixture.detectChanges();

    return fixture;
}

function getElement(fixture: ComponentFixture<MealPlanListContentComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
}

function createPlanCard(): MealPlanCardViewModel {
    return {
        id: entityId<'meal-plan'>('plan-1'),
        name: 'Keto plan',
        description: null,
        dietType: 'Keto',
        durationDays: planDurationDaysFromStored(TEST_PLAN_DURATION_DAYS),
        targetCaloriesPerDay: 2000,
        averageCaloriesPerDay: 1800,
        isCurated: true,
        totalRecipes: 21,
        dietTypeKey: 'MEAL_PLANS.DIET_TYPE.KETO',
    };
}
