import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { disabled, form, required, submit, validate } from '@angular/forms/signals';
import { firstValueFrom, Subject, takeUntil } from 'rxjs';

import { formatDateInputValue } from '../../../shared/lib/local-date.utils';
import { getRecordProperty, getStringProperty } from '../../../shared/lib/unknown-value.utils';
import {
    CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
    type CycleResponse,
    type UpsertCycleFactorPayload,
} from '../../../shared/models/cycle.data';
import { calendarDate } from '../../../shared/models/semantics/date-value';
import type { CycleFactorId } from '../../../shared/models/semantics/entity-id';
import { CyclesService } from '../api/cycles.service';
import { getCycleFactorStatus } from './cycle-factor-status.utils';
import { MAX_CYCLE_NOTES_LENGTH } from './cycle-tracking.config';
import type { CycleFactorFormModel } from './cycle-tracking.form-models';
import { getCycleNotesLength, toCycleDateKey, toOptionalCycleText } from './cycle-tracking.mapper';
import { CycleTrackingStateFacade } from './cycle-tracking-state.facade';

@Injectable()
export class CycleFactorFacade {
    private readonly cyclesService = inject(CyclesService);
    private readonly destroyRef = inject(DestroyRef);

    private readonly state = inject(CycleTrackingStateFacade);
    private readonly profileChanged = new Subject<void>();
    private readonly creatingFactor = signal(false);
    private readonly initialFactor = signal(this.emptyFactor());
    public readonly factorModel = signal(this.initialFactor());
    public readonly hasUnsavedFactorChanges = computed(() => {
        const original = this.initialFactor();
        const draft = this.factorModel();
        return (
            draft.type !== original.type ||
            draft.startDate !== original.startDate ||
            (draft.endDate ?? '') !== (original.endDate ?? '') ||
            toOptionalCycleText(draft.notes) !== toOptionalCycleText(original.notes)
        );
    });
    public readonly isFactorEditorVisible = computed(
        () =>
            this.state.factors().length === 0 ||
            this.creatingFactor() ||
            this.state.editingFactorId() !== null ||
            this.hasUnsavedFactorChanges(),
    );

    public readonly factorForm = form(this.factorModel, path => {
        disabled(path, { when: () => this.state.isSavingFactor() });
        required(path.type);
        required(path.startDate);
        validate(path.notes, context => {
            // Match the trimmed payload and the server's Unicode whitespace trimming.
            return getCycleNotesLength(context.value()) > MAX_CYCLE_NOTES_LENGTH ? { kind: 'notesTooLong' } : undefined;
        });
        validate(path.endDate, context => {
            const start = context.valueOf(path.startDate);
            const end = context.value();
            if (end === null || start.length === 0 || end.length === 0) {
                return;
            }
            return toCycleDateKey(end) < toCycleDateKey(start) ? { kind: 'dateOrder' } : undefined;
        });
    });

    public async submitFactorAsync(): Promise<boolean> {
        return submit(this.factorForm, async () => this.saveFactorAsync(this.factorModel()));
    }

