import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { DayNutritionSummaryComponent } from '../../../../components/shared/day-nutrition-summary/day-nutrition-summary';
import { PublicAuthNavigationService } from '../../lib/public-auth-navigation.service';
import { HeroComponent } from './hero';

describe('HeroComponent hydration', () => {
    it('keeps sign-up available before hydration and starts chart playback only on request', async () => {
        const navigation = { navigateAsync: vi.fn().mockResolvedValue(void 0) };
        await TestBed.configureTestingModule({
            deferBlockBehavior: DeferBlockBehavior.Manual,
            imports: [HeroComponent],
            providers: [provideRouter([]), provideTranslateTesting(), { provide: PublicAuthNavigationService, useValue: navigation }],
        }).compileComponents();
        const fixture = TestBed.createComponent(HeroComponent);
        try {
            fixture.detectChanges();
            const element = fixture.nativeElement as HTMLElement;
            expect(element.querySelector('fd-day-nutrition-summary'), 'sample chart should wait for hydration').toBeNull();

            requiredItem(element.querySelectorAll<HTMLButtonElement>('.hero__cta--primary button'), 0).click();
            expect(navigation.navigateAsync).toHaveBeenCalledWith('register');

            const blocks = await fixture.getDeferBlocks();
            expect(blocks).toHaveLength(1);
            await requiredItem(blocks, 0).render(DeferBlockState.Complete);
            fixture.detectChanges();
            const chart = fixture.debugElement.query(By.directive(DayNutritionSummaryComponent)).injector.get(DayNutritionSummaryComponent);
            expect(chart.data()).toMatchObject({ mealCount: 5, dayKey: 'preview' });
            expect(chart.demo()).toBe(false);
            const control = requiredItem(element.querySelectorAll('.control'), 0);
            expect(control.getAttribute('data-mode')).toBe('REPLAY');
            requiredItem(control.querySelectorAll('button'), 0).click();
            fixture.detectChanges();
            expect(control.getAttribute('data-mode')).toBe('PAUSE');
        } finally {
            fixture.destroy();
        }
    });
});
