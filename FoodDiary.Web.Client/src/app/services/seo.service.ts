import { DOCUMENT } from '@angular/common';
import { inject, Service } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';

import { environment } from '../../environments/environment';
import { PUBLIC_GUIDE_MODIFIED } from '../config/public-guide';
import { publicPageType, publicPreviewImage } from '../config/public-sharing';
import {
    isPublicMarketingPath,
    localizedPublicPath,
    publicSiteLocale,
    stripPublicLocale,
    stripQueryAndFragment,
} from '../config/public-site-paths';
import { recipeCatalogSeo } from '../config/recipe-catalog-seo';
import { resolveTranslateLanguage } from '../shared/i18n/translate-language.utils';

const DEFAULT_TITLE = 'Food Diary';
const DEFAULT_SITE_URLS = {
    en: 'https://fooddiary.club',
    ru: 'https://fooddiary.club/ru',
} as const;
const STRUCTURED_DATA_SELECTOR = 'script[data-seo-structured-data="app"]';
const unavailableTitles = new Set(['SEO.NOT_FOUND', 'PUBLIC_RECIPES.NOT_FOUND', 'PUBLIC_RECIPES.ERROR']);
const ROOT_PATHS = new Set(['', '/']);

type PageMetadata = {
    pageTitle: string;
    description: string;
    currentUrl: string;
    imageUrl: string;
    locale: string;
};

type SoftwareApplicationStructuredData = {
    '@type': 'SoftwareApplication';
    '@id': string;
    name: string;
    applicationCategory: string;
    operatingSystem: string;
    url: string;
    description: string;
    inLanguage: string;
    featureList?: string[];
    offers?: {
        '@type': 'Offer';
        price: string;
        priceCurrency: string;
        availability: string;
    };
};

export type SeoData = {
    title?: string;
    description?: string;
    imageUrl?: string;
    recipeStructuredData?: Record<string, unknown>;
    titleKey?: string | null;
    descriptionKey?: string;
    path?: string;
    noIndex?: boolean;
    structuredDataBaseKey?: string;
    structuredDataFeatureKeys?: readonly string[];
    structuredDataFaqKeys?: readonly string[];
};

@Service()
export class SeoService {
    private readonly title = inject(Title);
    private readonly meta = inject(Meta);
    private readonly document = inject(DOCUMENT);
    private readonly translate = inject(TranslateService);
    private readonly siteUrls = environment.siteUrls ?? DEFAULT_SITE_URLS;

    public update(data: SeoData): void {
        const currentSiteUrl = this.getCurrentSiteUrl();
        const catalog = recipeCatalogSeo(data.path);
        const pageTitle = this.getPageTitle(data, catalog?.page);
        const description = this.getDescription(data);
        const path = data.path ?? this.document.location.pathname;
        const isPublicPage = data.recipeStructuredData !== undefined || catalog !== null || isPublicMarketingPath(path);
        const defaultImagePath = isPublicPage ? publicPreviewImage(this.previewPath(path, data)) : '/assets/pwa/icon-512x512.png';
        const imageUrl = data.imageUrl ?? `${currentSiteUrl}${defaultImagePath}`;
        const currentUrl = catalog === null ? this.buildSiteUrl(currentSiteUrl, data.path) : currentSiteUrl + catalog.canonical;

        const page = {
            pageTitle,
            description,
            imageUrl,
            currentUrl,
            locale: this.getOpenGraphLocale(data.recipeStructuredData?.['inLanguage']),
        };
        this.updateSocialTags(page, isPublicPage || data.imageUrl !== undefined);
        this.updatePageLinks(data, page, catalog);
    }

    private updateSocialTags(page: PageMetadata, largeImage: boolean): void {
        const { pageTitle, description, currentUrl, imageUrl } = page;
        this.title.setTitle(pageTitle);

        this.meta.updateTag({ name: 'description', content: description });
        this.meta.updateTag({ property: 'og:title', content: pageTitle });
        this.meta.updateTag({ property: 'og:description', content: description });
        this.meta.updateTag({ property: 'og:url', content: currentUrl });
        this.meta.updateTag({ property: 'og:image', content: imageUrl });
        this.meta.updateTag({ property: 'og:type', content: 'website' });
        this.meta.updateTag({ property: 'og:site_name', content: DEFAULT_TITLE });
        this.meta.updateTag({ property: 'og:locale', content: page.locale });

        this.meta.updateTag({
            name: 'twitter:card',
            content: largeImage ? 'summary_large_image' : 'summary',
        });
        this.meta.updateTag({ name: 'twitter:title', content: pageTitle });
        this.meta.updateTag({ name: 'twitter:description', content: description });
        this.meta.updateTag({ name: 'twitter:image', content: imageUrl });
    }

