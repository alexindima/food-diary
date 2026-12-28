import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, input, linkedSignal, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { FdUiPreventUnloadDirective } from 'fd-ui-kit';
import type { FdUiSelectOption } from 'fd-ui-kit/select/fd-ui-select';
import { type FdUiToastRef, FdUiToastService } from 'fd-ui-kit/toast/fd-ui-toast.service';

import { type UnsavedChangesHandler, UnsavedChangesService } from '../../../../services/unsaved-changes.service';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { gramsForShare } from '../../../../shared/lib/macro-goals';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import { requiredAt } from '../../../../shared/lib/required-at';
import { type DayCalorieKey, DAYS_OF_WEEK, type UpdateGoalsRequest } from '../../../../shared/models/goals.data';
import { CurrentLocalDayService } from '../../../../shared/platform/current-local-day.service';
import { GoalPresetPreference } from '../../lib/goal-preset-preference';
import type { BodyTargetKey, MacroKey, MacroPresetCatalog, MacroPresetKey } from '../../lib/goals.facade';
import { createDayCalories } from '../../lib/goals-state.mapper';
import { GoalsAutosave } from './goals-autosave';
import { GoalsCyclingRowComponent } from './goals-cycling-row';
import {
    applyMacroPreset,
    calculateMacroPercent,
    changeWeek,
    type GoalNumberKey,
    type GoalsDraft,
    type GoalsMacroDraft,
    isGoalNumberValid,
    macroEnergy,
    macrosForDay,
    rescaleMacros,
} from './goals-editor.models';
import { GoalsNutritionCardComponent } from './goals-nutrition-card';
import { recalculateGoals, type RecalculationCommand } from './goals-recalculation';
import { GoalsSideCardsComponent } from './goals-side-cards';

const MONDAY_EPOCH_YEAR = 2024;
const SAVE_FEEDBACK_DELAY_MS = 500;
const SAVED_TOAST_DURATION_MS = 2000;

@Component({
    selector: 'fd-goals-editor',
    imports: [FdUiPreventUnloadDirective, GoalsNutritionCardComponent, GoalsSideCardsComponent, GoalsCyclingRowComponent],
    templateUrl: './goals-editor.html',
    styleUrl: './goals-editor.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(keydown.escape)': 'cancelNumberEdit($event)',
        '(focusin)': 'numberFocus($event, true)',
        '(focusout)': 'numberFocus($event, false)',
    },
})
export class GoalsEditorComponent {
    private readonly destroyRef = inject(DestroyRef);
    private readonly localDay = inject(CurrentLocalDayService);
    private readonly unsavedChangesService = inject(UnsavedChangesService);
    private readonly toast = inject(FdUiToastService);
    private readonly translate = inject(TranslateService);
    private readonly language = injectCurrentLanguage();
    public readonly scaleMacros = input(false);
    public readonly hasSavedWeek = input(false);
    public readonly calories = input.required<number>();
    public readonly macros = input.required<GoalsMacroDraft[]>();
    private readonly presetPreference = new GoalPresetPreference();
    public readonly presets = input.required<MacroPresetCatalog>();
    public readonly presetOptions = input.required<Array<FdUiSelectOption<MacroPresetKey>>>();
    public readonly water = input.required<number>();
    public readonly currentBody = input.required<Record<BodyTargetKey, number | null>>();
    public readonly bodyTargets = input.required<Record<BodyTargetKey, number>>();
    public readonly cyclingEnabled = input.required<boolean>();
    public readonly dayCalories = input.required<Record<DayCalorieKey, number>>();
    public readonly saving = input(false);
    public readonly saveRequest = input.required<(request: UpdateGoalsRequest, retry: () => void) => Promise<boolean>>();
    private undoToast?: FdUiToastRef;
    private savedToast?: FdUiToastRef;
    private savedTimer?: ReturnType<typeof setTimeout>;
    private pendingWeek?: { before: GoalsDraft['dayCalories']; after: GoalsDraft['dayCalories']; messageKey: string };
    private readonly nutrition = viewChild.required(GoalsNutritionCardComponent);
    protected readonly undoNutrition = signal<Pick<GoalsDraft, 'calories' | 'macros' | 'preset'> | null>(null);
    private scalingChoice?: boolean;
    protected readonly percentMode = signal(false);
    private inputStart: GoalsDraft | null = null;
    private ratioSource: GoalsDraft | null = null;

