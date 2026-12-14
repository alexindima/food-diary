import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { ImageUploadFieldComponent } from '../../../../../components/shared/image-upload-field/image-upload-field';
import { FrontendLoggerService } from '../../../../../services/frontend-logger.service';
import { ImageUploadFacade } from '../../../../../shared/lib/image-upload.facade';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import { imageSelection } from '../../../../../shared/models/image-upload.data';
import { MealPhotoUploadPanelComponent } from './meal-photo-upload-panel';

const RESIZE_MAX_DIMENSION = 1536;

describe('MealPhotoUploadPanelComponent', () => {
    it('translates annotation macros and units when the language changes', async () => {
        const { fixture } = await setupComponentAsync();
        const translate = TestBed.inject(TranslateService);
        translate.setTranslation('en', { NUTRITION_EDITOR: { PROTEINS: 'P', FATS: 'F', CARBS: 'C' }, GENERAL: { UNITS: { G: 'g' } } });
        translate.setTranslation('ru', { NUTRITION_EDITOR: { PROTEINS: 'Б', FATS: 'Ж', CARBS: 'У' }, GENERAL: { UNITS: { G: 'г' } } });
        await firstValueFrom(translate.use('en'));
        fixture.componentRef.setInput('selection', imageSelection('https://example.com/photo.jpg', 'asset-1'));
        fixture.componentRef.setInput('annotations', [
            {
                id: 'a',
                name: 'Apple',
                amount: 1,
                unit: 'g',
                centerX: 1,
                centerY: 1,
                cardX: 1,
                cardY: 1,
                calories: 1,
                protein: 1,
                fat: 2,
                carbs: 0,
            },
        ]);
        fixture.detectChanges();
        const macros = (fixture.nativeElement as HTMLElement).querySelector('.photo-ai-dialog__annotation-nutrition span');
        expect(macros?.textContent.trim()).toBe('P 1 · F 2 · C 0 g');

        await firstValueFrom(translate.use('ru'));
        fixture.detectChanges();
        expect(macros?.textContent.trim()).toBe('Б 1 · Ж 2 · У 0 г');
    });

    it('should pass image upload inputs and emit image changes', async () => {
        const initialSelection: ImageSelection = imageSelection('https://example.com/photo.jpg', 'asset-1');
        const nextSelection: ImageSelection = imageSelection('https://example.com/next.jpg', 'asset-2');
        const { component, fixture } = await setupComponentAsync({ initialSelection });
        const imageChangedSpy = vi.fn();
        component['imageChanged'].subscribe(imageChangedSpy);

        fixture.detectChanges();
        const uploadField = fixture.debugElement.query(By.directive(ImageUploadFieldComponent))
            .componentInstance as ImageUploadFieldComponent;
        uploadField.imageChanged.emit(nextSelection);

        expect(uploadField.appearance()).toBe('preview');
        expect(uploadField.cropEnabled()).toBe(false);
        expect(uploadField.resizeMaxDimension()).toBe(RESIZE_MAX_DIMENSION);
        expect(uploadField.deleteOnClear()).toBe(false);
        expect(uploadField.initialSelection()).toEqual(initialSelection);
        expect(imageChangedSpy).toHaveBeenCalledWith(nextSelection);
    });

    it('should render status and loading overlay states', async () => {
        const { fixture } = await setupComponentAsync({
            statusKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.ANALYZING',
            isLoading: true,
            isNutritionLoading: false,
        });

        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;

        expect(host.textContent).toContain('MEAL_MANAGE.PHOTO_AI_DIALOG.ANALYZING');
        expect(host.querySelector('.photo-ai-dialog__status--loading')).not.toBeNull();
        expect(host.querySelector('.photo-ai-dialog__scan-overlay')).not.toBeNull();
        expect(host.querySelector('.photo-ai-dialog__scan-line--nutrition')).toBeNull();
    });

    it('should mark scan line as nutrition loading', async () => {
        const { fixture } = await setupComponentAsync({ isNutritionLoading: true });

        fixture.detectChanges();
        const host = fixture.nativeElement as HTMLElement;

        expect(host.querySelector('.photo-ai-dialog__scan-line--nutrition')).not.toBeNull();
    });
});

async function setupComponentAsync(
    overrides: Partial<{
        initialSelection: ImageSelection | null;
        isLoading: boolean;
        isNutritionLoading: boolean;
        statusKey: string | null;
    }> = {},
): Promise<{
    component: MealPhotoUploadPanelComponent;
    fixture: ComponentFixture<MealPhotoUploadPanelComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealPhotoUploadPanelComponent],
            providers: [
                provideTranslateTesting(),
                {
                    provide: ImageUploadFacade,
                    useValue: {
                        deleteAsset: vi.fn().mockReturnValue(of(void 0)),
                        requestUploadUrl: vi.fn(),
                        uploadToPresignedUrl: vi.fn(),
                    },
                },
                { provide: FrontendLoggerService, useValue: { warn: vi.fn() } },
            ],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(MealPhotoUploadPanelComponent);
    fixture.componentRef.setInput('initialSelection', overrides.initialSelection ?? null);
    fixture.componentRef.setInput('statusKey', overrides.statusKey ?? null);
    fixture.componentRef.setInput('isLoading', overrides.isLoading ?? false);
    fixture.componentRef.setInput('isNutritionLoading', overrides.isNutritionLoading ?? false);

    return {
        component: fixture.componentInstance,
        fixture,
    };
}
