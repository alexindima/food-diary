import { ChangeDetectionStrategy, Component, model } from '@angular/core';

import { MealSatietyFieldsComponent } from '../../../../../components/shared/meal-satiety-fields/meal-satiety-fields';

@Component({
    selector: 'fd-meal-satiety-card',
    imports: [MealSatietyFieldsComponent],
    templateUrl: './meal-satiety-card.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealSatietyCardComponent {
    public readonly preMealSatietyLevel = model.required<number | null>();
    public readonly postMealSatietyLevel = model.required<number | null>();
}
