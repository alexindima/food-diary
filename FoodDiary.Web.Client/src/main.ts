import { registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { bootstrapApplication } from '@angular/platform-browser';

import { appConfig } from './app/app.config';
import { AppComponent } from './app/shell/app';

registerLocaleData(localeRu);

bootstrapApplication(AppComponent, appConfig).catch((error: unknown) => {
    // eslint-disable-next-line no-console -- Bootstrap failures happen before app logging is available.
    console.error(error);
});
