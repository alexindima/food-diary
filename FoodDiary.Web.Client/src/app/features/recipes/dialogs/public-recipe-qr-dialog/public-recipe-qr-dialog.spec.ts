import { TestBed } from '@angular/core/testing';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { renderSVG } from 'uqr';
import { describe, expect, it } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { PublicRecipeQrDialogComponent } from './public-recipe-qr-dialog';

describe('PublicRecipeQrDialogComponent', () => {
    it('renders the public recipe URL as an accessible QR image with a four-module margin', () => {
        const url = 'https://fooddiary.test/explore/recipe';
        TestBed.configureTestingModule({ providers: [provideTranslateTesting(), { provide: FD_UI_DIALOG_DATA, useValue: { url } }] });
        const fixture = TestBed.createComponent(PublicRecipeQrDialogComponent);
        fixture.detectChanges();

        const element = fixture.nativeElement as HTMLElement;
        const image = element.querySelector('img');
        expect(image).toMatchObject({ width: 192, height: 192, alt: 'PUBLIC_RECIPES.QR_TITLE' });
        expect(image?.src).toMatch(/^data:image\/svg\+xml;charset=utf-8,/);
        expect(decodeURIComponent(image?.src.split(',')[1] ?? '')).toBe(renderSVG(url, { border: 4, ecc: 'M', boostEcc: false }));
        expect(element.textContent).toContain('PUBLIC_RECIPES.QR_HINT');
    });
});