    private updatePageLinks(data: SeoData, page: PageMetadata, catalog: ReturnType<typeof recipeCatalogSeo>): void {
        const { pageTitle, description, currentUrl, imageUrl } = page;
        // The two languages can have different recipe counts and page ranges.
        this.updateAlternateLinks(data.path, catalog?.page === 1 && !catalog.filtered);
        if (unavailableTitles.has(data.titleKey ?? '')) {
            this.document.querySelector('link[rel="canonical"]')?.remove();
            this.document.querySelector(STRUCTURED_DATA_SELECTOR)?.remove();
        } else {
            this.updateCanonical(currentUrl);
            this.updateStructuredData(pageTitle, description, currentUrl, { ...data, imageUrl });
        }

        if (data.noIndex === true) {
            this.meta.updateTag({ name: 'robots', content: 'noindex, nofollow' });
        } else if (catalog?.filtered === true) {
            this.meta.updateTag({ name: 'robots', content: 'noindex, follow' });
        } else {
            this.meta.removeTag('name="robots"');
        }
    }

    private previewPath(path: string, data: SeoData): string {
        if (data.recipeStructuredData === undefined) {
            return path;
        }
        return localizedPublicPath('/explore', data.recipeStructuredData['inLanguage'] === 'ru' ? 'ru' : 'en');
    }

    private getPageTitle(data: SeoData, catalogPage = 1): string {
        const title = data.title ?? (data.titleKey === null || data.titleKey === undefined ? '' : this.translate.instant(data.titleKey));
        if (catalogPage > 1) {
            return `${title} · ${this.translate.instant('PUBLIC_RECIPES.CATALOG_UI.PAGE_NUMBER', { page: catalogPage })} | ${DEFAULT_TITLE}`;
        }
        if (title.includes(DEFAULT_TITLE)) {
            return title;
        }
        return title.length > 0 ? `${title} | ${DEFAULT_TITLE}` : DEFAULT_TITLE;
    }

    private getDescription(data: SeoData): string {
        return data.description ?? this.translate.instant(data.descriptionKey ?? 'SEO.DEFAULT_DESCRIPTION');
    }

    public reset(): void {
        this.update({});
    }

    private getCurrentSiteUrl(): string {
        return this.siteUrls.en;
    }

    private buildSiteUrl(baseUrl: string, path?: string): string {
        const normalizedPath = this.normalizePath(path);
        if (normalizedPath === '/' || normalizedPath.length === 0) {
            return baseUrl;
        }

        return `${baseUrl}${normalizedPath}`;
    }

    private normalizePath(path?: string): string {
        if (path === undefined || path.length === 0) {
            return '/';
        }

        const pathname = stripQueryAndFragment(path);

        if (pathname === '/' || pathname.length === 0) {
            return '/';
        }

        return pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    }

    private getOpenGraphLocale(language: unknown): string {
        if (language === 'ru' || language === 'en') {
            return language === 'ru' ? 'ru_RU' : 'en_US';
        }
        const currentLang = resolveTranslateLanguage(this.translate).toLowerCase();
        return currentLang === 'ru' ? 'ru_RU' : 'en_US';
    }

    private updateCanonical(url: string): void {
        let link: HTMLLinkElement | null = this.document.querySelector('link[rel="canonical"]') ?? null;
        if (link === null) {
            link = this.document.createElement('link');
            link.setAttribute('rel', 'canonical');
            this.document.head.appendChild(link);
        }
        link.setAttribute('href', url);
    }

    private updateAlternateLinks(path?: string, catalogHome = false): void {
        this.document.querySelectorAll('link[rel="alternate"][hreflang]').forEach(link => {
            link.remove();
        });
        if (!catalogHome && !isPublicMarketingPath(path ?? '/')) {
            return;
        }
        const alternates = [
            { hreflang: 'en', href: this.buildSiteUrl(this.siteUrls.en, localizedPublicPath(path ?? '/', 'en')) },
            { hreflang: 'ru', href: this.buildSiteUrl(this.siteUrls.en, localizedPublicPath(path ?? '/', 'ru')) },
            { hreflang: 'x-default', href: this.buildSiteUrl(this.siteUrls.en, localizedPublicPath(path ?? '/', 'en')) },
        ];

        for (const alternate of alternates) {
            const link = this.document.createElement('link');
            link.setAttribute('rel', 'alternate');
            link.setAttribute('hreflang', alternate.hreflang);
            link.setAttribute('href', alternate.href);
            this.document.head.appendChild(link);
        }
    }

