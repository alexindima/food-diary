import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';

import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { FoodNutritionResponse } from '../../../../shared/models/ai.data';

@Component({
    selector: 'fd-ai-photo-products-header',
    imports: [TranslatePipe, LocalizedNumberPipe],
    templateUrl: './ai-photo-products-header.html',
    styleUrl: './ai-photo-result.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class AiPhotoProductsHeaderComponent {
    public readonly count = input.required<number>();
    public readonly analyzing = input.required<boolean>();
    public readonly nutrition = input.required<FoodNutritionResponse | null>();
    public readonly language = input.required<string>();
}
