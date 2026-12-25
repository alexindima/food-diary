import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import type { MeasurementSystem } from '../../../../../shared/models/user.data';

@Component({
    selector: 'fd-locale-choices',
    imports: [FdUiIconComponent, TranslatePipe],
    templateUrl: './locale-choices.html',
    styleUrl: './locale-choices.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocaleChoicesComponent {
    public readonly languages = input.required<Array<FdUiSelectOption<string | null>>>();
    public readonly language = input.required<string>();
    public readonly system = input.required<MeasurementSystem>();
    public readonly languageDisabled = input(false);
    public readonly systemDisabled = input(false);
    public readonly languageSelected = output<string | null>();
    public readonly systemSelected = output<MeasurementSystem>();

    protected readonly systems = [
        {
            value: 'metric',
            label: 'USER_MANAGE.COMPARISON.UNIT_SYSTEM_METRIC',
            weight: 'USER_MANAGE.COMPARISON.METRIC_WEIGHT',
            length: 'USER_MANAGE.COMPARISON.METRIC_LENGTH',
        },
        {
            value: 'imperial',
            label: 'USER_MANAGE.COMPARISON.UNIT_SYSTEM_IMPERIAL',
            weight: 'USER_MANAGE.COMPARISON.IMPERIAL_WEIGHT',
            length: 'USER_MANAGE.COMPARISON.IMPERIAL_LENGTH',
        },
    ] as const;
}
