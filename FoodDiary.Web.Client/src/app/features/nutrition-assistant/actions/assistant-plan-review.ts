import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit';

import { PersonalPlanFacade, type PersonalPlanPreview } from '../../meal-plans/contracts/personal-plan';
import { formatShoppingAmount } from '../../shopping-lists/contracts/shopping-list-add';
import { AssistantShoppingComponent } from './assistant-shopping';

@Component({
    selector: 'fd-assistant-plan-review',
    imports: [TranslatePipe, FdUiButtonComponent, AssistantShoppingComponent],
    templateUrl: './assistant-plan-review.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantPlanReviewComponent {
    private readonly translate = inject(TranslateService);
    protected readonly plan = inject(PersonalPlanFacade);
    public readonly preview = input.required<PersonalPlanPreview>();
    public readonly title = input.required<string>();
    public readonly operation = input.required<string>();
    public readonly picking = input.required<boolean>();
    protected readonly groceries = computed(() =>
        this.preview().ingredients.map(item => ({
            name: item.name,
            amount:
                item.amount === null || item.amount === undefined
                    ? (item.note ?? '')
                    : formatShoppingAmount(item.amount, item.unit, key => this.translate.instant(key), this.translate.currentLang()),
        })),
    );
}
