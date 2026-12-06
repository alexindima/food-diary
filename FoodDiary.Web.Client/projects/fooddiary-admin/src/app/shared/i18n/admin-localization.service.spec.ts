import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AdminLocalizationService } from './admin-localization.service';

describe('AdminLocalizationService', () => {
    let root: HTMLElement;
    let originalLanguage: string | null;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: [provideTranslateService()] });
        root = TestBed.inject(DOCUMENT).documentElement;
        originalLanguage = root.getAttribute('lang');
    });

    afterEach(() => {
        if (originalLanguage === null) {
            root.removeAttribute('lang');
        } else {
            root.setAttribute('lang', originalLanguage);
        }
    });

    it.each([
        { account: 'ru-RU', browser: 'en', expected: 'ru' },
        { account: null, browser: 'ru', expected: 'ru' },
        { account: 'fr', browser: 'fr', expected: 'en' },
    ])('selects $expected for account $account and browser $browser', async ({ account, browser, expected }) => {
        const translate = TestBed.inject(TranslateService);
        vi.spyOn(translate, 'getBrowserLang').mockReturnValue(browser);
        const localization = TestBed.inject(AdminLocalizationService);

        await localization.applyLanguageAsync(account);

        expect(translate.getCurrentLang()).toBe(expected);
        expect(root.lang).toBe(expected);
    });
});
