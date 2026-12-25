import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiPreventUnloadDirective } from 'fd-ui-kit';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';

import { UnsavedChangesBarComponent } from '../../../../components/shared/unsaved-changes-bar/unsaved-changes-bar';
import { type UnsavedChangesHandler, UnsavedChangesService } from '../../../../services/unsaved-changes.service';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import { requiredAt } from '../../../../shared/lib/required-at';
import { type DayCalorieKey, DAYS_OF_WEEK, type UpdateGoalsRequest } from '../../../../shared/models/goals.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import type { BodyTargetKey, MacroKey, MacroPresetCatalog, MacroPresetKey } from '../../lib/goals.facade';
import { createDayCalories, getGoalChanges } from '../../lib/goals-state.mapper';
import { GoalsCyclingRowComponent } from './goals-cycling-row';
import {
    applyMacroPreset,
    buildDraftRequest,
    calculateMacroPercent,
    type GoalNumberKey,
    type GoalsDraft,
    type GoalsMacroDraft,
    gramsForShare,
    isGoalsDraftValid,
    rescaleMacros,
} from './goals-editor.models';
import { GoalsNutritionCardComponent } from './goals-nutrition-card';
import { GoalsSideCardsComponent } from './goals-side-cards';

@Component({
    selector: 'fd-goals-editor',
    imports: [
        TranslatePipe,
        FdUiPreventUnloadDirective,
        UnsavedChangesBarComponent,
        GoalsNutritionCardComponent,
        GoalsSideCardsComponent,
        GoalsCyclingRowComponent,
    ],
    templateUrl: './goals-editor.html',
    styleUrl: './goals-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsEditorComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly localDay = inject(CurrentLocalDayService);
    private readonly unsavedChangesService = inject(UnsavedChangesService);
    public readonly calories = input.required<number>();
    public readonly macros = input.required<GoalsMacroDraft[]>();
    public readonly preset = input.required<MacroPresetKey>();
    public readonly presets = input.required<MacroPresetCatalog>();
    public readonly presetOptions = input.required<Array<FdUiSelectOption<MacroPresetKey>>>();
    public readonly water = input.required<number>();
    public readonly currentBody = input.required<Record<BodyTargetKey, number | null>>();
    public readonly bodyTargets = input.required<Record<BodyTargetKey, number>>();
    public readonly cyclingEnabled = input.required<boolean>();
    public readonly dayCalories = input.required<Record<DayCalorieKey, number>>();
    public readonly saving = input(false);
    public readonly saveRequest = input.required<(request: UpdateGoalsRequest) => Promise<boolean>>();
    private pendingSave: Promise<boolean> | null = null;
    protected readonly percentMode = signal(false);
    private ratioSource: GoalsDraft | null = null;

    private readonly draftOverride = signal<GoalsDraft | null>(null);
    private readonly original = computed(() => this.sourceDraft());
    protected readonly draft = computed(() => this.draftOverride() ?? this.original());
    private readonly changes = computed(() => getGoalChanges(buildDraftRequest(this.draft()), buildDraftRequest(this.original())));
    protected readonly draftValid = computed(() => isGoalsDraftValid(this.draft()));
    protected readonly dirty = computed(
        () => this.draftOverride() !== null && (!this.draftValid() || Object.keys(this.changes()).length > 0),
    );
    protected readonly today = computed(() => {
        // The dashboard uses the device's calendar day. Our schedule starts on Monday, getDay() starts on Sunday.
        const index = (this.localDay.today().getDay() + DAYS_OF_WEEK.length - 1) % DAYS_OF_WEEK.length;
        return requiredAt(DAYS_OF_WEEK, index);
    });
    protected readonly macroDrafts = computed(() => {
        const { calories, macros } = this.draft();
        return this.macros().map(macro => {
            const value = macros[macro.key];
            return { ...macro, value, percent: calculateMacroPercent(macro.key, value, calories) };
        });
    });

    public constructor() {
        const handler: UnsavedChangesHandler = {
            hasChanges: () => this.dirty(),
            save: this.persistAsync.bind(this),
            discard: () => {
                this.discard();
            },
        };
        this.unsavedChangesService.register(handler);
        this.destroyRef.onDestroy(() => {
            this.unsavedChangesService.clear(handler);
        });
    }

    protected updateCalories(value: number | null): void {
        const draft = this.withNumberEdit('calories', value);
        if (value === null) {
            this.replaceDraft(draft);
            return;
        }
        const current = { ...draft, calories: value };
        if (this.percentMode() && current.preset === 'custom') {
            // Anchor a whole sequence of keystrokes, including an intermediate empty field.
            if (this.ratioSource === null && draft.calories > 0) {
                this.ratioSource = draft;
            }
            const macros = this.ratioSource !== null ? rescaleMacros(this.ratioSource, value) : draft.macros;
            this.replaceDraft({ ...current, macros });
            return;
        }
        this.replaceDraft(applyMacroPreset(current, this.presets()[current.preset]));
    }

    protected setPercentMode(percent: boolean): void {
        this.ratioSource = null;
        this.percentMode.set(percent);
    }

    protected updateMacro({ key, value }: { key: MacroKey; value: number | null }): void {
        this.ratioSource = null;
        const draft = this.withNumberEdit(key, value);
        const grams =
            key !== 'fiber' && value !== null && value >= 0 && this.percentMode()
                ? gramsForShare(key, value / PERCENT_MULTIPLIER, draft.calories)
                : value;
        const macros = grams === null ? draft.macros : { ...draft.macros, [key]: grams };
        this.replaceDraft({ ...draft, macros, preset: key === 'fiber' ? draft.preset : 'custom' });
    }

    protected updatePreset(value: MacroPresetKey): void {
        this.ratioSource = null;
        this.replaceDraft(applyMacroPreset(this.draft(), this.presets()[value]));
    }

    protected updateWater(value: number | null): void {
        const draft = this.withNumberEdit('water', value);
        this.replaceDraft({ ...draft, water: value ?? draft.water });
    }

    protected updateBodyTarget(change: { key: BodyTargetKey; value: number | null }): void {
        const current = this.draft();
        this.updateDraft({
            bodyTargets: change.value === null ? current.bodyTargets : { ...current.bodyTargets, [change.key]: change.value },
            invalidBodyTargets: { ...current.invalidBodyTargets, [change.key]: change.value === null },
        });
    }

    protected updateCycling(enabled: boolean): void {
        const current = this.draft();
        const shouldInitializeDays = enabled && current.calories > 0 && Object.values(current.dayCalories).every(value => value === 0);
        const incompleteNumbers = new Set(current.incompleteNumbers);
        if (!enabled) {
            for (const day of DAYS_OF_WEEK) {
                incompleteNumbers.delete(day.key);
            }
        }
        this.updateDraft({
            cyclingEnabled: enabled,
            dayCalories: shouldInitializeDays ? createDayCalories(current.calories) : current.dayCalories,
            incompleteNumbers,
        });
    }

    protected updateDayCalories({ key, value }: { key: DayCalorieKey; value: number | null }): void {
        const draft = this.withNumberEdit(key, value);
        const dayCalories = value === null ? draft.dayCalories : { ...draft.dayCalories, [key]: value };
        this.replaceDraft({ ...draft, dayCalories });
    }

    protected discard(): void {
        this.ratioSource = null;
        this.draftOverride.set(null);
    }

    protected async persistAsync(): Promise<boolean> {
        if (this.pendingSave !== null) {
            return this.pendingSave;
        }
        const submittedDraft = this.draft();
        if (!this.draftValid()) {
            return false;
        }
        if (!this.dirty()) {
            return true;
        }
        this.pendingSave = this.saveRequest()(this.changes())
            .then(saved => {
                if (saved && this.draft() === submittedDraft) {
                    this.discard();
                }
                return saved && !this.dirty();
            })
            .finally(() => {
                this.pendingSave = null;
            });
        return this.pendingSave;
    }

    private updateDraft(change: Partial<GoalsDraft>): void {
        this.replaceDraft({ ...this.draft(), ...change });
    }

    private replaceDraft(draft: GoalsDraft): void {
        this.draftOverride.set(draft);
    }

    private withNumberEdit(key: GoalNumberKey, value: number | null): GoalsDraft {
        const draft = this.draft();
        const incompleteNumbers = new Set(draft.incompleteNumbers);
        if (value === null) {
            incompleteNumbers.add(key);
        } else {
            incompleteNumbers.delete(key);
        }
        return { ...draft, incompleteNumbers };
    }

    private sourceDraft(): GoalsDraft {
        const macros: Record<MacroKey, number> = {
            protein: 0,
            fats: 0,
            carbs: 0,
            fiber: 0,
        };
        for (const macro of this.macros()) {
            macros[macro.key] = macro.value;
        }

        return {
            calories: this.calories(),
            macros,
            preset: this.preset(),
            water: this.water(),
            incompleteNumbers: new Set(),
            bodyTargets: { ...this.bodyTargets() },
            invalidBodyTargets: { weight: false, waist: false },
            cyclingEnabled: this.cyclingEnabled(),
            dayCalories: { ...this.dayCalories() },
        };
    }
}
