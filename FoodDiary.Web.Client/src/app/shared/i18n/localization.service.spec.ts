import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { type LangChangeEvent, TranslateService } from '@ngx-translate/core';
import { type Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { waitForAsyncTasksAsync } from '../../../testing/async-testing';
import { BrowserWindowService } from '../platform/browser-window.service';
import { FoodDiaryTranslationLoader } from './food-diary-translation.loader';
import { LocalizationService } from './localization.service';

type TranslateServiceMock = {
    addLangs: ReturnType<typeof vi.fn>;
    setFallbackLang: ReturnType<typeof vi.fn>;
    use: ReturnType<typeof vi.fn>;
    getBrowserLang: ReturnType<typeof vi.fn>;
    getCurrentLang: ReturnType<typeof vi.fn>;
    getFallbackLang: ReturnType<typeof vi.fn>;
    instant: ReturnType<typeof vi.fn>;
    setTranslation: ReturnType<typeof vi.fn>;
    onLangChange: Observable<LangChangeEvent>;
};

type TranslationLoaderMock = {
    isPublicRoute: ReturnType<typeof vi.fn>;
    loadRouteTranslations: ReturnType<typeof vi.fn>;
    loadApplicationTranslations: ReturnType<typeof vi.fn>;
    discardServerApplicationTranslations: ReturnType<typeof vi.fn>;
};

type BrowserWindowServiceMock = {
    getPathname: ReturnType<typeof vi.fn<BrowserWindowService['getPathname']>>;
};

let service: LocalizationService;
let browserWindowSpy: BrowserWindowServiceMock;
let translateSpy: TranslateServiceMock;
let langChangeSubject: Subject<LangChangeEvent>;
let mockDocument: Document;
let translationLoaderSpy: TranslationLoaderMock;
let routerEventsSubject: Subject<unknown>;
let documentLang: string | null;

beforeEach(() => {
    langChangeSubject = new Subject<LangChangeEvent>();

    translateSpy = {
        addLangs: vi.fn(),
        setFallbackLang: vi.fn(),
        use: vi.fn(),
        getBrowserLang: vi.fn(),
        getCurrentLang: vi.fn(),
        getFallbackLang: vi.fn(),
        instant: vi.fn(),
        setTranslation: vi.fn(),
        onLangChange: langChangeSubject.asObservable(),
    };

    Object.defineProperty(translateSpy, 'onLangChange', {
        get: () => langChangeSubject.asObservable(),
        configurable: true,
    });

    translateSpy.use.mockReturnValue(of({}));
    translateSpy.getCurrentLang.mockReturnValue('en');
    translateSpy.getFallbackLang.mockReturnValue('en');
    translateSpy.getBrowserLang.mockReturnValue('en');
    browserWindowSpy = {
        getPathname: vi.fn().mockReturnValue('/dashboard'),
    };
    translationLoaderSpy = {
        isPublicRoute: vi.fn().mockReturnValue(true),
        discardServerApplicationTranslations: vi.fn(),
        loadRouteTranslations: vi.fn().mockReturnValue(of({ SEO_PAGE: { TRUST_TITLE: 'Trust' } })),
        loadApplicationTranslations: vi.fn().mockReturnValue(of({ DASHBOARD: { TITLE: 'Dashboard' } })),
    };
    routerEventsSubject = new Subject<unknown>();

    documentLang = null;
    mockDocument = {
        defaultView: window,
        location: { hostname: 'fooddiary.club' },
        documentElement: {
            setAttribute: vi.fn((name: string, value: string) => {
                if (name === 'lang') {
                    documentLang = value;
                }
            }),
            getAttribute: vi.fn((name: string) => (name === 'lang' ? documentLang : null)),
        },
    } as unknown as Document;

    TestBed.configureTestingModule({
        providers: [
            LocalizationService,
            { provide: TranslateService, useValue: translateSpy },
            { provide: BrowserWindowService, useValue: browserWindowSpy },
            { provide: DOCUMENT, useValue: mockDocument },
            { provide: FoodDiaryTranslationLoader, useValue: translationLoaderSpy },
            { provide: Router, useValue: { events: routerEventsSubject.asObservable() } },
        ],
    });

    service = TestBed.inject(LocalizationService);
});

afterEach(() => {
    localStorage.removeItem('fd_language');
});

describe('LocalizationService initialization', () => {
    it.each(['/ru', '/ru/calorie-counter'])('uses the public URL locale before requesting initial translations: %s', async path => {
        browserWindowSpy.getPathname.mockReturnValue(path);
        localStorage.setItem('fd_language', 'en');
        await service.initializeLocalizationAsync();
        expect(translateSpy.use).toHaveBeenCalledExactlyOnceWith('ru');
    });
    it('uses the explicit English public URL before a stored Russian preference', async () => {
        browserWindowSpy.getPathname.mockReturnValue('/calorie-counter');
        localStorage.setItem('fd_language', 'ru');
        await service.initializeLocalizationAsync();
        expect(translateSpy.use).toHaveBeenCalledExactlyOnceWith('en');
    });
    it("should initialize with default language 'en'", async () => {
        await service.initializeLocalizationAsync();

        expect(translateSpy.addLangs).toHaveBeenCalledWith(['en', 'ru']);
        expect(translateSpy.use).toHaveBeenCalledWith('en');
    });

    it('should use stored language preference', async () => {
        localStorage.setItem('fd_language', 'ru');

        await service.initializeLocalizationAsync();

        expect(translateSpy.use).toHaveBeenCalledWith('ru');
    });

    it('does not infer a Russian default from the retired domain', async () => {
        Object.assign(mockDocument.location, { hostname: 'xn--b1adbcbrouc8l.xn--p1ai' });

        await service.initializeLocalizationAsync();

        expect(translateSpy.use).toHaveBeenCalledWith('en');
    });

    it('keeps the stored language when the browser prefers a different one', async () => {
        localStorage.setItem('fd_language', 'en');
        translateSpy.getBrowserLang.mockReturnValue('ru-RU');

        await service.initializeLocalizationAsync();

        expect(translateSpy.use).toHaveBeenCalledWith('en');
    });

    it.each([
        { browser: 'fr', expected: 'en' },
        { browser: 'ru', expected: 'ru' },
    ])('selects $expected for browser language $browser', async ({ browser, expected }) => {
        translateSpy.getBrowserLang.mockReturnValue(browser);
        await service.initializeLocalizationAsync();
        expect(translateSpy.use).toHaveBeenCalledWith(expected);
    });
});

describe('LocalizationService initial content language', () => {
    beforeEach(() => {
        browserWindowSpy.getPathname.mockReturnValue('/explore/recipe');
        translationLoaderSpy.isPublicRoute.mockReturnValue(false);
        translateSpy.use.mockImplementation((lang: string) => {
            translateSpy.getCurrentLang.mockReturnValue(lang);
            langChangeSubject.next({ lang, translations: {} });
            return of({ COMMON: { SAVE: 'Save' } });
        });
    });

    it('keeps inferred defaults temporary across direct visits and uses an explicit choice on the next visit', async () => {
        await service.initializeLocalizationAsync();
        expect(localStorage.getItem('fd_language')).toBeNull();
        await service.applyInitialContentLanguageAsync('ru');
        expect(documentLang).toBe('ru');
        expect(localStorage.getItem('fd_language')).toBeNull();
        expect(translationLoaderSpy.loadApplicationTranslations).toHaveBeenCalledExactlyOnceWith('ru');
        expect(translationLoaderSpy.discardServerApplicationTranslations).toHaveBeenCalledExactlyOnceWith('en');

        await service.initializeLocalizationAsync();
        await service.applyInitialContentLanguageAsync('en');
        expect(documentLang).toBe('en');
        expect(localStorage.getItem('fd_language')).toBeNull();

        await service.applyLanguagePreferenceAsync('ru');
        expect(localStorage.getItem('fd_language')).toBe('ru');
        await service.initializeLocalizationAsync();
        await service.applyInitialContentLanguageAsync('en');
        expect(documentLang).toBe('ru');
        expect(localStorage.getItem('fd_language')).toBe('ru');
    });

    it('retains a saved preference without loading a different dictionary', async () => {
        localStorage.setItem('fd_language', 'en');
        await service.initializeLocalizationAsync();
        await service.applyInitialContentLanguageAsync('ru');
        expect(translationLoaderSpy.loadApplicationTranslations).not.toHaveBeenCalled();
        expect(documentLang).toBe('en');
    });

    it('hydrates the recipe in the server language before resolving its data again', async () => {
        vi.spyOn(mockDocument.documentElement, 'getAttribute').mockImplementation(key => (key === 'data-i18n-ready' ? 'ru' : null));
        await service.initializeLocalizationAsync();
        expect(translateSpy.use).toHaveBeenCalledExactlyOnceWith('ru');
        expect(localStorage.getItem('fd_language')).toBeNull();
    });

    it('keeps the existing language persistence on other routes', async () => {
        browserWindowSpy.getPathname.mockReturnValue('/explore');
        await service.initializeLocalizationAsync();
        expect(localStorage.getItem('fd_language')).toBe('en');
        await service.applyInitialContentLanguageAsync('ru');
        expect(documentLang).toBe('en');
    });

    it('lets the guest choose the current language while a content dictionary is loading', async () => {
        const dictionary = new Subject<{ COMMON: { SAVE: string } }>();
        translationLoaderSpy.loadApplicationTranslations.mockReturnValue(dictionary.asObservable());
        await service.initializeLocalizationAsync();
        const pending = service.applyInitialContentLanguageAsync('ru');
        await service.applyLanguagePreferenceAsync('en');
        dictionary.next({ COMMON: { SAVE: 'Сохранить' } });
        dictionary.complete();
        await pending;
        expect(documentLang).toBe('en');
        expect(localStorage.getItem('fd_language')).toBe('en');
    });

    it('keeps the working interface after a failed content dictionary request', async () => {
        translationLoaderSpy.loadApplicationTranslations.mockReturnValue(throwError(() => new Error('offline')));
        await service.initializeLocalizationAsync();
        await service.applyInitialContentLanguageAsync('ru');
        expect(documentLang).toBe('en');
        expect(localStorage.getItem('fd_language')).toBeNull();
    });
});

describe('LocalizationService document fallback', () => {
    it('uses the server document path to load and retain the dictionary for a localized public page', async () => {
        const path = '/ru/pricing';
        browserWindowSpy.getPathname.mockReturnValue(null);
        Object.assign(mockDocument.location, { hostname: '', pathname: path });
        const setDocumentAttribute = vi.spyOn(mockDocument.documentElement, 'setAttribute');
        translateSpy.use.mockReturnValue(of({ PUBLIC_PAGES: { PRICING: { TITLE: 'Тарифы' } } }));
        translateSpy.getCurrentLang.mockReturnValue('ru');
        localStorage.setItem('fd_language', 'en');

        await service.initializeLocalizationAsync();
        await service.loadTranslationsForRouteAsync(path);

        expect(translateSpy.use).toHaveBeenCalledExactlyOnceWith('ru');
        expect(translationLoaderSpy.loadRouteTranslations).not.toHaveBeenCalled();
        expect(setDocumentAttribute).toHaveBeenCalledWith('data-i18n-ready', 'ru');
    });
});

describe('LocalizationService language preference', () => {
    it('should apply language preference', async () => {
        translateSpy.getCurrentLang.mockReturnValue('en');
        translateSpy.getFallbackLang.mockReturnValue('en');

        await service.applyLanguagePreferenceAsync('ru');

        expect(translateSpy.use).toHaveBeenCalledWith('ru');
    });

    it.each([null, undefined, ''])('uses the default language for a missing preference (%s)', async preference => {
        translateSpy.getCurrentLang.mockReturnValue('ru');

        await service.applyLanguagePreferenceAsync(preference);

        expect(translateSpy.use).toHaveBeenCalledExactlyOnceWith('en');
    });

    it('should not call use() if language is already set', async () => {
        translateSpy.getCurrentLang.mockReturnValue('en');
        translateSpy.getFallbackLang.mockReturnValue('en');
        translateSpy.use.mockClear();

        await service.applyLanguagePreferenceAsync('en');

        expect(translateSpy.use).not.toHaveBeenCalled();
    });

    it('should clear stored language', () => {
        localStorage.setItem('fd_language', 'ru');

        service.clearStoredLanguage();

        expect(localStorage.getItem('fd_language')).toBeNull();
    });

    it('should set document lang attribute on language change', () => {
        langChangeSubject.next({ lang: 'ru', translations: {} });

        expect(mockDocument.documentElement.getAttribute('lang')).toBe('ru');
    });
});

describe('LocalizationService initial translations', () => {
    it.each(['/', '/ru', '/calorie-counter', '/ru/calorie-counter'])(
        'reuses successful initial public translations for the first navigation: %s',
        async path => {
            browserWindowSpy.getPathname.mockReturnValue(path);
            translateSpy.getCurrentLang.mockReturnValue(path.startsWith('/ru') ? 'ru' : 'en');
            translateSpy.use.mockReturnValue(of({ COMMON: { SAVE: 'Save' } }));

            await service.initializeLocalizationAsync();
            await service.loadTranslationsForRouteAsync(`${path}?source=footer#top`);

            expect(translationLoaderSpy.loadRouteTranslations).not.toHaveBeenCalled();
            expect(
                translateSpy.setTranslation,
                'Transferred initial dictionaries must not be merged and broadcast again',
            ).not.toHaveBeenCalled();
        },
    );

    it('reuses successful initial application translations for session preference loading', async () => {
        translationLoaderSpy.isPublicRoute.mockReturnValue(false);
        translateSpy.use.mockReturnValue(of({ COMMON: { SAVE: 'Save' } }));

        await service.initializeLocalizationAsync();
        await service.loadApplicationTranslationsAsync();

        expect(translationLoaderSpy.loadApplicationTranslations).not.toHaveBeenCalled();
        expect(translateSpy.setTranslation).not.toHaveBeenCalled();
    });

    it('retries an empty initial result instead of marking the route loaded', async () => {
        browserWindowSpy.getPathname.mockReturnValue('/calorie-counter');
        translateSpy.use.mockReturnValue(of({}));

        await service.initializeLocalizationAsync();
        await service.loadTranslationsForRouteAsync('/calorie-counter');

        expect(translationLoaderSpy.loadRouteTranslations).toHaveBeenCalledExactlyOnceWith('en', '/calorie-counter');
        expect(translateSpy.setTranslation).toHaveBeenCalledOnce();
    });

    it('loads a different route and language after the initial dictionary succeeds', async () => {
        browserWindowSpy.getPathname.mockReturnValue('/calorie-counter');
        translateSpy.use.mockReturnValue(of({ COMMON: { SAVE: 'Save' } }));

        await service.initializeLocalizationAsync();
        await service.loadRouteTranslationsAsync('/food-diary');
        translateSpy.getCurrentLang.mockReturnValue('ru');
        await service.loadRouteTranslationsAsync('/calorie-counter');

        expect(translationLoaderSpy.loadRouteTranslations.mock.calls).toEqual([
            ['en', '/food-diary'],
            ['ru', '/calorie-counter'],
        ]);
        expect(translateSpy.setTranslation).toHaveBeenCalledTimes(2);
    });
});

describe('LocalizationService concurrent translations', () => {
    it.each(['application', 'route'] as const)('shares pending %s translations and broadcasts the dictionary once', async kind => {
        const translations = new Subject<{ COMMON: { SAVE: string } }>();
        const load = kind === 'application' ? translationLoaderSpy.loadApplicationTranslations : translationLoaderSpy.loadRouteTranslations;
        load.mockReturnValue(translations.asObservable());
        const requestAsync = async (): Promise<void> =>
            kind === 'application' ? service.loadApplicationTranslationsAsync() : service.loadRouteTranslationsAsync('/food-diary');

        const first = requestAsync();
        const second = requestAsync();
        const requestsBeforeCompletion = load.mock.calls.length;
        translations.next({ COMMON: { SAVE: 'Save' } });
        translations.complete();
        await Promise.all([first, second]);

        expect(requestsBeforeCompletion).toBe(1);
        expect(translateSpy.setTranslation).toHaveBeenCalledExactlyOnceWith('en', { COMMON: { SAVE: 'Save' } }, true);
        await requestAsync();
        expect(load).toHaveBeenCalledOnce();
    });

    it.each(['application', 'route'] as const)('allows a new %s request after a shared pending request fails', async kind => {
        const translations = new Subject<{ COMMON: { SAVE: string } }>();
        const load = kind === 'application' ? translationLoaderSpy.loadApplicationTranslations : translationLoaderSpy.loadRouteTranslations;
        load.mockReturnValueOnce(translations.asObservable());
        const requestAsync = async (): Promise<void> =>
            kind === 'application' ? service.loadApplicationTranslationsAsync() : service.loadRouteTranslationsAsync('/food-diary');

        const first = requestAsync();
        const second = requestAsync();
        translations.error(new Error('offline'));
        await Promise.all([first, second]);
        expect(translateSpy.setTranslation).not.toHaveBeenCalled();

        await requestAsync();
        expect(load).toHaveBeenCalledTimes(2);
        expect(translateSpy.setTranslation).toHaveBeenCalledOnce();
    });
});

it('reuses public translations across a canonical redirect and loads a different language separately', async () => {
    const initialPath = '/ru/pricing/';
    const redirectedPath = '/ru/pricing?source=footer#plans';
    browserWindowSpy.getPathname.mockReturnValue(initialPath);
    translateSpy.getCurrentLang.mockReturnValue('ru');
    translateSpy.use.mockReturnValue(of({ PUBLIC_PAGES: { PRICING: { TITLE: 'Тарифы' } } }));

    await service.initializeLocalizationAsync();
    await service.loadTranslationsForRouteAsync(redirectedPath);
    expect(translateSpy.use).toHaveBeenCalledExactlyOnceWith('ru');
    expect(translationLoaderSpy.loadRouteTranslations).not.toHaveBeenCalled();
    expect(translateSpy.setTranslation).not.toHaveBeenCalled();

    await service.applyLanguagePreferenceAsync('en');
    translateSpy.getCurrentLang.mockReturnValue('en');
    await service.loadTranslationsForRouteAsync('/pricing');
    expect(translationLoaderSpy.loadRouteTranslations).toHaveBeenCalledExactlyOnceWith('en', '/pricing');
    expect(translateSpy.setTranslation).toHaveBeenCalledExactlyOnceWith('en', { SEO_PAGE: { TRUST_TITLE: 'Trust' } }, true);
});

describe('LocalizationService translation loading', () => {
    it.each(['application', 'route'] as const)('retries failed %s translations before marking them loaded', async kind => {
        const load = kind === 'application' ? translationLoaderSpy.loadApplicationTranslations : translationLoaderSpy.loadRouteTranslations;
        load.mockReturnValueOnce(throwError(() => new Error('offline')));
        const requestAsync = async (): Promise<void> =>
            kind === 'application' ? service.loadApplicationTranslationsAsync() : service.loadRouteTranslationsAsync('/food-diary');

        await requestAsync();
        expect(translateSpy.setTranslation).not.toHaveBeenCalled();
        await requestAsync();
        expect(load).toHaveBeenCalledTimes(2);
        expect(translateSpy.setTranslation).toHaveBeenCalledTimes(1);
        await requestAsync();
        expect(load).toHaveBeenCalledTimes(2);
    });
    it('should extend current language with application translations', async () => {
        await service.loadApplicationTranslationsAsync();

        expect(translationLoaderSpy.loadApplicationTranslations).toHaveBeenCalledWith('en');
        expect(translateSpy.setTranslation).toHaveBeenCalledWith('en', { DASHBOARD: { TITLE: 'Dashboard' } }, true);
    });

    it('should extend current language with public route translations', async () => {
        await service.loadRouteTranslationsAsync('/calorie-counter');

        expect(translationLoaderSpy.loadRouteTranslations).toHaveBeenCalledWith('en', '/calorie-counter');
        expect(translateSpy.setTranslation).toHaveBeenCalledWith('en', { SEO_PAGE: { TRUST_TITLE: 'Trust' } }, true);
    });

    it('should load public route translations on public navigation', async () => {
        routerEventsSubject.next(new NavigationEnd(1, '/calorie-counter', '/calorie-counter'));
        await waitForAsyncTasksAsync();

        expect(translationLoaderSpy.loadRouteTranslations).toHaveBeenCalledWith('en', '/calorie-counter');
    });

    it('should load application translations on private navigation', async () => {
        translationLoaderSpy.isPublicRoute.mockReturnValue(false);

        routerEventsSubject.next(new NavigationEnd(1, '/dashboard', '/dashboard'));
        await waitForAsyncTasksAsync();

        expect(translationLoaderSpy.loadApplicationTranslations).toHaveBeenCalledWith('en');
    });
});
