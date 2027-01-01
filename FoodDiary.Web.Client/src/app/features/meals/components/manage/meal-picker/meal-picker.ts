import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    inject,
    Injector,
    input,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogComponent } from 'fd-ui-kit/dialog/fd-ui-dialog';
import { FdUiDialogHeaderDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-header.directive';
import { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { type FdUiTab, FdUiTabsComponent } from 'fd-ui-kit/tabs/fd-ui-tabs';

import { BarcodeCameraComponent } from '../../../../../components/shared/barcode-scanner/barcode-camera';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { parseLocalDateInputValue } from '../../../../../shared/lib/local-date.utils';
import { MealPickerCatalogFacade, type MealPickerTab } from '../../../lib/meal-picker/meal-picker-catalog.facade';
import { type MealPickerContext, MealPickerSelectionFacade, pickerItem } from '../../../lib/meal-picker/meal-picker-selection.facade';
import type { MealManualItemDialogResult } from '../meal-manual-item-dialog/meal-manual-item-dialog';
import { MealPickerResultsComponent } from './meal-picker-results';
import { MealPickerSummaryComponent } from './meal-picker-summary';

const TABS: MealPickerTab[] = ['recent', 'favorites', 'products', 'recipes'];

@Component({
    selector: 'fd-meal-picker',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiDialogComponent,
        FdUiDialogHeaderDirective,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiTabsComponent,
        BarcodeCameraComponent,
        MealPickerResultsComponent,
        MealPickerSummaryComponent,
    ],
    templateUrl: './meal-picker.html',
    styleUrl: './meal-picker.scss',
    providers: [MealPickerCatalogFacade, MealPickerSelectionFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPickerComponent {
    private readonly dialog = inject(FdUiDialogRef<unknown, MealManualItemDialogResult | null>);
    protected readonly catalog = inject(MealPickerCatalogFacade);
    protected readonly selection = inject(MealPickerSelectionFacade);
    private readonly injector = inject(Injector);
    private readonly list = viewChild<ElementRef<HTMLElement>>('list');
    private readonly positions = new Map<string, number>();
    public readonly context = input.required<MealPickerContext>();
    protected readonly language = injectCurrentLanguage();
    protected readonly tabs: FdUiTab[] = TABS.map(value => ({ value, labelKey: `MEAL_PICKER.TABS.${value.toUpperCase()}` }));
    protected readonly scanning = signal(false);
    protected readonly continuous = signal(true);
    protected readonly expanded = signal(false);
    protected readonly review = computed(() => this.expanded() && this.selection.items().length > 0);
    protected readonly title = computed(() => (this.scanning() ? 'MEAL_PICKER.SCANNER' : 'MEAL_PICKER.TITLE'));
    protected readonly when = computed(() => {
        const { date, time } = this.context();
        const day = parseLocalDateInputValue(date);
        const label = day === null ? date : new Intl.DateTimeFormat(this.language(), { day: 'numeric', month: 'short' }).format(day);
        return [label, time].filter(Boolean).join(' · ');
    });

    public constructor() {
        this.catalog.start();
    }

    protected switchTab(value: string): void {
        const tab = TABS.find(item => item === value);
        if (tab !== undefined) {
            this.rememberPosition();
            this.catalog.selectTab(tab);
            this.restorePosition();
        }
    }

    protected search(value: string | number | null): void {
        this.rememberPosition();
        this.catalog.setSearch(String(value ?? ''));
        this.restorePosition();
    }

    protected scan(): void {
        this.rememberPosition();
        if (this.catalog.barcode() !== null) {
            this.catalog.clearBarcode();
        }
        this.catalog.pause();
        this.scanning.set(true);
    }

    protected resume(again: boolean): void {
        this.catalog.clearBarcode();
        this.scanning.set(again);
        if (!again) {
            this.catalog.start();
            this.restorePosition();
        }
    }

    protected confirm(): void {
        const [first, ...additional] = this.selection.items().map(pickerItem);
        if (first !== undefined && this.catalog.barcode() === null) {
            this.dialog.close({ ...first, additional });
        }
    }

    protected close(): void {
        this.dialog.close(null);
    }

    private positionKey(): string {
        return this.catalog.search() === '' ? this.catalog.tab() : 'search';
    }

    private rememberPosition(): void {
        const list = this.list();
        if (list !== undefined) {
            this.positions.set(this.positionKey(), list.nativeElement.scrollTop);
        }
    }

    private restorePosition(): void {
        const position = this.positions.get(this.positionKey()) ?? 0;
        afterNextRender({ write: () => this.list()?.nativeElement.scrollTo({ top: position }) }, { injector: this.injector });
    }
}
