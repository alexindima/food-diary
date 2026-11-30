import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { QRCodeComponent } from 'angularx-qrcode';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PublicRecipeQrDialogComponent } from './public-recipe-qr-dialog';

describe('PublicRecipeQrDialogComponent', () => {
    it('passes the public recipe URL and accessible image description to the QR renderer', () => {
        const url = 'https://fooddiary.test/explore/recipe';
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: FD_UI_DIALOG_DATA, useValue: { url } }] });
        const fixture = TestBed.createComponent(PublicRecipeQrDialogComponent);
        fixture.detectChanges();

        const qr = fixture.debugElement.query(By.directive(QRCodeComponent));
        expect(qr.injector.get(QRCodeComponent)).toMatchObject({ qrdata: url, elementType: 'img', alt: 'PUBLIC_RECIPES.QR_TITLE' });
        expect((fixture.nativeElement as HTMLElement).textContent).toContain('PUBLIC_RECIPES.QR_HINT');
    });
});