    private readonly autosave = new GoalsAutosave(
        () => this.sourceDraft(),
        this.saveWithFeedbackAsync.bind(this),
        (confirmed, previous) => {
            if (confirmed.preset !== previous.preset) {
                this.presetPreference.write(confirmed.preset);
            }
            this.confirmWeekChange(confirmed);
        },
    );
    protected readonly draft = this.autosave.draft;
    protected readonly dirty = this.autosave.dirty;
    protected readonly today = computed(() => {
        // The dashboard uses the device's calendar day. Our schedule starts on Monday, getDay() starts on Sunday.
        const index = (this.localDay.today().getDay() + DAYS_OF_WEEK.length - 1) % DAYS_OF_WEEK.length;
        return requiredAt(DAYS_OF_WEEK, index);
    });
    protected readonly selectedKey = linkedSignal(() => this.today().key);
    protected readonly editingBase = signal(false);
    protected readonly canScale = computed(() => {
        const draft = this.draft();
        const energy = macroEnergy(draft.macros);
        return (
            Number.isFinite(energy) &&
            energy > 0 &&
            (['protein', 'fats', 'carbs'] as const).every(key => !draft.incompleteNumbers.has(key) && isGoalNumberValid(draft.macros[key]))
        );
    });
    protected readonly invalidBase = computed(
        () => this.draft().incompleteNumbers.has('calories') || !isGoalNumberValid(this.draft().calories),
    );
    private readonly activeDay = computed(() =>
        this.draft().cyclingEnabled && !this.editingBase() && !this.invalidBase() ? this.selectedKey() : null,
    );
    protected readonly dayName = computed(() => {
        const key = this.activeDay();
        if (key === null) {
            return null;
        }
        const index = DAYS_OF_WEEK.findIndex(day => day.key === key);
        const name = new Intl.DateTimeFormat(this.language(), { weekday: 'long', timeZone: 'UTC' }).format(
            Date.UTC(MONDAY_EPOCH_YEAR, 0, 1 + index),
        );
        return name.charAt(0).toLocaleUpperCase(this.language()) + name.slice(1);
    });
    protected readonly displayCalories = computed(() => {
        const day = this.activeDay();
        return day === null ? this.draft().calories : this.draft().dayCalories[day];
    });
    protected readonly displayIncomplete = computed(() => {
        const day = this.activeDay();
        const keys = new Set(this.draft().incompleteNumbers);
        if (day !== null) {
            keys.delete('calories');
            if (keys.has(day)) {
                keys.add('calories');
            }
        }
        return keys;
    });
    // The week keeps previewing its selected day while the ring edits the base.
    protected readonly selectedDayMacros = computed(() => this.macrosFor(this.selectedKey()));
    protected readonly macroDrafts = computed(() => (this.activeDay() === null ? this.macrosFor(null) : this.selectedDayMacros()));

    public constructor() {
        const handler: UnsavedChangesHandler = {
            hasChanges: () => this.dirty(),
            pendingAutosave: this.autosave.pendingAutosaveAsync.bind(this.autosave),
            save: this.autosave.flushAsync.bind(this.autosave),
            discard: () => {
                this.discard();
            },
        };
        this.unsavedChangesService.register(handler);
        this.destroyRef.onDestroy(() => {
            this.clearSavedFeedback();
            this.undoToast?.dismiss();
            this.unsavedChangesService.clear(handler);
        });
    }

