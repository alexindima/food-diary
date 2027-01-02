import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiStopActivationDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import type { QualityGrade } from '../../../shared/models/quality-grade.data';

export type NutrientBadgesQuality = {
    score: number;
    grade: QualityGrade;
    hintKey: string;
};

@Component({
    selector: 'fd-nutrient-badges',
    imports: [FdUiStopActivationDirective, TranslatePipe, FdUiHintDirective, FdUiIconComponent, FdUiButtonComponent, DecimalPipe],
    templateUrl: './nutrient-badges.html',
    styleUrl: './nutrient-badges.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NutrientBadgesComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly proteins = input.required<number | null>();
    public readonly fats = input.required<number | null>();
    public readonly carbs = input.required<number | null>();
    public readonly fiber = input.required<number | null>();
    public readonly alcohol = input.required<number | null>();
    public readonly calories = input<number | null>(null);
    public readonly quality = input<NutrientBadgesQuality | null>(null);
}
