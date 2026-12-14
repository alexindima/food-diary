import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Meta, Title } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { environment } from '../../environments/environment';
import { requiredItem } from '../../testing/required-item';
import { isRecord } from '../shared/lib/unknown-value.utils';
import { SeoService } from './seo.service';

let service: SeoService;
let titleService: Title;
let metaService: Meta;
let translateService: { getCurrentLang: ReturnType<typeof vi.fn>; instant: ReturnType<typeof vi.fn> };
let document: Document;

beforeEach(() => {
    translateService = {
        instant: vi.fn((key: string) => key),
        getCurrentLang: vi.fn(() => 'en'),
    };

    TestBed.configureTestingModule({
        providers: [SeoService, { provide: TranslateService, useValue: translateService }],
    });

    service = TestBed.inject(SeoService);
    titleService = TestBed.inject(Title);
    metaService = TestBed.inject(Meta);
    document = TestBed.inject(DOCUMENT);
});

describe('SeoService title and description', () => {
    it('should set page title with suffix when titleKey provided', () => {
        translateService.instant.mockImplementation((key: string) => (key === 'SEO.PRODUCTS' ? 'Products' : key));

        service.update({ titleKey: 'SEO.PRODUCTS' });
        expect(titleService.getTitle()).toBe('Products | Food Diary');
    });

    it('should set default title when titleKey is null', () => {
        service.update({ titleKey: null });
        expect(titleService.getTitle()).toBe('Food Diary');
    });

    it('should set default title when titleKey is undefined', () => {
        service.update({});
        expect(titleService.getTitle()).toBe('Food Diary');
    });

    it('should set meta description from descriptionKey', () => {
        translateService.instant.mockImplementation((key: string) => (key === 'SEO.LANDING_DESCRIPTION' ? 'Track your meals' : key));

        service.update({ descriptionKey: 'SEO.LANDING_DESCRIPTION' });

        const tag = metaService.getTag('name="description"');
        expect(tag?.content).toBe('Track your meals');
    });

    it('should use default description when descriptionKey is absent', () => {
        translateService.instant.mockImplementation((key: string) => (key === 'SEO.DEFAULT_DESCRIPTION' ? 'Default description' : key));

        service.update({});

        const tag = metaService.getTag('name="description"');
        expect(tag?.content).toBe('Default description');
    });
});

describe('SeoService social tags', () => {
    it('should update OG tags', () => {
        translateService.instant.mockImplementation((key: string) => (key === 'SEO.MEALS' ? 'Meals' : 'Default'));

        service.update({ titleKey: 'SEO.MEALS', path: '/meals' });

        expect(metaService.getTag('property="og:title"')?.content).toBe('Meals | Food Diary');
        expect(metaService.getTag('property="og:url"')?.content).toBe('https://fooddiary.club/meals');
        expect(metaService.getTag('property="og:type"')?.content).toBe('website');
        expect(metaService.getTag('property="og:site_name"')?.content).toBe('Food Diary');
        expect(metaService.getTag('property="og:image"')?.content).toContain('icon-512x512.png');
        expect(metaService.getTag('property="og:locale"')?.content).toBe('en_US');
    });

    it('should update Twitter card tags', () => {
        service.update({ titleKey: null, path: '/' });

        expect(metaService.getTag('name="twitter:card"')?.content).toBe('summary_large_image');
        expect(metaService.getTag('name="twitter:title"')?.content).toBe('Food Diary');
        expect(metaService.getTag('property="og:image"')?.content).toBe(
            'https://fooddiary.club/assets/images/seo/food-diary-meal-tracking.png',
        );
    });
});

describe('SeoService canonical urls', () => {
    it('uses the public canonical origin without a site URL override', () => {
        const previous = environment.siteUrls;
        onTestFinished(() => {
            environment.siteUrls = previous;
        });
        environment.siteUrls = undefined;
        const defaultSeo = TestBed.runInInjectionContext(() => new SeoService());

        defaultSeo.update({ path: '/ru/calorie-counter' });

        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://fooddiary.club/ru/calorie-counter');
    });

    it('uses the active origin for a Russian public canonical', () => {
        translateService.getCurrentLang.mockReturnValue('ru');
        service.update({ path: '/ru/calorie-counter' });
        expect(metaService.getTag('property="og:url"')?.content).toBe('https://fooddiary.club/ru/calorie-counter');
        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://fooddiary.club/ru/calorie-counter');
        expect(metaService.getTag('property="og:image"')?.content).toBe(
            'https://fooddiary.club/assets/images/seo/food-diary-meal-tracking.png',
        );
    });

    it('should create or update canonical link', () => {
        service.update({ path: '/products' });

        const link = document.querySelector('link[rel="canonical"]');
        expect(link?.getAttribute('href')).toBe('https://fooddiary.club/products');
    });

    it('should update existing canonical link', () => {
        service.update({ path: '/first' });
        service.update({ path: '/second' });

        const links = document.querySelectorAll('link[rel="canonical"]');
        expect(links).toHaveLength(1);
        expect(requiredItem(links, 0).getAttribute('href')).toBe('https://fooddiary.club/second');
    });

    it('should strip query params and fragments from canonical urls', () => {
        service.update({ path: '/products?utm_source=google#top' });

        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://fooddiary.club/products');
        expect(metaService.getTag('property="og:url"')?.content).toBe('https://fooddiary.club/products');
    });

    it('should use site URL as default when path is not provided', () => {
        service.update({});

        expect(metaService.getTag('property="og:url"')?.content).toBe('https://fooddiary.club');
    });
});

