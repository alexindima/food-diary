import { signal, type WritableSignal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { CatalogGoalsFacade } from '../../lib/catalog-goals.facade';
import type { CatalogNutrition } from '../../lib/catalog-nutrition';
import { CatalogBalanceComponent } from './catalog-balance';

const day = { calorieGoal: 1800, calories: 650, protein: 30, fat: 20, carbs: 80 };

async function renderBalanceAsync(): Promise<{
    fixture: ComponentFixture<CatalogBalanceComponent>;
    remaining: WritableSignal<CatalogNutrition | null | 'incomplete'>;
    incompleteDay: WritableSignal<boolean>;
    translate: TranslateService;
    host: HTMLElement;
}> {
    const remaining = signal<CatalogNutrition | null | 'incomplete'>(day);
    const incompleteDay = signal(false);
    TestBed.configureTestingModule({
        providers: [
            provideTranslateTesting(),
            {
                provide: CatalogGoalsFacade,
                useValue: { displayed: remaining, incompleteDay, loading: signal(false), failed: signal(false) },
            },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', {
        MEAL_TYPES: { LUNCH: 'Lunch' },
        PUBLIC_RECIPES: { CATALOG_UI: { SNACK_LIMIT: 'Snack up to {{value}} kcal' } },
    });
    await firstValueFrom(translate.use('en'));
    const fixture = TestBed.createComponent(CatalogBalanceComponent);
    fixture.componentRef.setInput('appLanguage', 'en');
    fixture.componentRef.setInput('match', true);
    fixture.componentRef.setInput('mealType', 'LUNCH');
    fixture.detectChanges();
    return { fixture, remaining, incompleteDay, translate, host: fixture.nativeElement as HTMLElement };
}

describe('CatalogBalanceComponent', () => {
    it('explains incomplete diary entries instead of suggesting that the user set new goals', async () => {
        const { fixture, remaining, incompleteDay, host } = await renderBalanceAsync();
        remaining.set('incomplete');
        incompleteDay.set(true);
        fixture.detectChanges();
        expect(host.querySelector('.balance-message')?.textContent).toContain('NUTRITION_COMPLETENESS.DAY_PARTIAL');
        expect(host.querySelector('.balance-values')).toBeNull();
        expect(host.querySelector('.meal-picker')).toBeNull();
    });

    it('offers a snack based on the dated goal and emits the selection without changing the daily balance', async () => {
        const { fixture, host } = await renderBalanceAsync();
        const selected = vi.fn();
        fixture.componentInstance.mealType.subscribe(selected);
        const picker = requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-select button'), 0);
        expect(picker.textContent).toContain('Lunch');
        picker.click();
        fixture.detectChanges();
        const snack = [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(option =>
            option.textContent.includes('Snack up to 180 kcal'),
        );
        expect(snack).toBeInstanceOf(HTMLButtonElement);
        snack?.click();
        fixture.detectChanges();
        expect(selected).toHaveBeenCalledExactlyOnceWith('SNACK');
        expect(picker.textContent).toContain('Snack up to 180 kcal');
        expect(host.querySelector('.energy strong')?.textContent).toBe('650');
    });

    it('localizes the effective snack cap and never shows a negative allowance', async () => {
        const { fixture, remaining, translate, host } = await renderBalanceAsync();
        fixture.componentRef.setInput('mealType', 'SNACK');
        remaining.set({ ...day, calories: 75.5 });
        fixture.detectChanges();
        const picker = requiredItem(host.querySelectorAll<HTMLButtonElement>('fd-ui-select button'), 0);
        expect(picker.textContent).toContain('Snack up to 75.5 kcal');
        translate.setTranslation('ru', { PUBLIC_RECIPES: { CATALOG_UI: { SNACK_LIMIT: 'Перекус до {{value}} ккал' } } });
        await firstValueFrom(translate.use('ru'));
        fixture.componentRef.setInput('appLanguage', 'ru');
        fixture.detectChanges();
        expect(picker.textContent).toContain('Перекус до 75,5 ккал');
        remaining.set({ ...day, calories: -20 });
        fixture.detectChanges();
        expect(picker.textContent).toContain('Перекус до 0 ккал');
    });

    it('only offers the meal picker while goal matching has a daily balance', async () => {
        const { fixture, remaining, host } = await renderBalanceAsync();
        fixture.componentRef.setInput('match', false);
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-select')).toBeNull();
        expect(host.querySelector('.energy strong')?.textContent).toBe('650');
        fixture.componentRef.setInput('match', true);
        remaining.set(null);
        fixture.detectChanges();
        expect(host.querySelector('fd-ui-select')).toBeNull();
        expect(host.querySelector('.balance-message')?.textContent).toContain('PUBLIC_RECIPES.CATALOG_UI.NO_GOALS');
    });
});
