import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    contentChildren,
    inject,
    Injector,
    output,
    TemplateRef,
    viewChild,
} from '@angular/core';

import { FD_UI_MENU, FD_UI_MENU_ITEM } from './fd-ui-menu.tokens';

@Component({
    selector: 'fd-ui-menu',
    templateUrl: './fd-ui-menu.html',
    styleUrl: './fd-ui-menu.scss',
    providers: [
        {
            provide: FD_UI_MENU,
            useExisting: FdUiMenuComponent,
        },
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    exportAs: 'fdUiMenu',
})
export class FdUiMenuComponent {
    private readonly injector = inject(Injector);
    private readonly templateRefValue = viewChild.required(TemplateRef<unknown>);
    private readonly menuItems = contentChildren(FD_UI_MENU_ITEM, { descendants: true });

    public readonly closed = output();

    public get templateRef(): TemplateRef<unknown> {
        return this.templateRefValue();
    }

    protected close(): void {
        this.closed.emit();
    }

    public focusFirstItem(): void {
        this.focusItem(this.menuItems().findIndex(item => !item.disabled()));
    }

    public focusLastItem(): void {
        const items = this.menuItems();
        for (let index = items.length - 1; index >= 0; index -= 1) {
            if (items[index]?.disabled() === false) {
                this.focusItem(index);
                return;
            }
        }
    }

    protected onKeydown(event: KeyboardEvent): void {
        if (event.key === 'Escape') {
            event.preventDefault();
            // Detaching this overlay would otherwise send the same Escape to the parent dialog.
            event.stopPropagation();
            this.close();
            return;
        }
        const items = this.menuItems().filter(item => !item.disabled());
        const first = items[0];
        if (first === undefined) {
            return;
        }

        const currentIndex = items.findIndex(item => item.isFocused());

        switch (event.key) {
            case 'ArrowDown': {
                event.preventDefault();
                items[(currentIndex + 1 + items.length) % items.length]?.focus();
                break;
            }
            case 'ArrowUp': {
                event.preventDefault();
                items[(currentIndex - 1 + items.length) % items.length]?.focus();
                break;
            }
            case 'Home': {
                event.preventDefault();
                first.focus();
                break;
            }
            case 'End': {
                event.preventDefault();
                items.at(-1)?.focus();
                break;
            }
        }
    }

    private focusItem(index: number): void {
        if (index < 0) {
            return;
        }

        afterNextRender(
            () => {
                this.menuItems()[index]?.focus();
            },
            { injector: this.injector },
        );
    }
}
