import { Listbox, Option } from '@angular/aria/listbox';
import { CdkConnectedOverlay, CdkOverlayOrigin } from '@angular/cdk/overlay';
import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    Injector,
    input,
    model,
    output,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';
import type { FormValueControl, ValidationError } from '@angular/forms/signals';

import { injectFdUiControlFocus } from '../form/fd-ui-control-focus';
import { injectFdUiFieldError } from '../form-error/fd-ui-signal-field-error';
import { FdUiIconComponent } from '../icon/fd-ui-icon';
import type { FdUiFieldSize } from '../types/field-size.type';

const NO_ACTIVE_OPTION_INDEX = -1;

let uniqueId = 0;

export type FdUiSelectOption<T = unknown> = {
    value: T;
    label: string;
    shortLabel?: string;
    hint?: string;
};

@Component({
    selector: 'fd-ui-select',
    imports: [FdUiIconComponent, CdkOverlayOrigin, CdkConnectedOverlay, Listbox, Option],
    templateUrl: './fd-ui-select.html',
    styleUrl: './fd-ui-select.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FdUiSelectComponent<T = unknown> implements FormValueControl<T | null> {
    private readonly injector = inject(Injector);
    protected readonly isEqual = Object.is;
    private readonly controlWrapRef = viewChild.required<ElementRef<HTMLDivElement>>('controlWrap');
    private readonly listbox = viewChild<Listbox<FdUiSelectOption<T>>>(Listbox);
    private readonly listboxOptions = viewChildren<Option<FdUiSelectOption<T>>>(Option);
    private lastActiveIndex = NO_ACTIVE_OPTION_INDEX;

    public readonly id = input(`fd-ui-select-${uniqueId++}`);
    public readonly appearance = input<'field' | 'text'>('field');
    public readonly label = input<string>();
    public readonly floatLabel = input<'auto' | 'always'>('auto');
    public readonly ariaLabel = input<string>();
    public readonly placeholder = input<string>();
    public readonly prefixIcon = input<string>();
    public readonly prefixIconColor = input<string | null>(null);
    public readonly error = input<string | null>();
    public readonly errors = input<readonly ValidationError.WithOptionalFieldTree[]>([]);
    public readonly required = input(false);
    public readonly options = input<Array<FdUiSelectOption<T>>>([]);
    public readonly size = input<FdUiFieldSize>('md');
    public readonly fillColor = input<string | null>(null);
    public readonly value = model<T | null>(null);
    public readonly optionSelected = output<FdUiSelectOption<T>>();
    public readonly touched = model(false);
    protected readonly resolvedError = injectFdUiFieldError(this.error, this.errors, this.touched);
    public readonly touch = output();
    public readonly disabled = input(false);

    protected readonly internalValue = this.value.asReadonly();
    protected readonly isFocused = signal(false);
    protected readonly isOpen = signal(false);
    protected readonly overlayMinWidth = signal(0);

    // eslint-disable-next-line local/prefer-protected-template-members -- Public Signal Forms focus contract.
    public readonly focus = injectFdUiControlFocus();

    public constructor() {
        afterRenderEffect({
            write: () => {
                const listbox = this.listbox();
                const options = this.listboxOptions();
                if (listbox === undefined || options.length === 0) {
                    this.lastActiveIndex = NO_ACTIVE_OPTION_INDEX;
                    return;
                }
                // Keep the active position when a live update removes it or the first options arrive late.
                if (this.lastActiveIndex >= options.length || !options.some(option => option.active())) {
                    listbox.gotoIndex(this.lastActiveIndex);
                }
                this.lastActiveIndex = options.findIndex(option => option.active());
                listbox.scrollActiveItemIntoView({ block: 'nearest', inline: 'nearest' });
            },
        });
    }

    protected readonly sizeClass = computed(() => `fd-ui-select--size-${this.size()}`);
    protected readonly hasError = computed(() => {
        const error = this.resolvedError();

        return typeof error === 'string' && error.trim().length > 0;
    });
    protected readonly hostClass = computed(
        () =>
            `fd-ui-select fd-ui-select--appearance-${this.appearance()} ${this.sizeClass()}${this.hasError() ? ' fd-ui-select--has-error' : ''}${this.shouldFloatLabel() ? ' fd-ui-select--floating' : ''}`,
    );
    protected readonly selection = computed(() => {
        const options = this.options();
        const index = options.findIndex(option => this.isEqual(option.value, this.internalValue()));
        return { index, option: index === NO_ACTIVE_OPTION_INDEX ? undefined : options[index] };
    });

    private readonly showEmptyPrompt = computed(() => this.floatLabel() === 'always' || this.isFocused());

    protected readonly shouldFloatLabel = computed(() => {
        const label = this.label();

        return label !== undefined && label.trim().length > 0 && (this.showEmptyPrompt() || this.hasValue());
    });

    protected readonly selectedLabel = computed(() => {
        const label = this.selection().option?.label;
        return label ?? (this.showEmptyPrompt() ? (this.placeholder() ?? '') : '');
    });

    protected readonly hasValue = computed(() => this.selection().index >= 0);

    protected readonly selectedOptions = computed(() => {
        const option = this.selection().option;
        return option === undefined ? [] : [option];
    });

    protected onOptionSelect(option: FdUiSelectOption<T>): void {
        if (this.disabled()) {
            return;
        }

        if (!this.isEqual(this.value(), option.value)) {
            this.value.set(option.value);
            this.optionSelected.emit(option);
        }
        this.touched.set(true);
        this.touch.emit();
        this.closeMenu();
        this.focus();
    }

    protected onFocus(): void {
        this.isFocused.set(true);
    }

    protected onBlur(): void {
        if (!this.isOpen()) {
            this.isFocused.set(false);
            this.touched.set(true);
            this.touch.emit();
        }
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Public shortcut for opening a select after revealing its editor.
    public openMenu(event?: Event): void {
        event?.preventDefault();

        if (this.disabled() || this.isOpen()) {
            return;
        }

        this.overlayMinWidth.set(this.controlWrapRef().nativeElement.getBoundingClientRect().width);
        this.lastActiveIndex = this.selection().index;
        this.isOpen.set(true);
        this.isFocused.set(true);
    }

    protected closeMenu(): void {
        this.isOpen.set(false);
        this.isFocused.set(false);
    }

    protected toggleMenu(event?: Event): void {
        if (this.isOpen()) {
            event?.preventDefault();
            this.closeMenu();
            return;
        }

        this.openMenu(event);
    }

    protected onControlWrapClick(event: MouseEvent, control: HTMLButtonElement): void {
        if (this.disabled() || event.composedPath().includes(control)) {
            return;
        }

        control.focus();
        this.toggleMenu(event);
    }

    protected onControlKeydown(event: KeyboardEvent): void {
        switch (event.key) {
            case 'ArrowDown':
            case 'ArrowUp':
            case 'Enter':
            case ' ': {
                this.openMenu(event);
                break;
            }
            case 'Escape': {
                if (this.isOpen()) {
                    event.preventDefault();
                    this.closeMenu();
                }
                break;
            }
        }
    }

    protected onListboxKeydown(event: KeyboardEvent): void {
        if (event.key === 'Tab' || event.key === 'Escape') {
            if (event.key === 'Escape') {
                event.preventDefault();
            }
            this.closeMenu();
            this.focus();
            return;
        }

        if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            const option = this.listboxOptions()
                .find(item => item.active())
                ?.value();
            if (option !== undefined && this.options().some(current => this.isEqual(option.value, current.value))) {
                this.onOptionSelect(option);
            }
        }
    }

    protected onMenuAttached(): void {
        afterNextRender(() => this.listbox()?.element.focus(), { injector: this.injector });
    }
}
