import { NgOptimizedImage } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent } from 'fd-ui-kit';

import { normalizeMealType } from '../../../../../shared/lib/meal-type.util';
import type { ClientTask } from '../../../../../shared/models/dietologist.data';
import type { MealFormValues } from '../meal-manage-lib/meal-manage.types';

@Component({
    selector: 'fd-meal-task-banner',
    imports: [NgOptimizedImage, TranslatePipe, FdUiCardComponent, FdUiIconComponent, FdUiButtonComponent],
    templateUrl: './meal-task-banner.html',
    styleUrl: './meal-task-banner.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealTaskBannerComponent {
    public readonly task = input.required<ClientTask>();
    public readonly model = input.required<MealFormValues>();
    public readonly requestPhoto = output();
    protected readonly name = computed(() => [this.task().dietologistFirstName, this.task().dietologistLastName].join(' ').trim());
    protected readonly matches = computed(
        () =>
            this.model().date === this.task().mealDate &&
            normalizeMealType(this.model().mealType) === normalizeMealType(this.task().mealType),
    );
    protected readonly missingPhoto = computed(() => {
        const photo = this.model().imageUrl;
        return this.task().requiresPhoto === true && (photo === null || photo.kind === 'empty');
    });
}
