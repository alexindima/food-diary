import { isPlatformBrowser } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    input,
    output,
    PLATFORM_ID,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiDropdownComponent,
    FdUiFocusWhenDirective,
    FdUiIconComponent,
    FdUiInputComponent,
    fdUiIsComposing,
} from 'fd-ui-kit';

import { createTimeZoneSearch, timeZoneOption } from './time-zone-options';

const pageSize = 24;
const loadAheadPixels = 96;

@Component({
    selector: 'fd-time-zone-picker',
    imports: [FdUiButtonComponent, FdUiDropdownComponent, FdUiFocusWhenDirective, FdUiIconComponent, FdUiInputComponent, TranslatePipe],
    templateUrl: './time-zone-picker.html',
    styleUrl: './time-zone-picker.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TimeZonePickerComponent {
    private readonly translate = inject(TranslateService);
    private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
    private readonly inputField = viewChild(FdUiInputComponent);
    private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('optionButton');
    private readonly list = viewChild<ElementRef<HTMLElement>>('list');
    private readonly limit = signal(pageSize);
    private readonly now = signal(new Date());
    private readonly language = computed(() => this.translate.currentLang() ?? 'en');

    public readonly value = input<string | null>(null);
    public readonly disabled = input(false);
    public readonly disabledReason = input<string | null>(null);
    public readonly zoneSelected = output<string>();

    protected readonly searching = signal(false);
    protected readonly restoreFocus = signal(false);
    protected readonly query = signal('');
    protected readonly selected = computed(() => timeZoneOption(this.value() ?? 'UTC', this.language(), this.now()));
    protected readonly device = computed(() => {
        if (!this.browser) {
            return null;
        }
        const id = new Intl.DateTimeFormat().resolvedOptions().timeZone;
        return timeZoneOption(id, this.language(), this.now());
    });
    protected readonly onDevice = computed(() => this.device()?.id === this.value());
    private readonly search = computed(() =>
        this.searching() ? createTimeZoneSearch(this.value(), this.device()?.id ?? null, this.language(), this.now()) : null,
    );
    protected readonly matches = computed(() => this.search()?.(this.query(), this.limit()) ?? { rows: [], more: false });

    // eslint-disable-next-line local/prefer-protected-template-members -- The parent accordion closes the dropdown when its section collapses.
    public resetSearch(): void {
        this.searching.set(false);
        this.restoreFocus.set(false);
        this.setQuery('');
    }

    protected toggle(): void {
        if (this.searching()) {
            this.resetSearch();
        } else if (!this.disabled()) {
            this.now.set(new Date());
            this.searching.set(true);
        }
    }

    protected leave(trigger: HTMLButtonElement): void {
        // Let native Tab navigation continue from the field, not the end of the overlay container.
        trigger.focus({ preventScroll: true });
        this.resetSearch();
    }

    protected select(id: string): void {
        if (this.disabled()) {
            return;
        }
        if (this.searching()) {
            this.resetSearch();
            this.restoreFocus.set(true);
        }
        if (this.value() !== id) {
            this.zoneSelected.emit(id);
        }
    }

    protected setQuery(value: string | number | null): void {
        this.query.set(String(value ?? ''));
        this.limit.set(pageSize);
        const list = this.list()?.nativeElement;
        if (list !== undefined) {
            list.scrollTop = 0;
        }
    }

    protected onScroll(list: HTMLElement): void {
        if (this.matches().more && list.scrollHeight - list.scrollTop - list.clientHeight <= loadAheadPixels) {
            this.limit.update(count => count + pageSize);
        }
    }

    protected onSearchKey(event: KeyboardEvent): void {
        if (fdUiIsComposing(event)) {
            return;
        }
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            this.buttons()[0]?.nativeElement.focus();
        } else if (event.key === 'Enter') {
            event.preventDefault();
            const first = this.matches().rows[0];
            if (first !== undefined && this.query().trim().length > 0) {
                this.select(first.id);
            }
        }
    }

    protected onOptionKey(event: KeyboardEvent, index: number): void {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
            return;
        }
        event.preventDefault();
        if (index === 0 && event.key === 'ArrowUp') {
            this.inputField()?.focus();
        } else {
            this.buttons()[index + (event.key === 'ArrowUp' ? -1 : 1)]?.nativeElement.focus();
        }
    }
}
