import { computed, type Signal } from '@angular/core';
import type { TranslateService } from '@ngx-translate/core';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { MeasurementUnit } from '../../../shared/models/product.data';

export function productUnitOptions(translate: TranslateService): Signal<Array<FdUiSelectOption<MeasurementUnit>>> {
    return computed(() => {
        translate.currentLang();
        return Object.values(MeasurementUnit).map(value => ({
            value,
            label: translate.instant(`PRODUCT_AMOUNT_UNITS.${value}`),
        }));
    });
}
