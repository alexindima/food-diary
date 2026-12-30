import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { describe, expect, it } from 'vitest';

import en from '../../../../../assets/i18n/en/privacy.json';
import ru from '../../../../../assets/i18n/ru/privacy.json';
import { provideTranslateTesting } from '../../../../testing/translate-testing.module';
import { localizedPublicPath } from '../../../config/public-site-paths';
import { PrivacyPolicyComponent } from './privacy-policy/privacy-policy';
import { RefundPolicyComponent } from './refund-policy/refund-policy';
import { TermsOfServiceComponent } from './terms-of-service/terms-of-service';

const documents = [
    { path: '/privacy-policy', component: PrivacyPolicyComponent },
    { path: '/terms-of-service', component: TermsOfServiceComponent },
    { path: '/refund-policy', component: RefundPolicyComponent },
];

describe('Legal document navigation', () => {
    for (const lang of ['ru', 'en'] as const) {
        it.each(documents)(`links to the published sections and sibling documents at $path in ${lang}`, async ({ path, component }) => {
            const currentPath = localizedPublicPath(path, lang);
            const copy = lang === 'ru' ? ru : en;
            TestBed.configureTestingModule({
                providers: [provideTranslateTesting({ lang }), provideRouter([{ path: currentPath.slice(1), component }])],
            });
            TestBed.inject(TranslateService).setTranslation(lang, copy);
            const harness = await RouterTestingHarness.create(currentPath);
            const root = harness.routeNativeElement;
            if (!(root instanceof HTMLElement)) {
                throw new Error('Expected the selected document');
            }

            const links = root.querySelectorAll<HTMLAnchorElement>('.document-topics a');
            const shortcutCount = 3;
            expect(links).toHaveLength(shortcutCount);
            for (const link of links) {
                expect(link.pathname).toBe(currentPath);
                expect(link.textContent).not.toContain('LEGAL_READER');
                expect(root.querySelector(`${link.hash} h2`)).toBeInstanceOf(HTMLHeadingElement);
            }
            expect(root.querySelector('.documents a[aria-current="page"]')?.getAttribute('href')).toBe(currentPath);
            expect(Array.from(root.querySelectorAll<HTMLAnchorElement>('.documents a'), link => link.pathname)).toEqual(
                documents.map(item => localizedPublicPath(item.path, lang)),
            );

            if (path === '/privacy-policy') {
                const content = Array.from(root.querySelectorAll('.fd-legal-content section'), section => section.innerHTML).join('');
                expect(content).toBe(copy.PRIVACY_POLICY.CONTENT);
            }
        });
    }
});
