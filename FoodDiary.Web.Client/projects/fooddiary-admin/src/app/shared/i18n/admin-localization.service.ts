import { DOCUMENT, registerLocaleData } from '@angular/common';
import localeRu from '@angular/common/locales/ru';
import { computed, inject, Service } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';

type AdminLanguage = 'en' | 'ru';

function adminLanguage(value: string | null | undefined): AdminLanguage | undefined {
    const base = value?.toLowerCase().split('-', 1)[0];
    return base === 'en' || base === 'ru' ? base : undefined;
}

@Service()
export class AdminLocalizationService {
    private readonly translate = inject(TranslateService);
    private readonly document = inject(DOCUMENT);

    public readonly language = computed(() => adminLanguage(this.translate.currentLang()) ?? 'en');

    public constructor() {
        registerLocaleData(localeRu);
    }

    public getLanguage(): AdminLanguage {
        return this.language();
    }

    public async applyLanguageAsync(accountLanguage?: string | null): Promise<void> {
        const preferred = adminLanguage(accountLanguage) ?? adminLanguage(this.translate.getBrowserLang()) ?? 'en';
        if (this.translate.getCurrentLang() !== preferred) {
            await firstValueFrom(this.translate.use(preferred));
        }
        this.document.documentElement.lang = this.getLanguage();
    }
}
