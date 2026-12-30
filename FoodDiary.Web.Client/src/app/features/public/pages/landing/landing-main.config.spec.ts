import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../../assets/i18n/en/landing.json';
import ru from '../../../../../../assets/i18n/ru/landing.json';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PUBLIC_SEO_PATHS } from '../../../../config/public-seo-landing-routes.config';
import { localizedPublicPath } from '../../../../config/public-site-paths';
import { LandingFaqComponent } from '../../components/landing-faq/landing-faq';
import { LANDING_FAQ_ITEMS, LANDING_SEO_GUIDES } from './landing-main.config';

describe('Landing feature directory', () => {
    it.each(['ru', 'en'] as const)('links every topic once in %s without requiring a disclosure', lang => {
        TestBed.configureTestingModule({
            imports: [LandingFaqComponent],
            providers: [provideRouter([]), provideTranslateTesting({ lang })],
        });
        vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue(localizedPublicPath('/', lang));
        TestBed.inject(TranslateService).setTranslation(lang, lang === 'ru' ? ru : en);
        const fixture = TestBed.createComponent(LandingFaqComponent);
        fixture.componentRef.setInput('guides', LANDING_SEO_GUIDES);
        fixture.componentRef.setInput('questions', LANDING_FAQ_ITEMS);
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelectorAll('nav h3')).toHaveLength(LANDING_SEO_GUIDES.length);
        expect(root.querySelectorAll('details a')).toHaveLength(0);
        expect(root.querySelectorAll('details')).toHaveLength(LANDING_FAQ_ITEMS.length);
        expect(root.textContent).not.toContain('LANDING_FAQ.');
        const paths = Array.from(root.querySelectorAll<HTMLAnchorElement>('nav a'), link => link.pathname);
        expect(paths).toHaveLength(PUBLIC_SEO_PATHS.size);
        expect(new Set(paths)).toEqual(new Set(Array.from(PUBLIC_SEO_PATHS, path => localizedPublicPath(path, lang))));
    });
});
