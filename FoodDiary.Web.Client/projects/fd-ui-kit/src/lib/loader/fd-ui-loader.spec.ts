import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../src/testing/translate-testing.module';
import { FdUiLoaderComponent } from './fd-ui-loader';

describe('FdUiLoaderComponent', () => {
    it('announces loading without a translation provider and hides the decorative spinner', () => {
        const fixture = TestBed.createComponent(FdUiLoaderComponent);
        fixture.detectChanges();
        const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status?.getAttribute('aria-label')).toBe('Loading');
        expect(status?.querySelector('.fd-ui-loader__spinner')?.getAttribute('aria-hidden')).toBe('true');
    });

    it('updates the loading announcement when the locale changes', async () => {
        TestBed.configureTestingModule({ providers: [provideTranslateTesting()] });
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { COMMON: { LOADING: 'Loading' } });
        translate.setTranslation('ru', { COMMON: { LOADING: 'Загрузка' } });
        await firstValueFrom(translate.use('en'));
        const fixture = TestBed.createComponent(FdUiLoaderComponent);
        fixture.detectChanges();
        const status = (fixture.nativeElement as HTMLElement).querySelector('[role="status"]');
        expect(status?.getAttribute('aria-label')).toBe('Loading');

        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(status?.getAttribute('aria-label')).toBe('Загрузка');
    });
});
