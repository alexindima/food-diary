import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import type { MicronutrientView } from '../../../lib/usda-view.types';

@Component({
    selector: 'fd-micronutrient-section',
    imports: [DecimalPipe, TranslatePipe],
    templateUrl: './micronutrient-section.html',
    styleUrl: '../micronutrient-panel.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MicronutrientSectionComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly titleKey = input.required<string>();
    public readonly nutrients = input.required<MicronutrientView[]>();
}
