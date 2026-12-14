import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA, FdUiDialogRef } from 'fd-ui-kit';
import { firstValueFrom } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { RecipeLanguageDialogComponent } from './recipe-language-dialog';

describe('RecipeLanguageDialogComponent', () => {
    it('updates both language names in the open dialog', async () => {
        TestBed.configureTestingModule({
            imports: [RecipeLanguageDialogComponent],
            providers: [
                provideTranslateTesting(),
                { provide: FD_UI_DIALOG_DATA, useValue: { detected: 'en', selected: 'ru' } },
                { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            ],
        });
        const translate = TestBed.inject(TranslateService);
        const mismatch = '{{detected}} / {{selected}}';
        translate.setTranslation('en', { RECIPE_LANGUAGE: { EN: 'English', RU: 'Russian', MISMATCH: mismatch } });
        translate.setTranslation('ru', { RECIPE_LANGUAGE: { EN: 'Английский', RU: 'Русский', MISMATCH: mismatch } });
        await firstValueFrom(translate.use('en'));
        const fixture = TestBed.createComponent(RecipeLanguageDialogComponent);
        const root: unknown = fixture.nativeElement;
        if (!(root instanceof HTMLElement)) {
            throw new Error('Missing language dialog host');
        }
        fixture.detectChanges();
        expect(root.textContent).toContain('English / Russian');
        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(root.textContent).toContain('Английский / Русский');
    });
});
