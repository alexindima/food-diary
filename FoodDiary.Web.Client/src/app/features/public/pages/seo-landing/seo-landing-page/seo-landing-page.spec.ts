import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, RouterLink, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { SeoLandingPageComponent } from './seo-landing-page';

describe('SeoLandingPageComponent', () => {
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
                                    baseKey: 'SEO_PAGES.CALORIE_COUNTER',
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

        expect(harness.routeNativeElement?.querySelector('h1')?.textContent).toBe('SEO_PAGES.CALORIE_COUNTER.TITLE');
        const router = TestBed.inject(Router);
        const actions = harness.routeDebugElement?.query(By.css('.seo-landing__actions'));
        const links = actions?.queryAll(By.directive(RouterLink)).map(element => {
            const url = element.injector.get(RouterLink).urlTree;
            return url === null ? null : router.serializeUrl(url);
        });
        expect(links).toEqual(['/ru?auth=register', '/ru']);
        await harness.fixture.whenStable();
        expect(harness.routeNativeElement?.querySelector('fd-seo-landing-content-sections')).toBeTruthy();
        expect(harness.routeNativeElement?.querySelector('fd-seo-landing-footer-sections')).toBeTruthy();
    });
});
