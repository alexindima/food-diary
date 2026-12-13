import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { FdUiIconComponent } from 'fd-ui-kit/icon/fd-ui-icon';

@Component({
    selector: 'fd-fasting-redesign-note',
    imports: [TranslatePipe, FdUiIconComponent],
    templateUrl: './fasting-redesign-note.html',
    styleUrl: './fasting-redesign-note.scss',
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { style: 'display: contents' },
})
export class FastingRedesignNoteComponent {
    public readonly note = input.required<string | null>();
    public readonly kind = input.required<'check-in' | 'session'>();
}
