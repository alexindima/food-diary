import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, model, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

import { SkeletonComponent } from '../../../../../components/shared/skeleton/skeleton';
import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { MealPickerCatalogFacade, type MealPickerEntry, productPickerEntry } from '../../../lib/meal-picker/meal-picker-catalog.facade';
import { MealPickerSelectionFacade } from '../../../lib/meal-picker/meal-picker-selection.facade';
import { MealPickerPortionComponent } from './meal-picker-portion';
import { MealPickerRowsComponent, pickerRow } from './meal-picker-rows';

@Component({
    selector: 'fd-meal-picker-results',
    imports: [
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        SkeletonComponent,
        MealPickerPortionComponent,
        MealPickerRowsComponent,
    ],
    templateUrl: './meal-picker-results.html',
    styleUrl: './meal-picker-results.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MealPickerResultsComponent {
    protected readonly catalog = inject(MealPickerCatalogFacade);
    protected readonly selection = inject(MealPickerSelectionFacade);
    private readonly destroyRef = inject(DestroyRef);
    public readonly scanning = input(false);
    public readonly existing = input<ReadonlyMap<string, number>>();
    public readonly continuous = model(true);
    public readonly finished = output<boolean>();
    protected readonly language = injectCurrentLanguage();
    protected readonly chosen = linkedSignal<string, MealPickerEntry | null>({ source: this.catalog.search, computation: () => null });
    protected readonly candidate = computed(() => {
        const single = this.catalog.barcodeStatus() === 'local' && this.catalog.barcodeCount() === 1;
        const entry = this.chosen() ?? (single ? this.catalog.entries()[0] : null);
        if (entry === null || entry === undefined) {
            return null;
        }
        return {
            ...pickerRow(entry),
            existing: (this.selection.selected().get(entry.key)?.amount ?? 0) + (this.existing()?.get(entry.key) ?? 0),
        };
    });
    protected readonly emptyKey = computed(() =>
        this.catalog.search().trim().length > 0 ? 'MEAL_PICKER.EMPTY_SEARCH' : `MEAL_PICKER.EMPTY.${this.catalog.tab().toUpperCase()}`,
    );

    protected createProduct(): void {
        this.catalog
            .createProduct()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(product => {
                if (product !== null) {
                    this.chosen.set(productPickerEntry(product));
                }
            });
    }

    protected select(entry: MealPickerEntry): void {
        if (this.selection.acceptScan(entry)) {
            this.finish(this.scanning() && this.continuous());
        }
    }

    protected finish(again: boolean): void {
        this.chosen.set(null);
        this.finished.emit(again);
    }
}
