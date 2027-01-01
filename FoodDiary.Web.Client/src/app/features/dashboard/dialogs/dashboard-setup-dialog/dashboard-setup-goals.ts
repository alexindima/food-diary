import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { FormField } from '@angular/forms/signals';
import { TranslatePipe } from '@ngx-translate/core';
import {
    FdUiCardTitleDirective,
    FdUiIconComponent,
    FdUiInputComponent,
    FdUiSegmentedToggleComponent,
    type FdUiSegmentedToggleOption,
} from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { CLASSIC_MACRO_SHARES } from '../../../../shared/lib/macro-goals';
import { DashboardSetupFormFacade } from '../../lib/dashboard-setup-form.facade';
import type { SetupMode } from '../../models/dashboard-setup';

@Component({
    selector: 'fd-dashboard-setup-goals',
    imports: [
        FdUiCardTitleDirective,
        FormField,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiSegmentedToggleComponent,
        FdUiInputComponent,
        FdUiIconComponent,
    ],
    templateUrl: './dashboard-setup-goals.html',
    styleUrl: './dashboard-setup-goals.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardSetupGoalsComponent {
    protected readonly form = inject(DashboardSetupFormFacade);
    protected readonly language = injectCurrentLanguage();
    protected readonly modes: Array<FdUiSegmentedToggleOption<SetupMode>> = [
        { value: 'estimate', labelKey: 'DASHBOARD.GUIDE.ESTIMATE' },
        { value: 'custom', labelKey: 'DASHBOARD.GUIDE.CUSTOM' },
    ];
    protected readonly canChoose = computed(() => this.form.estimate() !== null && !this.form.locked());
    protected readonly manual = computed(() => this.form.mode() === 'custom');
    protected readonly explanation = computed(() => {
        if (this.form.locked()) {
            return 'DASHBOARD.GUIDE.RETRY_HINT';
        }
        if (this.form.draft.skipped()) {
            return 'DASHBOARD.GUIDE.MANUAL_HINT';
        }
        return this.form.estimate() === null ? 'DASHBOARD.GUIDE.NO_CALC' : null;
    });
    protected readonly rows = computed(() => {
        const values = this.form.macros();
        return [
            { key: 'GOALS_PAGE.MACROS.PROTEIN', icon: 'fitness_center', color: 'proteins', grams: values?.proteins },
            { key: 'GOALS_PAGE.MACROS.FATS', icon: 'local_fire_department', color: 'fats', grams: values?.fats },
            { key: 'GOALS_PAGE.MACROS.CARBS', icon: 'grass', color: 'carbs', grams: values?.carbs },
        ];
    });
    protected readonly proteinEnd = CLASSIC_MACRO_SHARES.protein;
    protected readonly fatEnd = this.proteinEnd + CLASSIC_MACRO_SHARES.fats;
}
