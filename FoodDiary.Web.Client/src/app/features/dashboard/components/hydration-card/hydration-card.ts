import {
    afterNextRender,
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    type ElementRef,
    inject,
    Injector,
    input,
    linkedSignal,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';
import { timer } from 'rxjs';

import { DashboardWidgetFrameComponent } from '../../../../components/shared/dashboard-widget-frame/dashboard-widget-frame';
import { NoticeBannerComponent } from '../../../../components/shared/notice-banner/notice-banner';
import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { PERCENT_MULTIPLIER } from '../../../../shared/lib/nutrition.constants';
import type { CalendarDate } from '../../../../shared/models/semantics/date-value';
import type { UserId } from '../../../../shared/models/semantics/entity-id';
import { BrowserStorageService } from '../../../../shared/platform/browser-storage.service';
import type { HydrationHistoryAction, HydrationHistoryView } from '../../lib/hydration-history';
import {
    HYDRATION_CARD_FEEDBACK_MS,
    HYDRATION_DEFAULT_AMOUNT_ML,
    HYDRATION_MAX_AMOUNT_ML,
    isHydrationAmount,
} from './hydration-card.config';
import { HydrationCardActionsComponent } from './hydration-card-actions/hydration-card-actions';
import { HydrationHistoryComponent } from './hydration-history/hydration-history';
import { HydrationPortionComponent } from './hydration-portion/hydration-portion';

type HydrationPanel = 'overview' | 'portion' | 'history';
type HydrationContext = { owner: UserId | null; day: CalendarDate | null; canAdd: boolean };
type PendingPortion = {
    amount: number;
    previousId: string | null;
    context: HydrationContext;
    custom: boolean;
    before: { goal: number; value: number; fillLevel: string } | null;
};

@Component({
    selector: 'fd-hydration-card',
    imports: [
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        HydrationCardActionsComponent,
        HydrationHistoryComponent,
        HydrationPortionComponent,
        TranslatePipe,
        NoticeBannerComponent,
        DashboardWidgetFrameComponent,
    ],
    templateUrl: './hydration-card.html',
    styleUrl: './hydration-card.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'onEscape($event)' },
})
export class HydrationCardComponent {
    private readonly storage = inject(BrowserStorageService);
    private readonly injector = inject(Injector);
    private readonly card = viewChild.required<ElementRef<HTMLElement>>('card');
    private readonly historyButton = viewChild<FdUiButtonComponent>('historyButton');
    private readonly glassButton = viewChild<FdUiButtonComponent>('glassButton');
    private readonly actions = viewChild(HydrationCardActionsComponent);
    private readonly pendingAdd = signal<PendingPortion | null>(null);
    private fromGlass = false;
    protected readonly language = injectCurrentLanguage();
    public readonly total = input.required<number>();
    public readonly goal = input.required<number | null>();
    public readonly history = input<HydrationHistoryView | null>(null);
    public readonly day = input<CalendarDate | null>(null);
    public readonly ownerId = input<UserId | null>(null);
    public readonly isLoading = input.required<boolean>();
    public readonly canAdd = input.required<boolean>();
    public readonly addClick = output<number>();
    public readonly undoEntryId = input<string | null>(null);
    public readonly goalAction = output();
    public readonly historyAction = output<HydrationHistoryAction>();

    private readonly context = computed<HydrationContext>(() => ({ owner: this.ownerId(), day: this.day(), canAdd: this.canAdd() }));
    protected readonly panel = linkedSignal<HydrationContext, HydrationPanel>({ source: this.context, computation: () => 'overview' });
    private readonly storageKey = computed(() => {
        const owner = this.ownerId();
        return owner !== null ? `fd-hydration-portion-v1:${owner}` : null;
    });
    protected readonly amount = linkedSignal(() => {
        const key = this.storageKey();
        const saved = key === null ? null : this.storage.getJson('local', key);
        return isHydrationAmount(saved) ? saved : HYDRATION_DEFAULT_AMOUNT_ML;
    });
    protected readonly feedback = linkedSignal({
        source: () => ({ receipt: this.undoEntryId(), context: this.context(), goal: this.goal(), total: this.total() }),
        computation: (): { amount: number; fromLevel: string | null } | null => null,
    });
    protected readonly preview = signal(false);
    protected readonly longTotal = computed(() => this.total() >= HYDRATION_MAX_AMOUNT_ML);
    protected readonly progress = computed(() => {
        const goal = this.goal();
        if (goal === null || goal <= 0) {
            return null;
        }
        const total = this.total();
        const value = Math.min(Math.max(0, total), goal);
        const preview = this.preview() && this.canAdd() && !this.isLoading() && total < goal;
        return {
            goal,
            value,
            reached: total >= goal,
            labelBelowSurface: value >= goal / 2,
            fillLevel: `${(value / goal) * PERCENT_MULTIPLIER}%`,
            futureLevel: `${(Math.min(value + this.amount(), goal) / goal) * PERCENT_MULTIPLIER}%`,
            preview,
            statusKey: total >= goal ? 'HYDRATION_CARD.GOAL_REACHED' : preview ? 'HYDRATION_CARD.PREVIEW' : 'HYDRATION_CARD.REMAINING',
            statusValue: preview ? total + this.amount() : Math.max(0, goal - total),
        };
    });

    public constructor() {
        effect(() => {
            const entryId = this.undoEntryId();
            const context = this.context();
            if (this.isLoading()) {
                return;
            }
            const pending = this.pendingAdd();
            if (pending === null) {
                return;
            }
            this.pendingAdd.set(null);
            if (entryId === null || !context.canAdd || context !== pending.context || entryId === pending.previousId) {
                return;
            }
            if (pending.custom) {
                this.amount.set(pending.amount);
                const key = this.storageKey();
                if (key !== null) {
                    this.storage.setJson('local', key, pending.amount);
                }
                this.closePanel(true);
            }
            this.feedback.set({ amount: pending.amount, fromLevel: this.pourStart(pending.before) });
        });
        effect(onCleanup => {
            if (this.feedback() === null) {
                return;
            }
            const timeout = timer(HYDRATION_CARD_FEEDBACK_MS).subscribe(() => {
                this.feedback.set(null);
            });
            onCleanup(() => {
                timeout.unsubscribe();
            });
        });
    }

    protected openPanel(panel: 'portion' | 'history', fromGlass = false): void {
        if (this.isLoading() || (panel === 'portion' && !this.canAdd())) {
            return;
        }
        this.fromGlass = fromGlass;
        this.feedback.set(null);
        this.preview.set(false);
        this.panel.set(panel);
        if (panel === 'history') {
            this.historyAction.emit({ type: 'open' });
        }
    }

    protected closePanel(saved = false): void {
        const wasHistory = this.panel() === 'history';
        this.panel.set('overview');
        if (wasHistory) {
            this.historyAction.emit({ type: 'close' });
        }
        afterNextRender(
            () => {
                if (wasHistory && this.isLoading()) {
                    this.card().nativeElement.focus({ preventScroll: true });
                } else if (wasHistory) {
                    (this.fromGlass ? this.glassButton() : this.historyButton())?.focus();
                } else {
                    const actions = this.actions();
                    (saved ? actions?.quick() : actions?.custom())?.focus();
                    this.preview.set(false);
                }
            },
            { injector: this.injector },
        );
    }

    protected onEscape(event: Event): void {
        this.preview.set(false);
        if (this.panel() !== 'portion' || this.isLoading()) {
            return;
        }
        event.stopPropagation();
        this.closePanel();
    }

    protected onAdd(amount: number, custom = false): void {
        if (!this.canAdd() || this.isLoading() || this.pendingAdd() !== null || !isHydrationAmount(amount)) {
            return;
        }
        this.preview.set(false);
        this.feedback.set(null);
        this.pendingAdd.set({ amount, previousId: this.undoEntryId(), context: this.context(), custom, before: this.progress() });
        this.addClick.emit(amount);
    }

    protected onHistoryAction(action: HydrationHistoryAction): void {
        if (this.panel() !== 'history' || this.isLoading() || !this.canAdd()) {
            return;
        }
        this.historyAction.emit(action);
    }

    private pourStart(before: PendingPortion['before']): string | null {
        const after = this.progress();
        if (before === null || before.goal !== after?.goal || before.value >= after.value) {
            return null;
        }
        return before.fillLevel;
    }
}
