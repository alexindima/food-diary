import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { Subject } from 'rxjs';
import { describe, expect, it, type Mock, type MockInstance, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { PremiumPreviewDialogComponent } from '../../../dialogs/preview/premium-preview-dialog';
import { premiumFeatures, type PremiumPreviewData, type PremiumPreviewResult } from '../../../models/premium-features';
import { PremiumBenefitsCardComponent } from './premium-benefits-card';

type PreviewCall = (
    component: typeof PremiumPreviewDialogComponent,
    options: { data: PremiumPreviewData },
) => {
    afterClosed: () => Subject<PremiumPreviewResult | undefined>;
    close: () => void;
};
type RenderedBenefits = {
    fixture: ComponentFixture<PremiumBenefitsCardComponent>;
    result: Subject<PremiumPreviewResult | undefined>;
    open: Mock<PreviewCall>;
    close: Mock<() => void>;
    navigate: MockInstance<Router['navigateByUrl']>;
    card: HTMLElement;
};

function renderBenefits(accessActive = false): RenderedBenefits {
    const result = new Subject<PremiumPreviewResult | undefined>();
    const close = vi.fn<() => void>();
    const open = vi.fn<PreviewCall>(() => ({ afterClosed: (): Subject<PremiumPreviewResult | undefined> => result, close }));
    TestBed.configureTestingModule({
        imports: [PremiumBenefitsCardComponent],
        providers: [provideTranslateTesting(), provideRouter([]), { provide: FdUiDialogService, useValue: { open } }],
    });
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const fixture = TestBed.createComponent(PremiumBenefitsCardComponent);
    fixture.componentRef.setInput('accessActive', accessActive);
    fixture.componentRef.setInput('canTry', !accessActive);
    fixture.componentRef.setInput('hasPlans', !accessActive);
    fixture.detectChanges();
    const card = fixture.nativeElement as HTMLElement;
    return { fixture, result, close, open, navigate, card };
}

describe('Premium benefits', () => {
    it('previews a feature before offering a trial and ignores a stale trial action', () => {
        const { fixture, result, open, navigate, card } = renderBenefits();
        const trial = vi.fn();
        fixture.componentInstance.trial.subscribe(trial);
        card.querySelector<HTMLButtonElement>('.entry button')?.click();
        expect(open.mock.calls[0]?.[0]).toBe(PremiumPreviewDialogComponent);
        expect(open.mock.calls[0]?.[1].data).toMatchObject({ feature: premiumFeatures[0], canTry: true });
        expect(navigate).not.toHaveBeenCalled();
        fixture.componentRef.setInput('canTry', false);
        result.next('trial');
        expect(trial).not.toHaveBeenCalled();
    });

    it('offers the plans from comparison without directly starting checkout', () => {
        const { fixture, result, open, card } = renderBenefits();
        const plans = vi.fn();
        fixture.componentInstance.viewPlans.subscribe(plans);
        card.querySelector<HTMLButtonElement>('fd-ui-button:not(.entry) button')?.click();
        expect(open.mock.calls[0]?.[0]).toBe(PremiumPreviewDialogComponent);
        expect(open.mock.calls[0]?.[1].data).toMatchObject({ feature: null });
        result.next('plans');
        expect(plans).toHaveBeenCalledOnce();
    });

    it('opens meal entry, weekly review and recipe import directly with active access', () => {
        const { card, navigate, open } = renderBenefits(true);
        for (const action of card.querySelectorAll<HTMLButtonElement>('.entry button')) {
            action.click();
        }
        expect(navigate.mock.calls).toEqual([['/meals/add'], ['/weekly-check-in'], ['/recipes/add?mode=import']]);
        expect(open).not.toHaveBeenCalled();
    });

    it('opens the same recipe import from the active Premium example', () => {
        const { card, result, navigate } = renderBenefits(true);
        card.querySelector<HTMLButtonElement>('fd-ui-button:not(.entry) button')?.click();
        result.next(premiumFeatures[2]);
        expect(navigate).toHaveBeenCalledExactlyOnceWith('/recipes/add?mode=import');
    });

    it('closes an open preview on navigation and ignores any late action', () => {
        const { card, fixture, navigate, close, result } = renderBenefits(true);
        card.querySelector<HTMLButtonElement>('fd-ui-button:not(.entry) button')?.click();
        fixture.destroy();
        expect(close).toHaveBeenCalledOnce();
        result.next(premiumFeatures[0]);
        expect(navigate).not.toHaveBeenCalled();
    });
});