    private updateStructuredData(pageTitle: string, description: string, currentUrl: string, data: SeoData): void {
        let script = this.document.querySelector<HTMLScriptElement>(STRUCTURED_DATA_SELECTOR) ?? null;
        if (script === null) {
            script = this.document.createElement('script');
            script.type = 'application/ld+json';
            script.setAttribute('data-seo-structured-data', 'app');
            this.document.head.appendChild(script);
        }

        const structuredData =
            data.recipeStructuredData === undefined
                ? this.pageGraph(pageTitle, description, currentUrl, data)
                : {
                      '@context': 'https://schema.org',
                      ...data.recipeStructuredData,
                      url: currentUrl,
                      mainEntityOfPage: {
                          '@type': 'WebPage',
                          '@id': currentUrl,
                          breadcrumb: this.breadcrumbs(
                              currentUrl,
                              pageTitle,
                              data.recipeStructuredData['inLanguage'] === 'ru' ? 'ru' : 'en',
                              true,
                          ),
                      },
                  };
        script.textContent = JSON.stringify(structuredData).replaceAll('<', '\\u003c');
    }

    private pageBreadcrumbs(path: string, currentUrl: string, pageTitle: string): Record<string, unknown> | undefined {
        const normalized = stripPublicLocale(path);
        if (ROOT_PATHS.has(normalized) || (normalized !== '/explore' && !isPublicMarketingPath(path))) {
            return undefined;
        }
        return this.breadcrumbs(currentUrl, pageTitle, publicSiteLocale(path));
    }

