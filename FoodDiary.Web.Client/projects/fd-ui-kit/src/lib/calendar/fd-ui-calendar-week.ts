import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import type { FdUiCalendarCell } from './fd-ui-calendar.types';

@Component({
    selector: 'fd-ui-calendar-week',
    templateUrl: './fd-ui-calendar-week.html',
    styleUrl: './fd-ui-calendar-week.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { role: 'row' },
})
export class FdUiCalendarWeekComponent {
    public readonly cells = input.required<readonly FdUiCalendarCell[]>();
    public readonly selectedWeekLabel = input<string | null>(null);

    public readonly dateSelected = output<Date>();
    public readonly cellKeydown = output<{ event: KeyboardEvent; date: Date }>();
}
