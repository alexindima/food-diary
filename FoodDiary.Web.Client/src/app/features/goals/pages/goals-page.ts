import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdTourService } from 'fd-tour';
import { FdUiCardComponent, FdUiCardContentDirective, fdUiCardLoading, FdUiCardSkeletonDirective, FdUiHintDirective } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { ErrorStateComponent } from '../../../components/shared/error-state/error-state';
import { PageBodyComponent } from '../../../components/shared/page-body/page-body';
import { PageHeaderComponent } from '../../../components/shared/page-header/page-header';
import { PageSkeletonComponent } from '../../../components/shared/page-skeleton/page-skeleton';
import { PERCENT_MULTIPLIER } from '../../../shared/lib/nutrition.constants';
import { LocalizedTourDefinitionService } from '../../../shared/tours/localized-tour-definition.service';
import { FdPageContainerDirective } from '../../../shared/ui/layout/page-container.directive';
import { GoalsFacade, type MacroKey, type MacroPresetKey } from '../lib/goals.facade';
import { GoalsEditorComponent } from './goals-editor/goals-editor';
import { calculateMacroPercent } from './goals-editor/goals-editor.models';
import { GoalsSkeletonComponent } from './goals-editor/goals-skeleton';
import { GOALS_TOUR } from './goals-page-lib/goals-tour';

@Component({
    selector: 'fd-goals-page',
    imports: [
        TranslatePipe,
        FdUiCardComponent,
        FdUiCardContentDirective,
        FdUiCardSkeletonDirective,
        FdUiHintDirective,
        FdUiButtonComponent,
        PageHeaderComponent,
        PageBodyComponent,
        FdPageContainerDirective,
        ErrorStateComponent,
        PageSkeletonComponent,
        GoalsSkeletonComponent,
        GoalsEditorComponent,
    ],
    templateUrl: './goals-page.html',
    styleUrl: './goals-page.scss',
    providers: [GoalsFacade],
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsPageComponent {
    private readonly translateService = inject(TranslateService);
    private readonly tourService = inject(FdTourService);
    private readonly localizedTour = inject(LocalizedTourDefinitionService);
    private readonly facade = inject(GoalsFacade);
    protected readonly scaleMacrosWithCalories = this.facade.scaleMacrosWithCalories;
    protected readonly currentBody = this.facade.currentBody;

    protected readonly calorieTarget = this.facade.calorieTarget;
    protected readonly hasLoadedGoals = this.facade.hasLoadedGoals;
    protected readonly cardLoading = computed(() => fdUiCardLoading(this.facade.isLoadingGoals(), this.hasLoadedGoals()));
    protected readonly isSavingGoals = this.facade.isSavingGoals;
    protected readonly hasLoadError = this.facade.hasLoadError;
    protected readonly macroPresets = this.facade.macroPresets;
    protected readonly waterValue = this.facade.waterValue;
    protected readonly calorieCyclingEnabled = this.facade.calorieCyclingEnabled;
    protected readonly dayCalories = this.facade.dayCalories;
    protected readonly hasSavedWeek = this.facade.hasSavedWeek;
    protected readonly bodyTargetDraftValues = this.facade.bodyTargetValues;
    protected readonly macroPresetOptions = computed<Array<FdUiSelectOption<MacroPresetKey>>>(() => {
        this.translateService.currentLang();
        return Object.values(this.macroPresets).map(preset => ({
            value: preset.key,
            label: this.translateService.instant(preset.labelKey),
            shortLabel:
                preset.percent === undefined
                    ? undefined
                    : [preset.percent.protein, preset.percent.fats, preset.percent.carbs]
                          .map(share => Math.round(share * PERCENT_MULTIPLIER))
                          .join(' / '),
        }));
    });

    public constructor() {
        this.facade.initialize();
    }

    protected reload(): void {
        this.facade.reload();
    }

    protected startGoalsTour(force = true): void {
        this.tourService.start(this.localizedTour.build(GOALS_TOUR), { force });
    }

    protected readonly allMacroViewStates = computed(() =>
        this.facade.macroStates().map(macro => {
            const accents: Record<MacroKey, string> = {
                protein: 'var(--fd-color-nutrition-proteins)',
                fats: 'var(--fd-color-orange-500)',
                carbs: 'var(--fd-color-nutrition-carbs)',
                fiber: 'var(--fd-color-rose-500)',
            };
            const icons: Record<MacroKey, string> = {
                protein: 'fitness_center',
                fats: 'water_drop',
                carbs: 'grass',
                fiber: 'spa',
            };
            const percent = calculateMacroPercent(macro.key, macro.value, this.calorieTarget());

            return { ...macro, accent: accents[macro.key], icon: icons[macro.key], percent };
        }),
    );

    protected readonly saveGoalsAsync = this.facade.saveAsync.bind(this.facade);
}
