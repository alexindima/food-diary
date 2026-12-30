import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiButtonComponent } from 'fd-ui-kit/button/fd-ui-button';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

const hoursPerDay = 24;
const interval = 12;
const degrees = 360;
const defaultStart = 20;
const formatHour = (hour: number): string => `${String(hour % hoursPerDay).padStart(2, '0')}:00`;

@Component({
    selector: 'fd-window-example',
    imports: [TranslatePipe, FdUiButtonComponent, FdUiIconComponent],
    templateUrl: './window-example.html',
    styleUrl: './window-example.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WindowExampleComponent {
    protected readonly earliest = 16;
    protected readonly latest = 23;
    protected readonly hour = signal(defaultStart);
    protected readonly start = computed(() => formatHour(this.hour()));
    protected readonly finish = computed(() => formatHour(this.hour() + interval));
    protected readonly rotation = computed(() => (this.hour() / hoursPerDay) * degrees);
    protected move(delta: number): void {
        this.hour.update(hour => Math.min(this.latest, Math.max(this.earliest, hour + delta)));
    }
}
