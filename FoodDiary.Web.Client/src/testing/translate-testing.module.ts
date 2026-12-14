import { registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import type { Provider } from '@angular/core';
import { provideTranslateService, type RootTranslateServiceConfig } from '@ngx-translate/core';

// Isolated component tests do not bootstrap app.config.ts.
registerLocaleData(localeRu);

export function provideTranslateTesting(config?: RootTranslateServiceConfig): Provider[] {
    return provideTranslateService(config);
}
