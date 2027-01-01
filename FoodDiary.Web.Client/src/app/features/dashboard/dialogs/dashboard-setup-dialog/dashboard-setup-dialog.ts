import { afterNextRender, ChangeDetectionStrategy, Component, computed, type ElementRef, inject, Injector, viewChild } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
    FdUiButtonComponent,
    FdUiCardTitleDirective,
    FdUiDateInputComponent,
    FdUiDialogComponent,
    FdUiDialogFooterDirective,
    FdUiDialogRef,
    FdUiFormDirective,
    FdUiInputComponent,
    FdUiSelectComponent,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { type ActivityLevelOption, Gender } from '../../../../shared/models/user.data';
import { DashboardSetupFormFacade } from '../../lib/dashboard-setup-form.facade';
import { DashboardSetupSaveFacade } from '../../lib/dashboard-setup-save.facade';
import { GOALS_STEP, type SetupStep } from '../../models/dashboard-setup';
import { DashboardSetupGoalsComponent } from './dashboard-setup-goals';

const ACTIVITY_LEVELS: ActivityLevelOption[] = ['MINIMAL', 'LIGHT', 'MODERATE', 'HIGH', 'EXTREME'];
const STEPS = [
    { number: 1, key: 'DASHBOARD.GUIDE.PROFILE' },
    { number: 2, key: 'DASHBOARD.GUIDE.WEIGHT' },
    { number: 3, key: 'DASHBOARD.GUIDE.GOALS' },
] as const;

@Component({
    selector: 'fd-dashboard-setup-dialog',
    imports: [
        FdUiCardTitleDirective,
        TranslatePipe,
        FormField,
        FdUiFormDirective,
        FdUiDialogComponent,
        FdUiDialogFooterDirective,
        FdUiButtonComponent,
        FdUiInputComponent,
        FdUiDateInputComponent,
        FdUiSelectComponent,
        DashboardSetupGoalsComponent,
    ],
    templateUrl: './dashboard-setup-dialog.html',
    styleUrl: './dashboard-setup-dialog.scss',
    providers: [DashboardSetupFormFacade, DashboardSetupSaveFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSetupDialogComponent {
    private readonly ref = inject<FdUiDialogRef<DashboardSetupDialogComponent, boolean>>(FdUiDialogRef);
    private readonly injector = inject(Injector);
    private readonly translate = inject(TranslateService);
    protected readonly form = inject(DashboardSetupFormFacade);
    protected readonly save = inject(DashboardSetupSaveFacade);
    private readonly language = injectCurrentLanguage();
    private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
    protected readonly fields = this.form.fields;
    protected readonly step = this.form.step;
    protected readonly steps = computed(() =>
        STEPS.map(item => ({
            ...item,
            current: item.number === this.step(),
            done: !this.form.draft.skipped() && item.number < this.step(),
        })),
    );
    protected readonly genders = computed(() => {
        this.language();
        return Object.values(Gender).map(value => ({ value, label: this.translate.instant(`USER_MANAGE.GENDER_OPTIONS.${value}`) }));
    });
    protected readonly activities = computed(() => {
        this.language();
        return ACTIVITY_LEVELS.map(value => ({ value, label: this.translate.instant(`USER_MANAGE.ACTIVITY_LEVEL_OPTIONS.${value}`) }));
    });
    protected readonly leftKey = computed(() => (this.step() === 1 ? 'DASHBOARD.GUIDE.MANUAL' : 'DASHBOARD.GUIDE.BACK'));
    protected readonly primaryKey = computed(() => {
        if (this.form.locked()) {
            return 'ERRORS.RETRY';
        }
        return { 1: 'DASHBOARD.GUIDE.NEXT', 2: 'DASHBOARD.GUIDE.CALCULATE', 3: 'DASHBOARD.GUIDE.APPLY' }[this.step()];
    });
    protected readonly weightNote = computed(() => {
        if (this.form.unchangedWeight()) {
            return 'DASHBOARD.GUIDE.REUSE_WEIGHT';
        }
        return this.form.draft.todayEntry === null ? 'DASHBOARD.GUIDE.NEW_WEIGHT' : 'DASHBOARD.GUIDE.UPDATE_WEIGHT';
    });

    protected secondary(): void {
        if (this.step() === 1) {
            this.navigate(GOALS_STEP);
        } else {
            this.navigate(this.step() === 2 || this.form.draft.skipped() ? 1 : 2);
        }
    }

    protected async advanceAsync(event: Event): Promise<void> {
        event.preventDefault();
        if (this.save.busy() || this.fields().invalid()) {
            return;
        }
        if (this.step() !== GOALS_STEP) {
            this.navigate(this.step() === 1 ? 2 : GOALS_STEP);
            return;
        }
        const calories = this.form.calories();
        if (calories === null) {
            return;
        }
        this.form.remember();
        if (await this.save.applyAsync(this.form.draft, calories)) {
            this.ref.close(true);
        }
    }

    private navigate(step: SetupStep): void {
        this.form.goTo(step);
        afterNextRender(
            () => {
                this.heading().nativeElement.focus({ preventScroll: true });
            },
            { injector: this.injector },
        );
    }
}