    private breadcrumbs(currentUrl: string, pageTitle: string, locale: 'ru' | 'en', recipe = false): Record<string, unknown> {
        const home = this.siteUrls[locale];
        const items = [
            { name: DEFAULT_TITLE, item: home },
            ...(recipe ? [{ name: this.translate.instant('PUBLIC_RECIPES.CATALOG'), item: `${home}/explore` }] : []),
            { name: pageTitle.replace(/ \| Food Diary$/u, ''), item: currentUrl },
        ];
        return {
            '@type': 'BreadcrumbList',
            itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })),
        };
    }

    private applicationData(
        isLandingPage: boolean,
        description: string,
        inLanguage: string,
        featureList?: string[],
    ): SoftwareApplicationStructuredData {
        const currentSiteUrl = this.getCurrentSiteUrl();
        const applicationId = `${currentSiteUrl}/#app`;
        const softwareApplication: SoftwareApplicationStructuredData = {
            '@type': 'SoftwareApplication',
            '@id': applicationId,
            name: DEFAULT_TITLE,
            applicationCategory: 'HealthApplication',
            operatingSystem: 'Web',
            url: currentSiteUrl,
            description: isLandingPage ? description : this.getDescription({}),
            inLanguage,
        };

        if (isLandingPage) {
            softwareApplication.offers = {
                '@type': 'Offer',
                price: '0',
                priceCurrency: 'USD',
                availability: 'https://schema.org/InStock',
            };
        }

        if (featureList !== undefined) {
            softwareApplication.featureList = featureList;
        }

        return softwareApplication;
    }

    private pageGraph(pageTitle: string, description: string, currentUrl: string, data: SeoData): Record<string, unknown> {
        const currentSiteUrl = this.getCurrentSiteUrl();
        const inLanguage = resolveTranslateLanguage(this.translate) === 'ru' ? 'ru' : 'en';
        const path = data.path ?? this.document.location.pathname;
        const normalizedPath = stripPublicLocale(path);
        const isLandingPage = ROOT_PATHS.has(normalizedPath);
        const featureList = isLandingPage
            ? this.getLandingFeatureList()
            : this.getStructuredFeatureList(data.structuredDataBaseKey, data.structuredDataFeatureKeys);
        const faqEntity = isLandingPage
            ? this.getLandingFaqEntity(currentUrl)
            : this.getStructuredFaqEntity(data.structuredDataBaseKey, data.structuredDataFaqKeys, currentUrl);
        const applicationId = `${currentSiteUrl}/#app`;
        const describesApp = isLandingPage || featureList !== undefined;
        const publisher = { '@id': `${currentSiteUrl}/#organization` };
        const breadcrumb = this.pageBreadcrumbs(path, currentUrl, pageTitle);
        return {
            '@context': 'https://schema.org',
            '@graph': [
                {
                    '@type': 'Organization',
                    ...publisher,
                    name: DEFAULT_TITLE,
                    url: currentSiteUrl,
                    logo: `${currentSiteUrl}/assets/pwa/icon-512x512.png`,
                },
                {
                    '@type': 'WebSite',
                    '@id': `${currentSiteUrl}/#website`,
                    publisher,
                    name: DEFAULT_TITLE,
                    url: currentSiteUrl,
                    inLanguage,
                },
                ...(describesApp ? [this.applicationData(isLandingPage, description, inLanguage, featureList)] : []),
                {
                    '@type': publicPageType(normalizedPath),
                    breadcrumb,
                    ...(describesApp ? { about: { '@id': applicationId } } : {}),
                    ...(normalizedPath.startsWith('/guides/')
                        ? {
                              mainEntity: {
                                  '@type': 'Article',
                                  headline: pageTitle.replace(/ \| Food Diary$/u, ''),
                                  author: publisher,
                                  publisher,
                                  dateModified: PUBLIC_GUIDE_MODIFIED,
                                  description,
                                  image: data.imageUrl,
                                  inLanguage,
                                  mainEntityOfPage: currentUrl,
                              },
                          }
                        : {}),
                    name: pageTitle,
                    url: currentUrl,
                    description,
                    primaryImageOfPage: { '@type': 'ImageObject', url: data.imageUrl },
                    isPartOf: { '@id': `${currentSiteUrl}/#website` },
                    inLanguage,
                },
                ...(faqEntity !== null ? [faqEntity] : []),
            ],
        };
    }

    private getLandingFeatureList(): string[] {
        return [
            this.translate.instant('FEATURES.ITEMS.LOG_MEALS.TITLE'),
            this.translate.instant('FEATURES.ITEMS.MEAL_PLANS.TITLE'),
            this.translate.instant('FEATURES.ITEMS.STATISTICS.TITLE'),
            this.translate.instant('FEATURES.ITEMS.BODY_HISTORY.TITLE'),
            this.translate.instant('FEATURES.ITEMS.FASTING.TITLE'),
            this.translate.instant('LANDING_DIETOLOGIST.CARD.TITLE'),
        ];
    }

    private getLandingFaqEntity(currentUrl: string): Record<string, unknown> {
        const faqItems = ['APP_SCOPE', 'PLANNING', 'PROGRESS', 'DIETOLOGIST', 'TRACKING', 'SAFETY'] as const;

        return {
            '@type': 'FAQPage',
            url: currentUrl,
            inLanguage: resolveTranslateLanguage(this.translate) === 'ru' ? 'ru' : 'en',
            mainEntity: faqItems.map(item => ({
                '@type': 'Question',
                name: this.translate.instant(`LANDING_FAQ.ITEMS.${item}.QUESTION`),
                acceptedAnswer: {
                    '@type': 'Answer',
                    text: this.translate.instant(`LANDING_FAQ.ITEMS.${item}.ANSWER`),
                },
            })),
        };
    }

    private getStructuredFeatureList(baseKey?: string, featureKeys?: readonly string[]): string[] | undefined {
        if (baseKey === undefined || featureKeys === undefined || baseKey.length === 0 || featureKeys.length === 0) {
            return undefined;
        }

        return featureKeys.map(key => this.translate.instant(`${baseKey}.FEATURES.ITEMS.${key}.TITLE`));
    }

    private getStructuredFaqEntity(
        baseKey: string | undefined,
        faqKeys: readonly string[] | undefined,
        currentUrl: string,
    ): Record<string, unknown> | null {
        if (baseKey === undefined || faqKeys === undefined || baseKey.length === 0 || faqKeys.length === 0) {
            return null;
        }

        return {
            '@type': 'FAQPage',
            url: currentUrl,
            inLanguage: resolveTranslateLanguage(this.translate) === 'ru' ? 'ru' : 'en',
            mainEntity: faqKeys.map(item => ({
                '@type': 'Question',
                name: this.translate.instant(`${baseKey}.FAQ.ITEMS.${item}.QUESTION`),
                acceptedAnswer: {
                    '@type': 'Answer',
                    text: this.translate.instant(`${baseKey}.FAQ.ITEMS.${item}.ANSWER`),
                },
            })),
        };
    }
}
