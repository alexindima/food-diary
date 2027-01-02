import { DOCUMENT, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PwaInstallService } from '../../../../shared/service-worker/pwa-install.service';
import { PwaInstallPromotionService } from '../../../../shared/service-worker/pwa-install-promotion.service';
import { PublicInstallInstructionsComponent } from './public-install-instructions';
import { PublicSiteHeaderComponent } from './public-site-header';

const pwa = {
    installMode: signal<'prompt' | 'ios' | null>(null),
    canShowAndroidInstallInstructions: signal(false),
    isInstalling: signal(false),
    installError: signal(false),
};
const installAsync = vi.fn<() => Promise<void>>();
const open = vi.fn();

async function createHeaderFixtureAsync(): Promise<ComponentFixture<PublicSiteHeaderComponent>> {
    pwa.installMode.set(null);
    pwa.canShowAndroidInstallInstructions.set(false);
    pwa.isInstalling.set(false);
    pwa.installError.set(false);
    installAsync.mockReset().mockResolvedValue();
    open.mockReset();
    await TestBed.configureTestingModule({
        imports: [PublicSiteHeaderComponent],
        providers: [
            provideRouter([]),
            provideTranslateTesting(),
            { provide: PwaInstallService, useValue: pwa },
            { provide: PwaInstallPromotionService, useValue: { installAsync } },
            { provide: FdUiDialogService, useValue: { open } },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(PublicSiteHeaderComponent);
    fixture.detectChanges();
    return fixture;
}

it('connects the home and planner pages in the current language from every public page', async () => {
    const fixture = await createHeaderFixtureAsync();
    const root = fixture.nativeElement as HTMLElement;
    const destinations = (): string[] =>
        Array.from(root.querySelectorAll<HTMLAnchorElement>('.public-header__links a'), link => link.pathname);
    expect(destinations()).toEqual(['/food-diary', '/meal-planner', '/explore', '/ai-calorie-tracker', '/pricing', '/about']);

    fixture.componentRef.setInput('path', '/ru/meal-planner?source=home#preview');
    fixture.detectChanges();
    expect(destinations()).toContain('/ru/meal-planner');
    expect(root.querySelector('.public-header__brand')?.getAttribute('href')).toBe('/ru');
    expect(root.querySelector('a[hreflang="en"]')?.getAttribute('href')).toBe('/meal-planner');
    expect(root.querySelector('a[hreflang="ru"]')?.getAttribute('aria-current')).toBe('page');

    fixture.componentRef.setInput('path', '/ru/contact');
    fixture.detectChanges();
    expect(destinations()).toEqual([
        '/ru/food-diary',
        '/ru/meal-planner',
        '/ru/explore',
        '/ru/ai-calorie-tracker',
        '/ru/pricing',
        '/ru/about',
    ]);
});

it('shows the labeled install action in the compact menu and restores focus to its trigger', async () => {
    const fixture = await createHeaderFixtureAsync();
    const root = fixture.nativeElement as HTMLElement;
    pwa.installMode.set('ios');
    fixture.detectChanges();
    const trigger = root.querySelector('.public-header__menu button');
    if (!(trigger instanceof HTMLButtonElement)) {
        throw new Error('Expected a navigation menu button');
    }
    trigger.click();
    fixture.detectChanges();
    const action = TestBed.inject(DOCUMENT).querySelector('.public-header__install-item button');
    if (!(action instanceof HTMLButtonElement)) {
        throw new Error('Expected the menu installation action');
    }
    expect(action.textContent).toContain('PUBLIC_SITE.INSTALL');
    action.click();
    await vi.dynamicImportSettled();
    await vi.waitFor(() => {
        expect(open).toHaveBeenCalledExactlyOnceWith(PublicInstallInstructionsComponent, {
            size: 'sm',
            data: 'ios',
            restoreFocus: trigger,
        });
    });
});

describe('Public site header', () => {
    let fixture: ComponentFixture<PublicSiteHeaderComponent>;
    let root: HTMLElement;

    beforeEach(async () => {
        fixture = await createHeaderFixtureAsync();
        const element: unknown = fixture.nativeElement;
        if (!(element instanceof HTMLElement)) {
            throw new Error('Expected the public header element');
        }
        root = element;
    });

    function installButton(): HTMLButtonElement | null {
        return root.querySelector('.public-header__install button');
    }

    it('hides installation when unavailable or already installed and responds to a later browser offer', () => {
        expect(installButton()).toBeNull();
        pwa.installMode.set('prompt');
        fixture.detectChanges();
        expect(installButton()?.getAttribute('aria-label')).toBe('PUBLIC_SITE.INSTALL');
        pwa.installMode.set(null);
        fixture.detectChanges();
        expect(installButton()).toBeNull();
    });

    it('starts native installation directly in the click handler', async () => {
        pwa.canShowAndroidInstallInstructions.set(true);
        pwa.installMode.set('prompt');
        fixture.detectChanges();
        installButton()?.click();
        expect(installAsync).toHaveBeenCalledOnce();
        expect(open).not.toHaveBeenCalled();
        await fixture.whenStable();
    });

    it.each(['android', 'ios'] as const)('opens %s instructions once and sets the return focus target', async platform => {
        pwa.canShowAndroidInstallInstructions.set(platform === 'android');
        pwa.installMode.set(platform === 'ios' ? 'ios' : null);
        fixture.detectChanges();
        const trigger = installButton();
        expect(trigger?.getAttribute('aria-haspopup')).toBe('dialog');
        trigger?.click();
        trigger?.click();
        await vi.waitFor(() => {
            expect(open).toHaveBeenCalledExactlyOnceWith(PublicInstallInstructionsComponent, {
                size: 'sm',
                data: platform,
                restoreFocus: trigger,
            });
        });
        expect(installAsync).not.toHaveBeenCalled();
    });

    it('skips outdated installation instructions when the platform changes during loading', async () => {
        pwa.canShowAndroidInstallInstructions.set(true);
        fixture.detectChanges();
        installButton()?.click();
        fixture.detectChanges();
        expect(installButton()?.disabled).toBe(true);

        pwa.installMode.set('ios');

        await vi.waitFor(() => {
            fixture.detectChanges();
            expect(installButton()?.disabled).toBe(false);
        });
        expect(open).not.toHaveBeenCalled();
    });

    it('prevents repeat clicks while installing and shows a failed prompt message', () => {
        pwa.isInstalling.set(true);
        fixture.detectChanges();
        expect(installButton()?.disabled).toBe(true);
        pwa.isInstalling.set(false);
        pwa.installError.set(true);
        fixture.detectChanges();
        expect(installButton()).toBeNull();
        expect(root.textContent).toContain('PWA.INSTALL.ERROR');
    });
});

describe('Public install instructions', () => {
    it.each([
        { platform: 'android', steps: ['PWA.INSTALL.ANDROID_ADD', 'PWA.INSTALL.ANDROID_CHROME'] },
        { platform: 'ios', steps: ['PWA.INSTALL.IOS_SAFARI', 'PWA.INSTALL.IOS_SHARE', 'PWA.INSTALL.IOS_ADD'] },
    ])('renders the $platform instructions in their order', async ({ platform, steps }) => {
        await TestBed.configureTestingModule({
            providers: [provideTranslateTesting(), { provide: FD_UI_DIALOG_DATA, useValue: platform }],
        }).compileComponents();
        const fixture = TestBed.createComponent(PublicInstallInstructionsComponent);
        fixture.detectChanges();

        const root = fixture.nativeElement as HTMLElement;
        expect(Array.from(root.querySelectorAll('ol li'), step => step.textContent.trim())).toEqual(steps);
    });
});
