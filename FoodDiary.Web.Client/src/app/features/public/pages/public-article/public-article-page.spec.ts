import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { TranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import en from '../../../../../../assets/i18n/en/seo.json';
import ru from '../../../../../../assets/i18n/ru/seo.json';
import { environment } from '../../../../../environments/environment';
import { requiredItem } from '../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PUBLIC_GUIDE_MODIFIED } from '../../../../config/public-guide';
import { localizedPublicPath, PUBLIC_INFORMATION_PAGES, type PublicSiteLocale } from '../../../../config/public-site-paths';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { PublicAuthDialogService } from '../../lib/public-auth-dialog.service';
import { PrivacyPolicyComponent } from '../privacy-policy/privacy-policy';
import { PublicArticlePageComponent } from './public-article-page';
import { PublicArticlePreviewComponent } from './public-article-preview';
import { RecipeCalculatorComponent } from './recipe-calculator';

type ArticleFixture = { root: HTMLElement; harness: RouterTestingHarness };

async function renderAsync(lang: PublicSiteLocale, path: string): Promise<ArticleFixture> {
    const routes = PUBLIC_INFORMATION_PAGES.map(page => ({
        path: localizedPublicPath(`/${page.path}`, lang).slice(1),
        component: PublicArticlePageComponent,
        data: { publicPageKey: page.baseKey },
    }));
    TestBed.configureTestingModule({
        providers: [provideTranslateTesting({ lang }), provideRouter(routes, withComponentInputBinding())],
    });
    TestBed.inject(TranslateService).setTranslation(lang, lang === 'ru' ? ru : en);
    const harness = await RouterTestingHarness.create(localizedPublicPath(path, lang));
    const root = harness.routeNativeElement;
    if (!(root instanceof HTMLElement)) {
        throw new Error('Expected a public article');
    }
    expect(root.querySelectorAll('h1')).toHaveLength(1);
    expect(root.textContent).not.toContain('PUBLIC_PAGES.');
    return { root, harness };
}

describe.each(['ru', 'en'] as const)('Public articles in %s', lang => {
    const copy = (lang === 'ru' ? ru : en).PUBLIC_PAGES;

    it('explains trial eligibility first and keeps launch prices below the plan comparison', async () => {
        const { root } = await renderAsync(lang, '/pricing');
        const hero = root.querySelector('.hero');
        expect(hero?.textContent).toContain(copy.PRICING.PREVIEW.TITLE);
        expect(hero?.textContent).toContain(copy.PRICING.PREVIEW.ELIGIBILITY);
        expect(hero?.textContent).toContain(copy.PRICING.PREVIEW.AVAILABILITY);
        expect(hero?.querySelector('dd')?.textContent).toBe(copy.PRICING.PREVIEW.FREE_AMOUNT);
        expect(hero?.textContent).not.toContain('$');
        expect(root.querySelector('caption')?.textContent).toContain(copy.PRICING.COMPARISON.TITLE);
        expect(root.querySelector('table + .planned-prices')?.textContent).toContain(copy.PRICING.LAUNCH.AVAILABILITY);
        expect(Array.from(root.querySelectorAll('.planned-prices dd'), cell => cell.textContent.trim())).toEqual(['$7.99', '$69.99']);
        const dialog = vi.spyOn(TestBed.inject(PublicAuthDialogService), 'openAsync').mockResolvedValue({ afterClosed: () => of(null) });
        root.querySelector<HTMLButtonElement>('.start button')?.click();
        expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ mode: 'register', returnUrl: '/premium' }));
        expect(TestBed.inject(Router).url).toBe(localizedPublicPath('/pricing', lang));
    });

    it('opens the support mailbox and keeps policy links in the chosen language', async () => {
        const { root } = await renderAsync(lang, '/contact');
        expect(root.querySelector('.email')?.getAttribute('href')).toBe(`mailto:${environment.supportEmail}`);
        expect(Array.from(root.querySelectorAll('nav a'), link => link.getAttribute('href'))).toEqual(
            ['/pricing', '/refund-policy', '/privacy-policy'].map(path => localizedPublicPath(path, lang)),
        );
        expect(
            Array.from(root.querySelectorAll<HTMLAnchorElement>('.subjects a'), link => new URL(link.href).searchParams.get('subject')),
        ).toEqual(Object.values(copy.CONTACT.SECTIONS).map(section => section.TITLE));
        expect(root.querySelectorAll('.start')).toHaveLength(0);
    });

    it('matches the portion and dressing to each recognition input and recalculates corrections', async () => {
        const { root, harness } = await renderAsync(lang, '/ai-calorie-tracker');
        const dressing = root.querySelector('#include-dressing');
        if (!(dressing instanceof HTMLInputElement)) {
            throw new Error('Missing oil confirmation');
        }
        const result = (): string | undefined => root.querySelector('output')?.textContent;
        const options = root.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
        expect(result()).toContain('250');
        expect(result()).toContain('360');
        dressing.click();
        harness.detectChanges();
        expect(result()).toContain('260');
        expect(result()).toContain('450');
        requiredItem(options, 1).click();
        harness.detectChanges();
        expect(dressing.checked).toBe(false);
        expect(result()).toContain('500');
        expect(result()).toContain('720');
        expect(root.querySelector('.recognized b')?.textContent).toContain('200');
        requiredItem(options, 2).click();
        harness.detectChanges();
        expect(dressing.checked).toBe(true);
        expect(result()).toContain('260');
        expect(result()).toContain('450');
        expect(root.querySelector('.recognized')?.textContent).toContain(copy.AI.OIL);
        dressing.click();
        harness.detectChanges();
        expect(result()).toContain('360');
        expect(root.querySelector('.recognized')?.textContent).not.toContain(copy.AI.OIL);
    });
});

