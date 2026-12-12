import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';

import { RecipeEditorStubComponent } from '../../../../../../testing/recipe-manage-stub';
import { RecipeManageComponent } from '../../../components/manage/recipe-manage/recipe-manage';
import { RecipeAddComponent } from './recipe-add';

describe('RecipeAddComponent', () => {
    it('opens an empty editor and respects a blocked departure', async () => {
        TestBed.configureTestingModule({
            imports: [RecipeAddComponent],
        });
        TestBed.overrideComponent(RecipeAddComponent, {
            remove: { imports: [RecipeManageComponent] },
            add: { imports: [RecipeEditorStubComponent] },
        });

        const fixture = TestBed.createComponent(RecipeAddComponent);

        fixture.detectChanges();
        const editor = fixture.debugElement.query(By.directive(RecipeEditorStubComponent)).injector.get(RecipeManageComponent);
        const canLeave = vi.spyOn(editor, 'canLeaveAsync');
        expect(editor.recipe()).toBeNull();
        await expect(fixture.componentInstance.canLeaveAsync()).resolves.toBe(false);
        expect(canLeave).toHaveBeenCalledOnce();
    });
});