    private macrosFor(day: DayCalorieKey | null): GoalsMacroDraft[] {
        const draft = this.draft();
        const calories = day === null ? draft.calories : draft.dayCalories[day];
        const macros = macrosForDay(draft, day);
        return this.macros().map(macro => {
            const value = macros[macro.key];
            return { ...macro, value, percent: calculateMacroPercent(macro.key, value, calories) };
        });
    }

    protected numberFocus(event: FocusEvent, focused: boolean): void {
        if (event.target instanceof HTMLInputElement && event.target.type === 'number') {
            if (focused) {
                this.inputStart = this.draft();
                this.autosave.beginInput();
            } else {
                this.restoreEmptyBase(event.target);
                this.ratioSource = null;
                this.inputStart = null;
                this.autosave.endInput();
            }
        }
    }

    private restoreEmptyBase(field: HTMLInputElement): void {
        if (field.id !== 'goals-editor-calories' || this.activeDay() !== null || field.value !== '' || field.validity.badInput) {
            return;
        }
        const original = this.inputStart ?? this.draft();
        const incompleteNumbers = new Set(original.incompleteNumbers);
        incompleteNumbers.delete('calories');
        this.autosave.update({ ...original, incompleteNumbers });
    }

    protected cancelNumberEdit(event: Event): void {
        if (event.target instanceof HTMLInputElement && event.target.type === 'number' && this.inputStart !== null) {
            event.preventDefault();
            // Reversing the displayed percentage can lose precision. Restore the exact grams and preset.
            this.autosave.update(this.inputStart);
            event.target.blur();
        }
    }

    protected toggleBase(fromWeek = false): void {
        this.ratioSource = null;
        this.editingBase.update(active => !active);
        if (fromWeek) {
            this.nutrition().heading().nativeElement.focus();
        }
    }

    protected recalculate(action: RecalculationCommand): void {
        const draft = this.draft();
        this.ratioSource = null;
        if (action === 'day') {
            const day = this.activeDay();
            if (day !== null && !draft.scaleMacros) {
                const value = Math.round(macroEnergy(draft.macros));
                this.applyWeekChange(
                    draft,
                    { ...draft, weekUnconfigured: false, dayCalories: { ...draft.dayCalories, [day]: value } },
                    'GOALS_PAGE.BALANCE.DAY_UPDATED',
                );
            }
            return;
        }
        if (action === 'undo') {
            const previous = this.undoNutrition();
            if (previous !== null) {
                this.undoNutrition.set(null);
                this.autosave.update({ ...draft, ...previous }, true);
            }
            return;
        }
        const next = recalculateGoals(draft, action);
        if (next !== null) {
            const { calories, macros, preset } = draft;
            this.undoNutrition.set({ calories, macros, preset });
            this.autosave.update(next, true);
        }
    }

    protected updateCalories(value: number | null): void {
        this.undoNutrition.set(null);
        const day = this.activeDay();
        if (day !== null) {
            this.updateDayCalories({ key: day, value });
            return;
        }
        const draft = this.withNumberEdit('calories', value);
        if (value === null) {
            this.autosave.update(draft);
            return;
        }
        const current = this.withBaseCalories(draft, value);
        if (this.percentMode() && current.preset === 'custom') {
            // Anchor a whole sequence of keystrokes, including an intermediate empty field.
            if (this.ratioSource === null && draft.calories > 0) {
                this.ratioSource = draft;
            }
            const macros = this.ratioSource !== null ? rescaleMacros(this.ratioSource, value) : draft.macros;
            this.autosave.update({ ...current, macros });
            return;
        }
        this.autosave.update(applyMacroPreset(current, this.presets()[current.preset]));
    }

    private withBaseCalories(draft: GoalsDraft, calories: number): GoalsDraft {
        // A first entry can span several keystrokes. Keep seeding until this edit finishes.
        const original = this.inputStart ?? draft;
        if (original.cyclingEnabled && original.weekUnconfigured && calories >= 0) {
            return { ...draft, calories, dayCalories: createDayCalories(calories), weekUnconfigured: calories === 0 };
        }
        return { ...draft, calories };
    }