describe.each(['ru', 'en'] as const)('Examples and useful links in %s', lang => {
    const copy = (lang === 'ru' ? ru : en).PUBLIC_PAGES;
    it('links to support, the calculation guide and data policy from the about page', async () => {
        const { root } = await renderAsync(lang, '/about');
        expect(Array.from(root.querySelectorAll('nav a'), link => link.getAttribute('href'))).toEqual(
            ['/contact', '/guides/calories-in-homemade-meals', '/privacy-policy'].map(path => localizedPublicPath(path, lang)),
        );
        expect(root.querySelector('.next a')?.getAttribute('href')).toBe(localizedPublicPath('/contact', lang));
    });

    it.each([
        ['/ai-calorie-tracker', copy.AI.PREVIEW],
        ['/guides/how-to-keep-a-food-diary', copy.DIARY_GUIDE.PREVIEW],
    ] as const)('switches between the three examples on %s', async (path, example) => {
        const { root, harness } = await renderAsync(lang, path);
        const options = root.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
        const entries = [example.FIRST, example.SECOND, example.THIRD];
        expect(options).toHaveLength(entries.length);
        for (const [index, entry] of entries.entries()) {
            const button = requiredItem(options, index);
            expect(button.textContent.trim()).toBe(entry.LABEL);
            button.click();
            harness.detectChanges();
            expect(button.getAttribute('aria-checked')).toBe('true');
            expect(root.querySelector('.detail strong')?.textContent).toBe(entry.TITLE);
            expect(root.querySelector('.detail p')?.textContent).toBe(entry.TEXT);
        }
    });

    it.each([
        {
            path: '/guides/how-to-keep-a-food-diary',
            guide: copy.DIARY_GUIDE,
            calories: ['280', '106', '40'],
            total: '426',
            related: '/food-log',
        },
        {
            path: '/guides/calories-in-homemade-meals',
            guide: copy.RECIPE_GUIDE,
            calories: ['540', '230', '40', '90'],
            total: '900',
            related: '/explore',
        },
    ])('shows the author, ingredient breakdown and second scenario for $path', async ({ path, guide, calories, total, related }) => {
        const { root } = await renderAsync(lang, path);
        const author = root.querySelector('a[rel="author"]');
        expect(author?.textContent).toBe(guide.AUTHOR);
        expect(author?.getAttribute('href')).toBe(localizedPublicPath('/about', lang));
        expect(root.querySelector('.byline time')?.getAttribute('datetime')).toBe(PUBLIC_GUIDE_MODIFIED);
        expect(root.querySelector('caption')?.textContent.trim()).toBe(guide.EXAMPLE.CAPTION);
        expect(Array.from(root.querySelectorAll('tbody th'), cell => cell.textContent.trim())).toEqual(Object.values(guide.EXAMPLE.FOODS));
        expect(Array.from(root.querySelectorAll('tbody td:last-child'), cell => cell.textContent.trim())).toEqual(calories);
        expect(root.querySelector('tfoot td')?.textContent).toBe(total);
        expect(root.textContent).toContain(guide.SCENARIO.THIRD.TEXT);
        expect(root.querySelector('fd-public-guide-example a')?.getAttribute('href')).toBe(localizedPublicPath(related, lang));
    });
});

