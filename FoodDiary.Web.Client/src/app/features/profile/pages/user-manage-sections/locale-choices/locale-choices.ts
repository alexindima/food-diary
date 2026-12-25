import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { centimetersToInches, kilogramsToPounds } from '../../../../../shared/measurements/measurement-system.service';
import type { MeasurementSystem } from '../../../../../shared/models/user.data';

const EXAMPLE_WEIGHT_KG = 75;
const EXAMPLE_WAIST_CM = 80;
const PREVIEW_PRECISION = 2;

@Component({
    selector: 'fd-locale-choices',
    imports: [FdUiIconComponent, LocalizedNumberPipe, TranslatePipe],
    templateUrl: './locale-choices.html',
    styleUrl: './locale-choices.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LocaleChoicesComponent {
    protected readonly locale = injectCurrentLanguage();

    public readonly languages = input.required<Array<FdUiSelectOption<string | null>>>();
    public readonly language = input.required<string>();
    public readonly system = input.required<MeasurementSystem>();
    public readonly weightKg = input.required<number | null>();
    public readonly waistCm = input.required<number | null>();
    public readonly languageDisabled = input(false);
    public readonly systemDisabled = input(false);
    public readonly languageSelected = output<string | null>();
    public readonly systemSelected = output<MeasurementSystem>();

    protected readonly useExample = computed(() => this.weightKg() === null && this.waistCm() === null);
    protected readonly systems = computed(() => {
        const weight = this.useExample() ? EXAMPLE_WEIGHT_KG : this.weightKg();
        const waist = this.useExample() ? EXAMPLE_WAIST_CM : this.waistCm();
        return [
            {
                value: 'metric',
                label: 'USER_MANAGE.COMPARISON.UNIT_SYSTEM_METRIC',
                weight,
                waist,
                weightUnit: 'GENERAL.UNITS.KG',
                lengthUnit: 'GENERAL.UNITS.CM',
            },
            {
                value: 'imperial',
                label: 'USER_MANAGE.COMPARISON.UNIT_SYSTEM_IMPERIAL',
                weight: weight === null ? null : kilogramsToPounds(weight, PREVIEW_PRECISION),
                waist: waist === null ? null : centimetersToInches(waist, PREVIEW_PRECISION),
                weightUnit: 'USER_MANAGE.COMPARISON.POUNDS_SHORT',
                lengthUnit: 'USER_MANAGE.COMPARISON.INCHES_SHORT',
            },
        ] as const;
    });
}
