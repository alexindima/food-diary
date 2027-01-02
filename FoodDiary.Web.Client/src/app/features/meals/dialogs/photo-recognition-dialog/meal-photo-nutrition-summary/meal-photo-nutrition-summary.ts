import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardSurfaceDirective } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { MacroSummaryItem } from '../meal-photo-recognition-dialog-lib/meal-photo-recognition-dialog.types';

@Component({
    selector: 'fd-meal-photo-nutrition-summary',
    imports: [FdUiCardSurfaceDirective, DecimalPipe, TranslatePipe, FdUiButtonComponent],
    templateUrl: './meal-photo-nutrition-summary.html',
    styleUrl: '../meal-photo-recognition-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        style: 'display: contents',
    },
})
export class MealPhotoNutritionSummaryComponent {
    protected readonly locale = injectCurrentLanguage();
    public readonly isNutritionLoading = input.required<boolean>();
    public readonly items = input.required<MacroSummaryItem[]>();
    public readonly errorKey = input.required<string | null>();
    public readonly retryRequested = output();
}
