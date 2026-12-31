import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { premiumFeatures, type PremiumPreviewData, type PremiumPreviewResult } from '../../models/premium-features';

@Component({
    selector: 'fd-premium-preview-dialog',
    imports: [
        TranslatePipe,
        NgOptimizedImage,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiDialogShellComponent,
        FdUiDialogFooterDirective,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './premium-preview-dialog.html',
    styleUrl: './premium-preview-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumPreviewDialogComponent {
    protected readonly data = inject<PremiumPreviewData>(FD_UI_DIALOG_DATA);
    protected readonly ref = inject(FdUiDialogRef<PremiumPreviewDialogComponent, PremiumPreviewResult>);
    private readonly examples = premiumFeatures.filter(feature => feature.id !== 'WEEK' || this.data.weeklyAnalysisAvailable);
    protected readonly rows = [
        { id: 'DIARY', free: true },
        { id: 'BODY', free: true },
        { id: 'OWN', free: true },
        ...this.examples.map(f => ({ id: f.id, free: false })),
    ];
    protected readonly tabs = this.examples.map(f => ({ value: f.id, labelKey: `PREMIUM_PAGE.EXAMPLES.${f.id}.TAB` }));
    protected readonly active = signal(this.examples.find(f => f.id === this.data.feature?.id)?.id ?? 'MEAL');
    protected readonly feature = computed(() => this.examples.find(f => f.id === this.active()) ?? premiumFeatures[0]);
    protected readonly section = computed(() => `PREMIUM_PAGE.EXAMPLES.${this.active()}`);
    protected readonly title = computed(() =>
        this.data.feature === null ? 'PREMIUM_PAGE.EXAMPLES.COMPARE_TITLE' : `PREMIUM_PAGE.FEATURES.${this.active()}.TITLE`,
    );
    protected readonly action = computed(() => {
        if (this.data.access) {
            return { label: `PREMIUM_PAGE.FEATURES.${this.active()}.ACTION`, value: this.feature() };
        }
        if (this.data.canTry) {
            return { label: 'PREMIUM_PAGE.OVERVIEW.START_TRIAL_ACTION', value: 'trial' } as const;
        }
        return this.data.hasPlans ? ({ label: 'PREMIUM_PAGE.PLANS.TITLE', value: 'plans' } as const) : null;
    });
}
