import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { type ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideTranslateService, TranslateLoader } from '@ngx-translate/core';
import { provideFdUiDialogNavigation } from 'fd-ui-kit';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { AdminAuthService } from './features/admin-auth/contracts/admin-session';
import { adminAuthInterceptor } from './features/admin-auth/lib/admin-auth.interceptor';
import { provideAdminWebmcp } from './shared/development/admin-webmcp.providers';
import { AdminLocalizationService } from './shared/i18n/admin-localization.service';
import { AdminTranslationLoader } from './shared/i18n/admin-translation.loader';
import { ADMIN_TABLE_USER } from './shared/table/admin-data-table';

export const appConfig: ApplicationConfig = {
    providers: [
        ...provideAdminWebmcp(),
        ...(environment.enableGlobalErrorHandler ? [provideBrowserGlobalErrorListeners()] : []),
        provideHttpClient(withInterceptors([adminAuthInterceptor])),
        provideRouter(routes, withComponentInputBinding({ unmatchedInputBehavior: 'undefinedIfStale' })),
        provideFdUiDialogNavigation(),
        {
            provide: ADMIN_TABLE_USER,
            useFactory: () => {
                const auth = inject(AdminAuthService);
                return () => auth.getUserId();
            },
        },
        AdminTranslationLoader,
        provideTranslateService({
            fallbackLang: 'en',
            loader: { provide: TranslateLoader, useExisting: AdminTranslationLoader },
        }),
        provideAppInitializer(async () => inject(AdminLocalizationService).applyLanguageAsync()),
    ],
};
