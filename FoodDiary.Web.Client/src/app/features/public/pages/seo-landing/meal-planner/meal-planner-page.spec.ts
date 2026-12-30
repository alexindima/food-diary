import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../../../assets/i18n/en/seo.json';
import ru from '../../../../../../../assets/i18n/ru/seo.json';
import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PUBLIC_SEO_LANDING_ROUTES } from '../../../../../config/public-seo-landing-routes.config';
import { localizedPublicPath, type PublicSiteLocale } from '../../../../../config/public-site-paths';
import { PublicAuthDialogService } from '../../../lib/public-auth-dialog.service';
import { MealPlannerPageComponent } from './meal-planner-page';

const maxServings = 8;
const dinnerCount = 3;
const questionCount = 4;

async function renderAsync(
    lang: PublicSiteLocale,
): Promise<{ root: HTMLElement; click: (selector: string) => void; harness: RouterTestingHarness }> {
    const path = localizedPublicPath('/meal-planner', lang);
    const seoPage = PUBLIC_SEO_LANDING_ROUTES.find(page => page.path === 'meal-planner');
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting({ lang }),
            provideRouter([{ path: path.slice(1), component: MealPlannerPageComponent, data: { seoPage } }], withComponentInputBinding()),
        ],
    });
    TestBed.inject(TranslateService).setTranslation(lang, lang === 'ru' ? ru : en);
    const harness = await RouterTestingHarness.create(path);
    const root = harness.routeNativeElement;
    if (!(root instanceof HTMLElement)) {
        throw new Error('Missing planner route');
    }
    const click = (selector: string): void => {
        const target = root.querySelector(selector);
        if (!(target instanceof HTMLButtonElement || target instanceof HTMLInputElement)) {
            throw new Error(`Missing control: ${selector}`);
        }
        target.click();
        harness.detectChanges();
    };
    return { root, click, harness };
}

describe('MealPlannerPageComponent', () => {
    it.each(['ru', 'en'] as const)('keeps localized content, related pages and signup on the %s route', async lang => {
        const { root } = await renderAsync(lang);
        const translations = lang === 'ru' ? ru : en;
        const copy = translations.MEAL_PLANNER_PAGE;
        expect(root.querySelectorAll('h1')).toHaveLength(1);
        expect(root.querySelector('h1')?.textContent).toContain(copy.TITLE_ACCENT);
        const image = root.querySelector('fd-product-screen img');
        expect(image?.getAttribute('src')).toContain(`plan-${lang}.webp`);
        expect(image?.getAttribute('alt')).toBe(translations.SEO_PAGE.SCREENS.PLAN.ALT);
        expect(root.querySelector('#planner-example')?.textContent).toContain(copy.DEMO.TITLE);
        expect(root.querySelectorAll('details summary')).toHaveLength(questionCount);
        expect(root.querySelector('summary')?.textContent).toContain(copy.FAQ.ITEMS.WEEK.QUESTION);
        expect(root.querySelectorAll('.meal img')).toHaveLength(dinnerCount);
        expect(root.querySelector('.dish')?.textContent).toContain(copy.DEMO.DISHES.BOWL);
        expect(root.querySelector('.related a')?.getAttribute('href')).toBe(localizedPublicPath('/nutrition-planner', lang));
        const dialog = vi.spyOn(TestBed.inject(PublicAuthDialogService), 'openAsync').mockResolvedValue({ afterClosed: () => of(null) });
        root.querySelector<HTMLButtonElement>('.start button')?.click();
        expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ mode: 'register', returnUrl: '/meal-plans' }));
        expect(TestBed.inject(Router).url).toBe(localizedPublicPath('/meal-planner', lang));
    });

    it('combines shared ingredients, swaps a dinner and resets ticks only on changed quantities', async () => {
        const { root, click } = await renderAsync('en');
        const toggle = '.toggle button';
        click(toggle);
        expect(requiredItem(root.querySelectorAll('.groceries input'), 0).id).toBe('grocery-CHICKEN');
        expect(root.textContent).toContain(en.MEAL_PLANNER_PAGE.DEMO.UPDATE_HINT);
        expect(root.querySelectorAll('#grocery-CHICKEN')).toHaveLength(1);
        expect(root.querySelector('[for="grocery-CHICKEN"] b')?.textContent).toBe('400 g');
        expect(root.querySelector('[for="grocery-CHICKEN"] .parts')?.textContent).toContain('200 + 200');
        click('#grocery-CHICKEN');
        expect(root.querySelector('.remaining')?.textContent).toContain('8');
        click('#grocery-AVOCADO');
        click(toggle);
        click('.meal button');
        expect(root.querySelector('.dish strong')?.textContent).toBe('Greek yogurt with granola');
        click(toggle);
        expect(root.querySelector('#grocery-SALMON')).toBeNull();
        expect(root.querySelector('[for="grocery-GRANOLA"] b')?.textContent).toBe('90 g');
        expect(root.querySelector<HTMLInputElement>('#grocery-CHICKEN')?.checked).toBe(true);
        expect(root.querySelector<HTMLInputElement>('#grocery-AVOCADO')?.checked).toBe(false);
        click('.servings fd-ui-button:last-child button');
        expect(root.querySelector('[for="grocery-CHICKEN"] b')?.textContent).toBe('600 g');
        expect(root.querySelector<HTMLInputElement>('#grocery-CHICKEN')?.checked).toBe(false);
    });

    it('bounds servings and announces the appropriate Russian plural', async () => {
        const { root, click } = await renderAsync('ru');
        const controls = root.querySelectorAll<HTMLButtonElement>('.servings button');
        const count = root.querySelector('output');
        expect(count?.textContent).toBe('2 порции');
        click('.servings button');
        expect(count?.textContent).toBe('1 порция');
        expect(requiredItem(controls, 0).disabled).toBe(true);
        for (let i = 1; i < maxServings; i++) {
            click('.servings fd-ui-button:last-child button');
        }
        expect(count?.textContent).toBe('8 порций');
        expect(requiredItem(controls, 1).disabled).toBe(true);
    });
});
