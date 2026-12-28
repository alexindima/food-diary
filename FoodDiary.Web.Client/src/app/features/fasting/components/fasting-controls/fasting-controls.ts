import { NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    input,
    signal,
    type TemplateRef,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import type { FdUiSegmentedToggleOption } from 'fd-ui-kit';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';
import { map, type Observable } from 'rxjs';

import { LocalizationService } from '../../../../shared/i18n/localization.service';
import {
    EXTEND_DAY_AND_HALF_HOURS,
    EXTEND_DAY_HOURS,
    MIN_FASTING_HOURS,
    REDUCE_LONG_HOURS,
    REDUCE_SHORT_HOURS,
} from '../../../../shared/lib/fasting.constants';
import { parseIntegerInput } from '../../../../shared/lib/number.utils';
import { HOURS_PER_DAY } from '../../../../shared/lib/time.constants';
import {
    CYCLIC_PRESETS,
    type CyclicPresetSelection,
    FASTING_PROTOCOL_CATALOG,
    FASTING_PROTOCOLS,
    type FastingMode,
    type FastingProtocol,
    type FastingProtocolOption,
    type FastingSession,
} from '../../../../shared/models/fasting.data';
import { FastingFacade } from '../../lib/fasting.facade';
import { cycleAdvance } from '../../lib/fasting-cycle-action';
import { FASTING_HARD_STOP_THRESHOLD_HOURS, FASTING_WARNING_THRESHOLD_HOURS } from '../../lib/fasting-page.constants';
import { type FastingConfirmationKeys, fastingEndKeys } from '../../lib/fasting-session-state';
import { type IntermittentFastingProtocol, isIntermittentFastingProtocol } from '../../models/fasting-start-intent';
import {
    FastingEndConfirmDialogComponent,
    type FastingEndConfirmDialogData,
    type FastingEndConfirmDialogResult,
} from '../fasting-end-confirm-dialog/fasting-end-confirm-dialog';
import {
    FastingSafetyDialogComponent,
    type FastingSafetyDialogData,
    type FastingSafetyDialogResult,
} from '../fasting-safety-dialog/fasting-safety-dialog';
import { FastingActiveBasicControlsComponent } from './active-basic/fasting-active-basic-controls';
import { FastingActiveExtendedControlsComponent } from './active-extended/fasting-active-extended-controls';
import { FastingSetupControlsComponent } from './setup/fasting-setup-controls';

const CYCLIC_PRESET_SEPARATOR = ':';

@Component({
    selector: 'fd-fasting-controls',
    imports: [
        NgTemplateOutlet,
        TranslatePipe,
        FdUiButtonComponent,
        FastingSetupControlsComponent,
        FastingActiveExtendedControlsComponent,
        FastingActiveBasicControlsComponent,
    ],
    templateUrl: './fasting-controls.html',
    styleUrl: './fasting-controls.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.fasting-controls-host--setup]': '!isActive()',
        '[class.fasting-controls-host--page-summary]': 'isActive()',
        '[class.fasting-controls-host--dialog]': "presentation() === 'dialog'",
    },
})
export class FastingControlsComponent {
    private readonly facade = inject(FastingFacade);
    private readonly translateService = inject(TranslateService);
    private readonly dialogService = inject(FdUiDialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly localizationService = inject(LocalizationService);
    private readonly currentLanguage = toSignal(
        this.translateService.onLangChange.pipe(map(() => this.localizationService.getCurrentLanguage())),
        {
            initialValue: this.localizationService.getCurrentLanguage(),
        },
    );

    public readonly presentation = input<'default' | 'dialog'>('default');
    public readonly showSetupStartAction = input(true);
    public readonly endActionTemplate = viewChild<TemplateRef<unknown>>('endAction');

    protected readonly isActive = this.facade.isActive;
    protected readonly currentSession = this.facade.currentSession;
    protected readonly timeZone = this.facade.timeZone;
    protected readonly selectedMode = this.facade.selectedMode;
    protected readonly selectedProtocol = this.facade.selectedProtocol;
    protected readonly customHours = this.facade.customHours;
    protected readonly customIntermittentFastHours = this.facade.customIntermittentFastHours;
    protected readonly cyclicEatDayProtocol = this.facade.cyclicEatDayProtocol;
    protected readonly cyclicFastDays = this.facade.cyclicFastDays;
    protected readonly cyclicEatDays = this.facade.cyclicEatDays;
    protected readonly cyclicUsesCustomPreset = this.facade.cyclicUsesCustomPreset;
    protected readonly cyclicEatDayFastHours = this.facade.cyclicEatDayFastHours;
    protected readonly extendHours = this.facade.extendHours;
    protected readonly reduceHours = this.facade.reduceHours;
    protected readonly maxReducibleHours = this.facade.maxReducibleHours;
    protected readonly isStarting = this.facade.isStarting;
    protected readonly isEnding = this.facade.isEnding;
    protected readonly isExtending = this.facade.isExtending;
    protected readonly isReducing = this.facade.isReducing;
    protected readonly isUpdatingCycle = this.facade.isUpdatingCycle;
    protected readonly canExtendActiveSession = this.facade.canExtendActiveSession;
    protected readonly endDisabled = computed(() => this.isEnding() || this.isExtending() || this.isReducing() || this.isUpdatingCycle());

    protected readonly isCustomExtendExpanded = signal(false);
    protected readonly isCustomReduceExpanded = signal(false);
    protected readonly isExtendPanelExpanded = signal(false);
    protected readonly isReducePanelExpanded = signal(false);
    protected readonly activeExtendedSession = computed(() => {
        const session = this.currentSession();
        return session?.planType === 'Extended' && this.isActive() ? session : null;
    });
    protected readonly intermittentProtocols = FASTING_PROTOCOLS.filter(
        (protocol): protocol is FastingProtocolOption & { value: IntermittentFastingProtocol } =>
            isIntermittentFastingProtocol(protocol.value),
    );
    protected readonly extendedProtocols = FASTING_PROTOCOLS.filter(protocol => protocol.category === 'extended');
    protected readonly cyclicPresets = CYCLIC_PRESETS;
    protected readonly customIntermittentEatingWindowHours = computed(() =>
        Math.max(MIN_FASTING_HOURS, HOURS_PER_DAY - this.customIntermittentFastHours()),
    );
    protected readonly cyclicEatDayEatingWindowHours = computed(() =>
        Math.max(MIN_FASTING_HOURS, HOURS_PER_DAY - this.cyclicEatDayFastHours()),
    );
    protected readonly endActionLabel = computed(() => {
        const session = this.currentSession();
        return session === null ? '' : fastingEndKeys(session, this.facade.now()).actionKey;
    });
    protected readonly isCustomCyclicPresetSelected = this.cyclicUsesCustomPreset.asReadonly();
    protected readonly modeOptions = computed(() =>
        this.buildSegmentedToggleOptions<FastingMode>([
            { labelKey: 'FASTING.MODE_INTERMITTENT', value: 'intermittent' },
            { labelKey: 'FASTING.MODE_EXTENDED', value: 'extended' },
            { labelKey: 'FASTING.MODE_CYCLIC', value: 'cyclic' },
        ]),
    );
    protected readonly intermittentProtocolOptions = computed(() => this.buildSegmentedToggleOptions(this.intermittentProtocols));
    protected readonly extendedProtocolOptions = computed(() => this.buildSegmentedToggleOptions(this.extendedProtocols));
    protected readonly cyclicEatDayProtocolOptions = this.intermittentProtocolOptions;
    protected readonly cyclicPresetOptions = computed<Array<FdUiSegmentedToggleOption<CyclicPresetSelection>>>(() => {
        this.currentLanguage();

        return [
            ...this.cyclicPresets.map<FdUiSegmentedToggleOption<CyclicPresetSelection>>(preset => ({
                label: preset.label,
                value: this.getCyclicPresetSelectionValue(preset.fastDays, preset.eatDays),
            })),
            {
                label: this.translateService.instant('FASTING.CUSTOM_CYCLE'),
                value: 'custom',
            },
        ];
    });
    protected readonly selectedCyclicPresetValue = computed<CyclicPresetSelection>(() => {
        if (this.isCustomCyclicPresetSelected()) {
            return 'custom';
        }

        return this.getCyclicPresetSelectionValue(this.cyclicFastDays(), this.cyclicEatDays());
    });
    protected readonly setupDescriptionKey = computed(() => `FASTING.REDESIGN.MODE_DESCRIPTION_${this.selectedMode().toUpperCase()}`);
    protected readonly setupSummary = computed(() => {
        this.currentLanguage();
        const mode = this.selectedMode();
        if (mode === 'cyclic') {
            return this.translateService.instant('FASTING.REDESIGN.CYCLIC_SELECTION_SUMMARY', {
                fastDays: this.cyclicFastDays(),
                eatDays: this.cyclicEatDays(),
                fastHours: this.cyclicEatDayFastHours(),
                eatHours: this.cyclicEatDayEatingWindowHours(),
            });
        }

        const protocol = this.selectedProtocol();
        const hours =
            mode === 'intermittent' && protocol === 'CustomIntermittent'
                ? this.customIntermittentFastHours()
                : mode === 'extended' && protocol === 'Custom'
                  ? this.customHours()
                  : FASTING_PROTOCOL_CATALOG[protocol].hours;
        const key = mode === 'extended' ? 'FASTING.REDESIGN.EXTENDED_SELECTION_SUMMARY' : 'FASTING.REDESIGN.INTERMITTENT_SELECTION_SUMMARY';
        return this.translateService.instant(key, { hours, eatHours: Math.max(0, HOURS_PER_DAY - hours) });
    });

    protected onModeChange(mode: FastingMode): void {
        this.facade.selectMode(mode);
    }

    protected onProtocolChange(protocol: FastingProtocol): void {
        this.facade.selectProtocol(protocol);
    }

    protected onCustomHoursChange(value: string | number): void {
        const hours = parseIntegerInput(value);
        if (hours !== null) {
            this.facade.setCustomHours(hours);
        }
    }

    protected onCustomIntermittentFastHoursChange(value: string | number): void {
        const hours = parseIntegerInput(value);
        if (hours !== null) {
            this.facade.setCustomIntermittentFastHours(hours);
        }
    }

    protected onCyclicPresetChange(value: CyclicPresetSelection): void {
        if (value === 'custom') {
            this.facade.selectCustomCyclicPreset();
            return;
        }

        const selected = this.cyclicPresets.find(preset => this.getCyclicPresetSelectionValue(preset.fastDays, preset.eatDays) === value);
        if (selected !== undefined) {
            this.facade.setCyclicPreset(selected.fastDays, selected.eatDays);
        }
    }

    protected onCyclicFastDaysChange(value: string | number): void {
        const days = parseIntegerInput(value);
        if (days !== null) {
            this.facade.setCyclicFastDays(days);
        }
    }

    protected onCyclicEatDaysChange(value: string | number): void {
        const days = parseIntegerInput(value);
        if (days !== null) {
            this.facade.setCyclicEatDays(days);
        }
    }

    protected onCyclicEatDayProtocolChange(protocol: IntermittentFastingProtocol): void {
        this.facade.selectCyclicEatDayProtocol(protocol);
    }

    protected onCyclicEatDayFastHoursChange(value: string | number): void {
        const hours = parseIntegerInput(value);
        if (hours !== null) {
            this.facade.setCyclicEatDayFastHours(hours);
        }
    }

    protected startFasting(): void {
        this.facade.startFasting();
    }

    protected endFasting(sessionId: FastingSession['id']): void {
        const session = this.currentSession();
        if (session?.id !== sessionId || session.endedAtUtc !== null) {
            return;
        }

        const dialog = this.dialogService.open<
            FastingEndConfirmDialogComponent,
            FastingEndConfirmDialogData,
            FastingEndConfirmDialogResult
        >(FastingEndConfirmDialogComponent, {
            preset: 'confirm',
            data: this.getEndConfirmDialogData(session),
        });
        this.observeOwnedDialog(dialog)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result === 'confirm' && this.matchesActiveSession(sessionId, session)) {
                    this.facade.endFasting(session);
                }
            });
    }

    protected onExtendHoursChange(value: string | number): void {
        const hours = parseIntegerInput(value);
        if (hours !== null) {
            this.facade.setExtendHours(hours);
        }
    }

    protected onReduceHoursChange(value: string | number): void {
        const hours = parseIntegerInput(value);
        if (hours !== null) {
            this.facade.setReduceHours(hours);
        }
    }

    protected extendByDay(sessionId: FastingSession['id']): void {
        this.isCustomExtendExpanded.set(false);
        this.requestExtendByHours(sessionId, EXTEND_DAY_HOURS);
    }

    protected extendBy36Hours(sessionId: FastingSession['id']): void {
        this.isCustomExtendExpanded.set(false);
        this.requestExtendByHours(sessionId, EXTEND_DAY_AND_HALF_HOURS);
    }

    protected extendByCustom(sessionId: FastingSession['id']): void {
        this.requestExtendByHours(sessionId, this.extendHours());
    }

    protected showCustomExtend(): void {
        this.isExtendPanelExpanded.set(true);
        this.isCustomExtendExpanded.update(expanded => !expanded);
    }

    protected toggleExtendPanel(): void {
        this.isExtendPanelExpanded.update(isExpanded => !isExpanded);
    }

    protected reduceBy4Hours(sessionId: FastingSession['id']): void {
        this.isCustomReduceExpanded.set(false);
        this.requestReduceByHours(sessionId, REDUCE_SHORT_HOURS);
    }

    protected reduceBy8Hours(sessionId: FastingSession['id']): void {
        this.isCustomReduceExpanded.set(false);
        this.requestReduceByHours(sessionId, REDUCE_LONG_HOURS);
    }

    protected reduceByCustom(sessionId: FastingSession['id']): void {
        this.requestReduceByHours(sessionId, this.reduceHours());
    }

    protected showCustomReduce(): void {
        this.isReducePanelExpanded.set(true);
        this.isCustomReduceExpanded.update(expanded => !expanded);
    }

    protected toggleReducePanel(): void {
        this.isReducePanelExpanded.update(isExpanded => !isExpanded);
    }

    protected skipCyclicDay(sessionId: FastingSession['id']): void {
        const advance = cycleAdvance(this.currentSession(), this.facade.now(), true);
        if (advance !== null) {
            this.openCycleActionDialog(sessionId, advance, () => {
                this.facade.skipCyclicDay();
            });
        }
    }

    protected postponeCyclicDay(sessionId: FastingSession['id']): void {
        const advance = cycleAdvance(this.currentSession(), this.facade.now());
        if (advance?.samePhase === true) {
            this.openCycleActionDialog(sessionId, advance, () => {
                this.facade.postponeCyclicDay();
            });
        }
    }

    private buildSegmentedToggleOptions<Value extends string>(
        items: ReadonlyArray<{ labelKey: string; value: Value }>,
    ): Array<FdUiSegmentedToggleOption<Value>> {
        this.currentLanguage();

        return items.map(item => ({
            label: this.translateService.instant(item.labelKey),
            value: item.value,
        }));
    }

    private getCyclicPresetSelectionValue(fastDays: number, eatDays: number): `${number}:${number}` {
        return `${fastDays}${CYCLIC_PRESET_SEPARATOR}${eatDays}`;
    }

    private getEndConfirmDialogData(session: FastingSession): FastingEndConfirmDialogData {
        const { titleKey, messageKey, actionKey } = fastingEndKeys(session, this.facade.now());
        return {
            title: this.translateService.instant(titleKey),
            message: this.translateService.instant(messageKey),
            confirmLabel: this.translateService.instant(actionKey),
            cancelLabel: this.translateService.instant('FASTING.CANCEL_ACTION'),
        };
    }

    private requestExtendByHours(sessionId: FastingSession['id'], additionalHours: number): void {
        const session = this.activeExtendedSession();
        if (session?.id !== sessionId) {
            return;
        }

        const normalizedHours = Math.max(MIN_FASTING_HOURS, Math.min(FASTING_HARD_STOP_THRESHOLD_HOURS, additionalHours));
        const currentDuration = session.plannedDurationHours;
        const targetDuration = currentDuration + normalizedHours;

        if (targetDuration > FASTING_HARD_STOP_THRESHOLD_HOURS) {
            void this.openSafetyDialog({
                title: this.translateService.instant('FASTING.LIFE_RISK_TITLE'),
                message: this.translateService.instant('FASTING.LIFE_RISK_MESSAGE'),
                cancelLabel: this.translateService.instant('FASTING.CLOSE_ACTION'),
                tone: 'danger',
            });
            return;
        }

        if (targetDuration > FASTING_WARNING_THRESHOLD_HOURS) {
            this.openSafetyDialog({
                title: this.translateService.instant('FASTING.EXTEND_WARNING_TITLE'),
                message: this.translateService.instant('FASTING.EXTEND_WARNING_MESSAGE'),
                confirmLabel: this.translateService.instant('FASTING.CONFIRM_ADD_ACTION'),
                cancelLabel: this.translateService.instant('FASTING.CANCEL_ACTION'),
                tone: 'warning',
            })
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe(result => {
                    if (result === 'confirm' && this.matchesActiveSession(sessionId, session)) {
                        this.facade.extendByHours(normalizedHours);
                    }
                });
            return;
        }

        this.facade.extendByHours(normalizedHours);
    }

    private requestReduceByHours(sessionId: FastingSession['id'], reducedHours: number): void {
        if (this.activeExtendedSession()?.id !== sessionId) {
            return;
        }

        if (reducedHours < MIN_FASTING_HOURS || reducedHours > this.maxReducibleHours()) {
            return;
        }

        this.facade.reduceTargetByHours(reducedHours);
    }

    private openCycleActionDialog(
        sessionId: FastingSession['id'],
        { titleKey, messageKey, actionKey, day, total }: FastingConfirmationKeys & { day: number; total: number },
        action: () => void,
    ): void {
        const session = this.currentSession();
        if (session === null || !this.matchesActiveSession(sessionId) || this.isUpdatingCycle() || this.isEnding()) {
            return;
        }

        const dialog = this.dialogService.open<
            FastingEndConfirmDialogComponent,
            FastingEndConfirmDialogData,
            FastingEndConfirmDialogResult
        >(FastingEndConfirmDialogComponent, {
            preset: 'confirm',
            data: {
                title: this.translateService.instant(titleKey),
                message: this.translateService.instant(messageKey, { day, total }),
                confirmLabel: this.translateService.instant(actionKey),
                cancelLabel: this.translateService.instant('FASTING.CANCEL_ACTION'),
            },
        });
        this.observeOwnedDialog(dialog)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(result => {
                if (result === 'confirm' && this.matchesActiveSession(sessionId, session) && !this.isUpdatingCycle() && !this.isEnding()) {
                    action();
                }
            });
    }

    private matchesActiveSession(sessionId: FastingSession['id'], expected?: FastingSession): boolean {
        const session = this.currentSession();
        return (
            session?.id === sessionId &&
            session.status === 'Active' &&
            session.endedAtUtc === null &&
            (expected === undefined ||
                (session.plannedDurationHours === expected.plannedDurationHours && session.durationRevision === expected.durationRevision))
        );
    }

    private openSafetyDialog(data: FastingSafetyDialogData): Observable<FastingSafetyDialogResult | undefined> {
        const dialog = this.dialogService.open<FastingSafetyDialogComponent, FastingSafetyDialogData, FastingSafetyDialogResult>(
            FastingSafetyDialogComponent,
            { preset: 'confirm', data },
        );
        return this.observeOwnedDialog(dialog);
    }

    private observeOwnedDialog<T, R>(dialog: FdUiDialogRef<T, R>): Observable<R | undefined> {
        const unregisterCleanup = this.destroyRef.onDestroy(() => {
            dialog.close();
        });
        const closed = dialog.afterClosed();
        closed.subscribe({ complete: unregisterCleanup });
        return closed;
    }
}
