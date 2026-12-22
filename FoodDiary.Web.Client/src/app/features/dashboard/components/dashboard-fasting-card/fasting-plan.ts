import {
    afterNextRender,
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    type ElementRef,
    input,
    output,
    viewChild,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent, FdUiIconComponent } from 'fd-ui-kit';

import { injectCurrentLanguage } from '../../../../shared/i18n/inject-current-language';
import { UserDateTimePipe } from '../../../../shared/i18n/user-date-time.pipe';
import { DEFAULT_CYCLIC_EAT_WINDOW_HOURS } from '../../../../shared/lib/fasting.constants';
import { HOURS_PER_DAY, MS_PER_DAY, MS_PER_HOUR } from '../../../../shared/lib/time.constants';
import type { FastingSession } from '../../../../shared/models/fasting.data';
import { buildDashboardFastingCycle, type DashboardFastingTimeline } from './dashboard-fasting-timeline';

@Component({
    selector: 'fd-fasting-plan',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent, UserDateTimePipe],
    templateUrl: './fasting-plan.html',
    styleUrl: './fasting-plan.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'closePanel.emit()' },
})
export class FastingPlanComponent {
    public readonly session = input.required<FastingSession>();
    public readonly timeline = input.required<DashboardFastingTimeline>();
    public readonly protocol = input.required<string>();
    public readonly closePanel = output();
    public readonly navigate = output();

    protected readonly language = injectCurrentLanguage();
    private readonly closeButton = viewChild.required<FdUiButtonComponent>('closeButton');
    private readonly list = viewChild.required<ElementRef<HTMLOListElement>>('list');
    private readonly days = computed(() => buildDashboardFastingCycle(this.session()));
    private readonly currentDay = computed(() => this.days().findIndex(day => day.current));
    protected readonly mode = computed(() => {
        switch (this.session().planType) {
            case 'Intermittent': {
                return 'FASTING.MODE_INTERMITTENT';
            }
            case 'Extended': {
                return 'FASTING.MODE_EXTENDED';
            }
            case 'Cyclic': {
                return 'FASTING.MODE_CYCLIC';
            }
        }
    });
    private readonly windowHours = computed(() => this.session().cyclicEatDayEatingWindowHours ?? DEFAULT_CYCLIC_EAT_WINDOW_HOURS);
    protected readonly rows = computed<
        Array<{
            icon: string;
            label: string;
            current: boolean;
            date: Date | null;
            day?: number;
            duration?: number;
        }>
    >(() => {
        const axis = this.timeline();
        const start = axis.start?.getTime();
        if (axis.intermittent) {
            const origin = start === undefined ? null : start - (axis.eating ? axis.fastHours * MS_PER_HOUR : 0);
            return [
                {
                    icon: 'bedtime',
                    label: 'FASTING.FASTING_WINDOW',
                    current: !axis.eating,
                    date: dateAt(origin),
                },
                {
                    icon: 'restaurant',
                    label: 'FASTING.EATING_WINDOW',
                    current: axis.eating,
                    date: dateAt(origin, axis.fastHours * MS_PER_HOUR),
                },
                {
                    icon: 'bedtime',
                    label: 'DASHBOARD.FASTING_CARD.NEXT_FAST',
                    current: false,
                    date: dateAt(origin, MS_PER_DAY),
                },
            ];
        }
        if (this.days().length > 0) {
            // Only the current occurrence has a confirmed start. Other days can be skipped or postponed.
            return this.days().map(day => ({
                icon: day.eating ? 'restaurant' : 'bedtime',
                label: day.eating ? 'FASTING.REDESIGN.EAT_DAY_SHORT' : 'FASTING.REDESIGN.FAST_DAY_SHORT',
                current: day.current,
                date: day.current ? axis.start : null,
                day: day.day,
                duration: day.current ? axis.durationHours : day.eating ? this.windowHours() : HOURS_PER_DAY,
            }));
        }
        const now = dateAt(start, axis.elapsedMs);
        const target = { icon: 'flag', label: 'DASHBOARD.FASTING_CARD.TARGET', current: false, date: axis.end };
        const current = { icon: 'schedule', label: 'DASHBOARD.FASTING_CARD.NOW', current: true, date: now };
        return [
            { icon: 'bedtime', label: 'DASHBOARD.FASTING_CARD.START', current: false, date: axis.start },
            ...(axis.remainingMs < 0 ? [target, current] : [current, target]),
        ];
    });
    public constructor() {
        afterNextRender(() => {
            this.closeButton().focus();
        });
        afterRenderEffect(() => {
            const index = this.currentDay();
            if (index < 0) {
                return;
            }
            const list = this.list().nativeElement;
            const item = list.children.item(index);
            if (item === null) {
                return;
            }
            const bounds = item.getBoundingClientRect();
            list.scrollTop += bounds.top - list.getBoundingClientRect().top + (bounds.height - list.clientHeight) / 2;
        });
    }
}

function dateAt(origin: number | undefined | null, offset = 0): Date | null {
    return origin === null || origin === undefined ? null : new Date(origin + offset);
}
