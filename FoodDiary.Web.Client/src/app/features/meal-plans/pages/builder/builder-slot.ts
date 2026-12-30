import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiIconComponent, FdUiInputComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { type BuilderSlot, PlanBuilderFacade } from '../../lib/builder/plan-builder.facade';
import { MAX_AMOUNT, MAX_PRODUCTS } from '../../lib/builder/plan-draft';
import { MAX_SERVINGS } from '../../lib/recipe-plan.facade';

@Component({
    selector: 'fd-builder-slot',
    imports: [TranslatePipe, LocalizedNumberPipe, FormField, FdUiButtonComponent, FdUiIconComponent, FdUiCardComponent, FdUiInputComponent],
    templateUrl: './builder-slot.html',
    styleUrl: './builder-slot.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuilderSlotComponent {
    protected readonly vm = inject(PlanBuilderFacade);
    protected readonly language = injectCurrentLanguage();
    public readonly slot = input.required<BuilderSlot>();
    protected readonly maxProducts = MAX_PRODUCTS;
    protected readonly maxAmount = MAX_AMOUNT;
    protected readonly maxServings = MAX_SERVINGS;
}
