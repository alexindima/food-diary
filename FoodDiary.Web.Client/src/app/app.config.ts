import { registerLocaleData } from '@angular/common';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import localeRu from '@angular/common/locales/ru';
import {
    type ApplicationConfig,
    ErrorHandler,
    inject,
    isDevMode,
    provideAppInitializer,
    provideBrowserGlobalErrorListeners,
    provideEnvironmentInitializer,
    provideZonelessChangeDetection,
} from '@angular/core';
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';
import { provideRouter, withComponentInputBinding, withInMemoryScrolling, withPreloading } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTranslateService, TranslateLoader } from '@ngx-translate/core';
import { provideFdUiDialogNavigation } from 'fd-ui-kit';

import { environment } from '../environments/environment';
import { routes } from './app.routes';
import { FEATURE_ACTION_PROVIDERS } from './composition/feature-action.providers';
import { LOCAL_WEBMCP_PROVIDERS } from './composition/webmcp/local-webmcp.providers';
import { authInterceptor } from './interceptor/auth.interceptor';
import { frontendObservabilityInterceptor } from './interceptor/frontend-observability.interceptor';
import { globalLoadingInterceptor } from './interceptor/global-loading.interceptor';
import { retryInterceptor } from './interceptor/retry.interceptor';
import { GlobalErrorHandler } from './services/error-handler.service';
import { FrontendObservabilityService } from './services/frontend-observability.service';
import { IdleSelectivePreloadingStrategy } from './services/idle-selective-preloading.strategy';
import { LoggingApiService } from './services/logging-api.service';
import { FacebookCallbackService } from './shared/auth/facebook-callback.service';
import { AppBootstrapService } from './shared/bootstrap/app-bootstrap.service';
import { FoodDiaryTranslationLoader } from './shared/i18n/food-diary-translation.loader';
import { LocalizationService } from './shared/i18n/localization.service';
import { MarketingAttributionService } from './shared/marketing/marketing-attribution.service';
import { isMobileShellWindow } from './shared/platform/mobile-shell-runtime';
import { PrivacyConsentFacade } from './shared/privacy/privacy-consent.facade';
import { AppUpdateService } from './shared/service-worker/app-update.service';
import { AppVersionRecoveryService } from './shared/service-worker/app-version-recovery.service';
import { PwaInstallService } from './shared/service-worker/pwa-install.service';
import { PwaInstallPromotionService } from './shared/service-worker/pwa-install-promotion.service';
import { ThemeService } from './shared/theme/theme.service';

registerLocaleData(localeRu);

const isBrowserEnvironment = typeof window !== 'undefined';
const isMobileShellEnvironment = isBrowserEnvironment && isMobileShellWindow(window);

export const appConfig: ApplicationConfig = {
    providers: [
        provideEnvironmentInitializer(() => {
            inject(FacebookCallbackService).capture();
        }),
        ...FEATURE_ACTION_PROVIDERS,
        ...LOCAL_WEBMCP_PROVIDERS,
        ...(isBrowserEnvironment && environment.enableGlobalErrorHandler === true
            ? [
                  provideBrowserGlobalErrorListeners(),
                  {
                      provide: ErrorHandler,
                      useClass: GlobalErrorHandler,
                  },
                  GlobalErrorHandler,
              ]
            : []),
        provideAppInitializer(() => {
            inject(AppBootstrapService).initializeTheme();
        }),
        provideAppInitializer(async () => {
            await inject(AppBootstrapService).initializeSessionAsync();
        }),
        provideAppInitializer(() => {
            inject(PrivacyConsentFacade);
            inject(AppBootstrapService).initializeObservability();
        }),
        provideAppInitializer(() => {
            inject(PwaInstallService).initialize();
            inject(PwaInstallPromotionService).initialize();
            inject(AppUpdateService).initialize();
        }),
        provideZonelessChangeDetection(),
        provideFdUiDialogNavigation(),
        provideRouter(
            routes,
            withComponentInputBinding(),
            withInMemoryScrolling({
                // AppComponent handles both the desktop shell and mobile window.
                scrollPositionRestoration: 'disabled',
            }),
            withPreloading(IdleSelectivePreloadingStrategy),
        ),
        provideHttpClient(
            withInterceptors([globalLoadingInterceptor, frontendObservabilityInterceptor, retryInterceptor, authInterceptor]),
        ),
        FoodDiaryTranslationLoader,
        provideTranslateService({
            loader: { provide: TranslateLoader, useExisting: FoodDiaryTranslationLoader },
        }),
        ...(isBrowserEnvironment
            ? [
                  provideServiceWorker('ngsw-worker.js', {
                      enabled: !isDevMode() && !isMobileShellEnvironment,
                      registrationStrategy: 'registerWhenStable:30000',
                  }),
              ]
            : []),
        AppBootstrapService,
        FrontendObservabilityService,
        LocalizationService,
        ThemeService,
        LoggingApiService,
        MarketingAttributionService,
        AppVersionRecoveryService,
        provideClientHydration(withEventReplay()),
    ],
};
