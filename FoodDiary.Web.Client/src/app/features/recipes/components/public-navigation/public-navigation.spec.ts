import { DOCUMENT } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { TranslateService } from '@ngx-translate/core';
import { FdUiDialogService, FdUiMenuItemComponent } from 'fd-ui-kit';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { AuthService } from '../../../../services/auth.service';
import { LocalizationService } from '../../../../shared/i18n/localization.service';
import { ThemeService } from '../../../../shared/theme/theme.service';
import { PublicAuthDialogService } from '../../../public/contracts/auth-dialog';
import { PublicRecipeNavigationComponent } from './public-navigation';

const authenticated = signal(false);
const APPEARANCE_TRIGGER = '[aria-label="PUBLIC_RECIPES.THEME"]';
const APPEARANCE_DIALOG = 'fd-appearance-dialog';
const dialog = { openAsync: vi.fn().mockResolvedValue(null) };
const localization = {
    applyLanguagePreferenceAsync: vi.fn().mockResolvedValue(undefined),
    loadTranslationsForRouteAsync: vi.fn().mockResolvedValue(undefined),
};
beforeEach(() => {
    authenticated.set(false);
    vi.clearAllMocks();
    vi.stubGlobal(
        'matchMedia',
        vi.fn(() => ({ matches: false })),
    );
    TestBed.configureTestingModule({
        imports: [PublicRecipeNavigationComponent],
        providers: [
            provideRouter([
                { path: 'explore', component: PublicRecipeNavigationComponent },
                { path: 'ru/explore', component: PublicRecipeNavigationComponent },
                { path: 'explore/:id', component: PublicRecipeNavigationComponent },
            ]),
            provideTranslateTesting(),
            provideHttpClient(),
            provideHttpClientTesting(),
            { provide: AuthService, useValue: { isAuthenticated: authenticated } },
            { provide: PublicAuthDialogService, useValue: dialog },
            { provide: LocalizationService, useValue: localization },
        ],
    });
    TestBed.inject(TranslateService).use('en');
});
afterEach(() => {
    TestBed.inject(FdUiDialogService).closeAll();
    vi.unstubAllGlobals();
});
function create(): ComponentFixture<PublicRecipeNavigationComponent> {
    const fixture = TestBed.createComponent(PublicRecipeNavigationComponent);
    fixture.detectChanges();
    return fixture;
}
function click(root: ParentNode, selector: string): void {
    const button = root.querySelector(selector);
    if (!(button instanceof HTMLButtonElement)) {
        throw new Error(`Expected a button matching ${selector}`);
    }
    button.click();
}
async function renderAppearanceAfterImportAsync(): Promise<void> {
    await vi.dynamicImportSettled();
    TestBed.tick();
}
it('links the brand home and keeps guest controls out of the authenticated shell', () => {
    const fixture = create();
    expect((fixture.nativeElement as HTMLElement).querySelector('.public-header__brand')?.getAttribute('href')).toBe('/');
    authenticated.set(true);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('nav')).toBeNull();
});
it('uses the selected locale for marketing links and the catalog route', async () => {
    const fixture = create();
    TestBed.inject(TranslateService).use('ru');
    await fixture.whenStable();
    fixture.detectChanges();

    const navigation = fixture.nativeElement as HTMLElement;
    expect(navigation.querySelector('.public-header__brand')?.getAttribute('href')).toBe('/ru');
    expect(Array.from(navigation.querySelectorAll('.public-header__links a'), link => link.getAttribute('href'))).toEqual([
        '/ru/food-diary',
        '/ru/meal-planner',
        '/ru/explore',
        '/ru/ai-calorie-tracker',
        '/ru/pricing',
        '/ru/about',
    ]);
});
it('preserves catalog filters and resets pagination only on an actual language change', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/explore?search=Soup&language=all&page=2');
    const fixture = create();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('a[hreflang="en"]')?.getAttribute('href')).toBe(router.url);
    expect(root.querySelector('a[hreflang="ru"]')?.getAttribute('href')).toBe('/ru/explore?search=Soup&language=all');
    await router.navigateByUrl('/explore?language=en&category=salads&page=3');
    fixture.detectChanges();
    expect(root.querySelector('a[hreflang="ru"]')?.getAttribute('href')).toBe('/ru/explore?category=salads');
});
it('does not reload translations when choosing the active language', async () => {
    await TestBed.inject(Router).navigateByUrl('/explore/recipe-id');
    const fixture = create();
    click(fixture.nativeElement as HTMLElement, '[lang="en"] button');
    await fixture.whenStable();
    expect(localization.applyLanguagePreferenceAsync).not.toHaveBeenCalled();
});