    protected setPercentMode(percent: boolean): void {
        this.ratioSource = null;
        this.percentMode.set(percent);
    }

    protected updateMacro({ key, value }: { key: MacroKey; value: number | null }): void {
        this.undoNutrition.set(null);
        this.ratioSource = null;
        const draft = this.withNumberEdit(key, value);
        const grams =
            key !== 'fiber' && value !== null && value >= 0 && this.percentMode()
                ? gramsForShare(key, value / PERCENT_MULTIPLIER, this.displayCalories())
                : value;
        const macros = grams === null ? draft.macros : { ...draft.macros, [key]: grams };
        this.autosave.update({ ...draft, macros, preset: key === 'fiber' ? draft.preset : 'custom' });
    }

    protected updatePreset(value: MacroPresetKey): void {
        this.undoNutrition.set(null);
        this.ratioSource = null;
        const draft = this.draft();
        const preset = applyMacroPreset({ ...draft, calories: this.displayCalories() }, this.presets()[value]);
        this.autosave.update({ ...preset, calories: draft.calories }, true);
    }

    protected updateWater(value: number | null): void {
        const draft = this.withNumberEdit('water', value);
        this.autosave.update({ ...draft, water: value ?? draft.water }, true);
    }

    protected updateBodyTarget(change: { key: BodyTargetKey; value: number | null }): void {
        const current = this.draft();
        this.autosave.update({
            ...current,
            bodyTargets: change.value === null ? current.bodyTargets : { ...current.bodyTargets, [change.key]: change.value },
            invalidBodyTargets: { ...current.invalidBodyTargets, [change.key]: change.value === null },
        });
    }

    protected updateScaling(enabled: boolean): void {
        this.scalingChoice = enabled;
        this.autosave.update({ ...this.draft(), scaleMacros: enabled }, true);
    }

    protected updateCycling(enabled: boolean): void {
        this.editingBase.set(false);
        this.undoNutrition.set(null);
        this.undoToast?.dismiss();
        const current = this.draft();
        const scaleMacros = enabled ? this.scalingOnEnable(current) : current.scaleMacros;
        const initializeDays = enabled && current.weekUnconfigured && current.calories > 0;
        this.pendingWeek = undefined;
        const incompleteNumbers = new Set(current.incompleteNumbers);
        if (!enabled) {
            for (const day of DAYS_OF_WEEK) {
                incompleteNumbers.delete(day.key);
            }
        }
        this.autosave.update(
            {
                ...current,
                cyclingEnabled: enabled,
                scaleMacros,
                weekUnconfigured: current.weekUnconfigured && !initializeDays,
                dayCalories: initializeDays ? createDayCalories(current.calories) : current.dayCalories,
                incompleteNumbers,
            },
            true,
        );
    }

    private scalingOnEnable(current: GoalsDraft): boolean {
        // Persisted day values survive disabling a plan, including an explicitly zero week.
        const saved = this.hasSavedWeek() || this.cyclingEnabled();
        return this.canScale() && (saved ? current.scaleMacros : (this.scalingChoice ?? true));
    }

    protected updateDayCalories({ key, value }: { key: DayCalorieKey; value: number | null }): void {
        this.editingBase.set(false);
        const draft = this.withNumberEdit(key, value);
        const dayCalories = value === null ? draft.dayCalories : { ...draft.dayCalories, [key]: value };
        this.pendingWeek = undefined;
        this.undoToast?.dismiss();
        this.autosave.update({ ...draft, dayCalories, weekUnconfigured: draft.weekUnconfigured && value === null });
    }

    protected changeDays(action: 'copy' | 'reset'): void {
        this.editingBase.set(false);
        const previous = this.draft();
        if (action === 'reset' && this.invalidBase()) {
            return;
        }
        const next = changeWeek(previous, this.selectedKey(), action);
        this.applyWeekChange(previous, next, action === 'reset' ? 'GOALS_PAGE.WEEK.RESET_DONE' : 'GOALS_PAGE.WEEK.COPIED');
    }

