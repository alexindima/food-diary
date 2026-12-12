import { ChangeDetectionStrategy, Component, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';

import { MealSatietyFieldsComponent } from '../../../../../components/shared/meal-satiety-fields/meal-satiety-fields';

@Component({
    selector: 'fd-meal-satiety-card',
    imports: [TranslatePipe, FdUiCardComponent, MealSatietyFieldsComponent],
    templateUrl: './meal-satiety-card.html',
    styleUrl: '../meal-manage-form.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealSatietyCardComponent {
    public readonly preMealSatietyLevel = model.required<number | null>();
    public readonly postMealSatietyLevel = model.required<number | null>();
}
