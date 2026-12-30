import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, type FdUiDialogRef, FdUiDialogService, FdUiIconComponent, FdUiStatusBadgeComponent } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';

import { AiConsentDialogComponent } from '../../../../components/shared/ai-consent-dialog/ai-consent-dialog';
import { PrivacyConsentFacade } from '../../../../shared/privacy/privacy-consent.facade';
import { PrivacyConsentPurpose } from '../../../../shared/privacy/privacy-consent-purpose';
import { PrivacyConsentDialogComponent, type PrivacyConsentDialogData } from '../../dialogs/privacy-consent-dialog/privacy-consent-dialog';

const choices = {
    health: {
        purpose: PrivacyConsentPurpose.HealthTracking,
        acceptedAt: 'healthAcceptedAtUtc',
        image: 'assets/images/privacy/diary.svg',
        title: 'PRIVACY_CHOICES.HEALTH_CARD_TITLE',
        summary: 'PRIVACY_CHOICES.HEALTH_ALLOWED',
        purposeText: 'PRIVACY_CHOICES.HEALTH_PURPOSE',
        required: 'PRIVACY_CHOICES.HEALTH_REQUIRED',
        warning: 'PRIVACY_CHOICES.HEALTH_WARNING',
        withdrawTitle: 'PRIVACY_CHOICES.WITHDRAW_HEALTH',
        terms: ['PRIVACY_CHOICES.HEALTH_TEXT', 'PRIVACY_CHOICES.WITHDRAWAL'],
        categories: [
            { icon: 'menu_book', label: 'PRIVACY_CHOICES.RECORDS' },
            { icon: 'straighten', label: 'PRIVACY_CHOICES.MEASUREMENTS' },
        ],
    },
    weekly: {
        purpose: PrivacyConsentPurpose.WeeklyNutritionAnalysis,
        acceptedAt: 'weeklyAnalysisAcceptedAtUtc',
        image: 'assets/images/privacy/weekly-analysis.svg',
        title: 'PRIVACY_CHOICES.WEEKLY_TITLE',
        summary: 'PRIVACY_CHOICES.WEEKLY_ENABLED',
        purposeText: 'PRIVACY_CHOICES.WEEKLY_DETAILS',
        required: 'PRIVACY_CHOICES.WEEKLY_OPTIONAL',
        warning: 'PRIVACY_CHOICES.WEEKLY_WARNING',
        withdrawTitle: 'PRIVACY_CHOICES.WITHDRAW_WEEKLY',
        terms: ['PRIVACY_CHOICES.WEEKLY_DETAILS', 'PRIVACY_CHOICES.WEEKLY_WARNING'],
        categories: [
            { icon: 'menu_book', label: 'PRIVACY_CHOICES.RECORDS' },
            { icon: 'flag', label: 'PRIVACY_CHOICES.WEEKLY_GOALS' },
        ],
    },
    ai: {
        purpose: PrivacyConsentPurpose.AiProcessing,
        acceptedAt: 'aiAcceptedAtUtc',
        image: 'assets/images/privacy/ai.svg',
        title: 'PRIVACY_CHOICES.AI_CARD_TITLE',
        summary: 'PRIVACY_CHOICES.AI_ALLOWED',
        purposeText: 'PRIVACY_CHOICES.AI_PURPOSE',
        required: 'PRIVACY_CHOICES.AI_OPTIONAL',
        warning: 'PRIVACY_CHOICES.AI_WARNING',
        withdrawTitle: 'PRIVACY_CHOICES.WITHDRAW_AI',
        terms: ['PRIVACY_CHOICES.AI_DETAILS'],
        categories: [
            { icon: 'photo_camera', label: 'PRIVACY_CHOICES.PHOTO' },
            { icon: 'notes', label: 'PRIVACY_CHOICES.TEXT' },
            { icon: 'mic', label: 'PRIVACY_CHOICES.VOICE' },
        ],
    },
} as const;

