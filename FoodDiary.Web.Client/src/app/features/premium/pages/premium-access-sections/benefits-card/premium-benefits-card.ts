import { isPlatformBrowser } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, output, PLATFORM_ID, viewChild } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardContentDirective, type FdUiCardLoading, FdUiCardSkeletonDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { catchError, map, of } from 'rxjs';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { PrivacyConsentFacade } from '../../../../../shared/privacy/privacy-consent.facade';
import { WeeklyAnalysisInvitationService } from '../../../../../shared/privacy/weekly-analysis-invitation.service';
import { PremiumPreviewDialogComponent } from '../../../dialogs/preview/premium-preview-dialog';
import { PremiumTrialProgressFacade } from '../../../lib/premium-trial-progress.facade';
import { type PremiumFeature, premiumFeatures, type PremiumPreviewData, type PremiumPreviewResult } from '../../../models/premium-features';
import { PremiumTrialReportComponent } from './premium-trial-report';

@Component({
    selector: 'fd-premium-benefits-card',
    imports: [
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiButtonComponent,
        TranslatePipe,
        SkeletonComponent,
        PremiumTrialReportComponent,
    ],
    templateUrl: './premium-benefits-card.html',
    styleUrl: './premium-benefits-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PremiumBenefitsCardComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly router = inject(Router);
    private readonly destroyRef = inject(DestroyRef);
    private readonly privacy = inject(PrivacyConsentFacade);
    private readonly invitations = inject(WeeklyAnalysisInvitationService);
    private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly trialReport = viewChild(PremiumTrialReportComponent, { read: PremiumTrialProgressFacade });
    public readonly accessActive = input(false);
    public readonly trialActive = input(false);
    public readonly loading = input<FdUiCardLoading>('idle');
    public readonly canTry = input(false);
    public readonly hasPlans = input(false);
    public readonly trial = output();
    public readonly viewPlans = output();
    protected readonly benefits = premiumFeatures;
    // The trial report already reads availability from the weekly history response.
    private readonly availability = rxResource({
        params: () => {
            if (
                !this.browser ||
                this.loading() === 'initial' ||
                this.trialActive() ||
                this.privacy.state()?.weeklyAnalysisAvailable !== undefined
            ) {
                return undefined;
            }
            return this.invitations.account() ?? undefined;
        },
        stream: () =>
            this.invitations.read().pipe(
                map(state => state.weeklyAnalysisAvailable === true),
                catchError(() => of(false)),
            ),
        defaultValue: false,
    });
    private readonly basicWeek = computed(
        () => !this.trialActive() && !(this.privacy.state()?.weeklyAnalysisAvailable ?? this.availability.value()),
    );
    protected readonly items = computed(() =>
        premiumFeatures.map(feature => {
            const week = feature.id === 'WEEK';
            const basic = week && this.basicWeek();
            const direct = this.accessActive() || basic;
            const key = `PREMIUM_PAGE.FEATURES.${feature.id}`;
            const hint = basic ? `${key}.BASIC_HINT` : key + (direct ? '.HINT' : '.DESCRIPTION');
            return {
                feature,
                direct,
                title: key + (direct ? '.ACTION' : '.TITLE'),
                hint: week && !direct && this.canTry() ? 'PREMIUM_PAGE.TRIAL_REPORT.OFFER' : hint,
            };
        }),
    );
    protected select(feature: PremiumFeature): void {
        if (this.accessActive() || (feature.id === 'WEEK' && this.basicWeek())) {
            void this.router.navigateByUrl(feature.path);
        } else {
            this.preview(feature);
        }
    }
    protected preview(feature: PremiumFeature | null): void {
        const weeklyAnalysisAvailable = this.trialActive() ? this.trialReport()?.available() === true : !this.basicWeek();
        const ref = this.dialogs.open<PremiumPreviewDialogComponent, PremiumPreviewData, PremiumPreviewResult>(
            PremiumPreviewDialogComponent,
            {
                preset: 'detail',
                size: 'sm',
                data: { feature, weeklyAnalysisAvailable, access: this.accessActive(), canTry: this.canTry(), hasPlans: this.hasPlans() },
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
