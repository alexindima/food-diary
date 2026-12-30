import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { expect, it, vi } from 'vitest';

import { requiredItem } from '../../../testing/required-item';
import { AuthService } from '../../services/auth.service';
import { LocalizationService } from '../../shared/i18n/localization.service';
import routes from './public-recipe.routes';

@Component({ template: '' })
class CatalogOutlet {}

it.each([true, false])('applies public catalog locale only for guests, signed in=%s', async signedIn => {
    const locale = {
        applyLanguagePreferenceAsync: vi.fn().mockResolvedValue(undefined),
        loadApplicationTranslationsAsync: vi.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
        providers: [
            provideRouter([{ path: 'ru/explore', component: CatalogOutlet, canActivate: requiredItem(routes, 0).canActivate }]),
            { provide: AuthService, useValue: { isAuthenticated: (): boolean => signedIn } },
            { provide: LocalizationService, useValue: locale },
        ],
    });
    await RouterTestingHarness.create('/ru/explore');
    expect(locale.applyLanguagePreferenceAsync.mock.calls).toEqual(signedIn ? [] : [['ru']]);
    expect(locale.loadApplicationTranslationsAsync).toHaveBeenCalledTimes(signedIn ? 0 : 1);
});