describe('SeoService alternate links', () => {
    it('pairs the English and Russian versions of the same public page', () => {
        service.update({ path: '/ru/calorie-counter?utm_source=test#top' });
        expect(document.querySelector('link[hreflang="en"]')?.getAttribute('href')).toBe('https://fooddiary.club/calorie-counter');
        expect(document.querySelector('link[hreflang="ru"]')?.getAttribute('href')).toBe('https://fooddiary.club/ru/calorie-counter');
        expect(document.querySelector('link[hreflang="x-default"]')?.getAttribute('href')).toBe('https://fooddiary.club/calorie-counter');
    });

    it('replaces all alternate links and updates canonical metadata when switching localized public pages', () => {
        translateService.getCurrentLang.mockReturnValue('ru');
        service.update({ path: '/ru/calorie-counter' });
        expect(document.head.querySelector('link[rel="alternate"][hreflang="ru"]')?.getAttribute('href')).toBe(
            'https://fooddiary.club/ru/calorie-counter',
        );

        service.update({ path: '/ru/pricing/?utm_source=food-diary#plans' });

        const canonical = 'https://fooddiary.club/ru/pricing';
        const alternateLinks = Array.from(document.head.querySelectorAll('link[rel="alternate"][hreflang]'), link => [
            link.getAttribute('hreflang'),
            link.getAttribute('href'),
        ]);
        expect(alternateLinks).toEqual([
            ['en', 'https://fooddiary.club/pricing'],
            ['ru', canonical],
            ['x-default', 'https://fooddiary.club/pricing'],
        ]);
        expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical);
        expect(metaService.getTag('property="og:url"')?.content).toBe(canonical);
    });

    it('removes public alternates when navigating to an account route', () => {
        service.update({ path: '/calorie-counter' });
        service.update({ path: '/products', noIndex: true });
        expect(document.querySelectorAll('link[hreflang]')).toHaveLength(0);
    });
});

describe('SeoService structured data and robots', () => {
    it('should render structured data for the current page', () => {
        translateService.instant.mockImplementation((key: string) => (key === 'SEO.DEFAULT_DESCRIPTION' ? 'Default description' : key));

        service.update({ path: '/privacy-policy' });

        const script = document.querySelector('script[data-seo-structured-data="app"]');
        expect(script).not.toBeNull();

        const payload = JSON.parse(script?.textContent ?? '{}') as { ['@graph']: Array<Record<string, string>> };
        expect(payload['@graph'].some(item => item['@type'] === 'SoftwareApplication')).toBe(true);
        expect(payload['@graph'].some(item => item['url'] === 'https://fooddiary.club/privacy-policy')).toBe(true);
        expect(payload['@graph'].find(item => item['@type'] === 'WebPage')?.['primaryImageOfPage']).toBe(
            'https://fooddiary.club/assets/images/seo/food-diary-meal-tracking.png',
        );
    });

    it('should add robots noindex when noIndex is true', () => {
        service.update({ noIndex: true });

        const tag = metaService.getTag('name="robots"');
        expect(tag?.content).toBe('noindex, nofollow');
    });

    it('should remove robots tag when noIndex is false', () => {
        service.update({ noIndex: true });
        service.update({ noIndex: false });

        const tag = metaService.getTag('name="robots"');
        expect(tag).toBeNull();
    });
});

describe('SeoService reset', () => {
    it('should reset to defaults', () => {
        service.update({ titleKey: 'SEO.PRODUCTS', noIndex: true });
        service.reset();

        expect(titleService.getTitle()).toBe('Food Diary');
        expect(metaService.getTag('name="robots"')).toBeNull();
    });
});

