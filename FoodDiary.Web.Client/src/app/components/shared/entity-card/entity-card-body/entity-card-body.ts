import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiHintDirective, FdUiIconComponent, FdUiStopActivationDirective } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { NutrientBadgesComponent } from '../../nutrient-badges/nutrient-badges';
import type { EntityCardNormalizedQuality, EntityCardNutrition } from '../entity-card-lib/entity-card.types';

@Component({
    selector: 'fd-entity-card-body',
    imports: [FdUiStopActivationDirective, NutrientBadgesComponent, DecimalPipe, TranslatePipe, FdUiHintDirective, FdUiIconComponent],
    templateUrl: './entity-card-body.html',
    styleUrl: '../entity-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'entity-card-body-host',
    },
})
export class EntityCardBodyComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly title = input.required<string>();
    public readonly titleMuted = input<string | null>(null);
    public readonly description = input<string | null>(null);
    public readonly mobileMealLayout = input(false);
    public readonly catalogLayout = input(false);
    public readonly comment = input<string | null>(null);
    public readonly nutrition = input.required<EntityCardNutrition>();
    public readonly calories = input.required<number | null>();
    public readonly caloriesUnitKey = input('GENERAL.UNITS.KCAL');
    public readonly caloriesBasis = input<string | null>(null);
    public readonly nutritionNote = input<string | null>(null);
    public readonly quality = input<EntityCardNormalizedQuality | null>(null);
}