    private applyWeekChange(previous: GoalsDraft, next: GoalsDraft, messageKey: string): void {
        if (DAYS_OF_WEEK.every(({ key }) => previous.dayCalories[key] === next.dayCalories[key] && !previous.incompleteNumbers.has(key))) {
            return;
        }
        this.undoToast?.dismiss();
        this.pendingWeek = { before: previous.dayCalories, after: next.dayCalories, messageKey };
        this.autosave.update(next, true);
    }

    private async saveWithFeedbackAsync(request: UpdateGoalsRequest, retry: () => void): Promise<boolean> {
        clearTimeout(this.savedTimer);
        const saved = await this.saveRequest()(request, retry);
        if (!saved || this.destroyRef.destroyed) {
            this.clearSavedFeedback();
            return saved;
        }

        // Wait for queued writes and skip partial saves while another field is still invalid.
        this.savedTimer = setTimeout(() => {
            if (!this.dirty()) {
                this.savedToast = this.toast.success(this.translate.instant('GOALS_PAGE.STATUS_SAVED'), {
                    key: 'goals-saved',
                    duration: SAVED_TOAST_DURATION_MS,
                });
            }
        }, SAVE_FEEDBACK_DELAY_MS);
        return true;
    }

    private clearSavedFeedback(): void {
        clearTimeout(this.savedTimer);
        this.savedToast?.dismiss();
        this.savedToast = undefined;
    }

    private confirmWeekChange(confirmed: GoalsDraft): void {
        const change = this.pendingWeek;
        if (change?.after !== confirmed.dayCalories || this.destroyRef.destroyed) {
            return;
        }
        this.pendingWeek = undefined;
        this.clearSavedFeedback();
        const ref = this.toast.success(this.translate.instant(change.messageKey), {
            action: this.translate.instant('GOALS_PAGE.WEEK.UNDO'),
        });
        this.undoToast = ref;
        ref.onAction()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (this.draft().dayCalories === change.after) {
                    this.autosave.update({ ...this.draft(), dayCalories: change.before }, true);
                }
            });
    }

    protected discard(): void {
        this.undoNutrition.set(null);
        this.scalingChoice = undefined;
        this.pendingWeek = undefined;
        this.ratioSource = null;
        this.clearSavedFeedback();
        this.undoToast?.dismiss();
        this.autosave.discard();
    }

    private withNumberEdit(key: GoalNumberKey, value: number | null): GoalsDraft {
        const draft = value === null && this.inputStart !== null ? this.inputStart : this.draft();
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

        const draft: GoalsDraft = {
            calories: this.calories(),
            macros,
            preset: 'custom',
            water: this.water(),
            incompleteNumbers: new Set(),
            bodyTargets: { ...this.bodyTargets() },
            invalidBodyTargets: { weight: false, waist: false },
            cyclingEnabled: this.cyclingEnabled(),
            scaleMacros: this.scaleMacros(),
            weekUnconfigured: !this.hasSavedWeek() && Object.values(this.dayCalories()).every(value => value === 0),
            dayCalories: { ...this.dayCalories() },
        };
        const preset = this.presets()[this.presetPreference.read()];
        if (preset.percent !== undefined && this.matchesPreset(draft, preset.key)) {
            draft.preset = preset.key;
        }
        return draft;
    }

    private matchesPreset(draft: GoalsDraft, key: MacroPresetKey): boolean {
        // A preset may have been applied to a fixed day before the scaling toggle changed.
        const targets = [draft.calories, ...Object.values(draft.dayCalories).filter(value => value > 0)];
        return targets.some(calories => {
            const expected = applyMacroPreset({ ...draft, calories }, this.presets()[key]).macros;
            return (['protein', 'fats', 'carbs'] as const).every(macro => expected[macro] === draft.macros[macro]);
        });
    }
}
