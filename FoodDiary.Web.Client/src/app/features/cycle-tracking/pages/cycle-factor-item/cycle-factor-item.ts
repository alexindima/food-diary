import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiHintDirective } from 'fd-ui-kit/hint/fd-ui-hint.directive';

import type { CycleFactorId } from '../../../../shared/models/semantics/entity-id';
import type { CycleFactorListItemViewModel } from '../cycle-tracking-page-lib/cycle-tracking-page.types';

@Component({
    selector: 'fd-cycle-factor-item',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiHintDirective],
    templateUrl: './cycle-factor-item.html',
    styleUrl: './cycle-factor-item.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleFactorItemComponent {
    public readonly factor = input.required<CycleFactorListItemViewModel>();
    public readonly isSaving = input(false);
    public readonly editFactor = output<CycleFactorId>();
    public readonly endFactor = output<CycleFactorId>();
}
