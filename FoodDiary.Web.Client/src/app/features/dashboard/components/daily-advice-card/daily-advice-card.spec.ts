import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { DailyAdvice } from '../../../../shared/models/daily-advice.data';
import { DailyAdviceCardComponent } from './daily-advice-card';

describe('DailyAdviceCardComponent', () => {
    it('renders the localized category after the advice, outside the heading', async () => {
        const { fixture } = await setupComponentAsync(createAdvice({ tag: '  Food-Safety ' }));

        fixture.detectChanges();

        const host = fixture.nativeElement as HTMLElement;
        const category = host.querySelector('.daily-advice-card__text + .daily-advice-card__category');
        expect(category?.querySelector(':scope > span')?.textContent).toBe('DASHBOARD.ADVICE_TAGS.FOOD-SAFETY');
        expect(category?.querySelector('fd-ui-icon')?.textContent).toContain('health_and_safety');
        expect(host.querySelector('[role="heading"]')?.textContent).toContain('DASHBOARD.ADVICE_TITLE');
    });

    it.each([null, createAdvice({ value: '   ' })])('renders an empty state for missing advice', async advice => {
        const { fixture } = await setupComponentAsync(advice);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('DASHBOARD.ADVICE_EMPTY');
        expect(host.querySelector('.daily-advice-card__category')).toBeNull();
    });

    it.each(['', '   ', 'unlisted-tag'])('omits missing or unknown category "%s" without hiding the advice', async tag => {
        const { fixture } = await setupComponentAsync(createAdvice({ tag }));
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        expect(host.textContent).toContain('Eat more vegetables');
        expect(host.querySelector('.daily-advice-card__category')).toBeNull();
    });

    it('hides the previous category while loading and shows new untagged advice without a category', async () => {
        const { fixture } = await setupComponentAsync(createAdvice());
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const advice = (): string | undefined => host.querySelector('.daily-advice-card__text')?.textContent.trim();
        const category = (): string | undefined => host.querySelector('.daily-advice-card__category > span')?.textContent.trim();
        expect(advice()).toBe('Eat more vegetables');
        expect(category()).toBe('DASHBOARD.ADVICE_TAGS.PLANT-FOODS');

        fixture.componentRef.setInput('isLoading', true);
        fixture.detectChanges();
        expect(host.textContent).toContain('DASHBOARD.ADVICE_LOADING');
        expect(host.querySelector('.daily-advice-card')?.getAttribute('aria-busy')).toBe('true');
        expect(category()).toBeUndefined();
        expect(advice()).toBeUndefined();

        fixture.componentRef.setInput('advice', createAdvice({ value: 'Take a short walk', tag: null }));
        fixture.componentRef.setInput('isLoading', false);
        fixture.detectChanges();
        expect(advice()).toBe('Take a short walk');
        expect(host.querySelector('.daily-advice-card')?.getAttribute('aria-busy')).toBe('false');
        expect(category()).toBeUndefined();
        expect(host.textContent).not.toContain('DASHBOARD.ADVICE_LOADING');
    });
});

async function setupComponentAsync(advice: DailyAdvice | null): Promise<{
    fixture: ComponentFixture<DailyAdviceCardComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [DailyAdviceCardComponent],
            providers: [provideTranslateTesting()],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(DailyAdviceCardComponent);
    fixture.componentRef.setInput('advice', advice);
    fixture.componentRef.setInput('isLoading', false);

    return { fixture };
}

function createAdvice(overrides: Partial<DailyAdvice> = {}): DailyAdvice {
    return {
        id: 'advice-1',
        locale: 'en',
        value: 'Eat more vegetables',
        tag: 'plant-foods',
        weight: 1,
        ...overrides,
    };
}
