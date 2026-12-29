import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiCardComponent, FdUiCheckboxComponent, FdUiIconComponent, FdUiSelectComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../shared/i18n/inject-current-language';
import { NutritionAssistantFacade } from '../lib/nutrition-assistant.facade';
import { ANALYSIS_DAYS, type AssistantSettings } from '../models/nutrition-assistant.data';
import { AssistantConfirmComponent } from './assistant-confirm';

@Component({
    selector: 'fd-assistant-settings',
    imports: [
        FormField,
        RouterLink,
        TranslatePipe,
        FdUiButtonComponent,
        FdUiCardComponent,
        FdUiCheckboxComponent,
        FdUiIconComponent,
        FdUiSelectComponent,
        AssistantConfirmComponent,
    ],
    templateUrl: './assistant-settings.html',
    styleUrl: './assistant-settings.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AssistantSettingsComponent {
    protected readonly vm = inject(NutritionAssistantFacade);
    private readonly language = injectCurrentLanguage();
    protected readonly accepted = computed(() => this.vm.state()?.settings.accepted === true);
    protected readonly choices = linkedSignal<AssistantSettings>(() => {
        const state = this.vm.state();
        return state?.settings.accepted === true
            ? {
                  ...state.settings,
                  diaryDays: state.diaryEnabled ? state.settings.diaryDays : 0,
                  includeGoals: state.diaryEnabled && state.settings.includeGoals,
                  memoryEnabled: state.memoryEnabled && state.settings.memoryEnabled,
                  initiativeMode: state.initiativesEnabled ? state.settings.initiativeMode : 'off',
              }
            : {
                  revision: this.vm.state()?.revision ?? 0,
                  accepted: false,
                  diaryDays: 0,
                  includeGoals: false,
                  memoryEnabled: false,
                  language: this.language() === 'ru' ? 'ru' : 'en',
                  initiativeMode: 'off',
              };
    });
    protected readonly fields = form(this.choices);
    protected readonly hints = form(linkedSignal(() => ({ enabled: this.vm.replyHints() })));
    protected readonly custom = signal(false);
    protected readonly preset = computed(() => {
        const { diaryDays, includeGoals } = this.choices();
        if (this.custom() || this.accepted()) {
            return 'custom';
        }
        return diaryDays === 0 && !includeGoals ? 'chat' : 'analysis';
    });
    protected readonly canSave = computed(() => this.choices().accepted && !this.vm.busy() && this.vm.state()?.canChat === true);

    protected choose(analysis: boolean): void {
        this.custom.set(false);
        this.choices.update(current => ({ ...current, diaryDays: analysis ? ANALYSIS_DAYS : 0, includeGoals: analysis }));
    }

    protected revoke(): void {
        this.vm.save({
            ...this.choices(),
            accepted: false,
            diaryDays: 0,
            includeGoals: false,
            memoryEnabled: false,
            initiativeMode: 'off',
        });
    }
}
