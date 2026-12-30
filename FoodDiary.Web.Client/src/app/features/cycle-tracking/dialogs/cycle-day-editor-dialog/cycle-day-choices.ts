import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';

@Component({
    selector: 'fd-cycle-day-choices',
    imports: [FdUiButtonComponent, TranslatePipe],
    templateUrl: './cycle-day-choices.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { class: 'fd-row fd-gap-card-inline' },
})
export class CycleDayChoicesComponent<Value extends number | null> {
    public readonly options = input.required<ReadonlyArray<{ value: Value; labelKey: string }>>();
    public readonly selected = input.required<Value>();
    public readonly chosen = output<Value>();
}
