import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { describe, expect, it } from 'vitest';

import { premiumFeatures, type PremiumPreviewData } from '../../models/premium-features';
import { PremiumPreviewDialogComponent } from './premium-preview-dialog';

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