    private async saveFactorAsync(draft: CycleFactorFormModel): Promise<void> {
        const currentCycle = this.state.cycle();
        if (currentCycle === null || currentCycle.id.length === 0 || this.state.isProfileMutationPending()) {
            return;
        }

        const payload = this.buildFactorPayload(draft);
        this.state.factorError.set(null);
        this.state.isSavingFactor.set(true);
        try {
            const cycle = await firstValueFrom(
                this.cyclesService
                    .upsertFactor(currentCycle.id, payload)
                    .pipe(takeUntil(this.profileChanged), takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (!this.isCurrentProfile(cycle)) {
                return;
            }
            this.state.acceptProfileWrite(cycle);
            this.resetFactorForm();
            this.state.refreshNutritionSummary();
        } catch (error: unknown) {
            if (!this.isCurrentProfile(currentCycle)) {
                return;
            }
            this.state.factorError.set(
                getStringProperty(getRecordProperty(error, 'error'), 'error') === 'Cycle.FactorIdentityConflict'
                    ? 'CYCLE_TRACKING.FACTOR_IDENTITY_CONFLICT'
                    : 'CYCLE_TRACKING.SAVE_FACTOR_FAILED',
            );
        } finally {
            this.state.isSavingFactor.set(false);
        }
    }

    private buildFactorPayload(formValue: CycleFactorFormModel): UpsertCycleFactorPayload {
        const notes = toOptionalCycleText(formValue.notes);
        const factorId = this.state.editingFactorId();
        return {
            ...(factorId === null ? {} : { factorId }),
            type: formValue.type,
            startDate: calendarDate(toCycleDateKey(formValue.startDate)),
            endDate: formValue.endDate === null || formValue.endDate.length === 0 ? null : calendarDate(toCycleDateKey(formValue.endDate)),
            notes,
            clearNotes: factorId !== null && notes === undefined,
        };
    }

    public addFactor(): void {
        if (this.state.isProfileMutationPending()) {
            return;
        }
        this.cancelFactorEdit();
        this.creatingFactor.set(true);
    }

    public editFactor(factorId: CycleFactorId): void {
        if (this.state.isSavingFactor()) {
            return;
        }
        const factor = this.state.factors().find(item => item.id === factorId);
        if (factor === undefined) {
            return;
        }

        this.state.factorError.set(null);
        this.resetFactorForm(
            {
                type: factor.type,
                startDate: calendarDate(toCycleDateKey(factor.startDate)),
                endDate: factor.endDate === null || factor.endDate === undefined ? null : calendarDate(toCycleDateKey(factor.endDate)),
                notes: factor.notes ?? null,
            },
            factorId,
        );
    }

    public cancelFactorEdit(): void {
        if (this.state.isSavingFactor()) {
            return;
        }
        this.state.factorError.set(null);
        this.resetFactorForm();
    }

    public clearAfterProfileChange(): void {
        this.profileChanged.next();
        this.state.factorError.set(null);
        this.resetFactorForm();
    }

    private isCurrentProfile(profile: CycleResponse | null): profile is CycleResponse {
        return profile !== null && profile.id === this.state.cycle()?.id;
    }

    private emptyFactor(): CycleFactorFormModel {
        return {
            type: CYCLE_FACTOR_TYPE_HORMONAL_CONTRACEPTION,
            startDate: formatDateInputValue(this.state.today()),
            endDate: null,
            notes: null,
        };
    }

    private resetFactorForm(model = this.emptyFactor(), factorId: CycleFactorId | null = null): void {
        this.creatingFactor.set(false);
        this.state.editingFactorId.set(factorId);
        this.initialFactor.set(model);
        this.factorForm().reset(model);
    }

    public endFactorToday(factorId: CycleFactorId): void {
        void this.endFactorTodayAsync(factorId);
    }

    public async endFactorTodayAsync(factorId: CycleFactorId): Promise<void> {
        const currentCycle = this.state.cycle();
        const factor = this.state.factors().find(item => item.id === factorId);
        const today = formatDateInputValue(this.state.today());
        if (
            currentCycle === null ||
            factor === undefined ||
            this.state.isProfileMutationPending() ||
            !getCycleFactorStatus(factor, today).canEndToday
        ) {
            return;
        }

        this.state.factorError.set(null);
        this.state.isSavingFactor.set(true);
        try {
            const cycle = await firstValueFrom(
                this.cyclesService
                    .upsertFactor(currentCycle.id, {
                        factorId: factor.id,
                        type: factor.type,
                        startDate: calendarDate(toCycleDateKey(factor.startDate)),
                        endDate: calendarDate(today),
                        notes: factor.notes ?? undefined,
                        clearNotes: false,
                    })
                    .pipe(takeUntil(this.profileChanged), takeUntilDestroyed(this.destroyRef)),
                { defaultValue: null },
            );
            if (!this.isCurrentProfile(cycle)) {
                return;
            }
            this.state.acceptProfileWrite(cycle);
            if (this.state.editingFactorId() === factorId) {
                this.resetFactorForm();
            }
            this.state.refreshNutritionSummary();
        } catch {
            if (this.isCurrentProfile(currentCycle)) {
                this.state.factorError.set('CYCLE_TRACKING.END_FACTOR_FAILED');
            }
        } finally {
            this.state.isSavingFactor.set(false);
        }
    }
}