it('switches the language in place on a recipe without linking to a missing translated route', async () => {
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/explore/recipe-id#recipe-steps');
    const fixture = create();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('a[hreflang]')).toBeNull();
    expect(root.querySelector('[lang="en"] button')?.getAttribute('aria-pressed')).toBe('true');
    click(root, '[lang="ru"] button');
    await fixture.whenStable();
    expect(localization.applyLanguagePreferenceAsync).toHaveBeenCalledWith('ru');
    expect(localization.loadTranslationsForRouteAsync).toHaveBeenCalledWith('/explore/recipe-id#recipe-steps');
    expect(router.url).toBe('/explore/recipe-id#recipe-steps');
});
it('opens the shared appearance dialog with local guest persistence', async () => {
    const theme = TestBed.inject(ThemeService);
    const open = vi.spyOn(TestBed.inject(FdUiDialogService), 'open');
    const fixture = create();
    click(fixture.nativeElement as HTMLElement, APPEARANCE_TRIGGER);
    await renderAppearanceAfterImportAsync();
    expect(open).toHaveBeenCalledWith(expect.any(Function), {
        size: 'md',
        data: { theme: theme.theme(), uiStyle: theme.uiStyle(), persistence: 'local' },
    });
    expect(TestBed.inject(DOCUMENT).querySelector(APPEARANCE_DIALOG)?.textContent).toContain('DASHBOARD.APPEARANCE.LOCAL_DEVICE_HINT');
});
it('opens one appearance dialog for repeated clicks and opens it again after close', async () => {
    const fixture = create();
    const navigation = fixture.nativeElement as HTMLElement;
    const document = TestBed.inject(DOCUMENT);
    click(navigation, APPEARANCE_TRIGGER);
    click(navigation, APPEARANCE_TRIGGER);
    await renderAppearanceAfterImportAsync();

    expect(document.querySelectorAll(APPEARANCE_DIALOG)).toHaveLength(1);
    click(document, `${APPEARANCE_DIALOG} [aria-label="COMMON.CLOSE"]`);
    await fixture.whenStable();
    expect(document.querySelector(APPEARANCE_DIALOG)).toBeNull();

    click(navigation, APPEARANCE_TRIGGER);
    await renderAppearanceAfterImportAsync();
    expect(document.querySelectorAll(APPEARANCE_DIALOG)).toHaveLength(1);
});
it('does not open appearance settings after its navigation owner is destroyed', async () => {
    const fixture = create();
    click(fixture.nativeElement as HTMLElement, APPEARANCE_TRIGGER);
    fixture.destroy();
    await renderAppearanceAfterImportAsync();

    expect(TestBed.inject(DOCUMENT).querySelector(APPEARANCE_DIALOG)).toBeNull();
});
it('closes appearance settings when its navigation owner is destroyed', async () => {
    const fixture = create();
    const document = TestBed.inject(DOCUMENT);
    click(fixture.nativeElement as HTMLElement, APPEARANCE_TRIGGER);
    await renderAppearanceAfterImportAsync();
    expect(document.querySelector(APPEARANCE_DIALOG)).not.toBeNull();

    fixture.destroy();
    expect(document.querySelector(APPEARANCE_DIALOG)).toBeNull();
});
it('keeps sign in visible outside the mobile menu and all six links inside it', async () => {
    await TestBed.inject(Router).navigateByUrl('/explore?language=all');
    const fixture = create();
    click(fixture.nativeElement as HTMLElement, '.public-header__login button');
    expect(dialog.openAsync).toHaveBeenCalledWith(expect.objectContaining({ mode: 'login', returnUrl: TestBed.inject(Router).url }));
    click(fixture.nativeElement as HTMLElement, '.public-header__menu button');
    fixture.detectChanges();
    const document = TestBed.inject(DOCUMENT);
    const links = fixture.debugElement
        .queryAll(By.directive(FdUiMenuItemComponent))
        .map(element => element.injector.get(FdUiMenuItemComponent).routerLink());
    expect(links.filter(Boolean)).toEqual(['/food-diary', '/meal-planner', '/explore', '/ai-calorie-tracker', '/pricing', '/about']);
    expect(document.querySelector('fd-ui-menu-item:last-child button')?.textContent).toContain('PUBLIC_RECIPES.THEME');
});