describe('SeoService public feature and FAQ metadata', () => {
    it.each([
        { language: 'en', path: '/food-diary', feature: 'Log meals', question: 'What can I track?', answer: 'Meals and nutrition' },
        {
            language: 'ru',
            path: '/ru/food-diary',
            feature: 'Записывайте приёмы пищи',
            question: 'Что можно отслеживать?',
            answer: 'Питание и приёмы пищи',
        },
    ])('builds the $language feature and FAQ graph at the normalized public URL', ({ language, path, feature, question, answer }) => {
        translateService.getCurrentLang.mockReturnValue(language);
        const translated: Record<string, string> = {
            'NUTRITION_DIARY_PAGE.FEATURES.ITEMS.MEAL_LOGGING.TITLE': feature,
            'NUTRITION_DIARY_PAGE.FAQ.ITEMS.APP_SCOPE.QUESTION': question,
            'NUTRITION_DIARY_PAGE.FAQ.ITEMS.APP_SCOPE.ANSWER': answer,
        };
        translateService.instant.mockImplementation((key: string) => translated[key] ?? key);
        const canonical = `https://fooddiary.club${path}`;

        service.update({
            path: `${path}/?utm_source=example#faq`,
            structuredDataBaseKey: 'NUTRITION_DIARY_PAGE',
            structuredDataFeatureKeys: ['MEAL_LOGGING'],
            structuredDataFaqKeys: ['APP_SCOPE'],
        });

        expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(canonical);
        expect(readStructuredEntity('SoftwareApplication')).toMatchObject({
            inLanguage: language,
            url: canonical,
            featureList: [feature],
        });
        expect(readStructuredEntity('FAQPage')).toMatchObject({
            inLanguage: language,
            url: canonical,
            mainEntity: [{ '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer } }],
        });
    });

    it('removes previously rendered FAQ and feature entries on a public page with neither section', () => {
        service.update({
            path: '/food-diary',
            structuredDataBaseKey: 'NUTRITION_DIARY_PAGE',
            structuredDataFeatureKeys: ['MEAL_LOGGING'],
            structuredDataFaqKeys: ['APP_SCOPE'],
        });

        service.update({ path: '/about', structuredDataBaseKey: 'PUBLIC_PAGES.ABOUT' });

        const script = document.querySelector('script[data-seo-structured-data="app"]');
        expect(script?.textContent).not.toContain('FAQPage');
        expect(script?.textContent).not.toContain('featureList');
        expect(script?.textContent).toContain('https://fooddiary.club/about');
    });

    it('keeps the Russian landing FAQ attached to the Russian canonical when no feature page data is supplied', () => {
        translateService.getCurrentLang.mockReturnValue('ru');
        service.update({ path: '/ru' });

        const faq = readStructuredEntity('FAQPage');
        expect(faq).toMatchObject({ inLanguage: 'ru', url: 'https://fooddiary.club/ru' });
        expect(faq?.['mainEntity']).toContainEqual({
            '@type': 'Question',
            name: 'LANDING_FAQ.ITEMS.APP_SCOPE.QUESTION',
            acceptedAnswer: { '@type': 'Answer', text: 'LANDING_FAQ.ITEMS.APP_SCOPE.ANSWER' },
        });
    });
});

function readStructuredEntity(type: string): Record<string, unknown> | undefined {
    const script = document.querySelector('script[data-seo-structured-data="app"]');
    if (script === null) {
        throw new Error('Expected generated JSON-LD in the document head');
    }
    const payload: unknown = JSON.parse(script.textContent);
    const graph = isRecord(payload) ? payload['@graph'] : undefined;
    if (!Array.isArray(graph)) {
        throw new Error('Expected the generated schema graph');
    }
    return graph.find((item: unknown): item is Record<string, unknown> => isRecord(item) && item['@type'] === type);
}

describe('public recipe metadata', () => {
    it('uses recipe title and image and escapes script delimiters', () => {
        service.update({
            title: 'Soup',
            description: 'Cook soup',
            imageUrl: 'https://example.com/soup.jpg',
            path: '/explore/recipe',
            recipeStructuredData: { '@type': 'Recipe', name: '</script><script>bad</script>' },
        });
        expect(titleService.getTitle()).toBe('Soup | Food Diary');
        expect(metaService.getTag('property="og:image"')?.content).toBe('https://example.com/soup.jpg');
        expect(metaService.getTag('name="twitter:card"')?.content).toBe('summary_large_image');
        const script = document.querySelector('script[data-seo-structured-data="app"]');
        expect(script?.textContent).not.toContain('</script>');
        expect(JSON.parse(script?.textContent ?? '{}')).toMatchObject({ '@type': 'Recipe' });
        service.update({ titleKey: 'SEO.PRODUCTS', noIndex: true });
        expect(script?.textContent).not.toContain('"@type":"Recipe"');
        expect(metaService.getTag('name="robots"')?.content).toBe('noindex, nofollow');
    });
});
