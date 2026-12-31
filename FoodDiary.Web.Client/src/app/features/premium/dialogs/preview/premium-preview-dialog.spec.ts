import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { premiumFeatures, type PremiumPreviewData } from '../../models/premium-features';
import { PremiumPreviewDialogComponent } from './premium-preview-dialog';

function renderPreview(data: PremiumPreviewData): {
    fixture: ComponentFixture<PremiumPreviewDialogComponent>;
    root: HTMLElement;
    close: ReturnType<typeof vi.fn>;
    click: (key: string) => void;
} {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [PremiumPreviewDialogComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FD_UI_DIALOG_DATA, useValue: data },
            { provide: FdUiDialogRef, useValue: { close } },
        ],
    });
    const fixture = TestBed.createComponent(PremiumPreviewDialogComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const click = (key: string): void => {
        const button = Array.from(root.querySelectorAll('button')).find(item => item.textContent.includes(key));
        if (button === undefined) {
            throw new Error(`Missing preview action ${key}`);
        }
        button.click();
        fixture.detectChanges();
    };
    return { root, close, click, fixture };
}

describe('Premium preview actions', () => {
    it('opens the selected example when access is active', () => {
        const { root, close, click } = renderPreview({
            feature: premiumFeatures[1],
            access: true,
            weeklyAnalysisAvailable: true,
            canTry: false,
            hasPlans: false,
        });
        expect(root.textContent).toContain('PREMIUM_PAGE.FEATURES.WEEK.TITLE');
        click('PREMIUM_PAGE.EXAMPLES.RECIPE.TAB');
        expect(root.textContent).toContain('PREMIUM_PAGE.EXAMPLES.RECIPE.DESCRIPTION');
        click('PREMIUM_PAGE.FEATURES.RECIPE.ACTION');
        expect(close).toHaveBeenCalledExactlyOnceWith(premiumFeatures[2]);
    });

    it('never opens the unavailable weekly analysis after a stale selection event', () => {
        const { fixture, close, root } = renderPreview({
            feature: premiumFeatures[2],
            access: true,
            weeklyAnalysisAvailable: false,
            canTry: false,
            hasPlans: false,
        });
        fixture.debugElement.query(By.css('fd-ui-segmented-toggle')).triggerEventHandler('selectedValueChange', 'WEEK');
        fixture.detectChanges();
        const buttons = root.querySelectorAll<HTMLButtonElement>('.fd-ui-actions button');
        expect(buttons).toHaveLength(2);
        buttons.item(1).click();
        expect(close).toHaveBeenCalledExactlyOnceWith(premiumFeatures[0]);
    });

    it.each([
        { canTry: true, hasPlans: true, key: 'PREMIUM_PAGE.OVERVIEW.START_TRIAL_ACTION', result: 'trial' },
        { canTry: false, hasPlans: true, key: 'PREMIUM_PAGE.PLANS.TITLE', result: 'plans' },
        { canTry: false, hasPlans: false, key: 'COMMON.CLOSE', result: null },
    ])('offers $key in the comparison footer', ({ canTry, hasPlans, key, result }) => {
        const { root, close, click } = renderPreview({ feature: null, access: false, weeklyAnalysisAvailable: true, canTry, hasPlans });
        expect(root.textContent).toContain('PREMIUM_PAGE.EXAMPLES.COMPARE_TITLE');
        expect(root.querySelectorAll('.fd-ui-actions button')).toHaveLength(result === null ? 1 : 2);
        click(key);
        if (result === null) {
            expect(close).toHaveBeenCalledExactlyOnceWith();
        } else {
            expect(close).toHaveBeenCalledExactlyOnceWith(result);
        }
    });
});

describe('Premium examples and plan comparison', () => {
    it.each([true, false])('keeps the weekly example and comparison aligned with analysis availability (%s)', available => {
        const data: PremiumPreviewData = {
            feature: premiumFeatures[1],
            weeklyAnalysisAvailable: available,
            access: false,
            canTry: true,
            hasPlans: true,
        };
        TestBed.configureTestingModule({
            providers: [
                { provide: FD_UI_DIALOG_DATA, useValue: data },
                { provide: FdUiDialogRef, useValue: {} },
            ],
        });
        const dialog = TestBed.runInInjectionContext(() => new PremiumPreviewDialogComponent());
        const features = available ? ['MEAL', 'WEEK', 'RECIPE'] : ['MEAL', 'RECIPE'];
        expect(dialog['rows'].map(item => item.id)).toEqual(['DIARY', 'BODY', 'OWN', ...features]);
        expect(dialog['tabs'].map(item => item.value)).toEqual(features);
        expect(dialog['active']()).toBe(available ? 'WEEK' : 'MEAL');
    });
});
