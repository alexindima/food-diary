import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslatePipe } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { MealPreviewEntry } from '../../../../components/shared/meals-preview/meals-preview-lib/meals-preview.types';
import { AuthService } from '../../../../services/auth.service';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { QuickMealService } from '../../../meals/contracts/quick-meal';
import { PublicAuthNavigationService } from '../../lib/public-auth-navigation.service';
import { LandingPreviewTourComponent } from './landing-preview-tour';

const AFTERNOON_SNACK_INDEX = 3;

describe('Landing meal preview', () => {
    it('seeks the matching point for both snacks without starting authentication', async () => {
        const navigation = { navigateAsync: vi.fn() };
        TestBed.overrideComponent(LandingPreviewTourComponent, {
            set: { imports: [TranslatePipe], schemas: [CUSTOM_ELEMENTS_SCHEMA] },
        });
        await TestBed.configureTestingModule({
            imports: [LandingPreviewTourComponent],
            providers: [
                provideTranslateTesting(),
                { provide: PublicAuthNavigationService, useValue: navigation },
                { provide: AuthService, useValue: { isAuthenticated: signal(false) } },
                { provide: QuickMealService, useValue: { syncPreview: vi.fn() } },
                { provide: BrowserWindowService, useValue: { matchMedia: (): null => null } },
            ],
        }).compileComponents();
        const fixture = TestBed.createComponent(LandingPreviewTourComponent);
        fixture.detectChanges();
        const list = fixture.debugElement.query(By.css('fd-meals-preview'));
        const entries = list.properties['entries'] as MealPreviewEntry[];
        const summary = fixture.debugElement.query(By.css('fd-day-nutrition-summary')).nativeElement as HTMLElement;
        const seekMeal = vi.fn();
        Object.assign(summary, { seekMeal });
        for (const entry of entries.filter(item => item.slot === 'SNACK')) {
            list.triggerEventHandler('open', entry.meal);
        }
        list.triggerEventHandler('open', { id: 'unknown' });
        expect(seekMeal.mock.calls).toEqual([[1], [AFTERNOON_SNACK_INDEX]]);
        expect(navigation.navigateAsync).not.toHaveBeenCalled();
    });
});