describe.each(['ru', 'en'] as const)('Public guides in %s', lang => {
    const copy = (lang === 'ru' ? ru : en).PUBLIC_PAGES;

    it('links directly to the steps and the serving calculator from the first entry guide', async () => {
        const path = '/guides/how-to-keep-a-food-diary';
        const { root } = await renderAsync(lang, path);
        expect(root.querySelector('.steps-link')?.getAttribute('href')).toBe(`${localizedPublicPath(path, lang)}#guide-steps`);
        expect(root.querySelector('#guide-steps')?.textContent).toBe(copy.DIARY_GUIDE.SECTION_TITLE);
        expect(root.querySelector('.topic a')?.getAttribute('href')).toBe(localizedPublicPath('/guides/calories-in-homemade-meals', lang));
    });

    it('uses one calculator for sample and custom servings and preserves edited dish values', async () => {
        const { root, harness } = await renderAsync(lang, '/guides/calories-in-homemade-meals');
        const field = (name: string): HTMLInputElement => {
            const input = root.querySelector(`#recipe-${name}`);
            if (!(input instanceof HTMLInputElement)) {
                throw new Error(`Missing ${name}`);
            }
            return input;
        };
        const enter = (name: string, value: string): void => {
            const input = field(name);
            input.value = value;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            harness.detectChanges();
        };
        const result = (): string | undefined => root.querySelector('fd-recipe-calculator output b')?.textContent;
        const controls = root.querySelectorAll<HTMLButtonElement>('button[role="radio"]');
        expect(root.querySelectorAll('fd-recipe-calculator')).toHaveLength(1);
        expect(result()).toContain('225');
        const large = requiredItem(controls, 2);
        large.click();
        harness.detectChanges();
        expect(field('serving').value).toBe('450');
        expect(result()).toContain('675');
        enter('calories', '800');
        enter('cooked', '400');
        expect(result()).toBeUndefined();
        expect(root.querySelector('.summary')?.textContent).toContain(copy.RECIPE_GUIDE.MATH.TOO_LARGE.replace('{{limit}}', '400'));
        requiredItem(controls, 1).click();
        harness.detectChanges();
        expect(field('calories').value).toBe('800');
        expect(field('cooked').value).toBe('400');
        expect(result()).toContain('600');
        enter('serving', '');
        expect(result()).toBeUndefined();
        enter('serving', lang === 'ru' ? '20,5' : '20.5');
        expect(root.querySelectorAll('[role="radio"][aria-checked="true"]')).toHaveLength(0);
        expect(result()).toContain('41');
        enter('serving', '150');
        expect(requiredItem(controls, 0).getAttribute('aria-checked')).toBe('true');
        expect(result()).toContain('300');
        expect(root.querySelector('a[href$="/explore"]')?.getAttribute('href')).toBe(localizedPublicPath('/explore', lang));
    });
});

describe('Public page fallbacks', () => {
    it.each([undefined, ''])('skips copying an unconfigured support address (%s)', async supportEmail => {
        const copyTextAsync = vi.fn();
        TestBed.configureTestingModule({
            providers: [provideTranslateTesting(), provideRouter([]), { provide: BrowserWindowService, useValue: { copyTextAsync } }],
        });
        const page = TestBed.createComponent(PublicArticlePageComponent).componentInstance;
        Object.defineProperty(page, 'supportEmail', { value: supportEmail });
        await page['copyEmailAsync']();
        expect(copyTextAsync).not.toHaveBeenCalled();
        expect(page['feedback']()).toBe('PUBLIC_PAGES.CONTACT.COPY_FAILED');
    });

    it('reports a denied clipboard write and lets the visitor retry', async () => {
        const copyTextAsync = vi.fn().mockRejectedValueOnce(new Error('Denied')).mockResolvedValue(undefined);
        TestBed.configureTestingModule({
            providers: [provideTranslateTesting(), provideRouter([]), { provide: BrowserWindowService, useValue: { copyTextAsync } }],
        });
        const page = TestBed.createComponent(PublicArticlePageComponent).componentInstance;
        Object.defineProperty(page, 'supportEmail', { value: 'help@example.test' });
        await page['copyEmailAsync']();
        expect(page['feedback']()).toBe('PUBLIC_PAGES.CONTACT.COPY_FAILED');
        await page['copyEmailAsync']();
        expect(copyTextAsync).toHaveBeenCalledWith('help@example.test');
        expect(page['feedback']()).toBe('PUBLIC_PAGES.CONTACT.COPIED');
    });

    it('ignores missing policy markup and non-directory preview links', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting({ lang: 'en' }), provideRouter([])] });
        TestBed.inject(TranslateService).setTranslation('en', { PRIVACY_POLICY: { CONTENT: { heading: 'Unstructured' } } });
        const policy = TestBed.createComponent(PrivacyPolicyComponent);
        expect(policy.componentInstance['sections']()).toEqual([]);
        const preview = TestBed.createComponent(PublicArticlePreviewComponent);
        preview.componentRef.setInput('preview', { kind: 'pricing' });
        expect(preview.componentInstance['links']()).toEqual([]);
    });

    it('formats the cooked weight limit before a language is selected', () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const calculator = TestBed.createComponent(RecipeCalculatorComponent).componentInstance;
        calculator['fields'].cooked().value.set(0);
        expect(calculator['result']()).toEqual({ error: 'PUBLIC_PAGES.RECIPE_GUIDE.MATH.INVALID.cooked', limit: '1,000,000' });
    });
});
