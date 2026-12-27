import { ChangeDetectionStrategy, Component, effect, inject, input, output, untracked } from '@angular/core';
import type { FieldTree } from '@angular/forms/signals';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogFooterDirective } from 'fd-ui-kit/dialog/fd-ui-dialog-footer.directive';
import { FdUiDialogShellComponent } from 'fd-ui-kit/dialog-shell/fd-ui-dialog-shell';
import { FdUiFormDirective } from 'fd-ui-kit/form/fd-ui-form.directive';
import { FdUiFormErrorComponent } from 'fd-ui-kit/form-error/fd-ui-form-error';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { DEVELOPMENT_SCREENS } from '../../../../shared/development/development-tools';
import type { CycleReproductiveState, CycleTrackingGoal } from '../../../../shared/models/cycle.data';
import { CyclePreferencesComponent } from '../../components/cycle-preferences/cycle-preferences';
import { cycleSettingsDevelopmentScreen } from '../../lib/cycle-development';
import type { CycleSettingsFormModel } from '../../lib/cycle-tracking.facade';

@Component({
    selector: 'fd-cycle-settings-dialog',
    imports: [
        FdUiDialogFooterDirective,
        FdUiDialogShellComponent,
        TranslatePipe,
        FdUiFormDirective,
        FdUiButtonComponent,
        FdUiFormErrorComponent,
        CyclePreferencesComponent,
    ],
    templateUrl: './cycle-settings-dialog.html',
    styleUrl: './cycle-settings-dialog.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CycleSettingsDialogComponent {
    private readonly developmentScreens = inject(DEVELOPMENT_SCREENS, { optional: true });
    private readonly translate = inject(TranslateService);
    public readonly settingsForm = input.required<FieldTree<CycleSettingsFormModel>>();
    public readonly goalOptions = input.required<Array<FdUiSelectOption<CycleTrackingGoal>>>();
    public readonly reproductiveStateOptions = input.required<Array<FdUiSelectOption<CycleReproductiveState>>>();
    public readonly isSaving = input.required<boolean>();
    public readonly isMutationPending = input(false);
    public readonly error = input<string | null>(null);
    public readonly factorsRequested = output();
    public readonly closed = output();

    public constructor() {
        if (this.developmentScreens !== null) {
            const screens = this.developmentScreens;
            effect(onCleanup => {
                const settings = this.settingsForm();
                const screen = untracked(() =>
                    cycleSettingsDevelopmentScreen(settings, {
                        busy: () => this.isSaving(),
                        close: () => {
                            this.close();
                        },
                        error: () => this.error(),
                        translate: key => this.translate.instant(key),
                    }),
                );
                onCleanup(screens.attach(screen));
            });
        }
    }

    protected close(): void {
        if (!this.isSaving()) {
            this.closed.emit();
        }
    }
}
