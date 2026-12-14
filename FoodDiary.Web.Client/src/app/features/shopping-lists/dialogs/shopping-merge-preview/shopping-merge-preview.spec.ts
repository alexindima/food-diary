import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { firstValueFrom } from 'rxjs';
import { expect, it, vi } from 'vitest';

import { provideTranslateTesting } from '../../../../../testing/translate-testing.module';
import { entityId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListItem } from '../../../../shared/models/shopping-list.data';
import { planShoppingConsolidation } from '../../lib/shopping-list-consolidation';
import { ShoppingMergePreviewComponent } from './shopping-merge-preview';

it('reformats both original and merged quantities when the language changes', async () => {
    const milk: ShoppingListItem = {
        id: entityId<'shopping-list-item'>('milk'),
        shoppingListId: entityId<'shopping-list'>('groceries'),
        name: 'Milk',
        amount: 1.5,
        unit: 'ML',
        isChecked: false,
        sortOrder: 1,
    };
    const { groups } = planShoppingConsolidation([milk, { ...milk, id: entityId<'shopping-list-item'>('extra'), amount: 1 }]);
    TestBed.configureTestingModule({
        imports: [ShoppingMergePreviewComponent],
        providers: [
            provideTranslateTesting(),
            { provide: FdUiDialogRef, useValue: { close: vi.fn() } },
            { provide: FD_UI_DIALOG_DATA, useValue: groups },
        ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { GENERAL: { UNITS: { ML: 'ml' } } });
    translate.setTranslation('ru', { GENERAL: { UNITS: { ML: 'мл' } } });
    await firstValueFrom(translate.use('en'));
    const fixture = TestBed.createComponent(ShoppingMergePreviewComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('li')?.textContent).toContain('1.5 ml + 1 ml → 2.5 ml');

    await firstValueFrom(translate.use('ru'));
    fixture.detectChanges();
    expect(host.querySelector('li')?.textContent).toContain('1,5 мл + 1 мл → 2,5 мл');
});
