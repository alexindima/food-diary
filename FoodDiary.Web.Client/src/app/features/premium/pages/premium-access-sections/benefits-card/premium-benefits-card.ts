import { ChangeDetectionStrategy, Component, DestroyRef, inject, input, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { PremiumPreviewDialogComponent } from '../../../dialogs/preview/premium-preview-dialog';
import { type PremiumFeature, premiumFeatures, type PremiumPreviewData, type PremiumPreviewResult } from '../../../models/premium-features';
import { PremiumTrialReportComponent } from './premium-trial-report';

@Component({
    selector: 'fd-premium-benefits-card',
    imports: [FdUiCardComponent, FdUiIconComponent, FdUiButtonComponent, TranslatePipe, SkeletonComponent, PremiumTrialReportComponent],
    templateUrl: './premium-benefits-card.html',
    styleUrl: './premium-benefits-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumBenefitsCardComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    public readonly accessActive = input(false);
    public readonly trialActive = input(false);
    public readonly loading = input(false);
    public readonly canTry = input(false);
    public readonly hasPlans = input(false);
    public readonly trial = output();
    public readonly viewPlans = output();
    protected readonly benefits = premiumFeatures;
    protected select(feature: PremiumFeature): void {
        if (this.accessActive()) {
            void this.router.navigateByUrl(feature.path);
        } else {
            this.preview(feature);
        }
    }
    protected preview(feature: PremiumFeature | null): void {
        const ref = this.dialogs.open<PremiumPreviewDialogComponent, PremiumPreviewData, PremiumPreviewResult>(
            PremiumPreviewDialogComponent,
            {
                preset: 'detail',
                size: 'sm',
                data: { feature, access: this.accessActive(), canTry: this.canTry(), hasPlans: this.hasPlans() },
            },
        );
        const dispose = this.destroyRef.onDestroy(() => {
            ref.close();
        });
        ref.afterClosed()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                dispose();
                if (result === 'trial' && this.canTry()) {
                    this.trial.emit();
                } else if (result === 'plans' && this.hasPlans()) {
                    this.viewPlans.emit();
                } else if (typeof result === 'object' && this.accessActive()) {
                    void this.router.navigateByUrl(result.path);
                }
            });
    }
}
