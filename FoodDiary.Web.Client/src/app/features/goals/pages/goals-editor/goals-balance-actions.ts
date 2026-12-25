import { NgTemplateOutlet } from '@angular/common';
import {
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    inject,
    input,
    output,
    signal,
    type TemplateRef,
    viewChild,
    ViewContainerRef,
} from '@angular/core';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiDropdownComponent, FdUiFocusWhenDirective, FdUiIconComponent } from 'fd-ui-kit';
import { FdUiDialogService } from 'fd-ui-kit/dialog/fd-ui-dialog.service';
import type { FdUiDialogRef } from 'fd-ui-kit/dialog/fd-ui-dialog-ref';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { LocalizedNumberPipe } from '../../../../shared/i18n/localized-number.pipe';
import { ViewportService } from '../../../../shared/platform/viewport.service';
import { type GoalsDraft, type GoalsMacroDraft, isGoalsDraftValid, macroEnergy } from './goals-editor.models';
import { recalculateGoals, type RecalculationAction, type RecalculationCommand } from './goals-recalculation';

type BalanceAction = 'undo' | 'menu' | 'edit' | 'back' | 'day';

@Component({
    selector: 'fd-goals-balance-actions',
    imports: [
        NgTemplateOutlet,
        TranslatePipe,
        LocalizedNumberPipe,
        FdUiButtonComponent,
        FdUiIconComponent,
        FdUiDropdownComponent,
        FdUiFocusWhenDirective,
    ],
    templateUrl: './goals-balance-actions.html',
    styleUrl: './goals-balance-actions.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GoalsBalanceActionsComponent {
    private readonly dialogs = inject(FdUiDialogService);
    private readonly viewport = inject(ViewportService);
    private readonly container = inject(ViewContainerRef);
    private readonly translate = inject(TranslateService);
    private readonly choices = viewChild.required<TemplateRef<unknown>>('choices');
    private readonly trigger = viewChild<FdUiButtonComponent>('trigger');
    protected readonly language = injectCurrentLanguage();
    public readonly draft = input.required<GoalsDraft>();
    public readonly macros = input.required<GoalsMacroDraft[]>();
    public readonly origin = input.required<HTMLElement>();
    public readonly canUndo = input.required<boolean>();
    public readonly daySelected = input.required<boolean>();
    public readonly invalidBase = input.required<boolean>();
    public readonly difference = input.required<number>();
    public readonly recalculate = output<RecalculationCommand>();
    public readonly toggleBase = output();
    private sheet?: FdUiDialogRef;
    protected readonly dropdown = signal(false);
    protected readonly allocated = computed(() => Math.round(macroEnergy(this.draft().macros)));
    private readonly valid = computed(() => isGoalsDraftValid(this.draft()) && Number.isFinite(this.allocated()));
    protected readonly action = computed((): BalanceAction | null => {
        const draft = this.draft();
        if (this.canUndo()) {
            return 'undo';
        }
        if (draft.cyclingEnabled && !this.daySelected()) {
            return 'back';
        }
        if (draft.cyclingEnabled && draft.scaleMacros) {
            return 'edit';
        }
        if (this.difference() === 0 || !this.valid()) {
            return null;
        }
        if (draft.cyclingEnabled) {
            return this.allocated() > 0 ? 'day' : null;
        }
        return 'menu';
    });
    protected readonly labels: Record<BalanceAction, string> = {
        undo: 'GOALS_PAGE.WEEK.UNDO',
        menu: 'GOALS_PAGE.BALANCE.RECALCULATE',
        edit: 'GOALS_PAGE.BALANCE.EDIT_RATIOS',
        back: 'GOALS_PAGE.BALANCE.RETURN_TO_PLAN',
        day: 'GOALS_PAGE.BALANCE.SET_DAY',
    };
    protected readonly fit = computed(() => recalculateGoals(this.draft(), 'fit')?.macros);
    protected readonly target = computed(() => recalculateGoals(this.draft(), 'target')?.calories);
    protected readonly singles = computed(() =>
        this.macros().flatMap(macro => {
            const key = macro.key;
            if (key === 'fiber') {
                return [];
            }
            const next = recalculateGoals(this.draft(), key)?.macros[key];
            const change = next === undefined ? 0 : next - macro.value;
            return [
                {
                    key,
                    icon: macro.icon,
                    color: macro.accent,
                    label: macro.labelKey,
                    next,
                    delta: Math.abs(change),
                    sign: change < 0 ? '−' : '+',
                },
            ];
        }),
    );

    public constructor() {
        inject(DestroyRef).onDestroy(() => this.sheet?.close());
    }

    protected activate(action: BalanceAction): void {
        if (action === 'edit' || action === 'back') {
            this.toggleBase.emit();
        } else if (action === 'menu') {
            this.toggleMenu();
        } else {
            this.recalculate.emit(action);
        }
    }

    protected select(action: RecalculationAction): void {
        this.close();
        this.recalculate.emit(action);
    }

    protected close(): void {
        if (this.sheet !== undefined) {
            this.sheet.close();
        } else {
            this.dropdown.set(false);
            this.trigger()?.focus();
        }
    }

    private toggleMenu(): void {
        if (!this.viewport.isMobile()) {
            this.dropdown.update(open => !open);
            return;
        }
        const ref = this.dialogs.open(this.choices(), {
            ariaLabel: this.translate.instant('GOALS_PAGE.BALANCE.WHAT_TO_CHANGE'),
            viewContainerRef: this.container,
        });
        this.sheet = ref;
        ref.closed.subscribe(() => {
            this.sheet = undefined;
        });
    }
}
