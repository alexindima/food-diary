import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCheckboxComponent, FdUiInputComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { MealRepeatFacade } from '../../lib/detail/meal-repeat.facade';
import { REPEAT_MAX, REPEAT_STEP } from '../../lib/detail/meal-repeat-selection';

const HALF = 0.5;
@Component({
    selector: 'fd-meal-repeat-items',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiCheckboxComponent, FdUiInputComponent, LocalizedNumberPipe],
    templateUrl: './meal-repeat-items.html',
    styleUrl: './meal-repeat-items.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealRepeatItemsComponent {
    protected readonly vm = inject(MealRepeatFacade);
    protected readonly language = injectCurrentLanguage();
    protected readonly presets = [HALF, 1, 1 + HALF];
    protected readonly step = REPEAT_STEP;
    protected readonly max = REPEAT_MAX;
    protected toggle(): void {
        this.vm.expanded.update(value => !value);
    }
}
