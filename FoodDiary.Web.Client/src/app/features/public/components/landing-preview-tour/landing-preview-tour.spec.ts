import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslatePipe } from '@ngx-translate/core';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import type { MealPreviewEntry } from '../../../../components/shared/meals-preview/meals-preview-lib/meals-preview.types';
import { AuthService } from '../../../../services/auth.service';
import { BrowserWindowService } from '../../../../shared/platform/browser-window.service';
import { QuickMealService } from '../../../meals/contracts/quick-meal';
import { PublicAuthNavigationService } from '../../lib/public-auth-navigation.service';
import { LandingDayComponent } from './landing-day';
import { LandingPreviewTourComponent } from './landing-preview-tour';

const AFTERNOON_SNACK_INDEX = 3;

describe('Landing meal preview', () => {
    async function renderAsync(): Promise<{
        fixture: ComponentFixture<LandingPreviewTourComponent>;
        navigation: Pick<PublicAuthNavigationService, 'navigateAsync'>;
    }> {
        const navigation = { navigateAsync: vi.fn<PublicAuthNavigationService['navigateAsync']>() };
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
        return { fixture, navigation };
    }

    it('shows the full-day totals while collapsed and requests the tour when opened', () => {
        TestBed.configureTestingModule({ imports: [LandingDayComponent], providers: [provideTranslateTesting()] });
        const fixture = TestBed.createComponent(LandingDayComponent);
        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;
        const details = host.querySelector('details');
        const toggle = host.querySelector('summary');
        if (!(details instanceof HTMLDetailsElement) || !(toggle instanceof HTMLElement)) {
            throw new Error('Missing preview disclosure');
        }
        expect(details.open).toBe(false);
        const opened = vi.fn();
        fixture.componentInstance.expanded.subscribe(opened);
        toggle.click();
        expect(details.open).toBe(true);
        details.dispatchEvent(new Event('toggle'));
        expect(opened).toHaveBeenCalled();
        expect(toggle.textContent).toContain('1850');
        expect(toggle.textContent).toContain('139');
        toggle.click();
        expect(details.open).toBe(false);
    });

    it('seeks the matching point for both snacks without starting authentication', async () => {
        const { fixture, navigation } = await renderAsync();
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
