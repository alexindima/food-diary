import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { form, FormField, maxLength, validate } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDialogComponent, FdUiFocusWhenDirective, FdUiInputComponent, FdUiSelectComponent } from 'fd-ui-kit';
import { FD_UI_DIALOG_DATA } from 'fd-ui-kit/dialog/fd-ui-dialog-data';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import type { ShoppingListId } from '../../../../shared/models/semantics/entity-id';
import type { ShoppingListItemDto, ShoppingListSummary } from '../../../../shared/models/shopping-list.data';
import { SHOPPING_LIST_NAME_LIMIT } from '../../lib/shopping-list-input.constants';

export type ShoppingListTarget = { id: ShoppingListId | null; name: string };
export type ShoppingListPickerData = {
    lists: ShoppingListSummary[];
    name: string;
    selected: ShoppingListTarget | null;
    item?: ShoppingListItemDto;
    countForList?: (id: ShoppingListId | null) => number;
};

@Component({
    selector: 'fd-shopping-list-picker',
    imports: [
        FdUiFocusWhenDirective,
        LocalizedNumberPipe,
        TranslatePipe,
        FormField,
        FdUiFormDirective,
        FdUiDialogComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
        FdUiButtonComponent,
    ],
    templateUrl: './shopping-list-picker.html',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ShoppingListPickerComponent {
    private readonly data = inject<ShoppingListPickerData>(FD_UI_DIALOG_DATA);
    private readonly ref = inject(FdUiDialogRef<ShoppingListPickerComponent, ShoppingListTarget>);
    private readonly translate = inject(TranslateService);
    protected readonly language = injectCurrentLanguage();
    protected readonly item = this.data.item;
    protected readonly titleKey =
        this.data.countForList !== undefined
            ? 'PUBLIC_RECIPES.SHOPPING_BULK_TITLE'
            : this.item === undefined
              ? 'PUBLIC_RECIPES.SHOPPING_SELECT_TITLE'
              : 'PUBLIC_RECIPES.SHOPPING_PICK';
    protected readonly actionKey = computed(() => {
        if ((this.item === undefined && this.data.countForList === undefined) || this.count() === 0) {
            return 'PUBLIC_RECIPES.SHOPPING_CHOOSE';
        }
        return this.draft().id === '' ? 'PUBLIC_RECIPES.SHOPPING_CREATE_ADD' : 'PUBLIC_RECIPES.SHOPPING_ADD_CONFIRM';
    });
    protected readonly draft = signal<{ id: string; name: string }>({
        id: this.data.selected?.id ?? '',
        name: (this.data.selected?.name ?? this.data.name).slice(0, SHOPPING_LIST_NAME_LIMIT),
    });
    protected readonly fields = form(this.draft, path => {
        validate(path.name, ({ value }) => (this.draft().id === '' && value().trim().length === 0 ? { kind: 'required' } : undefined));
        maxLength(path.name, SHOPPING_LIST_NAME_LIMIT);
    });
    protected readonly options = computed(() => {
        this.language();
        return [
            { value: '', label: this.translate.instant('PUBLIC_RECIPES.SHOPPING_CREATE') },
            ...this.data.lists.map(list => ({ value: list.id, label: list.name })),
        ];
    });
    private readonly selectedList = computed(() => this.data.lists.find(list => list.id === this.draft().id));
    protected readonly count = computed(() => this.data.countForList?.(this.selectedList()?.id ?? null));
    protected readonly valid = computed(() =>
        this.draft().id === '' ? this.draft().name.trim().length > 0 && !this.fields().invalid() : this.selectedList() !== undefined,
    );

    protected submit(event: Event): void {
        event.preventDefault();
        if (!this.valid()) {
            return;
        }
        const draft = this.draft();
        const list = this.selectedList();
        this.ref.close(list !== undefined ? { id: list.id, name: list.name } : { id: null, name: draft.name.trim() });
    }
    protected close(): void {
        this.ref.close();
    }
}
