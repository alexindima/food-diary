import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, output, signal } from '@angular/core';
import { disabled, form, FormField, maxLength } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardFooterDirective,
    FdUiCardHeaderDirective,
    FdUiCardTitleDirective,
    FdUiChipSelectComponent,
    FdUiFocusWhenDirective,
    FdUiFormDirective,
    FdUiIconComponent,
    FdUiTextareaComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { cycleDateKey } from '../../../../shared/lib/cycle-calendar.utils';
import { runTrackedRequest } from '../../../../shared/lib/run-tracked-request';
import type { CycleLogDay, CycleResponse } from '../../../../shared/models/cycle.data';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import { CYCLE_CHECK_IN_ACTIONS } from '../../../cycle-tracking/contracts/cycle-check-in-actions';

const NOTE_LIMIT = 1024;
const SEPARATOR = ' · ';
const PRESETS = ['CYCLE_CARD.CALM', 'CYCLE_CARD.ENERGIZED', 'CYCLE_CARD.TIRED'];

type DayDraft = { profileId: CycleResponse['id']; date: CalendarDate; notes: string };

@Component({
    selector: 'fd-cycle-quick-check',
    imports: [
        FdUiCardFooterDirective,
        FdUiCardHeaderDirective,
        FdUiCardTitleDirective,
        FdUiButtonComponent,
        FdUiChipSelectComponent,
        FdUiFocusWhenDirective,
        FdUiFormDirective,
        FdUiIconComponent,
        FdUiTextareaComponent,
        FormField,
        TranslatePipe,
    ],
    templateUrl: './cycle-quick-check.html',
    styleUrl: './cycle-quick-check.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'dismiss($event)', '[attr.aria-busy]': 'saving()' },
})
export class CycleQuickCheckComponent {
    private readonly actions = inject(CYCLE_CHECK_IN_ACTIONS);
    private readonly destroyRef = inject(DestroyRef);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();

    public readonly cycle = input.required<CycleResponse>();
    public readonly date = input.required<CalendarDate>();
    public readonly dateLabel = input.required<string>();
    public readonly canConfirm = input.required<boolean>();
    public readonly dismissPanel = output();
    public readonly saved = output();

    private readonly current = computed<DayDraft>(() => {
        const { id, dayNotes } = this.cycle();
        const date = this.date();
        const notes = dayNotes?.find(entry => cycleDateKey(entry.date) === date)?.notes ?? '';
        return { profileId: id, date, notes };
    });
    // A dashboard refresh must never silently replace the note the user started editing.
    private readonly original = linkedSignal<DayDraft, DayDraft>({
        source: this.current,
        computation: (current, previous) => previous?.value ?? current,
    });
    private readonly draft = linkedSignal(() => ({ notes: this.original().notes }));
    private readonly stale = computed(() => {
        const original = this.original();
        const current = this.current();
        return original.profileId !== current.profileId || original.date !== current.date || original.notes !== current.notes;
    });
    private readonly failed = signal(false);
    private finished = false;

    protected readonly saving = signal(false);
    protected readonly confirming = linkedSignal({ source: this.canConfirm, computation: () => false });
    protected readonly noteLimit = NOTE_LIMIT;
    private readonly changed = computed(() => this.draft().notes.trim() !== this.original().notes);
    private readonly locked = computed(() => this.saving() || this.stale());
    private readonly noteDisabled = computed(() => this.locked() || this.confirming());
    protected readonly form = form(this.draft, path => {
        disabled(path.notes, { when: () => this.noteDisabled() });
        maxLength(path.notes, NOTE_LIMIT);
    });
    protected readonly startDisabled = computed(() => this.locked() || this.changed());
    protected readonly saveDisabled = computed(
        () => this.locked() || (this.confirming() ? !this.canConfirm() : !this.changed() || this.form.notes().invalid()),
    );
    protected readonly errorKey = computed(() => {
        if (this.stale()) {
            return 'CYCLE_CARD.NOTE_CHANGED';
        }
        return this.failed() ? 'CYCLE_CARD.SAVE_FAILED' : null;
    });
    protected readonly options = computed(() => {
        this.language();
        const { notes } = this.draft();
        const parts = new Set(notes.split(SEPARATOR));
        return PRESETS.map(key => {
            const label = this.translate.instant(key);
            const tooLong = notes.length + SEPARATOR.length + label.length > NOTE_LIMIT;
            const selected = parts.has(label);
            return { label, value: key, selected, disabled: this.noteDisabled() || (tooLong && !selected) };
        });
    });
    protected readonly selected = computed(() =>
        this.options()
            .filter(option => option.selected)
            .map(option => option.value),
    );

    protected choose(values: string[]): void {
        const choice = this.options().find(option => values.includes(option.value) !== option.selected);
        if (choice === undefined || choice.disabled) {
            return;
        }
        const { notes } = this.draft();
        const parts = notes.length > 0 ? notes.split(SEPARATOR) : [];
        const next = choice.selected ? parts.filter(part => part !== choice.label) : [...parts, choice.label];
        this.draft.set({ notes: next.join(SEPARATOR) });
        this.failed.set(false);
    }

    protected toggleStart(): void {
        if (this.canConfirm() && !this.startDisabled()) {
            this.confirming.update(value => !value);
            this.failed.set(false);
        }
    }

    protected dismiss(event?: Event): void {
        event?.stopPropagation();
        if (!this.saving()) {
            this.dismissPanel.emit();
        }
    }

    protected submit(event: Event): void {
        event.preventDefault();
        if (this.finished || this.saveDisabled()) {
            return;
        }
        const { profileId, date } = this.original();
        const notes = this.draft().notes.trim();
        const request = this.confirming()
            ? this.actions.confirmPeriodStart(profileId, date)
            : this.actions.upsertDay(profileId, { date, symptoms: [], ...(notes.length > 0 ? { notes } : { clearNotes: true }) });
        this.failed.set(false);
        runTrackedRequest<CycleLogDay | CycleResponse>(this.destroyRef, this.saving, request, {
            next: () => {
                this.finished = true;
                if (profileId === this.cycle().id && date === this.date()) {
                    this.saved.emit();
                }
            },
            error: () => {
                this.failed.set(true);
            },
        });
    }
}
