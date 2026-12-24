import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    model,
    output,
    signal,
    viewChild,
    viewChildren,
} from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { fdUiIsComposing } from 'fd-ui-kit';
import { FdUiAutocompleteComponent, type FdUiAutocompleteOption } from 'fd-ui-kit/autocomplete/fd-ui-autocomplete';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';
import { fdUiCoerceInputTextValue, FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent, type FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ImageSelection } from '../../../../../shared/models/image-upload.data';
import type { ActivityLevelOption, Gender } from '../../../../../shared/models/user.data';
import type { AppThemeName, AppUiStyleName } from '../../../../../theme/app-theme.config';
import type { UserFormValues, UserManageAccountFormPatch, UserManageBodyFormPatch } from '../../../lib/user-manage.types';
import type { AutosaveField } from '../../../lib/user-manage-form.mapper';
import { ProfileCoverComponent } from '../profile-cover/profile-cover';
import { ProfileMetricsComponent } from './profile-metrics';

type HeightField = 'metric' | 'feet' | 'inches';

type ImperialHeightDraft = {
    canonicalCm: number | null;
    feet: number | null;
    inches: number | null;
};

@Component({
    selector: 'fd-user-manage-comparison-widgets',
    imports: [
        FormField,
        TranslatePipe,
        ProfileCoverComponent,
        ProfileMetricsComponent,
        FdUiAutocompleteComponent,
        FdUiCardComponent,
        FdUiDateInputComponent,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        FdUiInputComponent,
        FdUiSelectComponent,
    ],
    templateUrl: './user-manage-comparison-widgets.html',
    styleUrl: './user-manage-comparison-widgets.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(click)': 'onSectionClick($event)' },
})
export class UserManageComparisonWidgetsComponent {
    protected readonly measurements = inject(MeasurementSystemService);

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly metrics = viewChild.required(ProfileMetricsComponent);
    private readonly personal = viewChild.required<ElementRef<HTMLDetailsElement>>('personal');
    public readonly editing = model(false);
    public readonly planLabel = input('');
    public readonly avatar = input<ImageSelection | null>(null);
    public readonly avatarSelected = output<ImageSelection | null>();

    public readonly notificationsEnabled = input(false);
    public readonly dietologistStatus = input<'pending' | 'connected' | 'none' | null>(null);
    public readonly securityRequested = input(false);
    public readonly saving = input(false);
    public readonly hasChanges = input(false);
    public readonly saveMetrics = output();
    public readonly cancelMetrics = output();
    protected readonly latestBirthDate = new Date();

    private readonly heightFields = viewChildren<FdUiInputComponent>('heightField');
    private readonly invalidHeightDrafts = signal<readonly HeightField[]>([]);
    public readonly userForm = input.required<FieldTree<UserFormValues>>();
    public readonly genderOptions = input.required<Array<FdUiSelectOption<Gender | null>>>();
    public readonly languageOptions = input.required<Array<FdUiSelectOption<string | null>>>();
    public readonly themeOptions = input.required<Array<FdUiSelectOption<AppThemeName | null>>>();
    public readonly uiStyleOptions = input.required<Array<FdUiSelectOption<AppUiStyleName | null>>>();
    public readonly activityLevelOptions = input.required<Array<FdUiSelectOption<ActivityLevelOption | null>>>();
    public readonly currentWeight = input.required<number | null | undefined>();
    public readonly currentWaist = input.required<number | null>();
    public readonly hasWeightLoadError = input(false);
    public readonly hasWaistLoadError = input(false);

