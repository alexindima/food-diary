import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { describe, expect, it, vi } from 'vitest';

import { requiredItem } from '../../../../../../testing/required-item';
import { provideTranslateTesting } from '../../../../../../testing/translate-testing.module';
import { MealPhotoResultActionsComponent } from './meal-photo-result-actions';

describe('MealPhotoResultActionsComponent', () => {
    it.each([
        {
            mode: 'view',
            isEditing: false,
            expected: { variant: 'secondary', fill: 'outline', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.EDIT_BUTTON' },
        },
        {
            mode: 'edit',
            isEditing: true,
            expected: { variant: 'primary', fill: 'solid', labelKey: 'MEAL_MANAGE.PHOTO_AI_DIALOG.SAVE' },
        },
    ])('should expose edit action state for $mode mode', async ({ isEditing, expected }) => {
        const { component, fixture } = await setupComponentAsync({ isEditing, hasSelectionAsset: true });
        fixture.detectChanges();

        expect(component['editActionState']()).toEqual(expected);
        const root = fixture.nativeElement as HTMLElement;
        expect(root.querySelector('.photo-ai-dialog__edit-toggle button')?.textContent.trim()).toBe(expected.labelKey);
        expect(root.querySelector<HTMLButtonElement>('.photo-ai-dialog__action-button button')?.disabled).toBe(isEditing);
    });

    it('should disable reanalyze action while editing or without selected asset', async () => {
        const { fixture } = await setupComponentAsync({ hasSelectionAsset: false, isEditing: false });

        fixture.detectChanges();
        const buttons = fixture.debugElement.queryAll(By.directive(FdUiButtonComponent));

        expect((requiredItem(buttons, 0).componentInstance as FdUiButtonComponent).disabled()).toBe(true);
    });

    it('should emit result actions from buttons', async () => {
        const { component, fixture } = await setupComponentAsync({ hasSelectionAsset: true });
        const reanalyzeSpy = vi.fn();
        const editActionSpy = vi.fn();
        component['reanalyze'].subscribe(reanalyzeSpy);
        component['editAction'].subscribe(editActionSpy);

        fixture.detectChanges();
        const buttons = fixture.debugElement.queryAll(By.directive(FdUiButtonComponent));
        requiredItem(buttons, 0).triggerEventHandler('click');
        requiredItem(buttons, 1).triggerEventHandler('click');

        expect(reanalyzeSpy).toHaveBeenCalledOnce();
        expect(editActionSpy).toHaveBeenCalledOnce();
    });
});

async function setupComponentAsync(
    overrides: Partial<{
        hasSelectionAsset: boolean;
        isEditing: boolean;
    }> = {},
): Promise<{
    component: MealPhotoResultActionsComponent;
    fixture: ComponentFixture<MealPhotoResultActionsComponent>;
}> {
    await TestBed.resetTestingModule()
        .configureTestingModule({
            imports: [MealPhotoResultActionsComponent],
            providers: [provideTranslateTesting()],
        })
        .compileComponents();

    const fixture = TestBed.createComponent(MealPhotoResultActionsComponent);
    fixture.componentRef.setInput('hasSelectionAsset', overrides.hasSelectionAsset ?? true);
    fixture.componentRef.setInput('isEditing', overrides.isEditing ?? false);

    return {
        component: fixture.componentInstance,
        fixture,
    };
}
