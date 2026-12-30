import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import en from '../../../../../../../assets/i18n/en/seo.json';
import ru from '../../../../../../../assets/i18n/ru/seo.json';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PublicLocaleChange } from '../../../lib/public-locale-change';
import { PortionExampleComponent } from './portion-example';

async function renderAsync(lang: 'ru' | 'en'): Promise<RouterTestingHarness> {
    const routes = ['calorie-counter', 'ru/calorie-counter'].map(path => ({
        path,
        component: PortionExampleComponent,
        data: { topic: 'CALORIE_COUNTER_PAGE' },
    }));
    TestBed.configureTestingModule({
        providers: [provideTranslateTesting({ lang }), provideRouter(routes, withComponentInputBinding())],
    });
    TestBed.inject(TranslateService).setTranslation(lang, lang === 'ru' ? ru : en);
    return RouterTestingHarness.create(lang === 'ru' ? '/ru/calorie-counter' : '/calorie-counter');
}

function weightField(harness: RouterTestingHarness): HTMLInputElement {
    const field = harness.routeNativeElement?.querySelector('input');
    if (!(field instanceof HTMLInputElement)) {
        throw new Error('Missing serving weight');
    }
    return field;
}

function enter(harness: RouterTestingHarness, text: string): void {
    const field = weightField(harness);
    field.value = text;
    field.dispatchEvent(new Event('input', { bubbles: true }));
    harness.detectChanges();
}

describe('Calorie counter example', () => {
    it.each(['en', 'ru'] as const)('keeps out-of-range and fractional weights visible in %s until corrected', async lang => {
        const harness = await renderAsync(lang);
        const copy = lang === 'ru' ? ru : en;
        const root = harness.routeNativeElement;
        if (!(root instanceof HTMLElement)) {
            throw new Error('Missing calorie counter');
        }
        const field = weightField(harness);
        for (const text of ['0', '2000', '25.5', '']) {
            enter(harness, text);
            expect(field.value).toBe(text);
            expect(field.getAttribute('aria-invalid')).toBe('true');
            expect(root.querySelector('[role="alert"]')?.textContent).toBe(copy.SEO_PAGE.WEIGHT_HINT);
            expect(root.querySelectorAll('.quantity button:disabled')).toHaveLength(2);
            expect(root.querySelector('.sum')).toBeNull();
        }
        enter(harness, '150');
        expect(field.getAttribute('aria-invalid')).toBeNull();
        expect(root.querySelector('.sum')?.textContent).toContain('252');
    });

    it('carries grams in memory only for the language switch', async () => {
        const harness = await renderAsync('ru');
        const router = TestBed.inject(Router);
        enter(harness, '450');
        await router.navigateByUrl('/calorie-counter', { info: new PublicLocaleChange() });
        harness.detectChanges();
        expect(weightField(harness).value).toBe('450');
        expect(harness.routeNativeElement?.querySelector('.sum')?.textContent).toContain('756');
        await harness.navigateByUrl('/ru/calorie-counter');
        expect(weightField(harness).value).toBe('300');
    });
});