    public readonly userFormPatch = output<UserManageAccountFormPatch | UserManageBodyFormPatch>();
    public readonly fieldCommit = output<AutosaveField>();
    public readonly birthDateEdited = output();
    public readonly birthDateInputInvalidChange = output<boolean>();
    public readonly heightInputInvalidChange = output<boolean>();
    public readonly weightRetry = output();
    public readonly waistRetry = output();
    protected readonly timeZoneQuery = signal<string | null>(null);
    protected readonly dietologistStatusKey = computed(() => {
        const status = this.dietologistStatus();
        if (status === null) {
            return '';
        }
        return {
            none: 'USER_MANAGE.DIETOLOGIST_STATUS_NONE',
            pending: 'USER_MANAGE.DIETOLOGIST_STATUS_PENDING',
            connected: 'USER_MANAGE.DIETOLOGIST_STATUS_CONNECTED',
        }[status];
    });
    protected readonly timeZoneValue = computed(() => this.timeZoneQuery() ?? this.userForm().timeZoneId().value());
    protected readonly timeZoneOptions = computed<Array<FdUiAutocompleteOption<string>>>(() => {
        const selected = this.userForm().timeZoneId().value();
        const available = typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
        const zones = new Set(['UTC', ...available]);
        if (selected !== null && selected.length > 0) {
            zones.add(selected);
        }
        return [...zones].sort().map(value => ({ label: value, value }));
    });
    protected readonly filteredTimeZoneOptions = computed(() => {
        const query = (this.timeZoneQuery() ?? '').trim().replaceAll('_', ' ').toLowerCase();
        return this.timeZoneOptions().filter(option => option.label.replaceAll('_', ' ').toLowerCase().includes(query));
    });

    protected resetTimeZoneSearch(): void {
        this.timeZoneQuery.set(null);
    }

    protected onTimeZoneTouch(): void {
        this.resetTimeZoneSearch();
        this.userForm().timeZoneId().markAsTouched();
    }

    protected onTimeZoneSelected(option: FdUiAutocompleteOption<string>): void {
        this.resetTimeZoneSearch();
        if (option.value !== this.userForm().timeZoneId().value()) {
            this.commitSelection('timeZoneId', option.value);
        }
    }

    protected readonly measurementSystem = this.measurements.system;

    protected readonly selectedTheme = computed(
        () => this.themeOptions().find(option => option.value === this.userForm().theme().value())?.label,
    );
    protected readonly selectedLanguage = computed(
        () => this.languageOptions().find(option => option.value === this.userForm().language().value())?.label,
    );

    protected onSectionClick(event: MouseEvent): void {
        if (typeof ResizeObserver === 'undefined' || !(event.target instanceof Element)) {
            return;
        }

        const summary = event.target.closest('details[open] ~ details[data-profile-settings] > summary');
        if (summary === null) {
            return;
        }
        const section = summary.closest('details');
        const previous = section?.parentElement?.querySelector<HTMLDetailsElement>(':scope > details[open]');
        if (section !== null && previous instanceof HTMLDetailsElement) {
            this.keepHeadingVisible(section, previous, summary);
        }
    }

    private keepHeadingVisible(section: HTMLDetailsElement, previous: HTMLDetailsElement, summary: Element): void {
        const heading = previous.querySelector('summary');
        if (heading === null) {
            return;
        }
        // The closing section above can move the selected heading past the top of the viewport.
        const observer = new ResizeObserver(() => {
            if (section.open && !previous.open && summary.getBoundingClientRect().top < 0) {
                summary.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
            }
            if (!section.open || previous.open || previous.clientHeight <= heading.offsetHeight) {
                observer.disconnect();
                unregister();
            }
        });
        const unregister = this.destroyRef.onDestroy(() => {
            observer.disconnect();
        });
        observer.observe(previous);
    }

