import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    inject,
    Injector,
    input,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { type FieldTree, FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiCardSurfaceDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiCardComponent } from 'fd-ui-kit/card/fd-ui-card';
import { FdUiCheckboxComponent } from 'fd-ui-kit/checkbox/fd-ui-checkbox';
import { FdUiDateInputComponent } from 'fd-ui-kit/date-input/fd-ui-date-input';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { FdUiInlineAlertComponent } from 'fd-ui-kit/inline-alert/fd-ui-inline-alert';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import type { CycleReproductiveState, CycleTrackingGoal } from '../../../../shared/models/cycle.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import type { StartCycleFormModel } from '../../lib/cycle-tracking.form-models';
import { CycleTrackingStateFacade } from '../../lib/cycle-tracking-state.facade';
import { CyclePreferencesComponent } from '../cycle-preferences/cycle-preferences';
import { CycleSceneComponent } from '../cycle-scene/cycle-scene';

function setupCalendar(): Pick<CurrentLocalDayService, 'today'> {
    return { today: inject(CycleTrackingStateFacade).today };
}

@Component({
    selector: 'fd-cycle-setup',
    imports: [
        FdUiCardSurfaceDirective,
        TranslatePipe,
        FormField,
        FdUiFormDirective,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCheckboxComponent,
        FdUiDateInputComponent,
        FdUiIconComponent,
        FdUiInlineAlertComponent,
        FdUiFormErrorComponent,
        FdUiHintDirective,
        CyclePreferencesComponent,
        CycleSceneComponent,
    ],
    templateUrl: './cycle-setup.html',
    styleUrl: './cycle-setup.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    viewProviders: [
        {
            provide: CurrentLocalDayService,
            useFactory: setupCalendar,
        },
    ],
})
export class CycleSetupComponent {
    private readonly injector = inject(Injector);
    private readonly firstStep = viewChild.required<FdUiButtonComponent>('firstStep');
    private readonly secondStep = viewChild.required<FdUiButtonComponent>('secondStep');

    public readonly startForm = input.required<FieldTree<StartCycleFormModel>>();
    public readonly goalOptions = input.required<Array<FdUiSelectOption<CycleTrackingGoal>>>();
    public readonly reproductiveStateOptions = input.required<Array<FdUiSelectOption<CycleReproductiveState>>>();
    public readonly today = input.required<Date>();
    public readonly locale = input.required<string>();
    public readonly saving = input.required<boolean>();
    public readonly error = input<string | null>(null);
    public readonly tourRequested = output();

    protected readonly onConsentStep = signal(false);
    protected readonly todayText = computed(() =>
        new Intl.DateTimeFormat(this.locale(), { day: 'numeric', month: 'long' }).format(this.today()),
    );

    protected next(): void {
        if (this.saving() || this.onConsentStep()) {
            return;
        }
        const form = this.startForm();
        const invalid = [form.goal, form.reproductiveState, form.trackingStartDate, form.averageCycleLength, form.averagePeriodLength].find(
            field => field().invalid(),
        );
        if (invalid !== undefined) {
            invalid().markAsTouched();
            afterNextRender(
                () => {
                    invalid().focusBoundControl();
                },
                { injector: this.injector },
            );
            return;
        }
        this.onConsentStep.set(true);
        this.secondStep().focus();
    }

    protected back(): void {
        if (!this.saving() && this.onConsentStep()) {
            this.onConsentStep.set(false);
            this.firstStep().focus();
        }
    }
}
