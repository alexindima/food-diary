import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    contentChild,
    ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    model,
    output,
} from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInputComponent } from 'fd-ui-kit/input/fd-ui-input';
import { FdUiSelectComponent } from 'fd-ui-kit/select/fd-ui-select';

import { injectCurrentLanguage } from '../../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../../shared/i18n/localized-number.pipe';
import { MeasurementSystemService } from '../../../../../shared/measurements/measurement-system.service';
import type { ProfileGoalValues } from '../../../lib/profile-goals.mapper';
import type { UserFormValues } from '../../../lib/user-manage.types';

type Goal = keyof ProfileGoalValues;
type Metric = Goal | 'height' | 'activity';
const GOALS = [
    { key: 'desiredWeightKg', label: 'WEIGHT_GOAL', icon: 'monitor_weight', color: 'var(--fd-color-teal-500)' },
    { key: 'desiredWaistCm', label: 'WAIST_GOAL', icon: 'straighten', color: 'var(--fd-color-purple-500)' },
    { key: 'dailyCalorieTarget', label: 'CALORIES', icon: 'local_fire_department', color: 'var(--fd-color-orange-500)' },
    { key: 'waterGoal', label: 'WATER', icon: 'water_drop', color: 'var(--fd-color-sky-500)' },
] as const;

@Component({
    selector: 'fd-profile-metrics',
    imports: [
        RouterLink,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiCardComponent,
        FdUiIconComponent,
        FdUiInputComponent,
        FdUiButtonComponent,
    ],
    templateUrl: './profile-metrics.html',
    styleUrl: './profile-metrics.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileMetricsComponent {
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    protected readonly measurements = inject(MeasurementSystemService);
    protected readonly locale = injectCurrentLanguage();
    private readonly activitySelect = contentChild.required(FdUiSelectComponent);
    public readonly userForm = input.required<FieldTree<UserFormValues>>();
    public readonly currentWeight = input.required<number | null>();
    public readonly currentWaist = input.required<number | null>();
    public readonly saving = input(false);
    public readonly hasChanges = input(false);
    public readonly hasOtherChanges = input(false);
    public readonly editing = model(false);
    public readonly cancelled = output();
    public readonly save = output();
    public readonly patch = output<Partial<ProfileGoalValues>>();

    protected readonly activity = computed(() => {
        const level = this.userForm().activityLevel().value();
        if (level === null) {
            return 'USER_MANAGE.METRICS.NONE';
        }
        return level === 'MINIMAL' ? 'USER_MANAGE.METRICS.MINIMAL' : `USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.${level}`;
    });

    // Conversion to kilograms rounds. Keep the entered pounds or inches while the matching draft is active.
    private readonly imperialDrafts = linkedSignal({
        source: () => this.editing() && this.measurements.system() === 'imperial',
        computation: (): Partial<Record<Goal, { display: number; canonical: number }>> => ({}),
    });

    protected readonly goals = computed(() => {
        const units = {
            desiredWeightKg: this.measurements.weightUnitKey(),
            desiredWaistCm: this.measurements.lengthUnitKey(),
            dailyCalorieTarget: 'GENERAL.UNITS.KCAL',
            waterGoal: 'GENERAL.UNITS.ML',
        };
        return GOALS.map(item => ({
            ...item,
            unit: units[item.key],
            title: `USER_MANAGE.METRICS.${item.label}`,
            value: this.goalValue(item.key),
        }));
    });
    protected readonly measures = computed(() =>
        this.goals()
            .filter(item => item.key === 'desiredWeightKg' || item.key === 'desiredWaistCm')
            .map(item => {
                const weight = item.key === 'desiredWeightKg';
                return {
                    ...item,
                    current: this.display(item.key, weight ? this.currentWeight() : this.currentWaist()),
                    name: weight ? 'WEIGHT' : 'WAIST',
                    route: weight ? '/weight-history' : '/waist-history',
                };
            }),
    );
    protected readonly daily = computed(() => this.goals().filter(item => item.key === 'dailyCalorieTarget' || item.key === 'waterGoal'));
    protected readonly height = computed(() => {
        const value = this.userForm().heightCm().value();
        if (value === null) {
            return [];
        }
        if (this.measurements.system() === 'metric') {
            return [{ value, unit: 'GENERAL.UNITS.CM' }];
        }
        const { feet, inches } = this.measurements.displayHeight(value);
        return [
            { value: feet, unit: 'GENERAL.UNITS.FT' },
            { value: inches, unit: 'GENERAL.UNITS.IN' },
        ];
    });

    protected updateGoal(key: Goal, value: string | number | null): void {
        let canonical = typeof value === 'number' ? value : null;
        if (canonical !== null && key === 'desiredWeightKg') {
            canonical = this.measurements.canonicalWeight(canonical);
        } else if (canonical !== null && key === 'desiredWaistCm') {
            canonical = this.measurements.canonicalLength(canonical);
        }
        if (canonical !== null && typeof value === 'number' && this.measurements.system() === 'imperial') {
            this.imperialDrafts.update(drafts => ({ ...drafts, [key]: { display: value, canonical } }));
        }
        this.patch.emit({ [key]: canonical });
    }

    // eslint-disable-next-line local/prefer-protected-template-members -- The cover uses the same editor to complete a missing field.
    public edit(key: Metric = 'height'): void {
        this.editing.set(true);
        if (key === 'activity') {
            afterNextRender(
                () => {
                    const select = this.activitySelect();
                    select.focus();
                    select.openMenu();
                },
                { injector: this.injector },
            );
            return;
        }
        this.focusAfterRender(key === 'height' ? '[data-profile-height-field] input' : `[data-profile-goal="${key}"] input`);
    }

    protected discard(): void {
        this.cancelled.emit();
        this.focusAfterRender('[data-profile-edit] button');
    }

    private focusAfterRender(selector: string): void {
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
    }

    private goalValue(key: Goal): number | null {
        const value = this.userForm()[key]().value();
        const draft = this.imperialDrafts()[key];
        if (draft !== undefined && Object.is(draft.canonical, value)) {
            return draft.display;
        }
        return this.display(key, value, 1);
    }

    private display(key: Goal, value: number | null, precision = 2): number | null {
        if (value === null || this.measurements.system() === 'metric') {
            return value;
        }
        if (key === 'desiredWeightKg') {
            return this.measurements.displayWeight(value, precision);
        }
        return key === 'desiredWaistCm' ? this.measurements.displayLength(value, precision) : value;
    }
}