@Component({
    selector: 'fd-privacy-consent-row',
    imports: [NgOptimizedImage, TranslatePipe, FdUiButtonComponent, FdUiIconComponent, FdUiStatusBadgeComponent],
    templateUrl: './privacy-consent-row.html',
    styleUrl: './privacy-consent-row.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PrivacyConsentRowComponent {
    protected readonly privacy = inject(PrivacyConsentFacade);
    private readonly dialogs = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    public readonly kind = input.required<keyof typeof choices>();
    protected readonly choice = computed(() => choices[this.kind()]);
    protected readonly granted = computed(() => Boolean(this.privacy.state()?.[this.choice().acceptedAt]));
    protected readonly missingConsent = computed(
        () =>
            this.kind() === 'weekly' &&
            !this.granted() &&
            (!Boolean(this.privacy.state()?.healthAcceptedAtUtc) || !Boolean(this.privacy.state()?.aiAcceptedAtUtc)),
    );
    protected readonly consequence = computed(() => {
        if (this.missingConsent()) {
            return 'PRIVACY_CHOICES.WEEKLY_REQUIRES';
        }
        if (this.kind() === 'ai' && this.privacy.state()?.healthAcceptedAtUtc === null) {
            return this.granted() ? 'PRIVACY_CHOICES.AI_WARNING_WITHOUT_HEALTH' : 'PRIVACY_CHOICES.AI_WITHOUT_HEALTH';
        }
        return this.granted() ? this.choice().warning : this.choice().required;
    });
    private reviewing = false;

    protected showTerms(): void {
        this.dialogs.open<PrivacyConsentDialogComponent, PrivacyConsentDialogData>(PrivacyConsentDialogComponent, {
            size: 'md',
            data: { titleKey: this.choice().title, messageKeys: this.choice().terms },
        });
    }

    protected async changeConsentAsync(): Promise<void> {
        if (this.reviewing || this.privacy.busy() || this.missingConsent()) {
            return;
        }
        const choice = this.choice();
        const withdrawing = this.granted();
        const state = this.privacy.state();
        this.reviewing = true;
        try {
            if (!withdrawing && choice.purpose === PrivacyConsentPurpose.HealthTracking) {
                await this.privacy.ensureHealthConsentAsync(true);
                return;
            }

            const dialog = this.openChoiceDialog(withdrawing);
            const confirmed = await firstValueFrom(dialog.afterClosed().pipe(takeUntilDestroyed(this.destroyRef)), { defaultValue: false });
            if (confirmed === true && !this.destroyRef.destroyed && state === this.privacy.state()) {
                await this.privacy.chooseAsync(choice.purpose, !withdrawing);
            }
        } finally {
            this.reviewing = false;
        }
    }

    private openChoiceDialog(
        withdrawing: boolean,
    ): FdUiDialogRef<PrivacyConsentDialogComponent, boolean> | FdUiDialogRef<AiConsentDialogComponent, boolean> {
        const choice = this.choice();
        if (!withdrawing && choice.purpose === PrivacyConsentPurpose.WeeklyNutritionAnalysis) {
            return this.dialogs.open<PrivacyConsentDialogComponent, PrivacyConsentDialogData, boolean>(PrivacyConsentDialogComponent, {
                size: 'md',
                data: { titleKey: choice.title, messageKeys: choice.terms, confirmKey: 'PRIVACY_CHOICES.WEEKLY_CONFIRM' },
            });
        }
        return withdrawing
            ? this.dialogs.open<PrivacyConsentDialogComponent, PrivacyConsentDialogData, boolean>(PrivacyConsentDialogComponent, {
                  size: 'sm',
                  data: {
                      titleKey: choice.withdrawTitle,
                      messageKeys: [this.consequence()],
                      confirmKey: 'PRIVACY_CHOICES.WITHDRAW',
                  },
              })
            : this.dialogs.open<AiConsentDialogComponent, never, boolean>(AiConsentDialogComponent, { size: 'lg' });
    }
}
