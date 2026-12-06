import { type EnvironmentProviders, inject, provideAppInitializer, type Provider } from '@angular/core';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';

import enCore from '../../../../assets/i18n/en/core.json';
import ruCore from '../../../../assets/i18n/ru/core.json';

export function provideAdminTranslateTesting(): Array<Provider | EnvironmentProviders> {
    return [
        ...provideTranslateService({ lang: 'en' }),
        provideAppInitializer(() => {
            const translate = inject(TranslateService);
            translate.setTranslation('en', enCore);
            translate.setTranslation('ru', ruCore);
        }),
    ];
}