    protected complete(field: 'birthDate' | 'gender' | 'height' | 'activity'): void {
        if (field === 'height' || field === 'activity') {
            this.metrics().edit(field);
            return;
        }
        this.personal().nativeElement.open = true;
        const selector = field === 'gender' ? '[data-profile-gender] button' : 'fd-ui-date-input input';
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- Also used by the route guard when saving a pending form.
    public revealInvalidFields(): void {
        if (this.userForm().birthDate().invalid()) {
            this.personal().nativeElement.open = true;
        } else {
            this.editing.set(true);
            afterNextRender(
                () => this.host.nativeElement.querySelector<HTMLInputElement>('fd-profile-metrics input[aria-invalid="true"]')?.focus(),
                { injector: this.injector },
            );
        }
    }

    protected readonly imperialHeight = linkedSignal<number | null, ImperialHeightDraft>({
        source: () => this.userForm().heightCm().value(),
        computation: (heightCm, previous) => {
            if (previous?.value.canonicalCm === heightCm) {
                return previous.value;
            }

            const parts = heightCm === null ? { feet: null, inches: null } : this.measurements.displayHeight(heightCm);
            return { canonicalCm: heightCm, ...parts };
        },
    });

    protected onTextFieldChange(field: 'firstName' | 'lastName', value: string | number | null): void {
        const nextValue = fdUiCoerceInputTextValue(value);
        this.userFormPatch.emit({ [field]: nextValue.length > 0 ? nextValue : null });
    }

    protected commitPersonalInput(field: 'firstName' | 'lastName' | 'birthDate', event: Event): void {
        if (!(event.target instanceof HTMLInputElement)) {
            return;
        }
        if (event instanceof KeyboardEvent) {
            if (fdUiIsComposing(event)) {
                return;
            }
            event.preventDefault();
        }

        if (field === 'birthDate') {
            if (this.userForm().birthDate().invalid()) {
                return;
            }
        } else if (event.target.value !== (this.userForm()[field]().value() ?? '')) {
            // Browser autofill can change the native text without dispatching input.
            this.onTextFieldChange(field, event.target.value);
        }
        this.fieldCommit.emit(field);
    }

    protected onBirthDateChange(): void {
        this.birthDateEdited.emit();
        // Both typing and picking emit valueChange. The picker stays open until selection is emitted.
        if (this.personal().nativeElement.querySelector('fd-ui-date-input [aria-expanded="true"]') !== null) {
            this.fieldCommit.emit('birthDate');
        }
    }

    protected commitSelection<K extends 'gender' | 'theme' | 'uiStyle' | 'language' | 'timeZoneId'>(
        field: K,
        value: UserFormValues[K],
    ): void {
        this.userFormPatch.emit({ [field]: value });
        this.fieldCommit.emit(field);
    }

    protected onHeightChange(value: string | number | null): void {
        this.userFormPatch.emit({ heightCm: this.heightPartValue(value) });
    }

    protected onMeasurementSystemChange(value: string | null): void {
        this.resetHeightInputDrafts();
        this.measurements.setSystem(value === 'imperial' ? 'imperial' : 'metric');
    }

    protected readonly heightErrors = computed(() => {
        const drafts = this.invalidHeightDrafts();
        const invalid = drafts.length === 0 && this.userForm().heightCm().invalid();
        return {
            metric: invalid || drafts.includes('metric'),
            feet: invalid || drafts.includes('feet'),
            inches: invalid || drafts.includes('inches'),
        };
    });

    protected onHeightDraftInvalidChange(field: HeightField, invalid: boolean): void {
        this.invalidHeightDrafts.update(fields => (invalid ? [...fields, field] : fields.filter(value => value !== field)));
        this.heightInputInvalidChange.emit(this.invalidHeightDrafts().length > 0);
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The profile page owns form discard.
    public resetHeightInputDrafts(): void {
        for (const field of this.heightFields()) {
            field.resetNativeNumberDraft();
        }
    }

    protected onImperialHeightChange(part: 'feet' | 'inches', value: string | number | null): void {
        const parsed = this.heightPartValue(value);

        const current = this.imperialHeight();
        const feet = part === 'feet' ? parsed : current.feet;
        const inches = part === 'inches' ? parsed : current.inches;
        const canonicalCm = feet === null && inches === null ? null : this.measurements.canonicalHeight(feet ?? 0, inches ?? 0);

        this.imperialHeight.set({ canonicalCm, feet, inches });
        this.userFormPatch.emit({ heightCm: canonicalCm });
    }

    private heightPartValue(value: string | number | null): number | null {
        return typeof value === 'number' ? value : null;
    }
}
