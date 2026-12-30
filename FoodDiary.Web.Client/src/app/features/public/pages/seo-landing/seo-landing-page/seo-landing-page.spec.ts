import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PublicAuthDialogService } from '../../../lib/public-auth-dialog.service';
import { SeoLandingPageComponent } from './seo-landing-page';

describe('SeoLandingPageComponent', () => {
    it.each([
        ['NUTRITION_DIARY_PAGE', '940', '1144'],
        ['MEAL_TRACKER_PAGE', '1356', '1144'],
    ] as const)('applies the %s hero action in one click and reverses it', (baseKey, changed, original) => {
        TestBed.configureTestingModule({ imports: [SeoLandingPageComponent], providers: [provideTranslateTesting(), provideRouter([])] });
        const fixture = TestBed.createComponent(SeoLandingPageComponent);
        fixture.componentRef.setInput('seoPage', { baseKey, featureKeys: [], stepKeys: [], faqKeys: [], relatedPaths: [] });
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const action = root.querySelector('.seo-landing__actions fd-ui-button:last-child button');
        const example = root.querySelector('.example');
        if (!(action instanceof HTMLButtonElement) || !(example instanceof HTMLElement)) {
            throw new Error('Missing secondary action or sample');
        }
        example.scrollIntoView = vi.fn();
        action.click();
        fixture.detectChanges();
        expect(root.querySelector('.total')?.textContent).toContain(changed);
        if (baseKey === 'MEAL_TRACKER_PAGE') {
            expect(action.textContent).toContain('SEO_PAGE.REMOVE_SNACK');
            expect(root.querySelector('li.changed')?.textContent).toContain('16:15');
            expect(root.querySelector('[role=radio][aria-checked=true]')).toBe(root.ownerDocument.activeElement);
        } else {
            expect(root.querySelector('.comparison')?.textContent).toContain('SEO_PAGE.SOUP');
        }
        action.click();
        fixture.detectChanges();
        expect(root.querySelector('.total')?.textContent).toContain(original);
        expect(root.querySelector('.total small:not([hidden])')).toBeNull();
    });

    it('uses the routed page content and links registration to the same locale', async () => {
        TestBed.configureTestingModule({
            imports: [SeoLandingPageComponent],
            providers: [
                provideTranslateTesting(),
                provideRouter(
                    [
                        {
                            path: 'ru/calorie-counter',
                            component: SeoLandingPageComponent,
                            data: {
                                seoPage: {
                                    baseKey: 'CALORIE_COUNTER_PAGE',
                                    featureKeys: [],
                                    stepKeys: [],
                                    faqKeys: [],
                                    relatedPaths: [],
                                },
                            },
                        },
                    ],
                    withComponentInputBinding(),
                ),
            ],
        });
        await TestBed.compileComponents();
        const harness = await RouterTestingHarness.create('/ru/calorie-counter');

        const root = harness.routeNativeElement;
        if (root === null) {
            throw new Error('Expected a public landing page');
        }
        expect(root.querySelector('h1')?.textContent.trim()).toBe('CALORIE_COUNTER_PAGE.TITLE CALORIE_COUNTER_PAGE.ACCENT');
        const router = TestBed.inject(Router);
        const dialog = vi.spyOn(TestBed.inject(PublicAuthDialogService), 'openAsync').mockResolvedValue({ afterClosed: () => of(null) });
        root.querySelectorAll<HTMLButtonElement>('.quantity button').item(1).click();
        harness.detectChanges();
        const amount = root.querySelector<HTMLInputElement>('.quantity input')?.value;
        expect(amount).toContain('450');
        root.querySelector<HTMLButtonElement>('.seo-landing__actions button')?.click();
        await harness.fixture.whenStable();
        expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ mode: 'register', returnUrl: '/meals' }));
        expect(router.url).toBe('/ru/calorie-counter');
        expect(root.querySelector<HTMLInputElement>('.quantity input')?.value).toBe(amount);
        expect(root.querySelector('fd-seo-landing-content-sections')).toBeTruthy();
        expect(root.querySelector('fd-seo-landing-footer-sections')).toBeTruthy();
    });
});

it('focuses a generic example button or the example itself when it has no active control', () => {
    TestBed.configureTestingModule({ providers: [provideTranslateTesting(), provideRouter([])] });
    const fixture = TestBed.createComponent(SeoLandingPageComponent);
    fixture.componentRef.setInput('seoPage', {
        baseKey: 'WEIGHT_TRACKER_PAGE',
        featureKeys: [],
        stepKeys: [],
        faqKeys: [],
        relatedPaths: [],
    });
    const example = document.createElement('section');
    const button = document.createElement('button');
    example.append(button);
    const buttonFocus = vi.spyOn(button, 'focus');
    const exampleFocus = vi.spyOn(example, 'focus');
    example.scrollIntoView = vi.fn();
    fixture.componentInstance['showExample'](example);
    expect(buttonFocus).toHaveBeenCalledWith({ preventScroll: true });
    button.disabled = true;
    fixture.componentInstance['showExample'](example);
    expect(exampleFocus).toHaveBeenCalledWith({ preventScroll: true });
});
