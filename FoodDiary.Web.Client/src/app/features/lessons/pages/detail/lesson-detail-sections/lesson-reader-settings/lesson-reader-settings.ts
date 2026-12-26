import { ChangeDetectionStrategy, Component, inject, model, signal, viewChild } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDropdownComponent, FdUiFocusWhenDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiSegmentedToggleComponent } from 'fd-ui-kit/segmented-toggle/fd-ui-segmented-toggle';

import { getNumberProperty, getRecordProperty } from '../../../../../../shared/lib/unknown-value.utils';
import { BrowserStorageService } from '../../../../../../shared/platform/browser-storage.service';

const STORAGE_KEY = 'fd_lesson_reader';
const MIN_SIZE = 14;
const MAX_SIZE = 20;
const DEFAULT_SIZE = 16;

@Component({
    selector: 'fd-lesson-reader-settings',
    imports: [
        TranslatePipe,
        FdUiButtonComponent,
        FdUiDropdownComponent,
        FdUiFocusWhenDirective,
        FdUiHintDirective,
        FdUiSegmentedToggleComponent,
    ],
    templateUrl: './lesson-reader-settings.html',
    styleUrl: './lesson-reader-settings.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LessonReaderSettingsComponent {
    private readonly storage = inject(BrowserStorageService);
    private readonly trigger = viewChild.required<FdUiButtonComponent>('trigger');
    private readonly saved = this.storage.getJson('local', STORAGE_KEY);

    public readonly size = model(readSize(this.saved));
    public readonly serif = model(getRecordProperty(this.saved, 'serif') === true);

    protected readonly expanded = signal(false);
    protected readonly minSize = MIN_SIZE;
    protected readonly maxSize = MAX_SIZE;
    protected readonly fonts = [
        { value: 'sans', labelKey: 'LESSONS.READER.SANS' },
        { value: 'serif', labelKey: 'LESSONS.READER.SERIF' },
    ];

    protected adjustSize(step: -1 | 1, output: HTMLOutputElement): void {
        this.size.update(value => Math.max(MIN_SIZE, Math.min(MAX_SIZE, value + step)));
        // Keep keyboard focus in the panel when the active control becomes disabled.
        if (this.size() === MIN_SIZE || this.size() === MAX_SIZE) {
            output.focus({ preventScroll: true });
        }
        this.save();
    }

    protected selectFont(font: string): void {
        this.serif.set(font === 'serif');
        this.save();
    }

    protected close(event?: Event): void {
        event?.preventDefault();
        event?.stopPropagation();
        this.expanded.set(false);
        this.trigger().focus();
    }

    private save(): void {
        this.storage.setJson('local', STORAGE_KEY, { size: this.size(), serif: this.serif() });
    }
}

function readSize(saved: unknown): number {
    const size = getNumberProperty(saved, 'size');
    return size !== undefined && Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE ? size : DEFAULT_SIZE;
}
